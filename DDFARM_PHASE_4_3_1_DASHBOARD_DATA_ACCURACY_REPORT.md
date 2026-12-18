# DDFarm — Gate 4.3.1 Dashboard Data Accuracy & Action Semantics Report

## 1. Branch, HEAD & Worktree Status

- **Repository:** `Swiftify0099/DFarm`
- **Branch:** `feat/unified-dairy-operations-platform` (tracking `origin/feat/unified-dairy-operations-platform`)
- **Base HEAD Reported:** `dd49abf3fdf12e8a74b73a1886ceb17e3700c82a`
- **Observed Current HEAD:** `046ed8e5d887eb49ffdeae401c32374804c7e206` (`feat: add phase 4.2.1.1 registration identity reports, hooks, and test suites`)
- **Git Safety:** No commit, push, merge, rebase, reset, stash, or clean command was executed.
- **Files Modified in Gate 4.3.1 (`git diff --stat`):**
  - `apps/dfarm-customer-app/src/app/(staff)/index.tsx`
  - `apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts`
  - `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
  - `apps/dfarm-customer-app/src/test/phase4-3-owner-command-center.test.tsx`

---

## 2. Confirmed Milk Quantity Measurement Unit & Evidence

### Investigation Evidence
1. **Persistence Schema & Canonical Contract:**
   - `supabase/migrations/008_collection_sessions_and_transactions.sql` (lines 78–79) defines `milk_collections.net_weight NUMERIC(6,2) NOT NULL` alongside `measurement_unit VARCHAR(10) NOT NULL DEFAULT 'KG'` (`CHECK (measurement_unit IN ('KG', 'LITERS'))`).
   - `supabase/full_schema.sql` (lines 5766–5796 & 5845–5863) adds `milk_collections.pricing_unit VARCHAR(20) NOT NULL DEFAULT 'PER_KG'`, `milk_collections.volume_liters NUMERIC(6,2)`, `center_settings.default_weight_unit = 'KG'`, and `system_configurations` key `canonical_measurement_contract`:
     - `'defaultQuantityUnit': 'KG'`
     - `'defaultPricingUnit': 'PER_KG'`
     - `'silentConversionAllowed': false`
     - `'densityConversionFactorApproved': false`
2. **Mixed Backend Ingestion Paths:**
   - `services/backend/src/infrastructure/repositories/PostgresCollectionTransactionRepository.ts` (lines 434 & 785) inserts `t.weightLiters` (`MilkCollectionTransaction` / `MilkWeight`) into `net_weight` with hardcoded `measurement_unit = 'LITERS'`.
   - `services/backend/src/modules/sync/sync.service.ts` (line 645) inserts `netWeight` into `net_weight` with hardcoded `measurement_unit = 'KG'`.
   - `supabase/migrations/017_milk_collection_workflow_and_atomic_ledger.sql` & `046_complete_milk_collection_session_organization_id.sql` stored procedures accept `p_measurement_unit VARCHAR(10) DEFAULT 'KG'` while validating `0.01 .. 500.00 kg`.
3. **Dashboard & Sessions Aggregation Queries:**
   - `services/backend/src/presentation/routes/dashboard.routes.ts` (lines 127–139, 198–200, 222–227, 253–255) executes `COALESCE(SUM(mc.net_weight), 0) AS total_liters` across all `milk_collections` rows **without filtering, grouping, or converting by `mc.measurement_unit`**, exposes the exact same raw sum as both `todayCollection.totalLiters` and `todayTotalMilkQtyKg`, and returns no `measurementUnit` field.
   - `services/backend/src/presentation/routes/collections.routes.ts` (lines 104–138) returns `totals.totalLiters` from `kiosk_shift_sessions.total_liters` without returning a `measurementUnit` field.

### Decision Applied
Because `SUM(mc.net_weight)` aggregates rows written under both `'KG'` and `'LITERS'` paths with no `measurementUnit` field or density conversion factor, a uniform physical unit (`L` vs `kg`) cannot be conclusively established on the client without assuming `1 kg = 1 L`. Per Gate 4.3.1 rules:
- Replaced `formatMilkLiters(value)` (`1,248.4 L`) with `formatMilkQuantity(value)` (`1,248.4`) in `useStaffDashboard.ts` and `(staff)/index.tsx`.
- Changed KPI 1 label from `"Today's Milk"` to neutral `"Today's Milk Qty"` (`आजचे दूध प्रमाण` / `ಇಂದಿನ ಹಾಲಿನ ಪ್ರಮಾಣ`).
- Updated `Today's Collection` subtitle from `"790.2 L Cow · 458.2 L Buf"` to neutral `"Cow 790.2 · Buf 458.2"`.
- Updated `Upcoming Activities` shift summary detail from `"EVENING (S-042) · 1,248.4 L · 112"` to neutral `"EVENING (S-042) · 1,248.4 · 112"`.

