# DFarm Phase 23.4 — Checkout Failure Root Cause Report

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `71e2f29f` (`origin/main`)
- **Git Safety**: No branch switch, reset, clean, stash, rebase, merge, commit, push, deploy, or live production DB access performed. All pre-existing Phase 23/23.1/23.2 files and commits preserved.

## Summary of Investigation & Category Classification

Live authenticated Android reproduction against production Supabase / Render was **`BLOCKED` / `NOT VERIFIED`**:
- `adb devices` returned `0` attached devices or running emulators.
- Docker Desktop Linux engine is not running (`npipe:////./pipe/dockerDesktopLinuxEngine` missing); no local `psql`/`postgres` is installed.
- Root `.env` targets live Supabase (`aws-1-ap-northeast-2.pooler.supabase.com`), which was **not** accessed or mutated (`"Do not use live production database."`).
- `apps/dfarm-customer-app/.env` targets `https://dfarm-backend.onrender.com/api/v1`. Unauthenticated probe confirmed `/health/live` returns `200 UP` and `/api/v1/buyer/*` returns `401 UNAUTHORIZED` (router prefix mounted; because `router.use(authenticate)` runs before child-route matching, unauthenticated `401` cannot distinguish commit `e7c3dafa` vs `71e2f29f`).

## Exact Failure Categories Evaluated (A–O)

