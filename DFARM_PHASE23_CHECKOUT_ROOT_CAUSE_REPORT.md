# DFarm Phase 23 — Checkout Failure Root Cause Report

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD / `origin/main`**: `990ed6d3667d35091d644cb1315a4432f0e63bb8` (`0` ahead / `0` behind)
- **Git Safety**: No branch switch, reset, clean, stash, rebase, merge, commit, push, deploy, or live DB mutation performed. All pre-existing Phase 21/22 modified and untracked files were preserved intact.

## Executive Summary

End-to-end tracing of the Customer App checkout flow (`cart.tsx` → `checkout.tsx` → `buyerApi.ts` → `api-client.ts` → `buyer-orders.routes.ts` → `BuyerOrderService.ts` → `BuyerPaymentService.ts` → `086_buyer_orders_payments_subscriptions.sql` → `orders.tsx`) confirmed that:

1. **Live route availability (`RUNTIME VERIFIED`)**: Unauthenticated probe of `https://dfarm-backend.onrender.com/api/v1/buyer/checkout/quote` and `/api/v1/buyer/checkout/place` both returned HTTP `401` (`UNAUTHORIZED` — `"Authorization token required"`), confirming the routes exist and are mounted on the live Render backend. The first `/health/live` probe timed out due to Render free-tier cold start before those routes responded.
2. **Exact live user error reproduction (`BLOCKED` / `NOT VERIFIED`)**: No authenticated `MILK_BUYER` session, isolated PostgreSQL 17 staging database, or attached Android emulator/device (`adb devices` returned `0` devices) was available in this environment. The `.env` `DATABASE_URL` points to live Supabase (`fecxjzwookyirqbptsqg.supabase.co`), which was intentionally NOT queried or mutated.
3. **Confirmed real root-cause defects identified in source and fixed (`SOURCE VERIFIED` + `TEST VERIFIED`)**: Multiple concrete backend and frontend defects in the checkout flow explain real failures, false errors after order creation, duplicate/orphan order hazards, and inconsistent payment states.

## Complete Traced Call Chain

```text
apps/dfarm-customer-app/src/app/(buyer)/cart.tsx
  → "Proceed to Checkout" button (line 274) → router.push('/(buyer)/checkout')
apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx
  → buyerApi.listAddresses()             → GET  /api/v1/buyer/addresses
  → buyerApi.getCheckoutQuote(payload)   → POST /api/v1/buyer/checkout/quote
  → "Place Order" button                 → buyerApi.placeCheckout(payload)
                                         → POST /api/v1/buyer/checkout/place
apps/dfarm-customer-app/src/services/api-client.ts
  → Bearer token + X-Dairy-Id / X-Dairy-Tenant-Id / X-Organization-Id + X-Request-Id
services/backend/src/presentation/routes/buyer-orders.routes.ts
  → authenticate → authorizeRoles('MILK_BUYER') → authorizePermission('buyer:orders:create')
  → resolveBuyerScope(req) → PlaceCheckoutSchema.parse(req.body)
services/backend/src/application/services/BuyerOrderService.ts
  → placeCheckout(scope, params)
    → calculateQuote(scope, params)
    → DAIRY_STORE tenant DB stock deduction (tdb.withTransaction)
    → Central control-plane transaction (db.withTransaction):
        DFARM_STORE stock deduction + buyer_checkouts + buyer_payment_transactions
        + buyer_seller_orders + buyer_order_items + buyer_inventory_reservations
        + buyer_payment_allocations + buyer_order_status_history
    → buyerNotificationService.emit(...)
apps/dfarm-customer-app/src/app/(buyer)/order-success.tsx (NEW)
  → verifies persisted checkout via GET /api/v1/buyer/checkouts/:checkoutId
  → renders one-shot OrderSuccessConfetti ONLY for genuinely confirmed orders
apps/dfarm-customer-app/src/app/(buyer)/orders.tsx
  → GET /api/v1/buyer/checkouts → My Orders & Order Details modal
```

## Exact Failing Files, Lines & Root Causes Found

