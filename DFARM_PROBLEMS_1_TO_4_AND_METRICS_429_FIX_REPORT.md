# DFARM — Problems 1–4 & Dairy Admin Metrics HTTP 429 Root-Cause Fix & Verification Report

**Date:** 2026-12-06  
**Repository:** DFarm Monorepo (`dfarm_customer_app_init`)  
**Branch / Base HEAD:** `fix/deep-audit-problems-1-to-4` @ `16447a1d`  
**Scope:** Existing functionality root-cause repair and hardening (no unrelated features, no hardcoded secrets, no disabled auth/validation/rate limiting).

---

## A. Repository & Working-Tree State

- Inspected git status, branch, and HEAD before edits (`fix/deep-audit-problems-1-to-4`, HEAD `16447a1d`).
- Pre-existing local changes preserved untouched:
  - `apps/dfarm-dairy-admin/vite.config.ts` (API proxy targeting `https://dfarm-backend.onrender.com/`)
  - `DFARM_GITLEAKS_SECURITY_ROOT_CAUSE_AUDIT.md`
  - Pre-existing global 401 auth recovery branch work & reports.
- No commits, resets, rebases, force-pushes, or deployments were performed.
- No production or remote databases were modified or load-tested. All verification tests executed locally against `pg-mem`, Vitest + jsdom, and local workspace builds.

---

## B. Problem-by-Problem Root Cause & Verification Matrix

