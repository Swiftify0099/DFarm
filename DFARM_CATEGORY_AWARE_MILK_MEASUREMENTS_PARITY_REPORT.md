# DFarm — Category-Aware Milk Measurements Parity Report

## 1. Exact Target Branch Name and Starting HEAD

- **Repository:** `Swiftify0099/DFarm`
- **Active Worktree:** `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init`
- **Target Branch Used:** `fix/category-aware-milk-measurement-parity`
- **Starting HEAD Commit:** `02a337b8b01b074970ba6ca72e77eae6ddbfe0f5`
- **Branch Safety Verification:** Prior to editing, neither `catagory-aware-milk-mesurements-praity` nor `category-aware-milk-measurements-parity` existed locally or remotely. Per owner confirmation (`1`), implementation proceeded in the dedicated existing worktree on `fix/category-aware-milk-measurement-parity` without touching `feat/dfarm-trilingual-localization`, overwriting other worktrees, committing, pushing, merging, or discarding work.

## 2. Reference Branch and Historical Findings

- **Reference Branch:** `fix/collection-measurement-rate-ocr`
- **Inspected Reference Commit:** `d45ce0aafecfa88b30b54f015ecf1b021ab25064` (`feat: implement collection app workspace components, hardware context, and backend sync APIs`)
- **Historical Findings:** That implementation introduced per-category rate charts and OCR improvements while continuing to compute a global `derivePricingAxesMode(measurementConfig)` across UI, shared types, Collection PWA client rate matching, and backend preview/intake/sync routes, resulting in cross-category conflicts (`RATE_AXES_CONFIG_MISMATCH`) whenever COW and BUFFALO charts legitimately used different pricing axes.

## 3. Original Root Cause

Global dairy measurement configuration (`dairy_measurement_configs`) was treated as the authority for pricing axes across all milk categories:

1. `derivePricingAxesMode(measurementConfig)` derived one global `PricingAxesMode` (`FAT_ONLY`, `FAT_SNF`, or `FAT_SNF_DEGREE`) from `fatUsedForRate`, `snfUsedForRate`, `degreeUsedForRate`, `snfEnabled`, and `degreeEnabled`.
2. Backend rate validation (`RateService`, `rate-charts.routes.ts`, `MilkIntakeUseCases.ts`), rate calculation (`FinancialPolicyResolutionService.ts` passing `axesModeOverride`), and frontend callers (`ratesApi.calculateRate`, `RateChartManagement.tsx`, `MilkCollectionModuleView.tsx`, `OfflineBusinessOperations.ts`) compared or overrode category charts with the global mode and rejected valid multi-category setups with `RATE_AXES_CONFIG_MISMATCH`.
3. Capture validation coupled `snfUsedForRate` and `degreeUsedForRate` to input requirement checks, forcing mandatory capture or discarding captured CLR Degree readings when global flags differed from the selected chart.

**Implemented Architecture Invariant:** Global Measurement Configuration controls only which readings may be captured and whether capture is optional or mandatory under capture policy. Each milk category's active approved Rate Chart independently and exclusively controls which readings are used for pricing (`FAT_ONLY`, `FAT_SNF`, `FAT_SNF_DEGREE`).

## 4. Global Measurement Capture Behavior

- **Fat % (Permanently Compulsory):** Enforced across shared types (`validateMeasurementConfigDefinition`), Zod schemas (`DairyMeasurementConfigSchema`, `DairyMeasurementConfigUpdateSchema`), Dairy Admin (`DairyProfile.tsx`), Super Admin onboarding/detail (`CreateDairyModal.tsx`, `DairyDetailPage.tsx`), Collection PWA (`MeasurementPanel.tsx`, `HardwareContext.tsx`), and backend persistence (`DairyMeasurementConfigService.ts`, `dairies.routes.ts`):
  - `fatEnabled = true`, `fatRequired = true`, and `fatUsedForRate = true` are locked ON in UI and rejected if disabled via API (`400`) or schema validation.
