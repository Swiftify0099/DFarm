# DFARM Phase 25.1 — Distributed Scheduler Lock Safety & Concurrency Test Report

- **Primary File Audited:** `services/backend/src/application/services/SchedulerLeaseService.ts`
- **Related Files:** `PlatformSchedulerCoordinator.ts`, `ShiftSessionScheduler.ts`, `supabase/migrations/091_scheduler_job_leases.sql`
- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af`
- **Real PostgreSQL 17 Multi-Process Concurrency Test:** **`BLOCKED`** (no isolated PG17 / Docker Engine stopped)
- **Production Safety Result:** **`FAIL` — CRITICAL P0 DEFECT CONFIRMED**

---

## 1. CRITICAL P0 DEFECT: Silent Production Fallback to `LOCAL_SINGLE_FLIGHT`

### Exact Root Cause & Locations
- `SchedulerLeaseService.ts:138-139`:
  ```ts
  this.allowLocalFallbackWhenMissing =
    options?.allowLocalFallbackWhenLeaseTableMissing ?? true;
  ```
- `SchedulerLeaseService.ts:293-320`:
  When `tryAcquireDbLease()` returns `TABLE_MISSING` (PG `42P01`) **and** `resolveSessionCapablePostgresUrl()` returns `null` (which happens whenever only a `:6543` transaction pooler `DATABASE_URL` / `DIRECT_URL` is configured), `withDistributedLease()` logs a single `logger.error` (only once per process lifetime via `this.missingTableWarned`), then **executes the scheduled job anyway** with `lockMode: 'LOCAL_SINGLE_FLIGHT'` and `fencingToken: '0'`.
- `PlatformSchedulerCoordinator.ts:52` and `ShiftSessionScheduler.ts:34` both instantiate/default to `schedulerLeaseService` (`SchedulerLeaseService.ts:499`) with no options, so **`allowLocalFallbackWhenLeaseTableMissing` is `true` in production**.

### Empirical Proof Executed Against Compiled Production Class
Running two `SchedulerLeaseService` instances with `NODE_ENV=production`, `DATABASE_URL` and `DIRECT_URL` on port `6543`, and a `query()` double returning PG `42P01` (`relation "scheduler_job_leases" does not exist`) produced:

```json
{
  "nodeEnv": "production",
  "sessionCapableUrlResolved": false,
  "resA": { "executed": true, "lockMode": "LOCAL_SINGLE_FLIGHT" },
  "resB": { "executed": true, "lockMode": "LOCAL_SINGLE_FLIGHT" },
  "maxConcurrent": 2
}
```

**Impact:** If migration `091` is missing in production (or on a newly deployed database/environment) and only a transaction pooler URL is available, **two backend instances execute the exact same scheduled job concurrently** (`buyerExpiredReservations`, `buyerStockCompensations`, `buyerSubscriptions`, `shiftSessionReconciliation`, `accountDeletionOverdue`, `notificationRetries`, `dairyOperationsSweep`) — violating production safety invariants and risking duplicate reservations release, duplicate stock compensations, duplicate subscription orders, or duplicate notifications.

---

## 2. HIGH P1 DEFECT: Port-Based URL Heuristic Cannot Guarantee Advisory Lock Safety

### Exact Root Cause & Locations
- `SchedulerLeaseService.ts:84-97` (`isTransactionPoolerUrl()`):
  ```ts
  if (parsed.port === '6543') return true;
  const pgbouncer = parsed.searchParams.get('pgbouncer');
  if (pgbouncer && ['true', '1', 'yes'].includes(pgbouncer.trim().toLowerCase())) return true;
  return false;
  ```
- Empirical proof executed:
  - `isTransactionPoolerUrl('postgresql://u:p@custom-pgbouncer.internal:5432/db')` → **`false`**
  - `isTransactionPoolerUrl('postgresql://u:p@custom-pgbouncer.internal:6432/db')` → **`false`**
  - `isTransactionPoolerUrl('postgresql://u:p@custom-pgbouncer.internal:5432/db?pgbouncer=true')` → `true`
  - `isTransactionPoolerUrl('postgresql://u:p@pooler.supabase.com:6543/postgres')` → `true`
- `SchedulerLeaseService.ts:104-113` (`resolveSessionCapablePostgresUrl()`): Checks `[explicitDirectUrl, config.DIRECT_URL, config.CENTRAL_DATABASE_URL, config.DATABASE_URL]` and accepts the first URL failing the port/query-param check.
- **Note on actual `.env` metadata:** Both `DATABASE_URL` (`port=6543`) and `DIRECT_URL` (`port=5432`) have `hostKind=SUPABASE_POOLER` and `pgbouncer=none`. While Supabase pooler `:5432` is session-mode by platform convention, `isTransactionPoolerUrl()` cannot distinguish a session pooler from a transaction pooler on port `5432` or `6432` without `?pgbouncer=true` or a live connection-mode check.
- **Required note:** Do **not** rely on port number alone to assume session-level advisory locking is safe; in production, require `scheduler_job_leases` (`DB_LEASE`) or an explicitly verified session-capable direct connection (failing closed otherwise).

---

## 3. Additional Scheduler Design Findings

| # | Severity | Location | Finding |
| --- | --- | --- | --- |
| 1 | Medium | `PlatformSchedulerCoordinator.ts:218`, `ShiftSessionScheduler.ts:52`, `SchedulerLeaseService.ts:499` | Both schedulers share the singleton `schedulerLeaseService`. Calling `stop()` on either calls `abortActiveLeases()`, which aborts active leases belonging to the *other* scheduler. |
| 2 | Medium | `PlatformSchedulerCoordinator.ts:258-295` | Only `dairyOperationsSweep` and `ShiftSessionScheduler` inspect `leaseCtx.isOwnershipLost()` / call `renewNow()`. The other 5 jobs (`accountDeletionOverdue`, `notificationRetries`, `buyerSubscriptions`, `buyerExpiredReservations`, `buyerStockCompensations`) do not receive or check `leaseCtx` / `AbortSignal` mid-run. |
| 3 | Low | `SchedulerLeaseService.ts:227-231` | A single transient DB error during heartbeat renewal immediately marks `ownershipLost = true` and skips release (fail-safe against split-brain, waits for TTL expiry, though may cancel healthy runs on brief network blips). |
| 4 | Low | `SchedulerLeaseService.ts:365-367` | In `NODE_ENV=test`, regex matching swallows `pg-mem` syntax/interval errors into `UNAVAILABLE` -> local fallback. In `NODE_ENV=production`, non-`42P01` errors correctly rethrow (fail-closed). |
| 5 | Low | `SchedulerLeaseService.ts:448` | Fallback `pg.Client` uses `ssl: { rejectUnauthorized: false }` for remote connections. |

---

## 4. Ten-Point Distributed Lease Verification Matrix

| Check | Source | Automated Double Test | Real PG17 Multi-Process |
| --- | --- | --- | --- |
| 1. Atomic lease acquisition (`INSERT ... ON CONFLICT ... WHERE ...`) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |
| 2. Unique lease owner token (`${instanceId}:${uuid}`) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |
| 3. Monotonic fencing token (`BIGINT`, preserved row on release) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` (`1→2→3`) | **`BLOCKED`** |
| 4. DB-clock lease expiry (`TIMESTAMPTZ`, `NOW()`) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |
| 5. Heartbeat renewal (`leaseDurationMs / 3`, owner+fencing checked) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |
| 6. Owner-checked release (`NOW() - 1ms`, stale owner rejected) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |
| 7. Crash recovery (expiry allows takeover) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |
| 8. Process restart recovery | `VERIFIED_IN_SOURCE` | `NOT_VERIFIED` (no multi-process run) | **`BLOCKED`** |
| 9. Concurrent execution prevention | **P0 FAIL when table missing in prod** | `VERIFIED_BY_AUTOMATED_TEST` (when table present) | **`BLOCKED`** |
| 10. Lock key isolation (`770101`–`770107`, `770104` collision fixed) | `VERIFIED_IN_SOURCE` | `VERIFIED_BY_AUTOMATED_TEST` | **`BLOCKED`** |

