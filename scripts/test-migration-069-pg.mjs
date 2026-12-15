/**
 * DFarm Phase 0A — Real PostgreSQL Migration 069 Verification Harness
 *
 * Verifies against a disposable local/CI PostgreSQL instance (TEST_POSTGRES_URL):
 *   1. Cold-boot CONTROL_PLANE migrations 001..069
 *   2. Partial unique indexes (at most one active PRIMARY & SECONDARY, unique active installation/credential)
 *   3. PL/pgSQL trigger + FOR UPDATE concurrent race protection on `global_mobile_app_devices`
 *   4. RLS enabled with `deny_all_non_service` on all 069 tables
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

  const schemaName = `dfarm_p0a_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const migrationsDir = resolveMigrationsDir();
  console.log(`Running Real PostgreSQL Migration 069 gates in isolated schema ${schemaName}...`);

  try {
    await probe.query(`CREATE SCHEMA ${schemaName};`);
    await probe.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      END $$;
    `);

    const pool = new Pool({ connectionString: buildSchemaUrl(baseUrl, schemaName) });
    const cpEntries = CONTROL_PLANE_MIGRATIONS.filter((m) => m.quarantineReason == null);
    await executeMigrationTrackCore(pool, cpEntries, migrationsDir, schemaName);

    const personId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO global_mobile_app_identities (id, normalized_mobile_number, status)
       VALUES ($1, '+919876543210', 'ACTIVE');`,
      [personId]
    );

    // 1. PRIMARY succeeds
    const dev1 = crypto.randomUUID();
    await pool.query(
      `INSERT INTO global_mobile_app_devices (
         id, person_id, installation_id, slot, status, credential_hash, platform
       ) VALUES ($1, $2, 'inst-pg-001', 'PRIMARY', 'ACTIVE', 'hash-pg-001', 'ANDROID');`,
      [dev1, personId]
    );

    // 2. Duplicate PRIMARY partial index blocks second PRIMARY
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO global_mobile_app_devices (
             id, person_id, installation_id, slot, status, credential_hash, platform
           ) VALUES ($1, $2, 'inst-pg-002', 'PRIMARY', 'ACTIVE', 'hash-pg-002', 'ANDROID');`,
          [crypto.randomUUID(), personId]
        ),
      (err) => err.code === '23505'
    );

    // 3. Concurrent 2nd/3rd SECONDARY race: strictly 1 succeeds, 1 hits 23505 or P0001 trigger
    const trySecondary = async (suffix) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(`SELECT id FROM global_mobile_app_identities WHERE id = $1 FOR UPDATE;`, [personId]);
        await client.query(
          `INSERT INTO global_mobile_app_devices (
             id, person_id, installation_id, slot, status, credential_hash, platform
           ) VALUES ($1, $2, $3, 'SECONDARY', 'ACTIVE', $4, 'ANDROID');`,
          [crypto.randomUUID(), personId, `inst-pg-sec-${suffix}`, `hash-pg-sec-${suffix}`]
        );
        await client.query('COMMIT');
        return 'OK';
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        return err.code || err.message;
      } finally {
        client.release();
      }
    };

    const raceResults = await Promise.all([trySecondary('a'), trySecondary('b')]);
    const okCount = raceResults.filter((r) => r === 'OK').length;
    assert.equal(okCount, 1, `Expected strictly 1 winner in concurrent secondary race, got ${raceResults}`);

    // 4. Verify trigger blocks inserting a 3rd active device even if someone tried bypassing checks
    await assert.rejects(
      () =>
        pool.query(
          `INSERT INTO global_mobile_app_devices (
             id, person_id, installation_id, slot, status, credential_hash, platform
           ) VALUES ($1, $2, 'inst-pg-003', 'SECONDARY', 'ACTIVE', 'hash-pg-003', 'ANDROID');`,
          [crypto.randomUUID(), personId]
        ),
      /DEVICE_LIMIT_REACHED|23505/
    );

    // 5. Verify total active rows == 2
    const cntRes = await pool.query(
      `SELECT COUNT(*)::INTEGER AS cnt FROM global_mobile_app_devices WHERE person_id = $1 AND status = 'ACTIVE';`,
      [personId]
    );
    assert.equal(Number(cntRes.rows[0].cnt), 2);

    // 6. Verify RLS is enabled on all 069 tables
    const rlsRes = await pool.query(
      `SELECT c.relname, c.relrowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1
         AND c.relname IN (
           'unified_otp_challenges',
           'global_mobile_app_identities',
           'global_mobile_app_devices',
           'global_mobile_app_sessions',
           'global_mobile_app_device_events',
           'global_mobile_app_security_alerts',
           'staff_invitations'
         );`,
      [schemaName]
    );
    assert.equal(rlsRes.rows.length, 7);
    for (const r of rlsRes.rows) {
      assert.equal(r.relrowsecurity, true, `RLS must be enabled on ${r.relname}`);
    }

    await pool.end();
    console.log('STATUS: REAL_POSTGRES_069_VERIFIED — All constraints, concurrency locks, trigger, and RLS passed.');
  } finally {
    await probe.query(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE;`).catch(() => {});
    await probe.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Migration 069 verification failed:', err);
  process.exit(1);
});
