# DFARM Phase 25.1 — Migration 091 & PostgreSQL 17 Verification Report

- **Target Migration:** `supabase/migrations/091_scheduler_job_leases.sql`
- **Target Track:** `CONTROL_PLANE` (`dfarm_central`)
- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af`
- **Live PostgreSQL 17 Staging Status:** **`BLOCKED`**

---

## 1. Environment Check & Why PostgreSQL 17 Verification Is BLOCKED

No isolated PostgreSQL 17 staging database or local PostgreSQL server is available in this environment:

| Check | Result | Detail |
| --- | --- | --- |
| `psql` / `pg_isready` / `initdb` / `postgres` on PATH | **NOT_FOUND** | Not installed locally |
| Windows PostgreSQL services (`*postgres*`, `*pg*`) | **None** | `Get-Service` returned empty |
| Docker CLI | Present | `C:\Program Files\Docker\Docker\resources\bin\docker.exe` |
| Docker Desktop / Linux Engine | **Not Running** | `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine` |
| `STAGING_DATABASE_URL` / `TEST_DATABASE_URL` | **Absent** | Not configured in shell or `.env` files |
| `DATABASE_URL` / `DIRECT_URL` | Present (**OFF-LIMITS**) | Both target remote Supabase (`SUPABASE_POOLER`, ports `6543` and `5432`, `pgbouncer=none`). Zero migrations, locks, synthetic rows, or `EXPLAIN ANALYZE` queries were sent to remote Supabase. |

Per Phase 25.1 rules, `pg-mem` and in-memory doubles are **not** substituted for PostgreSQL 17 verification.

---

## 2. Static SQL & PostgreSQL 17 Compatibility Audit (`091_scheduler_job_leases.sql`)

| Requirement | Source Lines | Audit Result | Notes |
| --- | --- | --- | --- |
| Schema & table name | `L19` | `VERIFIED_IN_SOURCE` | `CREATE TABLE IF NOT EXISTS scheduler_job_leases` (public schema, matching migrations `081`–`089`) |
| Primary key & uniqueness | `L20` | `VERIFIED_IN_SOURCE` | `job_name TEXT PRIMARY KEY` guarantees at most one lease row per job name |
| Required constraints | `L27-29` | `VERIFIED_IN_SOURCE` | Non-empty `TRIM(job_name)`, non-empty `TRIM(owner_token)`, `fencing_token >= 1` |
| Required index | `L32-33` | `VERIFIED_IN_SOURCE` | `CREATE INDEX IF NOT EXISTS idx_scheduler_job_leases_expires_at ON scheduler_job_leases (lease_expires_at)` |
| Owner token handling | `L21`, `SchedulerLeaseService.ts:174` | `VERIFIED_IN_SOURCE` | `TEXT NOT NULL`, generated as `${instanceId}:${crypto.randomUUID()}` |
| Fencing token generation | `L22`, `SchedulerLeaseService.ts:346,352` | `VERIFIED_IN_SOURCE` | `BIGINT NOT NULL DEFAULT 1`; `ON CONFLICT DO UPDATE` sets `fencing_token = scheduler_job_leases.fencing_token + 1`; row preserved on release so token never regresses |
| Lease expiry handling | `L23`, `SchedulerLeaseService.ts:347,353,357` | `VERIFIED_IN_SOURCE` | Uses DB-server `TIMESTAMPTZ` and `NOW() + ($3::double precision * INTERVAL '1 millisecond')`; immune to worker clock skew |
| Heartbeat update | `SchedulerLeaseService.ts:390-405` | `VERIFIED_IN_SOURCE` | Checks `job_name = $1 AND owner_token = $2 AND fencing_token = $3::bigint AND lease_expires_at > NOW()`; returns updated row only if still owned |
| Release ownership check | `SchedulerLeaseService.ts:411-425` | `VERIFIED_IN_SOURCE` | Sets `lease_expires_at = NOW() - INTERVAL '1 millisecond'` only if `job_name`, `owner_token`, `fencing_token` match and lease has not yet expired |
| Timestamp / time-zone correctness | `L23-26` | `VERIFIED_IN_SOURCE` | All 4 timestamps use `TIMESTAMPTZ` (`lease_expires_at`, `heartbeat_at`, `acquired_at`, `updated_at`) |
| `updated_at` trigger | `L36-44` | `VERIFIED_IN_SOURCE` (minor nit) | Checks `pg_proc.proname = 'trigger_set_updated_at'` and `pg_trigger.tgname = 'set_sjl_updated_at'` without schema scoping (`tgrelid = 'scheduler_job_leases'::regclass`). Safe in default single-schema setup, minor nit if reused across schemas. |
| PostgreSQL 17 syntax compatibility | `L1-68` | `VERIFIED_IN_SOURCE` | All DDL, `DO $$` blocks, `TIMESTAMPTZ`, `BIGINT`, `ON CONFLICT ... DO UPDATE ... WHERE ... RETURNING`, and `INTERVAL '1 millisecond'` arithmetic are valid PostgreSQL 17 SQL |
| RLS & least-privilege ACLs | `L47-68` | `VERIFIED_IN_SOURCE` | `ENABLE ROW LEVEL SECURITY`, `REVOKE ALL ... FROM PUBLIC/anon/authenticated`, `GRANT ALL ... TO service_role`, and `service_role_all_scheduler_job_leases` policy (`USING (true) WITH CHECK (true)`) |
| `CONTROL_PLANE` catalog registration | `packages/database/src/catalog.ts:110` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | Registered as `version: '091'`, `target: MigrationTarget.CONTROL_PLANE`; `validateMigrationsDirectory()` passes in `phase23-2` Test 0 |
| `CONTROL_PLANE` execution path | `packages/database/src/runner.ts:308` | `VERIFIED_IN_SOURCE` | Enforced via `assertExactTrackMatch(track, CONTROL_PLANE_MIGRATIONS, normalizedTrack)` under session-affine advisory lock |

---

## 3. Blocked Live PostgreSQL 17 Verification Items

| Item | Status | Exact Blocker |
| --- | --- | --- |
| Apply `001`–`091` (excluding quarantined `031`) to isolated PostgreSQL 17 DB | **`BLOCKED`** | Docker Engine stopped; no local PG17 binary/service; no staging DB URL |
| Verify `scheduler_job_leases` table, PK, CHECKs, index, and trigger in `pg_catalog` | **`BLOCKED`** | Requires live PostgreSQL 17 staging DB |
| Verify RLS enforcement (`anon`/`authenticated` denied; `service_role` allowed) | **`BLOCKED`** | Requires live PostgreSQL 17 staging DB with Supabase roles |
| Verify idempotent re-run of `091` (`IF NOT EXISTS` + `schema_migrations`) | **`BLOCKED`** | Requires live PostgreSQL 17 staging DB |
| Verify `INSERT ... ON CONFLICT ... WHERE ... RETURNING` SQL execution + `BIGINT` string coercion through `node-postgres` | **`BLOCKED`** | Requires live PostgreSQL 17 staging DB |
| Verify PgBouncer transaction-mode (`:6543`) compatibility end-to-end | **`BLOCKED`** | Requires isolated PG17 + PgBouncer staging stack |
| Verify migration `091` presence in production central DB | **`NOT_VERIFIED`** | Production untouched per safety rules; must be applied before fail-closed scheduler mode |

---

## 4. Exact Staging Runbook (Once Isolated PG17 + PgBouncer Is Available)

1. Start an isolated PostgreSQL 17 container (and optionally a transaction-mode PgBouncer sidecar on port `6543`).
2. Confirm DB identity (`SELECT current_database(), inet_server_addr(), version();`) and confirm zero production data.
3. Run the canonical `CONTROL_PLANE` track via `packages/database/src/runner.ts` (`001`–`091`, excluding quarantined `031_remove_dairy_admin_7507495615.sql`).
4. Inspect `\d+ scheduler_job_leases`, `pg_indexes`, `pg_policies`, and `has_table_privilege()` for `anon`, `authenticated`, and `service_role`.
5. Run the multi-process distributed lock test suite described in `DFARM_PHASE25_1_DISTRIBUTED_LOCK_TEST_REPORT.md`.
