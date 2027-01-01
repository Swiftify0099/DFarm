# DFarm Phase 23.1 — Authenticated Checkout Runtime Verification

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `990ed6d3667d35091d644cb1315a4432f0e63bb8`
- **Git Safety**: No branch switch, reset, stash, commit, push, deploy, or live DB mutation performed. All pre-existing modified and untracked files preserved intact. Production checkout code was **not** rewritten. Only one additive regression test file (`services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs`) and the five Phase 23.1 reports were created.

## Environment & Isolation Gate

| Environment Component | Observed State | Status |
|---|---|---|
| Live Supabase (`.env` / `services/backend/.env`) | Points to `fecxjzwookyirqbptsqg.supabase.co` / `aws-1-ap-northeast-2.pooler.supabase.com` | **EXPLICITLY UNTOUCHED** (never queried or mutated) |
| Live Render backend (`apps/dfarm-customer-app/.env`) | `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_API_BASE_URL` = `https://dfarm-backend.onrender.com/api/v1` | **EXPLICITLY UNTOUCHED** for checkout mutations |
| Isolated PostgreSQL 17 staging DB | `com.docker.service` is `Stopped` (`Manual`); no local `postgres` / `psql` installed; `render.staging.yaml.example` is only an unprovisioned template | **`BLOCKED`** |
| Payment gateway sandbox | No gateway SDK (`razorpay`/`stripe`/`cashfree`/`phonepe`) in `services/backend/package.json`; `BUYER_PAYMENT_PROVIDER` and `BUYER_PAYMENT_WEBHOOK_SECRET` unset | **`BLOCKED`** |
| Android device / running emulator | `adb devices -l` returned `0` attached devices/emulators (AVD `Pixel_9_Pro_XL_API_Baklava` exists on disk, but built APKs predate Phase 23 and target live Render/Supabase) | **`BLOCKED`** |
| Offline isolated `pg-mem` + Supertest harness | Synthetic tenants, admins, `MILK_BUYER` accounts, products, addresses, delivery policies (`services/backend/tests/test-harness.mjs`) | **`AVAILABLE`** (used for automated tests; NOT a substitute for PG17 staging) |

## Inspected Phase 23 Artifacts & Source Files

- Phase 23 reports reviewed:
  - `DFARM_PHASE23_CHECKOUT_ROOT_CAUSE_REPORT.md`
  - `DFARM_PHASE23_CUSTOMER_APP_CHECKOUT_TEST_REPORT.md`
  - `DFARM_PHASE23_DUPLICATE_ORDER_PROTECTION.md`
  - `DFARM_PHASE23_ORDER_CREATION_API_AUDIT.md`
  - `DFARM_PHASE23_ORDER_SUCCESS_ANIMATION_QA.md`
  - `DFARM_PHASE23_PAYMENT_STATUS_VALIDATION.md`
  - `DFARM_PHASE23_FINAL_SIGNOFF.md`
- Actual source files reviewed:
  - `services/backend/src/application/services/BuyerOrderService.ts`
  - `services/backend/src/application/services/BuyerPaymentService.ts`
  - `services/backend/src/presentation/routes/buyer-orders.routes.ts`
  - `services/backend/src/presentation/routes/buyer-payment-webhook.routes.ts`
  - `services/backend/src/infrastructure/database/PostgresPool.ts`
  - `services/backend/src/infrastructure/database/TenantDatabaseManager.ts`
  - `services/backend/src/application/services/PlatformSchedulerCoordinator.ts`
  - `supabase/migrations/083_dairy_store_products.sql`, `084_central_store_products.sql`, `086_buyer_orders_payments_subscriptions.sql`
  - `apps/dfarm-customer-app/src/features/buyer/checkoutFlow.ts`
  - `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx`, `cart.tsx`, `orders.tsx`, `order-success.tsx`
  - `apps/dfarm-customer-app/src/components/buyer/OrderSuccessConfetti.tsx`
  - `apps/dfarm-customer-app/src/services/api-client.ts`, `features/buyer/buyerApi.ts`, `features/buyer/buyerFormat.ts`

## Verified API Contracts (Offline Express + `pg-mem`)

| Endpoint | Auth & Permission | Schema Verified | Offline Result | Staging PG17 Runtime |
|---|---|---|---|---|
| `POST /api/v1/buyer/checkout/quote` | `authenticate` + `MILK_BUYER` + `buyer:orders:create` + `resolveBuyerScope` | `QuoteSchema` (`addressId` UUID, `items[1..50]`, optional `selectedSlots`) | **PASS** (`200`) | **`BLOCKED`** |
| `POST /api/v1/buyer/checkout/place` | `authenticate` + `MILK_BUYER` + `buyer:orders:create` + `resolveBuyerScope` | `PlaceCheckoutSchema` (`idempotencyKey` 4–128 chars, `addressId`, `items`, `paymentMethod`, optional `selectedSlots`, `confirmPriceChanges`) | **PASS** (`201` new / `200` duplicate) | **`BLOCKED`** |
| `GET /api/v1/buyer/checkouts/by-idempotency/:idempotencyKey` | `authenticate` + `MILK_BUYER` + `buyer:orders:read` + `resolveBuyerScope` | Scoped by `global_customer_id`, `buyer_membership_id`, `organization_id` | **PASS** (`200` owner returns record with `isDuplicate: true`; other buyer or missing returns `data: null`) | **`BLOCKED`** |

