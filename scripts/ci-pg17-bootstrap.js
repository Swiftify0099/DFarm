import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { assertDisposablePg17Cluster } from './pg17-safety-guard.js';
import { bootstrapDisposableTestAuthOnUrl } from './pg17-test-auth-bootstrap.js';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROLES_BOOTSTRAP_SQL_PATH = path.resolve(__dirname, 'pg17-init/01-supabase-compat-roles.sql');

const EXPECTED_ROLE_ATTRIBUTES = new Map([
  ['anon', { rolsuper: false, rolinherit: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false, rolbypassrls: false }],
  ['authenticated', { rolsuper: false, rolinherit: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false, rolbypassrls: false }],
  ['postgres', { rolsuper: true, rolcreatedb: true, rolcanlogin: true }],
  ['service_role', { rolsuper: false, rolinherit: false, rolcreaterole: false, rolcreatedb: false, rolcanlogin: false, rolbypassrls: true }],
]);

function makeDbUrl(baseUrl, dbName) {
  const u = new URL(baseUrl);
  u.pathname = `/${dbName}`;
  return u.toString();
}

async function waitForDbIdle(pool, dbName) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const res = await pool.query(
      `SELECT COUNT(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid();`,
      [dbName]
    );
    if (Number(res.rows[0]?.cnt || 0) === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  const finalRes = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid();`,
    [dbName]
  );
  const remaining = Number(finalRes.rows[0]?.cnt || 0);
  if (remaining > 0) {
    throw new Error(`Probe database '${dbName}' still has ${remaining} active connection(s) before DROP DATABASE.`);
  }
}

/**
 * Idempotently bootstraps and verifies Supabase-compatible test roles and
 * non-overwriting auth.uid() fixtures on a validated disposable PG17 cluster.
 */
export async function ensureDisposablePg17Bootstrap(options = {}) {
  const targetUrl = options.connectionString ?? process.env['TEST_POSTGRES_URL'] ?? '';
  const verifyProbeDb = options.verifyProbeDb ?? false;
  const log = options.log ?? (() => {});

  const preflight = await assertDisposablePg17Cluster({ connectionString: targetUrl });
  log(`PostgreSQL server version: ${preflight.versionText}`);
  log(`PostgreSQL server_version_num: ${preflight.serverVersionNum}`);
  log(
    `Verified disposable PG17 target (db=${preflight.activeDb}, user=${preflight.activeUser}, opt-in=enabled).`
  );

  const rolesSql = fs.readFileSync(ROLES_BOOTSTRAP_SQL_PATH, 'utf8');

  const pool = new Pool({
    connectionString: targetUrl,
    connectionTimeoutMillis: 5000,
    max: 3,
  });

  const probeDbName = `dfarm_bootstrap_probe_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`;
  let probeCreated = false;
  let primaryError = null;

  try {
    // 1. Verify primary bootstrap role (postgres) exists and has superuser + createdb
    const pgRoleRes = await pool.query(
      `SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls
       FROM pg_roles
       WHERE rolname = 'postgres';`
    );
    if (pgRoleRes.rows.length === 0) {
      throw new Error("Required owner role 'postgres' does not exist in CI cluster.");
    }
    if (!pgRoleRes.rows[0].rolsuper || !pgRoleRes.rows[0].rolcreatedb) {
      throw new Error("Role 'postgres' must have SUPERUSER and CREATEDB in disposable CI cluster.");
    }

    // 2. Idempotently bootstrap minimum Supabase compatibility roles from shared test-only SQL
    await pool.query(rolesSql);

    // 3. Verify all required roles & attributes (print role names & attributes only, never credentials)
    const rolesRes = await pool.query(`
      SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb, rolcanlogin, rolbypassrls
      FROM pg_roles
      WHERE rolname IN ('postgres', 'anon', 'authenticated', 'service_role')
      ORDER BY rolname;
    `);

    if (rolesRes.rows.length !== 4) {
      throw new Error(`Expected 4 bootstrapped roles, found ${rolesRes.rows.length}`);
    }

    log('Verified PostgreSQL CI roles and attributes:');
    for (const row of rolesRes.rows) {
      log(
        `  - ${row.rolname}: superuser=${row.rolsuper}, inherit=${row.rolinherit}, createrole=${row.rolcreaterole}, createdb=${row.rolcreatedb}, login=${row.rolcanlogin}, bypassrls=${row.rolbypassrls}`
      );
      const exp = EXPECTED_ROLE_ATTRIBUTES.get(row.rolname);
      for (const [k, v] of Object.entries(exp)) {
        if (Boolean(row[k]) !== v) {
          throw new Error(`Role '${row.rolname}' attribute '${k}' expected ${v}, got ${row[k]}`);
        }
      }
    }

    // 4. Isolated test-only auth.uid() bootstrap on disposable template1 and central test DB
    // Never overwrites an existing auth.uid(); keeps production MigrationRunner & CLI completely free of auth mutations.
    const tplAuthRes = await bootstrapDisposableTestAuthOnUrl(makeDbUrl(targetUrl, 'template1'), targetUrl);
    const centralAuthRes = await bootstrapDisposableTestAuthOnUrl(targetUrl, targetUrl);
    log(
      `Test-only auth.uid() bootstrap status: template1(created=${tplAuthRes.created}), dfarm_central(created=${centralAuthRes.created}).`
    );

    // 5. Optionally verify ability to create and drop disposable test databases cleanly
    if (verifyProbeDb) {
      await pool.query(`CREATE DATABASE ${probeDbName};`);
      probeCreated = true;
      const probePool = new Pool({
        connectionString: makeDbUrl(targetUrl, probeDbName),
        connectionTimeoutMillis: 3000,
        max: 1,
      });
      try {
        const dbCheck = await probePool.query(`SELECT current_database() AS db;`);
        if (dbCheck.rows[0]?.db !== probeDbName) {
          throw new Error(`Probe database check failed: expected ${probeDbName}, got ${dbCheck.rows[0]?.db}`);
        }
      } finally {
        await probePool.end();
      }
      await waitForDbIdle(pool, probeDbName);
      await pool.query(`DROP DATABASE IF EXISTS ${probeDbName};`);
      probeCreated = false;
      log(`Verified disposable test database create/drop lifecycle (${probeDbName}).`);
    }

    return {
      preflight,
      roles: rolesRes.rows,
      template1Auth: tplAuthRes,
      centralAuth: centralAuthRes,
      probeVerified: verifyProbeDb,
    };
  } catch (err) {
    primaryError = err instanceof Error ? err : new Error(String(err));
  } finally {
    const cleanupErrors = [];
    if (probeCreated) {
      try {
        await waitForDbIdle(pool, probeDbName);
        await pool.query(`DROP DATABASE IF EXISTS ${probeDbName};`);
      } catch (e) {
        cleanupErrors.push(e instanceof Error ? e : new Error(String(e)));
      }
    }
    try {
      await pool.end();
    } catch (e) {
      cleanupErrors.push(e instanceof Error ? e : new Error(String(e)));
    }
    if (primaryError && cleanupErrors.length > 0) {
      throw new AggregateError([primaryError, ...cleanupErrors], `${primaryError.message}; cleanup failed`);
    }
    if (primaryError) throw primaryError;
    if (cleanupErrors.length === 1) throw cleanupErrors[0];
    if (cleanupErrors.length > 1) {
      throw new AggregateError(cleanupErrors, `Bootstrap cleanup failed (${cleanupErrors.length} errors)`);
    }
  }
}

async function main() {
  const targetUrl = process.env['TEST_POSTGRES_URL'] || '';
  await ensureDisposablePg17Bootstrap({
    connectionString: targetUrl,
    verifyProbeDb: true,
    log: (msg) => console.log(msg),
  });
  console.log('CI PostgreSQL 17 role bootstrap & preflight validation PASSED.');
}

const isMainModule =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(`CI PostgreSQL 17 bootstrap failed: ${err?.message || err}`);
    process.exit(1);
  });
}
