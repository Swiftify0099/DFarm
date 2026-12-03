# DFarm Customer Registration & Face Biometric Enrollment Complete Repair Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/customer-registration-centre-and-face-api-reliability`  
**Date:** 2026-12-03

---

## 1. Executive Summary

End-to-end investigation and repair were carried out across the **Customer App (`apps/dfarm-customer-app`)**, **Backend API (`services/backend`)**, **Super Admin Web Portal (`apps/dfarm-super-admin`)**, and **Tenant Database Provisioning** to eliminate:
1. `NO_ACTIVE_CENTER` failures during farmer registration on newly provisioned or center-desynchronized dairies.
2. Silent failure swallowing during Super Admin dairy provisioning (`POST /api/v1/dairies`) and duplicated provisioning retry SQL across routes.
3. Missing operational setup/attribution failures during farmer registration (`customer_milk_categories` silently skipped or `face_enrollments` failing with `NO_ACTIVE_OPERATOR` when the primary dairy admin had not yet activated via email OTP; `isBiometricEnrolled` omitted on full `/customers/register` success; hardcoded biometric confidence `0.98` / `0.950`).
4. Biometric ONNX cold-start races, missing readiness endpoint, undisposed ONNX Runtime native tensors across multi-sample inference, fake local `modelReady = true` UI fallbacks, discarded partial face samples on sample 5 failures, and misclassified structured HTTP 503 errors on the client.

> **Important Note on Live Runtime Logs:** Live Render web-service runtime logs and live production PostgreSQL databases were **not** accessible or mutated in this local workspace session. While multiple code-level failure points are confirmed and fixed below, the exact production trigger for "Sample 5 fails with HTTP 503 after Samples 1–4 succeed" **cannot be definitively confirmed without Render runtime logs** (see Section 5 for code/config risk factors fixed and the exact Render Log Verification checklist).

---

## 2. Phase 1 — End-to-End Registration Flow Trace & Confirmed Failure Points

```text
OTP Login & Verify (/auth/customer/request-otp, /auth/customer/verify-otp)
  │
  ▼
Dairy Selection (dairy-discovery.tsx -> GetNearbyDairiesUseCase)
  │  [Issue 1: GetNearbyDairiesUseCase marked dairies isRegistrationEligible=true
  │   based on mapping provisioningStatus='ACTIVE' without confirming central
  │   active centers; RETRY_REQUIRED was grouped as 'initializing' instead of failed]
  ▼
Farmer Details Form (register.tsx) -> Face Capture Screen (face-enroll.tsx)
  │  [Issue 2: face-enroll.tsx and update-face.tsx checked local JS ONNX wrappers
  │   and caught errors with setModelReady(true), faking readiness]
  │  [Issue 3: Backend had no GET /identity/face/readiness endpoint and no startup
  │   non-blocking warmup in server.ts; BiometricInferenceService.initialize() had no
  │   single-flight lock and did not dispose ORT tensors after inference]
  ▼
5 Face Samples -> POST /api/v1/identity/face/detect-and-embed (x5 sequential)
  │  [Issue 4: Sample k failure threw away verified samples 1..(k-1), retry used
  │   fixed 1500ms delay (max 3 attempts), timeouts on read-only inference were not
  │   retried, and client hardcoded final faceTemplate.confidence = 0.98]
  ▼
L2-Normalized 128-D Template Computation (averageAndNormalizeEmbeddings)
  │
  ▼
POST /api/v1/customers/register (with selectedDairyId, no centerId)
  ├─▶ Control Plane Organization & Tenant Mapping Validation
  ├─▶ Center Resolution in Tenant DB (dairy_centers)
  │     [Issue 5 (NO_ACTIVE_CENTER Root Cause):
  │      - TenantDatabaseManager.provisionTenantDatabase() marked mapping ACTIVE
  │        before dairies.routes.ts copied dairy_centers/users/assignments.
  │      - dairies.routes.ts swallowed catch(err) and returned mapping=null -> 'PENDING'.
  │      - Duplicate SQL existed in POST /, POST /:id/retry-provisioning, and
  │        tenant-database.routes.ts POST /actions/retry-provisioning omitted center sync.
  │      - customers.routes.ts immediately threw NO_ACTIVE_CENTER without running a
  │        controlled active-tenant reconciliation against central control-plane.]
  ├─▶ RegisterCustomerUseCase.execute() -> PostgresCustomerRepository.save()
  │     [Issue 6: RegisterCustomerUseCase did not verify centerId active ownership;
  │      save() silently skipped customer_milk_categories when resolveTenantStaffOperator
  │      returned null (e.g. brand-new dairy whose Primary Admin was still INACTIVE).]
  ├─▶ UpdateCustomerBiometricsUseCase.execute() -> updateFaceEnrollment()
  │     [Issue 7: Threw NO_ACTIVE_OPERATOR (partial failure) if only an INACTIVE
  │      Primary Admin existed in tenant users; ignored client model confidence;
  │      POST /register forgot to set isBiometricEnrolled=true on full success.]
  ▼
Customer Confirmation & pending-approval.tsx
```

