# DFarm — Three Critical Bugs Root-Cause Fix Report

**Repository:** `Swiftify0099/DFarm`  
**Report Date:** 2026-12-06  
**Scope:** Root-cause investigation, targeted fixes, and regression verification for:
1. Super Admin AMC Plan creation returning `DUPLICATE_RECORD`
2. `GET /api/v1/dairies/:id/measurement-config` returning HTTP 500
3. Rate Chart OCR extraction returning `VISION_OCR_PROVIDER_ERROR` with upstream HTTP 402

---

## Status Summary

| Bug | Area | Status | Notes |
| --- | --- | --- | --- |
| 1 | Super Admin AMC Duplicate Plan (`DUPLICATE_RECORD` -> `AMC_PLAN_NAME_EXISTS`) | `FIXED_AND_TESTED` | Backend pre-check + `23505` handling + Super Admin inline error UI & synchronous submit guard verified via automated backend and Vitest UI tests. |
| 2 | Measurement Config `GET /api/v1/dairies/:id/measurement-config` HTTP 500 | `FIXED_AND_TESTED` | `42P01` fallback to control-plane DB + structured diagnostics verified via automated tests and read-only checks against all 3 real Supabase dairies (`DF-SAN-3602`, `DF-SAN-4320`, `DF-PUN-1699`). Tenant migrations `056–060` (including `058`) on older tenant DBs `DF-SAN-3602` and `DF-SAN-4320` remain documented below for owner approval. |
| 3 | Vision OCR Upstream HTTP 402 (`VISION_OCR_PROVIDER_ERROR` -> `VISION_OCR_INSUFFICIENT_CREDITS`) | `EXTERNAL_PROVIDER_ACTION_REQUIRED` | Code-side HTTP 402 classification, billing/spend-limit error messaging, secret sanitization, and UI error surfacing are implemented and tested via mocked provider responses. Real OpenRouter execution requires external owner action (no `VISION_OCR_API_KEY` locally; upstream HTTP 402 indicates exhausted provider credits or key spend limit). |

---

## A. Starting State

- **Current Branch:** `fix/deep-audit-problems-1-to-4`
- **Starting `HEAD`:** `227367b138e024de44fdd29eaf1565cf9fb2de0d` (`feat: add Vision OCR SSE streaming and configurable timeout support`)
- **Latest `origin/main` Commit:** `227367b138e024de44fdd29eaf1565cf9fb2de0d` (branch `HEAD` matches `origin/main`)
- **Pre-Existing Uncommitted Changes Preserved:**
  - `apps/dfarm-collection-app/src/api/client.ts`, `vite.config.ts`, `src/test/proxy-resilience-dedupe.test.ts` (plus working-tree edits in `CustomerIdentityPanel.tsx`, `AuthContext.tsx`, `HardwareContext.tsx`, `network-manager.ts`, `sync-engine.ts`, `request-storm-regression.test.tsx`, and `DFARM_COLLECTION_APP_NETWORK_REQUEST_STORM_FIX_REPORT.md`)
  - `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`, `src/test/audit-problems-1-to-4-ui.test.tsx`, `vite.config.ts`
  - `services/backend/src/infrastructure/repositories/PostgresRateChartRepository.ts`, `src/modules/rates/rate.service.ts`, `src/presentation/routes/rate-charts.routes.ts`, `src/shared/errors/postgres-error.ts`, `tests/rate-chart-schema-42703.test.mjs`, and corresponding `services/backend/dist/*` outputs
- **Safety Constraints Honored:** No `git reset --hard`, no force-push or history rewrite, no production database writes/deletes, no production migrations run, no Render environment changes made.

---

## B. AMC Duplicate Plan Bug

### Root-Cause Findings
1. **Unique Constraint & Existing Database State (Read-Only Audit):**
   - Table `amc_plans` enforces unique constraint `amc_plans_name_key` (`UNIQUE (name)`).
   - Existing row in control-plane `amc_plans`:
     - `id`: `c2959f23-64d5-4ea7-b450-7be53aa7a50c`
     - `name`: `'Year Mantanence'`
     - `duration_months`: `12`
     - `price_inr`: `'4999.00'`
     - `is_active`: `true`
     - `created_at`: `2026-12-03T05:37:22.091Z`
   - `amc_subscriptions` count per plan: `0` rows currently attached in control-plane DB.
