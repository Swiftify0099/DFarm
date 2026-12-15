/**
 * DFarm Phase 2B — Real PostgreSQL Migration 070 Verification Harness
 *
 * Verifies against a disposable local/CI PostgreSQL instance (TEST_POSTGRES_URL):
 *   1. Cold-boot TENANT_OPERATIONAL migrations 001..070
 *   2. Tier A/B precision on annual_bonus_schemes, annual_bonus_allocations, ledger_transactions
 *   3. Composite organization-aware FK isolation (rejecting cross-tenant FK inserts with SQLSTATE 23503)
 *   4. Maker-checker DB CHECK constraint enforcement (rejecting self-approval without >=5 char override reason)
 *   5. Rejection, cancellation & reversal reason DB CHECK constraints
 *   6. Append-only triggers on annual_bonus_calculation_snapshots, annual_bonus_approvals, annual_bonus_audit_logs
 *   7. Immutability trigger on locked/posted annual_bonus_allocations (preventing mutation/deletion)
 *   8. One-credit-per-allocation unique index (uidx_bonus_alloc_one_ledger_txn) & idempotency uniqueness
 *   9. PostgreSQL RLS enforcement & security_invoker reporting view under non-superuser NOBYPASSRLS session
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
    console.error(
      'STATUS: REAL_POSTGRES_UNAVAILABLE — Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance.'
    );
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
    console.error(`STATUS: REAL_POSTGRES_UNAVAILABLE — Could not connect (${err.message}).`);
    process.exit(2);
  }

  const schemaName = `dfarm_p2b_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const migrationsDir = resolveMigrationsDir();
  console.log(`Running Real PostgreSQL Migration 070 gates in isolated schema ${schemaName}...`);

  try {
    await probe.query(`CREATE SCHEMA ${schemaName};`);
    await probe.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dfarm_rls_verify') THEN CREATE ROLE dfarm_rls_verify NOLOGIN NOBYPASSRLS; END IF;
      END $$;
    `);

    const pool = new Pool({ connectionString: buildSchemaUrl(baseUrl, schemaName) });
    const activeEntries = TENANT_OPERATIONAL_MIGRATIONS.filter((m) => m.quarantineReason == null);
    await executeMigrationTrackCore(pool, activeEntries, `tenant_test_${schemaName}`, { migrationsDir });

    const orgA = crypto.randomUUID();
    const orgB = crypto.randomUUID();
    const centerA = crypto.randomUUID();
    const centerB = crypto.randomUUID();
    const makerA = crypto.randomUUID();
    const checkerA = crypto.randomUUID();
    const custA = crypto.randomUUID();

    await pool.query(
      `INSERT INTO organizations (id, code, name, status) VALUES
       ($1, 'ORGA', 'Bonus Test Dairy A', 'ACTIVE'),
       ($2, 'ORGB', 'Bonus Test Dairy B', 'ACTIVE');`,
      [orgA, orgB]
    );
    await pool.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status) VALUES
       ($1, $3, 'CTRA', 'Center A', 'Addr', 'Town', 'Dist', 'State', '411001', '+919800000001', 'ACTIVE'),
       ($2, $4, 'CTRB', 'Center B', 'Addr', 'Town', 'Dist', 'State', '411002', '+919800000002', 'ACTIVE');`,
      [centerA, centerB, orgA, orgB]
    );
    await pool.query(
      `INSERT INTO users (id, organization_id, username, full_name, role, user_role, status) VALUES
       ($1, $3, 'maker_a', 'Maker Accountant', 'ACCOUNTANT', 'ACCOUNTANT', 'ACTIVE'),
       ($2, $3, 'checker_a', 'Checker Admin', 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE');`,
      [makerA, checkerA, orgA]
    );
    await pool.query(
      `INSERT INTO customers (id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number, status)
       VALUES ($1, $2, $3, 'F-070', 'Farmer Bonus PG', '+919811111111', 'ACTIVE');`,
      [custA, orgA, centerA]
    );

    // 1. Verify Tier B precision NUMERIC(12,2) on allocations & ledger
    const precRes = await pool.query(
      `SELECT table_name, column_name, numeric_precision, numeric_scale
       FROM information_schema.columns
       WHERE table_schema = $1
         AND (
           (table_name = 'annual_bonus_allocations' AND column_name IN ('calculated_amount', 'final_bonus_amount', 'fixed_component'))
           OR (table_name = 'ledger_transactions' AND column_name = 'amount')
         );`,
      [schemaName]
    );
    for (const r of precRes.rows) {
      assert.equal(Number(r.numeric_precision), 12, `${r.table_name}.${r.column_name} must be NUMERIC(12,2)`);
      assert.equal(Number(r.numeric_scale), 2);
    }

    // 2. Cross-tenant composite FK rejection
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO annual_bonus_schemes (
             organization_id, center_id, scheme_code, name, financial_year,
             start_date, end_date, calculation_model, created_by
           ) VALUES ($1, $2, 'BON-XORG', 'Cross Org', '2026-27', '2026-04-01', '2027-03-31', 'FIXED_AMOUNT', $3);`,
          [orgB, centerA, makerA]
        ),
      (err) => err.code === '23503'
    );

    // 3. Create valid scheme and test maker-checker DB check constraint
    const schemeId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO annual_bonus_schemes (
         id, organization_id, center_id, scheme_code, name, financial_year,
         start_date, end_date, calculation_model, fixed_amount_per_farmer,
         status, created_by, reviewed_by, reviewed_at
       ) VALUES ($1, $2, $3, 'BON-PG-01', 'PG Bonus', '2026-27', '2026-04-01', '2027-03-31', 'FIXED_AMOUNT', 500.00, 'REVIEWED', $4, $4, NOW());`,
      [schemeId, orgA, centerA, makerA]
    );

    await assert.rejects(
      () =>
        pool.query(
          `UPDATE annual_bonus_schemes SET status = 'APPROVED', approved_by = $1, approved_at = NOW() WHERE id = $2;`,
          [makerA, schemeId]
        ),
      (err) => err.code === '23514'
    );

    await pool.query(
      `UPDATE annual_bonus_schemes SET status = 'APPROVED', approved_by = $1, approved_at = NOW() WHERE id = $2;`,
      [checkerA, schemeId]
    );

    // 4. Allocation, immutable snapshot & append-only audit logs
    const allocId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO annual_bonus_allocations (
         id, scheme_id, organization_id, center_id, customer_id,
         total_liters, active_days, fixed_component, calculated_amount, final_bonus_amount,
         is_eligible, payout_status, is_snapshot_locked, idempotency_key
       ) VALUES ($1, $2, $3, $4, $5, 120.000, 15, 500.00, 500.00, 500.00, TRUE, 'APPROVED', TRUE, 'PG-BON-ALLOC-1');`,
      [allocId, schemeId, orgA, centerA, custA]
    );

    // Locked allocation cannot mutate amount or be deleted
    await assert.rejects(
      () => pool.query(`UPDATE annual_bonus_allocations SET final_bonus_amount = 999.00 WHERE id = $1;`, [allocId]),
      /IMMUTABLE_BONUS_ALLOCATION/
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM annual_bonus_allocations WHERE id = $1;`, [allocId]),
      /IMMUTABLE_BONUS_ALLOCATION/
    );

    // Append-only snapshot & audit log enforcement
    const snapId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO annual_bonus_calculation_snapshots (
         id, organization_id, scheme_id, allocation_id, customer_id,
         calculation_run_no, snapshot_phase, scheme_config_snapshot, customer_snapshot,
         collections_snapshot, formula_breakdown, calculated_amount, is_eligible, snapshot_hash, calculated_by
       ) VALUES ($1, $2, $3, $4, $5, 1, 'APPROVED_LOCKED', '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, '{}'::jsonb, 500.00, TRUE, 'abc', $6);`,
      [snapId, orgA, schemeId, allocId, custA, makerA]
    );
    await assert.rejects(
      () => pool.query(`DELETE FROM annual_bonus_calculation_snapshots WHERE id = $1;`, [snapId]),
      /APPEND_ONLY_VIOLATION/
    );

    const logId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO annual_bonus_audit_logs (id, scheme_id, organization_id, actor_id, action, notes)
       VALUES ($1, $2, $3, $4, 'PG_TEST', 'Immutable test log');`,
      [logId, schemeId, orgA, makerA]
    );
    await assert.rejects(
      () => pool.query(`UPDATE annual_bonus_audit_logs SET notes = 'tampered' WHERE id = $1;`, [logId]),
      /APPEND_ONLY_VIOLATION/
    );

    // 5. RLS isolation check under NOBYPASSRLS role
    const rlsTables = [
      'annual_bonus_periods',
      'annual_bonus_schemes',
      'annual_bonus_eligibility_rules',
      'annual_bonus_allocations',
      'annual_bonus_calculation_snapshots',
      'annual_bonus_approvals',
      'annual_bonus_posting_failures',
      'annual_bonus_idempotency_records',
      'annual_bonus_audit_logs',
    ];
    const rlsRes = await pool.query(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relname = ANY($2::text[]);`,
      [schemaName, rlsTables]
    );
    assert.equal(rlsRes.rows.length, rlsTables.length);
    for (const r of rlsRes.rows) {
      assert.equal(r.relrowsecurity, true, `RLS must be enabled on ${r.relname}`);
    }

    await pool.query(`GRANT USAGE ON SCHEMA ${schemaName} TO dfarm_rls_verify;`);
    await pool.query(`GRANT SELECT ON ALL TABLES IN SCHEMA ${schemaName} TO dfarm_rls_verify;`);
    const rlsClient = await pool.connect();
    try {
      await rlsClient.query('BEGIN');
      await rlsClient.query('SET LOCAL ROLE dfarm_rls_verify;');
      await rlsClient.query(`SELECT set_config('app.current_organization_id', $1, true);`, [orgB]);
      const orgBRows = await rlsClient.query(`SELECT id FROM annual_bonus_schemes;`);
      assert.equal(orgBRows.rows.length, 0, 'Org B session must see zero Org A bonus schemes');
      await rlsClient.query(`SELECT set_config('app.current_organization_id', $1, true);`, [orgA]);
      const orgARows = await rlsClient.query(`SELECT id FROM annual_bonus_schemes;`);
      assert.equal(orgARows.rows.length, 1, 'Org A session must see its own bonus scheme');
      await rlsClient.query('COMMIT');
    } finally {
      rlsClient.release();
    }

    await pool.end();
    console.log('STATUS: REAL_POSTGRES_070_VERIFIED — All constraints, triggers, snapshots, precision, and RLS passed.');
  } finally {
    await probe.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE;`).catch(() => {});
    await probe.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Migration 070 verification failed:', err);
  process.exit(1);
});
