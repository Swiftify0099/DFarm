# DFarm Customer Mobile App — Android Application Security Report (Prompt 4)

> **Evidence**: Direct `aapt dump xmltree` & `aapt dump permissions` inspection on compiled `app-release.apk` (`2026-12-27`, `com.dfarm.customer`, v1.0.0, `minSdk=24`, `targetSdk=36`, `compileSdk=37`) and `app-debug.apk` (`2026-12-19`). Raw manifest dump saved at `evidence/prompt4/release-apk-manifest-xmltree.txt`.

## 1. Release APK Manifest & Build Flags

| Flag / Setting | `app-release.apk` | `app-debug.apk` | Verdict |
|---|---|---|---|
| `android:debuggable` | **Not set (`false`)** | `true` (`0xffffffff`) | **`PASS`** |
| `android:usesCleartextTraffic` | **Not set (`false` on API 28+)** | `true` (`0xffffffff`) | **`PASS`** |
| `android:allowBackup` | **`true` (`0xffffffff`)** + `secure_store_backup_rules.xml` | `true` | **`FAIL` (`SEC-006`, `MEDIUM`)** — omits `database/` exclusion! |
| `validateReleaseSigning` (`build.gradle:226-259`) | Strictly blocks `debug.keystore` / `androiddebugkey` | Debug keystore | **`PASS`** |
| `minifyEnabled` (R8) / `shrinkResources` | `true` / `false` | `false` / `false` | **`PASS`** (`proguard-rules.pro` keeps reanimated + turbomodule) |
| Exported components | **Only 2**: `com.dfarm.customer.MainActivity` (launcher/`dfarm://` scheme) + `androidx.profileinstaller.ProfileInstallReceiver` (guarded by `android.permission.DUMP`) | Same | **`PASS`** (zero unprotected receivers/services/providers) |
| `EX_DEV_CLIENT_NETWORK_INSPECTOR` | `true` in `gradle.properties:68` | `true` | **`LOW` (`SEC-015`)** — confirm stripped in release |
| Dangerous APIs (`WebView`, `eval`, `new Function`, `Clipboard`, `dangerouslySetInnerHTML`, `AsyncStorage`, `Linking.openURL`) | **`0` occurrences** across non-test `src/` | — | **`PASS`** |

## 2. Permissions Audit (Merged `app-release.apk`)
- **Properly scoped**: `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`, `VIBRATE`, `CAMERA`, `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `BLUETOOTH`/`BLUETOOTH_ADMIN` (`maxSdk=30`), `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`, `READ/WRITE_EXTERNAL_STORAGE` (`maxSdk=32`).
- **Over-privileged / Unused (`SEC-007`, `MEDIUM`)**: `USE_BIOMETRIC` + `USE_FINGERPRINT` declared with **no** `expo-local-authentication` dependency!
- **Missing (`SEC-008`, `MEDIUM`)**: `POST_NOTIFICATIONS` absent (`targetSdk=36`) for Android 13+ notifications.
