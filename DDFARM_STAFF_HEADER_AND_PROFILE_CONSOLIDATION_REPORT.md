# DDFarm Staff Header Cleanup & Profile Consolidation Report

## 1. Initial Git State
- **Branch:** `feat/unified-dairy-operations-platform`
- **HEAD:** `ac72738d2e1a02f07162508b83254ed45d3f6501`
- **Pre-existing local changes preserved untouched:**
  - `apps/dfarm-customer-app/package.json` (`expo-dev-client` dependency)
  - `package-lock.json`
- **Git safety:** No branch switch, reset, commit, push, or deploy performed. `main` untouched.

## 2. Root Cause of Repeated Header Display
`apps/dfarm-customer-app/src/app/(staff)/_layout.tsx` configures Expo Router `<Tabs>` with `headerShown: false`. Because there was no shared route-level header policy, `ConnectedStaffShellHeader` (from `src/components/UnifiedStaffShellHeader.tsx`) was manually mounted inside individual staff screens and inside `StaffModuleShells.tsx`.

As a result:
- Only the Dashboard passed `showContextStrip={false}`.
- Analytics, More, Notifications, Scan, Support, and every `/(staff)/module/[moduleId]` route rendered the full global Brand Bar + Context Strip.
- Support rendered **two** stacked headers (`ConnectedStaffShellHeader` + `ClayHeader`).
- Authenticated identity, dairy context, device slot, connectivity status, and account switching were duplicated across screens instead of living in one Profile & Account screen.

## 3. Exact Files Changed
Modified:
1. `apps/dfarm-customer-app/src/app/(staff)/analytics.tsx`
2. `apps/dfarm-customer-app/src/app/(staff)/more.tsx`
3. `apps/dfarm-customer-app/src/app/(staff)/notifications.tsx`
4. `apps/dfarm-customer-app/src/app/(staff)/scan.tsx`
5. `apps/dfarm-customer-app/src/app/(staff)/support.tsx`
6. `apps/dfarm-customer-app/src/components/StaffModuleShells.tsx`
7. `apps/dfarm-customer-app/src/app/(staff)/_layout.tsx`
8. `apps/dfarm-customer-app/src/components/UnifiedStaffShellHeader.tsx`
9. `apps/dfarm-customer-app/src/components/ContextSwitchModal.tsx`
10. `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`

Added:
11. `apps/dfarm-customer-app/src/test/staff-header-and-profile-consolidation.test.tsx`
12. `DDFARM_STAFF_HEADER_AND_PROFILE_CONSOLIDATION_REPORT.md`

Verified untouched:
- `apps/dfarm-customer-app/src/app/(staff)/index.tsx` (already used `<ConnectedStaffShellHeader showContextStrip={false} />`)
- `apps/dfarm-customer-app/src/app/(staff)/security.tsx` (already used `ClayHeader` + `DeviceSecurityView`)
- `apps/dfarm-customer-app/src/app/(main)/profile/index.tsx` (separate Farmer profile)
- `apps/dfarm-customer-app/package.json` and `package-lock.json` (pre-existing edits preserved)

## 4. Header Visibility Policy Applied
| Route / Component | Global Header (`ConnectedStaffShellHeader`) | Preserved Screen Header / Behavior |
|---|---|---|
| `/(staff)` (`index.tsx`) | **Kept (Brand Bar only, `showContextStrip={false}`)** | DDFarm branding, unread notification badge, Profile avatar shortcut, plus Dashboard-specific hero, KPIs, modules, and connectivity strip |
| `/(staff)/analytics` (`analytics.tsx`) | **Removed** (plus unused `dairyTitle`/`scopeSubtitle` variables) | Back breadcrumb, scope badge, Analytics title/banner, all KPIs, reports, exports, permission checks |
| `/(staff)/more` (`more.tsx`) | **Removed** | Converted to centralized **Profile & Account** screen; route name `more` preserved |
| `/(staff)/notifications` (`notifications.tsx`) | **Removed** | Notifications title/subtitle, unread device alerts, refresh control, support shortcut, permission checks |
| `/(staff)/scan` (`scan.tsx`) | **Removed** | Scan hero, RFID lookup, milk collection actions, offline notice, permission checks |
| `/(staff)/support` (`support.tsx`) | **Removed** | Single existing `ClayHeader` with Support title, center/dairy subtitle, back action, open-ticket badge |
| `StaffModuleShells.tsx` (`/(staff)/module/[moduleId]`) | **Removed** | Module hero card (icon, title, description, active/read-only badge), back breadcrumb, org/center scope badge, all module workflows |
| `/(staff)/security` (`security.tsx`) | Not present (unchanged) | Existing `ClayHeader` + `DeviceSecurityView` |

