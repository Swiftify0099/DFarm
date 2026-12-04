# DFarm Offline-to-Online Collection Sync Repair Report

## Branch & Base

- **Repository:** `Swiftify0099/DFarm`
- **Base branch:** `main` (`origin/main` at `722cc51c2606a0abc2483ecf5571c3916ad07083`)
- **Repair branch:** `fix/collection-offline-device-auth-sync`

---

## Root Cause Summary

Tracing the end-to-end commissioning, authentication, offline collection, and bulk sync path revealed three connected root causes behind `OFFLINE_DEVICE_AUTH_REQUIRED` rejections:

1. **Silent fallback to unbound (device-less) operator login in Collection App (`apps/dfarm-collection-app/src/api/client.ts` & `Login.tsx`):**
   - `authApi.verifyOtp()` previously caught and swallowed challenge/proof errors from `generateStationLoginProof(baseUrl)` and treated missing `stationCredentialStore` credentials (`null` return) as optional, continuing `POST /api/v1/auth/operator/otp/verify` without `deviceIdentifier`, `challenge`, or `deviceProof`.
   - As a result, the backend issued a staff JWT with `deviceId: undefined`. Later, `BulkCollectionSyncUseCase` passed `authenticatedDeviceId = req.user?.deviceId` (`undefined`) into `OfflineSessionAuthorizationService.validateSessionScope()`, which rightly rejected every offline-leased collection item with `OFFLINE_DEVICE_AUTH_REQUIRED`.

2. **Missing station commissioning UI / credential handoff (`apps/dfarm-dairy-admin` & `apps/dfarm-collection-app`):**
   - `DeviceRegistryService.registerDevice()` (`POST /api/v1/devices/register`) existed on the backend and `stationCredentialStore.setCredentials()` existed in `device-crypto.ts`, but neither Dairy Admin nor Collection App exposed UI to issue/re-authorize one-time station tokens or save them into `stationCredentialStore`.

3. **Tenant DB vs Control-Plane DB mismatch on device auth endpoints (`services/backend`):**
   - `DeviceRegistryService.registerDevice()` persists registered stations into the dairy's **tenant operational database** (`tenantDb`), whereas `POST /api/v1/auth/device/challenge` (`auth.routes.ts`) and `VerifyOperatorOtpUseCase.execute()` (`OperatorAuthUseCases.ts`) queried only the control-plane `db`. In multi-tenant deployments where `010_devices_sync_and_audit.sql` runs on tenant databases, challenge issuance and OTP device verification could not locate tenant-registered stations.
   - Additionally, `HardwareContext.tsx`, `TransactionSummaryPanel.tsx`, and `OpenSessionModal.tsx` fell back to hardcoded `'KIOSK_MAIN'` instead of reading the server-verified `deviceId` from `getStoredOperatorAuth()`.

4. **Destructive rejection classification & missing recovery (`sync-engine.ts` & `local-storage.ts`):**
   - `CollectionSyncEngine.processBatch()` classified `OFFLINE_DEVICE_AUTH_REQUIRED` as permanent `REJECTED` instead of a recoverable station-authentication pause (`DEVICE_AUTH_REQUIRED`), and there was no narrow recovery method to safely requeue eligible `OFFLINE_DEVICE_AUTH_REQUIRED` entries after valid station-bound login.

---

## Implemented Changes

### 1. Backend (`services/backend`)
- `services/backend/src/application/use-cases/auth/OperatorAuthUseCases.ts` (`VerifyOperatorOtpUseCase`):
  - Looks up the station in the operator's tenant database (`tenantDbManager.getStrictTenantDb(row.organization_id)`) first, falling back to `db` only if absent/single-DB mode, and updates `devices.last_seen_at` on the matching DB.
  - Enforces `BLOCKED`, `REVOKED`, `DECOMMISSIONED`, and `ACTIVE` checks.
  - Strictly requires `deviceIdentifier` + cryptographic proof-of-possession when `requireDeviceAuth` is `true` (Collection Kiosk contract) or when `effectiveRole === 'COLLECTION_OPERATOR'`, without breaking `/auth/admin/otp/verify` or non-kiosk admin auth.
  - Uses the station's active `center_id` when the operator lacks an explicit `user_center_assignments` row.
- `services/backend/src/presentation/routes/auth.routes.ts`:
  - `POST /api/v1/auth/device/challenge` resolves devices across tenant DBs (using `organizationId` hint, `mobileNumber` hint, `db`, or bounded active-tenant scan) and verifies `ACTIVE` status and non-null `device_token_hash` before issuing a single-use challenge.
  - `POST /api/v1/auth/operator/otp/verify` forwards `requireDeviceAuth` from body or `X-Client-App: dfarm-collection-app`.
- `services/backend/src/application/use-cases/auth/CustomerAuthUseCases.ts` (`RefreshTokenUseCase`):
  - Preserves `deviceId` across access and refresh token rotation and verifies the bound station remains `ACTIVE` (not `BLOCKED`/`REVOKED`/`DECOMMISSIONED`) on refresh.

