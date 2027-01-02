# DFARM Phase 25.1 — Final Sign-Off Report

- **Repository:** `Swiftify0099/DFarm`
- **Branch:** `fix/category-aware-milk-measurement-parity` (tracking `origin/main`, `0` ahead / `0` behind)
- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af`
- **Audit Scope:** Phase 25A & 25B independent verification and production safety audit (Phase 25C **not** started; zero feature rewrites; zero git mutations; zero production touches)
- **Final Production Decision:** **`NO-GO`**

---

## 1. Executive Summary

Phase 25A (Customer App + Collection App) and Phase 25B (`BuyerOrderService` batch hydration, `RealtimeEventPublisher` post-commit adaptive outbox, and collision-free scheduler job keys) are substantially sound in source code and offline automated tests:
- Typechecks & Collection Vite build: **all PASS (exit `0`)**
- Customer App Jest: **`8/8` suites, `58/58` passed**
- Collection App Vitest: **`13/13` files, `60/60` passed** *(Phase 25A report listed 62; live count is 60)*
- Backend regression suites: **`13/15` files (`56/56` tests) passed**, plus `five-farmer` **`8/9`** (all 5 golden farmers **`₹0.00` diff**), and `d4-offline-outbox-sync` **timed out** (`0/1`).

However, this audit blocks production deployment (**`NO-GO`**) due to **one confirmed P0 production safety defect**, **unverified/blocked PostgreSQL 17 staging checks**, and **one pre-existing backend self-deadlock**:

1. **P0 Defect (`SchedulerLeaseService.ts:138-139, 293-320`):** `allowLocalFallbackWhenLeaseTableMissing` defaults to `true` even in `NODE_ENV=production`. Empirically reproduced two production instances concurrently running `buyerExpiredReservations` (`maxConcurrent: 2`, `lockMode: 'LOCAL_SINGLE_FLIGHT'`) when migration `091` is absent and only `:6543` pooler URLs exist.
2. **P0 Blocker (PostgreSQL 17 Staging `BLOCKED`):** Docker Engine is not running, no local PostgreSQL server/CLI exists, and no staging DB URL is configured. Remote Supabase (`DATABASE_URL` `:6543`, `DIRECT_URL` `:5432`) is strictly off-limits. Migration `091`, real 2-process lock concurrency, PgBouncer transaction-mode compatibility, `BuyerOrderService` `EXPLAIN ANALYZE`, and `RealtimeEventPublisher` `FOR UPDATE SKIP LOCKED` remain **`BLOCKED`**.
3. **P1 Finding (`SchedulerLeaseService.ts:84-113`):** `isTransactionPoolerUrl()` relies only on port `6543` and `?pgbouncer=true|1|yes` (returns `false` for transaction poolers on `:5432`/`:6432` without query param).
4. **P1 Pre-existing Deadlock (`MobileOfflineSyncService.ts:1294`):** Calling `RateService.calculateRate()` without `txDb` inside `tenantDb.withTransaction()` deadlocks on `TenantDatabaseManager`'s non-reentrant `txMutex` (`d4-offline-outbox-sync.test.mjs` timeout) and risks real PostgreSQL pool exhaustion under load.
5. **P3 Pre-existing Test Fixture Date Bug (`five-farmer-one-day-reconciliation.test.mjs:975`):** `300000 !== 100000` is caused by `AdvanceService.ts:1161` using `NOW()` (`2027-01-02`) while the test hardcodes bill date `'2027-01-01'`. **Not** an accounting regression.

---

## 2. Phase 25.1 Deliverables Index (`docs/reports/phase-25.1/`)

1. `DFARM_PHASE25_1_GIT_BASELINE.md`
2. `DFARM_PHASE25_1_SOURCE_VERIFICATION.md`
3. `DFARM_PHASE25_1_POSTGRES17_MIGRATION_REPORT.md`
4. `DFARM_PHASE25_1_DISTRIBUTED_LOCK_TEST_REPORT.md`
5. `DFARM_PHASE25_1_BUYER_ORDER_PERFORMANCE_REPORT.md`
6. `DFARM_PHASE25_1_REALTIME_OUTBOX_REPORT.md`
7. `DFARM_PHASE25_1_REGRESSION_TEST_REPORT.md`
8. `DFARM_PHASE25_1_PRODUCTION_SAFETY_AUDIT.md`
9. `DFARM_PHASE25_1_FINAL_SIGNOFF.md`

---

## 3. Exact Unblocks Required Before Re-Running Go/No-Go

1. Fix `SchedulerLeaseService.ts` default to fail closed outside `test`/`development`, remove port-only session safety assumptions, separate singleton lease services per scheduler, and add focused P0 regression tests.
2. Start Docker Desktop (or provision an isolated PostgreSQL 17 + PgBouncer staging database) and run migration `091`, multi-process distributed lock tests, `BuyerOrderService` `EXPLAIN (ANALYZE, BUFFERS)`, and `RealtimeEventPublisher` `SKIP LOCKED` verification.
3. Fix `MobileOfflineSyncService.ts:1294` nested DB call (pre-existing deadlock causing `d4-offline-outbox-sync.test.mjs` timeout) and stabilize the `five-farmer` legacy advance test fixture date.
4. Complete real Android/browser runtime smoke verification for Customer App SSE/refetch and Collection App camera/IndexedDB recovery.
5. Reconcile/review the separate buyer orders / cart expiry commit `61439028` (`092_seller_cart_expiry_policy.sql` and 45 files, committed externally during this audit while previously unstaged) independently of Phase 25.