---

## 3. Root Causes & Repairs Implemented

### A. Reusable Tenant Initialization & Synchronization (`TenantFoundationSyncService`)

Created `services/backend/src/application/services/TenantFoundationSyncService.ts`:
- **`syncTenantFoundationData(organizationId, options)`**:
  1. Validates `organizationId` UUID and blocks platform federation ID `00000000-0000-0000-0000-000000000001`.
  2. Queries central control-plane PostgreSQL for the authoritative `organizations` row, all `dairy_centers` belonging strictly to `organizationId`, organization-scoped `users`, and `user_center_assignments`.
  3. Rejects cross-organization center rows (`CROSS_TENANT_CENTER_CONTAMINATION`) and rejects dairies lacking an `ACTIVE` central center (`CENTRAL_NO_ACTIVE_CENTER`) — **never fabricates fake centers or copies from another dairy**.
  4. Runs inside one atomic tenant DB transaction (`tenantDb.withTransaction`):
     - Protects `(organization_id, code)` against mismatched UUID collisions (`CENTER_CODE_UUID_CONFLICT`).
     - Upserts `organizations` and all `dairy_centers` via `ON CONFLICT (id) DO UPDATE`, preserving exact UUIDs, codes, names, address/coordinates, contact info, timezone, and exact `ACTIVE` / `INACTIVE` / `SUSPENDED` status.
     - Idempotently initializes `center_settings` (`ON CONFLICT (center_id) DO NOTHING`) and default `collection_shifts` (`MORNING` 05:00–11:00, `EVENING` 16:00–21:00, `grace_period_minutes = 30`, `ON CONFLICT (center_id, shift_type) DO NOTHING`) without overwriting existing dairy customization.
     - Upserts organization-scoped `users` and `user_center_assignments`.
     - Re-queries tenant `dairy_centers` inside the transaction before commit to verify zero foreign-org records and at least one `ACTIVE` center (`TENANT_NO_ACTIVE_CENTER`).
- **`repairTenantCentersForRegistration(organizationId)` (Phase 3 Controlled Active-Tenant Repair)**:
  - Confirms `dairy_database_mappings.provisioning_status === 'ACTIVE'` (fails with `TenantDatabaseUnavailableError` otherwise).
  - Never deletes or recreates the database or unrelated tables.
  - Runs `syncTenantFoundationData` from authoritative central records and re-queries tenant `dairy_centers` to verify existence, `organization_id` match, and `ACTIVE` status. Reports `CENTRAL_NO_ACTIVE_CENTER` / `NO_ACTIVE_CENTER` cleanly if central config lacks an active center.

### B. Super Admin Provisioning Integrity & UI Exposure

- **`services/backend/src/infrastructure/database/TenantDatabaseManager.ts`**:
  - Added `verifyFoundationIfActive?: boolean` to `ProvisionTenantParams`.
  - Runs `syncTenantFoundationData(...)` during `VERIFYING` Phase **before** transitioning mapping to `ACTIVE`.
  - Fixed `this.tenantMappings.set(dairyId, currentMapping)` in failure `catch` blocks so failed state (`FAILED` / `RETRY_REQUIRED` + `provisioningError`) persists in memory as well as DB while preserving physical tenant DB and central org record.
  - Preserves existing `databaseName` on retry and allows `verifyFoundationIfActive: true` to verify/re-sync even already-`ACTIVE` tenants cleanly.
