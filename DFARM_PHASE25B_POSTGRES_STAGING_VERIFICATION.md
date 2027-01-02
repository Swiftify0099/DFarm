# DFARM – PHASE 25B: POSTGRESQL 17 STAGING VERIFICATION

**Overall Status:** **`BLOCKED`** (No local PostgreSQL 17 server or running Docker daemon available in this environment; live remote Supabase is strictly prohibited for write/load/lock tests.)

---

## 1. Environment Check Results (No Secrets Exposed)

| Check | Result | Detail |
| --- | --- | --- |
| Local `psql` / `pg_ctl` / `initdb` | **Absent** | Not installed on host PATH |
| Docker CLI | **Present** | `docker.exe` available |
| Docker Desktop / Daemon | **Not Running** | `docker info` / `docker ps` failed to connect to `npipe:////./pipe/dockerDesktopLinuxEngine` |
| `DATABASE_URL` | Present (OFF-LIMITS) | `hostKind=SUPABASE_POOLER`, `port=6543` (`pgbouncerParam=none`) — transaction-mode pooler; remote Supabase, zero write/load tests sent |
| `DIRECT_URL` | Present (OFF-LIMITS) | `hostKind=SUPABASE_POOLER`, `port=5432` (`pgbouncerParam=none`) — remote Supabase, zero write/load tests sent |
| `CENTRAL_DATABASE_URL` | Absent | Not set |
| `DATABASE_PROVISIONER_URL` | Absent | Not set |

---

## 2. What Was Verified Offline vs What Still Requires Real PG17

| Verification Item | Status | Evidence |
| --- | --- | --- |
| Migration `091_scheduler_job_leases.sql` catalog registration & DDL syntax | **`SOURCE VERIFIED` / `TEST VERIFIED` (pg-mem)** | Registered in `packages/database/src/catalog.ts`, compiled cleanly, passed `phase23-2` `validateMigrationsDirectory()` |
| Atomic lease acquire / skip / parallel distinct jobs / throw release / monotonic `fencing_token` / expiry takeover / stale-owner `renewNow() === false` | **`TEST VERIFIED` (in-memory atomic double)** | `phase25-backend-optimizations.test.mjs` (`4/4` PASS) — **NOT** claimed as real PG17 proof |
| Real PG17 multi-connection `INSERT ... ON CONFLICT ... WHERE lease_expires_at <= NOW()` race test | **`BLOCKED`** | Requires isolated PG17 container or staging DB |
| Real PgBouncer transaction-pooling (`:6543` style) end-to-end compatibility test | **`BLOCKED`** | Requires isolated PG17 + PgBouncer transaction-mode staging stack |
| Real PG17 `scheduler_job_leases` RLS / `service_role` ACL verification | **`BLOCKED`** | Requires isolated PG17 staging DB |
| Real PG17 `BuyerOrderService` `IN ($1::uuid, ...)` `EXPLAIN (ANALYZE, BUFFERS)` query plans | **`BLOCKED`** | Query counts verified via instrumentation (`1`/`4`/`5`); physical B-tree index usage plans require PG17 staging |
| Real PG17 `RealtimeEventPublisher` `FOR UPDATE SKIP LOCKED` multi-worker outbox commit/crash test | **`BLOCKED`** | Post-commit dispatch order & rollback safety verified via mocked transaction client (`3/3` PASS); real row-locking contention requires PG17 staging |

---

## 3. Staging Verification Checklist (Once Docker / Isolated PG17 Is Available)

1. Start an isolated PostgreSQL 17 instance (never live Supabase) and apply migrations `001`–`091` (skipping quarantined duplicate `031`).
2. Confirm `scheduler_job_leases` exists with PK on `job_name`, index `idx_scheduler_job_leases_expires_at`, RLS enabled, and `service_role`-only grants.
3. Run 2 separate `SchedulerLeaseService` instances against real PG17 (and through a transaction-mode PgBouncer container on port `6543`):
   - Concurrent same job → exactly `1` runs, `1` returns `SKIPPED_LOCKED`.
   - Concurrent `buyerSubscriptions` (`770104`) and `shiftSessionReconciliation` (`770107`) → both run concurrently.
   - Forced crash/expiry → second instance acquires with strictly incremented `fencing_token`; stale worker's `renewNow()` returns `false` and `releaseDbLease()` leaves the new owner's row intact.
4. Seed 50 checkouts / 100 mixed-seller orders and run `EXPLAIN (ANALYZE, BUFFERS)` on `listBuyerCheckouts`, `listDairyOrders`, and `listCentralOrders` confirming B-tree index scans on `idx_bso_checkout`, `idx_boi_order`, `idx_bosh_order`, and `buyer_refunds`.
5. Run 2 `RealtimeEventPublisher` workers against real PG17 `dashboard_events_outbox` with `PENDING` rows to verify `FOR UPDATE SKIP LOCKED` contention-free dispatch strictly after `COMMIT`, cross-instance replay, and idle polling backoff.