`UnifiedStaffShellHeader` and `ConnectedStaffShellHeader` public exports and props were preserved so existing unit tests and callers remain compatible. The avatar button `accessibilityLabel` in `UnifiedStaffShellHeader.tsx` was updated from `t('tabMore')` to `t('tabProfile')`.

## 5. Staff Profile & Account Screen (`/(staff)/more`)
Converted into a single scrollable clay-design screen (`maxWidth: 960`, centered, small-screen wrap-safe) organized into 9 sections:
1. **Profile Identity** — Initials avatar, user full name (gracefully falling back to translated role label), translated role badge, Staff Account badge, and masked mobile number (`••••••3210`). Raw private IDs (`personId`, `customerId`, `mobileDeviceId`, unmasked phone) are never displayed.
2. **Current Dairy Account** — Active dairy name, dairy code (when available), active center name (or `staffAllCentersScope`), active badge, and access scope badge (`modShellScopeOrgWide` vs `modShellScopeCenterBound`) from `resolveStaffDataScope(session)`.
3. **Switch Account** — Rendered **only** when `availableContexts.selectableContexts.length > 1`. Displays the linked account count and opens the existing `ContextSwitchModal`.
4. **Current Device & Security** — Queries `useMobileDevices(Boolean(session?.token))`, identifies the current device via `isCurrentDevice` (also detecting revoked current-device state), shows slot, device name/model, platform, OS version (when available), masked installation/device ID, registered date, and last active timestamp, plus navigation button to `/(staff)/security`.
5. **Connectivity & Sync** — Uses `useStaffConnectivity(Boolean(session?.token))` to show genuine Online/Offline/Checking status, latency (only when `ONLINE` and numeric), last checked time, and manual `Check Status` refresh button. Never shows false success when offline.
6. **Language** — Existing `LanguageSelectorBar` (English / मराठी / ಕನ್ನಡ).
7. **Authorized Modules & Permissions** — Support shortcut (when authorized), role-gated module directory with existing routes, empty state, and permission summary chips.
8. **Privacy & Account** — Privacy summary, privacy policy modal trigger, in-app account deletion request workflow (when authorized), and ticket confirmation badge.
9. **Logout** — Existing `logout()` and redirect to `/(auth)/unified-login`.

## 6. Account Switching Verification
- Reuses `useUnifiedAuth()` and `ContextSwitchModal` (no parallel switch API created).
- `ContextSwitchModal.tsx` now compares `(ctx.centerId ?? null) === (session?.centerId ?? null)` in addition to `actorType`, `organizationId`, and `role`, accurately distinguishing multi-center contexts under the same dairy and role.
- `selectContext()` in `useUnifiedAuth.ts` calls `persistUnifiedSession()`, updates `['auth', 'session']` and secure storage, invokes `clearSensitiveBusinessQueries(queryClient)` to wipe all non-`auth` dairy/center/permission-scoped caches, and invalidates `['auth', 'unified', 'contexts']` and `['auth', 'unified', 'devices']`.

## 7. Device Information Source & Masking
- Source: `useMobileDevices(Boolean(session?.token))` (`/auth/unified/devices`).
- Current device selection: `activeDevices.find((d) => d.isCurrentDevice)` with fallback check on `revokedDevices.find((d) => d.isCurrentDevice)`.
- Masking: `maskDeviceIdSafe()` preserves already-masked IDs (containing `•`, `*`, or `...`) and defensively masks any unexpected unmasked value to `••••<last4>`.
- Handled states: loading, API/network error with retry button, empty device list, missing current-device record, and revoked current-device state.
- Revoke and recovery flows remain exclusively inside `/(staff)/security` (`DeviceSecurityView`).

## 8. Connectivity Status Behavior
- Uses `useStaffConnectivity(Boolean(session?.token))`, which probes `GET /health/live`.
- `ONLINE`: success badge + `latencyMs` (in ms) + localized last checked time.
- `OFFLINE`: error badge (`Server Unreachable`), no latency value, no false synced/online message.
- `CHECKING`: warning badge with loading state on the `Check Status` button.

