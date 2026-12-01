# DFARM PG17 Supabase-Compatible Test Bootstrap Repair Report

- **Repository:** `Swiftify0099/DFarm`
- **Branch:** `fix/cloudflare-pages-production-deploy`
- **Base / Preserved Merge Commit:** `25025af033c51e3b76f1953c5ad5e47630c95a89`
- **Target Verification Cluster:** Docker container `dfarm-pg17-verify` (`postgres:17-alpine`, `127.0.0.1:55432`)
- **PostgreSQL Version Verified:** `PostgreSQL 17.12 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit` (`server_version_num = 170012`)

---

## Executive Summary

Real PostgreSQL 17 integration suites previously failed during initial migration [001_extensions_and_common.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/001_extensions_and_common.sql) with `role "authenticated" does not exist` because:

1. [docker-compose.pg17-verify.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/docker-compose.pg17-verify.yml) booted plain `postgres:17-alpine` without mounting any `/docker-entrypoint-initdb.d/` initialization scripts, leaving only the built-in `postgres` role and lacking `anon`, `authenticated`, `service_role`, and the test-only `auth.uid()` fixture on `template1` / `dfarm_central`.
2. All five CI PG17 gate runners ([ci-run-pg17-suites.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-pg17-suites.js), [ci-run-restart04-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart04-pg17.js), [ci-run-restart05-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart05-pg17.js), [ci-run-restart09-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart09-pg17.js), [ci-run-restart10-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart10-pg17.js)) only called `assertDisposablePg17Cluster()` without ensuring [ci-pg17-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-pg17-bootstrap.js) had provisioned the disposable cluster.

The test-only PG17 bootstrap has been repaired without altering production migrations (`supabase/migrations/*.sql`), `MigrationRunner`, application RLS policies, or production credentials. Every PG17 verification runner, direct PG17 test suite, and offline security/regression suite now passes with zero failures and zero skipped PG17 tests.

---

## 1. Exact Role Dependencies Discovered

An audit across all SQL files in `supabase/migrations/` and the database/test harnesses established that **only four cluster roles** (`postgres`, `anon`, `authenticated`, `service_role`) plus PostgreSQL's built-in pseudo-role `PUBLIC` are required by active migrations and PG17 test suites:

| Role / Identifier | Observed Where | Scope / Nature |
| :--- | :--- | :--- |
| `postgres` | `001`, `011`, `012`, `015`, `017`, `018`, `019`, `024`, `025`, `026`, `046`, `047`, `049`, `MigrationRunner`, PG17 test DB lifecycle | Cluster superuser, DB creator (`CREATEDB`), and `ALTER FUNCTION ... OWNER TO postgres` owner for `SECURITY DEFINER` helpers |
| `authenticated` | `001`, `010`, `011`, `012`, `015`, `017`–`021`, `023`–`026`, `044` (comment), `046`–`049`, [real-postgres-verification.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/tests/real-postgres-verification.test.js) (`SET LOCAL ROLE authenticated;`) | Non-login, non-superuser RLS-subject application role |
| `anon` | `001`, `010`, `044` (comment), [real-postgres-verification.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/tests/real-postgres-verification.test.js) (`SET LOCAL ROLE anon;`) | Non-login, non-superuser unauthenticated Supabase role |
| `service_role` | `001`, `010`, `011`, `012`, `015`, `017`–`021`, `023`–`026`, `046`–`049` | Non-login, non-superuser Supabase backend service role (`BYPASSRLS`) |
| `PUBLIC` | `001`, `044`, `048`, plus other `REVOKE ALL ON FUNCTION ... FROM PUBLIC` statements | Built-in PostgreSQL pseudo-role (not created by bootstrap) |
| `authenticator` | Not present in `supabase/migrations/*.sql`; referenced only in legacy [create-pg-roles.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/create-pg-roles.js) and [fix-roles.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/fix-roles.js) | Not required by active migrations or PG17 test suites; **not created** |
| `auth.users` | Comment-only references in `003_user_identity_foundation.sql` and `011_customer_lifecycle_and_auth_mapping.sql` | No SQL dependency in active migrations |
| `auth.uid()` | Referenced in RLS/policies (`010`, `020`, `022`, `027`) and checked by `001` / `restart05` integrity tests | Provided by GoTrue in Supabase; provisioned safely as a test-only non-overwriting fixture on disposable `template1` and `dfarm_central` |