2. **Backend Gaps:**
   - `PostgresSuperAdminRepository.listAmcPlans()` filters `WHERE is_active = TRUE`, hiding inactive plans from the catalog.
   - `PostgresSuperAdminRepository.createAmcPlan()` performed no normalized duplicate pre-check (neither active nor inactive, nor case-variant) and did not catch PostgreSQL `23505`.
   - `services/backend/src/middleware/error-handler.ts` mapped any non-mobile `23505` unique violation to generic `409 DUPLICATE_RECORD` (`"A record with these unique details already exists in the system"`).
3. **Request / Network Behaviour & Frontend Gaps:**
   - Browser Network views count CORS preflight `OPTIONS`, catalog `GET`, and mutation `POST` as separate network requests.
   - However, `AmcManagementPage.tsx` also lacked a synchronous submission guard (`useRef`), so same-tick double clicks before React re-rendered `createPlanMutation.isPending` could fire two parallel `POST /api/v1/super-admin/amc/plans` requests (first succeeds `201`, second fails `409`).
   - Error feedback used `alert(err.message)` instead of inline form feedback, and did not display existing plan ID or active/inactive status.

### Backend Changes
- `services/backend/src/infrastructure/repositories/PostgresSuperAdminRepository.ts`:
  - Added `findAmcPlanByNormalizedName()` querying `amc_plans` across **both active and inactive** rows using `LOWER(TRIM(CAST(name AS TEXT))) = LOWER($1)`.
  - Kept `amc_plans_name_key` intact and added `isAmcPlanUniqueViolation()` + `throwAmcPlanNameExistsError()` to handle both pre-check matches and concurrent `23505` race conditions (including fallback insert path) without exposing DB internals or faking success.
  - Returns HTTP `409`, code `AMC_PLAN_NAME_EXISTS`, message `"An AMC plan with this name already exists. Choose another name or inspect the existing plan."`, and `details`: `{ existingPlanId, existingPlanName, isActive, status }`.
- `services/backend/src/presentation/routes/super-admin.routes.ts`:
  - Trims `name` and validates positive `durationMonths` and non-negative `priceInr` before calling `createAmcPlan`.
- `services/backend/src/middleware/error-handler.ts`:
  - Maps `23505` mentioning `amc_plans_name_key` / `amc_plans` + `name` to `409 AMC_PLAN_NAME_EXISTS` as defense-in-depth.
- `services/backend/src/infrastructure/database/PostgresPool.ts`:
  - Registered `trim` and `btrim` in `registerPgMemSqlFunctions()` so `pg-mem` test execution matches PostgreSQL behavior.

### Frontend Changes
- `apps/dfarm-super-admin/src/features/amc/AmcManagementPage.tsx`:
  - Validates trimmed plan name, duration, and price client-side.
  - Added synchronous `createPlanSubmittingRef` guard in `handleCreatePlanSubmit()` so same-tick double clicks cannot dispatch parallel mutations.
  - Replaced `alert()` in `createPlanMutation.onError` with an inline `role="alert"` error banner (`data-testid="create-plan-error-banner"`) inside the Create Plan modal, showing `AMC_PLAN_NAME_EXISTS` message, existing plan name, `Active`/`Inactive` status, and ID when provided.
  - Preserves all entered form values on duplicate error and never silently renames, overwrites, or reactivates existing plans.

### Regression Test Results
- Backend (`services/backend/tests/three-critical-bugs-regression.test.mjs`, Phase 1): **3/3 subtests passed** (unique creation, exact/trimmed/case-variant duplicate 409, inactive plan duplicate 409 with `isActive: false`, concurrent duplicate `Promise.all` + mocked `23505` race condition, subscription integrity check).
- Frontend (`apps/dfarm-super-admin/src/test/amc-management.test.tsx`): **2/2 tests passed** (inline error with inactive status + preserved form values + no `alert()`, same-tick double-click guard fires only 1 API call).

---

## C. Measurement Configuration HTTP 500

### Root-Cause Findings
1. **Exact PostgreSQL SQLSTATE & Failing Condition:**
   - **SQLSTATE:** `42P01` (`undefined_table`)
   - **Failing Error:** `relation "dairy_measurement_configs" does not exist`
   - **Failing Call Site:** `DairyMeasurementConfigService.listConfigHistory()` (`services/backend/src/application/services/DairyMeasurementConfigService.ts`), which previously caught only `TenantDatabaseUnavailableError` and allowed `42P01` from older tenant DBs to propagate to Express `errorHandler` as HTTP `500 INTERNAL_SERVER_ERROR`.
   - Meanwhile, `getActiveConfig()` used broad `catch {}` blocks that hid genuine connection (`08xxx`) and permission (`42501`) errors as platform defaults.
