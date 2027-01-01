# DFarm Phase 23 — Payment & Order Status Validation

- **Date**: `2027-01-01`
- **Canonical Definitions**: `packages/shared-types/src/orders.ts`
- **Backend Enforcement**: `BuyerOrderService.ts`, `BuyerPaymentService.ts`, `buyer-payment-webhook.routes.ts`

## Authoritative Enums & Transitions

- **`BUYER_ORDER_STATUSES`**: `PENDING_PAYMENT`, `PLACED`, `ACCEPTED`, `PREPARING`, `READY_FOR_DISPATCH`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLED`, `REJECTED`.
- **`ALLOWED_ORDER_STATUS_TRANSITIONS`**:
  - `PENDING_PAYMENT` → `PLACED`, `CANCELLED`
  - `PLACED` → `ACCEPTED`, `REJECTED`, `CANCELLED`
  - `ACCEPTED` → `PREPARING`, `CANCELLED`
  - `PREPARING` → `READY_FOR_DISPATCH`, `CANCELLED`
  - `READY_FOR_DISPATCH` → `OUT_FOR_DELIVERY`
  - `OUT_FOR_DELIVERY` → `DELIVERED`
  - `DELIVERED`, `CANCELLED`, `REJECTED` → terminal (no outgoing transitions)
- **`BUYER_CHECKOUT_STATUSES`**: `PENDING_PAYMENT`, `PLACED`, `PARTIALLY_CANCELLED`, `CANCELLED`, `COMPLETED`, `PAYMENT_FAILED`.
- **`BUYER_PAYMENT_METHODS`**: `COD`, `ONLINE`.
- **`BUYER_PAYMENT_STATUSES`**: `PENDING`, `COD_PENDING`, `COD_COLLECTED`, `AUTHORIZED`, `PAID`, `FAILED`, `REFUND_PENDING`, `PARTIALLY_REFUNDED`, `REFUNDED`.

## COD vs Online Payment Rules

| Mode | On Order Creation | On Verified Payment | On Failed Payment | Celebration Allowed? |
|---|---|---|---|---|
| **COD** | `checkoutStatus = PLACED`, `orderStatus = PLACED`, `paymentStatus = COD_PENDING`, `codAmountDue = totalAmount`, inventory `COMMITTED` | Staff calls `cod-collected` → `COD_COLLECTED` (+ idempotent Cash Book mirror for Dairy orders) | N/A | Yes, for genuinely persisted `PLACED`/`COMPLETED` COD order (labelled honestly as `COD Pending` / `COD Collected` — never falsely `PAID`) |
| **ONLINE** (unconfigured server) | Blocked with HTTP `503 PAYMENT_PROVIDER_NOT_CONFIGURED` | N/A | N/A | **No** |
| **ONLINE** (configured server) | `checkoutStatus = PENDING_PAYMENT`, `orderStatus = PENDING_PAYMENT`, `paymentStatus = PENDING`, `codAmountDue = 0`, inventory `RESERVED` (15-min expiry) | HMAC-SHA256 verified webhook (`CAPTURED`) → atomically sets `payment_transactions = PAID`, `allocations = PAID`, `checkout = PAID / PLACED`, `seller_orders = PAID / PLACED`, and `reservations = COMMITTED` (`expires_at = NULL`) | HMAC-SHA256 verified webhook (`FAILED`) → atomically sets `payment_transactions = FAILED`, `allocations = FAILED`, `checkout = FAILED / PAYMENT_FAILED`, `seller_orders = FAILED` (guarded against overwriting `PAID`) | **Only after `paymentStatus = PAID` and `checkoutStatus = PLACED/COMPLETED`** |

## Phase 23 Bugs Fixed in `BuyerPaymentService.processVerifiedWebhook()`

1. **Paid order stock release hazard fixed**: On `outcome === 'CAPTURED'`, `buyer_inventory_reservations` is now atomically transitioned from `RESERVED` to `COMMITTED` with `committed_at = COALESCE(committed_at, NOW())` and `expires_at = NULL`. Previously, `releaseExpiredReservationsOnce()` could restore stock for a paid online order after 15 minutes.
2. **Failed payment child status mismatch fixed**: On `outcome === 'FAILED'`, both `buyer_payment_allocations.allocation_status` and `buyer_seller_orders.payment_status` are now updated to `'FAILED'` alongside `buyer_payment_transactions` and `buyer_checkouts`.
3. **Out-of-order webhook regression guard added**: A delayed `FAILED` webhook arriving after a checkout/transaction is already `PAID` is recorded as `IGNORED_AFTER_PAID` and cannot regress order/payment state.
4. **Atomic transaction wrapping**: Both `CAPTURED` and `FAILED` updates execute inside `db.withTransaction(...)`.
5. **Frontend honesty fixed**:
   - `orders.tsx` banner no longer reports `"confirmed"` for `PENDING_PAYMENT` or `PAYMENT_FAILED`.
   - `order-success.tsx` renders an amber pending state (no confetti) for `PENDING_PAYMENT` and an error state (no confetti) for `PAYMENT_FAILED`.
   - `formatPaymentStatusLabel()` displays `COD Pending`, `COD Collected`, `Payment Pending`, `Paid`, and `Payment Failed`.

## Gateway & Webhook Security

- No live payment gateway SDK credentials are configured in this repository; `ONLINE` stays truthfully unavailable (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`) until `BUYER_PAYMENT_PROVIDER` and `BUYER_PAYMENT_WEBHOOK_SECRET` (≥ 16 chars) are provisioned.
- Frontend callbacks alone are never trusted; webhook verification requires `x-dfarm-payment-signature` HMAC-SHA256 checked with `crypto.timingSafeEqual`, exact currency/amount validation, replay protection via `uq_bwe_provider_event`, and late-payment-after-expiry refusal (`LATE_PAYMENT_NEEDS_REFUND`).
- **Real payment gateway integration remains `BLOCKED` (no sandbox/provider credentials configured).**
