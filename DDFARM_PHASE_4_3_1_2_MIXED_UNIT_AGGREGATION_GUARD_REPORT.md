# DDFarm — Gate 4.3.1.2 Mixed Measurement Unit Aggregation Guard Report

## 1. Branch, HEAD & Worktree Status

- **Repository:** `Swiftify0099/DFarm`
- **Branch:** `feat/unified-dairy-operations-platform` (tracking `origin/feat/unified-dairy-operations-platform`)
- **Observed Current HEAD:** `046ed8e5d887eb49ffdeae401c32374804c7e206` (`feat: add phase 4.2.1.1 registration identity reports, hooks, and test suites`)
- **Git Safety:** No commit, push, merge, rebase, reset, stash, or clean command was executed. All existing working-tree edits and `DDFARM_PHASE_4_3_1_DASHBOARD_DATA_ACCURACY_REPORT.md` were preserved.
- **Files Modified Across Gates 4.3.1 & 4.3.1.2 (`git diff --stat`):**
  - `apps/dfarm-customer-app/src/app/(staff)/index.tsx`
  - `apps/dfarm-customer-app/src/design-system/KpiCard.tsx`
  - `apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts`
  - `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
  - `apps/dfarm-customer-app/src/test/phase4-3-owner-command-center.test.tsx`
- **Created in Gate 4.3.1.2:**
  - `DDFARM_PHASE_4_3_1_2_MIXED_UNIT_AGGREGATION_GUARD_REPORT.md` (this report)
  - Visual report artifact in conversation artifacts embedding the 5 post-edit PNG screenshots (`gate43_1_2_*.png`)

---

## 2. Backend & Schema Root Cause Verified

1. **`GET /api/v1/dashboard/metrics` (`services/backend/src/presentation/routes/dashboard.routes.ts` lines 127–139, 198–264):**
   - Aggregates `SUM(mc.net_weight)` as `total_liters`, `cow_liters`, and `buffalo_liters` without filtering, grouping, or converting by `mc.measurement_unit`, exposes no `measurementUnit` / `unitConsistent` metadata, and re-aliases the exact same sum to `todayTotalMilkQtyKg`.
   - Write paths populate `milk_collections.measurement_unit` with both `'KG'` (`services/backend/src/modules/sync/sync.service.ts` line 645; schema/stored-proc defaults `008`/`017`/`046`) and `'LITERS'` (`services/backend/src/infrastructure/repositories/PostgresCollectionTransactionRepository.ts` lines 434 & 785).
2. **`GET /api/v1/collections/sessions` (`services/backend/src/presentation/routes/collections.routes.ts` lines 90–145 & `supabase/migrations/027_kiosk_shift_sessions_and_sface128_seed.sql`):**
   - Reads `total_liters`, `cow_liters`, and `buffalo_liters` from `kiosk_shift_sessions`, which has no `measurement_unit` column and emits no unit-consistency guarantee in its API payload.
3. **`offlineDevicesCount` Composition (`services/backend/src/presentation/routes/dashboard.routes.ts` lines 173–187 & 239–242):**
   - Queries `FROM devices WHERE organization_id = $1` across all device types (`online`, `inactive`, stale `last_seen_at IS NULL OR last_seen_at < NOW() - INTERVAL '15 minutes'`, `BLOCKED`, `REVOKED`) and computes `offlineDevicesCount = inactiveDevicesCount + blockedDevicesCount`.

---

## 3. Fail-Closed Mixed Unit Guard & UI Corrections

- **Guard Logic (`resolveQuantityUnitConsistency` in `useStaffDashboard.ts`):**
  - Rejects (`isQuantityAggregateSafe: false`) any dashboard or shift session payload where `unitConsistent === false`, `isUnitUniform === false`, `mixedUnits === true`, `measurementUnit === 'MIXED'`, `measurementUnits` contains `> 1` unit or unknown entries, **or** where explicit uniform unit metadata is absent (default fail-closed behavior for current backend responses).
  - Exposes numeric aggregate totals (`todayTotalQuantity`, `todayCowQuantity`, `todayBuffaloQuantity`, session `totalQuantity`) **only** when the payload explicitly certifies a uniform single unit (`measurementUnits: ['KG'] | ['LITERS']` or `unitConsistent: true` with `'KG'` | `'LITERS'`).
- **Owner Command Center UI (`src/app/(staff)/index.tsx` & `KpiCard.tsx`):**
  - `Today's Milk Qty` KPI displays **`Mixed units`** / **`Total unavailable`** (no numeric `1,248` / `0` combined quantity displayed).
  - Inline banner below KPI row (`testID="mixed-units-notice-banner"`) states: **`Mixed units — total unavailable. Showing verified entry count and collection value.`**
  - `Today's Collection` KPI preserves the monetary **`₹ 1,24,850`** value and replaces mixed Cow/Buffalo breakdowns with the verified transaction count **`112 entries`** (`subtitle`).
  - `Active Farmers` KPI preserves **`86`** / **`86/92 delivered`**.
  - `Upcoming Activities` shift row hides shift milk volume when unit consistency cannot be established (rendering `Open Shift: EVENING (S-042) · 112 entries`).
  - Device activity label updated from `"Offline Devices"` to **`Devices Not Online`** (`ऑनलाइन नसलेली उपकरणे` / `ಆನ್‌ಲೈನ್ ಇಲ್ಲದ ಸಾಧನಗಳು`).
  - Connectivity refresh action remains **`Refresh Status`** / **`Checking…`** (`checkConnection()` `/health/live` + permitted query refetches; no fake offline sync claim).