- **SNF % (Independent Capture Control):** Dairy Owner/Admin independently toggles `snfEnabled` and `snfRequired`. Disabling SNF hides the field in collection UIs and rejects captured SNF in Layer 1 capture validation (`DISALLOWED_MEASUREMENT_FIELD`).
- **Degree — CLR Lactometer (`CLR_LACTOMETER_DEGREE`, unit `CLR`):** Dairy Owner/Admin independently toggles `degreeEnabled` and `degreeRequired`.
  - When enabled: CLR can be captured and stored on transactions (`clrDensity`) even when the selected category chart (e.g., Buffalo `FAT_SNF` or `FAT_ONLY`) does not price on Degree.
  - When disabled: normal Degree capture is unavailable (`DISALLOWED_MEASUREMENT_FIELD`), while internal CLR used solely for SNF derivation (`snfSource: 'DERIVED'`, `allowInternalClrHelper: true`) remains permitted when `snfEnabled` is true (`clrDensity` stays `null` on Collection PWA transaction payloads when `degreeEnabled = false`, and pricing never uses Degree).

## 5. COW and BUFFALO Chart-Axis Authority

- Each category's active approved chart (`FAT_ONLY`, `FAT_SNF`, or `FAT_SNF_DEGREE`) exclusively governs pricing inputs:
  - `FAT_ONLY`: Fat only.
  - `FAT_SNF`: Fat + SNF.
  - `FAT_SNF_DEGREE`: Fat + SNF + CLR Degree.
- `COW` (`FAT_SNF_DEGREE`) and `BUFFALO` (`FAT_SNF` or `FAT_ONLY`) operate simultaneously under one shared dairy measurement capture configuration without generating cross-category mismatch errors or altering historical charts.
- Added `resolveRateChartAxesMode(chart)` in `packages/shared-types/src/measurement.ts`: resolves axes deterministically from explicit chart/version `axesMode` → `formulaDefinition` / formula factors → verified uniform matrix cells, returning `LEGACY_RATE_CHART_AXES_UNCONFIGURED` if unresolvable and **never** inferring axes from global measurement configuration.
- `calculateAuthoritativeMilkPrice` in `packages/shared-types/src/pricing.ts` resolves axes via `resolveRateChartAxesMode`, ignores deprecated `axesModeOverride`, and scopes bounds checks, adjustments, and returned pricing axes strictly to the chart's own `axesMode`.

## 6. Dairy Creation and Admin Configuration Changes

- **Super Admin Dairy Creation (`CreateDairyModal.tsx`, `DairyDetailPage.tsx`):**
  - Replaced global `Rate Matching` / preset `PricingAxesMode` selection with **Measurement Capture & Shift Configuration**.
  - Fat checkboxes (`Enabled (Compulsory)`, `Compulsory Capture`) are locked ON and disabled; SNF and Degree (CLR) have independent `Capture Enabled` and `Require Input` controls; deprecated compatibility flags (`snfUsedForRate`, `degreeUsedForRate`) remain synchronized only for legacy DB schema compatibility and do not control pricing axes.
- **Dairy Profile (`DairyProfile.tsx`) & Backend Config Routes (`dairies.routes.ts`, `DairyMeasurementConfigService.ts`):**
  - Fat is visibly locked ON and compulsory; global `Used for Rate` UI controls were removed; UI explains that each category's active approved rate chart defines pricing axes.
  - Organization-wide defaults and center-specific overrides remain isolated via versioned rows (`dairy_measurement_configs`).
  - `PUT /api/v1/dairies/:id/measurement-config` checks active approved category charts using `resolveRateChartAxesMode` and `validateChartAxesAgainstMeasurementConfig`, returning structured conflict diagnostics (`conflictingCharts` and backward-compatible `mismatchedCharts`) with `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` or `LEGACY_RATE_CHART_AXES_UNCONFIGURED` and `details` (`milkCategory`, `rateChartId`, `rateChartVersionId`, `rateChartVersion`, `organizationId`, `centerId`, `scope`, `requiredAxes`, `disabledField`).