| Area | Root Cause Identified | Repair Implemented | Files Changed | Verification Status |
|---|---|---|---|---|
| **1A. Existing Rate Charts** | View Matrix modal lacked a Degree/CLR slice selector; chart-type state mutation occurred inside React Query `queryFn` and overwrote UI state when editing drafts; future-dated activation superseded active charts prematurely. | Added CLR Degree slice selector in View Matrix; moved `setAxesMode` into guarded `useEffect`; `POST /api/v1/rate-charts/:id/activate` caps prior `PUBLISHED` versions' `effective_to` instead of marking `SUPERSEDED` when activating a future `effective_from`. | `services/backend/src/presentation/routes/rate-charts.routes.ts`, `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **1B. Manual Rate Chart Entry** | `POST /draft` allowed `FAT_SNF_DEGREE` formula drafts missing `baseDegree` / `degreeFactor`; `PUT /:versionId` skipped validating `baseRatePerLiter`, `FAT_SNF_DEGREE` formula params, non-empty cells, and failed to update degree bounds & `effective_from`; frontend/backend bounds were misaligned. | Enforced `FAT_SNF_DEGREE` formula param validation on both `POST /draft` and `PUT /:versionId`; updated `editDraftVersion` API/backend persistence to save degree bounds, factor, `baseDegree`, and `effective_from`; aligned frontend `getMatrixAxisBounds` & `manualMatrixValidation` with backend `validateRateMatrix`. | `services/backend/src/presentation/routes/rate-charts.routes.ts`, `apps/dfarm-dairy-admin/src/api/index.ts`, `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **1C. Image/PDF Rate Chart OCR** | Editing an OCR-extracted row to empty/invalid/duplicate values falsely flipped its row status to `'VALID'`; OCR draft submission needed client-side matrix re-validation alignment. No `VISION_OCR_*` / `OPENAI_API_KEY` credentials exist in `services/backend/.env`. | Added `revalidateOcrRows` so duplicate coordinates, missing required axes, and invalid/negative rates remain flagged `INVALID`/`MISSING` and block saving until corrected; preserved mandatory `DRAFT` + explicit review/publish flow. | `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx` | `VERIFIED_LOCAL_AUTOMATED` (mocked transport); `PENDING_LIVE_EXTERNAL_CREDENTIALS` (live Vision OCR) |
| **2. Dairy Measurement Config & CLR Units** | `POST /api/v1/dairies` caught and swallowed `upsertConfig` persistence errors and ignored invalid `measurementConfig` payloads, allowing silent fallback to defaults; `DairyMeasurementConfigService` swallowed non-domain tenant DB errors; `MeasurementPanel` hardcoded default bounds instead of active config bounds. Verified `MilkAnalyzerDriver.ts` parses analyzer `CLR=` / `C` directly in lactometer degrees (matching system unit semantics). | Upfront `DairyMeasurementConfigSchema` + `buildValidatedCandidate` validation in `POST /api/v1/dairies` (`400 INVALID_MEASUREMENT_CONFIG`); atomic v1 config insert inside dairy creation transaction; tenant sync only tolerates `TenantDatabaseUnavailableError` (explicit `500 MEASUREMENT_CONFIG_PERSISTENCE_FAILED` on real tenant DB failure); bound `MeasurementPanel` validation indicators to active `measurementConfig` min/max. | `services/backend/src/application/services/DairyMeasurementConfigService.ts`, `services/backend/src/presentation/routes/dairies.routes.ts`, `apps/dfarm-collection-app/src/components/workspace/MeasurementPanel.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **3A & 3B. Rate Calculation & Critical Degree Formula** | `TWO_AXIS_FORMULA` / `FORMULA` and `TOTAL_SOLIDS_FORMULA` in `@dfarm/shared-types` skipped the Degree term when `baseDegree` or `degreeFactor` was missing, silently grading milk using only FAT/SNF. | Required `fatFactor > 0`, valid `snfFactor` (when SNF active), and in `FAT_SNF_DEGREE` mode strictly required finite `degreeFactor > 0` (and finite `baseDegree` for two-axis/formula), returning `INVALID_FORMULA_DEFINITION` instead of silent partial calculation. | `packages/shared-types/src/pricing.ts` | `VERIFIED_LOCAL_AUTOMATED` |
| **3C. Offline/Online Historical Sync** | `sync.routes.ts` dropped `req.body.offlineAuthorizationToken` before calling `BulkCollectionSyncUseCase`; `BulkCollectionSyncUseCase` and `OfflineSessionAuthorizationService` did not enforce `shift` consistency; historical config lookup only checked version number rather than `measurementConfigId` first. | Forwarded `offlineAuthorizationToken` in `sync.routes.ts`; enforced `item.shift === session.shift` and `auth.shift === session.shift`; resolved historical `measurementConfigId` via `getConfigById` before version fallback so offline receipts preserve historical pricing & config without recalculation. | `services/backend/src/presentation/routes/sync.routes.ts`, `services/backend/src/application/use-cases/collections/BulkCollectionSyncUseCase.ts`, `services/backend/src/infrastructure/security/OfflineSessionAuthorizationService.ts`, `services/backend/src/application/services/DairyMeasurementConfigService.ts` | `VERIFIED_LOCAL_AUTOMATED` |
| **3D. Same-Day Morning/Evening Boundary & Stale Shift Closure UI** | `MilkIntakeUseCases` & `GetActiveShiftSessionUseCase` only rejected sessions with `businessDate < serverClock.businessDate`, allowing a same-day `MORNING` session to stay active after `EVENING` shift started (and Collection App had no quick close action for blocking stale sessions or sessionId closing). | Rejected same-day wrong-shift and future-date sessions (`409 STALE_OPEN_SESSION_CLOSURE_REQUIRED` / `409 FUTURE_SESSION_NOT_ACTIVE`); allowed closing by UUID `id` or `sessionCode`; propagated `err.details` in Collection App API client and added a direct **Close Previous Shift** action in `TransactionSummaryPanel` and `SessionManagement`. | `services/backend/src/application/use-cases/collections/MilkIntakeUseCases.ts`, `services/backend/src/application/use-cases/sessions/ShiftSessionUseCases.ts`, `apps/dfarm-collection-app/src/api/client.ts`, `apps/dfarm-collection-app/src/context/HardwareContext.tsx`, `apps/dfarm-collection-app/src/components/workspace/TransactionSummaryPanel.tsx`, `apps/dfarm-collection-app/src/pages/sessions/SessionManagement.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **4A/4B/4C/4H. Milk Credit, Feed Debit, Billing & P&L** | `FeedInventory` relied on per-request random key generation in `api/index.ts`; `POST /feed/sales` replay did not reject mismatched payloads on an existing `idempotencyKey`; `billing.service.ts` used `balance_after` ordering for opening balance and omitted `remaining_payable` & `payment_status` on `INSERT`/`UPDATE` of `monthly_bills`; `bills.routes.ts` omitted prior `opening_balance` in `closingBalancePaise`. Verified `saveAtomicIntake` & `buildDairyProfitLossReport` keep farmer payouts out of P&L costs and mark `PARTIAL` completeness. | Added stable `saleIdempotencyKey` state per sale intent in `FeedInventory`; added `409 IDEMPOTENCY_PAYLOAD_MISMATCH` guard on `/feed/sales` replay; aligned `billing.service.ts` opening balance to `SUM(CREDIT - DEBIT)` and explicitly persisted `remaining_payable` & `payment_status`; added `openingBalancePaise` in `bills.routes.ts`. | `services/backend/src/presentation/routes/feed.routes.ts`, `apps/dfarm-dairy-admin/src/pages/feed/FeedInventory.tsx`, `services/backend/src/modules/billing/billing.service.ts`, `services/backend/src/presentation/routes/bills.routes.ts` | `VERIFIED_LOCAL_AUTOMATED` |
| **4D. Single-Payment Idempotency** | `PaymentRegister` & `api.payments.recordPayment` sent no `idempotencyKey`; `POST /api/v1/payments` generated `PAYOUT-${crypto.randomUUID()}` per request and did not verify payload equality on replay. | Generated stable `paymentIntentKey` per payment intent in `PaymentRegister` (reused on timeout/retry, rotated on success/edit); enforced `IDEMPOTENCY_PAYLOAD_MISMATCH` (`409`) on conflicting replay; added composite `(organization_id, idempotency_key)` unique index in migration `060`. | `supabase/migrations/060_payment_bill_allocations_and_bank_export_statuses.sql`, `services/backend/src/presentation/routes/payments.routes.ts`, `apps/dfarm-dairy-admin/src/api/index.ts`, `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **4E. Multiple Open Bills Allocation** | Clicking **Pay Customer** set `payAmount` to sum of all bills while linking only `pc.openBills[0]?.id`; backend locked and updated only one `linkedBillId`, failing or leaving secondary open bills unpaid. | Added `payment_bill_allocations` table + `customer_payouts.bill_allocations` JSONB; accepted `billAllocations` on `POST /payments`, locked all target bills `FOR UPDATE` in sorted UUID order, verified each bill's remaining balance, and atomically updated every allocated bill inside `confirmPayoutInTransaction`; updated `PaymentRegister` modal with per-bill allocation inputs. | `supabase/migrations/060_...sql`, `services/backend/src/presentation/routes/payments.routes.ts`, `services/backend/src/modules/payments/payout.service.ts`, `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **4F. Single-Payment Maker-Checker Policy** | `POST /api/v1/payments` defaulted `confirmImmediate = true` and unconditionally set `approved_by = req.user.userId` with no role or multi-checker check; `payout.service.ts` let `DAIRY_ADMIN` self-approve even when other checkers existed. | Implemented `resolvePaymentCheckerCapability` checking active checkers (`otherCheckersCount`); blocked non-owner/junior roles and multi-checker `DAIRY_ADMIN` from `confirmImmediate = true` (`403 MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`), defaulting them to `SUBMITTED`; guarded `approvePayout` when `otherCheckersCount > 0`; added **Approve** / **Settle** controls & audit logs. | `services/backend/src/presentation/routes/payments.routes.ts`, `services/backend/src/modules/payments/payout.service.ts`, `apps/dfarm-dairy-admin/src/api/index.ts`, `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx` | `VERIFIED_LOCAL_AUTOMATED` |
| **4G. Union Bank Bulk File Export States** | `UnionBankSubmissionService` set `SUBMITTED_TO_BANK` and `customer_payouts.status = 'SUBMITTED'` on local file download; `BankFileService` set `'SUBMITTED'`; `PaymentRegister` showed `"Batch submitted to Union Bank"` on CSV download. | Added `FILE_READY` and `FILE_EXPORTED` states in migration `060`; updated `BULK_FILE_EXPORT`/`CAPS_PORTAL_EXPORT` to emit `FILE_READY` / `FILE_EXPORTED` (leaving payouts `APPROVED` until real bank submission); added explicit `POST /payments/batches/:batchId/mark-submitted` endpoint & UI confirmation button. | `supabase/migrations/060_...sql`, `services/backend/src/integrations/banking/union-bank/UnionBankSubmissionService.ts`, `services/backend/src/modules/payments/serializers/BankFileService.ts`, `services/backend/src/presentation/routes/payments.routes.ts`, `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx` | `VERIFIED_LOCAL_AUTOMATED` (file export & state machine); `PENDING_LIVE_EXTERNAL_CREDENTIALS` (live H2H API) |

