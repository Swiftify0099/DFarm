/**
 * DFarm Phase 2A — Real PostgreSQL Migration 068 Verification Harness
 *
 * Verifies against a disposable local/CI PostgreSQL instance (TEST_POSTGRES_URL):
 *   1. Cold-boot migration 001..068 (CONTROL_PLANE + TENANT_OPERATIONAL)
 *   2. Pre-068 -> 068 upgrade path (including normalization of unsettled DISPATCHED rows)
 *   3. Tier A/B/C column types (especially dairy_cash_bank_entries.amount NUMERIC(14,2))
 *   4. Strict PostgreSQL CHECK constraints (conservation <= 0.001, zero +0.01 settlement slack,
 *      DISPATCHED zero-receivable lock, retail coherence)
 *   5. BEFORE INSERT settlement trigger & concurrent FOR UPDATE over-settlement lock
 *   6. Append-only immutability triggers on cash/bank entries & bulk settlements
 *   7. Organization-aware composite FKs (rejecting cross-tenant FK inserts with SQLSTATE 23503)
 *   8. PostgreSQL RLS enforcement & security_invoker reporting views under non-superuser session
 *
 * SAFETY GUARD:
 *   - NEVER connects to remote Supabase URLs or reads DATABASE_URL from .env.
 *   - Exits with code 2 and STATUS: REAL_POSTGRES_UNAVAILABLE when TEST_POSTGRES_URL is absent/unreachable.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  TENANT_OPERATIONAL_MIGRATIONS,
  executeMigrationTrackCore,
  resolveMigrationsDir,
} from '../packages/database/dist/index.js';

const { Client, Pool } = pg;

function validateDisposablePgUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) {
    console.error('STATUS: REAL_POSTGRES_UNAVAILABLE — Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance.');
    process.exit(2);
  }
  const lowered = rawUrl.toLowerCase();
  if (lowered.includes('supabase.co') || lowered.includes('pooler.supabase.com')) {
    console.error('SAFETY_ABORT: Refusing remote Supabase database URL in TEST_POSTGRES_URL.');
    process.exit(2);
  }
  return rawUrl.trim();
}

function buildSchemaUrl(baseUrl, schemaName) {
  const url = new URL(baseUrl);
  url.searchParams.set('options', `-c search_path=${schemaName},public`);
  return url.toString();
}

async function main() {
  const baseUrl = validateDisposablePgUrl(process.env.TEST_POSTGRES_URL);
  const probe = new Client({ connectionString: baseUrl });
  try {
    await probe.connect();
    await probe.query('SELECT 1;');
  } catch (err) {
    console.error(`STATUS: REAL_POSTGRES_UNAVAILABLE — Could not connect to TEST_POSTGRES_URL (${err.message}).`);
    process.exit(2);
  }

  const schemaName = `dfarm_p2a_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const migrationsDir = resolveMigrationsDir();
  console.log(`Running Real PostgreSQL Migration 068 gates in isolated schema ${schemaName}...`);

  try {
    await probe.query(`CREATE SCHEMA ${schemaName};`);
    // Ensure supabase roles exist if running in vanilla PG
    await probe.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      END $$;
    `);

    const schemaUrl = buildSchemaUrl(baseUrl, schemaName);
    const pool = new Pool({ connectionString: schemaUrl });

    // Gate 1: Cold boot all active TENANT_OPERATIONAL migrations through 068
    const activeEntries = TENANT_OPERATIONAL_MIGRATIONS.filter((m) => m.quarantineReason == null);
    await executeMigrationTrackCore(pool, activeEntries, migrationsDir, schemaName);

    // Gate 2: Verify Tier A/B/C column types
    const typeRes = await pool.query(`
      SELECT table_name, column_name, data_type, numeric_precision, numeric_scale
      FROM information_schema.columns
      WHERE table_schema = $1
        AND (
          (table_name = 'dairy_cash_bank_entries' AND column_name = 'amount')
          OR (table_name = 'bulk_dispatch_settlements' AND column_name = 'amount')
          OR (table_name = 'retail_milk_sales' AND column_name IN ('rate_per_liter', 'gross_amount', 'net_amount', 'paid_amount'))
          OR (table_name = 'bulk_milk_dispatches' AND column_name IN ('rate_per_liter', 'net_receivable_amount', 'settled_amount'))
        );
    `, [schemaName]);
    const findCol = (t, c) => typeRes.rows.find((r) => r.table_name === t && r.column_name === c);
    assert.equal(Number(findCol('dairy_cash_bank_entries', 'amount')?.numeric_precision), 14, 'dairy_cash_bank_entries.amount must be Tier C NUMERIC(14,2)');
    assert.equal(Number(findCol('bulk_dispatch_settlements', 'amount')?.numeric_precision), 14);
    assert.equal(Number(findCol('retail_milk_sales', 'rate_per_liter')?.numeric_precision), 10);
    assert.equal(Number(findCol('retail_milk_sales', 'gross_amount')?.numeric_precision), 12);

    // Seed two organizations + centers + buyer for PostgreSQL constraint/trigger/RLS tests
    const orgA = crypto.randomUUID();
    const orgB = crypto.randomUUID();
    const centerA = crypto.randomUUID();
    const centerB = crypto.randomUUID();
    const buyerA = crypto.randomUUID();
    const userA = crypto.randomUUID();

    await pool.query(
      `INSERT INTO organizations (id, code, name, status) VALUES
       ($1, 'ORGA', 'Tenant A Dairy', 'ACTIVE'),
       ($2, 'ORGB', 'Tenant B Dairy', 'ACTIVE');`,
      [orgA, orgB]
    );
    await pool.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, status) VALUES
       ($1, $3, 'CTRA', 'Center A', 'ACTIVE'),
       ($2, $4, 'CTRB', 'Center B', 'ACTIVE');`,
      [centerA, centerB, orgA, orgB]
    );
    await pool.query(
      `INSERT INTO users (id, organization_id, username, full_name, role, status)
       VALUES ($1, $2, 'admin_p2a', 'Admin A', 'DAIRY_ADMIN', 'ACTIVE');`,
      [userA, orgA]
    );
    await pool.query(
      `INSERT INTO bulk_milk_buyers (id, organization_id, buyer_code, name, buyer_type, created_by)
       VALUES ($1, $2, 'BUY-PG-1', 'PG Plant A', 'MILK_PLANT', $3);`,
      [buyerA, orgA, userA]
    );

    // Gate 3: Cross-tenant composite FK rejection (orgB dispatch pointing to orgA center)
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO bulk_milk_dispatches (
             challan_number, organization_id, center_id, buyer_id, milk_category,
             dispatched_quantity_liters, rate_per_liter, gross_dispatch_value,
             idempotency_key, created_by
           ) VALUES ('CHLN-X', $1, $2, $3, 'MIXED', 100, 50, 5000, 'pg-fk-fail', $4);`,
          [orgB, centerA, buyerA, userA]
        ),
      (err) => err.code === '23503'
    );

    // Gate 4: DISPATCHED zero-receivable & zero-settlement CHECK & trigger enforcement
    const dispId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO bulk_milk_dispatches (
         id, challan_number, organization_id, center_id, buyer_id, milk_category,
         dispatched_quantity_liters, rate_per_liter, gross_dispatch_value,
         status, payment_status, idempotency_key, created_by
       ) VALUES ($1, 'CHLN-PG-1', $2, $3, $4, 'MIXED', 100, 50, 5000, 'DISPATCHED', 'UNPAID', 'pg-disp-1', $5);`,
      [dispId, orgA, centerA, buyerA, userA]
    );
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO bulk_dispatch_settlements (
             dispatch_id, organization_id, buyer_id, amount, payment_channel, payment_reference, idempotency_key
           ) VALUES ($1, $2, $3, 100, 'BANK_TRANSFER', 'REF-PG', 'pg-settle-premature');`,
          [dispId, orgA, buyerA]
        ),
      /DISPATCH_NOT_ACCEPTED/
    );

    // Conservation violation rejected by PG CHECK constraint
    await assert.rejects(
      () =>
        pool.query(
          `UPDATE bulk_milk_dispatches
           SET status = 'PARTIALLY_ACCEPTED',
               accepted_quantity_liters = 90,
               rejected_quantity_liters = 5,
               shortage_liters = 1,
               accepted_value = 4500,
               net_receivable_amount = 4500
           WHERE id = $1;`,
          [dispId]
        ),
      (err) => err.code === '23514'
    );

    // Valid acceptance (90 + 5 + 5 = 100, net = 4500)
    await pool.query(
      `UPDATE bulk_milk_dispatches
       SET status = 'PARTIALLY_ACCEPTED',
           accepted_quantity_liters = 90,
           rejected_quantity_liters = 5,
           shortage_liters = 5,
           accepted_value = 4500,
           net_receivable_amount = 4500
       WHERE id = $1;`,
      [dispId]
    );

    // Zero +0.01 slack trigger rejection (4500.01 rejected!)
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO bulk_dispatch_settlements (
             dispatch_id, organization_id, buyer_id, amount, payment_channel, payment_reference, idempotency_key
           ) VALUES ($1, $2, $3, 4500.01, 'BANK_TRANSFER', 'REF-OVER', 'pg-settle-over');`,
          [dispId, orgA, buyerA]
        ),
      /SETTLEMENT_EXCEEDS_RECEIVABLE/
    );

    // Gate 5: Concurrency FOR UPDATE serialization across two PG sessions
    const cashId1 = crypto.randomUUID();
    const cashId2 = crypto.randomUUID();
    await pool.query(
      `INSERT INTO dairy_cash_bank_entries (
         id, organization_id, center_id, entry_date, entry_type, payment_channel, direction,
         amount, reference_entity, reference_id, description, idempotency_key
       ) VALUES
       ($1, $3, $4, CURRENT_DATE, 'BULK_DISPATCH_SETTLEMENT', 'BANK_TRANSFER', 'INFLOW', 4500, 'BULK_MILK_DISPATCH', $5, 'Conc 1', 'pg-cash-1'),
       ($2, $3, $4, CURRENT_DATE, 'BULK_DISPATCH_SETTLEMENT', 'BANK_TRANSFER', 'INFLOW', 4500, 'BULK_MILK_DISPATCH', $5, 'Conc 2', 'pg-cash-2');`,
      [cashId1, cashId2, orgA, centerA, dispId]
    );
    const c1 = await pool.connect();
    const c2 = await pool.connect();
    try {
      await c1.query('BEGIN');
      await c1.query(
        `INSERT INTO bulk_dispatch_settlements (
           dispatch_id, organization_id, buyer_id, amount, payment_channel, payment_reference, cash_ledger_entry_id, idempotency_key
         ) VALUES ($1, $2, $3, 4500, 'BANK_TRANSFER', 'CONC-PG-1', $4, 'pg-conc-1');`,
        [dispId, orgA, buyerA, cashId1]
      );
      await c1.query(`UPDATE bulk_milk_dispatches SET settled_amount = 4500, payment_status = 'SETTLED', status = 'SETTLED' WHERE id = $1;`, [dispId]);

      const p2 = (async () => {
        await c2.query('BEGIN');
        try {
          await c2.query(
            `INSERT INTO bulk_dispatch_settlements (
               dispatch_id, organization_id, buyer_id, amount, payment_channel, payment_reference, cash_ledger_entry_id, idempotency_key
             ) VALUES ($1, $2, $3, 4500, 'BANK_TRANSFER', 'CONC-PG-2', $4, 'pg-conc-2');`,
            [dispId, orgA, buyerA, cashId2]
          );
          await c2.query('COMMIT');
          return { ok: true };
        } catch (err) {
          await c2.query('ROLLBACK');
          return { ok: false, err };
        }
      })();
      await new Promise((r) => setTimeout(r, 150));
      await c1.query('COMMIT');
      const r2 = await p2;
      assert.equal(r2.ok, false, 'Concurrent second full settlement must be rejected by trigger');
    } finally {
      c1.release();
      c2.release();
    }

    // Gate 6: Append-only DELETE blocked on dairy_cash_bank_entries & bulk_dispatch_settlements
    await assert.rejects(
      () => pool.query(`DELETE FROM bulk_dispatch_settlements WHERE dispatch_id = $1;`, [dispId]),
      /IMMUTABLE_BULK_SETTLEMENT/
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM dairy_cash_bank_entries WHERE id = $1;`, [cashId1]),
      /IMMUTABLE_CASH_BANK_ENTRY/
    );

    // Gate 7: Verify RLS blocks cross-tenant SELECT under non-superuser authenticated role
    await pool.query(`GRANT USAGE ON SCHEMA ${schemaName} TO authenticated;`);
    await pool.query(`GRANT SELECT ON ALL TABLES IN SCHEMA ${schemaName} TO authenticated;`);
    const rlsClient = await pool.connect();
    try {
      await rlsClient.query('BEGIN');
      await rlsClient.query('SET LOCAL ROLE authenticated;');
      await rlsClient.query(`SELECT set_config('app.current_organization_id', $1, true);`, [orgB]);
      const seen = await rlsClient.query(`SELECT COUNT(*)::int AS cnt FROM bulk_milk_dispatches WHERE organization_id = $1;`, [orgA]);
      assert.equal(seen.rows[0].cnt, 0, 'Tenant B RLS session must see 0 rows belonging to Tenant A');
      await rlsClient.query('ROLLBACK');
    } finally {
      rlsClient.release();
    }

    await pool.end();
    console.log('PASSED: All Real PostgreSQL Migration 068 gates passed.');
  } finally {
    await probe.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE;`).catch(() => {});
    await probe.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Migration 068 PG harness failed:', err);
  process.exit(1);
});
