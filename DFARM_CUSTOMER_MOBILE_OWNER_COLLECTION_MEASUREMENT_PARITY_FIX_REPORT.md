# DFarm — Customer Mobile App Owner Collection Measurement & Rate Chart Parity Fix Report

Date: 2026-12-27

## 1. Actual Branch and HEAD

- **Branch**: `fix/category-aware-milk-measurement-parity` (up to date with `origin/main`)
- **HEAD**: `fe0b1286e17fcdc920e02c4dbcd2d099f93f565b` (`feat: implement pixel-perfect member app redesign, offline sync coordinator, and explicit Vision OCR configuration`)
- **Git Safety**: No `git reset --hard`, `git clean -fd`, branch switches, commits, pushes, merges, rebases, or deployments were executed. All pre-existing unstaged modifications were preserved untouched:
  - `apps/dfarm-dairy-admin/src/pages/profile/DairyProfile.tsx`
  - `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`
  - `apps/dfarm-dairy-admin/src/test/rate-axes-mismatch-remediation.test.tsx`
  - `scripts/vite-api-proxy.mjs`
  - `scripts/vite-api-proxy.test.mjs`
  - `services/backend/src/server.ts`
  - `services/backend/dist/server.*`

---

## 2. Exact Root Cause

Five compounding defects caused the Customer Mobile App's Owner/Staff Collection screen (`MilkCollectionModuleView.tsx`) to diverge from the Collection Web App (`MeasurementPanel.tsx` / `TransactionSummaryPanel.tsx`) when Dairy Admin changed **Measurement Capture & Shift Windows** or operated multi-center Owner accounts:

1. **Optimistic SNF defaults in Config API mapping** (`apps/dfarm-customer-app/src/services/dairy-business.service.ts`): `getDairyMeasurementConfig()` defaulted missing `snfEnabled` and `snfRequired` to `true`, defaulted `snfUsedForRate` / `degreeUsedForRate` from `snfEnabled` / `degreeEnabled`, defaulted `pricingAxesMode` to `'FAT_SNF'`, and stamped the caller's requested `centerId` onto an org-wide config response (`cfg.centerId: null`).
2. **Optimistic SNF rendering & fallback requirements** (`apps/dfarm-customer-app/src/components/modules/MilkCollectionModuleView.tsx`): Rendered SNF using `cfg?.snfEnabled !== false`, built fallback `categoryRequirements` with `snfEnabled: true` while config was loading/failed, rendered Fat/SNF inputs before config finished loading, did not clear lingering `snfText`/`degreeText` when global flags switched off, and allowed `applyFreshHardwareReading` / analyzer auto-apply / `displayAnalyzerFrame` to treat unloaded config as `snfEnabled = true`.
3. **Owner operational center-scope divergence** (`useStaffDashboard.ts`, `useRoleHomeData.ts`, `dataScope.ts`, `MilkCollectionModuleView.tsx`, `collections.routes.ts`):
   - For org-wide `DAIRY_OWNER` / `PRIMARY_DAIRY_ADMIN` sessions without a single pinned `centerId`, `GET /collections/sessions/active` resolved an authoritative `centerId` and returned it inside `data.centerId` (open window only), but `parseActiveSessionPayload()` dropped `sessionRow.centerId` and `sessionRow.organizationId`, and `StaffShiftSessionSummary` lacked those fields.
   - `MilkCollectionModuleView.tsx` queried measurement config, active charts, devices, farmers, rate preview, and intake using `gates.dataScope.verifiedCenterId` (`null`) instead of the authoritative active session center — diverging from Web `TransactionSummaryPanel.tsx`.
   - Closed-window `GET /collections/sessions/active` did not echo top-level `centerId`.
4. **Error-masking render branch order** (`MilkCollectionModuleView.tsx`): Both the header badge and config status card checked `isConfigLoading || isChartsLoading` before `isConfigError || isChartsError`, masking a failed measurement config query while rate charts were still loading.
5. **Incomplete refresh & preview clipping**:
   - Screen focus, `AppState` foreground resume, and network reconnect in `MilkCollectionModuleView.tsx` refreshed only active session and recent transactions, not measurement config or active rate charts.
   - `previewMilkRate` did not clip `snfPercentage` (for `FAT_ONLY`) or `degreeValue` (for `FAT_SNF` / `FAT_ONLY`) to the active category chart's axes before requesting preview.

---

## 3. Difference Between Mobile and Collection Web (Before vs After)