---

## C. Dairy Admin Metrics HTTP 429 — Forensic Analysis & Fix

### Why `GET /api/v1/dairy-admin/metrics?businessDate=2026-12-06` Triggered 429 Against Render (`dfarm-backend.onrender.com` / `216.24.57.18:443`)

1. **Multi-query burst + React Query `retry: 3` amplification**:
   - Mounting `Dashboard` simultaneously issued **8 dashboard queries** (`getMetrics`, `getCentersMetrics`, `getCollectionsFeed`, `getSessions`, `getParticipation`, `dashboard.getSummary`, `reports.getCollectionTrends`, `staff.getCenters`) plus `Header` (`notifications`, `devices`), `Sidebar` (`customers/pending`), `AuthContext` (`/auth/me`), and `useDairyAdminRealtimeEvents` (`/dairy-admin/events/ticket`) = **12–13 concurrent requests per navigation/refresh**.
   - `App.tsx` `QueryClient` left React Query's default `retry: 3` enabled even on HTTP `429` and `401/403/404`, amplifying 429 responses into repeated retry waves.
   - When SSE was disconnected, `useDairyAdminRealtimeEvents` ran an extra `setInterval(..., 15000)` calling `invalidateQueries` on top of `Dashboard.tsx`'s own `refetchInterval: 15000`, double-polling the same endpoints.