| Category | Status | Evidence |
|---|---|---|
| A. Proceed sends no request | Not in current source | `cart.tsx` → `checkout.tsx` → `buyerApi.placeCheckout` sends `POST /buyer/checkout/place` when `canPlace === true`. |
| B. Request fails before reaching backend | Not in current source (Render cold-start timeout possible) | `apps/dfarm-customer-app/.env` uses valid HTTPS URL; `/health/live` returned `200 UP`. Note: Render free tier can exceed 45s client timeout on cold start. |
| C. Backend auth fails | Not in current valid `MILK_BUYER` session | Verified `authenticate`, `authorizeRoles('MILK_BUYER')`, `buyer:orders:create`. **Defect found**: if session expires during reconciliation or quote load, `checkout.tsx` masked `"Sign In Again"` behind `"Check Order Status"` / `"Retry Quote"` (**FIXED**). |
| D. Backend validation rejects payload | No schema mismatch found | Field-by-field audit confirms 100% match with `QuoteSchema` and `PlaceCheckoutSchema`. |
| E. Ownership resolution fails | No bug in valid scope | `resolveBuyerScope` + `verifyBuyer` succeed for active buyer; cross-dairy headers & forged IDs properly return `403`. |
| F. Product/stock validation fails | Works as designed | Fails closed on inactive/OOS/cross-dairy products or insufficient stock. |
| G. Payment initialization fails | **Expected when `ONLINE` unconfigured** | `BUYER_PAYMENT_PROVIDER` / `BUYER_PAYMENT_WEBHOOK_SECRET` unset in repo config & `render.yaml`; `ONLINE` returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED` with zero order created and zero stock deducted. `COD` works when enabled in delivery policy. |
| H. Database transaction rolls back | Working in `HEAD` (`71e2f29f`) | Atomic `tdb.withTransaction` + `db.withTransaction`; `pg-mem` backup/restore verified (`24/24` → `36/36` tests). Real PG17 **`BLOCKED`**. |
| I. Order inserted but response fails | Recoverable via `GET /by-idempotency/:key` | Verified recovery returns single persisted order (`isDuplicate: true`). |
| J. App cannot parse response | No bug found | `res.data?.data` matches `{ checkout, sellerOrders, isDuplicate }`. |
| K. `isValidPersistedCheckout()` rejects valid order | No bug found | Verified against real Express response (`id` UUID, `checkoutRef`, non-empty `sellerOrders` with `id` + `orderNumber`). |
| L. Navigation fails | Fallback present | `checkout.tsx` wraps `router.replace('/(buyer)/order-success')` in `try/catch` falling back to `/(buyer)/orders`. |
| **M. Existing/stale idempotency key reused for new cart** | **CONFIRMED BUG & FIXED** | `checkout.tsx:253-270` reused a stale `UNCERTAIN`/`IN_FLIGHT` `idempotencyKey` even when `pending.fingerprint !== inputFingerprint`, risking clearing the new cart or returning an old order! |
| **N. Migration / database schema missing/outdated** | **CRITICAL CONFIRMED RISK & ERROR-HANDLING FIX** | `HEAD` (`71e2f29f`, `origin/main`) unconditionally writes `idempotency_key` to `dairy_store_stock_movements` (**Migration `090`**) and `central_store_stock_movements` (**Migration `089`**), and `compensateRestoreStock()` writes to `buyer_stock_compensation_jobs` (**Migration `089`**). `render.yaml` auto-deploys with **no automatic migration step** (`server.ts` does not run `MigrationRunner`). Missing `089`/`090` causes PG `42703`/`42P01`, previously surfaced as generic `500` triggering an infinite `"Check Order Status"` loop! |
| O. Valid pending order shown as generic error | No (handled explicitly) | `order-success.tsx` & `orders.tsx` distinguish `PENDING_PAYMENT`, `PAYMENT_FAILED`, `COD_PENDING`, and `PAID`. |

## Exact Original Error, Screen, Endpoint, Payload & Root Causes

- **Exact Original Live Error (Redacted)**: **`NOT VERIFIED`** (no authenticated buyer session, no Android device, no staging DB; live Supabase untouched).
- **Exact Failing Screen (Code-Level Confirmed)**: `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx` (`handleReconcile`, `useEffect` pending-attempt hydration, `quoteQuery.isError`).
- **Exact API Endpoints**:
  - `POST /api/v1/buyer/checkout/quote`
  - `POST /api/v1/buyer/checkout/place`
  - `GET /api/v1/buyer/checkouts/by-idempotency/:idempotencyKey`
- **Representative Request Payload (Synthetic, Redacted)**:
  ```json
  {
    "idempotencyKey": "CHK-P234-DS-...",
    "addressId": "<uuid>",
    "items": [
      {
        "ownershipType": "DAIRY_STORE",
        "productId": "<uuid>",
        "quantity": 2,
        "expectedUnitPrice": 60
      }
    ],
    "paymentMethod": "COD",
    "selectedSlots": { "DAIRY": "MORNING" },
    "confirmPriceChanges": false
  }
  ```
- **Simulated Missing-Migration Failure Response (Before Fix vs After Fix)**:
  - **Before Fix**: PG `42703` (`column "idempotency_key" of relation "dairy_store_stock_movements" does not exist`) / `42P01` (`relation "buyer_stock_compensation_jobs" does not exist`) fell through `error-handler.ts` to HTTP `500 INTERNAL_SERVER_ERROR` (`"An unexpected server error occurred. Please contact system support."`), which set `needsReconciliation: true` → `GET /by-idempotency/:key` returned `null` → user retried → looped infinitely.
  - **After Fix**: HTTP `503` `{ "success": false, "error": { "code": "SCHEMA_MIGRATION_REQUIRED", "message": "Service is temporarily unavailable while a database update is pending. Please try again shortly." } }`. Zero order created, stock unchanged (when single-store tx rolls back), zero SQL leaked, client shows `"Store update in progress"` with `needsReconciliation: false` and cart retained.
- **Was Order Created on Error?**:
  - On `42703` (`090` missing on `DAIRY_STORE` or `089` missing on `DFARM_STORE`): **No** (rolled back cleanly).
  - On mixed `DAIRY_STORE` + `DFARM_STORE` where `090` is present but `089` is missing: **`DAIRY_STORE` deduction commits first**, control-plane fails `42703`, and `compensateRestoreStock()` fails `42P01` — **no order created, stock left deducted until `089` is applied and restored**.
  - On `503 PAYMENT_PROVIDER_NOT_CONFIGURED`: **No**.
  - On stale `UNCERTAIN`/`IN_FLIGHT` key reuse (`checkout.tsx`): **Old order from Cart A was already created; Cart B risked being wiped without placing Cart B**.

## Exact Files Changed in Phase 23.4

1. `services/backend/src/middleware/error-handler.ts` (+15 lines) — explicit PG `42703` / `42P01` → safe HTTP `503 SCHEMA_MIGRATION_REQUIRED` with structured server logging and zero SQL leakage.
2. `apps/dfarm-customer-app/src/features/buyer/checkoutFlow.ts` (+55 lines) — added `evaluatePendingAttemptForCart()`, `shouldKeepReconciliationLockAfterError()`, and `SCHEMA_MIGRATION_REQUIRED` error classification.
3. `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx` (+161 / -19 lines) — fingerprint-scoped pending-attempt handling (`stalePendingAttempt` banner + non-destructive `"Check Previous Order"`), fresh key generation for changed carts, fixed `handleReconcile` catch override, and `"Sign In Again"` recovery on `401` quote errors.
4. `services/backend/tests/phase23-4-checkout-root-cause.test.mjs` (new) — 2 comprehensive integration tests covering `42703`/`42P01` classification, single-product & mixed checkouts, COD vs unconfigured `ONLINE`, auth/ownership/stock/address errors, idempotency recovery, and simulated missing Migration `090`.
5. `apps/dfarm-customer-app/src/test/phase23-checkout-and-animation.test.ts` (+57 lines) — added Phase 23.4 regression test for `evaluatePendingAttemptForCart`, `shouldKeepReconciliationLockAfterError`, `SCHEMA_MIGRATION_REQUIRED`, and `checkout.tsx` safety invariants.

## Note on Operational Configuration Requirements

Before live customer checkout can succeed on staging/production:
1. Ensure Migrations `089` (control-plane DB) and `090` (every tenant DB) are applied **before** serving `71e2f29f`.
2. Ensure `buyer_seller_delivery_policies` has `delivery_enabled = TRUE`, the customer's 6-digit PIN code in `serviceable_pin_codes`, and `cod_enabled = TRUE` (since `ONLINE` gateway is unconfigured).
3. Ensure the customer has at least one saved, non-deleted `buyer_delivery_addresses` row whose PIN matches the seller's delivery policy.

## Tests Before vs After Fix

- **Before Fix**:
  - Backend (4 suites): `24/24 PASS`, exit `0`
  - Customer App Jest (4 suites): `22/22 PASS`, exit `0`
- **After Fix**:
  - `@dfarm/shared-validation` build: exit `0`
  - `@dfarm/database` build: exit `0`
  - `@dfarm/backend` build: exit `0`
  - `apps/dfarm-customer-app` typecheck (`tsc --noEmit`): exit `0`
  - Customer App Jest (4 suites): **`23/23 PASS`**, exit `0`
  - Backend integration (8 suites incl. `phase23-4`): **`36/36 PASS`**, exit `0`

## Remaining Blockers

- Real PostgreSQL 17 staging database (Docker Desktop stopped; no local `psql`/`postgres`).
- Verification of Migrations `089`/`090` and `buyer_seller_delivery_policies` rows on runtime Supabase DBs (live production DB untouched per safety rule).
- Live Android emulator/device authenticated end-to-end checkout (`0` ADB devices).
- Real payment gateway sandbox credentials & SDK (`BUYER_PAYMENT_PROVIDER` / `BUYER_PAYMENT_WEBHOOK_SECRET` unset).