| # | Severity | File & Original Line | Defect / Failure Mode | Was Order Created? | Fix Applied |
|---|---|---|---|---|---|
| 1 | **CRITICAL** | `services/backend/src/application/services/BuyerOrderService.ts:520-699` | Control-plane inserts (`buyer_checkouts`, `buyer_payment_transactions`, `buyer_seller_orders`, `buyer_order_items`, `buyer_inventory_reservations`, `buyer_payment_allocations`, `buyer_order_status_history`) and `DFARM_STORE` stock deductions executed outside `db.withTransaction`. Any mid-checkout error restored stock (without a compensating `STOCK_IN` ledger row) while leaving an **orphan `buyer_checkouts` row** with the same `idempotency_key`; retries returned `isDuplicate: true` with `sellerOrders: []`. | **Partial/Orphan** | Wrapped `DFARM_STORE` stock deductions and all control-plane inserts inside one atomic `db.withTransaction`. Wrapped `DAIRY_STORE` deductions inside `tdb.withTransaction` with compensating `STOCK_IN` movement records on rollback. Emitted notifications only post-commit. |
| 2 | **HIGH** | `services/backend/src/application/services/BuyerOrderService.ts:372-380, 531` | Concurrent identical `placeCheckout` requests both passed the pre-insert `SELECT` check; the loser hit PG `23505` (`uq_buyer_checkout_idemp`) and threw HTTP `409 DUPLICATE_RECORD` to the customer even though the first request **already created the order**. | **Yes (by winning request)** | Added in-transaction idempotency re-check (`DuplicateCheckoutSentinel`) plus `23505` recovery that restores tentative `DAIRY_STORE` deductions and returns the existing persisted checkout (`200`, `isDuplicate: true`). |
| 3 | **HIGH** | `services/backend/src/application/services/BuyerOrderService.ts:143-208, 631` | Duplicate `(ownershipType, productId)` entries in `items` were stock-checked individually instead of aggregated, allowing oversell, while `buyer_inventory_reservations`'s `ON CONFLICT DO NOTHING` silently dropped the second reservation row. | N/A (oversell risk) | Added `normalizeRequestedItems()` to merge duplicate lines and preserve price-change detection across every entry's `expectedUnitPrice`. |
| 4 | **HIGH** | `services/backend/src/application/services/BuyerPaymentService.ts:175-215` | On `CAPTURED` webhook, `buyer_inventory_reservations` remained `RESERVED` with non-null `expires_at`, allowing `releaseExpiredReservationsOnce()` to restore stock for a **paid** order. On `FAILED` webhook, `buyer_seller_orders.payment_status` and `buyer_payment_allocations.allocation_status` stayed `PENDING` while parent checkout became `FAILED`. Delayed `FAILED` webhooks could also overwrite a `PAID` transaction. | **Yes (inconsistent state)** | Wrapped `CAPTURED` and `FAILED` transitions in `db.withTransaction`; `CAPTURED` commits reservations (`status = 'COMMITTED'`, `expires_at = NULL`); `FAILED` updates tx, allocation, checkout, and seller orders consistently with `<> 'PAID'` guard and `IGNORED_AFTER_PAID`. |
| 5 | **MEDIUM** | `services/backend/src/application/services/BuyerOrderService.ts:411, 584-620` | Second address lookup omitted buyer ownership & `deleted_at IS NULL` check (risk of `TypeError` crash on `addrRes.rows[0].id` if deleted mid-flight). Snapshot fields (`buyer_name_snapshot`, `buyer_phone_snapshot`, etc.) were not length-truncated to `VARCHAR` schema limits (`22001`). | **No** | Added full ownership + soft-delete filter and null check (`ADDRESS_NOT_FOUND`), plus `truncateStr()` for schema-bound `VARCHAR` columns. |
| 6 | **MEDIUM** | `services/backend/src/presentation/routes/buyer-orders.routes.ts:71-90` | `resolveBuyerScope` did not reject mismatched `X-Dairy-Id` / `X-Dairy-Tenant-Id` / `X-Organization-Id` headers or forged `organizationId`/`dairyId`/`globalCustomerId`/`buyerMembershipId` fields (unlike `buyer-catalog.routes.ts`). | **No** | Enforced strict cross-dairy header/body/query and forged-owner rejection (`403 CROSS_DAIRY_FORBIDDEN` / `FORGED_OWNER_REJECTED`). |
| 7 | **HIGH** | `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx:42-155, 217-220` | (a) No synchronous `useRef` double-tap lock before React re-renders `isPending`. (b) `idempotencyKey` regenerated on remount with no persistent pending-attempt tracking or reconciliation after timeout/lost response. (c) `clearCart()` executed unconditionally in `onSuccess` without verifying a persisted `checkout.id`, `checkoutRef`, and `sellerOrders`. (d) `getApiErrorMessage` swallowed Zod `details` and `onError` checked only `err.response.data.error.code` (missing normalized `err.backendCode`). (e) Blank screen below Delivery Address when no saved address existed. | **Possibly Yes on timeout/lost response** | Added `checkoutFlow.ts` (`classifyCheckoutError`, `isValidPersistedCheckout`, `reconcilePendingCheckout`, `usePendingCheckoutStore`), synchronous `isSubmittingRef`, exact `GET /buyer/checkouts/by-idempotency/:key` reconciliation UI, missing-address guidance card, button spinner, and safe navigation recovery. |
| 8 | **MEDIUM** | `apps/dfarm-customer-app/src/services/api-client.ts:324` | Timeout error message hardcoded `"Please check your registration status before retrying."` (copy-paste from face registration). | Unknown | Replaced with neutral `"Please check your latest status before retrying."`. |
| 9 | **MEDIUM** | `apps/dfarm-customer-app/src/app/(buyer)/orders.tsx:183-189` | Displayed `"Checkout {checkoutRef} confirmed"` even when checkout status was `PENDING_PAYMENT` or `PAYMENT_FAILED`, and showed raw payment enum strings (`COD_PENDING`). | **Yes (false confirmation UI)** | Updated banner to accurately distinguish `awaiting payment`, `payment failed`, and `placed`, and added `formatPaymentStatusLabel()`. |
| 10 | **MISSING FEATURE** | `apps/dfarm-customer-app/src/app/(buyer)/` | No dedicated Order Completed screen or confetti celebration animation existed; checkout navigated straight to My Orders. | N/A | Added `OrderSuccessConfetti.tsx` and `order-success.tsx`, gated strictly on genuinely confirmed orders and one-shot playback per `checkoutRef`. |