2. **Backend single global IP bucket**:
   - `services/backend/src/app.ts` applied a single `rateLimiter` (`RATE_LIMIT_MAX_REQUESTS = 100` per `60000ms` window keyed solely by `req.ip`) across all `/api/v1/*` traffic without separating authenticated read telemetry from general/unauthenticated traffic, and without setting a `Retry-After` header in its JSON handler.

### Repairs Implemented

- **Backend (`rate-limit.ts`, `dairy-admin.routes.ts`)**:
  - Kept rate limiting strictly active (never disabled). Split authenticated read telemetry (`GET` with `Bearer` token on `/dairy-admin/*`, `/dashboard/summary`, `/reports/*`, `/notifications`, `/devices`, `/customers/pending`) onto `authenticatedTelemetryRateLimiter` keyed by `(organizationId, userId)` (limit `max(RATE_LIMIT_MAX_REQUESTS * 3, 300)` per window) while unauthenticated callers still hit the IP `rateLimiter`.
  - Added explicit `Retry-After` HTTP header + `details.retryAfterSeconds` to 429 responses (with `Retry-After` already exposed in `cors.ts`).
  - Added a 3-second tenant-and-filter-scoped in-memory response cache on `GET /api/v1/dairy-admin/metrics` after auth and center-scope checks to coalesce burst refreshes without weakening tenant isolation.
- **Frontend (`client.ts`, `App.tsx`, `useDairyAdminRealtimeEvents.ts`, `Dashboard.tsx`, `Header.tsx`, `Sidebar.tsx`)**:
  - Added identical in-flight `GET` request deduplication and `Retry-After` parsing on `ApiError` in `api/client.ts`.
  - Configured `QueryClient` (`App.tsx`) with `staleTime: 15000`, `refetchOnWindowFocus: false`, 0 retries on `400/401/403/404/409/422`, and max 1 bounded retry using `Retry-After + jitter` on `429`.
  - Removed the duplicate `15s` polling `setInterval` in `useDairyAdminRealtimeEvents` and added exponential backoff + `Retry-After` handling on SSE ticket 429s.
  - Widened idle background polling (`30s`/`60s`), automatically paused `refetchInterval` while `metricsError.status === 429`, and displayed an explicit HTTP `429` warning banner in `Dashboard.tsx` without fabricating fake or zeroed numbers.

---

## D. Build & Test Evidence (Executed After Final Edits)

