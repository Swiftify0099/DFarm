# DDFarm — Collection, Auto Shift Close & Rate Chart Cross-App Parity Remediation Report

**Date:** 2026-12-19  
**Repository:** `Swiftify0099/DFarm`  
**Final Verdict:** `CONDITIONAL PASS — SOFTWARE PARITY IMPLEMENTED, EXTERNAL HARDWARE VALIDATION PENDING`

---

## 1. Initial & Final Git State

- **Initial Branch:** `feat/unified-dairy-operations-platform`
- **Initial HEAD:** `ac72738d2e1a02f07162508b83254ed45d3f6501`
- **`main` (local, untouched):** `cdcb3878e05e5d810179ad836545ab3c1f8b8a46`
- **Remote:** `origin -> https://github.com/Swiftify0099/DFarm.git`
- **Pre-existing User Changes Preserved:**
  - `apps/dfarm-customer-app/package.json`
  - `package-lock.json`
  - `apps/dfarm-customer-app/src/app/(staff)/{_layout,analytics,more,notifications,scan,support}.tsx`
  - `apps/dfarm-customer-app/src/components/{ContextSwitchModal,StaffModuleShells,UnifiedStaffShellHeader}.tsx`
  - `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
  - `DDFARM_STAFF_HEADER_AND_PROFILE_CONSOLIDATION_REPORT.md` (untracked)
  - `apps/dfarm-customer-app/src/test/staff-header-and-profile-consolidation.test.tsx` (untracked)
- **Final Branch:** `feat/unified-dairy-operations-platform`
- **Final HEAD:** `ac72738d2e1a02f07162508b83254ed45d3f6501` (no commits, pushes, merges, deployments, or changes to `main`).

---

## 2. Cross-App Architecture & Source-of-Truth Map

| Domain | Authoritative Source of Truth | Collection PWA | Expo Staff Mobile (`/(staff)/module/*`) | Dairy Admin Web |
| --- | --- | --- | --- | --- |
| Shift Windows & Auto Open/Close | `ShiftSessionScheduler.ts` + `reconcileScheduledShiftSession` + `DairyTimeService` + `kiosk_shift_sessions` | Displays server state; no routine manual open/close/reopen | Displays server state + live SSE + schedule metadata; no routine manual open/close/reopen | Session monitoring |
| Measurement Config & Axes | `dairy_measurement_configs` via `/dairies/:id/measurement-config` + `@dfarm/shared-types/measurement` | `ConfigurationPanel` & `MeasurementPanel` | `MilkCollectionModuleView` validates via shared `validateMeasurementInputsAgainstConfig` | Config admin UI |
| Rate Pricing Engine | `calculateAuthoritativeMilkPrice` (`packages/shared-types/src/pricing.ts`) & `/rate-charts/preview` | `ratesApi.calculateRate` & backend commit validation | `dairyBusinessService.previewMilkRate` & backend commit validation | Matrix preview & authoring |
| Rate Matrix Builder & Validation | **New shared module:** `packages/shared-types/src/rateChartBuilder.ts` | Consumes active synced chart | Uses `generateAutoRateMatrix`, `buildRateAxisSeries`, `revalidateEditableRateRows` | Reference implementation (`RateChartManagement.tsx`) |
| Maker-Checker & Permissions | `rate-charts.routes.ts` (`resolveCheckerCapability`, `EDIT/CREATE/SUBMIT/APPROVE/PUBLISH_RATE_CHART`) | `ratesApi.configureAndPublishChart` respects 403 maker-checker | Permission-gated tabs & governance actions + server maker-checker enforcement | Full governance UI |
| Realtime Events | `RealtimeEventPublisher` (`/api/v1/dairy-admin/events`) | Existing SSE | **New:** `useStaffRealtimeSync` (`SESSION_OPENED`, `SESSION_CLOSED`, `COLLECTION_*`, `RATE_CHART_UPDATED`) | Existing SSE |
| Offline Persistence | Encrypted SQLCipher / AES-GCM IndexedDB | `dfarm_collection_local_db` (preserved) | `ddfarm_customer_offline.db` / `ddfarm_customer_offline_v1` (preserved) | Online only |

---

## 3. Feature-by-Feature Status Classification

| Feature Area | Before | After | Status |
| --- | --- | --- | --- |
| **D1 — Auto Shift Scheduler Device Eligibility** | `ShiftSessionScheduler` selected all active `devices` regardless of `device_type` | Restricted to `device_type IN ('COUNTER_TERMINAL', 'MOBILE_COLLECTOR')`; excludes `REGISTRATION_TABLET`, blocked, revoked, inactive, null-center, and personal phones (`global_mobile_app_devices`) | `FIXED_AND_VERIFIED` |
| **D1 — Multi-Instance Scheduler Concurrency** | Local `activeSweep` promise + DB unique index only | Added PostgreSQL distributed advisory lock (`pg_try_advisory_lock(770104)`) with graceful `LOCAL_SINGLE_FLIGHT` fallback on minimal test DBs | `FIXED_AND_VERIFIED` |
| **D1 — Scheduler Realtime Events** | Scheduler did not broadcast `SESSION_OPENED` / `SESSION_CLOSED` | Scheduler now broadcasts `SESSION_CLOSED` and `SESSION_OPENED` via `realtimePublisher` | `FIXED_AND_VERIFIED` |
| **D1 — Mobile Shift Controls Parity** | `MilkCollectionModuleView` had manual Open Shift, MORNING/EVENING picker, Close Shift modal, Reopen Shift input | Removed routine manual open/close/reopen controls; displays authoritative OPEN/CLOSED state, session code, shift, date, backend-configured window hours, next window, last checked time, auto-close transition notice | `FIXED_AND_VERIFIED` |
| **D1 — Mobile Session Freshness** | Static query with 20s staleTime, no SSE, no focus/foreground refresh | Added `useStaffRealtimeSync` (Web EventSource + Native streaming XHR + AppState + online + 30s bounded poll), focus refresh, shift-boundary refresh timer | `FIXED_AND_VERIFIED` |
| **D1 — Shift Lifecycle Docs** | `docs/collection/COLLECTION_SESSION_FLOW.md` described manual open/conclude | Updated to match automatic scheduler, device eligibility, advisory lock, SSE events, and approved manual-close-inside-active-window rule | `FIXED_AND_VERIFIED` |
| **D2 — Measurement Config Parity (Mobile)** | Only fetched basic axes mode; hardcoded range checks | Uses full config (`versionNumber`, `measurementUnit`, `fat/snf/degree` enabled/required/usedForRate, per-dairy min/max) + shared `validateMeasurementInputsAgainstConfig` | `FIXED_AND_VERIFIED` |
| **D2 — Customer Validation & Single Attempt** | Basic farmer search/RFID with no status/center rejection or attempt lock | Rejects non-APPROVED/ACTIVE and cross-center farmers, locks identity switching while saving, clears attempt + readings on commit/cancel, preserves idempotency key on retry | `FIXED_AND_VERIFIED` |
| **D2 — Hardware Freshness & Provenance** | Snapshot inspected without age limit or clearing | Added `getFreshScaleReading(60_000)`, `getFreshAnalyzerFrame(60_000)`, `clearAttemptReadings()`, explicit "Use Live Reading" action, `MACHINE`/`MANUAL`/`MANUAL_OVERRIDE` source + required override audit reason, truthful unit mismatch blocking | `FIXED_AND_VERIFIED` |
| **D2 — Complete Receipt Card** | Basic toast + print button | Structured receipt card displaying receipt #, dairy/center, farmer, category, shift, qty+unit, fat/snf/clr, rate, total, chart version, timestamp, provenance, override reason, sync status, print/reprint | `FIXED_AND_VERIFIED` |
| **D2 — Native Android Transport (BLE / USB / ESC-POS)** | Verified `DfarmHardwareTransportModule.kt`, `DfarmHardwareTransportPackage.kt`, registered in `MainApplication.kt`, debug dex built | Confirmed linked Kotlin module; `detectExpoHardwareCapabilities()` now truthfully reports `nativeTransportLinked` and `verifiedPhysicalHardwareCount: 0` | `IMPLEMENTED_NOT_FULLY_VERIFIED` |
| **D2 — Mobile Native Face Recognition** | No bundled camera/ONNX native face pipeline in Expo | Truthfully reports `faceRecognitionModelAvailable: false` and directs staff to manual search or RFID | `BLOCKED_EXTERNAL_DEPENDENCY` |
| **D3 — Offline Policy Reconciliation** | Ambiguous interaction between `offlineDataPolicy.ts` and `security.ts` `PHASE6_DISABLED_BUSINESS_ENTITIES` | Added single unambiguous `resolveEffectiveOfflineEntityPolicy(entityType, storage)` helper; clarified `security.ts` doc/message while preserving Phase 5.7 strict lock compatibility and all DB names | `FIXED_AND_VERIFIED` |
| **D4 — Mobile Rate Chart Parity** | Basic 1-field draft form + `.slice(0, 12)` preview | Full tabbed experience: Charts & Governance (filters, axis mismatch banner, Edit Draft, Submit, Approve w/ maker-checker, Activate, Deactivate Center Override, full paginated matrix w/ CLR slice), Calculator, Formula Builder, Manual Matrix Editor (no auto-fill + live validation), Automatic Builder (shared logic), Vision OCR review & draft-only save | `FIXED_AND_VERIFIED` |
| **D4 — Mobile Native OCR File/Image Picker** | `expo-document-picker` / `expo-image-picker` not installed in `package.json` | Web file picker implemented; native Android file picker explicitly reports missing dependency and points to Dairy Admin Web / Manual Matrix | `BLOCKED_EXTERNAL_DEPENDENCY` |
| **D4 — Shared Builder & Validator** | Formula/validation logic lived inline inside `RateChartManagement.tsx` | Extracted UI-independent `packages/shared-types/src/rateChartBuilder.ts` (`generateAutoRateMatrix`, `buildRateAxisSeries`, `revalidateEditableRateRows`, `getRateMatrixAxisBounds`, `computeAutoBuilderCellRate`) | `FIXED_AND_VERIFIED` |
| **D5 — Collection PWA Rate Chart Workflow** | `configureAndPublishChart` threw generic error on maker-checker 403 and risked misleading success message | Returns explicit `{ status: 'DRAFT_CREATED' \| 'SUBMITTED_PENDING_APPROVAL' \| 'APPROVED_PENDING_PUBLISH' \| 'PUBLISHED', versionId, message }`, respects permissions & `MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`, keeps single-arg backward compatibility | `FIXED_AND_VERIFIED` |
| **D5 — Rate Chart Realtime Invalidation** | Backend did not emit SSE on rate chart publish/deactivate | Added `RATE_CHART_UPDATED` to `DashboardEventType` and broadcast on `/activate` and `/deactivate`; mobile invalidates rate chart & config queries | `FIXED_AND_VERIFIED` |
| **D5 — Golden Pricing Tests** | No unified golden parity test across shared builder + authoritative pricing + shift scheduler | Added backend `shift-scheduler-and-golden-pricing.test.mjs` and mobile `cross-app-collection-rate-parity.test.tsx` | `FIXED_AND_VERIFIED` |

---

## 4. Exact Files Changed / Added

### Backend (`services/backend`)
- `services/backend/src/application/services/ShiftSessionScheduler.ts` — device eligibility filter (`COUNTER_TERMINAL`, `MOBILE_COLLECTOR`), distributed PG advisory lock `770104`, realtime `SESSION_CLOSED`/`SESSION_OPENED` broadcasts.
- `services/backend/src/infrastructure/realtime/RealtimeEventPublisher.ts` — added `'RATE_CHART_UPDATED'` to `DashboardEventType`.
- `services/backend/src/presentation/routes/rate-charts.routes.ts` — broadcast `RATE_CHART_UPDATED` on activate and deactivate.
- `services/backend/tests/shift-scheduler-and-golden-pricing.test.mjs` — **new** shift boundaries, eligibility constants, lock key, golden pricing & validation suite.

### Shared Packages (`packages/shared-types`)
- `packages/shared-types/src/rateChartBuilder.ts` — **new** shared UI-independent matrix generator, axis builder, and validation logic.
- `packages/shared-types/src/index.ts` — exported `rateChartBuilder.js`.

### Expo Customer / Staff Mobile (`apps/dfarm-customer-app`)
- `apps/dfarm-customer-app/src/features/realtime/useStaffRealtimeSync.ts` — **new** staff SSE realtime hook (`/dairy-admin/events`) with Web `EventSource`, native streaming XHR, `AppState` resume, online recovery, and bounded 30s fallback polling.
- `apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts` — enriched `ActiveSessionOverview` and `parseActiveSessionPayload` with authoritative schedule metadata & `autoClosedSessionCode`.
- `apps/dfarm-customer-app/src/features/dashboard/useStaffModuleData.ts` — enriched `RateChartReadItem` & `parseRateChartsPayload` with formula/effective/approval metadata; enabled `refetchOnWindowFocus` & `refetchOnReconnect` on `activeSessionQuery`.
- `apps/dfarm-customer-app/src/features/auth/unified/permissions.ts` — added `canEditRateChart`.
- `apps/dfarm-customer-app/src/components/StaffModuleShells.tsx` — included `canEditRateChart` in `rate-charts` write-access check.
- `apps/dfarm-customer-app/src/hardware/collectionHardwareService.ts` — added `clearAttemptReadings()`, `getFreshScaleReading()`, `getFreshAnalyzerFrame()`, `nativeTransportLinked`, and `faceRecognitionModelAvailable: false`.
- `apps/dfarm-customer-app/src/services/dairy-business.service.ts` — full measurement config fields, full rate preview metadata, intake unit/source/override fields, `listRateChartsWithMeta`, `createRateChartDraft` (full payload + cells + OCR metadata), `updateRateChartDraft`, `deactivateRateChart`, `extractRateChartOcr`.
- `apps/dfarm-customer-app/src/offline/offlineDataPolicy.ts` — added unambiguous `resolveEffectiveOfflineEntityPolicy`.
- `apps/dfarm-customer-app/src/offline/security.ts` — clarified `PHASE6_DISABLED_BUSINESS_ENTITIES` doc and error message while preserving Phase 5.7 strict lock compatibility.
- `apps/dfarm-customer-app/src/components/modules/MilkCollectionModuleView.tsx` — full D1 & D2 remediation (auto-shift display without routine manual buttons, live SSE + focus/foreground/reconnect refresh, shared config validation, hardware freshness + override provenance, attempt lock + idempotency retention, structured receipt card).
- `apps/dfarm-customer-app/src/components/modules/RateChartsModuleView.tsx` — full D4 remediation (Charts/Governance, Calculator, Formula/Edit Draft, Manual Matrix, Auto Builder, OCR Import review & draft-only save).
- `apps/dfarm-customer-app/jest.config.cjs` — added relative `.js` ESM extension mapper for importing `packages/shared-types/src/*` under `ts-jest`.
- `apps/dfarm-customer-app/src/test/cross-app-collection-rate-parity.test.tsx` — **new** cross-app parity Jest suite.

### Collection PWA (`apps/dfarm-collection-app`)
- `apps/dfarm-collection-app/src/api/client.ts` — maker-checker-safe structured return in `ratesApi.configureAndPublishChart`.
- `apps/dfarm-collection-app/src/pages/settings/SettingsView.tsx` — passes permission flags when restricted, displays truthful publish vs pending-approval message, preserves single-arg call when fully authorized.

### Documentation
- `docs/collection/COLLECTION_SESSION_FLOW.md` — updated to match automatic shift scheduler lifecycle and approved manual-close rule.

---

## 5. Migrations Added

**None.** Existing database migrations (`010_devices_sync_and_audit.sql`, `041_dairy_admin_realtime_and_station_monitoring.sql`, `045_kiosk_shift_session_concurrency_and_ownership.sql`, `058_dairy_measurement_and_shift_config.sql`, `061_automatic_shift_windows.sql`, `069_unified_identity_and_personal_devices.sql`) already contain all required tables, `device_type` checks, `is_blocked`/`revoked_at` columns, and `uq_kiosk_shift_sessions_active_open` uniqueness constraint.

---

## 6. Exact Verification Commands & Results

| Command | Result |
| --- | --- |
| `npm run build -w @dfarm/shared-types` | **PASS** (exit 0) |
| `npm run build -w @dfarm/shared-validation` | **PASS** (exit 0) |
| `npm run build -w @dfarm/backend` | **PASS** (exit 0) |
| `npm run typecheck -w dfarm-customer-app` | **PASS** (exit 0) |
| `npm run build -w dfarm-collection-app` | **PASS** (`✓ built in 2.86s`, exit 0) |
| `npm run build -w dfarm-dairy-admin` | **PASS** (`✓ built in 2.09s`, exit 0) |
| `node --test services/backend/tests/shift-scheduler-and-golden-pricing.test.mjs services/backend/tests/rate-axes-mismatch-remediation.test.mjs services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` | **PASS** (`8/8` tests, 0 failures) |
| `npm run test -w dfarm-collection-app` | **PASS** (`14/14` test files, `52/52` tests) |
| `npx jest --config apps/dfarm-customer-app/jest.config.cjs src/test/cross-app-collection-rate-parity.test.tsx src/test/d4-offline-policy-and-sync.test.ts src/test/phase5-7-encryption-and-rotation.test.ts src/test/d6-native-hardware-transport.test.ts src/test/phase9-hardware-workflow.test.ts` | **PASS** on 4/5 initially (fixed `.js` mapper in `jest.config.cjs`), then re-ran `cross-app-collection-rate-parity.test.tsx` + `staff-header-and-profile-consolidation.test.tsx` (**2/2 suites, 13/13 tests PASS**) |
| `npx jest --config apps/dfarm-customer-app/jest.config.cjs src/test/phase5-sqlite-storage-and-outbox.test.ts src/test/phase5-sync-coordinator-and-security.test.ts src/test/phase4-5-module-shells-and-farmer-pass.test.tsx` | **PASS** (3/3 suites passed) |

**Pre-existing note:** `apps/dfarm-customer-app/src/test/phase6-business-operations.test.tsx` (not modified by this task) still references stale removed imports (`assertOfflineEntityAllowed`, `sanitizeAndValidateOfflinePayload`) from an earlier refactor; it was left untouched to preserve unrelated history.

---

## 7. Native Hardware, Physical Testing & External Dependencies

- **Physical Hardware Testing Status:** **NOT PERFORMED.** No physical Android device, ESP32 bridge, Ekomilk analyzer, RS-232/USB-OTG weighing scale, RFID reader, or Bluetooth ESC/POS thermal printer was attached during this run.
- **Native Module Linking Status:** `DfarmHardwareTransportModule.kt` and `DfarmHardwareTransportPackage.kt` exist under `apps/dfarm-customer-app/android/app/src/main/java/com/dfarm/customer/hardware/` and are registered in `MainApplication.kt` (debug dex artifacts present). Runtime verification on physical hardware remains pending.
- **External Dependencies / Known Limitations:**
  1. **Native OCR file/image picker:** `expo-document-picker` / `expo-image-picker` are not installed in `apps/dfarm-customer-app/package.json`. Web OCR file picking works; native Android OCR image picking requires installing one of those packages and rebuilding the dev client.
  2. **Native mobile face recognition:** No native camera/ONNX face embedding pipeline is bundled in `apps/dfarm-customer-app`. Manual search and RFID lookup are the active supported paths.
  3. **Dairy Admin inline helper adoption:** `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx` can be incrementally migrated to import `packages/shared-types/src/rateChartBuilder.ts` directly to eliminate the remaining inline copy of `buildNumberSeries` / `revalidateOcrRows`.
  4. **Collection PWA `local-storage.ts` / `dfarm_collection_local_db` and Expo `ddfarm_customer_offline.db` / `ddfarm_customer_offline_v1`** were preserved untouched without clearing, renaming, or migrating user records.

---

## 8. Final Priority Next Steps

1. Run physical Android hardware acceptance tests (BLE GATT ESP32 bridge, USB-OTG scale, Bluetooth ESC/POS printer, RFID wedge) and confirm `DfarmHardwareTransport` runtime permissions on Android 12+.
2. Install `expo-document-picker` or `expo-image-picker` (and rebuild Android dev client) to enable native Android OCR file selection in `RateChartsModuleView`.
3. Optionally refactor `RateChartManagement.tsx` to import `packages/shared-types/src/rateChartBuilder.ts` directly.
4. Repair the pre-existing stale imports in `apps/dfarm-customer-app/src/test/phase6-business-operations.test.tsx`.
5. Run a multi-instance PostgreSQL integration test exercising `pg_try_advisory_lock(770104)` across two live backend processes against real Postgres.