- **Rate Chart Governance (`RateChartManagement.tsx`, `rate-charts.routes.ts`):**
  - Removed global-config `useEffect` hooks that overwrote `axesMode` / `autoAxesMode`; added independent `ocrTargetAxesMode` (`AUTO | FAT_ONLY | FAT_SNF | FAT_SNF_DEGREE`).
  - Publication (`POST /api/v1/rate-charts/:id/activate`) and `/preview` validate compatibility against global capture-enabled settings via Layer 2 validation: compatible multi-category combinations (e.g., COW `FAT_SNF_DEGREE` + BUFFALO `FAT_SNF` with global SNF+Degree ON, or BUFFALO `FAT_ONLY` with global SNF+Degree ON) publish cleanly; publishing a chart requiring a globally disabled field (e.g., `FAT_SNF_DEGREE` when global `degreeEnabled = false`) is rejected with `400 RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` and actionable details.

## 7. Shared Validation Changes

- **`packages/shared-types/src/measurement.ts`:**
  - Marked `fatUsedForRate`, `snfUsedForRate`, `degreeUsedForRate`, `pricingAxesMode`, and `derivePricingAxesMode` `@deprecated`.
  - Refactored single coupled validation into two independent layers:
    1. **Layer 1 (`validateMeasurementCaptureAgainstConfig`):** validates global capture policy only (`fatEnabled`/`fatRequired` mandatory, `snfEnabled`/`degreeEnabled` capture gates, independent `snfRequired`/`degreeRequired` capture flags, numeric/bound checks, CLR unit/meaning `CLR_LACTOMETER_DEGREE` / `CLR`, and internal CLR helper exception for derived SNF). Does **not** treat deprecated `*UsedForRate` flags as capture-mandatory rules.
    2. **Layer 2 (`validateCategoryPricingMeasurements` & `validateChartAxesAgainstMeasurementConfig`):** validates selected category's resolved chart axes against global capture availability (returning `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` with `conflictDetails` if required field is globally disabled) and validates pricing inputs strictly needed for `FAT_ONLY`, `FAT_SNF`, or `FAT_SNF_DEGREE` without substituting missing readings or leaking unused captured fields into pricing.
  - Updated `resolveCategoryMeasurementRequirements` and `validateMeasurementInputsAgainstConfig` to compose `resolveRateChartAxesMode`, Layer 1, and Layer 2.
- **`packages/shared-validation/src/index.ts`:**
  - Removed `.default('FAT_SNF')` from `RateMatrixSubmissionSchema.axesMode`.
  - Added `.superRefine` consistency checks to `DairyMeasurementConfigSchema` and added `DairyMeasurementConfigUpdateSchema` with optional shift-window and bound fields so partial updates preserve existing shift schedules.

## 8. Collection PWA and Expo Mobile App Behavior

- **Collection PWA (`apps/dfarm-collection-app`):**
  - `MeasurementPanel.tsx`: shows/hides SNF and Degree CLR capture inputs strictly according to global capture-enabled settings (never showing disabled cards, `Required by Chart • Disabled Globally`, disabled BLE channel tokens, or disabled-globally banners inside `Milk Intake Reading`); retains editable internal `CLR (SNF Helper)` display only when SNF derivation is active; removes global `pricingAxesMode` / `*UsedForRate` overrides.
  - `TransactionSummaryPanel.tsx` & `SaveTransactionButton.tsx`: resolves selected milk category's active chart axes immediately when switching `COW` ↔ `BUFFALO`, passes chart-scoped inputs to `ratesApi.calculateRate`, attaches `axesMode` on `localTxn` (`types/index.ts`), preserves `clrDensity` when `degreeEnabled = true` while excluding Degree from Buffalo `FAT_SNF` rate matching, keeps `clrDensity: null` when `degreeEnabled = false` and SNF was derived internally, and blocks incompatible submission fail-closed at save (`SaveTransactionButton.tsx` `role="alert"` lock notice).
  - `HardwareContext.tsx`: `validateMeasurementFields` separates global capture requiredness (`snfRequired`, `degreeRequired`) from active category chart requirements (`resolveCategoryMeasurementRequirements`).
  - `api/client.ts`: `ratesApi.calculateRate` uses `resolveRateChartAxesMode` and `validateChartAxesAgainstMeasurementConfig` (`RATE_CHART_REQUIRES_DISABLED_MEASUREMENT`); stops overwriting `pricingAxesMode` across category cache helpers.
  - `ConfigurationPanel.tsx` & `SettingsView.tsx`: updated diagnostics from global mismatch wording to category chart `CONFLICT` / `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT`.