Test-local temporary roles created dynamically inside individual tests and cleaned up by those tests:
- `restart09_rls_user` (`NOLOGIN NOBYPASSRLS`) in [restart09-tenant-realtime-outbox.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart09-tenant-realtime-outbox.test.js)
- `dfarm_r10_app_<suffix>` (`LOGIN NOBYPASSRLS`) in [restart10-union-bank-tenant-isolation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation.test.js)

Post-test cluster verification confirmed zero stray per-test roles remained; only `anon`, `authenticated`, `postgres`, and `service_role` exist outside internal `pg_*` roles.

---

## 2. Bootstrap Files Added and Changed

All changes are strictly scoped to the disposable PG17 test/verification environment (`docker-compose.pg17-verify.yml`, `scripts/pg17-init/`, and `scripts/ci-*.js`). Zero production migrations (`supabase/migrations/*.sql`), `MigrationRunner` source files, or `.vscode/settings.json` were modified.

### Added test-only init SQL files (`scripts/pg17-init/`)

1. [scripts/pg17-init/01-supabase-compat-roles.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/01-supabase-compat-roles.sql)
   - Enforces PostgreSQL 17 guard (`server_version_num` in `170000..179999`) and disposable database name guard (`current_database() IN ('dfarm_central', 'template1', 'postgres')`).
   - Uses an idempotent `DO $$` block to create or normalize `anon`, `authenticated`, and `service_role` with minimal attributes.
   - Reused directly by both Docker cold-start initialization and [ci-pg17-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-pg17-bootstrap.js).

2. [scripts/pg17-init/lib/test-auth-uid.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/lib/test-auth-uid.sql)
   - Guarded to PG17 (`170000..179999`) and `current_database() IN ('dfarm_central', 'template1')`.
   - Checks `pg_catalog.pg_proc` + `pg_catalog.pg_namespace` and executes `CREATE SCHEMA IF NOT EXISTS auth` + `CREATE FUNCTION auth.uid()` **only when absent** (never `CREATE OR REPLACE FUNCTION`), preserving any pre-existing native `auth.uid()`.
   - Grants `USAGE ON SCHEMA auth` and `EXECUTE ON FUNCTION auth.uid()` to `anon`, `authenticated`, and `service_role`.

3. [scripts/pg17-init/02-test-auth-uid-template.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/02-test-auth-uid-template.sql)
   - Executed by `postgres:17-alpine` `/docker-entrypoint-initdb.d` on cold container startup.
   - Connects to `template1` and `dfarm_central` to install the test-only `auth.uid()` fixture while leaving `template0` completely clean (verified by `restart05` Test 8a/8b).

### Modified test infrastructure files

1. [docker-compose.pg17-verify.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/docker-compose.pg17-verify.yml)
   - Added read-only init volume mount: `./scripts/pg17-init:/docker-entrypoint-initdb.d:ro`.
   - Updated container healthcheck command to `pg_isready -h 127.0.0.1 -U postgres -d dfarm_central`.
   - Validated cleanly via `docker compose -f docker-compose.pg17-verify.yml config --quiet` (exit `0`).

2. [scripts/ci-pg17-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-pg17-bootstrap.js)
   - Refactored to read and execute [01-supabase-compat-roles.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/01-supabase-compat-roles.sql) directly (single source of truth).
   - Exported `ensureDisposablePg17Bootstrap({ connectionString, verifyProbeDb, log })` alongside CLI execution when invoked directly.
   - Validates `server_version_num` (PG17), disposable opt-in flag (`DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS=1`), local safe target, exact 4-role attribute matrix, non-overwriting `auth.uid()` in `template1` + `dfarm_central` via [pg17-test-auth-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-test-auth-bootstrap.js), and optional probe database create/drop lifecycle.