1. **Shared Packages & Backend Build**:
   - Command: `npm run build:backend`
   - Result: Exit code `0` (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`).
2. **Backend Automated Test Suites (`node --test --test-concurrency=1`)**:
   - `audit-problems-1-to-4.test.mjs` — `5/5` passed (`0` failed, `0` skipped)
   - `feed-accounting-lifecycle.test.mjs` — `5/5` passed
   - `global-401-auth-regression.test.mjs` — `6/6` passed
   - `offline-sync-provisional-rfid-ledger.test.mjs` — `4` test blocks + `2` suites passed
   - `root-cause-fixes-regression.test.mjs` — `6/6` passed (covers P1, P2, P3, P4D/E/F/G, and Metrics 429 + `Retry-After`)
   - Total summary from sequential runner: **`27/27` tests passed, `0` failed, `0` skipped** (in ~78.9s on `pg-mem`).
3. **Dairy Admin Frontend Build & Vitest**:
   - Build: `npm run build --workspace=apps/dfarm-dairy-admin` (`tsc -b && vite build`) — Exit code `0`.
   - Tests: `npx vitest run` in `apps/dfarm-dairy-admin` — **`7/7` test files, `18/18` tests passed** (includes `metrics-429-and-payments.test.tsx`).
4. **Collection App Frontend Build & Vitest**:
   - Build: `npm run build --workspace=apps/dfarm-collection-app` (`tsc -b && vite build`) — Exit code `0`.
   - Tests: `npx vitest run` in `apps/dfarm-collection-app` — **`7/7` test files, `20/20` tests passed** (includes `stale-shift-closure.test.tsx`).

---

## E. Outstanding External / Production Environment Items

1. **Live Vision OCR Verification**: No `VISION_OCR_*` or `OPENAI_API_KEY` credentials exist in `services/backend/.env`. OCR upload validation, draft workflow, and response parsing were verified locally via mocked Vision transport; live provider calls remain pending credentials.
2. **Database Migration `060`**: `supabase/migrations/060_payment_bill_allocations_and_bank_export_statuses.sql` was verified locally on `pg-mem` and registered in `@dfarm/database` catalog (`packages/database/src/catalog.ts`), `PostgresPool.ts`, and `TenantDatabaseManager.ts`. It must be applied to live Supabase/PostgreSQL tenant databases before production rollout.
3. **Live Union Bank Host-to-Host Transmission & Reverse MIS**: File generation, SHA-256 hashing, `FILE_READY`/`FILE_EXPORTED` state separation, and explicit `mark-submitted` were verified locally; live bank UAT/production transmission remains pending bank environment connectivity/credentials.
4. **Physical Hardware / Production Render Traffic Verification**: Physical milk analyzer serial stream and live Render deployment telemetry checks should be smoke-verified post-deployment.

---

## F. Deployment Recommendation & Operator Guidance

### Recommended Staged Rollout

1. Review working tree diff (`git diff`) and apply `060_payment_bill_allocations_and_bank_export_statuses.sql` via the repository's database migration runner on staging/production tenant DBs.
2. Deploy updated `services/backend` (rate-limit split, metrics short cache, payment allocations & maker-checker policy, same-day shift boundary checks).
3. Build and deploy updated `apps/dfarm-dairy-admin` and `apps/dfarm-collection-app` bundles.

### Answer to Collection App Shift Questions

1. **Closing `SH-20261205-E-TEST`**: With this fix, whenever an open previous-date or opposite-shift session blocks the current shift, the Workspace banner and Shifts (`F3`) screen now show a direct **Close Previous Shift (`SH-20261205-E-TEST`)** button (calling `POST /api/v1/collections/sessions/:sessionCode/close`, which now also supports closing by session ID), allowing you to close it and immediately open today's shift (`MORNING • 2026-12-06`).
2. **Why selecting a date on "Open Shift Session" did not open the shift**: On the backend (`GetActiveShiftSessionUseCase` and `MilkIntakeUseCases`), an open session from an earlier business date (`2026-12-05 EVENING`) or an earlier shift on the same day blocks opening/recording into a new shift with `409 STALE_OPEN_SESSION_CLOSURE_REQUIRED` until that previous `OPEN` session is closed first, and in `SessionManagement.tsx` picking a different date refreshes session history rather than opening a shift automatically until you click **Open Shift** after closing any stale `OPEN` session.
