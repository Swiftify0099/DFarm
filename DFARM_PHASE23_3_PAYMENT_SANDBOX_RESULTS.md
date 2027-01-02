# DFarm Phase 23.3 — Payment Gateway Sandbox Results

- **Date**: `2027-01-01`
- **Official Payment Gateway Sandbox**: **`BLOCKED`**
- **Real Payments Performed**: **None**
- **Fake Provider / Mocked Success Introduced**: **None**

## Why Payment Gateway Sandbox Is `BLOCKED`

1. No payment gateway SDK (`razorpay`, `stripe`, `cashfree`, `phonepe`, `paytm`, `paypal`, `braintree`) is installed in `package.json`, `services/backend/package.json`, or `apps/dfarm-customer-app/package.json`.
2. Neither `BUYER_PAYMENT_PROVIDER` nor `BUYER_PAYMENT_WEBHOOK_SECRET` is configured in process env, `.env`, `services/backend/.env`, or `apps/dfarm-customer-app/.env`.
3. Per `BuyerPaymentService.ts`, unconfigured `ONLINE` payment truthfully fails closed with HTTP `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.
4. No provider refund-confirmation webhook/polling endpoint exists yet in `BuyerPaymentService.ts` — `initiateRefund()` honestly records `'INITIATED'` and sets order `payment_status = 'REFUND_PENDING'` (never marks `REFUND_COMPLETED` prior to gateway confirmation).

## Capability Matrix

| Requirement | Offline Simulated HMAC (`pg-mem`, NOT a live gateway) | Official Gateway Sandbox |
|---|---|---|
| Payment initialization (`ONLINE`) | Truthfully returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED` when unset | **`BLOCKED`** |
| Server-side HMAC-SHA256 signature verification (`crypto.timingSafeEqual`) | **PASS** (`prompt5` Test 3: bad sig → `401`) | **`BLOCKED`** |
| `PENDING` initial online state | **PASS** (`phase23` Test 2, `phase23-1` Test 5) | **`BLOCKED`** |
| `CAPTURED` state & reservation commit | **PASS** (`phase23` Test 2, `phase23-2` Test 1) | **`BLOCKED`** |
| `FAILED` state & delayed `FAILED` after `PAID` (`IGNORED_AFTER_PAID`) | **PASS** (`phase23` Test 2, `phase23-2` Tests 2 & 4) | **`BLOCKED`** |
| Duplicate webhook replay (`DUPLICATE_IGNORED` / `ALREADY_PAID`) | **PASS** (`phase23-2` Test 4, `prompt5` Test 3) | **`BLOCKED`** |
| Late `CAPTURED` after expiry (`LATE_PAYMENT_NEEDS_REFUND` / `REFUND_PENDING`) | **PASS** (`phase23-2` Test 1, `prompt5` Test 3) | **`BLOCKED`** |
| Refund initiation (`INITIATED`, never fakes `COMPLETED`) | **PASS** (`prompt5` Test 3: partial refund `100`, over-cap rejected `400`) | **`BLOCKED`** |
| Refund confirmation / refund failure / refund retry (gateway callbacks) | Not implemented (requires chosen gateway SDK/API) | **`BLOCKED` / `NOT VERIFIED`** |
| `COD` honesty (`COD_PENDING` → `COD_COLLECTED`) | **PASS** (`prompt5` Test 2) | N/A (not a gateway payment) |
