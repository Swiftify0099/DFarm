# DFarm Phase 23 — Duplicate Order Protection & Idempotency

- **Date**: `2027-01-01`
- **Backend Layers**: `BuyerOrderService.ts`, `buyer-orders.routes.ts`, `buyer_checkouts` (`uq_buyer_checkout_idemp`)
- **Frontend Layers**: `apps/dfarm-customer-app/src/features/buyer/checkoutFlow.ts`, `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx`

## Multi-Layer Protection Summary

| Threat / Scenario | Protection Layer | Behavior | Verification |
|---|---|---|---|
| **Rapid double-tap on Place Order** | `checkout.tsx` synchronous `isSubmittingRef.current` + `disabled` state + spinner | Blocks second invocation within the same render frame before `isPending` updates | `TEST VERIFIED` (source invariant + Jest) |
| **Concurrent duplicate HTTP requests** | `BuyerOrderService.placeCheckout()` in-tx re-check (`DuplicateCheckoutSentinel`) + PG `23505` recovery on `uq_buyer_checkout_idemp` | Exactly one checkout & stock deduction occurs; losing request restores tentative `DAIRY_STORE` stock (`STOCK_IN`) and returns the existing persisted checkout (`200`, `isDuplicate: true`) | `TEST VERIFIED` (`phase23` test 1 `Promise.all`) |
| **Mid-checkout DB failure / partial write** | `tdb.withTransaction` (`DAIRY_STORE`) + `db.withTransaction` (`DFARM_STORE` + `buyer_checkouts` + payment + orders + items + reservations + allocations + history) | Zero orphan `buyer_checkouts` row; `DAIRY_STORE` stock restored with compensating `STOCK_IN` movement row | `TEST VERIFIED` (`phase23` test 1 simulated throw) |
| **Duplicate `(ownershipType, productId)` items in payload** | `normalizeRequestedItems()` in `BuyerOrderService.calculateQuote()` | Aggregates quantities before stock validation so overselling and dropped `buyer_inventory_reservations` rows cannot occur | `TEST VERIFIED` (`3 + 3 > stock 5` rejected `400`) |
| **Request timeout / network drop / lost response** | `usePendingCheckoutStore` (persisted by `scopeKey = dairyId:buyerId`) + `reconcilePendingCheckout()` + `GET /api/v1/buyer/checkouts/by-idempotency/:key` | Preserves `idempotencyKey` across remounts; blocks blind retry and reconciles exact backend order before clearing attempt or retrying | `TEST VERIFIED` (backend + Jest) |
| **Cart cleared before confirmation** | `isValidPersistedCheckout(created)` check inside `completePersistedCheckout()` | Cart is retained on all failures, timeouts, and malformed responses; cleared only after verified persisted `checkout.id`, `checkoutRef`, and `sellerOrders` | `TEST VERIFIED` (Jest invariant) |
| **Navigation failure after successful order** | `try { router.replace('/(buyer)/order-success') } catch { router.replace('/(buyer)/orders') }` | Recovers cleanly to My Orders showing the real persisted `checkoutRef` | `SOURCE VERIFIED` |
| **Cross-buyer / cross-dairy idempotency probing** | `GET /buyer/checkouts/by-idempotency/:key` scoped by `global_customer_id`, `buyer_membership_id`, and `organization_id` | Other buyers receive `data: null` (never leak another buyer's checkout) | `TEST VERIFIED` (`phase23` test 1) |
| **Delayed payment webhook replay** | `buyer_webhook_events` (`uq_bwe_provider_event`) | Duplicate webhook returns `{ duplicate: true, status: 'DUPLICATE_IGNORED' }` | `TEST VERIFIED` (`prompt5` test 3) |
| **Duplicate cancellation stock restoration** | `releaseOrderReservationsIdempotent()` atomic `WHERE status IN ('RESERVED','COMMITTED')` claim | Second call restores `0` rows | `TEST VERIFIED` (`prompt5` test 2) |

## Note on Native Persistence

On Web, `usePendingCheckoutStore` persists pending checkout attempts and celebrated references in `localStorage` (non-sensitive refs/keys only — no tokens or PII). On native Android/iOS, state persists in-memory within the app session; full cross-kill native restart recovery can be extended with `expo-secure-store` or SQLite if required in a follow-up. Regardless of client state, the server's `uq_buyer_checkout_idemp` constraint and transactional checkout guarantees prevent duplicate orders for any repeated `idempotencyKey`.