- **`services/backend/src/presentation/routes/dairies.routes.ts`**:
  - Added central `user_center_assignments` creation for `(adminId, centerId)` inside `POST /` central transaction.
  - Removed duplicate inline center/user sync SQL in `POST /` and `POST /:id/retry-provisioning`. Both now delegate to `provisionTenantDatabase({ ..., verifyFoundationIfActive: true })` and `syncTenantFoundationData(...)`.
  - No longer swallows center-sync errors in `POST /`; populates `provisioningStatus` and `provisioningError` on `dairy` and `tenantDatabase`.
  - Added `POST /:id/sync-foundation` for authorized Super Admin re-initialization.
- **`services/backend/src/presentation/routes/tenant-database.routes.ts`**:
  - Updated `POST /actions/retry-provisioning` to look up authoritative dairy record from `organizations`, pass `verifyFoundationIfActive: true`, run `syncTenantFoundationData`, and return structured failure status/mapping on error.
- **Super Admin Web UI (`apps/dfarm-super-admin`)**:
  - Added `apiClient.syncTenantFoundation(dairyId)` in `src/api/client.ts`.
  - Updated `DairyDetailPage.tsx` with a dedicated **Tenant Database Status Alert Banner** displaying `provisioningStatus`, `provisioningError`, and a **Retry Provisioning & Sync Centers** action.
  - Updated `DairyListPage.tsx` and `TenantDatabaseManagerPage.tsx` to stop showing `"READY"` / `"Healthy"` when `provisioningStatus` is `FAILED`, `RETRY_REQUIRED`, or `PENDING`, expose `provisioningError`, and surface retry errors cleanly instead of silent `catch {}`.
  - Updated `CreateDairyModal.tsx` Step 3 summary to display `provisioningStatus` and any `provisioningError`.

### C. Customer Registration, Center Resolution & Tenant Integrity

- **`services/backend/src/application/use-cases/dairies/GetNearbyDairiesUseCase.ts`**:
  - Verified `RETRY_REQUIRED` is treated as failed (`isRegistrationEligible = false`, `discoveryStatus = 'PROVISIONING_FAILED'`) and required a central active center (`hasCentralActiveCenter`) before reporting `isRegistrationEligible: true`.
- **`services/backend/src/presentation/routes/customers.routes.ts`**:
  - Standardized explicit `centerId` validation error codes (`INVALID_CENTER`, `CROSS_TENANT_CENTER`, `INACTIVE_CENTER`, `CENTER_DB_UNAVAILABLE`).
  - When `centerId` is omitted: queries tenant DB for active default center (`C-01` prioritized); if missing, executes `repairTenantCentersForRegistration(targetOrgId)` and re-verifies ownership + `ACTIVE` status, returning `422 NO_ACTIVE_CENTER` with `detailCode` (or `503 TENANT_DATABASE_UNAVAILABLE` / `503 CENTER_DB_UNAVAILABLE`) cleanly.
  - Ensures tenant staff/admin user records exist (syncing from control plane if missing on historical tenants) before customer creation.
  - Passes genuine `qualityScore`, `sampleCount`, and `deviceId` to `updateBiometricsUseCase.execute(...)`.
  - Returns explicit `customerCreated: true`, `partialSuccess: false`, `biometricEnrolled`, `data.faceTemplateEnrolled`, and `data.isBiometricEnrolled` on completion.
- **`services/backend/src/application/use-cases/customers/CustomerDirectoryUseCases.ts`**:
  - Added strict defense-in-depth verification of `centerId` UUID, tenant `dairy_centers` existence, `organization_id` match, and `status = 'ACTIVE'` inside `RegisterCustomerUseCase.execute()`.
  - Reuses `existingMembership?.id || crypto.randomUUID()` cleanly when persisting memberships.