### EN / MR / KN Localization Keys Updated (`useCustomerLanguage.ts`)
| Key | `en` | `mr` | `kn` |
| --- | --- | --- | --- |
| `dashboardKpiMixedUnitsValue` | `Mixed units` | `मिश्र एकके` | `ಮಿಶ್ರ ಘಟಕಗಳು` |
| `dashboardKpiMixedUnitsSub` | `Total unavailable` | `एकूण उपलब्ध नाही` | `ಒಟ್ಟು ಲಭ್ಯವಿಲ್ಲ` |
| `dashboardMixedUnitsNotice` | `Mixed units — total unavailable. Showing verified entry count and collection value.` | `मिश्र एकके — एकूण प्रमाण उपलब्ध नाही. अचूक नोंदी व संकलन रक्कम दर्शवली आहे.` | `ಮಿಶ್ರ ಘಟಕಗಳು — ಒಟ್ಟು ಪ್ರಮಾಣ ಲಭ್ಯವಿಲ್ಲ. ಪರಿಶೀಲಿಸಿದ ದಾಖಲೆಗಳು ಮತ್ತು ಸಂಗ್ರಹ ಮೊತ್ತ ತೋರಿಸಲಾಗಿದೆ.` |
| `dashboardActivityDevicesNotOnline` | `Devices Not Online` | `ऑनलाइन नसलेली उपकरणे` | `ಆನ್‌ಲೈನ್ ಇಲ್ಲದ ಸಾಧನಗಳು` |

---

## 4. Verification Results (Post-Final Edit)

*Jest unit tests and Playwright captures ran with mocked backend JSON responses; live staging/production API execution and physical Android hardware runs were not performed here.*

1. **Expo TypeScript Check (`npm run typecheck --workspace=apps/dfarm-customer-app`):**
   - `TYPECHECK_EXIT=0` (`0` errors).
2. **Complete Expo Jest Suite (`Push-Location apps\dfarm-customer-app; npx jest --verbose`):**
   - `JEST_EXIT=0` — **10 passed, 10 total suites; 40 passed, 40 total tests; 0 skipped; 0 failed.**
   - Added/updated Gate 4.3.1.2 tests in `src/test/phase4-3-owner-command-center.test.tsx`:
     - Fail-closed resolver matrix (`UNKNOWN`, unverified `'KG'`, `MIXED`, `UNIFORM_KG` with explicit `unitConsistent: true`, `UNIFORM_LITERS` with `['LITERS']`).
     - Combined milk total, Cow/Buffalo quantities, and shift session totals hidden (`null` / not rendered in HTML) when units are mixed or unverified.
     - Valid transaction count, `₹` collection value, active farmers, `Devices Not Online`, permission blocks, `Refresh Status` action, API 503 error state, and EN/MR/KN localization all verified.
   - Pre-existing notice: Jest emits non-fatal teardown warning `"A worker process has failed to exit gracefully"` after all 40 tests pass.
3. **Expo Android Export (`npx expo export --platform android --clear`):**
   - `ANDROID_EXPORT_EXIT=0` — `1452` modules, `_expo/static/js/android/entry-a8e49fd5aec1bd222ba4c7f46e7f606b.hbc` (`3.8MB`).
4. **Expo Web Export (`npx expo export --platform web`):**
   - `WEB_EXPORT_EXIT=0` — `1105` modules (`39` web bundles).
5. **Playwright Visual Regression (`chromium-1181` on local exported `dist`):**
   - Zero `pageerror` exceptions and zero horizontal overflow (`390 === 390` and `840 === 840`) across all 4 scenarios.
   - Captured screenshots attached in the User-Facing report artifact (`DDFARM_PHASE_4_3_1_2_MIXED_UNIT_AGGREGATION_GUARD_REPORT.md` in conversation artifacts):
     - `gate43_1_2_owner_dashboard_390x844.png` — Shows `Mixed units` / `Total unavailable`, `₹ 1,24,850` / `112 entries`, `86` / `86/92 delivered`, and the mixed-unit banner cleanly without overflow.
     - `gate43_1_2_owner_dashboard_390x844_scrolled.png` — Shows `Refresh Status`, `Open Shift: EVENING (S-042) · 112 entr...`, and `Devices Not Online: 1`.
     - `gate43_1_2_owner_dashboard_840x1024.png` — Responsive 4×3 layout with full banner and `Open Shift: EVENING (S-042) · 112 entries`.
     - `gate43_1_2_operator_restricted_390x844.png` — `COLLECTION_OPERATOR` (`Restricted`, `calledDashboardMetrics: false`, `Refresh Status`).
     - `gate43_1_2_owner_error_390x844.png` — API `503` error banner + `Retry`.

---

## 5. Remaining API Limitations & Scope Confirmation

- **Backend Aggregation Limitation:** `GET /api/v1/dashboard/metrics` and `GET /api/v1/collections/sessions` still sum `milk_collections.net_weight` across mixed `'KG'` and `'LITERS'` rows without unit-separated buckets (`kgTotal`, `litersTotal`) or verified unit-consistency flags. Until backend provides unit-separated aggregates or row-level uniform unit certification, aggregate milk quantities stay safely hidden.
- **No Unapproved Changes:** Backend, DB schemas/migrations, Farmer Portal `(main)`, auth/device security, `(staff)` bottom navigation shell, `com.dfarm.customer` IDs, Phase 5 offline engine, and Gate 4.4+ modules remain untouched.