### 2. Collection App (`apps/dfarm-collection-app`)
- `apps/dfarm-collection-app/src/services/device-crypto.ts`:
  - Added `hasStationCredentials()`, `decodeDeviceTokenMetadata()`, and `probeStationChallenge()` to validate WebCrypto availability, token-to-station binding, and backend active station registration during commissioning.
  - Updated `generateStationLoginProof()` to pass optional `organizationId` / `mobileNumber` routing hints to `/auth/device/challenge` and parse structured error responses cleanly without exposing raw tokens.
- `apps/dfarm-collection-app/src/api/client.ts`:
  - Removed silent catch-and-bypass in `authApi.verifyOtp()`; missing credentials or challenge/proof failures now abort login with explicit errors.
  - Sends `requireDeviceAuth: true` and `X-Client-App: dfarm-collection-app`, verifies the returned `operator.deviceId` and JWT `deviceId` claim, and persists `deviceId` + `refreshToken`.
  - Added single-flight `/auth/refresh-token` support on HTTP 401 while verifying refreshed JWT `deviceId` continuity.
- `apps/dfarm-collection-app/src/context/AuthContext.tsx` & `apps/dfarm-collection-app/src/pages/auth/Login.tsx`:
  - Added Station Commissioning UI on `/login` backed by `stationCredentialStore.setCredentials()` and `probeStationChallenge()`, blocking OTP login until provisioned and surfacing clear recovery actions on device-auth failures.
  - Startup auth hydration rejects unbound device-less stored sessions (clearing only auth keys, never IndexedDB).
- `apps/dfarm-collection-app/src/services/local-storage.ts`:
  - Added `markTransactionDeviceAuthRequired()` and `resumeDeviceAuthRejectedTransactions({ dairyId, verifiedDeviceId })` which atomically updates `offline_queue` and `completed_transactions` to `RETRYABLE` only when all 9 strict eligibility conditions hold, preserving original UUIDs, `idempotencyKey`, `offlineAuthorizationToken`, measurements, financials, date, shift, session, device, and prior rejection diagnostics.
- `apps/dfarm-collection-app/src/services/sync-engine.ts` & `apps/dfarm-collection-app/src/context/HardwareContext.tsx`:
  - Classifies `OFFLINE_DEVICE_AUTH_REQUIRED` as `DEVICE_AUTH_REQUIRED` (pausing without 1-second retries and preserving leases/records).
  - Added `syncEngine.resumeAfterDeviceAuthentication()`, invoked only after verified station-bound login (`token && dairyId && deviceId`), never on plain `navigator.onLine`.
  - Replaced hardcoded `'KIOSK_MAIN'` session/transaction fallbacks with the verified `deviceId` where available.
- `apps/dfarm-collection-app/src/pages/sync/OfflineQueueView.tsx` & `apps/dfarm-collection-app/src/components/workspace/RecentIntakeTable.tsx`:
  - Added explicit `DEVICE_AUTH_REQUIRED` state presentation and `SYNCED_CLOUD` acknowledgement display with `receiptNumber` / `serverTransactionId`.

### 3. Dairy Admin (`apps/dfarm-dairy-admin`)
- `apps/dfarm-dairy-admin/src/api/index.ts` & `apps/dfarm-dairy-admin/src/pages/devices/DeviceManagement.tsx`:
  - Added **Register / Authorize Station** and per-row **Re-authorize** flows backed by `POST /api/v1/devices/register`, displaying the one-time token for secure handoff to the Collection Kiosk without persisting it.

---

## Manual Verification Guide (Owner QA)

> **Important:** Do NOT clear browser storage or IndexedDB before testing recovery of existing `OFFLINE_DEVICE_AUTH_REQUIRED` records.

### Part A — Station Commissioning & Verified Station-Bound Login

1. **Provision / Re-authorize Station in Dairy Admin:**
   - Sign in to **DFarm Dairy Admin** as an authorized administrator (`PRIMARY_DAIRY_ADMIN`, `DAIRY_ADMIN`, or `CENTER_MANAGER`).
   - Navigate to **Collection Station Monitoring** (`/devices`).
   - Click **Register / Authorize Station** (or **Re-authorize** on an existing active station).
   - Enter the exact `Station Device Identifier` matching the existing station (for existing records created on the default station, verify whether their `deviceId` in IndexedDB is `KIOSK_MAIN`, and use that exact identifier), select the assigned collection center, and submit.
   - Copy the **Station Device Identifier** and **One-Time Station Token** from the one-time credentials modal.
2. **Commission Collection Kiosk & Obtain Challenge:**
   - Open **DFarm Collection App** (`/login`).
   - Confirm that before commissioning, operator OTP login is blocked with **Station Commissioning Required**.
   - Click **Setup** (or **Re-authorize**), enter the `Station Device Identifier` and paste the `One-Time Station Token`, and click **Verify & Save Station Credentials**.
   - In browser DevTools **Network** tab, confirm `POST /api/v1/auth/device/challenge` returns `200 OK` with `{ success: true, challenge, expiresAt }`.
   - Confirm `localStorage` contains `dfarm_station_identifier` and `dfarm_station_token`, and confirm no raw token is logged in Console or stored in IndexedDB.