- **`services/backend/src/application/ports/index.ts`, `BiometricUseCases.ts`, & `PostgresCustomerRepository.ts`**:
  - Allowed farmer self-registration (`save` and `updateFaceEnrollment`) to attribute to the dairy's organization-scoped `PRIMARY_DAIRY_ADMIN` / `DAIRY_ADMIN` / `DAIRY_OWNER` (`allowPendingPrimaryAdmin`) when zero `ACTIVE` staff exist yet, preventing silent skipping of `customer_milk_categories` and spurious `NO_ACTIVE_OPERATOR` errors on new dairies.
  - Validated `qualityScore` (`0.5..1.0`) and `deviceId` through `UpdateCustomerBiometricsUseCase` into `face_enrollments.quality_score` instead of ignoring model confidence.

### D. Backend Biometric Readiness & ONNX Reliability

- **Model Verification on Disk:** Confirmed both binaries exist in `services/backend/assets/models/`:
  - `face_detection_yunet_2023mar.onnx` (`232,589` bytes, SHA-256 `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4`)
  - `face_recognition_sface_2021dec_int8.onnx` (`9,896,933` bytes, SHA-256 `2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a`)
- **`services/backend/src/infrastructure/services/BiometricInferenceService.ts`**:
  - Added single-flight `initPromise` concurrency lock preventing duplicate ONNX Runtime session loads.
  - Releases partially created ORT sessions cleanly on failure and resets state so retries can recover.
  - Separates internal diagnostic `loadError` from sanitized `publicLoadError` (never exposes filesystem directories/paths or checksums to API clients).
  - Added `.dispose()` cleanup in `finally` blocks for both input and output ORT tensors in `detectFacesFromImage()` and `extractEmbedding()` to minimize native memory retention on 512 MB Render instances.
  - Added `waitForReadiness()` and `getReadinessSnapshot()` (`BIOMETRIC_READY`, `BIOMETRIC_MODEL_LOADING`, `BIOMETRIC_MODEL_UNAVAILABLE`).
- **`services/backend/src/presentation/routes/identity.routes.ts` & `services/backend/src/server.ts`**:
  - Added `GET /api/v1/identity/face/readiness` (`authenticate`), awaiting readiness up to 5s and returning HTTP `200` `BIOMETRIC_READY` or structured HTTP `503` `BIOMETRIC_MODEL_LOADING` / `BIOMETRIC_MODEL_UNAVAILABLE`.
  - Added non-blocking background `biometricInferenceService.initialize()` warm-up after `server.listen()` while keeping `/health/live` fast and independent.

### E. Customer App Resilience, Partial Sample Preservation & Diagnostics

- **`apps/dfarm-customer-app/src/services/api-client.ts`**:
  - Preserved default Axios `timeout: 45000`; exported `FACE_READINESS_TIMEOUT_MS = 20000` and `FACE_INFERENCE_TIMEOUT_MS = 60000` for per-call inference tuning.
  - Added `X-Request-Id` correlation ID header injection (`createCorrelationId()`) and non-sensitive in-memory `BiometricApiDiagnosticEvent` ring buffer (`getRecentApiDiagnostics()`, recording only timestamp, correlation ID, method, endpoint, HTTP status, latency, error code, and failure category — zero images/vectors/tokens/OTP/credentials).
  - Upgraded `normalizeApiClientError()` to distinguish unstructured Render 502/503/504 (`SERVER_WARMING_UP`), `BIOMETRIC_MODEL_LOADING`, `BIOMETRIC_MODEL_UNAVAILABLE`, `TENANT_DATABASE_UNAVAILABLE`, `CENTER_DB_UNAVAILABLE`, `REQUEST_TIMEOUT`, `FACE_API_UNREACHABLE`, `PAYLOAD_TOO_LARGE` (413), and `UNAUTHORIZED`/`FORBIDDEN` (401/403).
  - Added `isRetryableFaceInferenceError()` strictly for read-only `/identity/face/readiness` and `/identity/face/detect-and-embed`, enabling bounded retries on transient 502/503/504, `BIOMETRIC_MODEL_LOADING`, network drops, and `REQUEST_TIMEOUT` while keeping 4xx, face validation failures, and `POST /customers/register` safe.