2. **Migration 058 Verification Across Database Scopes (Read-Only):**
   - **Control-Plane DB (`postgres`):** Migration `058_dairy_measurement_and_shift_config.sql` is **APPLIED** (`2026-12-06T14:21:11.321Z`). Table `dairy_measurement_configs` exists with all 28 expected columns and 1 saved row for `83aa0073-f56a-471a-b92b-d2e6f414a3a5` (`raj milks`, `FAT_ONLY`, `v1`).
   - **Tenant DBs (`dairy_database_mappings`):**
     - `DF-PUN-1699` (`raj milks`, `83aa0073-f56a-471a-b92b-d2e6f414a3a5`, provisioned `2026-12-06T15:17:22Z`): Migrations `055–060` **APPLIED** (`058` present; `dairy_measurement_configs` exists with 1 active row).
     - `DF-SAN-3602` (`Shivshakti Milk's`, `262a78fa-4961-46c6-865f-903171e46d3c`, provisioned `2026-12-03T03:45:52Z`): Migrations stop at `055` (**missing `056–060`, including `058`**; `dairy_measurement_configs` does not exist -> `42P01`).
     - `DF-SAN-4320` (`Shiv SHARDA`, `5c66e6c3-3396-41a6-8f38-943dfd87468d`, provisioned `2026-12-03T08:44:29Z`): Migrations stop at `055` (**missing `056–060`, including `058`**; `dairy_measurement_configs` does not exist -> `42P01`).

### Service, Route & UI Changes
- `packages/shared-types/src/measurement.ts`:
  - Added `MeasurementConfigSource` (`'ACTIVE_TENANT_CONFIG' | 'ACTIVE_CONTROL_PLANE_CONFIG' | 'PLATFORM_DEFAULT' | 'SCHEMA_NOT_READY' | 'DATABASE_UNAVAILABLE'`) and optional `source` / `isSavedConfig` fields on `DairyMeasurementConfigDTO`.
- `services/backend/src/shared/errors/postgres-error.ts`:
  - Added `08000`, `08003`, `08004`, `08007` to `isPostgresConnectionError()`.
- `services/backend/src/application/services/DairyMeasurementConfigService.ts`:
  - Added `getActiveConfigWithDiagnostics()` and updated `getActiveConfig()`, `listConfigHistory()`, `getConfigById()`, `getConfigByVersion()`, and `upsertConfig()`:
    - Falls back to control-plane DB when tenant DB throws `TenantDatabaseUnavailableError` or `isMissingSchemaError` (`42P01` / `42703`), preserving `organizationId` and `centerId` scope.
    - Returns explicit `503 MEASUREMENT_CONFIG_SCHEMA_NOT_READY` (`status: 'SCHEMA_NOT_READY'`) when schema is missing in control-plane / both DBs.
    - Never hides permission errors (`42501` -> `403 MEASUREMENT_CONFIG_PERMISSION_DENIED`) or connection failures (`08xxx` / `ECONNREFUSED` / `ETIMEDOUT` -> `503 DATABASE_UNAVAILABLE`) as empty history or platform defaults.
    - Explicitly marks unsaved defaults with `source: 'PLATFORM_DEFAULT'` and `isSavedConfig: false`.
- `services/backend/src/presentation/routes/dairies.routes.ts`:
  - `GET /api/v1/dairies/:id/measurement-config` keeps `activeConfig` and `history` intact and adds `source` and `diagnostics` (`status`, `isSavedConfig`, `tenantFallbackReason`, `centerId`).
- `apps/dfarm-super-admin/src/features/dairies/DairyDetailPage.tsx` & `src/api/client.ts`:
  - Displays config source badge (`Tenant Config` / `Control-Plane Config` / `Unsaved Platform Default`), version history count, and explicit error banner if loading fails.

### Test & Read-Only Live Verification Results
- Automated tests (`services/backend/tests/three-critical-bugs-regression.test.mjs`, Phase 2): **3/3 subtests passed** (empty history with valid schema, org-wide config, center-specific & org-wide fallback, tenant `42P01` fallback, `TenantDatabaseUnavailableError` fallback, schema missing in both DBs `503 MEASUREMENT_CONFIG_SCHEMA_NOT_READY`, `08006` connection failure `503 DATABASE_UNAVAILABLE`, `42501` permission error `403 MEASUREMENT_CONFIG_PERMISSION_DENIED`).
- Read-only verification against live Supabase control-plane & tenant DBs:
  - `DF-SAN-3602`: `200`-compatible service resolution via control-plane fallback (`source: 'PLATFORM_DEFAULT'`, `isSavedConfig: false`, `tenantFallbackReason: 'SCHEMA_NOT_READY'`, `historyCount: 0`).
  - `DF-SAN-4320`: `200`-compatible service resolution via control-plane fallback (`source: 'PLATFORM_DEFAULT'`, `isSavedConfig: false`, `tenantFallbackReason: 'SCHEMA_NOT_READY'`, `historyCount: 0`).
  - `DF-PUN-1699`: `source: 'ACTIVE_TENANT_CONFIG'`, `isSavedConfig: true`, `tenantFallbackReason: null`, `pricingAxesMode: 'FAT_ONLY'`, `versionNumber: 1`, `historyCount: 1`.