## Scenario Verification Matrix (Item 7)

| # | Scenario | Offline Automated Evidence | Offline Status | Live Staging PG17 | Live Android |
|---|---|---|---|---|---|
| 1 | Successful checkout | `phase23` test 1, `prompt5` test 2 (mixed `DAIRY_STORE` + `DFARM_STORE` + `DAIRY_MILK`, server-authoritative pricing) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 2 | Duplicate Proceed | `phase23-checkout-and-animation.test.ts` (`isSubmittingRef.current` synchronous lock + `disabled` + spinner) | **PASS** (Jest invariant) | **`BLOCKED`** | **`BLOCKED`** |
| 3 | Same idempotency key retry | `phase23` test 1 (`Promise.all`), `phase23-1` tests 3 & 5 (`201` then `200`, `isDuplicate: true`, single order & deduction) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 4 | Network timeout after server-side order creation | `phase23-checkout-and-animation.test.ts` (`classifyCheckoutError` flags `needsReconciliation: true`, `canRetrySafely: false`, no `"registration status"` text) | **PASS** (Jest) | **`BLOCKED`** | **`BLOCKED`** |
| 5 | Order recovery after response loss | `phase23-1` test 4 (`GET /by-idempotency/:key` recovers exact order for owner; returns `null` for other buyer), `phase23-checkout-and-animation.test.ts` (`reconcilePendingCheckout`) | **PASS** (`pg-mem` + Jest) | **`BLOCKED`** | **`BLOCKED`** |
| 6 | Insufficient stock | `phase23` test 1 (single + duplicate-line `3+3 > 5`), `phase23-1` test 4 (`qty 5 > stock 2` rejected `400`) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 7 | Invalid address | `phase23-1` test 4 (non-UUID `addressId` → `400`; cross-dairy/other-buyer `addressId` → `404`) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 8 | Cross-dairy product | `phase23` test 1 (`400` on place), `phase23-1` test 4 (`canProceed: false` on quote for Dairy B product under Dairy A session) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 9 | Customer ownership mismatch | `phase23` test 1 (`403` on forged `buyerMembershipId` / mismatched `X-Dairy-Id`), `phase23-1` test 4 (`403` on forged `globalCustomerId`) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 10 | Concurrent checkout | `prompt5` test 2 (last-unit race → `[201, 409]`), `phase23` test 1 (`Promise.all` identical key → 1 order, 1 deduction) | **PASS** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 11 | Database rollback | `phase23-1` tests 1–2 (DAIRY_STORE `backup.restore()` passed; DFARM_STORE verified single-client `BEGIN`/`ROLLBACK` protocol, real `ROLLBACK` unverified on `pg-mem` — see Stock Rollback report) | **PARTIAL** (`pg-mem` limitation) | **`BLOCKED`** | **`BLOCKED`** |
| 12 | Stock rollback | `phase23-1` tests 1–4 & 7 (see `DFARM_PHASE23_1_STOCK_ROLLBACK_VERIFICATION.md` for latent hazards) | **PASS with findings** (`pg-mem`) | **`BLOCKED`** | **`BLOCKED`** |
| 13 | Duplicate order prevention | `uq_buyer_checkout_idemp`, `DuplicateCheckoutSentinel`, `23505` recovery (`phase23-1` test 3), synchronous `isSubmittingRef`, persistent idempotency key | **PASS** (`pg-mem` + Jest) | **`BLOCKED`** | **`BLOCKED`** |

## Commands Executed & Exact Results

| Command | Result | Exit Code |
|---|---|---:|
| `node --test services/backend/tests/phase23-checkout-and-payments.test.mjs services/backend/tests/prompt5-orders-payments-subscriptions.test.mjs` (in batch with initial `phase23-1` run) | `phase23`: **2/2 PASS**; `prompt5`: **3/3 PASS** (`phase23-1` test 2 caught `pg-mem` `PostgresPool.withTransaction` `ROLLBACK` no-op — see Stock Rollback report) | `1` |
| `node --test services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs` (after updating test 2 to verify protocol & adding tests 6–7) | **6/7 PASS** (test 7 failure injection triggered on `calculateQuote`'s tenant DB call before `controlDb.withTransaction`) | `1` |
| `node --test services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs` (final) | **7/7 PASS**, 0 failed | **`0`** |
| `npx jest --runInBand src/test/phase23-checkout-and-animation.test.ts src/test/prompt4-buyer-app-and-cart.test.ts src/test/prompt5-buyer-orders-and-subscriptions.test.ts src/test/prompt5-remediation-regressions.test.ts` | **4/4 suites, 22/22 tests PASS**, 0 failed | **`0`** |
| `npm run typecheck --workspace=apps/dfarm-customer-app` | `tsc --noEmit` clean | **`0`** |

**Note on unverified runtime behavior**: Because no isolated PostgreSQL 17 staging database or Android device running a Phase 23 build connected to staging is available, the original user-reported runtime `"Proceed"` error cannot yet be declared resolved in live staging/Android runtime.
