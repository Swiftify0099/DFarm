# DFarm Phase 23.4 — Idempotency Recovery Audit & Fix

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **HEAD**: `71e2f29f`
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`** (offline `pg-mem` + Jest); Android device persistence across cold process kill **`NOT VERIFIED`**.

## Mechanisms Audited

- `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx` (`isSubmittingRef`, `idempotencyKey`, `handleReconcile`, `handleCheckStaleAttempt`, `useEffect` fingerprint check, `completePersistedCheckout`)
- `apps/dfarm-customer-app/src/features/buyer/checkoutFlow.ts` (`buildCheckoutFingerprint`, `evaluatePendingAttemptForCart`, `shouldKeepReconciliationLockAfterError`, `isValidPersistedCheckout`, `reconcilePendingCheckout`, `usePendingCheckoutStore`)
- `services/backend/src/application/services/BuyerOrderService.ts` (`placeCheckout`, `DuplicateCheckoutSentinel`, PG `23505` recovery, `getBuyerCheckoutByIdempotencyKey`)
- `services/backend/src/presentation/routes/buyer-orders.routes.ts` (`GET /api/v1/buyer/checkouts/by-idempotency/:idempotencyKey`)

## Defects Found & Fixed in Phase 23.4

### 1. Stale `UNCERTAIN` / `IN_FLIGHT` Key Reused Across Different Carts (HIGH)
- **Before (`checkout.tsx:253-270`)**: When a previous checkout attempt for Cart A (`fingerprint F1`, `key K1`) remained `UNCERTAIN` or `IN_FLIGHT` and the customer changed the cart/address/slot to Cart B (`fingerprint F2 !== F1`):
  - `checkout.tsx` ignored `pending.fingerprint !== inputFingerprint` and kept `idempotencyKey = K1`.
  - Tapping `"Check Order Status"` for `K1` found Order A and called `completePersistedCheckout(orderA)` → **`clearCart()` wiped out Cart B** and redirected to Order A.
  - If `pending.state === 'IN_FLIGHT'`, tapping `"Place Order"` on Cart B sent Cart A's `K1` with Cart B's items — returning Order A as `isDuplicate: true` instead of placing Cart B.
- **After**:
  - Added `evaluatePendingAttemptForCart(pending, currentFingerprint)` in `checkoutFlow.ts`.
  - **`MATCHES_CURRENT` (`F1 === F1`)**: preserves `K1` and forces `"Check Order Status"` before retrying (100% protects response-lost recovery).
  - **`STALE_OTHER_CART` (`F1 !== F2`)**: mints a **fresh `idempotencyKey`** for Cart B, displays a separate non-blocking warning card (`"Earlier order attempt found (different cart)"`) with `"Check Previous Order"` (uses `router.push` to `order-success` **without** calling `clearCart()`) and `"Dismiss"`.

### 2. Reconciliation Error Override Masking `401` / `503` / `403` Recovery Actions (MEDIUM)
- **Before (`checkout.tsx:223-228`)**: `handleReconcile`'s `catch` block unconditionally set `needsReconciliation: true`, which took JSX priority over `requiresReauth`, trapping an expired-session customer on `"Check Order Status"` instead of `"Sign In Again"`.
- **After**: Added `shouldKeepReconciliationLockAfterError(classified)` — returns `false` for `requiresReauth`, `SCHEMA_MIGRATION_REQUIRED`, `CROSS_DAIRY_FORBIDDEN`, `FORGED_OWNER_REJECTED`, `BUYER_INACTIVE`, and `BUYER_CONTEXT_REQUIRED`; returns `true` for transient `500`/network/timeout.

### 3. Quote `401` Error Recovery (LOW/MEDIUM)
- **Before (`checkout.tsx:470-480`)**: Showed `"Retry Quote"` even on `401 UNAUTHORIZED`.
- **After**: Renders `"Sign In Again"` when `classifyCheckoutError(quoteQuery.error).requiresReauth` is `true`.

## Verified Recovery Scenarios

| Scenario | Expected Outcome | Status |
|---|---|---|
| Initial checkout succeeds, response lost, customer retries same cart | Reuses `K1`; `GET /by-idempotency/K1` recovers existing order (`isDuplicate: true`); 0 duplicate orders | **`TEST VERIFIED`** (pg-mem + Jest) |
| Duplicate `Place Order` tap or concurrent identical POST | `isSubmittingRef` blocks same-frame double tap; backend returns `200 isDuplicate: true` via pre-check / `DuplicateCheckoutSentinel` / PG `23505` | **`TEST VERIFIED`** (pg-mem + Jest) |
| Previous checkout completed, customer adds new product & starts new checkout | Previous attempt cleared; new `idempotencyKey` generated; new order persists cleanly | **`TEST VERIFIED`** (pg-mem + Jest) |
| Previous checkout `UNCERTAIN`, customer changes cart to Cart B | `evaluatePendingAttemptForCart` returns `STALE_OTHER_CART`; fresh key generated for Cart B; checking Cart A does NOT clear Cart B | **`TEST VERIFIED`** (Jest) |
| Older backend without `GET /by-idempotency/:key` (HTTP `404 NOT_FOUND`) | Returns `{ found: false, routeUnavailable: true }`; offers View My Orders / Check Again / Retry With Same Key | **`TEST VERIFIED`** (Jest) |
| `401` during reconciliation | `shouldKeepReconciliationLockAfterError` returns `false`; shows `"Sign In Again"` | **`TEST VERIFIED`** (Jest) |
| `503 SCHEMA_MIGRATION_REQUIRED` | `needsReconciliation: false`; no infinite retry loop; cart retained | **`TEST VERIFIED`** (pg-mem + Jest) |
| Android native persistence across OS process kill | `usePendingCheckoutStore` uses `window.localStorage` (in-memory only on React Native Android); survives remounts while app process stays alive, not cold kill | **`NOT VERIFIED` / known limitation** |