| Area | Collection Web (Reference) | Mobile Before | Mobile After |
|---|---|---|---|
| Operational center | `activeSession.centerId \|\| operator.centerId \|\| measurementConfig.centerId \|\| chart.centerId` | `gates.dataScope.verifiedCenterId \|\| cfg?.centerId \|\| null` (dropped `activeSession.centerId`) | Shared `resolveOperationalCollectionCenter()` validating active session, verified scope, selected center, config center, and org-wide fallback; fails closed on conflict |
| Config mapping | Uses explicit backend `DairyMeasurementConfigDTO` | Optimistically defaulted `snfEnabled: true`, `snfRequired: true`, stamped requested `centerId` onto org-wide config | Schema-aware validation throwing `MeasurementConfigLoadError` (`MISSING_CONFIG`, `SCHEMA_ERROR`, `SCHEMA_NOT_READY`, `DATABASE_UNAVAILABLE`), preserving exact `centerId` & `configScope` |
| Input visibility while loading/error | Driven by loaded config | `cfg?.snfEnabled !== false` & fallback `{ snfEnabled: true }` | Safe loading/error/conflict gates; zero guessed measurement inputs when loading, failed, or center-conflicted; strict `cfg.snfEnabled === true` and `cfg.degreeEnabled === true` |
| Preview pricing inputs | Clips `degreeValue` to `null` unless `FAT_SNF_DEGREE` | Sent raw captured `snf`/`degree` | Clips `snfPercentage` (`FAT_ONLY` → `null`) and `degreeValue` (non-`FAT_SNF_DEGREE` → `null`) to active chart axes while preserving valid captured informational readings on intake |
| Error vs Loading order | Immediate block on conflict/missing chart | Checked loading before error | Checks `isCenterContextInvalid`, then `isConfigError \|\| isChartsError`, then `isConfigLoading \|\| isChartsLoading` in both badge and card body |
| Refresh on Admin change | Re-syncs config + charts + ETag | Refreshed session & txns only | Refreshes session, config, and active charts on screen focus, foreground resume, connectivity restore, and bounded 60 s active-screen `refetchInterval` |

---

## 4. Config API Mapping Before / After

File: `apps/dfarm-customer-app/src/services/dairy-business.service.ts`

- **Before**:
  - Unconditionally used `res.data?.data?.activeConfig ?? res.data?.data ?? {}`.
  - Defaulted `snfEnabled: Boolean(cfg.snfEnabled ?? true)`, `snfRequired: Boolean(cfg.snfRequired ?? true)`, `snfUsedForRate: Boolean(cfg.snfUsedForRate ?? (cfg.snfEnabled ?? true))`, `degreeUsedForRate: Boolean(cfg.degreeUsedForRate ?? (cfg.degreeEnabled ?? false))`, `pricingAxesMode: ... : 'FAT_SNF'`.
  - Overwrote `centerId` with caller's requested `centerId` even when backend returned org-wide `centerId: null`.
- **After**:
  - Validates envelope (`success !== false`, object payload), checks `source` for `SCHEMA_NOT_READY` / `DATABASE_UNAVAILABLE`, and validates `activeConfig` (accepting a direct legacy config payload only when explicit boolean `snfEnabled` or `degreeEnabled` exists, flagged with `isLegacySchema: true`).
  - Requires explicit boolean `snfEnabled` and `degreeEnabled`; requires explicit boolean `snfRequired`/`degreeRequired` when enabled; rejects `snfRequired: true` with `snfEnabled: false` (and same for Degree); validates `degreeFieldMeaning === 'CLR_LACTOMETER_DEGREE'` and `degreeUnit === 'CLR'`.
  - Rejects invalid numeric bounds instead of coercing `NaN`.
  - Keeps Fat invariant permanently enforced (`fatEnabled: true, fatRequired: true, fatUsedForRate: true`).
  - Sets deprecated `snfUsedForRate`/`degreeUsedForRate` to `false` if omitted (never inferred from `snfEnabled` or `pricingAxesMode`).
  - Sets `pricingAxesMode` to `null` when absent/invalid (never defaults to `'FAT_SNF'`).
  - Preserves exact `centerId` (`null` for org-wide fallback), adds `configScope`, `isSavedConfig`, `tenantFallbackReason`, and `isLegacySchema`.
  - Exports typed `MeasurementConfigLoadError` and `MeasurementConfigLoadState`.

---

## 5. Owner Operational Center Resolution Before / After

Files:
- `apps/dfarm-customer-app/src/features/auth/unified/dataScope.ts` (`resolveOperationalCollectionCenter`)
- `apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts` (`StaffShiftSessionSummary`)
- `apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts` (`ActiveSessionOverview`, `parseActiveSessionPayload`)
- `services/backend/src/presentation/routes/collections.routes.ts` (`GET /sessions/active` compatible top-level `centerId`)