---

## 3. Corrected Offline Device Activity Label

- **Backend Query Inspected:** `services/backend/src/presentation/routes/dashboard.routes.ts` (lines 173–187 & 239–242) queries `FROM devices WHERE organization_id = $1` with no station/kiosk type filter and computes `offlineDevicesCount = inactiveDevicesCount + blockedDevicesCount`.
- **Change Applied:**
  - Renamed activity ID `'offline-stations'` → `'offline-devices'` and translation key `dashboardActivityOfflineStations` → `dashboardActivityOfflineDevices` in `useStaffDashboard.ts` and `useCustomerLanguage.ts`.
  - Updated label text from `"Offline Kiosk Stations"` to `"Offline Devices"` across `en`, `mr`, and `kn`, preserving the real `metrics.offlineDevicesCount` count.

---

## 4. Actual Connectivity Button Behavior (`Refresh Status`)

- **Behavior Verified:**
  - `apps/dfarm-customer-app/src/features/realtime/useStaffConnectivity.ts` (`checkConnection`) probes `GET /health/live` with an `8000ms` timeout and sets `ONLINE` + `latencyMs`, `CHECKING`, or `OFFLINE`.
  - `apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts` (`refetchAll`) calls `.refetch()` only on enabled permission-authorized queries (`/dashboard/metrics` and `/collections/sessions`).
  - `apps/dfarm-customer-app/src/app/(staff)/index.tsx` (`handleRefreshStatus`) runs `Promise.all([checkConnection(), refetchAll()])`.
  - Phase 5 SQLite/outbox offline sync does not exist, and no fake sync-success toast or offline-sync confirmation is emitted.
- **Change Applied:**
  - Renamed `handleSyncNow` → `handleRefreshStatus`, `testID="sync-now-button"` → `testID="refresh-status-button"`, and translation keys `dashboardSyncNowBtn` / `dashboardSyncingBtn` → `dashboardRefreshStatusBtn` (`"Refresh Status"`) / `dashboardCheckingStatusBtn` (`"Checking…"`).
  - Updated `dashboardKpiRetryHint` (`"Tap Refresh Status"`) and `dashboardMetricsErrorBanner` (`"Live dairy metrics could not be loaded. Tap Refresh Status or Retry."`) accordingly.

---

## 5. Localization Changes (`apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`)

| Translation Key | English (`en`) | Marathi (`mr`) | Kannada (`kn`) |
| --- | --- | --- | --- |
| `dashboardKpiMilkLabel` | `Today's Milk Qty` | `आजचे दूध प्रमाण` | `ಇಂದಿನ ಹಾಲಿನ ಪ್ರಮಾಣ` |
| `dashboardKpiRetryHint` | `Tap Refresh Status` | `स्थिती रिफ्रेश टॅप करा` | `ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಟ್ಯಾಪ್ ಮಾಡಿ` |
| `dashboardRefreshStatusBtn` | `Refresh Status` | `स्थिती रिफ्रेश करा` | `ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಮಾಡಿ` |
| `dashboardCheckingStatusBtn` | `Checking…` | `तपासत आहे…` | `ಪರಿಶೀಲಿಸುತ್ತಿದೆ…` |
| `dashboardActivityOfflineDevices` | `Offline Devices` | `ऑफलाइन उपकरणे` | `ಆಫ್‌ಲೈನ್ ಸಾಧನಗಳು` |
| `dashboardMetricsErrorBanner` | `Live dairy metrics could not be loaded. Tap Refresh Status or Retry.` | `थेट डेअरी आकडेवारी लोड होऊ शकली नाही. स्थिती रिफ्रेश करा किंवा पुन्हा प्रयत्न करा.` | `ನೇರ ಡೈರಿ ಅಂಕಿಅಂಶಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ಸ್ಥಿತಿ ರಿಫ್ರೆಶ್ ಮಾಡಿ ಅಥವಾ ಮರುಪ್ರಯತ್ನಿಸಿ.` |

---

## 6. Verification Commands & Exact Results

*Automated unit tests and Playwright visual captures used mocked `/api/v1/*` and `/health/live` JSON responses; live staging/production API execution and physical Android device testing were not run in this environment.*

1. **Expo TypeScript Check:**
   - Command: `npm run typecheck --workspace=apps/dfarm-customer-app`
   - Result: `TYPECHECK_EXIT=0` (`tsc --noEmit` completed with 0 errors).

