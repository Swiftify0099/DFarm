# DFarm — Category-Wise Milk Intake Measurement & Rate Chart Parity Fix Report

**Date:** 2026-12-24  
**Scope:** Shared Validation/Types (`@dfarm/shared-types`), Backend (`@dfarm/backend`), Collection PWA (`dfarm-collection-app`), Customer Mobile App — Staff Collection & Farmer History/Receipts (`dfarm-customer-app`), and build parity verification across `dfarm-dairy-admin`.

---

## 1. Initial Branch & Commit Baseline (Phase 0)

- **Repository:** `Swiftify0099/DFarm`
- **Initial Branch Observed:** `feat/ekomilk-calibration-keypad-ble` at commit `f715ce3063b30d9607a971b5ca7a86b72789a7c5`
- **Remote `origin/main` Commit Verified:** `f715ce3063b30d9607a971b5ca7a86b72789a7c5`
- **Isolated Branch Created:** `fix/category-aware-milk-measurement-parity` branched directly from `origin/main` (`f715ce3063b30d9607a971b5ca7a86b72789a7c5`) with a clean working tree.

---

## 2. Root Causes Identified

1. **Collection PWA derived a single global axes mode instead of resolving the selected category's active rate chart:**
   - `MeasurementPanel.tsx` and `HardwareContext.tsx` used `derivePricingAxesMode(measurementConfig)` and validated SNF/Degree required flags from global `snfUsedForRate` / `degreeUsedForRate` instead of resolving the active chart for `measurements.milkCategory` (`COW` vs `BUFFALO`).
   - Machine CLR readings could remain stale across ESP32 frames when `clr.status !== 'MEASURED'`.
   - `LocalCollectionDB.getRateChart` and `ratesApi.calculateRate` lacked strict eligibility filtering, allowing expired, deactivated, unapproved, or draft cached charts to remain selectable, and `ratesApi.downloadRateCharts` did not deactivate stale superseded charts.
2. **Collection PWA Settings & Validation false mismatches / missing split:**
   - `SettingsView.tsx` flagged any category chart whose `axesMode` differed from `effectiveAxesMode` (`chartAxes !== effectiveAxesMode`) as an error, even when compatible with global capture config (e.g., `BUFFALO = FAT_SNF` when global capture allows `FAT + SNF + Degree`).
   - `ConfigurationPanel.tsx` presented a single combined `effectiveAxesMode` rather than clearly separating Global Capture Configuration from Active Category Rate Charts (`COW` and `BUFFALO`).
3. **Customer Mobile Staff Collection (`MilkCollectionModuleView.tsx`) & Rate Charts (`RateChartsModuleView.tsx`):**
   - Header and requirement badges displayed global `effectiveAxesMode` and could select `APPROVED` (not yet `PUBLISHED`/`ACTIVE`), `DRAFT`, deactivated, or expired charts because `parseRateChartsPayload` in `useStaffModuleData.ts` defaulted `isActive ?? true` and lacked `lifecycleStatus`/`isApproved` strictness.
   - `activeRateChartsQuery` errors were previously swallowed, preventing explicit loading/failed-fetch/missing-chart/stale states.
   - When the active category chart required SNF or Degree (CLR) but global capture disabled it, fields could be hidden silently instead of rendering a prominent mismatch state (`Disabled in Global Config`) and blocking submission.
   - `RateChartsModuleView.tsx` Calculator used global `effectiveAxesMode` instead of the active chart for the selected category, and `useStaffRealtimeSync.ts` did not invalidate `['phase6-intake-active-charts']`, `['phase6-settings-measurement']`, or `['phase6-measurement-config']` on live config/chart updates.
4. **Farmer-Facing Collection History, Receipts & Export (`dfarm-customer-app`):**
   - `apps/dfarm-customer-app/src/utils/normalizers.ts` coerced null/absent `snfPercentage` to `0` and omitted `measurementUnit`, `rateChartVersion`, and `axesMode`, while `src/types/collection.ts` rejected `snfPercentage: null` (enforcing min `4.0`).
   - `src/app/(main)/collection.tsx` included unmeasured/null SNF rows as `0` in `avgSnf` averages and did not surface CLR alongside FAT/SNF in Dairy Book rows or List cards; `src/services/milk-diary-export.ts` printed `0` for absent SNF and had no `CLR` column.
