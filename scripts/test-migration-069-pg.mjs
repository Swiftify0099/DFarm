/**
 * DFarm Phase 0A.1 — Real PostgreSQL Migration 069 Verification Harness
 *
 * Verifies against a disposable local/CI PostgreSQL instance (TEST_POSTGRES_URL):
 *   A. Migration Integrity: Catalog validation & clean-DB execution of CONTROL_PLANE 001..069,
 *      idempotent re-run, checksum verification, tables, constraints, partial indexes, triggers, policies.
 *   B. Device-Limit Enforcement: PRIMARY -> SECONDARY -> 3rd rejected (P0001/23505), duplicate active
 *      slot rejection, multi-person independence, revoked slot release & reuse, un-revoke guard.
 *   C. Concurrency: Competing transactions on separate connections WITHOUT harness locks, proving
 *      the migration trigger acquires FOR UPDATE on `global_mobile_app_identities` (55P03 NOWAIT probe),
 *      serializes competing registrations, rejects loser after commit, and lets waiter succeed on rollback.
 *   D. RLS & Grants: Verifies table privileges (`has_table_privilege`) and RLS policies for
 *      PUBLIC, `anon`, `authenticated`, `authenticator`, and `service_role`; tests live denied
 *      SELECT/INSERT/UPDATE/DELETE/TRUNCATE and permitted `service_role` operations.
 *   E. Session & Revocation: Exercises real backend `PersonalDeviceService`, `HmacJwtTokenService`,
 *      `TokenRevocationService`, `resolveVerifiedPresentationUser`, and `RefreshTokenUseCase` against
 *      the disposable PostgreSQL database (`REQUIRE_REAL_POSTGRES=1`), verifying session binding,
 *      JTI + session_version invalidation, station `deviceId` separation, and PRIMARY continuity.
 *
 * SAFETY GUARD:
 *   - NEVER connects to remote Supabase URLs or reads DATABASE_URL from .env.
 *   - Exits with code 2 and STATUS: REAL_POSTGRES_UNAVAILABLE when TEST_POSTGRES_URL is absent/unreachable.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import pg from 'pg';
import {
  CONTROL_PLANE_MIGRATIONS,
  executeMigrationTrackCore,
  resolveMigrationsDir,
  validateMigrationsDirectory,
} from '../packages/database/dist/index.js';

const { Client, Pool } = pg;

const EXPECTED_069_TABLES = [
  'unified_otp_challenges',
  'global_mobile_app_identities',
  'global_mobile_app_devices',
  'global_mobile_app_sessions',
  'global_mobile_app_device_events',
  'global_mobile_app_security_alerts',
  'staff_invitations',
];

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

function buildDatabaseUrl(baseUrl, dbName) {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  url.searchParams.delete('options');
  return url.toString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function ensureSupabaseRolesAndDefaults(client) {
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN BYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN
        CREATE ROLE authenticator NOINHERIT LOGIN NOBYPASSRLS;
      END IF;
    END $$;
  `);
  await client.query(`GRANT anon, authenticated, service_role TO authenticator;`).catch(() => {});
  await client.query(`GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;`);
  // Simulate Supabase's auto_expose_new_tables default grants so this test proves 069 revokes them
  await client.query(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;`
  );
  await client.query(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;`
  );
}

async function runGateA_MigrationIntegrity(pool, migrationsDir) {
  console.log('  [Gate A] Validating migration catalog & executing CONTROL_PLANE 001..069...');
  const catalogSummary = validateMigrationsDirectory(migrationsDir);
  assert.ok(catalogSummary.activeEntries >= 69, 'Expected at least 69 active catalog entries');
  const reg069 = CONTROL_PLANE_MIGRATIONS.find((m) => m.version === '069');
  assert.equal(reg069?.filename, '069_unified_identity_and_personal_devices.sql');

  const applyResults = await executeMigrationTrackCore(
    pool,
    CONTROL_PLANE_MIGRATIONS,
    'control_plane',
    { migrationsDir }
  );
  assert.equal(applyResults.length, CONTROL_PLANE_MIGRATIONS.length);
  assert.ok(applyResults.every((r) => r.status === 'APPLIED'));
  const res069 = applyResults.find((r) => r.version === '069');
  assert.equal(res069?.status, 'APPLIED');
  assert.ok(res069?.checksum && res069.checksum.length === 64);

  // Re-run idempotency
  const rerunResults = await executeMigrationTrackCore(
    pool,
    CONTROL_PLANE_MIGRATIONS,
    'control_plane',
    { migrationsDir }
  );
  assert.ok(rerunResults.every((r) => r.status === 'SKIPPED_ALREADY_APPLIED' && !r.checksumMismatch));

  // Checksum mismatch detection
  await pool.query(`UPDATE schema_migrations SET checksum = 'deadbeef' WHERE version = '069';`);
  const mismatchResults = await executeMigrationTrackCore(
    pool,
    CONTROL_PLANE_MIGRATIONS,
    'control_plane',
    { migrationsDir }
  );
  const mismatch069 = mismatchResults.find((r) => r.version === '069');
  assert.equal(mismatch069?.checksumMismatch, true, 'Expected checksumMismatch=true on tampered 069 checksum');
  await pool.query(`UPDATE schema_migrations SET checksum = $1 WHERE version = '069';`, [res069.checksum]);

  // Verify all 7 tables
  const tblRes = await pool.query(
    `SELECT tablename, rowsecurity
     FROM pg_tables
     WHERE schemaname = 'public' AND tablename = ANY($1::text[])
     ORDER BY tablename;`,
    [EXPECTED_069_TABLES]
  );
  assert.equal(tblRes.rows.length, 7);
  for (const r of tblRes.rows) {
    assert.equal(r.rowsecurity, true, `rowsecurity must be true on ${r.tablename}`);
  }

  // Verify partial unique indexes on global_mobile_app_devices
  const idxRes = await pool.query(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'global_mobile_app_devices';`
  );
  const idxNames = new Set(idxRes.rows.map((r) => r.indexname));
  for (const expectedIdx of [
    'uq_mobile_device_active_primary',
    'uq_mobile_device_active_secondary',
    'uq_mobile_device_active_installation',
    'uq_mobile_device_active_credential',
    'uq_mobile_device_active_pubkey',
    'idx_mobile_devices_person_status',
  ]) {
    assert.ok(idxNames.has(expectedIdx), `Missing expected index ${expectedIdx}`);
  }

  // Verify triggers
  const trgRes = await pool.query(
    `SELECT tgrelid::regclass::text AS tbl, tgname
     FROM pg_trigger
     WHERE NOT tgisinternal
       AND tgrelid::regclass::text = ANY($1::text[]);`,
    [EXPECTED_069_TABLES]
  );
  const trgNames = new Set(trgRes.rows.map((r) => r.tgname));
  for (const expectedTrg of [
    'trg_enforce_max_two_active_mobile_devices',
    'set_global_mobile_identities_updated_at',
    'set_global_mobile_devices_updated_at',
    'set_staff_invitations_updated_at',
  ]) {
    assert.ok(trgNames.has(expectedTrg), `Missing expected trigger ${expectedTrg}`);
  }

  // Verify constraints
  const conRes = await pool.query(
    `SELECT conname FROM pg_constraint WHERE conrelid = 'public.global_mobile_app_devices'::regclass;`
  );
  const conNames = new Set(conRes.rows.map((r) => r.conname));
  for (const expectedCon of [
    'chk_mobile_device_slot',
    'chk_mobile_device_status',
    'chk_mobile_device_platform',
    'chk_mobile_device_revocation_state',
  ]) {
    assert.ok(conNames.has(expectedCon), `Missing expected constraint ${expectedCon}`);
  }
}

async function runGateB_DeviceLimitEnforcement(pool) {
  console.log('  [Gate B] Testing device-limit constraints, partial indexes & slot reuse...');
  const personA = crypto.randomUUID();
  const personB = crypto.randomUUID();
  await pool.query(
    `INSERT INTO global_mobile_app_identities (id, normalized_mobile_number, status)
     VALUES ($1, '+919876543210', 'ACTIVE'), ($2, '+919876543211', 'ACTIVE');`,
    [personA, personB]
  );

  // 1. First device -> PRIMARY
  const devA1 = crypto.randomUUID();
  await pool.query(
    `INSERT INTO global_mobile_app_devices (
       id, person_id, installation_id, slot, status, credential_hash, public_key, platform
     ) VALUES ($1, $2, 'inst-a1', 'PRIMARY', 'ACTIVE', 'cred-a1', 'pub-a1', 'ANDROID');`,
    [devA1, personA]
  );

  // 2. Duplicate active PRIMARY rejected by uq_mobile_device_active_primary (23505)
  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO global_mobile_app_devices (
           id, person_id, installation_id, slot, status, credential_hash, platform
         ) VALUES ($1, $2, 'inst-a-dup-pri', 'PRIMARY', 'ACTIVE', 'cred-a-dup-pri', 'ANDROID');`,
        [crypto.randomUUID(), personA]
      ),
    (err) => err.code === '23505'
  );

  // 3. Second device -> SECONDARY
  const devA2 = crypto.randomUUID();
  await pool.query(
    `INSERT INTO global_mobile_app_devices (
       id, person_id, installation_id, slot, status, credential_hash, public_key, platform
     ) VALUES ($1, $2, 'inst-a2', 'SECONDARY', 'ACTIVE', 'cred-a2', 'pub-a2', 'IOS');`,
    [devA2, personA]
  );

  // 4. Duplicate active SECONDARY and 3rd active device rejected
  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO global_mobile_app_devices (
           id, person_id, installation_id, slot, status, credential_hash, platform
         ) VALUES ($1, $2, 'inst-a3', 'SECONDARY', 'ACTIVE', 'cred-a3', 'ANDROID');`,
        [crypto.randomUUID(), personA]
      ),
    (err) => err.code === 'P0001' || err.code === '23505'
  );

  // 5. Revocation state CHECK constraint rejects inconsistent ACTIVE/REVOKED rows
  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO global_mobile_app_devices (
           id, person_id, installation_id, slot, status, credential_hash, platform, revoked_at
         ) VALUES ($1, $2, 'inst-bad-chk', 'SECONDARY', 'REVOKED', 'cred-bad-chk', 'ANDROID', NULL);`,
        [crypto.randomUUID(), personB]
      ),
    (err) => err.code === '23514'
  );

  // 6. Person B independently gets their own PRIMARY + SECONDARY, but cannot steal Person A's active proof
  const devB1 = crypto.randomUUID();
  const devB2 = crypto.randomUUID();
  await pool.query(
    `INSERT INTO global_mobile_app_devices (
       id, person_id, installation_id, slot, status, credential_hash, platform
     ) VALUES ($1, $3, 'inst-b1', 'PRIMARY', 'ACTIVE', 'cred-b1', 'ANDROID'),
              ($2, $3, 'inst-b2', 'SECONDARY', 'ACTIVE', 'cred-b2', 'ANDROID');`,
    [devB1, devB2, personB]
  );

  await assert.rejects(
    () =>
      pool.query(
        `INSERT INTO global_mobile_app_devices (
           id, person_id, installation_id, slot, status, credential_hash, platform
         ) VALUES ($1, $2, 'inst-a1', 'PRIMARY', 'ACTIVE', 'cred-steal', 'ANDROID');`,
        [crypto.randomUUID(), crypto.randomUUID()]
      ),
    (err) => err.code === '23505' || err.code === '23503'
  );

  // 7. Revoked device frees SECONDARY slot for reuse & un-revoking a 3rd device is blocked by trigger
  await pool.query(
    `UPDATE global_mobile_app_devices
     SET status = 'REVOKED', revoked_at = NOW(), revocation_reason = 'Gate B test'
     WHERE id = $1;`,
    [devA2]
  );
  const cntAfterRevoke = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM global_mobile_app_devices WHERE person_id = $1 AND status = 'ACTIVE';`,
    [personA]
  );
  assert.equal(cntAfterRevoke.rows[0].cnt, 1);

  const devA3 = crypto.randomUUID();
  await pool.query(
    `INSERT INTO global_mobile_app_devices (
       id, person_id, installation_id, slot, status, credential_hash, platform
     ) VALUES ($1, $2, 'inst-a3-reuse', 'SECONDARY', 'ACTIVE', 'cred-a3-reuse', 'ANDROID');`,
    [devA3, personA]
  );

  await assert.rejects(
    () =>
      pool.query(
        `UPDATE global_mobile_app_devices SET status = 'ACTIVE', revoked_at = NULL WHERE id = $1;`,
        [devA2]
      ),
    (err) => err.code === 'P0001' || err.code === '23505'
  );
}

async function runGateC_Concurrency(dbUrl) {
  console.log('  [Gate C] Testing real PostgreSQL trigger FOR UPDATE serialization & rollback/retry...');
  const personC = crypto.randomUUID();
  const personD = crypto.randomUUID();

  const setupClient = new Client({ connectionString: dbUrl });
  await setupClient.connect();
  try {
    await setupClient.query(
      `INSERT INTO global_mobile_app_identities (id, normalized_mobile_number, status)
       VALUES ($1, '+919876543212', 'ACTIVE'), ($2, '+919876543213', 'ACTIVE');`,
      [personC, personD]
    );
    await setupClient.query(
      `INSERT INTO global_mobile_app_devices (
         id, person_id, installation_id, slot, status, credential_hash, platform
       ) VALUES ($1, $2, 'inst-c-pri', 'PRIMARY', 'ACTIVE', 'cred-c-pri', 'ANDROID');`,
      [crypto.randomUUID(), personC]
    );

    // 1. Prove the trigger ITSELF acquires FOR UPDATE on global_mobile_app_identities (no harness lock!)
    const tx1 = new Client({ connectionString: dbUrl });
    const tx2 = new Client({ connectionString: dbUrl });
    const lockProbe = new Client({ connectionString: dbUrl });
    await Promise.all([tx1.connect(), tx2.connect(), lockProbe.connect()]);

    try {
      await tx1.query('BEGIN;');
      await tx1.query(
        `INSERT INTO global_mobile_app_devices (
           id, person_id, installation_id, slot, status, credential_hash, platform
         ) VALUES ($1, $2, 'inst-c-sec-1', 'SECONDARY', 'ACTIVE', 'cred-c-sec-1', 'ANDROID');`,
        [crypto.randomUUID(), personC]
      );

      // Lock probe without waiting must hit 55P03 lock_not_available because the trigger locked personC
      await lockProbe.query('BEGIN;');
      await assert.rejects(
        () => lockProbe.query(`SELECT id FROM global_mobile_app_identities WHERE id = $1 FOR UPDATE NOWAIT;`, [personC]),
        (err) => err.code === '55P03',
        'Trigger must acquire FOR UPDATE lock on global_mobile_app_identities row'
      );
      await lockProbe.query('ROLLBACK;');

      // Competing tx2 inserts SECONDARY without any harness lock -> must block until tx1 commits!
      let tx2Settled = false;
      const tx2Promise = (async () => {
        await tx2.query('BEGIN;');
        try {
          await tx2.query(
            `INSERT INTO global_mobile_app_devices (
               id, person_id, installation_id, slot, status, credential_hash, platform
             ) VALUES ($1, $2, 'inst-c-sec-2', 'SECONDARY', 'ACTIVE', 'cred-c-sec-2', 'ANDROID');`,
            [crypto.randomUUID(), personC]
          );
          await tx2.query('COMMIT;');
          return { ok: true };
        } catch (err) {
          await tx2.query('ROLLBACK;').catch(() => {});
          return { ok: false, code: err.code, message: err.message };
        } finally {
          tx2Settled = true;
        }
      })();

      await sleep(200);
      assert.equal(tx2Settled, false, 'tx2 must stay serialized behind tx1 trigger FOR UPDATE lock until COMMIT');

      await tx1.query('COMMIT;');
      const tx2Result = await tx2Promise;
      assert.equal(tx2Result.ok, false, 'tx2 must be rejected after tx1 commits');
      assert.equal(tx2Result.code, 'P0001', `Expected P0001 DEVICE_LIMIT_REACHED, got ${JSON.stringify(tx2Result)}`);
    } finally {
      await Promise.all([tx1.end().catch(() => {}), tx2.end().catch(() => {}), lockProbe.end().catch(() => {})]);
    }

    // 2. Rollback & retry: when tx3 rolls back, serialized waiter tx4 succeeds and commits
    await setupClient.query(
      `UPDATE global_mobile_app_devices
       SET status = 'REVOKED', revoked_at = NOW(), revocation_reason = 'Reset for rollback test'
       WHERE person_id = $1 AND slot = 'SECONDARY' AND status = 'ACTIVE';`,
      [personC]
    );

    const tx3 = new Client({ connectionString: dbUrl });
    const tx4 = new Client({ connectionString: dbUrl });
    await Promise.all([tx3.connect(), tx4.connect()]);
    try {
      await tx3.query('BEGIN;');
      await tx3.query(
        `INSERT INTO global_mobile_app_devices (
           id, person_id, installation_id, slot, status, credential_hash, platform
         ) VALUES ($1, $2, 'inst-c-rb-3', 'SECONDARY', 'ACTIVE', 'cred-c-rb-3', 'ANDROID');`,
        [crypto.randomUUID(), personC]
      );

      let tx4Settled = false;
      const tx4Promise = (async () => {
        await tx4.query('BEGIN;');
        try {
          await tx4.query(
            `INSERT INTO global_mobile_app_devices (
               id, person_id, installation_id, slot, status, credential_hash, platform
             ) VALUES ($1, $2, 'inst-c-rb-4', 'SECONDARY', 'ACTIVE', 'cred-c-rb-4', 'ANDROID');`,
            [crypto.randomUUID(), personC]
          );
          await tx4.query('COMMIT;');
          return { ok: true };
        } catch (err) {
          await tx4.query('ROLLBACK;').catch(() => {});
          return { ok: false, code: err.code, message: err.message };
        } finally {
          tx4Settled = true;
        }
      })();

      await sleep(200);
      assert.equal(tx4Settled, false, 'tx4 must wait on tx3 trigger FOR UPDATE lock');
      await tx3.query('ROLLBACK;');
      const tx4Result = await tx4Promise;
      assert.equal(tx4Result.ok, true, `Expected tx4 to succeed after tx3 rollback, got ${JSON.stringify(tx4Result)}`);
    } finally {
      await Promise.all([tx3.end().catch(() => {}), tx4.end().catch(() => {})]);
    }

    const finalCnt = await setupClient.query(
      `SELECT COUNT(*)::int AS cnt FROM global_mobile_app_devices WHERE person_id = $1 AND status = 'ACTIVE';`,
      [personC]
    );
    assert.equal(finalCnt.rows[0].cnt, 2);

    // 3. Concurrent PRIMARY registration race on fresh personD (without harness lock)
    const tx5 = new Client({ connectionString: dbUrl });
    const tx6 = new Client({ connectionString: dbUrl });
    await Promise.all([tx5.connect(), tx6.connect()]);
    try {
      const attemptPri = async (client, suffix) => {
        await client.query('BEGIN;');
        try {
          await client.query(
            `INSERT INTO global_mobile_app_devices (
               id, person_id, installation_id, slot, status, credential_hash, platform
             ) VALUES ($1, $2, $3, 'PRIMARY', 'ACTIVE', $4, 'ANDROID');`,
            [crypto.randomUUID(), personD, `inst-d-${suffix}`, `cred-d-${suffix}`]
          );
          await client.query('COMMIT;');
          return 'OK';
        } catch (err) {
          await client.query('ROLLBACK;').catch(() => {});
          return err.code || err.message;
        }
      };
      const results = await Promise.all([attemptPri(tx5, '1'), attemptPri(tx6, '2')]);
      assert.equal(results.filter((r) => r === 'OK').length, 1, `Expected 1 winner in PRIMARY race: ${results}`);
      assert.equal(results.filter((r) => r === '23505').length, 1, `Expected 23505 loser in PRIMARY race: ${results}`);
    } finally {
      await Promise.all([tx5.end().catch(() => {}), tx6.end().catch(() => {})]);
    }
  } finally {
    await setupClient.end().catch(() => {});
  }
}

async function runGateD_RlsAndGrants(pool) {
  console.log('  [Gate D] Testing RLS policies, table grants, anon/authenticated denials & service_role...');
  // 1. Inspect policies across all 7 tables
  const polRes = await pool.query(
    `SELECT tablename, policyname, roles::text AS roles, cmd, qual, with_check
     FROM pg_policies
     WHERE schemaname = 'public' AND tablename = ANY($1::text[])
     ORDER BY tablename, policyname;`,
    [EXPECTED_069_TABLES]
  );
  for (const tbl of EXPECTED_069_TABLES) {
    const tblPolicies = polRes.rows.filter((r) => r.tablename === tbl);
    assert.ok(
      tblPolicies.some((p) => p.policyname === 'deny_all_non_service' && p.qual === 'false'),
      `Missing deny_all_non_service on ${tbl}`
    );
    assert.ok(
      tblPolicies.some((p) => p.policyname === 'service_role_full_access' && p.qual === 'true'),
      `Missing service_role_full_access on ${tbl}`
    );
  }

  // 2. Verify exact table grants for PUBLIC, anon, authenticated, service_role
  for (const tbl of EXPECTED_069_TABLES) {
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) {
      for (const role of ['public', 'anon', 'authenticated']) {
        const privRes = await pool.query(
          `SELECT pg_catalog.has_table_privilege($1, $2, $3) AS has_priv;`,
          [role, `public.${tbl}`, priv]
        );
        assert.equal(
          privRes.rows[0].has_priv,
          false,
          `Role '${role}' must NOT have ${priv} privilege on ${tbl}`
        );
      }
    }
    for (const priv of ['SELECT', 'INSERT', 'UPDATE', 'DELETE']) {
      const srPriv = await pool.query(
        `SELECT pg_catalog.has_table_privilege('service_role', $1, $2) AS has_priv;`,
        [`public.${tbl}`, priv]
      );
      assert.equal(srPriv.rows[0].has_priv, true, `service_role must have ${priv} on ${tbl}`);
    }
    const srTrunc = await pool.query(
      `SELECT pg_catalog.has_table_privilege('service_role', $1, 'TRUNCATE') AS has_priv;`,
      [`public.${tbl}`]
    );
    assert.equal(srTrunc.rows[0].has_priv, false, `service_role should not have TRUNCATE on ${tbl}`);
  }

  // 3. Test live denied reads/writes/truncates as anon, authenticated, and authenticator->authenticated
  const client = await pool.connect();
  try {
    for (const testRole of ['anon', 'authenticated']) {
      for (const tbl of EXPECTED_069_TABLES) {
        await client.query('BEGIN;');
        await client.query(`SET LOCAL ROLE ${testRole};`);
        await client.query(
          `SELECT set_config('request.jwt.claims', $1, true);`,
          [JSON.stringify({ role: testRole, sub: crypto.randomUUID() })]
        );
        await assert.rejects(
          () => client.query(`SELECT COUNT(*) FROM public.${tbl};`),
          (err) => err.code === '42501',
          `${testRole} SELECT on ${tbl} must fail with 42501`
        );
        await client.query('ROLLBACK;');

        await client.query('BEGIN;');
        await client.query(`SET LOCAL ROLE ${testRole};`);
        await assert.rejects(
          () => client.query(`DELETE FROM public.${tbl};`),
          (err) => err.code === '42501',
          `${testRole} DELETE on ${tbl} must fail with 42501`
        );
        await client.query('ROLLBACK;');

        await client.query('BEGIN;');
        await client.query(`SET LOCAL ROLE ${testRole};`);
        await assert.rejects(
          () => client.query(`TRUNCATE TABLE public.${tbl};`),
          (err) => err.code === '42501',
          `${testRole} TRUNCATE on ${tbl} must fail with 42501`
        );
        await client.query('ROLLBACK;');
      }
    }

    // Authenticator -> authenticated PostgREST role switch check
    await client.query('BEGIN;');
    await client.query('SET LOCAL ROLE authenticator;');
    await client.query('SET LOCAL ROLE authenticated;');
    await client.query(`SELECT set_config('request.jwt.claim.role', 'authenticated', true);`);
    await assert.rejects(
      () => client.query(`INSERT INTO public.global_mobile_app_identities (normalized_mobile_number) VALUES ('+919111111111');`),
      (err) => err.code === '42501'
    );
    await client.query('ROLLBACK;');

    // 4. Belt-and-suspenders RLS check: temporarily grant DML inside a rolled-back tx to verify policy itself blocks
    await client.query('BEGIN;');
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON public.global_mobile_app_identities TO authenticated;`);
    await client.query('SET LOCAL ROLE authenticated;');
    const rlsRead = await client.query(`SELECT COUNT(*)::int AS cnt FROM public.global_mobile_app_identities;`);
    assert.equal(rlsRead.rows[0].cnt, 0, 'Even with table SELECT grant, deny_all_non_service RLS must hide all rows');
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO public.global_mobile_app_identities (normalized_mobile_number) VALUES ('+919111111112');`
        ),
      (err) => err.code === '42501'
    );
    await client.query('ROLLBACK;');

    // 5. Verify service_role CRUD operations work on 069 tables (and enforce device trigger!)
    await client.query('BEGIN;');
    await client.query('SET LOCAL ROLE service_role;');
    const srPerson = crypto.randomUUID();
    await client.query(
      `INSERT INTO public.global_mobile_app_identities (id, normalized_mobile_number, status)
       VALUES ($1, '+919777777771', 'ACTIVE');`,
      [srPerson]
    );
    const srSel = await client.query(
      `SELECT id FROM public.global_mobile_app_identities WHERE id = $1;`,
      [srPerson]
    );
    assert.equal(srSel.rows.length, 1);
    await client.query(
      `INSERT INTO public.global_mobile_app_devices (
         id, person_id, installation_id, slot, status, credential_hash, platform
       ) VALUES ($1, $2, 'inst-sr-1', 'PRIMARY', 'ACTIVE', 'cred-sr-1', 'ANDROID'),
                ($3, $2, 'inst-sr-2', 'SECONDARY', 'ACTIVE', 'cred-sr-2', 'ANDROID');`,
      [crypto.randomUUID(), srPerson, crypto.randomUUID()]
    );
    await assert.rejects(
      () =>
        client.query(
          `INSERT INTO public.global_mobile_app_devices (
             id, person_id, installation_id, slot, status, credential_hash, platform
           ) VALUES ($1, $2, 'inst-sr-3', 'SECONDARY', 'ACTIVE', 'cred-sr-3', 'ANDROID');`,
          [crypto.randomUUID(), srPerson]
        ),
      (err) => err.code === 'P0001' || err.code === '23505'
    );
    await client.query('ROLLBACK;');
  } finally {
    client.release();
  }
}

async function runGateE_BackendSessionAndRevocation(pool, tempDbUrl) {
  console.log('  [Gate E] Testing real PostgreSQL session binding, JTI/session_version revocation & station isolation...');
  // Set isolated test environment strictly targeting disposable tempDbUrl BEFORE importing backend modules
  process.env.NODE_ENV = 'test';
  process.env.LOG_LEVEL = 'silent';
  process.env.REQUIRE_REAL_POSTGRES = '1';
  process.env.DATABASE_TLS_MODE = 'disable';
  process.env.CENTRAL_DATABASE_URL = tempDbUrl;
  process.env.DATABASE_URL = tempDbUrl;
  process.env.DIRECT_URL = tempDbUrl;
  process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key-0123456789abcdef0123456789abcdef';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key-0123456789abcdef0123456789abcdef';
  process.env.JWT_SECRET = `test-jwt-${crypto.randomBytes(24).toString('hex')}`;
  process.env.TENANT_DB_ENCRYPTION_KEY = `test-tdb-${crypto.randomBytes(24).toString('hex')}`;
  process.env.DATA_ENCRYPTION_KEY_HEX = crypto.randomBytes(32).toString('hex');
  process.env.OFFLINE_LEASE_SIGNING_KEY = `test-lease-${crypto.randomBytes(24).toString('hex')}`;

  const [
    { db },
    { personalDeviceService },
    { unifiedAccountResolutionService },
    { doveOtpService },
    { HmacJwtTokenService },
    { resolveVerifiedPresentationUser },
    { RefreshTokenUseCase },
    { tokenRevocationService },
  ] = await Promise.all([
    import('../services/backend/dist/infrastructure/database/PostgresPool.js'),
    import('../services/backend/dist/application/services/PersonalDeviceService.js'),
    import('../services/backend/dist/application/services/UnifiedAccountResolutionService.js'),
    import('../services/backend/dist/infrastructure/otp/DoveOtpService.js'),
    import('../services/backend/dist/infrastructure/security/HmacJwtTokenService.js'),
    import('../services/backend/dist/presentation/middleware/authenticate.js'),
    import('../services/backend/dist/application/use-cases/auth/CustomerAuthUseCases.js'),
    import('../services/backend/dist/infrastructure/security/TokenRevocationService.js'),
  ]);

  try {
    // Seed an active org, center, and staff user in control plane so authenticate & RefreshTokenUseCase verify cleanly
    const orgId = crypto.randomUUID();
    const centerId = crypto.randomUUID();
    const staffId = crypto.randomUUID();
    const phone = '+919855551234';

    await pool.query(
      `INSERT INTO organizations (id, name, code, status) VALUES ($1, 'PG Gate E Dairy', 'PGE1', 'ACTIVE');`,
      [orgId]
    );
    await pool.query(
      `INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
       VALUES ($1, $2, 'CTR-E1', 'Gate E Center', 'Road 1', 'Anand', 'Anand', 'GJ', '388001', $3, 'ACTIVE');`,
      [centerId, orgId, phone]
    );
    await pool.query(
      `INSERT INTO users (
         id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number,
         role, user_role, status
       ) VALUES ($1, $2, 'pg_gate_e_staff', 'Gate E Staff', 'gate_e@dfarm.local', $3, '9855551234', $3, 'COLLECTION_OPERATOR', 'COLLECTION_OPERATOR', 'ACTIVE');`,
      [staffId, orgId, phone]
    );
    await pool.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary) VALUES ($1, $2, $3, TRUE);`,
      [crypto.randomUUID(), staffId, centerId]
    );

    const jwtSvc = new HmacJwtTokenService();
    const refreshUc = new RefreshTokenUseCase(jwtSvc);

    // 1. Register PRIMARY & SECONDARY personal devices via PersonalDeviceService on real PostgreSQL
    const regPri = await personalDeviceService.registerOrVerifyPersonalDevice({
      phone,
      installation: {
        installationId: 'inst-gate-e-primary-0001',
        deviceCredential: 'cred-secret-gate-e-primary-00000001',
        deviceModel: 'Pixel 9',
        platform: 'ANDROID',
      },
    });
    assert.equal(regPri.slot, 'PRIMARY');

    const regSec = await personalDeviceService.registerOrVerifyPersonalDevice({
      phone,
      installation: {
        installationId: 'inst-gate-e-secondary-0002',
        deviceCredential: 'cred-secret-gate-e-secondary-00000002',
        deviceModel: 'Pixel Tablet',
        platform: 'ANDROID',
      },
    });
    assert.equal(regSec.slot, 'SECONDARY');
    assert.equal(regSec.unreadAlertsCount, 1);

    // Confirm 3rd registration is rejected with 409 DEVICE_LIMIT_REACHED
    await assert.rejects(
      () =>
        personalDeviceService.registerOrVerifyPersonalDevice({
          phone,
          installation: {
            installationId: 'inst-gate-e-third-0003',
            deviceCredential: 'cred-secret-gate-e-third-00000003',
            deviceModel: 'Extra Phone',
            platform: 'ANDROID',
          },
        }),
      (err) => err.statusCode === 409 && err.code === 'DEVICE_LIMIT_REACHED'
    );

    // Confirm station `devices` table is strictly tenant-operational and absent/untouched on control plane
    const stationTbl = await pool.query(`SELECT to_regclass('public.devices') AS reg;`);
    assert.equal(stationTbl.rows[0].reg, null, 'Station devices table is tenant-operational, separate from control-plane mobile devices');

    // 2. Sign personal-device-bound access + refresh JWTs for PRIMARY & SECONDARY (distinct from station deviceId)
    const signPair = async (reg) => {
      const accessToken = jwtSvc.signToken({
        userId: staffId,
        organizationId: orgId,
        centerId,
        personId: reg.personId,
        phoneNumber: phone,
        role: 'COLLECTION_OPERATOR',
        actorType: 'STAFF',
        tokenType: 'access',
        mobileDeviceId: reg.device.id,
        mobileDeviceSlot: reg.slot,
        mobileSessionVersion: reg.sessionVersion,
      });
      const refreshToken = jwtSvc.signToken(
        {
          userId: staffId,
          organizationId: orgId,
          centerId,
          personId: reg.personId,
          phoneNumber: phone,
          role: 'COLLECTION_OPERATOR',
          actorType: 'STAFF',
          tokenType: 'refresh',
          mobileDeviceId: reg.device.id,
          mobileDeviceSlot: reg.slot,
          mobileSessionVersion: reg.sessionVersion,
        },
        30 * 86400
      );
      const aClaims = jwtSvc.verifyToken(accessToken);
      const rClaims = jwtSvc.verifyToken(refreshToken);
      assert.equal(aClaims.deviceId, undefined, 'Personal mobile token must not set station deviceId');
      assert.equal(aClaims.mobileDeviceId, reg.device.id);
      await personalDeviceService.recordIssuedMobileSessionTokens({
        personId: reg.personId,
        mobileDeviceId: reg.device.id,
        actorType: 'STAFF',
        organizationId: orgId,
        role: 'COLLECTION_OPERATOR',
        tokens: [
          { jti: aClaims.jti, tokenType: 'access', exp: aClaims.exp },
          { jti: rClaims.jti, tokenType: 'refresh', exp: rClaims.exp },
        ],
      });
      return { accessToken, refreshToken, aClaims, rClaims };
    };

    const priTokens = await signPair(regPri);
    const secTokens = await signPair(regSec);

    // Verify session records associated with personal devices
    const sessRows = await pool.query(
      `SELECT mobile_device_id, jti, token_type, revoked_at FROM global_mobile_app_sessions WHERE person_id = $1;`,
      [regPri.personId]
    );
    assert.equal(sessRows.rows.length, 4);
    assert.ok(sessRows.rows.every((r) => r.revoked_at === null));

    // Verify SECONDARY access works before revocation
    const verifiedBefore = await resolveVerifiedPresentationUser(secTokens.accessToken);
    assert.equal(verifiedBefore.mobileDeviceId, regSec.device.id);
    assert.equal(verifiedBefore.deviceId, undefined);

    // 3. Revoke SECONDARY -> invalidates session_version, global_mobile_app_sessions, and revoked_tokens
    await personalDeviceService.revokeSecondaryDevice({
      personId: regPri.personId,
      targetDeviceId: regSec.device.id,
      actorMobileDeviceId: regPri.device.id,
      reason: 'Gate E revocation verification',
    });

    const secRowAfter = await pool.query(
      `SELECT status, revoked_at, session_version FROM global_mobile_app_devices WHERE id = $1;`,
      [regSec.device.id]
    );
    assert.equal(secRowAfter.rows[0].status, 'REVOKED');
    assert.ok(secRowAfter.rows[0].revoked_at !== null);
    assert.equal(Number(secRowAfter.rows[0].session_version), 2);

    const secSessionsAfter = await pool.query(
      `SELECT revoked_at FROM global_mobile_app_sessions WHERE mobile_device_id = $1;`,
      [regSec.device.id]
    );
    assert.equal(secSessionsAfter.rows.length, 2);
    assert.ok(secSessionsAfter.rows.every((r) => r.revoked_at !== null));

    const revJtiRows = await pool.query(
      `SELECT token_key FROM revoked_tokens WHERE token_key = ANY($1::text[]);`,
      [[secTokens.aClaims.jti, secTokens.rClaims.jti]]
    );
    assert.equal(revJtiRows.rows.length, 2);

    // Old SECONDARY access token fails (via revocation & device status)
    await assert.rejects(
      () => resolveVerifiedPresentationUser(secTokens.accessToken),
      (err) => err.statusCode === 401
    );

    // Even a fresh unrevoked JTI targeting the revoked device or stale session_version fails MOBILE_DEVICE_REVOKED
    const staleVersionToken = jwtSvc.signToken({
      userId: staffId,
      organizationId: orgId,
      centerId,
      personId: regPri.personId,
      phoneNumber: phone,
      role: 'COLLECTION_OPERATOR',
      actorType: 'STAFF',
      tokenType: 'access',
      mobileDeviceId: regPri.device.id,
      mobileDeviceSlot: 'PRIMARY',
      mobileSessionVersion: 99,
    });
    await assert.rejects(
      () => resolveVerifiedPresentationUser(staleVersionToken),
      (err) => err.statusCode === 401 && err.code === 'MOBILE_DEVICE_REVOKED'
    );

    // Explicitly check JTI invalidation when device row stays ACTIVE (session JTI revoked in global_mobile_app_sessions)
    await pool.query(
      `UPDATE global_mobile_app_sessions SET revoked_at = NOW() WHERE jti = $1;`,
      [priTokens.aClaims.jti]
    );
    await assert.rejects(
      () =>
        personalDeviceService.verifyActiveMobileDeviceSession({
          mobileDeviceId: regPri.device.id,
          personId: regPri.personId,
          mobileSessionVersion: 1,
          jti: priTokens.aClaims.jti,
          tokenType: 'access',
        }),
      (err) => err.statusCode === 401 && err.code === 'MOBILE_DEVICE_REVOKED'
    );

    // Old SECONDARY refresh token fails with MOBILE_DEVICE_REVOKED (and verify tokenRevocationService is durable)
    assert.equal(await tokenRevocationService.isRevoked(secTokens.refreshToken, secTokens.rClaims.jti), true);
    await assert.rejects(
      () => refreshUc.execute(secTokens.refreshToken),
      (err) => err.statusCode === 401 && err.code === 'MOBILE_DEVICE_REVOKED'
    );

    // 4. Surviving PRIMARY refresh token rotates cleanly & records new session JTIs
    const rotated = await refreshUc.execute(priTokens.refreshToken);
    const rotatedAccessClaims = jwtSvc.verifyToken(rotated.accessToken);
    assert.equal(rotatedAccessClaims.mobileDeviceId, regPri.device.id);
    assert.equal(rotatedAccessClaims.mobileDeviceSlot, 'PRIMARY');
    assert.equal(rotatedAccessClaims.deviceId, undefined);
    const verifiedRotated = await resolveVerifiedPresentationUser(rotated.accessToken);
    assert.equal(verifiedRotated.mobileDeviceId, regPri.device.id);

    // 5. Station `deviceId` token stays strictly separate from personal `mobileDeviceId` across refresh & auth
    const stationRefresh = jwtSvc.signToken(
      {
        userId: staffId,
        organizationId: orgId,
        centerId,
        phoneNumber: phone,
        role: 'COLLECTION_OPERATOR',
        actorType: 'STAFF',
        deviceId: 'KIOSK-PG-01',
        tokenType: 'refresh',
      },
      30 * 86400
    );
    const stationRotated = await refreshUc.execute(stationRefresh);
    const stationRotatedClaims = jwtSvc.verifyToken(stationRotated.accessToken);
    assert.equal(stationRotatedClaims.deviceId, 'KIOSK-PG-01');
    assert.equal(stationRotatedClaims.mobileDeviceId, undefined);
    const stationVerified = await resolveVerifiedPresentationUser(stationRotated.accessToken);
    assert.equal(stationVerified.deviceId, 'KIOSK-PG-01');
    assert.equal(stationVerified.mobileDeviceId, undefined);

    // 6. Durable unified_otp_challenges purpose isolation & UnifiedAccountResolutionService on real PG
    const otpPhone = '+919855551235';
    await pool.query(
      `INSERT INTO users (
         id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number,
         role, user_role, status
       ) VALUES ($1, $2, 'pg_gate_e_staff2', 'Gate E Staff 2', 'gate_e2@dfarm.local', $3, '9855551235', $3, 'DAIRY_ADMIN', 'DAIRY_ADMIN', 'ACTIVE');`,
      [crypto.randomUUID(), orgId, otpPhone]
    );
    const otpSent = await doveOtpService.sendOtp(otpPhone, 'UNIFIED_AUTH', '127.0.0.1');
    assert.ok(otpSent.previewOtp);
    assert.equal(await doveOtpService.verifyOtp(otpPhone, otpSent.previewOtp, 'DEVICE_RECOVERY'), false);
    assert.equal(await doveOtpService.verifyOtp(otpPhone, otpSent.previewOtp, 'UNIFIED_AUTH'), true);
    const resolved = await unifiedAccountResolutionService.resolveContextsForVerifiedPhone({
      phone: otpPhone,
      markAuthenticated: true,
    });
    assert.equal(resolved.routingDecision, 'DIRECT_STAFF_DASHBOARD');
    assert.equal(resolved.contexts.length, 1);
    assert.equal(resolved.contexts[0].role, 'DAIRY_ADMIN');

    // 7. Dual-role (Farmer membership + Staff account) resolution on real PostgreSQL (no customer_name column assumption)
    const dualPhone = '+919855551236';
    const globalCustId = crypto.randomUUID();
    const tenantCustId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO global_customer_identities (id, normalized_mobile_number, phone_verified_at)
       VALUES ($1, $2, NOW());`,
      [globalCustId, dualPhone]
    );
    await pool.query(
      `INSERT INTO customer_dairy_memberships (
         id, global_customer_id, organization_id, tenant_customer_id, farmer_code,
         membership_status, dairy_name, dairy_code, center_id, center_name
       ) VALUES ($1, $2, $3, $4, 'FRM-PG-1', 'APPROVED', 'PG Gate E Dairy', 'PGE1', $5, 'Gate E Center');`,
      [crypto.randomUUID(), globalCustId, orgId, tenantCustId, centerId]
    );
    const dualStaffId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO users (
         id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number,
         role, user_role, status
       ) VALUES ($1, $2, 'pg_gate_e_dual', 'Dual Farmer Staff', 'dual@dfarm.local', $3, '9855551236', $3, 'SUPERVISOR', 'SUPERVISOR', 'ACTIVE');`,
      [dualStaffId, orgId, dualPhone]
    );
    await pool.query(
      `INSERT INTO user_center_assignments (id, user_id, center_id, is_primary) VALUES ($1, $2, $3, TRUE);`,
      [crypto.randomUUID(), dualStaffId, centerId]
    );

    const dualResolved = await unifiedAccountResolutionService.resolveContextsForVerifiedPhone({
      phone: dualPhone,
      markAuthenticated: true,
    });
    assert.equal(dualResolved.routingDecision, 'CONTEXT_CHOOSER');
    assert.equal(dualResolved.contexts.length, 2);
    assert.ok(dualResolved.contexts.some((c) => c.contextType === 'FARMER' && c.farmerCode === 'FRM-PG-1'));
    assert.ok(dualResolved.contexts.some((c) => c.contextType === 'STAFF' && c.role === 'SUPERVISOR'));
  } finally {
    await db.close().catch(() => {});
  }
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

  const dbName = `dfarm_p0a_verify_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const migrationsDir = resolveMigrationsDir();
  console.log(`Running Real PostgreSQL Migration 069 gates in disposable database ${dbName}...`);

  let pool = null;
  try {
    await probe.query(`CREATE DATABASE ${dbName};`);
    const tempDbUrl = buildDatabaseUrl(baseUrl, dbName);
    pool = new Pool({ connectionString: tempDbUrl, max: 10 });

    await ensureSupabaseRolesAndDefaults(pool);
    await runGateA_MigrationIntegrity(pool, migrationsDir);
    await runGateB_DeviceLimitEnforcement(pool);
    await runGateC_Concurrency(tempDbUrl);
    await runGateD_RlsAndGrants(pool);
    await runGateE_BackendSessionAndRevocation(pool, tempDbUrl);

    console.log(
      'STATUS: REAL_POSTGRES_069_VERIFIED — Clean-DB migration, device limits, FOR UPDATE concurrency, RLS/grants, and session revocation all passed.'
    );
  } finally {
    if (pool) {
      await pool.end().catch(() => {});
    }
    await probe
      .query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid();`,
        [dbName]
      )
      .catch(() => {});
    await probe.query(`DROP DATABASE IF EXISTS ${dbName};`).catch(() => {});
    await probe.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Migration 069 verification failed:', err);
  process.exit(1);
});