3. Wired `ensureDisposablePg17Bootstrap({ connectionString: TEST_PG_URL, verifyProbeDb: false })` into all five PG17 runners:
   - [scripts/ci-run-pg17-suites.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-pg17-suites.js)
   - [scripts/ci-run-restart04-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart04-pg17.js)
   - [scripts/ci-run-restart05-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart05-pg17.js)
   - [scripts/ci-run-restart09-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart09-pg17.js)
   - [scripts/ci-run-restart10-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart10-pg17.js)

---

## 3. Role Privilege Matrix & Necessity

Verified directly on `dfarm-pg17-verify` via `pg_roles`:

| Role | `SUPERUSER` | `INHERIT` | `CREATEROLE` | `CREATEDB` | `CANLOGIN` | `BYPASSRLS` | Necessity in Migrations & Tests |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `anon` | `false` | `false` | `false` | `false` | `false` | `false` | Target of `GRANT EXECUTE ... TO anon` (`001`), `REVOKE ALL ... FROM anon` (`010`), `auth` schema fixture grant, and unauthenticated denial tests (`SET LOCAL ROLE anon`) |
| `authenticated` | `false` | `false` | `false` | `false` | `false` | `false` | Target of function `GRANT EXECUTE` and table/RLS grants & policies across `001`–`049` and authenticated RLS tests (`SET LOCAL ROLE authenticated`); `NOBYPASSRLS` ensures RLS enforcement |
| `service_role` | `false` | `false` | `false` | `false` | `false` | `true` | Non-login, non-superuser backend service role granted table/function privileges (`001`–`049`) and `FOR ALL TO service_role` policies (`020`, `021`, `023`, `048`); matches Supabase `BYPASSRLS` contract without granting `SUPERUSER` or `LOGIN` |
| `postgres` | `true` | `true` | `true` | `true` | `true` | `true` | Admin role used by disposable test runners to create/drop isolated test DBs, execute `ALTER FUNCTION ... OWNER TO postgres`, and own `SECURITY DEFINER` helpers |

---

## 4. Provisioning of Existing Container & Fresh-Container Reproducibility

- **Already-running `dfarm-pg17-verify` container:** Provisioned non-destructively **in place** without running `docker compose down -v` and without deleting any existing databases or unrelated data. Running `node scripts/ci-pg17-bootstrap.js` with `NODE_ENV=test`, `DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS=1`, and `TEST_POSTGRES_URL=postgresql://postgres:placeholder_ci_pg17_test_password@127.0.0.1:55432/dfarm_central`:
  - First run created `anon`, `authenticated`, `service_role`, verified the 4-role attribute contract, installed test-only `auth.uid()` in `template1` (`created=true`) and `dfarm_central` (`created=true`), and validated create/drop of a disposable probe DB.
  - Subsequent idempotent re-runs reported `template1(created=false), dfarm_central(created=false)` and exited `0` (`dfarm_bootstrap_probe_4ed5920c` created & dropped cleanly in latest check).
- **Cluster-wide inheritance across new test DBs:** Roles (`pg_roles`) are cluster-global, and installing `auth.uid()` on `template1` ensures every newly created disposable test database (`CREATE DATABASE <name>`) automatically inherits `auth.uid()` unless a test explicitly selects `TEMPLATE template0`.
- **Fresh-container reproducibility:** Verified against an ephemeral `postgres:17-alpine` container (`dfarm-pg17-repro-check`, removed after check) mounting `./scripts/pg17-init:/docker-entrypoint-initdb.d:ro`, confirming `/docker-entrypoint-initdb.d/01-supabase-compat-roles.sql` and `02-test-auth-uid-template.sql` execute on cold initialization and immediately support `001_extensions_and_common.sql` on a fresh database.

