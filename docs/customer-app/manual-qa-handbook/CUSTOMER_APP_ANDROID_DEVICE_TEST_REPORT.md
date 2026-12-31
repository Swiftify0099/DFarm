# DFarm Customer Mobile App — Android Device, Emulator & APK Test Report

> **Run ID**: `P2-CUSTOMER-20261231-1930`  
> **Android Runtime Status**: **`BLOCKED`** — No physical Android devices connected and sole AVD exceeds host RAM by >2×. **NO Android UI launch or runtime tests are claimed as executed.**

---

## 1. Host & Android SDK Discovery

| Component | Detected Value | Status |
|---|---|---|
| OS Host | Windows (`TOTAL_RAM_GB: 7.35`, **`FREE_RAM_GB: 0.82–1.09`**) | **RAM constrained** |
| Node / NPM / Java | Node `v22.20.0`, NPM `10.9.3`, Java `22.0.2` | Ready |
| Android SDK | `C:\Users\panka\AppData\Local\Android\Sdk` | Present |
| `adb` | `platform-tools\adb.exe` (started cleanly on `tcp:5037`) | Ready |
| Connected Physical / Emulated Devices | **`adb devices -l` → EMPTY (0 devices)** | **None available** |
| Installed SDK Platforms | `android-33-ext5`, `android-34`, `android-34-ext12`, `android-35`, `android-36`, `android-37`, `android-37.0` | Present |
| Build Tools (`aapt`) | `build-tools\37.0.0\aapt.exe` | Ready |
| Available AVD | `Pixel_9_Pro_XL_API_Baklava` (`android-Baklava`, `x86_64`, `1344×2992 @ 480dpi`, `google_apis_playstore`, **`hw.ramSize=15552 MB`**) | **BLOCKED (15.5 GB > 7.35 GB host RAM!)** |

> **Why Emulator Was NOT Booted (`BUG-P2-005`)**: Booting a `15,552 MB` AVD on a host with only `7.35 GB` total RAM and `0.82–1.09 GB` free RAM risks freezing/crashing the host OS and corrupting open user workspace sessions. Zero destructive changes were made to the AVD config.

---

## 2. Pre-Built APK & AAB Artifact Inspection (`aapt dump badging`)

Three real native build artifacts already exist in `apps/dfarm-customer-app/android/app/build/outputs/`:

| Artifact | Size (bytes) | Built Timestamp | Package / Version | SDK / ABIs |
|---|---:|---|---|---|
| `apk/debug/app-debug.apk` | `308,389,605` (~294 MB) | `2026-12-19 00:56:35` | `com.dfarm.customer` (`1.0.0`, code `1`) | min `24`, target `36`, compile `37` / `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64` |
| `apk/release/app-release.apk` | `160,297,087` (~153 MB) | `2026-12-27 19:54:51` | `com.dfarm.customer` (`1.0.0`, code `1`) | min `24`, target `36`, compile `37` / `arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64` |
| `bundle/release/app-release.aab` | `106,931,159` (~102 MB) | `2026-12-18 12:01:39` | Release AAB | Older than `app-release.apk`! |

- **Notable Build-Freshness Observation**: `app-debug.apk` (`Dec 19`) and `app-release.aab` (`Dec 18`) are **older** than `app-release.apk` (`Dec 27`), and ALL three predate the current `Dec 31` repo HEAD (`4e442b22`). Rebuild before Prompt 2/3 runtime testing so tested APK matches current source!
- **Launchable Activity**: `com.dfarm.customer.MainActivity` (`application-label='DDFarm'`).
- **Multi-ABI Readiness**: Includes `x86_64`, so once host RAM allows (or on a `4 GB` AVD), it will run without ARM translation overhead.

---

## 3. Target Matrix Status

| Target Type | Device / AVD | Status | Reason |
|---|---|---|---|
| Normal Android Emulator | `Pixel_9_Pro_XL_API_Baklava` | **`BLOCKED`** | `hw.ramSize=15552 MB` vs `7.35 GB` total / `0.82 GB` free host RAM |
| Second Android API Level | Not configured | **`BLOCKED`** | Only 1 AVD exists on host |
| Physical Android Device | None attached | **`BLOCKED`** | `adb devices -l` empty; owner's personal device must never be cleared/uninstalled |

*(Safe recommendation for Prompt 2 rerun: create/use a lightweight `Pixel_6_API_35` AVD with `hw.ramSize=3072 MB`–`4096 MB`, OR attach a dedicated synthetic Android test device via USB debugging.)*