- **Customer Expo App (`apps/dfarm-customer-app`):**
  - Updated `MilkCollectionModuleView.tsx` to hide globally disabled SNF/Degree inputs and disabled BLE channel tokens cleanly (removing `* (Disabled in Global Config)` inputs and `SNF Off` / `Degree (CLR) Off` capture summary clutter), stop duplicating conflict errors into `autoRateError`, derive category requirements and pricing axes from each category's active chart rather than global `pricingAxesMode` or `*UsedForRate`, and keep submission fail-closed when a category chart genuinely requires a globally disabled measurement.
  - Updated `BiometricsRfidSettingsModuleViews.tsx` (replaced deprecated `Fallback Policy Axes` with category chart authority description) and farmer screens `(main)/index.tsx` & `(main)/collection.tsx` (omitted uncaptured/disabled SNF and CLR pills/rows cleanly instead of showing `— (Not required)` / `— (Optional / Not captured)` / `SNF —`).
  - Updated `RateChartsModuleView.tsx`, `OfflineBusinessOperations.ts`, `dairy-business.service.ts`, `useStaffModuleData.ts`, and `api-client.ts` to surface `Conflict (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT)` in governance UI and fail closed with `LEGACY_RATE_CHART_AXES_UNCONFIGURED` if cached chart axes are missing/unresolvable.

## 9. Backend Authoritative Calculation Behavior

- **`services/backend/src/domain/entities/RateChart.ts` & `FinancialPolicyResolutionService.ts`:** added `resolveAxesMode()`, `requireResolvedAxesMode()`, and `centerScope`, removed silent `'FAT_SNF'` coercion in `toAuthoritativeChartInput()`, and stopped passing deprecated `axesModeOverride` to `calculateAuthoritativeMilkPrice`.
- **`services/backend/src/modules/rates/rate.service.ts`:** removed all `derivePricingAxesMode` fallbacks (`createRateChart`, `createRateChartVersion`, `updateMatrixCells`, `calculateRate`, `getSyncRateCharts`); `validateHistoricalRate` resolves chart axes via `rateChart.resolveAxesMode()`, runs Layer 1 + Layer 2 + `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT`, and removes global `RATE_AXES_CONFIG_MISMATCH`. Note: `RATE_CELL_NOT_FOUND` returns HTTP `404` (`FinancialPolicyResolutionService.ts`), while out-of-range fat/snf/degree bounds on a chart return HTTP `422` (`FAT_SNF_OUT_OF_BOUNDS`).
- **`services/backend/src/application/use-cases/collections/MilkIntakeUseCases.ts`:** preserves customer & shift-window checks (`409 SHIFT_CLOSED` before capture validation), runs Layer 1 (`validateMeasurementCaptureAgainstConfig`), resolves category chart (`rateChart.requireResolvedAxesMode()`), runs Layer 2 (`validateCategoryPricingMeasurements`), enforces `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` with `conflictDetails`, passes `pricingValidation.pricingInputs` (`snfPercentage`, `degreeValue`) to authoritative pricing without nullifying captured `clrDensity`, and persists chart/config version snapshots atomically.
- **`services/backend/src/presentation/middleware/error-handler.ts` & `domain/errors/index.ts`:** `DomainValidationError` accepts optional `details?: unknown`; `cleanErrorHandler` serializes `code` and `details` consistently at top level and under `error`.
- **`services/backend/src/presentation/routes/rate-charts.routes.ts` & `integrations/vision/VisionOcrProvider.ts`:** `/activate` and `/preview` use `resolveRateChartAxesMode`, Layer 1, and Layer 2 returning `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` + `details`; removed `derivePricingAxesMode` from OCR extraction.

## 10. Offline Synchronization Behavior

