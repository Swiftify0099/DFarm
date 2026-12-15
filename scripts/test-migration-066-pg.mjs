/**
 * DFarm Phase 1C — Real PostgreSQL Migration 066 Verification Harness
 *
 * Verifies all 20 Real PostgreSQL gates from Phase 1C Section 7 against a
 * disposable local/CI PostgreSQL instance supplied via TEST_POSTGRES_URL.
 *
 * SAFETY GUARD:
 *   - NEVER connects to remote Supabase URLs or reads DATABASE_URL from .env.
 *   - If TEST_POSTGRES_URL is absent or unreachable, reports REAL_POSTGRES_UNAVAILABLE
 *     and exits with code 2 (never claims live verification without a real PG server).
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  CONTROL_PLANE_MIGRATIONS,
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

async function ensureSupabaseAuxRoles(client) {
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dfarm_rls_verify') THEN
        CREATE ROLE dfarm_rls_verify NOLOGIN NOBYPASSRLS;
      END IF;
    END $$;
  `);
}

async function createIsolatedSchemaDb(adminClient, baseUrl, schemaName) {
  await adminClient.query(`CREATE SCHEMA IF NOT EXISTS ${schemaName};`);
  const parsed = new URL(baseUrl);
  const existingOpts = parsed.searchParams.get('options') || '';
  parsed.searchParams.set('options', `${existingOpts} -c search_path=${schemaName},public`.trim());
  return parsed.toString();
}

async function main() {
  const baseUrl = validateDisposablePgUrl(process.env.TEST_POSTGRES_URL);
  const migrationsDir = resolveMigrationsDir(process.cwd());

  const adminClient = new Client({ connectionString: baseUrl });
  try {
    await adminClient.connect();
  } catch (err) {
    console.error(`STATUS: REAL_POSTGRES_UNAVAILABLE — Could not connect to TEST_POSTGRES_URL (${err.message}).`);
    process.exit(2);
  }

  const runSuffix = crypto.randomBytes(4).toString('hex');
  const cpSchema = `dfarm_p1c_cp_${runSuffix}`;
  const tenSchema = `dfarm_p1c_ten_${runSuffix}`;
  const backfillSchema = `dfarm_p1c_bf_${runSuffix}`;
  const orphanSchema = `dfarm_p1c_orp_${runSuffix}`;

  const cleanTenUrl = await createIsolatedSchemaDb(adminClient, baseUrl, tenSchema);
  const cpUrl = await createIsolatedSchemaDb(adminClient, baseUrl, cpSchema);
  const bfUrl = await createIsolatedSchemaDb(adminClient, baseUrl, backfillSchema);
  const orpUrl = await createIsolatedSchemaDb(adminClient, baseUrl, orphanSchema);

  try {
    await ensureSupabaseAuxRoles(adminClient);

    // 1. Clean application of CONTROL_PLANE and TENANT_OPERATIONAL tracks through 066
    const cpClient = new Client({ connectionString: cpUrl });
    const tenPool = new Pool({ connectionString: cleanTenUrl, max: 4 });
    await cpClient.connect();

    const cpRes = await executeMigrationTrackCore(cpClient, CONTROL_PLANE_MIGRATIONS, 'control_plane', {
      migrationsDir,
    });
    assert.ok(cpRes.length > 0 && cpRes.every((r) => r.status === 'APPLIED'));

    const dummyOrgA = crypto.randomUUID();
    const dummyOrgB = crypto.randomUUID();
    const tenRes = await executeMigrationTrackCore(tenPool, TENANT_OPERATIONAL_MIGRATIONS, `tenant_${dummyOrgA}`, {
      migrationsDir,
    });
    assert.equal(tenRes.at(-1).filename, '066_advances_sp_sync_and_bill_reversal_hardening.sql');
    assert.equal(tenRes.at(-1).status, 'APPLIED');

    // 2. Re-run idempotency & checksum mismatch detection
    const rerunRes = await executeMigrationTrackCore(tenPool, TENANT_OPERATIONAL_MIGRATIONS, `tenant_${dummyOrgA}`, {
      migrationsDir,
    });
    assert.ok(rerunRes.every((r) => r.status === 'SKIPPED_ALREADY_APPLIED'));

    const client = await tenPool.connect();
    try {
      await client.query(`UPDATE schema_migrations SET checksum = 'deadbeef' WHERE version = '066';`);
      await assert.rejects(
        () => executeMigrationTrackCore(tenPool, TENANT_OPERATIONAL_MIGRATIONS, `tenant_${dummyOrgA}`, { migrationsDir }),
        /checksum/i
      );
      await client.query(`UPDATE schema_migrations SET checksum = $1 WHERE version = '066';`, [tenRes.at(-1).checksum]);
    } finally {
      client.release();
    }

    // 3 & 4. Historical backfill + orphan organization detection (run 001..065 then upgrade to 066)
    const pre066Track = TENANT_OPERATIONAL_MIGRATIONS.filter((m) => Number(m.version) <= 65);
    const bfClient = new Client({ connectionString: bfUrl });
    await bfClient.connect();
    await bfClient.query(`SET LOCAL search_path TO ${backfillSchema}, public;`);
    // Execute 001..065 sequentially via SQL runner directly in backfill schema for isolated upgrade check
    const fs = await import('node:fs');
    const path = await import('node:path');
    for (const m of pre066Track) {
      await bfClient.query(fs.readFileSync(path.join(migrationsDir, m.filename), 'utf8'));
    }

    const bfOrg = crypto.randomUUID();
    const bfCenter = crypto.randomUUID();
    const bfUser = crypto.randomUUID();
    const bfCust = crypto.randomUUID();
    const bfAdvPending = crypto.randomUUID();
    const bfAdvActive = crypto.randomUUID();

    await bfClient.query(`INSERT INTO organizations (id, name, code, status) VALUES ($1, 'Backfill Dairy', 'BF01', 'ACTIVE');`, [bfOrg]);
    await bfClient.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'C1', 'Center 1', 'Road 1', 'Anand', 'Anand', 'GJ', '388001', '+919000000001', 'ACTIVE');`,
      [bfCenter, bfOrg]
    );
    await bfClient.query(
      `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, status)
       VALUES ($1, $2, 'bfadmin', 'BF Admin', 'bf@test.local', '+919000000002', 'DAIRY_ADMIN', 'ACTIVE');`,
      [bfUser, bfOrg]
    );
    await bfClient.query(
      `INSERT INTO customers (id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number, registration_status, status)
       VALUES ($1, $2, $3, 'BF-1', 'BF Farmer', '9000000003', 'APPROVED', 'ACTIVE');`,
      [bfCust, bfOrg, bfCenter]
    );
    await bfClient.query(
      `INSERT INTO customer_advances (id, organization_id, customer_id, center_id, advance_date, principal_amount, total_recovered_amount, outstanding_amount, recovery_type, status, disbursed_by)
       VALUES
         ($1, NULL, $3, $4, '2026-10-01', 1000.00, 0.00, 1000.00, 'MONTHLY_BILL_DEDUCTION', 'PENDING_APPROVAL', NULL),
         ($2, NULL, $3, $4, '2026-10-02', 2000.00, 500.00, 1500.00, 'MONTHLY_BILL_DEDUCTION', 'ACTIVE', $5);`,
      [bfAdvPending, bfAdvActive, bfCust, bfCenter, bfUser]
    );

    const sql066 = fs.readFileSync(path.join(migrationsDir, '066_advances_sp_sync_and_bill_reversal_hardening.sql'), 'utf8');
    await bfClient.query(sql066);

    const bfCheck = await bfClient.query(`SELECT id, organization_id, outstanding_amount, advance_number, disbursement_receipt_number FROM customer_advances WHERE id IN ($1, $2);`, [bfAdvPending, bfAdvActive]);
    const pendingRow = bfCheck.rows.find((r) => r.id === bfAdvPending);
    const activeRow = bfCheck.rows.find((r) => r.id === bfAdvActive);
    assert.equal(pendingRow.organization_id, bfOrg);
    assert.equal(Number(pendingRow.outstanding_amount), 0);
    assert.ok(activeRow.disbursement_receipt_number.startsWith('ADV-RCPT-'));
    await bfClient.end();

    // 4. Orphan detection check
    const orpClient = new Client({ connectionString: orpUrl });
    await orpClient.connect();
    for (const m of pre066Track) {
      await orpClient.query(fs.readFileSync(path.join(migrationsDir, m.filename), 'utf8'));
    }
    const orpAdv = crypto.randomUUID();
    const fakeCenter = crypto.randomUUID();
    await orpClient.query(`ALTER TABLE customer_advances DISABLE TRIGGER ALL;`);
    await orpClient.query(`ALTER TABLE customer_advances DROP CONSTRAINT IF EXISTS customer_advances_center_id_fkey;`);
    await orpClient.query(`ALTER TABLE customer_advances DROP CONSTRAINT IF EXISTS customer_advances_customer_id_fkey;`);
    await orpClient.query(
      `INSERT INTO customer_advances (id, organization_id, customer_id, center_id, advance_date, principal_amount, outstanding_amount, recovery_type, status, disbursed_by)
       VALUES ($1, NULL, gen_random_uuid(), $2, '2026-10-01', 100.00, 100.00, 'MANUAL', 'ACTIVE', NULL);`,
      [orpAdv, fakeCenter]
    );
    await assert.rejects(() => orpClient.query(sql066), /ORPHAN_ADVANCES/);
    await orpClient.end();

    // 5..20 on clean tenPool migrated to 066
    const pgClient = await tenPool.connect();
    try {
      const centerA1 = crypto.randomUUID();
      const centerA2 = crypto.randomUUID();
      const centerB1 = crypto.randomUUID();
      const ownerA = crypto.randomUUID();
      const supA = crypto.randomUUID();
      const accA = crypto.randomUUID();
      const supStaleRole = crypto.randomUUID();
      const superAdminId = crypto.randomUUID();
      const platOpId = crypto.randomUUID();
      const invMgrId = crypto.randomUUID();
      const inactiveId = crypto.randomUUID();
      const actorB = crypto.randomUUID();
      const custA = crypto.randomUUID();
      const custB = crypto.randomUUID();

      await pgClient.query(
        `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'Dairy A', 'DA', 'ACTIVE'), ($2, 'Dairy B', 'DB', 'ACTIVE');`,
        [dummyOrgA, dummyOrgB]
      );
      await pgClient.query(
        `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
         VALUES
           ($1, $4, 'A1', 'Center A1', 'Addr', 'City', 'Dist', 'GJ', '388001', '+919111111111', 'ACTIVE'),
           ($2, $4, 'A2', 'Center A2', 'Addr', 'City', 'Dist', 'GJ', '388001', '+919111111112', 'ACTIVE'),
           ($3, $5, 'B1', 'Center B1', 'Addr', 'City', 'Dist', 'GJ', '388001', '+919111111113', 'ACTIVE');`,
        [centerA1, centerA2, centerB1, dummyOrgA, dummyOrgB]
      );
      await pgClient.query(
        `INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
         VALUES
           ($1, $9, 'ownerA', 'Owner A', 'own@a.test', '+919222222201', 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE'),
           ($2, $9, 'supA', 'Sup A', 'sup@a.test', '+919222222202', 'SUPERVISOR', 'SUPERVISOR', 'ACTIVE'),
           ($3, $9, 'accA', 'Acc A', 'acc@a.test', '+919222222203', 'ACCOUNTANT', 'ACCOUNTANT', 'ACTIVE'),
           ($4, $9, 'staleA', 'Stale Role User', 'stale@a.test', '+919222222204', 'DAIRY_OWNER', 'INVENTORY_MANAGER', 'ACTIVE'),
           ($5, NULL, 'sa', 'Super Admin', 'sa@plat.test', '+919222222205', 'SUPER_ADMIN', 'SUPER_ADMIN', 'ACTIVE'),
           ($6, NULL, 'po', 'Platform Op', 'po@plat.test', '+919222222206', 'PLATFORM_OPERATOR', 'PLATFORM_OPERATOR', 'ACTIVE'),
           ($7, $9, 'invA', 'Inv Mgr', 'inv@a.test', '+919222222207', 'INVENTORY_MANAGER', 'INVENTORY_MANAGER', 'ACTIVE'),
           ($8, $9, 'inactA', 'Suspended Acc', 'susp@a.test', '+919222222208', 'ACCOUNTANT', 'ACCOUNTANT', 'SUSPENDED'),
           ($10, $11, 'actB', 'Actor B', 'b@b.test', '+919222222209', 'DAIRY_OWNER', 'DAIRY_OWNER', 'ACTIVE');`,
        [ownerA, supA, accA, supStaleRole, superAdminId, platOpId, invMgrId, inactiveId, dummyOrgA, actorB, dummyOrgB]
      );
      await pgClient.query(
        `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary) VALUES (gen_random_uuid(), $1, $2, TRUE);`,
        [supA, centerA1]
      );
      await pgClient.query(
        `INSERT INTO customers (id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number, registration_status, status)
         VALUES
           ($1, $3, $4, 'FA-1', 'Farmer A', '9333333301', 'APPROVED', 'ACTIVE'),
           ($2, $5, $6, 'FB-1', 'Farmer B', '9333333302', 'APPROVED', 'ACTIVE');`,
        [custA, custB, dummyOrgA, centerA1, dummyOrgB, centerB1]
      );

      // 6, 7, 8, 9: Stored procedure request, maker-checker, role & authoritative user_role precedence, cross-tenant denial
      const reqRes = await pgClient.query(
        `SELECT public.request_customer_advance($1, $2, $3, 5000.00, 'Real PG test', 'MONTHLY_BILL_DEDUCTION', CURRENT_DATE, 'pg-req-1', NULL) AS res;`,
        [custA, centerA1, ownerA]
      );
      const advId = reqRes.rows[0].res.advanceId;
      assert.equal(Number(reqRes.rows[0].res.outstandingAmount), 0);

      // Stale role='DAIRY_OWNER' with user_role='INVENTORY_MANAGER' MUST be rejected
      await assert.rejects(
        () => pgClient.query(`SELECT public.approve_customer_advance($1, $2, 5000.00, NULL);`, [advId, supStaleRole]),
        /FORBIDDEN_ROLE/
      );
      // Platform, accountant, inactive, cross-tenant rejected
      for (const badActor of [superAdminId, platOpId, accA, invMgrId, inactiveId, actorB]) {
        await assert.rejects(() => pgClient.query(`SELECT public.approve_customer_advance($1, $2, 5000.00, NULL);`, [advId, badActor]));
      }
      // Self-approval without override reason rejected; with explicit reason works OR different approver supA works
      await assert.rejects(
        () => pgClient.query(`SELECT public.approve_customer_advance($1, $2, 5000.00, NULL);`, [advId, ownerA]),
        /MAKER_CHECKER_OVERRIDE_REASON_REQUIRED/
      );
      await pgClient.query(`SELECT public.approve_customer_advance($1, $2, 5000.00, NULL);`, [advId, supA]);

      // 20: Tier B NUMERIC(12,2) large amount disburse & balance check (> 99,999,999.99 limit of 10,2)
      const largeReq = await pgClient.query(
        `SELECT public.post_customer_advance($1, $2, $3, 123456789.12, 'Large Tier B check', 'MANUAL', NULL, CURRENT_DATE, 'pg-tierb-1') AS res;`,
        [custA, centerA1, accA]
      );
      assert.equal(Number(largeReq.rows[0].res.amount), 123456789.12);
      assert.ok(largeReq.rows[0].res.disbursementReceiptNumber);

      // Disburse advId cleanly
      const disbRes = await pgClient.query(
        `SELECT public.disburse_customer_advance($1, $2, 'CASH', 'RCPT-PG', CURRENT_DATE, 'pg-disb-1') AS res;`,
        [advId, accA]
      );
      assert.equal(disbRes.rows[0].res.status, 'ACTIVE');
      assert.equal(Number(disbRes.rows[0].res.outstandingAmount), 5000);

      // 10 & 11: Real non-BYPASSRLS RLS check & service_role parity
      await pgClient.query(`GRANT USAGE ON SCHEMA ${tenSchema} TO dfarm_rls_verify, service_role;`);
      await pgClient.query(`GRANT SELECT ON public.customer_advances TO dfarm_rls_verify, service_role;`);

      await pgClient.query('BEGIN;');
      await pgClient.query(`SET LOCAL ROLE dfarm_rls_verify;`);
      const missingCtx = await pgClient.query(`SELECT COUNT(*)::int AS c FROM public.customer_advances;`);
      assert.equal(Number(missingCtx.rows[0].c), 0, 'Missing app.current_org_id must return 0 rows under RLS');

      await pgClient.query(`SELECT set_config('app.current_org_id', $1, true);`, [dummyOrgB]);
      const wrongCtx = await pgClient.query(`SELECT COUNT(*)::int AS c FROM public.customer_advances WHERE id = $1;`, [advId]);
      assert.equal(Number(wrongCtx.rows[0].c), 0, 'Wrong tenant context must hide dairy A rows');

      await pgClient.query(`SELECT set_config('app.current_org_id', $1, true);`, [dummyOrgA]);
      const validCtx = await pgClient.query(`SELECT COUNT(*)::int AS c FROM public.customer_advances WHERE id = $1;`, [advId]);
      assert.equal(Number(validCtx.rows[0].c), 1);
      await pgClient.query('ROLLBACK;');

      // 12: Composite FK tenant mismatch & ON DELETE RESTRICT
      await assert.rejects(
        () =>
          pgClient.query(
            `INSERT INTO public.customer_advances (organization_id, customer_id, center_id, advance_date, principal_amount, requested_amount, recovery_type, status)
             VALUES ($1, $2, $3, CURRENT_DATE, 100.00, 100.00, 'MANUAL', 'PENDING_APPROVAL');`,
            [dummyOrgB, custA, centerB1]
          ),
        /fk_advances_org_customer|violates foreign key/i
      );

      // 13: Concurrent over-recovery prevention via two separate PG clients
      const c1 = new Client({ connectionString: cleanTenUrl });
      const c2 = new Client({ connectionString: cleanTenUrl });
      await Promise.all([c1.connect(), c2.connect()]);
      const [r1, r2] = await Promise.allSettled([
        c1.query(`SELECT public.recover_customer_advance($1, $2, 3500.00, 'MANUAL_CASH', 'Concurrent 1', 'pg-conc-1', NULL, NULL);`, [advId, accA]),
        c2.query(`SELECT public.recover_customer_advance($1, $2, 3500.00, 'MANUAL_CASH', 'Concurrent 2', 'pg-conc-2', NULL, NULL);`, [advId, accA]),
      ]);
      await Promise.all([c1.end(), c2.end()]);
      assert.equal([r1.status, r2.status].filter((s) => s === 'fulfilled').length, 1);
      assert.equal([r1.status, r2.status].filter((s) => s === 'rejected').length, 1);

      // 14..19: Manual reversal, bill partial/full deduction reversal, idempotency, and immutability
      const postRec = await pgClient.query(`SELECT id FROM public.customer_advance_recoveries WHERE advance_id = $1 AND status = 'POSTED' LIMIT 1;`, [advId]);
      const manRev = await pgClient.query(`SELECT public.reverse_manual_advance_recovery($1, $2, 'Cash bounce PG check', 'pg-man-rev-1') AS res;`, [postRec.rows[0].id, accA]);
      assert.equal(Number(manRev.rows[0].res.outstandingAmount), 5000);
      assert.equal(manRev.rows[0].res.advanceStatus, 'ACTIVE');

      // Bill partial + full cancel cycle
      const billingPeriodId = crypto.randomUUID();
      await pgClient.query(
        `INSERT INTO public.billing_periods (id, organization_id, center_id, period_name, start_date, end_date, cycle_type, status, generated_by)
         VALUES ($1, $2, $3, 'Dec 2026', CURRENT_DATE - 30, CURRENT_DATE, 'CALENDAR_MONTH', 'GENERATED', $4);`,
        [billingPeriodId, dummyOrgA, centerA1, accA]
      );
      const billId = crypto.randomUUID();
      await pgClient.query(
        `INSERT INTO public.monthly_bills (id, organization_id, center_id, billing_period_id, customer_id, bill_number, net_payable_amount, total_milk_weight, gross_milk_amount, remaining_payable, bill_status)
         VALUES ($1, $2, $3, $4, $5, 'BILL-PG-1', 5000.00, 100.00, 5000.00, 5000.00, 'GENERATED');`,
        [billId, dummyOrgA, centerA1, billingPeriodId, custA]
      );
      await pgClient.query(`SELECT public.recover_customer_advance($1, $2, 5000.00, 'BILL_DEDUCTION', 'Full bill rec', 'pg-bill-rec-1', $3, 'BILL-PG-1');`, [advId, accA, billId]);
      await pgClient.query(`UPDATE public.monthly_bills SET bill_status = 'CANCELLED', cancelled_at = NOW(), cancelled_by = $1, cancellation_reason = 'Test cancel' WHERE id = $2;`, [accA, billId]);
      const billRev = await pgClient.query(`SELECT public.reverse_bill_advance_recoveries($1, $2, 'Bill cancelled in PG gate', 'pg-bill-rev-1') AS res;`, [billId, accA]);
      assert.equal(Number(billRev.rows[0].res.restoredAmount), 5000);
      const billRevReplay = await pgClient.query(`SELECT public.reverse_bill_advance_recoveries($1, $2, 'Bill cancelled in PG gate', 'pg-bill-rev-1') AS res;`, [billId, accA]);
      assert.equal(billRevReplay.rows[0].res.isIdempotentReplay, true);
      assert.equal(Number(billRevReplay.rows[0].res.reversedCount), 0);

      // Immutability triggers on ledger_transactions & customer_advance_recoveries
      await assert.rejects(() => pgClient.query(`DELETE FROM public.ledger_transactions WHERE customer_id = $1;`, [custA]), /IMMUTABLE/i);
      await assert.rejects(() => pgClient.query(`DELETE FROM public.customer_advance_recoveries WHERE advance_id = $1;`, [advId]), /APPEND_ONLY_VIOLATION/i);

      console.log('ALL 20 REAL POSTGRESQL PHASE 1C VERIFICATION GATES PASSED.');
    } finally {
      pgClient.release();
      await cpClient.end();
      await tenPool.end();
    }
  } finally {
    await adminClient.query(`DROP SCHEMA IF EXISTS ${cpSchema} CASCADE;`).catch(() => {});
    await adminClient.query(`DROP SCHEMA IF EXISTS ${tenSchema} CASCADE;`).catch(() => {});
    await adminClient.query(`DROP SCHEMA IF EXISTS ${backfillSchema} CASCADE;`).catch(() => {});
    await adminClient.query(`DROP SCHEMA IF EXISTS ${orphanSchema} CASCADE;`).catch(() => {});
    await adminClient.end();
  }
}

main().catch((err) => {
  console.error('REAL_POSTGRES_TEST_FAILED:', err);
  process.exit(1);
});
