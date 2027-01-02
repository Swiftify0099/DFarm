# DFARM – PHASE 25B: DISTRIBUTED SCHEDULER LOCK & LEASE FIX (`P24-BE-001`)

**Priority:** P0  
**Files Added / Modified:**
- `supabase/migrations/091_scheduler_job_leases.sql` (new additive control-plane migration)
- `packages/database/src/catalog.ts` (registered `091_scheduler_job_leases.sql` as `CONTROL_PLANE`)
- `services/backend/src/application/services/SchedulerLeaseService.ts` (new PgBouncer-safe lease coordinator)
- `services/backend/src/application/services/PlatformSchedulerCoordinator.ts`
- `services/backend/src/application/services/ShiftSessionScheduler.ts`
- `services/backend/src/infrastructure/database/PostgresPool.ts` (added `091_scheduler_job_leases.sql` to `pg-mem` test-double migration loader only)
- `services/backend/tests/shift-scheduler-and-golden-pricing.test.mjs` (updated obsolete `770104` assertion to `770107` + asserted `!== 770104`)
- `services/backend/tests/phase25-backend-optimizations.test.mjs` (new deterministic lease tests)

**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (In-memory atomic lease double) — **Real PostgreSQL 17 staging: `BLOCKED`** (Docker daemon not started; live Supabase off-limits)

---

## 1. Root Cause Analysis

1. Both `PlatformSchedulerCoordinator` and `ShiftSessionScheduler` ran session-level `pg_try_advisory_lock` / `pg_advisory_unlock` via pooled `db.query(...)`, so acquire and release could land on different TCP connections — leaking locks indefinitely or failing under PgBouncer transaction pooling.
2. Safe read-only environment inspection (no secrets printed) confirmed:
   - `DATABASE_URL`: `SUPABASE_POOLER`, **port `6543`** (PgBouncer transaction pooler — fundamentally incompatible with session advisory locks).
   - `CENTRAL_DATABASE_URL`: absent.
   - `DIRECT_URL`: `SUPABASE_POOLER`, port `5432`.
   - `DATABASE_PROVISIONER_URL`: absent.
3. **Lock key collision:** `buyerSubscriptions` (`PlatformSchedulerCoordinator`) and `ShiftSessionScheduler` both used numeric key **`770104`**.

---

## 2. Architecture Chosen: Option B — Atomic PostgreSQL Distributed Lease Table

Because production `DATABASE_URL` uses PgBouncer transaction pooling (`:6543`), an atomic PostgreSQL lease table (`scheduler_job_leases`) works safely across transaction poolers, session poolers, direct PostgreSQL, and multi-instance Render deployments without pinning long-lived connections during multi-tenant jobs.

### Schema (`091_scheduler_job_leases.sql`)
- `job_name TEXT PRIMARY KEY` (unique job identity)
- `owner_token TEXT NOT NULL` (unique per run: `${instanceId}:${uuid}`)
- `fencing_token BIGINT NOT NULL DEFAULT 1` (strictly monotonically increasing on every acquisition)
- `lease_expires_at TIMESTAMPTZ NOT NULL` (DB server clock — immune to worker clock skew)
- `heartbeat_at TIMESTAMPTZ NOT NULL`, `acquired_at TIMESTAMPTZ NOT NULL`, `updated_at TIMESTAMPTZ NOT NULL`
- Least-privilege RLS & `service_role`-only grants matching migration `089`.

### Atomic Coordination Guarantees (`SchedulerLeaseService.ts`)
- **Single-statement atomic acquire:** `INSERT ... ON CONFLICT (job_name) DO UPDATE ... WHERE scheduler_job_leases.lease_expires_at <= NOW() RETURNING fencing_token;` (no `SELECT`-then-`INSERT` race).
- **Heartbeat renewal:** Periodic `UPDATE ... WHERE job_name = $1 AND owner_token = $2 AND fencing_token = $3::bigint AND lease_expires_at > NOW()` at `leaseDurationMs / 3`.
- **Stale owner protection:** If renewal updates `0` rows, marks `ownershipLost = true`, stops heartbeat, aborts `AbortController` (`SchedulerLeaseLostError`), and prevents starting new work between tenants/devices (`dairyOperationsSweep` and `ShiftSessionScheduler` both check `isOwnershipLost()` and `renewNow()` before each tenant iteration).
- **Owner- & fencing-checked release:** Sets `lease_expires_at = NOW() - INTERVAL '1 millisecond'` only when `job_name`, `owner_token`, and `fencing_token` match — preserving the row so `fencing_token` never regresses and ensuring a stale worker cannot release a newer owner's lease.
- **Shutdown safety:** `PlatformSchedulerCoordinator.stop()` and `ShiftSessionScheduler.stop()` abort active lease controllers cleanly.
- **Verified session-pinned fallback (only if PG `42P01` table missing AND non-transaction-pooled URL exists):** Rejects `:6543` / `pgbouncer=true` via `isTransactionPoolerUrl()`, pins one dedicated `pg.Client` for acquire, execution, and unlock. Never calls session advisory locks over pooled `db.query()`.

---

## 3. Collision-Free Job Keys (All 7 Scheduled Jobs)

| Job Name | Advisory Lock Key | Lease Primary Key |
| --- | ---: | --- |
| `accountDeletionOverdue` | `770101` | `'accountDeletionOverdue'` |
| `notificationRetries` | `770102` | `'notificationRetries'` |
| `dairyOperationsSweep` | `770103` | `'dairyOperationsSweep'` |
| `buyerSubscriptions` | `770104` | `'buyerSubscriptions'` |
| `buyerExpiredReservations` | `770105` | `'buyerExpiredReservations'` |
| `buyerStockCompensations` | `770106` | `'buyerStockCompensations'` |
| `shiftSessionReconciliation` | **`770107`** (was `770104`!) | `'shiftSessionReconciliation'` |

---

## 4. Verification Status

- `@dfarm/database` build & `@dfarm/backend` build: **PASS** (exit `0`).
- Migration manifest validation (`phase23-2` Test 0): **PASS** (`091_scheduler_job_leases.sql` registered).
- `phase25-backend-optimizations.test.mjs` (`P24-BE-001`): **4/4 PASS** (unique keys, pooler URL detection, 2-instance concurrency + parallel different jobs + throw release + monotonic fencing tokens `1→2→3`, stale owner detection + non-destructive expiry takeover).
- `shift-scheduler-and-golden-pricing.test.mjs`: **3/3 PASS**.
- `d7-schedulers-and-notifications.test.mjs`: **3/3 PASS**.
- `buyer-admin-menu-and-scheduler-audit.test.mjs`: **2/2 PASS**.
- **PostgreSQL 17 Staging Concurrency & PgBouncer Verification:** **`BLOCKED`** — Docker daemon is not running and no local `psql`/`postgres` is installed. Note: `091_scheduler_job_leases.sql` must be applied to staging/production central DB before relying on `DB_LEASE` mode in multi-instance production.