## Operational / Configuration Checks Noted (Not Bugs to Bypass)

The backend intentionally enforces fail-closed business rules that legitimately show an error on Checkout if unconfigured:
- **Delivery policy fail-closed**: If a Dairy or DFarm Central Store has not saved a `buyer_seller_delivery_policies` row with `delivery_enabled = TRUE` and the buyer's 6-digit PIN code in `serviceable_pin_codes`, `POST /buyer/checkout/quote` returns `canProceed: false` with a blocking reason.
- **Online payment gateway unconfigured**: Because no payment gateway SDK (`BUYER_PAYMENT_PROVIDER` / `BUYER_PAYMENT_WEBHOOK_SECRET`) is configured in `.env`, selecting `ONLINE` truthfully returns HTTP `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.
- **Previous commit context**: Commit `8a4dfc79` (2026-12-31) had already fixed PostgreSQL parameter-cast errors (`$1::numeric`, `$1::varchar`, `$4::uuid`) in `BuyerOrderService.ts`. Our SQL parameter scan confirmed zero remaining uncast `CASE WHEN $n` or mismatched-type repeated parameters across the Buyer services.

## Checklist of Possibilities A–T

- **A–B (Wrong endpoint / HTTP method)**: Checked — `POST /buyer/checkout/quote`, `POST /buyer/checkout/place`, `GET /buyer/checkouts`, `GET /buyer/checkouts/:checkoutId`, `GET /buyer/checkouts/by-idempotency/:key` (added), `POST /buyer/orders/:orderId/cancel` all match.
- **C–I (Payload / IDs / quantity / price)**: Checked — Zod schema validated; duplicate-line aggregation fixed; authoritative server pricing enforced.
- **J (Missing delivery/contact info)**: Checked — missing default address now displays explicit guidance + CTA instead of blank screen.
- **K (Stock validation)**: Checked — optimistic concurrency + duplicate-line aggregation + atomic rollback fixed.
- **L–N (Schema / permissions / tenant mismatch)**: Checked — `MILK_BUYER` has `buyer:orders:create` / `buyer:orders:read`; cross-dairy headers & forged-owner checks added to `buyer-orders.routes.ts`.
- **O (Payment init error)**: Checked — honest `503 PAYMENT_PROVIDER_NOT_CONFIGURED` preserved; webhook consistency fixed.
- **P–Q (Response normalizer / navigation)**: Checked — `isValidPersistedCheckout` validated before `clearCart()`, `try/catch` recovery navigates to `orders` if `order-success` route fails.
- **R (DB transaction failure)**: **Confirmed & Fixed** (`BuyerOrderService.placeCheckout` lacked `db.withTransaction`).
- **S (Stale cart / price drift)**: Checked — `PRICE_CHANGED_RECONFIRM_REQUIRED` detected via `err.backendCode` and triggers quote refresh.
- **T (Duplicate request / retry)**: **Confirmed & Fixed** (synchronous `useRef` lock, persistent idempotency key, `23505` recovery, reconciliation endpoint).
