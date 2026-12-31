# DFarm Customer Mobile App — API & Backend Fix Report (Prompt 5)

## 1. Backend Fix Completed (`SEC-002` / `BUG-P2-020`)
- **File Changed**: `services/backend/src/application/services/AccountDeletionService.ts` (`revokeDevicesIfNoRemainingActiveContexts`, lines 1295–1325).
- **Root Cause**: Device revocation checked `customer_dairy_memberships` and `users`, omitting `customer_buyer_memberships`. Deleting a dual-role user's Farmer membership could prematurely revoke personal devices used by an active `MILK_BUYER` context.
- **Change**: Added `SELECT bm.id FROM customer_buyer_memberships bm JOIN global_customer_identities g ... WHERE bm.membership_status IN ('ACTIVE', 'PENDING_APPROVAL') AND bm.revoked_at IS NULL;` and required `remBuyer.rows.length === 0` before calling `personalDeviceService.revokeAllDevicesForAccountDeletion()`.
- **Build**: `services/backend` `npm run build` (`tsc`) exited `0`.
- **New Regression Test**: `services/backend/tests/prompt5-account-deletion-buyer-device.test.mjs` — asserts devices stay `ACTIVE` (`revoked=0`) while Buyer membership is active and are revoked (`revoked=1`) once Buyer membership is revoked.

## 2. Mobile API Client Fixes Completed
- **`SEC-012` (`LegalPrivacyDeletionViews.tsx`, `api-client.ts`)**: Added `/public/account-deletion/otp/request`, `/public/account-deletion/requests`, and `/public/account-deletion/status` to `PUBLIC_CUSTOMER_AUTH_ENDPOINTS` (prevents stale Bearer header/401 refresh loops) and routed all 3 calls through `apiClient.post(..., { validateStatus: () => true })`.
- **`SEC-004` (`api-client.ts`, `checkout.tsx`, `faceEnrollmentService.ts`, `operations.service.ts`)**: Upgraded correlation and idempotency key helpers to prefer `globalThis.crypto.getRandomValues`.

## 3. Documented Backend Items Deferred (Safe Rollout / Migration / Infra)
- **`SEC-001` (`HIGH`)**: Legacy `POST /api/v1/auth/customer/verify-otp` device-binding gap + dual `/api/v1/auth` mount in `app.ts` (note: `app.ts` also carries a pre-existing user edit for scoped JSON body limits!). Requires staged APK retirement date so older installed clients are not abruptly locked out.
- **`SEC-003` (`HIGH`)**: Cross-customer / reinstall face dedup — requires business/privacy cosine threshold decision + DB migration.
- **`SEC-005` (`MEDIUM`)**: In-memory `biometricUpdateIdempotencyStore` & `registrationIdempotencyStore` — requires persistent PostgreSQL migration.
- **`SEC-008` (`MEDIUM`)**: Push/FCM routes in `services/backend/src/modules/notifications/` remain unmounted pending push rollout.
- **`SEC-011` (`SUSPECTED`)**: Live `/api/v1/identity/face/readiness` `401` vs fallback — requires authorized synthetic guest-token runtime trace.
- **`BUG-P2-006` (`LOW`)**: `404` JSON envelope missing `code` field vs `400`/`401` envelopes.