5. **Backend Repositories, Pricing Service, Bulk Sync & Routes (`services/backend`):**
   - `PostgresRateChartRepository.getActiveRateChart` and `rate.service.ts` (`getActiveRateVersion`, `getSyncRateCharts`) could select un-activated `'APPROVED'`, `'REJECTED'`, or `'DEACTIVATED'` rows if `is_approved = TRUE` wasn't paired with `'PUBLISHED'`/`'ACTIVE'` lifecycle status checks, and `calculateAuthoritativeVersionRate` did not validate against full `DairyMeasurementConfigDTO` rules or block client `axesMode` tampering cleanly.
   - `BulkCollectionSyncUseCase.ts` invoked `validateMeasurementInputsAgainstConfig` without first resolving `preResolvedChartAxes` from the authoritative category chart/version.
   - `rate-charts.routes.ts` `POST /preview` lacked strict `resolveStaffCenterScope` (403 on cross-center), version category/center matching, and global/chart measurement compatibility validation.
   - `collections.routes.ts` `/intake` lacked `resolveStaffCenterScope` verification, and `PostgresCollectionTransactionRepository.ts` / `collections.routes.ts` returned transactions without joining `rate_chart_versions` for real `rateChartVersion` (defaulting to `1` / `'LITERS'`) or preserving nullable `snfPercentage`.

---

## 3. Exact Files Modified & Created

### Modified Source & Test Files (from `git status --short`)
- **Shared Contract (`packages/shared-types`)**
  - `packages/shared-types/src/measurement.ts`
- **Backend (`services/backend`)**
  - `services/backend/src/application/use-cases/collections/BulkCollectionSyncUseCase.ts`
  - `services/backend/src/application/use-cases/collections/MilkIntakeUseCases.ts`
  - `services/backend/src/domain/entities/MilkCollectionTransaction.ts`
  - `services/backend/src/infrastructure/repositories/PostgresCollectionTransactionRepository.ts`
  - `services/backend/src/infrastructure/repositories/PostgresRateChartRepository.ts`
  - `services/backend/src/modules/rates/rate.service.ts`
  - `services/backend/src/presentation/middleware/error-handler.ts`
  - `services/backend/src/presentation/routes/collections.routes.ts`
  - `services/backend/src/presentation/routes/rate-charts.routes.ts`
- **Collection PWA (`apps/dfarm-collection-app`)**
  - `apps/dfarm-collection-app/src/api/client.ts`
  - `apps/dfarm-collection-app/src/components/workspace/MeasurementPanel.tsx`
  - `apps/dfarm-collection-app/src/components/workspace/TransactionSummaryPanel.tsx`
  - `apps/dfarm-collection-app/src/context/HardwareContext.tsx`
  - `apps/dfarm-collection-app/src/pages/settings/ConfigurationPanel.tsx`
  - `apps/dfarm-collection-app/src/pages/settings/SettingsView.tsx`
  - `apps/dfarm-collection-app/src/services/local-storage.ts`
  - `apps/dfarm-collection-app/src/test/master-measurement-pricing-shift.test.tsx`
  - `apps/dfarm-collection-app/src/types/index.ts`
- **Customer Mobile (`apps/dfarm-customer-app`)**
  - `apps/dfarm-customer-app/src/app/(main)/collection.tsx`
  - `apps/dfarm-customer-app/src/app/(main)/index.tsx`
  - `apps/dfarm-customer-app/src/components/modules/BiometricsRfidSettingsModuleViews.tsx`
  - `apps/dfarm-customer-app/src/components/modules/MilkCollectionModuleView.tsx`
  - `apps/dfarm-customer-app/src/components/modules/RateChartsModuleView.tsx`
  - `apps/dfarm-customer-app/src/features/dashboard/useStaffModuleData.ts`
  - `apps/dfarm-customer-app/src/features/realtime/useStaffRealtimeSync.ts`
  - `apps/dfarm-customer-app/src/services/milk-diary-export.ts`
  - `apps/dfarm-customer-app/src/test/cross-app-collection-rate-parity.test.tsx`
  - `apps/dfarm-customer-app/src/types/collection.ts`
  - `apps/dfarm-customer-app/src/utils/normalizers.ts`

### Newly Created Test Files
- `apps/dfarm-collection-app/src/test/category-measurement-rate-parity.test.tsx`
- `services/backend/tests/category-measurement-rate-parity-e2e.test.mjs`

### Compiled Build Artifacts Updated in Workspace
- `packages/shared-types/dist/measurement.{d.ts,d.ts.map,js,js.map}`
- `services/backend/dist/...` (from `npm run build -w @dfarm/backend`)

