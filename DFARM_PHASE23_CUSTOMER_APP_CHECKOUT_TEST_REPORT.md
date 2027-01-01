# DFarm Phase 23 — Customer App Checkout Test Report

- **Date**: `2027-01-01`
- **Test Environment**: Offline `pg-mem` (backend `node --test`) + Jest (`ts-jest`, Customer App) + TypeScript builds. No live orders created, no real payment credentials used, no live Supabase database touched.

## Commands Executed & Exact Results

| Command | Suites | Tests | Passed | Failed | Blocked / Not Run | Exit Code |
|---|---:|---:|---:|---:|---|---:|
| `npm run build --workspace=services/backend` | — | — | — | 0 | — | `0` |
| `npm run typecheck --workspace=apps/dfarm-customer-app` | — | — | — | 0 | — | `0` |
| `node --test services/backend/tests/phase23-checkout-and-payments.test.mjs services/backend/tests/prompt5-orders-payments-subscriptions.test.mjs services/backend/tests/prompt4-buyer-catalog-and-addresses.test.mjs` | 3 | 9 | **9** | **0** | 0 | `0` |
| `node --test services/backend/tests/buyer-admin-menu-and-scheduler-audit.test.mjs services/backend/tests/prompt3-stores-and-catalog.test.mjs` | 2 | 6 | **6** | **0** | 0 | `0` |
| `npx jest --runInBand src/test/phase23-checkout-and-animation.test.ts src/test/prompt4-buyer-app-and-cart.test.ts src/test/prompt5-buyer-orders-and-subscriptions.test.ts src/test/prompt5-remediation-regressions.test.ts` (in `apps/dfarm-customer-app`) | 4 | 22 | **22** | **0** | 0 | `0` |
| **Combined Automated Total** | **9** | **37** | **37** | **0** | **0** | **`0`** |

## 25-Scenario Regression Coverage Matrix

| # | Scenario | Automated Test Location | Result |
|---|---|---|---|
| 1 | Successful checkout | `phase23-checkout-and-payments.test.mjs`, `prompt5-orders-payments-subscriptions.test.mjs` | **PASS** |
| 2 | Proceed with valid cart | `phase23-checkout-and-payments.test.mjs`, `prompt4-buyer-app-and-cart.test.ts` | **PASS** |
| 3 | Empty cart validation | `phase23-checkout-and-payments.test.mjs` | **PASS** |
| 4 | Invalid product validation | `phase23-checkout-and-payments.test.mjs` | **PASS** |
| 5 | Invalid quantity | `phase23-checkout-and-payments.test.mjs` | **PASS** |
| 6 | Product out of stock | `phase23-checkout-and-payments.test.mjs` | **PASS** |
| 7 | Product price changed | `phase23-checkout-and-payments.test.mjs`, `prompt5-orders-payments-subscriptions.test.mjs`, `phase23-checkout-and-animation.test.ts` | **PASS** |
| 8 | Missing customer identity | `phase23-checkout-and-payments.test.mjs` | **PASS** |
| 9 | Wrong dairy / product ownership | `phase23-checkout-and-payments.test.mjs` (product, header, forged owner) | **PASS** |
| 10 | Backend validation error | `phase23-checkout-and-payments.test.mjs`, `phase23-checkout-and-animation.test.ts` | **PASS** |
| 11 | Network timeout | `phase23-checkout-and-animation.test.ts` (`classifyCheckoutError`) | **PASS** |
| 12 | Duplicate Proceed click | `phase23-checkout-and-animation.test.ts` (`isSubmittingRef.current` guard) | **PASS** |
| 13 | Duplicate checkout request | `phase23-checkout-and-payments.test.mjs` (`Promise.all` concurrent race + replay) | **PASS** |
| 14 | Order created but response lost | `phase23-checkout-and-payments.test.mjs` (`by-idempotency`), `phase23-checkout-and-animation.test.ts` (`reconcilePendingCheckout`) | **PASS** |
| 15 | Payment initialization failure | `prompt5-orders-payments-subscriptions.test.mjs` (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`), `phase23-checkout-and-animation.test.ts` | **PASS** |
| 16 | Payment pending | `phase23-checkout-and-payments.test.mjs`, `phase23-checkout-and-animation.test.ts` | **PASS** |
| 17 | Payment success (HMAC webhook) | `phase23-checkout-and-payments.test.mjs`, `prompt5-orders-payments-subscriptions.test.mjs` | **PASS** |
| 18 | Payment failure (HMAC webhook + delayed fail guard) | `phase23-checkout-and-payments.test.mjs` | **PASS** |
| 19 | COD order (`COD_PENDING`, never falsely `PAID`) | `phase23-checkout-and-payments.test.mjs`, `phase23-checkout-and-animation.test.ts` | **PASS** |
| 20 | App navigation after successful order | `phase23-checkout-and-animation.test.ts` (`/(buyer)/order-success` guard + fallback) | **PASS** |
| 21 | Order history displays created order | `phase23-checkout-and-payments.test.mjs` (`GET /api/v1/buyer/checkouts`) | **PASS** |
| 22 | Confetti plays only after valid order confirmation | `phase23-checkout-and-animation.test.ts` (`isConfirmedOrderForCelebration` + one-shot ref) | **PASS** |
| 23 | Confetti does not play on failed / pending checkout | `phase23-checkout-and-animation.test.ts` | **PASS** |
| 24 | Cart retained after failed checkout | `phase23-checkout-and-animation.test.ts` (never clears in `onError`, requires `isValidPersistedCheckout`) | **PASS** |
| 25 | Cart cleared only after successful order placement | `phase23-checkout-and-animation.test.ts` (`completePersistedCheckout`) | **PASS** |

## Blocked / Not Verified Runtime Checks

| Check | Status | Reason |
|---|---|---|
| Live PostgreSQL 17 staging execution | **`BLOCKED`** | `psql`/`postgres`/`supabase` absent; Docker daemon stopped; `.env` targets live Supabase (`fecxjzwookyirqbptsqg.supabase.co`), intentionally untouched |
| Live Android device / emulator E2E | **`NOT VERIFIED`** | `adb devices` returned `0` attached devices/emulators (Java JDK 22 and Android SDK at `C:\Users\panka\AppData\Local\Android\Sdk` are installed, so Gradle builds can be run locally once ready) |
| Live payment gateway sandbox | **`BLOCKED`** | `BUYER_PAYMENT_PROVIDER` / `BUYER_PAYMENT_WEBHOOK_SECRET` not configured in environment |
| Authenticated live Render checkout probe | **`BLOCKED`** | No synthetic staging buyer credentials provided; unauthenticated probe confirmed `/api/v1/buyer/checkout/quote` and `/place` return `401 UNAUTHORIZED` |
| Full Gradle Android APK assembly | **`NOT RUN`** | Not run to avoid lengthy native rebuild & unnecessary artifact churn during this phase; JS/TS compilation verified with `tsc --noEmit` |