---

## 5. Migration 001 & Migration Behavior Verification

### Independent Migration 001 Verification (PG `17.12`)
Executed directly against a freshly created disposable database (`dfarm_mig001_audit_*` cloned from `template1` on `dfarm-pg17-verify`, then dropped):
1. `psql -v ON_ERROR_STOP=1` applied [001_extensions_and_common.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/001_extensions_and_common.sql) cleanly (`CREATE EXTENSION` x2, `CREATE FUNCTION` x5, `ALTER FUNCTION` x5, `REVOKE` x5, `GRANT` x5).
2. Verified extensions installed: `pgcrypto`, `uuid-ossp`.
3. Verified all five `001` helper functions exist in `public` with `SECURITY DEFINER` (`prosecdef = t`) and `owner = postgres`:
   - `current_center_id`
   - `current_customer_id`
   - `current_org_id`
   - `current_user_role`
   - `trigger_set_updated_at`
4. Verified `auth.uid()` (`owner = postgres`) present in both `template1` and `dfarm_central`.

### Full Tracked Migration & Runner Verification (PG `17.12`)
Verified via [restart05-real-postgres-migrations.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart05-real-postgres-migrations.test.js) (`10/10` PASS against PG `17.12`):
- **Expected versions applied:**
  - `CONTROL_PLANE` track (18 migrations): `001, 002, 003, 028, 029, 030, 031, 032, 033, 035, 036, 037, 038, 040, 043, 044, 050, 051`
  - `TENANT_OPERATIONAL` track (39 migrations): `001..027, 034, 035, 037, 039, 041, 042, 045, 046, 047, 048, 049, 051`
- **`schema_migrations` & idempotency:** Re-running skips already-applied versions cleanly and preserves recorded checksum history.
- **031 & 040 track isolation:** `031_dairy_database_mappings.sql` and `040_device_auth_challenges.sql` are applied and tracked exclusively on `CONTROL_PLANE` and excluded from `TENANT_OPERATIONAL`.
- **Quarantined 031 exclusion & collision guard:** `031_remove_dairy_admin_7507495615.sql` is never executed or recorded in `schema_migrations`, and historical collision protection is enforced in both `MigrationRunner` and `scripts/migrate.js`.
- **Rollback, checksum & advisory lock safety:** Verifies fail-closed `BEGIN`/SQL/tracking/rollback failure surfacing (`AggregateError`), checksum mismatch rejection, deterministic 64-bit track advisory locks, contention blocking, and unlock-failure client eviction.
- **`auth.uid()` integrity:** Real PG17 tests using `TEMPLATE template0` confirm neither `MigrationRunner` nor `scripts/migrate.js` creates schema `auth` or creates/overwrites native `auth.uid()`.

---

## 6 & 7. Real PostgreSQL 17 Test Suite Results & Exact Counts

All commands below were executed against `TEST_POSTGRES_URL=postgresql://postgres:placeholder_ci_pg17_test_password@127.0.0.1:55432/dfarm_central` (`dfarm-pg17-verify`, **PostgreSQL `17.12` / `server_version_num=170012`**) with `NODE_ENV=test` and `DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS=1`. Direct test file invocations additionally set `REQUIRE_REAL_POSTGRES=1`, `TEST_REAL_POSTGRES=1`, and `DATABASE_TLS_MODE=disable`. Zero tests fell back to `pg-mem`, zero failed, and zero were skipped in PG17 suites.

### CI PG17 Gate Runners (Individually Executed)