---

## 4. Behaviour Before vs After

| Area | Behaviour Before | Behaviour After |
|---|---|---|
| **Category Switching (`COW` ↔ `BUFFALO`)** | Both apps leaned on a single global `effectiveAxesMode` / `pricingAxesMode`, causing CLR or SNF requirements to be shared or mislabeled across categories. | Switching category immediately resolves that category's active approved chart via `selectActiveRateChartForCategory` + `resolveCategoryMeasurementRequirements`. Old previews/errors are cleared and live inputs validate against the newly selected chart's axes. |
| **Draft / Expired / Un-activated Charts** | Cached/parsed charts with missing `isActive` or `'APPROVED'`-only status or expired `effectiveTo` could still surface in UI or local cache lookups. | `evaluateRateChartEligibility` rejects `isActive === false`, `isApproved === false`, non-published/active lifecycle statuses (`DRAFT`, `SUBMITTED`, `APPROVED` un-activated, `REJECTED`, `SUPERSEDED`, `ARCHIVED`, `DEACTIVATED`, `INACTIVE`, `CANCELLED`), future `effectiveFrom`, and expired `effectiveTo`. |
| **Center Overrides** | Fallback/selection logic across clients could fail to honor center-over-org precedence cleanly when mixed with version status. | Valid active center-specific chart overrides valid active organization-wide chart (selecting highest `versionNumber`). No fallback happens silently across invalid/mismatching rules unless permitted cleanly when no active center chart exists. |
| **Configuration Conflict (`degreeEnabled=false` + `FAT_SNF_DEGREE`)** | Degree input could silently disappear or preview could drop Degree. | Input remains visible with `Required by Chart • Disabled Globally` / read-only warning, prominent mismatch alert displays in both apps, rate preview fails closed, and collection submission is blocked until configuration is aligned. |
| **Settings Display & False Errors** | Single `effectiveAxesMode` badge; compatible charts flagged with `AXES MISMATCH` when different from fallback mode. | `ConfigurationPanel.tsx` splits **Global Capture Configuration** and **Active Category Rate Charts** (`COW` & `BUFFALO`). `SettingsView.tsx` uses `validateChartAxesAgainstMeasurementConfig` compatibility instead of strict string equality. |
| **Farmer History, Receipts & Export** | Null SNF coerced to `0` and averaged into `avgSnf`; `rateChartVersion` defaulted; CLR missing in list/book/export. | Nullable `snfPercentage` preserved (`'—'` displayed, excluded from weighted average), CLR displayed in Dairy Book rows, List cards, Modal receipts, and Printable HTML export, plus real `rateChartVersion`, `measurementUnit`, and `axesMode` mapped end-to-end. |

---

## 5. Global Capture vs Category Chart Rules

Two independent sources of truth are enforced via `@dfarm/shared-types/src/measurement.ts`:

1. **Global Measurement Configuration (`DairyMeasurementConfigDTO`):**
   - Authoritative for **capture availability** (`fatEnabled`, `snfEnabled`, `degreeEnabled`), **global mandatory flags** (`fatRequired`, `snfRequired`, `degreeRequired`), **capture min/max bounds** (`fatMin..degreeMax`), meaning/unit (`CLR_LACTOMETER_DEGREE`, `CLR`), and shift windows.
   - A globally required reading (e.g., `snfRequired = true`) stays required even on a `FAT_ONLY` rate chart.
2. **Category-Specific Active Approved Rate Chart (`RateChartCandidateMetadata`):**
   - Authoritative for per-category pricing `axesMode` (`FAT_ONLY` | `FAT_SNF` | `FAT_SNF_DEGREE`), `versionNumber`, `effectiveFrom`/`effectiveTo`, `centerId`, and active published status.
   - `FAT_SNF_DEGREE`: FAT, SNF, and CLR are all **Required** inputs (`Required for Rate`).
   - `FAT_SNF`: FAT and SNF are **Required for Rate**; CLR is **Optional / Info Only** if `degreeEnabled = true` and not `degreeRequired`.
   - `FAT_ONLY`: FAT is **Required for Rate**; SNF and CLR remain **Optional / Info Only** (or **Required (Global)** if `snfRequired` / `degreeRequired`).
   - **Fail-Closed Conflict Rule:** If a chart requires `SNF` or `CLR` while the global capture flag disables it (`snfEnabled = false` or `degreeEnabled = false`), `resolveCategoryMeasurementRequirements` flags an explicit compatibility error and blocks submission without mutating global config or dropping the axis.