2. **Complete Expo Jest Test Suite:**
   - Command: `Push-Location apps\dfarm-customer-app; npx jest --verbose`
   - Result: `JEST_EXIT=0` — **10 passed, 10 total suites; 40 passed, 40 total tests; 0 skipped; 0 failed.**
   - Added/updated regression checks in `src/test/phase4-3-owner-command-center.test.tsx`:
     - Neutral milk quantity formatting (`1,248`, `0`, `Cow 740 · Buf 508`, shift `412 · 31`) without `' L'` or `' kg'` suffixes.
     - `Offline Devices: 2` (`offline-devices` / `dashboardActivityOfflineDevices`) rendered cleanly and validated across EN/MR/KN.
     - `Refresh Status` (`Checking…` while loading) invokes `checkConnection()` and permitted query refetches with zero offline-sync claims.
     - Full EN/MR/KN SSR rendering and dictionary checks (`mr`/`kn` verified with spy on `useCustomerTranslation` alongside full store dictionary assertions).
     - Existing permission blocking (`COLLECTION_OPERATOR`, `REGISTRATION_OFFICER`, empty role), loading, empty zero-data, and API 503 error tests all pass.
   - Pre-existing notice: Jest emits a non-fatal teardown notice (`A worker process has failed to exit gracefully`) from TanStack Query internal timers after reporting 40/40 passed.

3. **Expo Android Export:**
   - Command: `Push-Location apps\dfarm-customer-app; npx expo export --platform android --clear`
   - Result: `ANDROID_EXPORT_EXIT=0` — `1452` modules bundled, `_expo/static/js/android/entry-8e213bffa3236fc772a7e07843ca0dde.hbc` (`3.8MB`).

4. **Expo Web Export:**
   - Command: `Push-Location apps\dfarm-customer-app; npx expo export --platform web`
   - Result: `WEB_EXPORT_EXIT=0` — `1105` modules bundled (`39` web JS bundles).

5. **Playwright Visual Verification (Headless Chromium `chromium-1181` on local `dist`):**
   - Zero browser `pageerror` exceptions across all 4 scenarios.
   - Confirmed `scrollWidth === innerWidth` (`390 === 390` mobile portrait; `840 === 840` wide layout).
   - Screenshots visually inspected and embedded in the accessible Antigravity report artifact (`DDFARM_PHASE_4_3_1_DASHBOARD_DATA_ACCURACY_REPORT.md` in conversation artifacts):
     - `gate43_1_owner_dashboard_390x844.png` — Owner 390×844 portrait (`Today's Milk Qty` / `1,248.4`, `Cow 790.2 · Buf 458.2`, 12 tiles, 5 bottom tabs).
     - `gate43_1_owner_dashboard_390x844_scrolled.png` — Owner 390×844 scrolled (`Your Data is Safe & Secure`, `Refresh Status`, `Open Shift: EVENING (S-042) · 1,248.4 ...`, `Offline Devices: 1`).
     - `gate43_1_owner_dashboard_840x1024.png` — Owner 840×1024 wide 4×3 responsive layout.
     - `gate43_1_operator_restricted_390x844.png` — `COLLECTION_OPERATOR` (`Restricted / By role grants`, `Refresh Status`, `calledDashboardMetrics: false`).
     - `gate43_1_owner_error_390x844.png` — API `503` error state (`Unavailable / Tap Refresh Status`, error banner + `Retry`).

---

## 7. Remaining Limitations & Scope Confirmation

- **Upstream Mixed Milk Unit Contract:** `milk_collections.net_weight` still aggregates mixed `'KG'` and `'LITERS'` rows in `GET /api/v1/dashboard/metrics` without returning `measurementUnit` or unit-partitioned totals. Until backend exposes an unambiguous `measurementUnit` (or unit-normalized total), the dashboard intentionally displays unitless quantity values (`1,248.4`).
- **Device Type Filtering Gap:** `systemStatus.offlineDevicesCount` sums all inactive/blocked/revoked records in `devices` without distinguishing kiosk stations from mobile devices; the mobile label now accurately states `Offline Devices`.
- **Phase 5 Offline Sync & Gate 4.5 Modules Deferred:** No Phase 5 SQLite/outbox engine or Gate 4.4/4.5 workflows were added.
- **Preserved Scope:** Zero edits were made to `services/backend`, Supabase migrations, `(main)` Farmer Portal, login/OTP/device security, registration identity, `(staff)` bottom navigation shell, `com.dfarm.customer` IDs, or sibling apps. Stopped cleanly after Gate 4.3.1.