### Migration-Readiness Summary (For Owner Approval — Not Executed)
Tenant databases `dfarm_tenant_df_san_3602_262a78fa4961` (`DF-SAN-3602`) and `dfarm_tenant_df_san_4320_5c66e6c33396` (`DF-SAN-4320`) are currently at migration `055` and pending additive tenant migrations `056` through `060` (including `058_dairy_measurement_and_shift_config.sql`). Control-plane fallback now prevents HTTP 500 on measurement config reads/writes until the owner approves running `MigrationRunner.runTenantMigrations` on those two tenant databases.

---

## D. Vision OCR Upstream HTTP 402

### Root-Cause Findings
- **Active Configuration:**
  - Local `.env`, `services/backend/.env`, and shell environment contain no `VISION_OCR_*` or `OPENAI_API_KEY` secrets.
  - Production blueprint (`render.yaml`) configures:
    - `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`
    - `VISION_OCR_BASE_URL=https://openrouter.ai/api/v1`
    - `VISION_OCR_MODEL_ID=openai/gpt-4.1-mini`
    - `VISION_OCR_TIMEOUT_MS=120000`
    - `VISION_OCR_API_KEY` (Render secret, `sync: false`)
- **HTTP 402 Diagnosis:**
  - `OpenAICompatibleVisionClient` sends `POST /chat/completions` (`stream: true`, `response_format: { type: 'json_schema', ... }`) to OpenRouter.
  - OpenRouter returns HTTP `402` when account credits are exhausted, an API key spending limit is reached, or the in-flight request spending budget is exhausted.
  - Previously, `OpenAICompatibleVisionClient` read and discarded `resp.text()` and `buildSafeUpstreamHttpErrorMessage(402)` mapped `402` to `400 VISION_OCR_PROVIDER_ERROR` with the misleading message `"Verify the configured model ID and document format."`