---

## 6. API & Backend Changes

- **Schema Migrations:** **None.** No database schema migration files were added or altered.
- **`PostgresRateChartRepository.ts` & `rate.service.ts`:**
  - `getActiveRateChart`, `getActiveRateVersion`, and `getSyncRateCharts` strictly enforce `is_approved = TRUE` paired with active lifecycle status (`PUBLISHED`, `ACTIVE`, or legacy `NULL` excluding `DRAFT`, `SUBMITTED`, `APPROVED`, `REJECTED`, `SUPERSEDED`, `ARCHIVED`, `DEACTIVATED`, `INACTIVE`, `CANCELLED`) plus effective date bounds.
  - `calculateAuthoritativeVersionRate` validates inputs against full `DairyMeasurementConfigDTO` rules, rejects unapproved/rejected/draft/un-activated chart versions, and ignores/rejects client-submitted `axesMode` overrides.
- **`POST /api/v1/rate-charts/preview` (`rate-charts.routes.ts`):**
  - Enforces `resolveStaffCenterScope` (`403` on unauthorized cross-center access).
  - Validates explicit `versionId` category and center scope alignment, checks global vs chart compatibility (`configMismatch: true` diagnostic support when explicit `versionId` is previewed), and validates required readings via `validateMeasurementInputsAgainstConfig` while keeping grid lookup `[404/422]` behavior intact. Returns `rateChartId` and `calculationRule`.
- **`POST /api/v1/collections/intake` (`collections.routes.ts` & `MilkIntakeUseCases.ts`):**
  - Enforces `resolveStaffCenterScope` (`403 CROSS_CENTER_ACCESS_DENIED` on cross-center customer).
  - Resolves authoritative active chart and config server-side, passes `measurementUnit` and `axesMode`, and rejects incompatible configs or missing required readings.
- **`POST /api/v1/collections/sync/bulk` (`BulkCollectionSyncUseCase.ts`):**
  - Resolves `preResolvedChartAxes` from DB chart/version (`rateChartVersionId`, `rateChartVersion`, or active category chart) before invoking `validateMeasurementInputsAgainstConfig`, and persists real `measurementUnit` and `axesMode`.
- **Transaction Queries & Receipts (`PostgresCollectionTransactionRepository.ts` & `collections.routes.ts`):**
  - Added `LEFT JOIN rate_chart_versions rcv ON rcv.id = mc.rate_chart_version_id` across lookup/list/receipt queries so `rateChartVersion`, `measurementUnit`, nullable `snfPercentage`, `clrDensity`, and `axesMode` reflect the committed record accurately.
- **Error Handler (`error-handler.ts`):**
  - Emits top-level `code` alongside `error.code` in structured JSON responses for domain validation and rate-cell errors.

---

## 7. Tests Executed & Exact Observed Results

| Workspace / Suite | Command | Exact Result |
|---|---|---|
| **Backend E2E & Regression Suites** | `node --test` sequentially across 5 files (`category-measurement-rate-parity-e2e.test.mjs`, `master-measurement-ocr-shift-regression.test.mjs`, `offline-sync-provisional-rfid-ledger.test.mjs`, `shift-automation-ledger-feed.test.mjs`, `phase4-4-2-center-isolation.test.mjs`) | **Exit code `0` — All 5 suites passed (`22/22` tests, `0` failed, `0` skipped):**<br>- `category-measurement-rate-parity-e2e.test.mjs`: `2/2` passed<br>- `master-measurement-ocr-shift-regression.test.mjs`: `5/5` passed<br>- `offline-sync-provisional-rfid-ledger.test.mjs`: `4/4` passed<br>- `shift-automation-ledger-feed.test.mjs`: `3/3` passed<br>- `phase4-4-2-center-isolation.test.mjs`: `8/8` passed |
| **Collection PWA Vitest (`--no-file-parallelism`)** | `npm run test -w dfarm-collection-app -- --no-file-parallelism` | **Exit code `0` — `16/16` test files passed (`65/65` tests passed)**, including all 5 new tests in `category-measurement-rate-parity.test.tsx` (`Scenarios 1-17` & `ConfigurationPanel`), `master-measurement-pricing-shift.test.tsx` (`4/4`), `rate-axes-mismatch-settings.test.tsx` (`1/1`), `esp32-ble-ekomilk.test.tsx` (`8/8`), `audit-problems-1-to-4-kiosk.test.tsx` (`2/2`), `request-storm-regression.test.tsx` (`7/7`), and `pwa-sync-and-network.test.ts` (`3/3`). *(Note: Under default 16-worker parallel execution on Windows prior to `--no-file-parallelism`, 6 test files experienced CPU-contention `5000ms` test timeouts.)* |
| **Customer Mobile Jest** | `npm exec --workspace=apps/dfarm-customer-app -- jest` | **Exit code `0` — `32/32` test suites passed (`150/150` tests passed)**, including expanded `cross-app-collection-rate-parity.test.tsx`, `normalizers-and-auth.test.ts`, `phase4-5-module-shells-and-farmer-pass.test.tsx`, and `phase4-6-screens-formatting-security.test.tsx`. |