| Runner Command | Sub-Suite | Tests Executed | Pass | Fail | Skip | Cancelled | Exit Code | Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `node scripts/ci-run-pg17-suites.js` | [restart03-real-postgres.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart03-real-postgres.test.js) | 5 | 5 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | [restart032-real-postgres.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart032-real-postgres.test.js) | 4 | 4 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | [restart033-real-postgres-repositories.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart033-real-postgres-repositories.test.js) | 7 | 7 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | [customer-ledger-accounting.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/customer-ledger-accounting.test.js) | 26 | 26 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | [concurrent-idempotency-financial.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/concurrent-idempotency-financial.test.js) | 11 | 11 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart04-pg17.js` | [restart04-real-postgres-device-sync.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart04-real-postgres-device-sync.test.js) | 8 | 8 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart05-pg17.js` | [restart05-migration-reconciliation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart05-migration-reconciliation.test.js) | 10 | 10 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart05-pg17.js` | [restart051-migration-safety.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart051-migration-safety.test.js) | 9 | 9 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart05-pg17.js` | [restart05-real-postgres-migrations.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart05-real-postgres-migrations.test.js) | 10 | 10 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart09-pg17.js` | [restart09-tenant-realtime-outbox.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart09-tenant-realtime-outbox.test.js) | 5 | 5 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart10-pg17.js` | [restart10-union-bank-tenant-isolation-unit.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation-unit.test.js) | 16 | 16 | 0 | 0 | 0 | 0 | **PASS** |
| `node scripts/ci-run-restart10-pg17.js` | [restart10-union-bank-tenant-isolation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation.test.js) | 13 | 13 | 0 | 0 | 0 | 0 | **PASS** |
| **Totals Across All 5 CI Runners** | **12 suite executions** | **124** | **124** | **0** | **0** | **0** | **0** | **PASS** |

### Direct Individual PG17 Suite Reruns

| Test File (`node --test --test-reporter=tap`) | Tests Executed | Pass | Fail | Skip | Cancelled | Exit Code | Status |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| [restart05-real-postgres-migrations.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart05-real-postgres-migrations.test.js) | 10 | 10 | 0 | 0 | 0 | 0 | **PASS** |
| [restart09-tenant-realtime-outbox.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart09-tenant-realtime-outbox.test.js) | 5 | 5 | 0 | 0 | 0 | 0 | **PASS** |
| [restart10-union-bank-tenant-isolation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation.test.js) | 13 | 13 | 0 | 0 | 0 | 0 | **PASS** |

---

## 8. Evidence of Real PostgreSQL 17 Execution

1. Every CI runner and `node scripts/ci-pg17-bootstrap.js` printed preflight verification from live SQL queries on `127.0.0.1:55432`:
   - `PostgreSQL server version: PostgreSQL 17.12 on x86_64-pc-linux-musl, compiled by gcc (Alpine 15.2.0) 15.2.0, 64-bit`
   - `PostgreSQL server_version_num: 170012`
   - `db=dfarm_central`, `user=postgres`
2. Real PostgreSQL engine behaviors exercised and verified on PG `17.12`:
   - Full `CONTROL_PLANE` (18 scripts) and `TENANT_OPERATIONAL` (39 scripts) SQL DDL/DML/RLS migration execution against newly provisioned physical databases (`dfarm_r05_*`, `dfarm_r09_*`, `dfarm_r10_*`, `dfarm_tenant_*`).
   - PostgreSQL session-level `pg_advisory_lock` / `pg_advisory_unlock` contention blocking and pooled-client eviction in `restart05`.
   - `TEMPLATE template0` blank-DB & pre-existing native `auth.uid()` integrity tests in `restart05`.
   - `FOR UPDATE SKIP LOCKED` concurrent outbox delivery and non-`BYPASSRLS` role (`restart09_rls_user`) enforcement in `restart09`.
   - Real PostgreSQL `NOSUPERUSER NOBYPASSRLS` (`dfarm_r10_app_<suffix>`) GUC `app.current_organization_id` RLS enforcement, `ROLLBACK`/`COMMIT` pool state reset, PostgreSQL SQL savepoint rollback, and `create_customer_payout` SQL mask enforcement in `restart10`.
   - PostgreSQL savepoint error (`3B001`, `savepoint "nonexistent_pg17_sp" does not exist`) and real `pg.Pool` teardown (`pg_stat_activity` zero active connections) in `restart04` and `concurrent-idempotency-financial`.