- **`GET/POST /api/v1/rates/sync` (`rate.routes.ts`, `rate.service.ts`):** delivers independent active approved COW and BUFFALO charts with their own `axesMode`, `versionId`, and `effectiveFrom`/`effectiveTo` alongside cached global `measurementConfig` (covered by ETag hashing without global config overriding chart axes).
- **Collection PWA Outbox (`sync-engine.ts`) & Expo SQLite (`OfflineBusinessOperations.ts`):** offline pricing calculates strictly from the selected category's cached chart axes and records chart `versionId` and `axesMode`.
- **Backend Sync Revalidation (`BulkCollectionSyncUseCase.ts`, `MobileOfflineSyncService.ts`, `rate.service.ts`):** revalidates offline items using Layer 1 capture validation (preserving internal CLR derivation exception) against historical capture configuration and revalidates pricing strictly against the pinned historical chart version (`rateChartVersionId` / `versionNumber`) and that chart version's real axes—ignoring untrusted client `axesMode` and never repricing previously committed historical transactions when newer chart versions are published.

## 11. Shift-Window Regression Verification

- `DairyMeasurementConfigUpdateSchema` and `DairyMeasurementConfigService.buildValidatedCandidate(..., existingConfig)` preserve existing morning/evening shift start and end hours across partial measurement configuration updates.
- `MilkIntakeUseCases.ts` resolves authoritative server time (`getAuthoritativeServerTimeContext`) and shift session windows before field capture validation so closed-window or stale-session requests continue returning `409 SHIFT_CLOSED` cleanly.
- Verified passing across `shift-scheduler-and-golden-pricing.test.mjs`, `master-measurement-ocr-shift-regression.test.mjs` (Test 4), `root-cause-fixes-regression.test.mjs` (P3), `audit-problems-1-to-4.test.mjs` (P9 `SHIFT_CLOSED` & DB timezone), `category-aware-measurement-parity-v2.test.mjs` (partial update shift schedule preservation), and `dfarm-collection-app` `stale-shift-closure.test.tsx`.

## 12. Database Migrations

- **No new SQL migrations were created or required.**
- Existing migration `058_dairy_measurement_and_shift_config.sql` columns (`pricing_axes_mode`, `fat_used_for_rate`, `snf_used_for_rate`, `degree_used_for_rate`, etc.) are preserved untouched for backward compatibility. Deprecated DB columns are populated conservatively for schema compatibility but hold no authority over chart selection, validation, or pricing calculation.

## 13. Exact Files Changed

