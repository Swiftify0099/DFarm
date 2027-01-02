# DFarm Phase 23.3 — Stock Compensation Runtime Verification

- **Date**: `2027-01-01`
- **Real Tenant PostgreSQL Runtime**: **`BLOCKED`** (no isolated PG17 staging or running Docker daemon)
- **Offline `pg-mem` Compensation & Recovery Rerun**: **`TEST VERIFIED`** (exit `0`)

## Scenario Status Matrix (Section 6)

| Scenario | Offline `pg-mem` Verification (`phase23-2` / `phase23-1`) | Real Tenant PG17 Runtime |
|---|---|---|
| Connection refused (`ECONNREFUSED`) → durable `PENDING` intent (`CONNECTION_UNAVAILABLE`) | **PASS** (`phase23-2` Test 5, `phase23-1` Test 7) | **`BLOCKED`** |
| Query timeout (`ETIMEDOUT`) → `PENDING` (`TIMEOUT`, backoff grows) | **PASS** (`phase23-2` Test 5) | **`BLOCKED`** |
| Transaction rollback (`40001`) → tenant stock untouched, `PENDING` (`TRANSACTION_ROLLBACK`) | **PASS** (`phase23-2` Tests 5 & 8) | **`BLOCKED`** |
| Duplicate & 3x concurrent retry → exactly `1` `STOCK_IN` movement | **PASS** (`phase23-2` Test 5) | **`BLOCKED`** |
| Application restart with `PENDING` intent (crash boundary A) | **PASS** (`phase23-2` Test 9) | **`BLOCKED`** |
| Crash after tenant `STOCK_IN` commit before control-plane completion (crash boundary B, stale lock reclaim) | **PASS** (`phase23-2` Test 9 — `RECONCILED_ALREADY_APPLIED`, `0` double restore) | **`BLOCKED`** |
| Permanent failure (`PRODUCT_NOT_FOUND`) + alert notification | **PASS** (`phase23-2` Test 5) | **`BLOCKED`** |
| Manual recovery route (`POST /api/v1/platform/central-store/stock-compensations/retry`) & tenant-isolated monitoring (`GET .../stock-compensations`) | **PASS** (`phase23-2` Test 5) | **`BLOCKED`** |
| Audit event trail (`buyer_stock_compensation_events`) | **PASS** (`INTENT_CREATED`, `ATTEMPT_STARTED`, `VERSION_CONFLICT_RETRY`, `RETRY_SCHEDULED`, `COMPLETED`, `RECONCILED_ALREADY_APPLIED`, `PERMANENT_FAILURE`) | **`BLOCKED`** |
| Exact integer milli-unit (`BigInt`, `NUMERIC(12,3)`) reconciliation (`0.000` diff) | **PASS** (`phase23-2` Test 11: `DAIRY_STORE` `25.000 → 17.500 (3.000 PENDING) → 20.500`, `DFARM_STORE` `20.000 → 17.500`) | **`BLOCKED`** |
| Never marks `COMPLETED` prior to tenant commit | **SOURCE VERIFIED** & **`TEST VERIFIED`** (`BuyerStockCompensationService.ts:750-776`) | **`BLOCKED`** |

## Exact Build & Regression Commands Verified in Phase 23.3

| Command | Exit Code | Result |
|---|---|---|
| `npm run build --workspace=@dfarm/database` | `0` | Clean compile |
| `npm run build --workspace=@dfarm/backend` | `0` | Clean compile |
| `Push-Location apps/dfarm-customer-app; npm run typecheck` | `0` | Clean `tsc --noEmit` |
| `npx jest src/test/phase23-checkout-and-animation.test.ts src/test/prompt5-buyer-orders-and-subscriptions.test.ts src/test/prompt5-remediation-regressions.test.ts src/test/prompt4-buyer-app-and-cart.test.ts src/test/dairy-store-mobile.test.ts --no-coverage` | `0` | `5/5` suites, `25/25` tests PASS |
| `node --test tests/phase23-2-concurrency-compensation-reconciliation.test.mjs` | `0` | `12/12` PASS |
| `node --test tests/phase23-1-checkout-rollback-and-runtime.test.mjs` | `0` | `7/7` PASS |
| `node --test tests/phase23-checkout-and-payments.test.mjs` | `0` | `2/2` PASS |
| `node --test tests/prompt5-orders-payments-subscriptions.test.mjs` | `0` | `3/3` PASS |
| `node --test tests/prompt3-stores-and-catalog.test.mjs` | `0` | `4/4` PASS |
| `node --test tests/prompt4-buyer-catalog-and-addresses.test.mjs` | `0` | `4/4` PASS |
| `node --test tests/d3-inventory-and-pnl-reconciliation.test.mjs` | `0` | `3/3` PASS |
| `node --test tests/retail-bulk-068-sales-dispatch.test.mjs` | `0` | `5/5` PASS |
| `node --test tests/phase22-operations-audit.test.mjs` | `0` | `5/5` PASS |

**Note**: `services/backend/tests/` ran under `NODE_ENV=test` against offline `pg-mem` (zero live Supabase writes).