3. **Challenge-Response Proof & Operator OTP Login:**
   - Enter the authorized operator's 10-digit mobile number, request OTP, enter the 6-digit OTP, and click **Unlock Terminal**.
   - In **Network** tab, confirm:
     - `POST /api/v1/auth/device/challenge` returns `200 OK`.
     - `POST /api/v1/auth/operator/otp/verify` request body includes `deviceIdentifier`, `challenge`, `deviceProof`, and `requireDeviceAuth: true` (and never includes the raw `stationToken`).
     - Response `200 OK` returns `token`, `refreshToken`, and `operator.deviceId` matching the registered station.
   - Decode the payload segment of `token` (base64url middle segment) and verify `"deviceId": "<stationId>"` is present. Verify `"deviceId"` is also present in `refreshToken`.

### Part B — Existing Rejected-Record Recovery Verification

4. **Preserve & Verify Existing `OFFLINE_DEVICE_AUTH_REQUIRED` Entries:**
   - Before/immediately after logging in with the verified station credentials above, inspect **Offline Queue & Cloud Relay (F5)** and browser DevTools -> **Application -> IndexedDB -> `dfarm_collection_local_db`**.
   - Confirm existing records from `completed_transactions` and `offline_queue` were preserved (never deleted).
5. **Verify Narrow Eligibility Requeue & Sync:**
   - Confirm only entries whose `errorCode === 'OFFLINE_DEVICE_AUTH_REQUIRED'`, matching dairy (`organizationId`), matching verified `deviceId`, valid original `offlineAuthorizationToken`, `sessionId`, `centerId`, `date`, `timestamp`, non-provisional customer, and non-`SYNCED_CLOUD` status are moved to `RETRYABLE` and flushed automatically via `POST /api/v1/collections/sync/bulk`.
   - Confirm `DEVICE_REVOKED`, `DEVICE_BLOCKED`, cross-tenant entries, or unrelated `MANUAL_REVIEW` entries are **not** requeued.
   - Confirm original `clientIntakeUuid`, `idempotencyKey`, and `offlineAuthorizationToken` remain unchanged on the synced records.
   - Confirm backend returns `ACCEPTED` or `REPLAYED` for each entry, **Offline Queue (F5)** clears the synced queue entries, and **Shift Intake Journal** updates both entries to `SYNCED_CLOUD` displaying their real `receiptNumber` / `serverTransactionId`.

> **Blocker Note:** If the original station's `deviceId` in existing IndexedDB transactions differs from the newly provisioned station identifier, or if any old entry lacks a valid original `offlineAuthorizationToken` or belongs to a revoked station, `resumeDeviceAuthRejectedTransactions()` will intentionally refuse to requeue it. In the mismatched-identifier case (when the station was not revoked), re-registering/re-authorizing the *exact* original `deviceIdentifier` in Dairy Admin (`POST /api/v1/devices/register`) and commissioning the kiosk with that identifier resolves the station mismatch without altering transaction leases.

### Part C — Fresh Offline-to-Online Milk Collection Verification

6. **Open Real Collection Session Online:**
   - Open or confirm an active shift session in the Collection App.
   - In IndexedDB `sync_metadata`, confirm `active_session_offline_auth` and `session_offline_auth_<sessionId>` contain the signed `token` and `payload` bound to your `organizationId`, `centerId`, `sessionId`, and `deviceIdentifier`.
7. **Save Offline Milk Collections:**
   - Disconnect internet (browser DevTools **Network -> Offline** or disconnect network adapter).
   - Identify a farmer and save **two or more** milk collection entries.
   - Confirm entries save locally immediately, local receipts print/generate, and **Offline Queue (F5)** lists them as `QUEUED` / `PENDING_OFFLINE`.
   - In IndexedDB (`completed_transactions` and `offline_queue`), verify each transaction has its own `offlineAuthorizationToken`, `clientIntakeUuid`, `idempotencyKey`, and verified `deviceId`.
8. **Restore Internet & Verify Canonical Sync + Idempotency:**
   - Restore internet connectivity.
   - Confirm sync triggers automatically once backend reachability returns `ONLINE`.
   - In **Network** tab, confirm `POST /api/v1/collections/sync/bulk` returns `200 OK` with `status: "ACCEPTED"` (or `"REPLAYED"` on retry) and real `serverTransactionId` + `receiptNumber` per item.
   - Confirm **Shift Intake Journal** updates each entry to `SYNCED_CLOUD` with its canonical receipt/transaction ID.
   - Verify in PostgreSQL / **Dairy Admin** that each collection appears exactly once and each farmer's ledger balance was credited once (no duplicate collections or double ledger credits).