## 9. Bottom Tab Navigation & Localization Changes
- `src/app/(staff)/_layout.tsx` keeps route name `name="more"` (backward compatible with all links and header avatar navigation) while changing the visible tab label to `t('tabProfile')` and replacing `MoreDotsIcon` with the existing `NavProfileIcon`.
- Added 28 trilingual (`en`, `mr`, `kn`) keys to `src/features/i18n/useCustomerLanguage.ts`:
  - `tabProfile`, `staffProfTitle`, `staffProfSubtitle`, `staffProfIdentityTitle`, `staffProfFullNameLabel`, `staffProfRoleLabel`, `staffProfMobileLabel`, `staffProfDairyCardTitle`, `staffProfDairyLabel`, `staffProfCenterLabel`, `staffProfAccountScopeLabel`, `staffProfSwitchTitle`, `staffProfSwitchDesc`, `staffProfDeviceTitle`, `staffProfDeviceModelLabel`, `staffProfDevicePlatformLabel`, `staffProfDeviceOsLabel`, `staffProfDeviceSlotLabel`, `staffProfDeviceIdLabel`, `staffProfDeviceLoading`, `staffProfDeviceError`, `staffProfDeviceEmpty`, `staffProfDeviceNotCurrent`, `staffProfDeviceRevoked`, `staffProfConnectivityTitle`, `staffProfLatencyLabel`, `staffProfRefreshStatusBtn`, `staffProfNotAvailable`.
- Existing `tabMore` key retained for backward compatibility (`permissions.ts`).
- Verified zero duplicate keys, zero empty values, exact placeholder parity, zero cross-script contamination, and zero disallowed Latin tokens in Marathi/Kannada.

## 10. Tests & Exact Results
1. **TypeScript check:**
   - Command: `cd apps/dfarm-customer-app; npm run typecheck` (`tsc --noEmit`)
   - Result: **PASS** (exit code 0, 15s)
2. **Full Jest test suite:**
   - Command: `cd apps/dfarm-customer-app; npx jest --config jest.config.cjs`
   - Initial run: **27/28 suites passed, 128/130 tests passed** (exit code 1, 14.115s).
     - All existing suites passed, including `phase4-6-localization-parity.test.ts`, `phase4-6-screens-formatting-security.test.tsx`, `phase4-2-shell-and-permissions.test.tsx`, `phase4-3-owner-command-center.test.tsx`, `phase4-4-role-home-screens.test.tsx`, `phase4-5-module-shells-and-farmer-pass.test.tsx`, `phase4-7-notifications-permission.test.tsx`, `unified-auth-and-devices.test.ts`, and `account-deletion-compliance.test.tsx`.
     - The 2 failures were string expectations in the new test file (`"Account Security"` vs actual localized `"Account &amp; Device Security"` and `"Device & Security Settings"`).
3. **Updated new regression suite:**
   - Command: `cd apps/dfarm-customer-app; npx jest --config jest.config.cjs src/test/staff-header-and-profile-consolidation.test.tsx`
   - Result: **PASS — 1/1 suite, 7/7 tests** (3.624s), verifying:
     - Only `app/(staff)/index.tsx` references `ConnectedStaffShellHeader` (static source guard across `src/`).
     - Non-dashboard screens and `StaffModuleShells` and Farmer profile do not reference `ConnectedStaffShellHeader` or `UnifiedStaffShellHeader`.
     - `_layout.tsx` keeps `name="more"` with `t('tabProfile')` and `NavProfileIcon`.
     - Dashboard renders Brand Bar without context strip and keeps Profile (`/(staff)/more`) & Alerts (`/(staff)/notifications`) navigation working.
     - Analytics, Notifications, Scan, Support, `StaffModuleShellView`, and Security render their own headers without the global Brand Bar.
     - Staff Profile displays identity (masked phone, no raw IDs), dairy/center, Switch Account visibility rule (`>1` vs `1` context), current device via `isCurrentDevice` with masked ID, Security navigation, Connectivity ONLINE/OFFLINE/CHECKING states with manual refresh, Language selector, and Logout.
     - Device loading, error, empty, missing current device, and revoked states render cleanly.
     - `clearSensitiveBusinessQueries()` clears old dairy-scoped queries while preserving `['auth', 'session']`.

Note: One Jest worker printed the existing open-handle warning (`A worker process has failed to exit gracefully`) during the full run; this did not affect any test assertion.

## 11. Build Results
- **TypeScript build/typecheck (`npm run build` / `tsc --noEmit`):** PASS (exit code 0).
- **Expo Android debug build:** Not run in this session (avoided lengthy Gradle native build and side effects on local device/app data).

## 12. Remaining Limitations
- `DeviceSecurityView.tsx` renders `device.maskedInstallationId` directly as provided by the backend (existing behavior, outside this cleanup's scope), whereas `StaffMoreScreen` additionally applies defensive masking (`maskDeviceIdSafe`).
- Visual verification on a physical Android device / emulator (safe-area insets on notched devices, small-screen wrapping, tab bar icon alignment) has not been executed in this terminal-only environment.
- No local app data, SQLite/SQLCipher DB, IndexedDB, or SecureStore state was modified or cleared.