- **`apps/dfarm-customer-app/src/features/registration/faceEnrollmentService.ts` & `useRegistration.ts`**:
  - Added `waitForBackendFaceReadiness()` checking `GET /identity/face/readiness` with exponential backoff + jitter before starting 5 camera captures.
  - Preserves verified samples in session RAM (`session.verifiedSamples`) across transient sample failures (e.g. Sample 5 HTTP 503): retries the same photo up to `MAX_WARMUP_DETECT_ATTEMPTS` (4) with exponential backoff + jitter, and if still failing lets the user resume from Sample `k` rather than discarding Samples `1..(k-1)`. Still enforces all 5 verified samples before computing final template.
  - Clears base64 camera buffers immediately after inference and clears `verifiedSamples` / `cachedTemplate` on dairy switch, screen unmount (`clearFaceEnrollmentSessionSamples`), or completion.
  - Replaced hardcoded `confidence: 0.98` with `computeAggregateConfidence(verifiedSamples)` computed from real YuNet model confidence scores returned by `/identity/face/detect-and-embed` (and passes `sampleCount`).
  - Added optional `sampleCount` and `biometricError` fields to `apps/dfarm-customer-app/src/types/customer.ts`.
- **`apps/dfarm-customer-app/src/app/(onboarding)/face-enroll.tsx` & `apps/dfarm-customer-app/src/app/(main)/profile/update-face.tsx`**:
  - Replaced fake local `yuNetDetector` / `sFaceEmbedder` initialization (`catch { setModelReady(true) }`) with real backend readiness status (`checking` / `ready` / `loading` / `unavailable`) plus a **Retry Face Engine Check** button, verified sample counter (`X/5`), and resume button label while preserving the orange/cream Clay UI design.

---

## 4. Modified & Added Files

### Modified/Added in This Session
- **Backend:**
  - `services/backend/src/application/services/TenantFoundationSyncService.ts` *(added)*
  - `services/backend/src/infrastructure/database/TenantDatabaseManager.ts`
  - `services/backend/src/presentation/routes/dairies.routes.ts`
  - `services/backend/src/presentation/routes/tenant-database.routes.ts`
  - `services/backend/src/application/use-cases/dairies/GetNearbyDairiesUseCase.ts`
  - `services/backend/src/application/ports/index.ts`
  - `services/backend/src/application/use-cases/customers/BiometricUseCases.ts`
  - `services/backend/src/application/use-cases/customers/CustomerDirectoryUseCases.ts`
  - `services/backend/src/infrastructure/repositories/PostgresCustomerRepository.ts`
  - `services/backend/src/presentation/routes/customers.routes.ts`
  - `services/backend/src/infrastructure/services/BiometricInferenceService.ts`
  - `services/backend/src/presentation/routes/identity.routes.ts`
  - `services/backend/src/server.ts`
- **Super Admin App:**
  - `apps/dfarm-super-admin/src/api/client.ts`
  - `apps/dfarm-super-admin/src/features/dairies/DairyDetailPage.tsx`
  - `apps/dfarm-super-admin/src/features/dairies/DairyListPage.tsx`
  - `apps/dfarm-super-admin/src/features/dairies/CreateDairyModal.tsx`
  - `apps/dfarm-super-admin/src/features/databases/TenantDatabaseManagerPage.tsx`
- **Customer App:**
  - `apps/dfarm-customer-app/src/types/customer.ts`
  - `apps/dfarm-customer-app/src/services/api-client.ts`
  - `apps/dfarm-customer-app/src/features/registration/faceEnrollmentService.ts`
  - `apps/dfarm-customer-app/src/features/registration/useRegistration.ts`
  - `apps/dfarm-customer-app/src/app/(onboarding)/face-enroll.tsx`
  - `apps/dfarm-customer-app/src/app/(main)/profile/update-face.tsx`
- **Report:**
  - `DFARM_CUSTOMER_REGISTRATION_AND_FACE_ENROLLMENT_REPAIR_REPORT.md` *(added)*

*(Note: Pre-existing uncommitted worktree modifications in `.env.example`, `render.yaml`, `services/backend/src/config/env.ts`, `EmailService.ts`, `PostgresSuperAdminRepository.ts`, `DairyActivationModal.tsx`, and `PlatformSettingsPage.tsx` were present before this task started and left untouched.)*

