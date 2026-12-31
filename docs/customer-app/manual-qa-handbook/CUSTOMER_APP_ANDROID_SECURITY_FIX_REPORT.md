# DFarm Customer Mobile App — Android & Native Security Fix Report (Prompt 5)

## 1. Native Configuration Fixes Applied (Authoritative Source + Manifest)
| ID | File(s) Modified | Change Made | Reason |
|---|---|---|---|
| **`SEC-007` / `BUG-P2-003`** | `apps/dfarm-customer-app/app.json`, `android/app/src/main/AndroidManifest.xml` | Removed unused `USE_BIOMETRIC` permission | Zero `expo-local-authentication` dependency; eliminates unnecessary Play Store permission review risk. |
| **`SEC-006` / `BUG-P2-030`** | `android/app/src/main/res/xml/dfarm_backup_rules.xml`, `dfarm_data_extraction_rules.xml`, `AndroidManifest.xml` | Replaced `secure_store_*` references with custom rules excluding `sharedpref/SecureStore` **and** `domain="database"` (`ddfarm_customer_offline.db`, `-wal`, `-shm`) across both `cloud-backup` and `device-transfer` | Prevents encrypted SQLite vault backup/restore mismatch on new devices without hardware keystore keys. |
| **`BUG-P2-015`** | 6 mobile files (12 `<Modal>`s) | Added `onRequestClose` handlers | Fixes Android hardware Back button dismissal across Buyer and Dairy Store modals. |
| **`SEC-018` / `BUG-P2-024`** | `EkomilkCalibrationSection.tsx` | Added `keyboardType="decimal-pad"` on `After Value`; cleared `passcode1/2/3` on mutation error and component unmount | Prevents residual sensitive calibration passcodes remaining in component state and improves numeric input UX. |

## 2. Important Prebuild / APK Rebuild Note
- **Existing `app-release.apk` (`2026-12-27`) and `app-debug.apk` (`2026-12-19`) were NOT rebuilt or re-signed** because release signing credentials were not authorized and host RAM is insufficient for an emulator verification pass.
- **Note for Expo Prebuild**: `app.json` was updated to remove `USE_BIOMETRIC`. If `expo prebuild --clean` is ever run in the future, configure an Expo config plugin (or `withAndroidManifest` + XML copy plugin) so `dfarm_backup_rules.xml` and `dfarm_data_extraction_rules.xml` persist across clean regenerations!
- **Deferred Native Items**:
  - `SEC-008` (`POST_NOTIFICATIONS` permission — add only when FCM push backend routes are mounted).
  - `SEC-015` (`EX_DEV_CLIENT_NETWORK_INSPECTOR=true` in `gradle.properties:68` — verify dev-client inspector is absent from release bundle on next APK build).
  - `SEC-019` (Certificate pinning — optional, not required by current specification).
  - `BUG-P2-005` (Emulator `Pixel_9_Pro_XL_API_Baklava` `hw.ramSize=15552 MB` > `7.35 GB` host RAM).