### Error Mapping & Sanitization Changes
- `services/backend/src/integrations/vision/VisionOcrProvider.ts`:
  - Added `buildUpstream402InsufficientCreditsError()` handling both standard HTTP `402` responses and mid-stream SSE `error.code === 402` events:
    - Returns HTTP `502` with error code `VISION_OCR_INSUFFICIENT_CREDITS`.
    - Distinguishes `ACCOUNT_CREDITS_EXHAUSTED`, `API_KEY_SPENDING_LIMIT_REACHED`, `IN_FLIGHT_BUDGET_EXHAUSTED`, and generic `PAYMENT_REQUIRED` (including non-JSON / empty 402 bodies).
    - Preserves safe sanitized `details`: `upstreamStatus: 402`, sanitized `upstreamErrorCode`, sanitized `upstreamErrorType`, `metadata: { reason, limit_source, remedy_hint }`, and `retryAfter` when present.
    - Updated `sanitizeUpstreamErrorText()` to redact `Bearer` tokens, `sk-*`/`sk-or-*`/`pk-*`/`rk-*`/`or-*` keys, `api_key`/`token`/`secret`/`password` fields, URL userinfo credentials, and email addresses. Never returns raw provider bodies or `Authorization` headers.
  - Updated `buildSafeUpstreamHttpErrorMessage(402)` to report a payment/credit/spending-limit issue instead of model/document format.
  - Tightened `validateDocumentInput()` base64 character/length validation while preserving MIME (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`), `%PDF` magic-byte, file-size, schema, and Draft-only (`requiresAdminReview: true`, `autoPublished: false`) safeguards.
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`:
  - Surfaces `VISION_OCR_INSUFFICIENT_CREDITS` message plus safe `details.metadata.remedy_hint` (when present) in the UI alert banner.

### OCR Verification & Real Provider Status
- Mocked provider tests (`three-critical-bugs-regression.test.mjs` Phase 3 + `vision-ocr-provider-auth.test.mjs`): **11/11 tests passed** covering 402 (credits, key limit, in-flight budget, non-JSON + `Retry-After`), 401, 403, 429, 500/502/503, provider/key mismatch, invalid model ID, unsupported MIME, invalid PDF, file too large, JSON & SSE responses, full secret/email redaction, and Draft-only route behavior.
- Dairy Admin UI tests (`apps/dfarm-dairy-admin/src/test/ocr-402-error.test.tsx`): **2/2 tests passed**.
- **Real Provider Test Status:** Not executed locally (no `VISION_OCR_API_KEY` or funded OpenRouter account present in local environment). Live production OCR requires adding OpenRouter credits / raising the OpenRouter API key spending limit on the configured production key.

---

## E. Final Validation

### Tests Executed
1. `node --test services/backend/tests/three-critical-bugs-regression.test.mjs services/backend/tests/vision-ocr-provider-auth.test.mjs`:
   - **17 passed, 0 failed** (5 suites)
2. `node --test services/backend/tests/root-cause-fixes-regression.test.mjs services/backend/tests/rate-chart-schema-42703.test.mjs services/backend/tests/audit-problems-1-to-4.test.mjs`:
   - **15 passed, 0 failed** (3 suites)
3. `apps/dfarm-super-admin` (`npx vitest run`):
   - **2 test files passed, 4 tests passed, 0 failed**
4. `apps/dfarm-dairy-admin` (`npx vitest run`):
   - **8 test files passed, 21 tests passed, 0 failed**
5. Read-only live Supabase check (`DF-SAN-3602`, `DF-SAN-4320`, `DF-PUN-1699`):
   - **3/3 dairies resolved cleanly without HTTP 500 / unhandled `42P01`**

### Build Results
- `npm run build:backend` (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`): **Passed (exit code 0)**
- `npm run build --workspace=apps/dfarm-super-admin` (`tsc -b && vite build`): **Passed (exit code 0)**
- `npm run build --workspace=apps/dfarm-dairy-admin` (`tsc -b && vite build`): **Passed (exit code 0)**

### Files Changed for These Three Fixes
- `packages/shared-types/src/measurement.ts` (+ compiled `packages/shared-types/dist/*`)
- `services/backend/src/infrastructure/database/PostgresPool.ts`
- `services/backend/src/infrastructure/repositories/PostgresSuperAdminRepository.ts`
- `services/backend/src/presentation/routes/super-admin.routes.ts`
- `services/backend/src/middleware/error-handler.ts`
- `services/backend/src/shared/errors/postgres-error.ts`
- `services/backend/src/application/services/DairyMeasurementConfigService.ts`
- `services/backend/src/presentation/routes/dairies.routes.ts`
- `services/backend/src/integrations/vision/VisionOcrProvider.ts` (+ compiled `services/backend/dist/*`)
- `apps/dfarm-super-admin/src/api/client.ts`
- `apps/dfarm-super-admin/src/features/amc/AmcManagementPage.tsx`
- `apps/dfarm-super-admin/src/features/dairies/DairyDetailPage.tsx`
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`
- `services/backend/tests/three-critical-bugs-regression.test.mjs` (new)
- `apps/dfarm-super-admin/src/test/amc-management.test.tsx` (new)
- `apps/dfarm-dairy-admin/src/test/ocr-402-error.test.tsx` (new)
- `DFARM_THREE_CRITICAL_ERRORS_FIX_REPORT.md` (new)

*(Pre-existing uncommitted changes in `apps/dfarm-collection-app`, `apps/dfarm-dairy-admin`, and `services/backend` rate-chart files were preserved intact.)*

### Remaining Owner Actions & Deployment Requirements
1. **OpenRouter Billing / Key Limit (External Provider Action Required):** Add account credits or increase the API key spending limit on OpenRouter for the key configured in Render's `VISION_OCR_API_KEY` secret, then run a live OCR smoke test from Dairy Admin (confirming extracted chart remains Draft).
2. **Tenant Migrations `056–060` (Owner Approval Required):** Approve running `MigrationRunner.runTenantMigrations` against tenant DBs `dfarm_tenant_df_san_3602_262a78fa4961` (`DF-SAN-3602`) and `dfarm_tenant_df_san_4320_5c66e6c33396` (`DF-SAN-4320`) so migration `058` (`dairy_measurement_configs`) and `059–060` are present natively in those tenant databases.
3. **Deployment:** Review, commit, and deploy updated backend (`services/backend` + `packages/shared-types`) and frontends (`apps/dfarm-super-admin`, `apps/dfarm-dairy-admin`).
