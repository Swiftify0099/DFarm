# DFarm Phase 23.2 — Concurrency & Regression Test Report

- **Date**: `2027-01-01`
- **Environment**: Offline `pg-mem` test doubles (`NODE_ENV=test`), Node test runner (`node --test`), Jest (Customer App), TypeScript `tsc`.
- **Live Supabase / Real Payments / Real Customers**: **None used.**

## Build & Typecheck Results

| Command | Exit Code | Result |
|---|---|---|
| `npm run build --workspace=@dfarm/database` | `0` | Clean compile (`catalog.ts` + `dist`) |
| `npm run build --workspace=@dfarm/backend` | `0` | Clean compile (`BuyerStockCompensationService`, `BuyerOrderService`, `BuyerPaymentService`, `PlatformSchedulerCoordinator`, `PostgresPool`, `TenantDatabaseManager`, routes) |
| `Push-Location apps/dfarm-customer-app; npm run typecheck` (`tsc --noEmit`) | `0` | Clean typecheck |

## Required Concurrency Test Matrix (`phase23-2-concurrency-compensation-reconciliation.test.mjs`)

All 15 required scenarios are implemented with **deterministic barriers/latches (zero arbitrary sleeps)** and executed cleanly (`12/12` test blocks passed, exit code `0`):

| # | Scenario | Test Block | Asserted State | Result |
|---|---|---|---|---|
| 1 | `CAPTURED` webhook vs expiry scheduler (both orderings) | Test 1 | Ordering A: `PLACED`/`PAID`, `COMMITTED`, `expires_at = NULL`, stock `4.000`, `0` `STOCK_IN`. Ordering B: `LATE_PAYMENT_NEEDS_REFUND`, `REFUND_PENDING`, `CANCELLED`, `RELEASED`, stock `5.000`, `1` `STOCK_IN`. | **PASS (`TEST VERIFIED`)** |
| 2 | `FAILED` webhook vs expiry scheduler (both orderings) | Test 2 | `FAILED` + expired → `CANCELLED`/`FAILED`, `RELEASED`, stock `5.000`, `1` `STOCK_IN`; late `FAILED` after expiry → `IGNORED_AFTER_CANCEL`. | **PASS (`TEST VERIFIED`)** |
| 3 | Two expiry workers at the same time | Test 3 | Barrier-synchronized; `expiredOrders` sum `1`, `skippedOrders >= 1`, `1` `STOCK_IN`, `1` job (`COMPLETED`), `1` `CANCELLED` history row. | **PASS (`TEST VERIFIED`)** |
| 4 | Duplicate `CAPTURED` webhook (same concurrent & distinct `eventId`) | Test 4 | Concurrent same ID → `['CAPTURED', 'DUPLICATE_IGNORED']`; distinct ID → `ALREADY_PAID`; `1` `PAYMENT_CONFIRMED` notif; `0` `STOCK_IN`. | **PASS (`TEST VERIFIED`)** |
| 5 | Duplicate `FAILED` webhook (same concurrent & distinct) + delayed after paid | Test 4 & `phase23-1` Test 5 | Concurrent same ID → `['DUPLICATE_IGNORED', 'FAILED']`; delayed after paid → `IGNORED_AFTER_PAID`. | **PASS (`TEST VERIFIED`)** |
| 6 | Compensation retry after DB unavailable / timeout / rollback | Test 5 | `ECONNREFUSED` → `CONNECTION_UNAVAILABLE`, `ETIMEDOUT` → `TIMEOUT`, `40001` → `TRANSACTION_ROLLBACK`, recovery → `COMPLETED` + `1` `STOCK_IN`, permanent `PRODUCT_NOT_FOUND` → `PERMANENT_FAILURE`. | **PASS (`TEST VERIFIED`)** |
| 7 | Duplicate `STOCK_IN` prevention | Tests 5, 6, 8, 9 | DB unique constraints (`23505`) on both tables; multiple `NULL`s allowed; repeated retry & replay create `0` extra movements. | **PASS (`TEST VERIFIED`)** |
| 8 | Concurrent cancellation | Test 7 | `[200, 409]`, `1` `STOCK_IN`, stock `5.000`, repeat `releaseOrderReservationsIdempotent()` returns `0`; active `COD`/`PAID` orders refuse direct release (`0`). | **PASS (`TEST VERIFIED`)** |
| 9 | Concurrent stock restore (3 concurrent retry workers) | Test 5 | `executedCount === 1`, `1` `STOCK_IN`, stock `10.000`, job `COMPLETED`. | **PASS (`TEST VERIFIED`)** |
| 10 | Version conflict (`AND version = $4`) & exhaustion | Test 6 | External bump `6 → 5 (v1 → v2)` retries cleanly to `7.000 (v3)` (`VERSION_CONFLICT_RETRY` logged); exhausted retries keep job `PENDING` (`VERSION_CONFLICT`). | **PASS (`TEST VERIFIED`)** |
| 11 | `DFARM_STORE` rollback | Test 8 & `phase23-1` Test 2 | Expiry rollback leaves reservation `RESERVED`, order `PENDING_PAYMENT`, stock `8.000`; all 7 checkout insert failures roll back cleanly on `pg-mem`. | **PASS (`TEST VERIFIED`)** |
| 12 | `DAIRY_STORE` rollback | Test 8 & `phase23-1` Test 1 | Tenant `40001` rollback leaves stock `8.000`, `0` `STOCK_IN`, job `PENDING` (`TRANSACTION_ROLLBACK`). | **PASS (`TEST VERIFIED`)** |
| 13 | Process interruption after compensation intent | Test 9 (A) | Staged `PENDING` job recovered after restart to `COMPLETED` with `1` `STOCK_IN`. | **PASS (`TEST VERIFIED`)** |
| 14 | Process interruption after tenant `STOCK_IN` movement | Test 9 (B) | Stale-locked `RETRYING` job detects existing `idempotency_key`, skips stock update, logs `RECONCILED_ALREADY_APPLIED`, marks `COMPLETED` with winner's `completed_movement_id`. | **PASS (`TEST VERIFIED`)** |
| 15 | Pending compensation recovery after restart | Test 9 & `phase23-1` Test 7 | `PlatformSchedulerCoordinator.runBuyerStockCompensationSweepOnce()` recovers pending jobs and populates `/scheduler/status`. | **PASS (`TEST VERIFIED`)** |