### Source Files Modified
- [packages/shared-types/src/measurement.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-types/src/measurement.ts)
- [packages/shared-types/src/pricing.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-types/src/pricing.ts)
- [packages/shared-validation/src/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-validation/src/index.ts)
- [services/backend/src/application/services/DairyMeasurementConfigService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/DairyMeasurementConfigService.ts)
- [services/backend/src/application/services/MobileOfflineSyncService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/MobileOfflineSyncService.ts)
- [services/backend/src/application/use-cases/collections/BulkCollectionSyncUseCase.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/use-cases/collections/BulkCollectionSyncUseCase.ts)
- [services/backend/src/application/use-cases/collections/MilkIntakeUseCases.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/use-cases/collections/MilkIntakeUseCases.ts)
- [services/backend/src/domain/entities/RateChart.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/domain/entities/RateChart.ts)
- [services/backend/src/domain/errors/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/domain/errors/index.ts)
- [services/backend/src/domain/services/FinancialPolicyResolutionService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/domain/services/FinancialPolicyResolutionService.ts)
- [services/backend/src/integrations/vision/VisionOcrProvider.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/integrations/vision/VisionOcrProvider.ts)
- [services/backend/src/modules/rates/rate.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/rates/rate.service.ts)
- [services/backend/src/presentation/middleware/error-handler.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/error-handler.ts)
- [services/backend/src/presentation/routes/dairies.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairies.routes.ts)
- [services/backend/src/presentation/routes/rate-charts.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/rate-charts.routes.ts)
- [apps/dfarm-dairy-admin/src/api/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/index.ts)
- [apps/dfarm-dairy-admin/src/pages/profile/DairyProfile.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/pages/profile/DairyProfile.tsx)
- [apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx)
- [apps/dfarm-super-admin/src/features/dairies/CreateDairyModal.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dairies/CreateDairyModal.tsx)
- [apps/dfarm-super-admin/src/features/dairies/DairyDetailPage.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dairies/DairyDetailPage.tsx)
- [apps/dfarm-collection-app/src/api/client.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/api/client.ts)
- [apps/dfarm-collection-app/src/components/workspace/MeasurementPanel.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/components/workspace/MeasurementPanel.tsx)
- [apps/dfarm-collection-app/src/components/workspace/SaveTransactionButton.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/components/workspace/SaveTransactionButton.tsx)
- [apps/dfarm-collection-app/src/components/workspace/TransactionSummaryPanel.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/components/workspace/TransactionSummaryPanel.tsx)
- [apps/dfarm-collection-app/src/context/HardwareContext.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/context/HardwareContext.tsx)
- [apps/dfarm-collection-app/src/pages/settings/ConfigurationPanel.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/pages/settings/ConfigurationPanel.tsx)
- [apps/dfarm-collection-app/src/pages/settings/SettingsView.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/pages/settings/SettingsView.tsx)
- [apps/dfarm-collection-app/src/services/sync-engine.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/services/sync-engine.ts)
- [apps/dfarm-collection-app/src/types/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/types/index.ts)
- [apps/dfarm-customer-app/src/app/(main)/collection.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/collection.tsx)
- [apps/dfarm-customer-app/src/app/(main)/index.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/index.tsx)
- [apps/dfarm-customer-app/src/components/modules/BiometricsRfidSettingsModuleViews.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/modules/BiometricsRfidSettingsModuleViews.tsx)
- [apps/dfarm-customer-app/src/components/modules/MilkCollectionModuleView.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/modules/MilkCollectionModuleView.tsx)
- [apps/dfarm-customer-app/src/components/modules/RateChartsModuleView.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/modules/RateChartsModuleView.tsx)
- [apps/dfarm-customer-app/src/features/dashboard/useStaffModuleData.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useStaffModuleData.ts)
- [apps/dfarm-customer-app/src/offline/OfflineBusinessOperations.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/offline/OfflineBusinessOperations.ts)
- [apps/dfarm-customer-app/src/services/api-client.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/services/api-client.ts)
- [apps/dfarm-customer-app/src/services/dairy-business.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/services/dairy-business.service.ts)

### Compiled `dist/` Outputs Updated
- `packages/shared-types/dist/measurement.{d.ts,d.ts.map,js,js.map}`, `packages/shared-types/dist/pricing.{d.ts,d.ts.map,js,js.map}`
- `packages/shared-validation/dist/index.{d.ts,d.ts.map,js,js.map}`
- `services/backend/dist/...` (matching compiled artifacts for every modified backend `.ts` file above)

### Test & Documentation Files Modified / Created
- Modified existing tests:
  - [services/backend/tests/category-aware-measurement-rate-ocr.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/category-aware-measurement-rate-ocr.test.mjs)
  - [services/backend/tests/category-measurement-rate-parity-e2e.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/category-measurement-rate-parity-e2e.test.mjs)
  - [services/backend/tests/master-measurement-ocr-shift-regression.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/master-measurement-ocr-shift-regression.test.mjs)
  - [services/backend/tests/rate-axes-mismatch-remediation.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/rate-axes-mismatch-remediation.test.mjs)
  - [apps/dfarm-dairy-admin/src/test/master-measurement-ocr-admin.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/test/master-measurement-ocr-admin.test.tsx)
  - [apps/dfarm-dairy-admin/src/test/rate-axes-mismatch-remediation.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/test/rate-axes-mismatch-remediation.test.tsx)
  - [apps/dfarm-collection-app/src/test/category-measurement-rate-parity.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/test/category-measurement-rate-parity.test.tsx)
  - [apps/dfarm-collection-app/src/test/rate-axes-mismatch-settings.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/test/rate-axes-mismatch-settings.test.tsx)
  - [apps/dfarm-customer-app/src/test/cross-app-collection-rate-parity.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/cross-app-collection-rate-parity.test.tsx)
