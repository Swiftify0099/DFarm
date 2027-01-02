# DFarm Phase 23.4 — Checkout Regression Tests & Build Results

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `71e2f29f` (`origin/main`)

## Build & Typecheck Commands

| Command | Exit Code | Result |
|---|---:|---|
| `npm run build --workspace=@dfarm/shared-validation` | `0` | PASS (`tsc`) |
| `npm run build --workspace=@dfarm/database` | `0` | PASS (`tsc`) |
| `npm run build --workspace=@dfarm/backend` | `0` | PASS (`tsc`) |
| `npm run typecheck --workspace=apps/dfarm-customer-app` | `0` | PASS (`tsc --noEmit`) |

## Baseline Tests (Before Phase 23.4 Fix)

| Command | Suites | Tests | Exit Code |
|---|---:|---:|---:|
| `node --test phase23-checkout-and-payments.test.mjs phase23-1-checkout-rollback-and-runtime.test.mjs phase23-2-concurrency-compensation-reconciliation.test.mjs prompt5-orders-payments-subscriptions.test.mjs` | `4` | `24 passed, 0 failed` | `0` |
| `npx jest --runInBand src/test/phase23-checkout-and-animation.test.ts src/test/prompt4-buyer-app-and-cart.test.ts src/test/prompt5-buyer-orders-and-subscriptions.test.ts src/test/prompt5-remediation-regressions.test.ts` | `4` | `22 passed, 0 failed` | `0` |

## Verification Tests (After Phase 23.4 Fix)

| Command | Suites | Tests | Exit Code |
|---|---:|---:|---:|
| `npx jest --runInBand src/test/phase23-checkout-and-animation.test.ts src/test/prompt4-buyer-app-and-cart.test.ts src/test/prompt5-buyer-orders-and-subscriptions.test.ts src/test/prompt5-remediation-regressions.test.ts` | `4` | **`23 passed, 0 failed`** | **`0`** |
| `node --test services/backend/tests/phase23-4-checkout-root-cause.test.mjs services/backend/tests/phase23-checkout-and-payments.test.mjs services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs services/backend/tests/phase23-2-concurrency-compensation-reconciliation.test.mjs services/backend/tests/prompt5-orders-payments-subscriptions.test.mjs services/backend/tests/prompt4-buyer-catalog-and-addresses.test.mjs services/backend/tests/buyer-admin-menu-and-scheduler-audit.test.mjs services/backend/tests/prompt3-stores-and-catalog.test.mjs` | `8` | **`36 passed, 0 failed`** | **`0`** |

Breakdown of the 8 passing backend suites (`36/36`, `duration_ms: 246917.5179`):
1. `buyer-admin-menu-and-scheduler-audit.test.mjs` — `2/2 PASS`
2. `phase23-1-checkout-rollback-and-runtime.test.mjs` — `7/7 PASS`
3. `phase23-2-concurrency-compensation-reconciliation.test.mjs` — `12/12 PASS` (R1–R6 intact)
4. `phase23-4-checkout-root-cause.test.mjs` — **`2/2 PASS`**
5. `phase23-checkout-and-payments.test.mjs` — `2/2 PASS`
6. `prompt3-stores-and-catalog.test.mjs` — `4/4 PASS`
7. `prompt4-buyer-catalog-and-addresses.test.mjs` — `4/4 PASS`
8. `prompt5-orders-payments-subscriptions.test.mjs` — `3/3 PASS`

## 25-Scenario Coverage Matrix