## Full Regression Suite Results

| Suite | Tests Passed / Total | Exit Code |
|---|---|---|
| `services/backend/tests/phase23-2-concurrency-compensation-reconciliation.test.mjs` | `12 / 12` | `0` |
| `services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs` | `7 / 7` | `0` |
| `services/backend/tests/phase23-checkout-and-payments.test.mjs` | `2 / 2` | `0` |
| `services/backend/tests/prompt5-orders-payments-subscriptions.test.mjs` | `3 / 3` | `0` |
| `services/backend/tests/prompt3-stores-and-catalog.test.mjs` | `4 / 4` | `0` |
| `services/backend/tests/prompt4-buyer-catalog-and-addresses.test.mjs` | `4 / 4` | `0` |
| `services/backend/tests/d3-inventory-and-pnl-reconciliation.test.mjs` | `3 / 3` | `0` |
| `services/backend/tests/retail-bulk-068-sales-dispatch.test.mjs` | `5 / 5` | `0` |
| `services/backend/tests/phase22-operations-audit.test.mjs` | `5 / 5` | `0` |
| `services/backend/tests/d7-schedulers-and-notifications.test.mjs` | `3 / 3` | `0` |
| `services/backend/tests/buyer-admin-menu-and-scheduler-audit.test.mjs` | `2 / 2` | `0` |
| Customer App Jest (5 suites: `phase23-checkout-and-animation`, `prompt5-buyer-orders-and-subscriptions`, `prompt5-remediation-regressions`, `prompt4-buyer-app-and-cart`, `dairy-store-mobile`) | `25 / 25` | `0` |

**Total executed & passing**: `50/50` backend tests (11 suites) + `25/25` Customer App Jest tests (5 suites).
*(All backend runs executed with `$env:NODE_ENV='test'` against `pg-mem`; no real PostgreSQL 17, real payment gateway, or Android device/emulator was used.)*

## Note on Initial Test Run Failures Caught & Resolved

1. `phase23-2` initial run failed `setupOnlineDairy` (missing `assert` on response; `houseBuilding: '1'` too short → changed to `'10A'`) and Test 6 (inline bump inside `withTransaction` rolled back with `backup.restore()` → moved external committed bump to run right after attempt 1 rolled back).
2. `phase23-2` Test 4 caught the real `pg-mem` bug where `INSERT ... ON CONFLICT DO NOTHING RETURNING id` returned the existing row instead of `0` rows → fixed in `BuyerPaymentService.ts` and `BuyerStockCompensationService.ts` via explicit generated-UUID comparison. Rerun passed `12/12` (`exit 0`).