- Untracked / newly added parity test & report files:
  - [services/backend/tests/category-aware-measurement-parity-v2.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/category-aware-measurement-parity-v2.test.mjs)
  - [apps/dfarm-dairy-admin/src/test/category-aware-parity-ui.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/test/category-aware-parity-ui.test.tsx)
  - [apps/dfarm-super-admin/src/test/create-dairy-capture-config.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/test/create-dairy-capture-config.test.tsx)
  - [apps/dfarm-customer-app/src/test/mobile-category-measurement-parity.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/mobile-category-measurement-parity.test.tsx)
  - [apps/dfarm-customer-app/src/test/offline-parity-legacy-axes.test.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/offline-parity-legacy-axes.test.ts)
  - [DFARM_CATEGORY_AWARE_MILK_MEASUREMENTS_PARITY_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_CATEGORY_AWARE_MILK_MEASUREMENTS_PARITY_REPORT.md)

## 14. Tests and Build Results

All results below were observed strictly **after the final edits** to each package/app:

| Check / Suite | Command | Result | Details |
|---|---|---|---|
| Shared Types Build (`@dfarm/shared-types`) | `npm run build -w @dfarm/shared-types` | **PASSED** | `tsc` exit 0 |
| Shared Validation Build (`@dfarm/shared-validation`) | `npm run build -w @dfarm/shared-validation` | **PASSED** | `tsc` exit 0 |
| Backend Build (`@dfarm/backend`) | `npm run build -w @dfarm/backend` | **PASSED** | `tsc` exit 0 |
| Dairy Admin Build (`dfarm-dairy-admin`) | `npm run build -w dfarm-dairy-admin` | **PASSED** | `tsc -b && vite build` exit 0 |
| Super Admin Build (`dfarm-super-admin`) | `npm run build -w dfarm-super-admin` | **PASSED** | `tsc -b && vite build` exit 0 |
| Collection PWA Build (`dfarm-collection-app`) | `npm run build -w dfarm-collection-app` | **PASSED** | `tsc -b && vite build` exit 0 |
| Customer Expo Typecheck (`dfarm-customer-app`) | `npm run typecheck -w dfarm-customer-app` | **PASSED** | `tsc --noEmit` exit 0 |
| Backend Primary Parity, OCR, E2E & Shift Suites (7 suites) | `node --test services/backend/tests/category-aware-measurement-rate-ocr.test.mjs ...` (see list in Sec. 13) | **PASSED** | 7/7 suites, **22/22 tests passed**, 0 failed |
| Backend Deep Audit Suite (`audit-problems-1-to-4.test.mjs`) | `node --test services/backend/tests/audit-problems-1-to-4.test.mjs` | **FAILED** | **4/5 subtests passed** (P1/P2/P3/P9 incl. `409 SHIFT_CLOSED`); 1 pre-existing unrelated failure on P4 P&L (`GET /api/v1/reports/profit-loss` HTTP 500) |
| Dairy Admin Vitest (targeted 3 parity/OCR/remediation files) | `npm exec --workspace=dfarm-dairy-admin -- vitest run src/test/category-aware-parity-ui.test.tsx src/test/master-measurement-ocr-admin.test.tsx src/test/rate-axes-mismatch-remediation.test.tsx` | **PASSED** | 3/3 files, **5/5 tests passed** |
| Super Admin Vitest (full suite) | `npm exec --workspace=dfarm-super-admin -- vitest run` | **PASSED** | 3/3 files, **5/5 tests passed** |
| Collection PWA Vitest (full suite) | `npm test --workspace=dfarm-collection-app -- --no-file-parallelism` | **PASSED** | 16/16 files, **66/66 tests passed** |
| Customer Expo Jest (7 targeted parity/offline/farmer suites) | `npm exec --workspace=dfarm-customer-app -- jest src/test/mobile-category-measurement-parity.test.tsx src/test/cross-app-collection-rate-parity.test.tsx src/test/offline-parity-legacy-axes.test.ts src/test/d4-offline-policy-and-sync.test.ts src/test/phase6-business-operations.test.tsx src/test/phase4-5-module-shells-and-farmer-pass.test.tsx src/test/phase4-6-screens-formatting-security.test.tsx` | **PASSED** | 7/7 suites, **42/42 tests passed** |
| Remaining unrelated Dairy Admin / Expo unit suites & E2E browser Playwright | — | **NOT RUN** | Outside the modified parity scope |
| Physical Milk Analyzer Hardware Acceptance | — | **NOT RUN** | No physical analyzer hardware attached in workspace |

