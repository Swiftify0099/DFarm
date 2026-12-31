# DFarm Customer Mobile App — App Lifecycle Test Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Android Runtime Execution**: **`BLOCKED`** (`BUG-P2-005`: 0 physical devices, AVD requires 15.5 GB vs 7.35 GB host RAM). Findings below combine executed Jest lifecycle tests + static source verification.

## 1. Lifecycle Matrix (15 Prompt Section 14 Scenarios)

| # | Lifecycle Scenario | Source / Unit Evidence | Status | Defect / Note |
|---:|---|---|---|---|
| 1 | Cold open app | `splash-screen-video.test.ts` (4/4 PASS) | `TEST CREATED` (`01_splash...yaml`) | Runtime `BLOCKED`; suspected EN flash (`BUG-P2-029`) |
| 2 | Navigate between screens | `routeGuard.ts`; `phase4-2-shell` FAIL | `FAIL` (test compile) | `BUG-P2-001` blocks shell navigation suite; `BUG-P2-013`/`014` broken redirects |
| 3 | Put app in background | `DfarmHardwareTransportModule.onHostPause()` stops BLE scan; `ConnectivityMonitor` `AppState` listener | `BLOCKED` | Needs Android runtime |
| 4 | Return to foreground | `mobile-category-measurement-parity.test.tsx` (20/20 PASS — tests `AppState` foreground resume effect!) | `PASS` (unit) / `BLOCKED` (Android) | Re-checks active shift/config |
| 5 | Lock & unlock device | Not tested | `BLOCKED` | Needs Android device |
| 6 | Switch to another app & return | `onHostPause()` / `onHostDestroy()` | `BLOCKED` | Note: **`EkomilkCalibrationSection.tsx:124` unmount bug** calls `handleAppBackground()` disconnecting BLE even while foregrounded (`BUG-P2-024`)! |
| 7 | Receive test notification | Push unmounted (`CM-PUSH-001`) + missing `POST_NOTIFICATIONS` (`BUG-P2-004`) | `NOT AUTOMATABLE – REASON DOCUMENTED` | Push unavailable |
| 8 | Press Android hardware Back | **Zero `BackHandler` listeners** across `src/`; **12 `<Modal>`s missing `onRequestClose`** (`BUG-P2-015`) | `BASELINE ISSUE` / `BLOCKED` | Affects 5 `(buyer)` screens + `DairyStoreMobileView` |
| 9 | Force-stop app (dedicated test env) | `SyncCoordinator` crash recovery tested on `node:sqlite` (`phase5-sqlite` 8/8 PASS) | `PASS` (engine sim) / `BLOCKED` (Android) | Buyer cart (`buyerCartStore`) lost on Android restart (`BUG-P2-019`); Favorites lost everywhere |
| 10 | Restart app | `secure-storage.ts` preserves `inst_`/`cred_` & `ddfarm_preferred_locale` | `TEST CREATED` (`01_splash...yaml`) | Runtime `BLOCKED` |
| 11 | Session state after restart | `auth-401-refresh` (2/2 PASS); `phase7-web-storage` (1/1 PASS) | `BLOCKED` | Needs Android Keystore test |
| 12 | Screen restoration | Expo Router resets to resolved home `/` | `BLOCKED` | Needs Android runtime |
| 13 | Keyboard open & close | `KeyboardAvoidingView` used 24 times | `BLOCKED` | Visual overlap check queued |
| 14 | Screen rotation | Locked `portrait` in `app.json:6` & `AndroidManifest.xml:28` | `NOT APPLICABLE – REASON DOCUMENTED` | Intentionally portrait-only |
| 15 | Network loss while backgrounded | `ConnectivityMonitor` (no `NetInfo` — `BUG-P2-028`) | `TEST CREATED` (`02_offline...yaml`) | Runtime `BLOCKED` |

*(Also tracked: 5 Staff modules with React Rules of Hooks violations `BUG-P2-008..012` risk crashing on scope transitions during lifecycle re-renders.)*
