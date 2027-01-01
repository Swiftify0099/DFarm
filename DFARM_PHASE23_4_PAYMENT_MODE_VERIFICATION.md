# DFarm Phase 23.4 — Payment Mode Verification

- **Date**: `2027-01-01`
- **Repository**: `Swiftify0099/DFarm`
- **HEAD**: `71e2f29f`
- **Classification**: **`SOURCE VERIFIED` + `TEST VERIFIED`** (offline Express + `pg-mem`); live payment gateway sandbox **`BLOCKED`**.

## Supported Payment Modes (`BUYER_PAYMENT_METHODS`)

Defined in `packages/shared-types/src/orders.ts`:
- `COD` (Cash on Delivery)
- `ONLINE` (Online payment gateway — provider-agnostic webhook architecture)

## Current Runtime Configuration (Redacted — Zero Secrets Printed)

- Root `.env` / `services/backend/package.json` / `render.yaml`:
  - `BUYER_PAYMENT_PROVIDER`: **unset** (not declared in `render.yaml` or `.env`).
  - `BUYER_PAYMENT_WEBHOOK_SECRET`: **unset** (not declared in `render.yaml` or `.env`).
  - No payment gateway SDK (Razorpay/Stripe/Cashfree/PhonePe) is installed in `services/backend/package.json`.
- `BuyerPaymentService.getProviderConfig()` requires both a non-empty `BUYER_PAYMENT_PROVIDER` and `BUYER_PAYMENT_WEBHOOK_SECRET` with length `>= 16`.
- Live Render backend env vars cannot be inspected without Render Dashboard access; based on `render.yaml` and repo config, online payment is treated as unconfigured unless manually added in Render Dashboard.

## Behavior Verification by Payment Mode & State

| Scenario | Backend Behavior | Order Created? | Stock Mutated? | UI Behavior | Status |
|---|---|---|---|---|---|
| `COD` selected (`codEnabled = true`) | Creates `buyer_checkouts` (`PLACED`, `COD_PENDING`), `buyer_seller_orders` (`PLACED`, `COD_PENDING`, `cod_amount_due = total`), `buyer_inventory_reservations` (`COMMITTED`, `expires_at = NULL`), `buyer_payment_transactions` (`COD`, `COD_PENDING`) | **Yes (1 persisted order)** | **Deducted once** | Opens `/(buyer)/order-success`, shows honest `"COD Pending"` (never `"Paid"`), plays one-shot confetti | **`TEST VERIFIED`** (pg-mem) |
| `COD` disabled in seller delivery policy | `calculateQuote` sets `COD.available = false`; `placeCheckout` returns `400 PAYMENT_METHOD_UNAVAILABLE` | **No** | **No** | Option disabled; honest reason displayed | **`TEST VERIFIED`** (pg-mem) |
| `ONLINE` selected, provider unconfigured | `calculateQuote` sets `ONLINE.available = false`; `placeCheckout` returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED` | **No** | **No** | Option disabled with config reason; no fake payment success; never silently switched to `COD` | **`TEST VERIFIED`** (pg-mem) |
| `ONLINE` configured, initial placement | Creates `buyer_checkouts` (`PENDING_PAYMENT`, `PENDING`), `buyer_seller_orders` (`PENDING_PAYMENT`, `PENDING`), `buyer_inventory_reservations` (`RESERVED`, `expires_at = NOW() + 15m`) | **Yes (pending payment)** | **Reserved (15 min)** | Shows `"Order Created — Awaiting Payment"`; confetti **suppressed** (`isConfirmedOrderForCelebration === false`) | **`TEST VERIFIED`** (pg-mem) |
| `ONLINE` webhook `CAPTURED` (HMAC-verified) | Under canonical row locks: marks tx/allocations/checkout/orders `PAID`, transitions order to `PLACED`, commits reservations (`COMMITTED`, `expires_at = NULL`); refuses if cancelled/expired (`LATE_PAYMENT_NEEDS_REFUND` / `REFUND_PENDING`) | Already persisted | Kept committed | `order-success` & `orders` show `"Paid"` / `"Placed"` and allow one-shot confetti | **`TEST VERIFIED`** (pg-mem) |
| `ONLINE` webhook `FAILED` (HMAC-verified) | Under canonical row locks: marks tx/allocations/orders/checkout `FAILED` / `PAYMENT_FAILED`; never overwrites `PAID` (`IGNORED_AFTER_PAID`) | Already persisted | Pending expiry release | Shows `"Payment Failed"`; confetti **suppressed** | **`TEST VERIFIED`** (pg-mem) |
| `ONLINE` webhook replay / duplicate | `buyer_webhook_events` `UNIQUE (provider, event_id)` + explicit generated-UUID insert guard | No duplicate | No duplicate | Returns `200 DUPLICATE_IGNORED` | **`TEST VERIFIED`** (pg-mem) |

## Non-Negotiable Rules Confirmed

- Unconfigured `ONLINE` never fabricates payment success and never marks an order `PAID`.
- `ONLINE` is never silently converted to `COD`.
- No real payment was initiated.
- Live payment gateway integration test remains **`BLOCKED`** pending provider SDK selection and staging sandbox credentials.