- **Legacy Symbol Cleanup Check (`git grep -n "derivePricingAxesMode\|RATE_AXES_CONFIG_MISMATCH" ...`):** `0` remaining occurrences of `RATE_AXES_CONFIG_MISMATCH`; `derivePricingAxesMode` exists only as `@deprecated` compatibility definition in `packages/shared-types/src/measurement.ts`, conservative deprecated-column population in `DairyMeasurementConfigService.ts`, and a backward-compatibility unit assertion in `category-aware-measurement-rate-ocr.test.mjs`.

## 15. Remaining Blockers

1. **Physical Analyzer Hardware Acceptance:** Serial/BLE hardware acceptance tests require connecting an actual physical milk analyzer; software driver tests and UI wiring were verified via unit/component tests.
2. **Pre-Existing Unrelated P4 P&L Endpoint (`audit-problems-1-to-4.test.mjs` Subtest 4):** `GET /api/v1/reports/profit-loss` returns HTTP `500` in the `pg-mem` audit test harness. This module was not modified by this task.

## 16. Manual Acceptance Steps

1. **Scenario A — COW (`FAT_SNF_DEGREE`):**
   - Enable Fat (locked ON), SNF (`ON`), and Degree (`ON`) in Dairy Profile → Measurement & Shifts.
   - Publish a COW GRID chart with `axesMode = 'FAT_SNF_DEGREE'`.
   - In Collection PWA / Expo App, select a COW farmer and enter Fat `5.5`, SNF `8.5`, Degree `27.9`: verify rate preview fails safely with `RATE_CELL_NOT_FOUND` (no global axes mismatch error). Enter an existing configured Degree slice (e.g. `28.0`) and confirm exact 3-axis rate & snapshot persistence.
2. **Scenario B — BUFFALO (`FAT_SNF`) Simultaneously:**
   - Under the **same** global config (Fat ON, SNF ON, Degree ON), publish a BUFFALO GRID chart with `axesMode = 'FAT_SNF'`.
   - Switch to a BUFFALO farmer in Collection PWA / Expo App and enter Fat `6.0`, SNF `8.5`, Degree `29.4`.
   - Confirm rate calculates using Fat + SNF only, Degree `29.4` is stored as a captured measurement (`clrDensity`) without changing the Buffalo rate or requiring Degree rate cells, and no mismatch error occurs.
3. **Scenario C — Degree Disabled Conflict:**
   - Disable global Degree (`OFF`) while COW `FAT_SNF_DEGREE` chart remains active.
   - Verify Dairy Admin Rate Chart Management surfaces the `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` conflict banner for COW only (not Buffalo), attempting to publish a new `FAT_SNF_DEGREE` chart is blocked, and COW collection is blocked safely without fabricating Degree readings or mutating the COW chart.
4. **Scenario D — Fat Invariant:**
   - Inspect Super Admin Create Dairy modal and Dairy Admin Profile tab: verify Fat checkboxes are visibly checked and disabled (`Locked ON` / `Compulsory`). Verify `PUT /api/v1/dairies/:id/measurement-config` with `fatEnabled: false` or `fatRequired: false` returns HTTP `400`.
5. **Scenario E — Organization vs Center Scope & Offline Parity:**
   - Save a center-specific measurement override on Center B (`snfEnabled: false, degreeEnabled: false` with a `FAT_ONLY` BUFFALO chart). Confirm Org-Wide defaults and Center A collections continue with SNF/Degree ON cleanly.
   - Take COW and BUFFALO collections offline using cached sync charts, verify local rates match each category's cached chart `axesMode`, reconnect, run `/api/v1/collections/sync/bulk`, publish newer v2 charts, and verify committed historical transactions retain their original rates and chart versions.
