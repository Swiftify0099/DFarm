# DFarm Phase 23.3 — Fresh Android Build & Checkout E2E Report

- **Date**: `2027-01-01`
- **Fresh Android Debug APK Build**: **`RUNTIME VERIFIED` (build succeeded, exit `0`)**
- **Staging Backend Binding & 20-Step Android Checkout E2E**: **`BLOCKED`**

## Android Build Environment Inspected

| Component | Observed Value |
|---|---|
| Android SDK | `C:\Users\panka\AppData\Local\Android\Sdk` (platforms `android-33`..`android-37`, build-tools `34.0.0`..`37.0.0`, `ndk`, `cmake`) |
| JDK | `java version "22.0.2"` (`C:\Program Files (x86)\Java\jdk-22.0.2`) |
| Gradle | `9.4.1` (`gradlew.bat`) |
| AVD on Disk | `Pixel_9_Pro_XL_API_Baklava` (`WHPX(10.0.26300) is installed and usable`) |
| Attached Devices (`adb devices -l`) | **Empty (0 devices / 0 running emulators)** |
| Debug Cleartext Traffic | `apps/dfarm-customer-app/android/app/src/debug/AndroidManifest.xml` enables `android:usesCleartextTraffic="true"` |

## Fresh APK Build Result (Section 8)

Command run (without altering `apps/dfarm-customer-app/.env` or `build.gradle`):
```powershell
$env:EXPO_PUBLIC_APP_ENV='staging'
$env:EXPO_PUBLIC_API_URL='http://10.0.2.2:4010/api/v1'
$env:EXPO_PUBLIC_API_BASE_URL='http://10.0.2.2:4010/api/v1'
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
Push-Location "apps/dfarm-customer-app/android"
.\gradlew.bat assembleDebug --no-daemon
Pop-Location
```

- **Result**: **`BUILD SUCCESSFUL in 38m 16s`** (`774 actionable tasks: 524 executed, 250 up-to-date`), **exit code `0`**
- **Fresh Debug APK**:
  - Path: `apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk`
  - Size: `321,847,552` bytes
  - Timestamp: `2027-01-01T14:26:55.0969028+05:30`
  - SHA-256: `88755A2A802C491F9FC155C2CFBCD4A9E766ADBFBC41AC2CA572B69739435C13`
- **Secret / Config Check inside `app-debug.apk` (`assets/app.config`, 1756 bytes)**:
  - `HasRenderUrl=False`, `HasSupabase=False`, `HasPaymentKey=False`, `HasMapsKey=False`
  - Zero production secrets or payment credentials embedded.
- **Important Runtime Caveat**:
  - Standard React Native `debug` APKs do **not** contain `assets/index.android.bundle`; JS is loaded dynamically from Metro bundler (`port 8081`) at runtime. Therefore, **the APK itself is NOT hard-bound to `http://10.0.2.2:4010/api/v1`** — staging isolation at runtime depends on launching Metro with `EXPO_PUBLIC_APP_ENV=staging` and `EXPO_PUBLIC_API_URL=http://10.0.2.2:4010/api/v1` (or building a JS-embedded staging APK).
- **Pre-existing Release APK (NOT reused)**:
  - `apps/dfarm-customer-app/android/app/build/outputs/apk/release/app-release.apk` (`2026-12-27T19:54:51`, `160,297,087` bytes, SHA-256 `7D0ADBDBA8FFF4EEDC9AA11DF5552520C5687EF6EC937FD94EC1D92C12333FAD`).

## 20-Step Android Checkout E2E Status (Section 9)

**All 20 live Android runtime steps + edge-case checks (double-tap Proceed, network loss, retry recovery, background/foreground, failed/pending payment, reduced motion, navigation restoration, screenshots & logcat) are `BLOCKED` / `NOT VERIFIED`.**

Why:
- No isolated PostgreSQL 17 staging backend is running (`com.docker.service` stopped/needs elevation; live Render/Supabase strictly prohibited).
- No real payment gateway sandbox is configured (blocks online payment steps).
- No emulator/device session was launched against staging (no visual screenshots or Android checkout logs captured; zero visual claims made).

*(Offline Jest/source verification of `checkout.tsx`, `checkoutFlow.ts`, `order-success.tsx`, and `OrderSuccessConfetti.tsx` passed: `25/25` tests, exit `0`, including Phase 23.2+ `RECONCILIATION_ROUTE_UNAVAILABLE` handling in commit `71e2f29f`.)*
