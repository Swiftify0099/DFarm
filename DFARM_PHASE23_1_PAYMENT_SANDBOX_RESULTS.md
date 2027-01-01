# DFarm Phase 23.1 — Payment Sandbox Verification Results

- **Date**: `2027-01-01`
- **Real Payment Gateway Sandbox**: **`BLOCKED`**
- **Real Payments Performed**: **None**

## Why Real Payment Gateway Sandbox Is `BLOCKED`

1. No payment gateway SDK (`razorpay`, `stripe`, `cashfree`, `phonepe`, etc.) is installed in `services/backend/package.json`.
2. Neither `BUYER_PAYMENT_PROVIDER` nor `BUYER_PAYMENT_WEBHOOK_SECRET` is configured in `.env`, `services/backend/.env`, or process environment variables.
3. No isolated staging backend or PostgreSQL 17 database is provisioned.
4. Per `BuyerPaymentService.ts:24-39`, unconfigured online payment intentionally fails closed with HTTP `503 PAYMENT_PROVIDER_NOT_CONFIGURED` and never fabricates payment success.

## Offline Simulated HMAC-SHA256 Webhook Results (`pg-mem` — NOT a live gateway)

All checks below ran in `services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs` (Tests 5–6), `phase23-checkout-and-payments.test.mjs` (Test 2), and `prompt5-orders-payments-subscriptions.test.mjs` (Test 3) using temporary in-process `BUYER_PAYMENT_PROVIDER='OFFLINE_SIM_GW'` / `'TEST_GW'` and test HMAC secrets restored in `finally`.

| Requirement | Offline Simulated Result | Real Gateway Sandbox | Notes |
|---|---|---|---|
| `PENDING` (initial online checkout creation) | **PASS** (`checkoutStatus = PENDING_PAYMENT`, `paymentStatus = PENDING`, `orderStatus = PENDING_PAYMENT`, `buyer_inventory_reservations.status = RESERVED` with 15-min `expires_at`) | **`BLOCKED`** | Never prematurely marked `PAID` |
| `CAPTURED` (signature-verified webhook) | **PASS** (tx/alloc/checkout/order → `PAID`/`PLACED`, reservation → `COMMITTED`, `expires_at = NULL`, `committed_at` set) | **`BLOCKED`** | Wrapped in `db.withTransaction` |
| `FAILED` (signature-verified webhook) | **PASS** (tx → `FAILED`, alloc → `FAILED`, checkout → `PAYMENT_FAILED`/`FAILED`, seller order `payment_status = FAILED`) | **`BLOCKED`** | Wrapped in `db.withTransaction` |
| Delayed `FAILED` after `PAID` | **PASS** (returns `200`, `status: 'IGNORED_AFTER_PAID'`, checkout/order remain `PAID`/`PLACED`, reservation remains `COMMITTED`) | **`BLOCKED`** | Guarded by `<> 'PAID'` and early return |
| Paid stock reservation cannot expire (sequential sweep) | **PASS** (`releaseExpiredReservationsOnce()` returns `expiredOrders: 0`; stock remains deducted; `expires_at` is `NULL`) | **`BLOCKED`** | Verified in `phase23-1` Test 5 |
| Paid stock reservation cannot expire (**concurrent race**) | **FAIL — LATENT DEFECT R1 CONFIRMED (`phase23-1` Test 6)** | **`BLOCKED`** | If `CAPTURED` commits between `releaseExpiredReservationsOnce()`'s `SELECT` and `releaseOrderReservationsIdempotent()`, the helper claims `COMMITTED → RELEASED` and restores paid stock (`4 → 5`) while leaving order `PLACED`/`PAID`. See `DFARM_PHASE23_1_STOCK_ROLLBACK_VERIFICATION.md` §4 (R1). |
| Payment retry cannot create duplicate orders | **PASS** (repeating `POST /checkout/place` with the same `idempotencyKey` for both `PENDING_PAYMENT` and `PAYMENT_FAILED` checkouts returns `200`, `isDuplicate: true`, same `checkout.id`, stock deducted once) | **`BLOCKED`** | Note: there is no separate payment-retry/re-initiate endpoint in `buyer-orders.routes.ts`; only `POST /webhooks/buyer-payments` exists. |
| Invalid webhook signature / amount mismatch / replay | **PASS** (`prompt5` Test 3: invalid sig → `401`, wrong amount → `400`, duplicate eventId → `DUPLICATE_IGNORED`) | **`BLOCKED`** | `crypto.timingSafeEqual` + `uq_bwe_provider_event` |
| Late `CAPTURED` after expiry/cancel | **PASS** (`prompt5` Test 3: returns `LATE_PAYMENT_NEEDS_REFUND`, sets tx `REFUND_PENDING`, never resurrects cancelled order) | **`BLOCKED`** | — |
| `COD` honesty | **PASS** (`COD_PENDING` on creation, `COD_COLLECTED` only after staff confirmation; never falsely `PAID`) | N/A | — |

## Additional Payment State Note

- In `BuyerPaymentService.processVerifiedWebhook()` (`BuyerPaymentService.ts:175-218`), `CAPTURED` does not explicitly guard against `tx.status === 'FAILED'` if two distinct webhook events arrived (`FAILED` followed by `CAPTURED`). Worth checking during gateway sandbox integration once a real provider is chosen.
- Until a real payment provider SDK and sandbox webhook secret are provisioned and tested against isolated staging PostgreSQL 17, **real online payments remain `BLOCKED` and truthfully disabled (`503`)**.
