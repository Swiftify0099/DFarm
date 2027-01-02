# DFARM Phase 25.1 — Production Safety Audit

- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af`
- **Branch:** `fix/category-aware-milk-measurement-parity`
- **Overall Production Gate Decision:** **`NO-GO`**

---

## 1. Gate Criteria Evaluation

| Gate Criterion | Required for GO | Actual Status | Verdict |
| --- | --- | --- | --- |
| Migration `091` verified on isolated PostgreSQL 17 staging | Yes | DDL/catalog/runner verified in source & `pg-mem`; live PG17 apply, RLS & ACL **BLOCKED** | **FAIL (`BLOCKED`)** |
| Shared scheduler locking safe across backend instances | Yes | Atomic lease design verified in unit doubles; live 2-instance PG17 + PgBouncer test **BLOCKED** | **FAIL (`BLOCKED`)** |
| Production does **not** silently degrade to process-local locking | Yes | `allowLocalFallbackWhenLeaseTableMissing` defaults to `true` even in `NODE_ENV=production` (`SchedulerLeaseService.ts:138-139`); empirically reproduced `maxConcurrent: 2` under `LOCAL_SINGLE_FLIGHT` | **FAIL (P0)** |
| Connection safety not inferred from port alone | Yes | `isTransactionPoolerUrl()` checks only `:6543` and `?pgbouncer=true\|1\|yes` (false negative on `:5432`/`:6432` transaction poolers) | **FAIL (P1)** |
| Buyer order batch hydration verified | Yes | Source verified + query counts `1`/`4`/`5` across 8 scenarios; PG17 `EXPLAIN ANALYZE` **BLOCKED** | **PARTIAL (`BLOCKED` on PG17)** |
| Realtime outbox dispatch safe | Yes | Post-commit ordering, rollback safety, adaptive backoff, and graceful `destroy()` verified in source + tests; PG17 `SKIP LOCKED` **BLOCKED** | **PARTIAL (`BLOCKED` on PG17)** |
| Critical regression tests pass | Yes | Customer `58/58`, Collection `60/60`, Backend `56/56` across 13 suites; `five-farmer` `8/9` (test date bug) + `d4-offline-outbox-sync` timeout (real self-deadlock) | **FAIL (pre-existing deadlock)** |
| Financial accounting unchanged & reconciled | Yes | Phase 25 touched zero accounting code; all 5 golden farmers reconciled to `₹0.00` diff | **PASS** |
| No collection data-loss or duplication risk found | Yes | `401`/`403`/`429`/`5xx`/manual recovery preserve records, `idempotencyKey`, and retry bounds (minor `403` `'BLOCKED'` substring caveat noted); real Android IDB **NOT_VERIFIED** | **PASS (unit/source) / `NOT_VERIFIED` (device)** |

---

## 2. Prioritized Findings Register

| ID | Severity | Status | Location | Summary |
| --- | --- | --- | --- | --- |
| **`P25.1-P0-001`** | **P0 Critical** | **OPEN** | `SchedulerLeaseService.ts:138-139, 293-320` | Production silently falls back to `LOCAL_SINGLE_FLIGHT` when `scheduler_job_leases` is missing (`42P01`) and no non-6543 URL is set, allowing concurrent duplicate job execution across instances. **Empirically reproduced.** |
| **`P25.1-P0-002`** | **P0 Blocker** | **`BLOCKED`** | `supabase/migrations/091_scheduler_job_leases.sql` | Migration `091` and real 2-instance distributed lock concurrency + PgBouncer `:6543` behavior are unverified on PostgreSQL 17 staging (Docker Engine stopped; no staging DB URL; remote Supabase off-limits). |
| **`P25.1-P1-001`** | **P1 High** | **OPEN** | `SchedulerLeaseService.ts:84-113` | `isTransactionPoolerUrl()` detects transaction poolers solely via port `6543` and `?pgbouncer=true\|1\|yes`. Returns `false` for transaction poolers on `:5432`/`:6432` without query param. |
| **`P25.1-P1-002`** | **P1 High** | **OPEN (Pre-existing)** | `MobileOfflineSyncService.ts:1002, 1294`, `rate.service.ts:1183, 1187`, `TenantDatabaseManager.ts:2791, 2799` | `POST /api/v1/sync/outbox/batch` calls `RateService.calculateRate()` without `txDb` inside `tenantDb.withTransaction()`, causing permanent `pg-mem` self-deadlock (`d4-offline-outbox-sync.test.mjs` timeout) and real PostgreSQL pool-exhaustion deadlock risk under load. Introduced in `97085676`. |
| **`P25.1-P2-001`** | **P2 Medium** | **OPEN** | `PlatformSchedulerCoordinator.ts:218`, `ShiftSessionScheduler.ts:52` | Both schedulers share singleton `schedulerLeaseService`; `stop()` on either aborts active leases of the other. |
| **`P25.1-P2-002`** | **P2 Medium** | **OPEN** | `PlatformSchedulerCoordinator.ts:258-295` | Five of seven scheduled jobs ignore `leaseCtx.isOwnershipLost()` / `AbortSignal` mid-run (only `dairyOperationsSweep` and `ShiftSessionScheduler` check cooperatively). |
| **`P25.1-P2-003`** | **P2 Medium** | **OPEN** | `RealtimeEventPublisher.ts:301-307, 896` | `notifyOutboxActivity()` resets `outboxConsecutiveErrors = 0` even during DB outages; `OUTBOX_CROSS_SYNC_OVERLAP_MS = 2000` compares against `UPDATE` `NOW()` rather than commit time. |
| **`P25.1-P3-001`** | **P3 Low** | **OPEN (Pre-existing)** | `five-farmer-one-day-reconciliation.test.mjs:965-975`, `AdvanceService.ts:1161` | Wall-clock date coupling in test fixture causes `300000 !== 100000` on dates after `2027-01-01`. Not an accounting bug. |
| **`P25.1-P3-002`** | **P3 Low** | **OPEN** | `sync-engine.ts:1265-1268` | HTTP 403 `errorMsg.toUpperCase().includes('BLOCKED')` is overly broad and could misclassify non-device-block 403 errors as `DEVICE_BLOCKED`. |
| **`P25.1-P3-003`** | **P3 Low** | **OPEN** | `BuyerOrderService.ts:1032-1097` | `hydrateSellerOrders()` relies on caller `LIMIT 100`/`50` with no internal chunking loop. |
| **`P25.1-P3-004`** | **P3 Low** | **OPEN** | `useCamera.ts:44` | `activeScopeKey` excludes `operatorId`; `useCustomerRealtimeSync.ts` lacks native RN NetInfo listener (uses `navigator.onLine` + XHR errors). |

---

## 3. Production Deployment Decision

**`NO-GO`** — Phase 25 must **not** be deployed to multi-instance production until:
1. `SchedulerLeaseService.ts` fails closed in production (`allowLocalFallbackWhenLeaseTableMissing` defaults to `false` outside `test`/`development`) and stops inferring advisory-lock safety from port number alone — with focused regression tests.
2. Migration `091_scheduler_job_leases.sql` is verified on an isolated PostgreSQL 17 staging database (including RLS/ACL, real 2-process concurrency, expiry/fencing takeover, and PgBouncer `:6543` transaction pooling), and applied to production central DB prior to enabling scheduler fail-closed execution.
3. `BuyerOrderService` `EXPLAIN (ANALYZE, BUFFERS)` and `RealtimeEventPublisher` multi-worker `FOR UPDATE SKIP LOCKED` tests pass on PG17 staging.
4. Pre-existing `MobileOfflineSyncService.ts:1294` nested-connection deadlock (`d4-offline-outbox-sync.test.mjs`) is fixed in a focused remediation PR (and `five-farmer` date fixture is pinned).
5. Real runtime verification (Android/browser for Customer App + Collection App camera & IndexedDB) is completed or explicitly accepted as a post-staging release check.

---

## 4. Note on Unrelated Uncommitted Working Tree Files

The 45 modified files + untracked `supabase/migrations/092_seller_cart_expiry_policy.sql` currently in the working tree are unrelated seller cart expiry / buyer orders changes. They were neither audited for production readiness nor altered in Phase 25.1, and must be reviewed separately before committing or deploying.