---

## 5. Static Verification Results & Render Log Investigation

### Verified Local Checks (Run After Final Code Edit)
| Workspace | Command | Result | Notes |
|---|---|---|---|
| `services/backend` | `npm run build --workspace=services/backend` (`tsc`) | **PASS (`exit 0`)** | Zero TypeScript errors; compiled `dist/` updated |
| `apps/dfarm-customer-app` | `node .\node_modules\typescript\bin\tsc -p apps\dfarm-customer-app\tsconfig.json --noEmit` | **PASS (`exit 0`)** | Zero TypeScript errors (note: earlier `npm run typecheck --workspace=...` hit local Windows Node ~220 MB Zone OOM `exit 134`) |
| `apps/dfarm-super-admin` | `node .\node_modules\typescript\bin\tsc -b apps\dfarm-super-admin\tsconfig.json` | **PASS (`exit 0`)** | Zero TypeScript errors |
| `apps/dfarm-super-admin` | `npm run lint --workspace=apps/dfarm-super-admin` (`oxlint`) | **PASS (`exit 0`)** | 68 files checked, 0 errors, 128 pre-existing warnings |
| `apps/dfarm-super-admin` | `npm run build --workspace=apps/dfarm-super-admin` (`vite build`) | **ENV OOM (`exit -1073740791`)** | `tsc -b` passed; local Windows sandbox Rust allocator failed inside `vite build` (`memory allocation of 396288 bytes failed`) |

*No pre-existing automated unit tests (`*.test.*` / `*.spec.*`) existed in `apps/dfarm-customer-app/src` or `services/backend/src`. Live Render/PostgreSQL integration checks were not executed locally.*

### Render Log Verification Checklist (Phase 6 — Required Before Declaring Live Runtime Root Cause)
Inspect Render service logs at the exact failing farmer enrollment timestamp (`POST /api/v1/identity/face/detect-and-embed` failure on Sample 5):
1. **Instance Lifecycle & Memory (`plan: free` — 512 MB RAM):**
   - Check for Render `Exit code 137` / `SIGKILL` / `Out of memory` / `SIGSEGV` around the 5th sequential YuNet + SFace inference call.
   - Check instance startup/restart lines (`DFarm Smart Dairy Backend Server started successfully`) between sample 4 and sample 5, and whether health checks (`/health/live`) timed out.
2. **Distinguish HTTP 503 Origin:**
   - **Render Proxy 502/503/504:** Absent backend JSON error code (`code` not present; gateway standby/restart).
   - **Backend `BIOMETRIC_MODEL_UNAVAILABLE` 503:** Structured backend JSON (`code: "BIOMETRIC_MODEL_UNAVAILABLE"`) + log line `[BiometricInferenceService] ONNX session initialization notice`.
   - **Backend `RATE_LIMIT` / Timeout / `413`:** Check for `429` (`RATE_LIMIT_MAX_REQUESTS`), Node request duration >45s, or `request entity too large`.
3. **Verify Post-Deploy Startup Logs:**
   - Confirm `Biometric ONNX inference models warmed up and ready` (`YuNet-2023mar`, `SFace-2021dec-INT8`) appears shortly after server boot.

---

## 6. Manual End-to-End Verification Plan (Test Cases 1–17)

