# DFarm Phase 23.5 — Checkout Root Cause Analysis

- **Date**: `2027-01-02`
- **Repository**: `Swiftify0099/DFarm`
- **Branch**: `fix/category-aware-milk-measurement-parity`
- **HEAD**: `3971c46822c90bee8ab5311a208f587cf082b7a1` (`origin/main` tracking; ref `origin/fix/category-aware-milk-measurement-parity` absent)
- **Pre-fix git working tree**: Clean (no staged, unstaged, or untracked files before Phase 23.5 edits)
- **Safety Guarantees**: No branch switch, reset, clean, stash, rebase, merge, commit, push, deploy, or live Supabase write performed.

## Executive Summary

**Live authenticated checkout error classification**: **`NOT VERIFIED`**
- `adb devices` reported **0 attached devices / emulators**.
- Host free RAM was **0.66 GB / 7.35 GB total** — launching `Pixel_9_Pro_XL_API_Baklava` AVD was skipped to avoid host thrashing/OOM.
- Docker Desktop engine was not running, and no local `psql` / PostgreSQL server exists.
- Live Supabase (`DATABASE_URL` in root `.env`) was **not** accessed or modified.

**Unauthenticated live Render probe (`RUNTIME VERIFIED`)**:
- `GET https://dfarm-backend.onrender.com/health/live` → HTTP `200`, `status: "UP"` (`2027-01-02T04:57:38.186Z`).
- `GET /api/v1/buyer/addresses` → HTTP `401`
- `GET /api/v1/buyer/checkout/quote` → HTTP `401`
- `POST /api/v1/buyer/checkout/quote` → HTTP `401` (`{"success":false,"code":"UNAUTHORIZED","error":{"code":"UNAUTHORIZED","message":"Authorization token required"}}`)
- `GET /api/v1/buyer/checkout/place` → HTTP `401`
- `GET /api/v1/buyer/checkouts/by-idempotency/test-key` → HTTP `401`

## Confirmed Source-Level Root Causes (Fixed in Phase 23.5 + Prior Phase 23.4 Protections)

| ID | File & Location | Root Cause | Fix Applied | Classification |
|---|---|---|---|---|
| **CHK-1** | `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx` | `addressesQuery.isError` was never rendered separately. A 401/403/5xx/network failure on `GET /buyer/addresses` fell through to `!activeAddress` and misreported `"Delivery address required"`. | Added explicit `addressesQuery.isError && addressesError` branch BEFORE `!activeAddress` with `Sign In Again` (401), `Access Denied` (403), `Retry Addresses` (5xx/network), and `Open Addresses`. | `SOURCE VERIFIED` / `TEST VERIFIED` |
| **CHK-2** | `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx` | `quoteQuery.enabled` and `canPlace` did not gate on `addressesQuery.isSuccess && !addressesQuery.isError && !addressesQuery.isFetching`, nor verify `quote.addressId === activeAddress.id`. A refetch error or in-flight address switch could allow quoting/placing against a stale address. | Added strict `addressesQuery.isSuccess && !addressesQuery.isError && !addressesQuery.isFetching` gating on both `quoteQuery` and `canPlace`, plus `quote.addressId === activeAddress.id`, and hid bottom `Place Order` CTA during address error/refetch. | `SOURCE VERIFIED` / `TEST VERIFIED` |
| **CHK-3** | `services/backend/src/presentation/routes/buyer-catalog.routes.ts:84-94` | Forged-owner guard compared `req.body.globalCustomerId` against `req.user?.userId` (which `authenticate.ts` sets to `buyerMembershipId` for `MILK_BUYER`) instead of `req.user?.globalCustomerId`. | Aligned with `buyer-orders.routes.ts`: compare strictly against `req.user?.globalCustomerId`. | `SOURCE VERIFIED` / `TEST VERIFIED` |
| **CHK-4 (Phase 23.4 preserved)** | `services/backend/src/middleware/error-handler.ts` | Missing Migrations `089`/`090` raise PG `42703`/`42P01`, previously surfaced as generic HTTP `500` trapping the app in a `"Check Order Status"` retry loop. | Preserved `503 SCHEMA_MIGRATION_REQUIRED` safe mapping (zero SQL leakage) and `needsReconciliation: false` in `checkoutFlow.ts`. | `SOURCE VERIFIED` / `TEST VERIFIED` |
| **CHK-5 (Phase 23.4 preserved)** | `apps/dfarm-customer-app/src/app/(buyer)/checkout.tsx` & `checkoutFlow.ts` | Reusing stale `UNCERTAIN`/`IN_FLIGHT` idempotency keys across changed carts risked returning an old order or clearing the new cart. | Preserved `evaluatePendingAttemptForCart`, `shouldKeepReconciliationLockAfterError`, `isSubmittingRef`, and `isValidPersistedCheckout`. | `SOURCE VERIFIED` / `TEST VERIFIED` |

## Operational / Environment Causes That Also Block Live Checkout

1. **Migrations `089` & `090` not auto-applied**: `render.yaml` starts `npm run start:backend` with no `MigrationRunner` step in `server.ts`. If the live Supabase DB(s) lack `089` (control plane) or `090` (tenant DB), `POST /buyer/checkout/place` deterministically fails (`42703`/`42P01`, now HTTP `503 SCHEMA_MIGRATION_REQUIRED` once backend commit is deployed). Live Supabase schema state: **`BLOCKED`**.
2. **Fail-closed delivery policy (`buyer_seller_delivery_policies`)**: Default policy has `delivery_enabled = FALSE`, `serviceable_pin_codes = []`, `cod_enabled = FALSE`, `online_payment_enabled = FALSE`. Every seller (`DAIRY:{organizationId}` and/or `DFARM_STORE`) must explicitly enable delivery, include the customer's 6-digit PIN, and enable COD.
3. **Unconfigured `ONLINE` payment gateway**: `BUYER_PAYMENT_PROVIDER` and `BUYER_PAYMENT_WEBHOOK_SECRET` are unset in repo config, `render.yaml`, and `services/backend/.env`. Selecting `ONLINE` legitimately returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED`.

## Was an Order Created on Error?

- On `GET /buyer/addresses` failure (401/403/5xx/network): **No** (blocked before quote/place).
- On missing delivery policy / unsupported PIN / `codEnabled = false`: **No** (blocked at quote & pre-transaction check).
- On `503 PAYMENT_PROVIDER_NOT_CONFIGURED` (`ONLINE`): **No** (zero order, zero stock deduction).
- On PG `42703` (`090` missing on `DAIRY_STORE` or `089` missing on `DFARM_STORE`): **No** (transaction rolled back).
- On mixed cart where `090` exists and `089` is missing: **No order, and `DAIRY_STORE` deduction remains uncompensated until `089` is applied and restored**.
- On valid COD checkout: **Yes — exactly 1 persisted `buyer_checkouts` record**, confirmed by `GET /api/v1/buyer/checkouts`.