| # | Scenario | Suite Evidence | Status |
|---|---|---|---|
| 1 | Valid single-product checkout | `phase23-4` test 2 (`DAIRY_STORE` & `DFARM_STORE`) | **`TEST VERIFIED`** (pg-mem) |
| 2 | Valid multi-product checkout | `phase23-4` test 2, `prompt5` test 2 (mixed split) | **`TEST VERIFIED`** (pg-mem) |
| 3 | COD checkout | `phase23-4` test 2 (`COD_PENDING`, exact totals) | **`TEST VERIFIED`** (pg-mem) |
| 4 | `ONLINE` unconfigured error | `phase23-4` test 2 (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`) | **`TEST VERIFIED`** (pg-mem) |
| 5 | Customer authentication | `phase23-4` test 2 (`401`), Jest `401` re-auth lock check | **`TEST VERIFIED`** |
| 6 | Address validation | `phase23-4` test 2 (`400` non-UUID), `phase23-1` test 4 (`404` wrong owner) | **`TEST VERIFIED`** (pg-mem) |
| 7 | Product ownership | `phase23-4` test 2 (`DAIRY_STORE` Dairy B rejected under Dairy A) | **`TEST VERIFIED`** (pg-mem) |
| 8 | Dairy ownership | `phase23-4` test 2 (`403` mismatched `X-Dairy-Id`) | **`TEST VERIFIED`** (pg-mem) |
| 9 | Stock available | `phase23-4` test 2 (deducted `10 → 8 → 7`) | **`TEST VERIFIED`** (pg-mem) |
| 10 | Stock insufficient | `phase23-4` test 2 (`qty 99 > 10` → `400`), `phase23` test 1 | **`TEST VERIFIED`** (pg-mem) |
| 11 | Duplicate Proceed | `phase23` Jest (`isSubmittingRef`), `phase23` backend (`Promise.all`) | **`TEST VERIFIED`** |
| 12 | Stale idempotency key (different cart) | `phase23-4` Jest (`evaluatePendingAttemptForCart` → `STALE_OTHER_CART`) | **`TEST VERIFIED`** |
| 13 | New checkout after previous success | `phase23-4` test 2 (`DS` → `CS` → `MX`, 3 distinct orders) | **`TEST VERIFIED`** (pg-mem) |
| 14 | Response lost after order creation | `phase23-4` test 2 (`GET /by-idempotency/:key` + replay `200`) | **`TEST VERIFIED`** (pg-mem) |
| 15 | Order recovery | `phase23-4` test 2 (owner recovers; other buyer gets `null`) | **`TEST VERIFIED`** (pg-mem) |
| 16 | Payment pending | `phase23` test 2, `phase23-2` tests 1–2, Jest confetti suppression | **`TEST VERIFIED`** (pg-mem) |
| 17 | Payment failure | `phase23` test 2, `phase23-2` test 2, Jest confetti suppression | **`TEST VERIFIED`** (pg-mem) |
| 18 | Payment capture | `phase23` test 2, `phase23-2` test 1 (race-safe commit) | **`TEST VERIFIED`** (pg-mem) |
| 19 | DB rollback | `phase23-1` tests 1–2, `phase23-2` test 10, `phase23-4` test 2 (`42703`) | **`TEST VERIFIED`** (pg-mem) |
| 20 | `DFARM_STORE` checkout | `phase23-4` test 2 (`organization_id = null`, stock `10 → 9 → 7`) | **`TEST VERIFIED`** (pg-mem) |
| 21 | `DAIRY_STORE` checkout | `phase23-4` test 2 (`organization_id = dairyA.orgId`, stock `10 → 8 → 7`) | **`TEST VERIFIED`** (pg-mem) |
| 22 | Cart retained on failure | `phase23` Jest (`onError` & `handleCheckStaleAttempt` never call `clearCart()`) | **`TEST VERIFIED`** |
| 23 | Cart cleared on confirmed placement | `checkout.tsx` `completePersistedCheckout` after `isValidPersistedCheckout` | **`SOURCE VERIFIED`** |
| 24 | My Orders displays persisted order | `phase23-4` test 2 (`GET /buyer/checkouts` returns all 3 checkouts) | **`TEST VERIFIED`** (pg-mem) |
| 25 | Success animation only for confirmed orders | `phase23` Jest (`isConfirmedOrderForCelebration`), `OrderSuccessConfetti.tsx` | **`TEST VERIFIED`** (logic) / **`NOT VERIFIED`** (Android live) |
| 26 | Missing migration `42703` / `42P01` handling | `phase23-4` tests 1 & 2 (`503 SCHEMA_MIGRATION_REQUIRED`, no SQL leak, zero order/stock leak) | **`TEST VERIFIED`** (pg-mem) |

**Important**: All backend integration tests above run against isolated offline `pg-mem` — they are **not** substitutes for real PostgreSQL 17 staging or live Android E2E verification.