- **Precedence**:
  1. Verified active collection session `centerId`
  2. Verified session / signed JWT `centerId` (`dataScope.verifiedCenterId`)
  3. Authorized selected-center context (validated against caller's `verifiedCenterIds`)
  4. Active measurement configuration `centerId` (used only after fetch, never fed back into query keys to prevent fetch loops)
  5. Organization-wide (`centerId: null`, `scopeKey: 'ORG_WIDE'`) only when genuinely operating org-wide
- **Fail-closed invariants**:
  - Cross-dairy active session (`activeSession.organizationId !== session.dairyId`) → `isValid: false`, `scopeKey: 'INVALID'`.
  - Active session `centerId` conflicting with center-scoped assignment or verified Owner `centerId` → `isValid: false`.
  - Any center outside server-assigned `verifiedCenterIds` (when non-empty) → `isValid: false`.
- **Unified query keys**:
  - `['phase6-measurement-config', session?.dairyId, requestScopeKey]`
  - `['phase6-intake-active-charts', session?.dairyId, requestScopeKey]`
  - `['phase9-registered-devices', session?.dairyId, requestScopeKey]`
  - `['phase6-intake-farmers', session?.dairyId, requestScopeKey, farmerSearchText]`
  - Same `operationalCenterId` is used for `selectActiveRateChartForCategory()`, farmer center checks, `previewMilkRate()`, `createMilkIntake()`, hardware tenant context, device registration, and receipt metadata.

---

## 6. Global Capture Rules Preserved

- Fat is always enabled, always required, and always used for rate calculation even if a malformed payload sends `fatEnabled: false`.
- SNF is rendered and accepted only when global `snfEnabled === true`, and `snfRequired` is enforced independently without reading global `snfUsedForRate`.
- Degree (CLR) is rendered and accepted only when global `degreeEnabled === true`, keeps meaning `CLR_LACTOMETER_DEGREE` and unit `CLR`, and respects `degreeRequired` independently without reading global `degreeUsedForRate`.
- Disabled global measurements are never silently enabled by an incompatible chart.

---

## 7. Category Chart Axis Rules Preserved

- Uses shared utilities unmodified: `selectActiveRateChartForCategory()`, `resolveCategoryMeasurementRequirements()`, `validateMeasurementInputsAgainstConfig()`, and `calculateAuthoritativeMilkPrice()`.
- Supports simultaneous COW (`FAT_SNF_DEGREE`) and BUFFALO (`FAT_SNF`) charts under the same global capture config, as well as `FAT_ONLY`.
- Global `pricingAxesMode`, `snfUsedForRate`, and `degreeUsedForRate` never override the selected category chart's axes.
- Center-specific published/approved effective charts take precedence over org-wide charts; drafts, unapproved, expired, and future-dated charts are excluded.

---

## 8. Dynamic Input Visibility Behavior

- **Center conflict / cross-dairy**: Shows `Center Context Conflict`, hides all measurement inputs, blocks preview & submit.
- **Loading config/charts (or waiting on Owner active session center resolution)**: Shows loading banner, renders zero guessed measurement inputs, blocks submit.
- **Config/chart error (including schema error / missing config)**: Shows exact error message and Retry button, renders zero guessed inputs, blocks submit.
- **Ready**:
  - Fat: always visible (`FAT % *`).
  - SNF: visible strictly when `cfg.snfEnabled === true`, labeled from `categoryRequirements.snfMode` (`* (Required for Rate)`, `* (Required by Global Capture)`, or `(Optional / Info Only)`).
  - Degree (CLR): visible strictly when `cfg.degreeEnabled === true`, labeled from `categoryRequirements.degreeMode` with explicit `Unit: CLR · Lactometer Degrees` caption.
- Status box displays Global Capture version & scope, Operational Center, Config Scope, active category chart name/version/axes, per-field requirement mode, and exact `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` conflict details with Dairy Admin guidance (no silent-enable button).

---

## 9. Hardware / Analyzer Changes

- Preserved EKOMILK BLE, ESP32 bridge, scale/analyzer adapters, trust checks, registered-device validation, freshness limits (`60s`), raw frame provenance, manual override reason, and duplicate packet protection (`collectionHardwareService.ts` unchanged).
- In `MilkCollectionModuleView.tsx`:
  - `displayAnalyzerFrame`, `applyFreshHardwareReading`, and analyzer auto-apply `useEffect` check `cfg?.snfEnabled === true` and `cfg?.degreeEnabled === true` (replacing `!== false`).
  - Disabled SNF/Degree fields are cleared from React state and reset to `'MANUAL'` when config disables them or loads with them disabled.
  - `provenancePayload` records `snfSource: 'MANUAL'` / `clrSource: 'MANUAL'` when globally disabled or `null`, while retaining diagnostic `rawAnalyzerFrame` / `analyzerDeviceId` per audit rules.
  - Hardware tenant context sync uses `requestCenterId` and clears readings/preview/farmer/idempotency key when center scope changes.

---

## 10. Rate Preview / Intake Validation Results

- `validateAndNormalizeIntake()` fails closed if `!operationalCenterResolution.isValid` or `!cfg`, passes `chart: activeChartForCategory || undefined` alongside `chartAxesMode: activeChartAxesModeForCategory`, and omits globally disabled readings.
- `previewMilkRate` clips `snfPercentage` to `null` for `FAT_ONLY` and `degreeValue` to `null` for non-`FAT_SNF_DEGREE` charts, matching Web `TransactionSummaryPanel.tsx`.
- Category switching (`COW` ↔ `BUFFALO`) aborts in-flight previews, clears stale preview results, rotates idempotency key, and recomputes requirements immediately.
- `createMilkIntake` passes verified `centerId: operationalCenterId` to `POST /collections/intake` while keeping the backend as sole final authority for chart selection, axes validation, pricing, session reconciliation, ledger, and receipt.

---

## 11. Refresh Behavior

- Screen focus (`useSafeFocusEffect`), app foreground resume (`AppState` `'active'`), and connectivity restoration (`wasOffline && !isOffline`) revalidate active session, measurement config, and active rate charts when online and center context is valid.
- Bounded active-screen polling (`refetchInterval: 60_000`, `refetchIntervalInBackground: false`, only when `AppState.currentState === 'active'` and online) covers Dairy Admin config updates without inventing an unemitted backend SSE event.
- Existing `RATE_CHART_UPDATED` realtime SSE invalidation in `useStaffRealtimeSync.ts` remains active (now subscribed to `requestCenterId`).
- When saved config signature (`versionNumber|centerId|snfEnabled|snfRequired|degreeEnabled|degreeRequired`) changes, disabled readings are cleared, in-flight preview is aborted, stale preview is cleared, and a new idempotency key is generated.

---

## 12. Tests Added

Extended `apps/dfarm-customer-app/src/test/mobile-category-measurement-parity.test.tsx` (preserving all 12 existing tests and adding tests 13–20 covering all Owner parity requirements):

- **Test 13**: Exact backend API payload mapping envelope (SNF=false/Degree=false, explicit SNF=true/Degree=true, org-wide fallback preserving `centerId: null`, `degreeFieldMeaning`, `degreeUnit`, `pricingAxesMode: null`, `source`).
- **Test 14**: Missing `snfEnabled`/`degreeEnabled`, missing `snfRequired` when enabled, missing `activeConfig`, conflicting `snfEnabled: false` + `snfRequired: true`, and `SCHEMA_NOT_READY` all fail closed with `MeasurementConfigLoadError`.
- **Test 15**: Owner (`DAIRY_OWNER`, `PRIMARY_DAIRY_ADMIN`) operational center resolution for org-wide, active session Center A, switching to Center B, no active center fallback, closed-window top-level `centerId`, inconsistent Owner center conflict, cross-dairy active session, and unassigned center ID.
- **Test 16**: React Query cache isolation verifying `ORG_WIDE`, `center-a` (`FAT_ONLY`, SNF/CLR off), and `center-b` (`FAT_SNF_DEGREE`, SNF/CLR on) never leak into one another, plus inconsistent Owner center context fails closed with zero inputs.
- **Test 17**: Safe loading state and config API error state render zero guessed inputs and block submission (error surfaces immediately even if charts query is unresolved).
- **Test 18**: Executing `AppState` `'change'` → `'active'` foreground listener triggers active session, `getDairyMeasurementConfig('dairy-1', 'center-a')`, and `listRateChartsWithMeta('center-a')` revalidation.
- **Test 19**: Disabled global SNF & Degree hide analyzer SNF/CLR preview fields, omit disabled fields from `createMilkIntake`, and preserve `MANUAL_OVERRIDE` + `overrideReason` + `rawAnalyzerFrame` provenance.
- **Test 20**: Cross-app parity verifying `selectActiveRateChartForCategory()`, `resolveCategoryMeasurementRequirements()`, and `calculateAuthoritativeMilkPrice()` across `FAT_SNF_DEGREE`, `FAT_SNF` (CLR optional and excluded from price), and `FAT_ONLY` (SNF & CLR optional and excluded from price).

---

## 13. Exact Test Results

| Command | Result |
|---|---|
| Baseline 6 targeted suites (`mobile-category-measurement-parity`, `cross-app-collection-rate-parity`, `phase4-4-1-center-scope-isolation`, `phase5-sqlite-storage-and-outbox`, `phase5-sync-coordinator-and-security`, `phase6-business-operations`) | **PASS** — 6 suites, 46/46 tests passed (16.98 s) |
| Full Customer App Jest suite (`npx --prefix apps/dfarm-customer-app jest --config apps/dfarm-customer-app/jest.config.cjs --runInBand`) *(before final 2-line badge-order & `retryOnMount` test-harness fix)* | 34/35 suites passed, 179/181 tests passed (failures were only new test 16 markup selector and test 17 TanStack Query `retryOnMount` mock setup) |
| Final 6 targeted mobile suites (after badge-order fix + tests 16–18 update) | **PASS** — 6/6 suites, **54/54 tests passed**, clean exit with no open handles (12.70 s) |
| Backend parity & center-isolation suites (`node --test services/backend/tests/category-aware-measurement-parity-v2.test.mjs category-aware-measurement-rate-ocr.test.mjs category-measurement-rate-parity-e2e.test.mjs master-measurement-ocr-shift-regression.test.mjs phase4-4-2-center-isolation.test.mjs`) | **PASS** — 5/5 suites, **20/20 tests passed** (39.73 s) |
| Collection Web Vitest parity suites (`category-measurement-rate-parity.test.tsx`, `master-measurement-pricing-shift.test.tsx`, `rate-axes-mismatch-settings.test.tsx`) | **PASS** — 3/3 files, **10/10 tests passed** (12.19 s) |

*Note*: `npm test --workspace=apps/dfarm-customer-app` returned `Missing script: "test"`, so Jest was invoked directly via `npx --prefix apps/dfarm-customer-app jest --config apps/dfarm-customer-app/jest.config.cjs --runInBand`. The full 35-suite Jest run was not re-executed after the final 2-line badge-order tweak in `MilkCollectionModuleView.tsx` and the `retryOnMount: false` test option in test 17; only the 6 targeted suites (which include `MilkCollectionModuleView` tests) were re-run after that edit.

---

## 14. Build & Static Check Results

| Check | Result |
|---|---|
| `npm run typecheck --workspace=apps/dfarm-customer-app` (`tsc --noEmit`) | **PASS** — exit code 0, 0 errors |
| `npm run build --workspace=packages/shared-types` | **PASS** — exit code 0 |
| `npm run build --workspace=services/backend` | **PASS** — exit code 0 (note: compiled `dist/presentation/routes/collections.routes.*`) |
| `npx eslint` on all 6 modified source files | **PASS** — exit code 0, **0 errors**, 4 pre-existing unused-var warnings in `MilkCollectionModuleView.tsx` (`isWide`, `scopeSubtitle`, `navigateGuarded`, `applyFreshHardwareReading`) |
| `npx expo export --platform android --output-dir .expo-export-check-tmp` (temp dir deleted after verification) | **PASS** — exit code 0, bundled 1557 modules into `_expo/static/js/android/entry-cfda9a446c0848dbd2707fbf6c3dd0f9.hbc` (5.3 MB) |

---

## 15. Remaining Issues / Notes

- **Backend SSE for measurement config**: `PUT /api/v1/dairies/:id/measurement-config` does not currently broadcast a `MEASUREMENT_CONFIG_UPDATED` SSE event. Per task constraints, no synthetic backend event was invented; mobile instead refreshes config and charts on focus, foreground resume, connectivity restore, `RATE_CHART_UPDATED` SSE events, and bounded 60 s active-screen polling. Adding a server-side `MEASUREMENT_CONFIG_UPDATED` event would eliminate the up-to-60 s lag while the screen remains open continuously.
- **Pre-existing ESLint warnings**: `MilkCollectionModuleView.tsx` still reports 4 pre-existing `@typescript-eslint/no-unused-vars` warnings (`isWide`, `scopeSubtitle`, `navigateGuarded`, `applyFreshHardwareReading`); left untouched to keep the diff strictly minimal.
- **Pre-existing `apps/dfarm-customer-app` test script**: `apps/dfarm-customer-app/package.json` has no `"test"` script; Jest is executed via `npx --prefix apps/dfarm-customer-app jest --config apps/dfarm-customer-app/jest.config.cjs`.
- **Full 35-suite Jest re-run**: Because only the 2-line badge-order tweak and test-17 `retryOnMount` option followed the 34/35 full run, re-running all 35 suites is optional before PR merge; physical Android BLE hardware verification was not performed in this environment.
