# DFarm Customer Mobile App — Device Permissions, Camera & Hardware Test Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Physical Hardware / Android Runtime**: **`BLOCKED`** (0 phones, 0 BLE analyzers, 0 USB scales/RFID readers, 0 thermal printers connected; `BUG-P2-005`).

## 1. Merged `app-release.apk` Permissions Audit (`aapt dump permissions` — `CONFIRMED`)

Artifact: `apps/dfarm-customer-app/android/app/build/outputs/apk/release/app-release.apk` (`2026-12-27`, `targetSdkVersion=36`, `minSdkVersion=24`).

| Android Permission in Release APK | Runtime Prompt Code? | Assessment | Bug ID |
|---|---|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE`, `WAKE_LOCK`, `VIBRATE` | Normal (auto-granted) | Expected | — |
| `CAMERA` | `expo-camera` / `expo-image-picker` (`requestCameraPermissionsAsync`) | Needed for face enroll & OCR | — |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` | `location-service.ts:17` (`requestForegroundPermissionsAsync`) | Needed for dairy discovery, addresses, BLE <= SDK 30 | — |
| `BLUETOOTH`, `BLUETOOTH_ADMIN` (`maxSdkVersion=30`) | Legacy Android ≤11 | Expected | — |
| `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT` | Android 12+ (`neverForLocation` in source manifest) | Needed for EKOMILK BLE & SPP thermal printer | — |
| `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` (`maxSdkVersion=32`) | Legacy ≤12L | Scoped storage on Android 13+ needs runtime check | — |
| **`USE_BIOMETRIC` + `USE_FINGERPRINT`** | **NO library (`expo-local-authentication` absent!)** | **EXCESSIVE / UNUSED** | **`BUG-P2-003`** |
| **`POST_NOTIFICATIONS`** | **ABSENT from merged APK!** | **MISSING for Android 13+ notifications** | **`BUG-P2-004`** |
| `com.dfarm.customer.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | AndroidX internal | Expected | — |

## 2. Executed Hardware & Camera Jest Tests

| Suite | Tests | Result | Honest Hardware Scope |
|---|---:|---|---|
| `phase9-ekomilk-ble-integration.test.ts` | 9 | **PASS** | Mocked native BLE module; physical ESP32/EKOMILK **`BLOCKED`** |
| `d6-native-hardware-transport.test.ts` | 3 | **PASS** | Mocked transport + `selectPrimaryNearestFace`; physical USB/BT **`BLOCKED`** |
| `ekomilk-calibration-mobile.test.tsx` | 3 | **PASS** | Logic/UI; note unmount `handleAppBackground()` bug (`BUG-P2-024`) |
| `phase9-hardware-workflow.test.ts` | 3 | **PASS** | Protocol fixtures; physical scale/RFID **`BLOCKED`** |

## 3. Permission, Camera & Hardware Findings Requiring Prompt 3/4 Hardware Bench
- **Camera / Face (`CM-FACE-001/002/004`)**: No real human face templates enrolled during Prompt 2. Need synthetic test image fixtures + Android camera permission granted/denied/permanently-denied tests + verify `BUG-P2-027` (`401` on `/identity/face/readiness`).
- **2-Device Rule (`CM-DEV-001..003`)**: Verified via unit tests (`unified-auth-and-devices` 6/6) — NOT tested by registering a 3rd real device or revoking an owner's device. Queued for isolated synthetic accounts in Prompt 3/4.
- **Buyer Device Security Gap**: `(buyer)/profile.tsx` has zero link to a Device Security screen.
- **Physical Hardware Setup Required for Prompt 3**: ESP32 BLE bridge + EKOMILK KAM98-2A analyzer, Bluetooth SPP 58/80mm ESC/POS thermal printer (verify `verifiedOnPhysicalHardware` mismatch), USB HID RFID keyboard-wedge reader, USB OTG serial cable (currently enum-only `CM-HW-005`), weighing scale.