*(Pre-existing `origin/main` suites noted earlier during investigation as untouched and failing on pre-existing environment/fixture expectations: `services/backend/tests/rate-axes-mismatch-remediation.test.mjs` at line 169 and `services/backend/tests/category-aware-measurement-rate-ocr.test.mjs` at lines 336 & 447 due to missing `VISION_OCR_API_KEY` env secret / 404 vs 400 status assertion on missing rate cell.)*

---

## 8. Build Verification Results

- `npm run build -w @dfarm/shared-types`: **Exited with code `0`** (`tsc`)
- `npm run build -w @dfarm/shared-validation`: **Exited with code `0`** (`tsc`)
- `npm run build -w @dfarm/backend`: **Exited with code `0`** (`tsc`)
- `npm run build -w dfarm-collection-app`: **Exited with code `0`** (`tsc -b && vite build`, `✓ built in 2.58s`)
- `npm run typecheck -w dfarm-customer-app`: **Exited with code `0`** (`tsc --noEmit`)
- `npm run build -w dfarm-customer-app`: **Exited with code `0`** (`tsc --noEmit`)
- `npm run build -w dfarm-dairy-admin`: **Exited with code `0`** (`tsc -b && vite build`, `✓ built in 2.39s`)

---

## 9. Known Remaining Limitations

1. **Windows Vitest Parallel Worker Contention:** Running `npm run test -w dfarm-collection-app` without `--no-file-parallelism` spawns 16 workers concurrently on Windows, causing transient `5000ms` timeouts in heavy component suites (`request-storm-regression.test.tsx`, `esp32-ble-ekomilk.test.tsx`, etc.); sequential file execution (`--no-file-parallelism`) completes reliably (`65/65` passed). Also, pre-existing `pwa-sync-and-network.test.ts` contains a timing race in its `beforeEach` (`networkManager.setSimulatedOffline(false)` fires an unawaited probe before fetch mocks are installed).
2. **Pre-Existing `origin/main` Backend Test Expectations:** Untouched legacy tests `rate-axes-mismatch-remediation.test.mjs` (line 169) and `category-aware-measurement-rate-ocr.test.mjs` (lines 336, 447, including `VISION_OCR_API_KEY` requirement) were left untouched.
3. **Jest Worker Teardown Notice:** `dfarm-customer-app` Jest exited `0` (`150/150` passed) with React Native / SQLite open-handle warning (`A worker process has failed to exit gracefully`).
4. **Local Build Outputs:** Running TypeScript builds updated tracked `dist/` outputs under `packages/shared-types/dist/` and `services/backend/dist/`.

---

## 10. Offline Data & Stored Collection Records Preservation

- **No offline data was cleared or altered:** IndexedDB stores, SQLite offline stores, offline sync queues, provisional registrations, and stored collection transactions were neither cleared, deleted, nor renamed.
- **Historical Version Lookup Safety:** In `apps/dfarm-collection-app/src/services/local-storage.ts`, `markInactiveStaleRateCharts` marks superseded active flags rather than purging historical rate chart records, preserving `getRateChartByVersion` for offline receipt and history lookups.
- **Null-Preserving Migrationless Read Path:** Unmeasured `snfPercentage` values remain nullable cleanly without destructive backfills or synthetic `0` defaults.

---

## 11. Git Safety Confirmation

- **Isolated Branch:** `fix/category-aware-milk-measurement-parity` (branched cleanly from `origin/main` at `f715ce3063b30d9607a971b5ca7a86b72789a7c5`).
- **No commit, push, merge, rebase, cherry-pick, or deployment has been performed.** All changes remain uncommitted in the working tree for review.