1. **Super Admin creates a new dairy** — Verify central `organizations`, `dairy_centers` (`C-01`), `users` (Primary Admin), and `user_center_assignments` exist; tenant DB is created, migrated, synchronized (`dairy_centers`, `center_settings`, `collection_shifts`, `users`, `user_center_assignments`), and `provisioningStatus === 'ACTIVE'`.
2. **Super Admin creates dairy when center copy fails** — Simulate failure during tenant center sync; verify mapping stays `'FAILED'` (not `'ACTIVE'`), `provisioningError` is recorded and visible in Super Admin Directory, Dairy Detail, and Create summary modal, physical DB + central org are preserved, and authorized Retry Provisioning completes setup cleanly.
3. **Existing ACTIVE dairy missing tenant `dairy_centers`** — Select an ACTIVE dairy lacking tenant center rows and submit `/customers/register` without `centerId`; verify Phase 3 repair (`repairTenantCentersForRegistration`) syncs authoritative central centers + `center_settings` + `collection_shifts` + `users`, verifies `organization_id` and `ACTIVE` status, and completes registration without error.
4. **Cross-tenant `centerId` attack rejection** — Call `/customers/register` with Dairy A's ID and Dairy B's valid center UUID; verify HTTP `403` with `CROSS_TENANT_CENTER`.
5. **Inactive / invalid `centerId` rejection** — Call `/customers/register` with a malformed UUID (`400 INVALID_CENTER`) or an `INACTIVE`/`SUSPENDED` center (`400 INACTIVE_CENTER`).
6. **Central DB lacks active center** — With no `ACTIVE` central center for a dairy, trigger `/customers/register` or Retry Provisioning; verify no fake center is generated and backend returns structured `CENTRAL_NO_ACTIVE_CENTER` / `NO_ACTIVE_CENTER`.
7. **Farmer OTP login & dairy selection** — Complete customer OTP request + verification, confirm eligible nearby dairies appear with real readiness, and non-operational dairies (`FAILED`, `RETRY_REQUIRED`, no central center) remain blocked.
8. **Biometric readiness warm-up (`GET /identity/face/readiness`)** — Enter `face-enroll.tsx` while backend models are loading (`503 BIOMETRIC_MODEL_LOADING`); verify UI waits/retries with backoff and updates to Ready (`200 BIOMETRIC_READY`) without faking `Active` on failure.
9. **Biometric model unavailable handling** — Force `BIOMETRIC_MODEL_UNAVAILABLE` (`503`); verify sanitized error displays cleanly with no local filesystem paths or checksums exposed.
10. **5 real face samples capture & real confidence persistence** — Capture 5 aligned front-camera samples; verify 5 `/identity/face/detect-and-embed` calls succeed, mean YuNet confidence (not `0.98`) is submitted, and `face_enrollments.quality_score` stores real score.
11. **Sample 5 transient HTTP 503 -> automatic bounded retry recovery** — Inject transient 503 proxy response on Sample 5 attempt 1, returning 200 on attempt 2; verify exponential backoff + jitter retries with the same Sample 5 photo and finishes 5/5 cleanly.
12. **Sample 5 sustained failure -> manual Retry resume** — Fail all automatic retries on Sample 5; verify Samples 1–4 remain preserved in session memory, form params remain intact, and tapping **Resume Face Capture (4/5 Saved)** captures/verifies only Sample 5 to reach 5/5.
13. **Dairy switch / screen unmount cleanup** — Capture 2 samples under Dairy A, then navigate back or switch to Dairy B; verify `verifiedSamples` and cached template/idempotency key are cleared in memory.
14. **Full tenant customer creation even before Primary Admin activates** — Register farmer against newly provisioned ACTIVE dairy whose Primary Admin still has `status = 'INACTIVE'`; verify `customers`, `customer_addresses`, `customer_milk_categories`, `customer_ledger_accounts`, `customer_dairy_memberships`, and `face_enrollments` all persist atomically (`customerCreated: true`, `biometricEnrolled: true`, `partialSuccess: false`).
15. **No duplicate customer on retry or network timeout** — Trigger timeout or retry with same `X-Idempotency-Key` / mobile in `PENDING_APPROVAL`; verify `tryReconcileTimedOutRegistration` + idempotency key + `findByPhone` preserve single customer UUID and single membership row.
16. **Partial failure does not fake biometric completion** — Force `updateBiometricsUseCase` failure during `/register`; verify `useRegistration` rejects fake completion, stays off `pending-approval`, and retry succeeds cleanly without duplicating customer.
17. **Enrolled farmer face update (`update-face.tsx`)** — Open Profile -> Update Face Biometrics; verify real readiness badge check, 5-sample verification with Sample preservation on transient error, new `ACTIVE` template superseding prior record, and non-sensitive diagnostic metadata recorded in `getRecentApiDiagnostics()`.