---

## 9. Offline & Security Regression Verification

| Suite / Command | Mode | Tests Executed | Pass | Fail | Skip | Cancelled | Exit Code | Security / Integrity Areas Confirmed |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| [restart05-migration-reconciliation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart05-migration-reconciliation.test.js) | Offline | 10 | 10 | 0 | 0 | 0 | 0 | Manifest parity, 031/040 ownership, quarantine skip, checksum & conflict detection |
| [restart051-migration-safety.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart051-migration-safety.test.js) | Offline (Mock) | 9 | 9 | 0 | 0 | 0 | 0 | Fail-closed `BEGIN`/SQL/tracking/advisory lock/unlock, `AggregateError` rollback preservation, zero `CREATE SCHEMA auth` / `CREATE OR REPLACE FUNCTION auth.uid()` |
| [restart10-union-bank-tenant-isolation-unit.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation-unit.test.js) | Offline Unit | 16 | 16 | 0 | 0 | 0 | 0 | Strict tenant resolution, zero `config/db` fallback imports, HMAC webhook fail-closed, AES-256-GCM bank beneficiary encryption & tamper rejection, SQL/service mask & financial ledger idempotency |
| [main-sync-repair-regressions.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/main-sync-repair-regressions.test.js) | Offline (`pg-mem`) | 10 | 10 | 0 | 0 | 0 | 0 | Biometric ONNX missing/tampered checksum fail-closed (`503 BIOMETRIC_MODEL_UNAVAILABLE`), `/customers/register` model outage atomicity, bank encryption & FK rollback, directory tenant isolation, `X-Idempotency-Key` deduplication |
| `npm run db:validate` | Static | 26 | 26 | 0 | 0 | 0 | 0 | `migration-catalog` (13) + `schema-validation` (13): 43 tables, RLS enabled across all 43 tables, `ON DELETE RESTRICT`, non-floating financial types, `001` `SECURITY DEFINER` without overriding `auth.uid()` |
| `npm run db:test` | Offline default | 35 | 35 | 0 | 0 (1 offline suite `# SKIP`) | 0 | 0 | `database-runtime` (9) + `migration-catalog` (13) + `schema-validation` (13); `real-postgres-verification.test.js` reports `# SKIP` as expected when `TEST_REAL_POSTGRES` is unset |
| `node scripts/ci-run-offline-lifecycle-suite.js` | Offline Unit | 22 | 22 | 0 | 0 | 0 | 0 | Pool shutdown concurrency barriers, deprovisioning fail-closed races, `RealtimeEventPublisher` & `SseTicketService` background drain |

No regressions were observed in strict tenant isolation, biometric fail-closed behavior, migration track separation, financial ledger integrity, beneficiary bank encryption, or transaction rollback/idempotency.

---

## 10. Remaining Blockers & Environment Notes

- **Remaining Blockers:** None for the requested PG17 bootstrap, migration `001`, real PostgreSQL 17 integration gates, or offline regression suites.
- **Preserved State Notes:**
  - Branch `fix/cloudflare-pages-production-deploy` and merge commit `25025af033c51e3b76f1953c5ad5e47630c95a89` remain intact with no git commits, pushes, or branch changes performed.
  - Six pre-existing orphaned `dfarm_r09_*` databases created by prior pre-bootstrap failed runs (`dfarm_r09_a_d9928c2f`, `dfarm_r09_a_e07f11aa`, `dfarm_r09_b_d9928c2f`, `dfarm_r09_b_e07f11aa`, `dfarm_r09_ctrl_d9928c2f`, `dfarm_r09_ctrl_e07f11aa`) remain on `dfarm-pg17-verify` untouched in accordance with the constraint not to delete unrelated data or run `docker compose down -v`.