---

## 5. Smallest Safe Proposed Fix (NOT Applied in Verification Phase)

1. In `services/backend/src/application/services/SchedulerLeaseService.ts`:
   - Change line 138–139 so production **fails closed** by default:
     ```ts
     const isNonProd = process.env['NODE_ENV'] === 'test' || process.env['NODE_ENV'] === 'development';
     this.allowLocalFallbackWhenMissing =
       options?.allowLocalFallbackWhenLeaseTableMissing ?? isNonProd;
     ```
   - In `resolveSessionCapablePostgresUrl()`, do **not** treat unknown/pooler URLs as session-safe by port alone; require explicit opt-in (e.g., `SCHEDULER_ADVISORY_LOCK_DIRECT_URL` verified non-pooled) or disable `PINNED_PG_ADVISORY_LOCK` fallback in production once migration `091` is deployed.
   - Give `PlatformSchedulerCoordinator` and `ShiftSessionScheduler` distinct `SchedulerLeaseService` instances (or pass job-scoped abort sets) so stopping one does not abort the other.
2. Add focused regression tests covering:
   - `NODE_ENV=production` + PG `42P01` + `:6543` pooler throws instead of running `LOCAL_SINGLE_FLIGHT`.
   - Two production instances never run concurrently when lease storage is unavailable.
   - `NODE_ENV=test` / `development` preserves existing local single-flight compatibility.
   - Real PG17 two-process test script exercising scenarios A–F and 1–10 listed in Phase 25.1 Section 4 (blocked until isolated PG17 staging is started).
