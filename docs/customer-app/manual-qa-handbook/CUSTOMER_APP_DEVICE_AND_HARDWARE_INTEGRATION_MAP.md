# DFarm Customer Mobile App — Device Security, Face Recognition & Hardware Integration Map

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`.  
> **Physical Hardware & Runtime Disclaimer**: **0 Android devices, 0 BLE analyzers, 0 USB scales/RFID readers, and 0 Bluetooth thermal printers** were connected during discovery. All protocol, Kotlin, and service facts are **`SOURCE VERIFIED`**; physical hardware verification is **`NOT VERIFIED`**.

---

## 1. Personal Mobile Device Registry & 2-Device Limit Rule

Two **strictly separated** device registries exist — never confuse them:
1. **Personal Mobile App Devices** (Control-Plane migration `069`: `global_mobile_app_devices`) — governs phone/tablet sessions running `dfarm-customer-app`.
2. **Collection Kiosk Station Devices** (Tenant DB: `devices`, `device_sync_state`; Control-Plane: `device_auth_challenges`) — governs hardware collection stations/ESP32 bridges.

### 1.1 Personal Device Limit Rule Verification (`SOURCE VERIFIED`)

| Intended Business Rule | Actual Source Implementation | Match? | Exact Evidence |
|---|---|---|---|
| **Maximum 2 active devices per account** | **EXACTLY 2** (`PRIMARY` + `SECONDARY`) per verified person across ALL roles (Farmer, Staff, Buyer) & dairies | **YES** | `PersonalDeviceService.ts:495-520`, `069_unified_identity_and_personal_devices.sql:99-156` |
| **Block 3rd device registration** | Returns **`409 DEVICE_LIMIT_REACHED`** with masked `activeDevices` list; enforced via per-person async mutex + `FOR UPDATE` + partial unique indexes (`uq_mobile_device_active_primary`, `uq_mobile_device_active_secondary`) + DB trigger `enforce_max_two_active_mobile_devices()` + logs `DEVICE_LIMIT_REJECTED` | **YES** | Same |
| **Device identity & proof** | Client generates persistent `installationId` (`inst_<uuid>`) + `deviceCredential` (`cred_<64hex>`) in `secure-storage.ts` (`clearSession()` preserves them across logout!). Server stores **HMAC-SHA256** (`ddfarm-device-cred:${JWT_SECRET}`). Globally unique via `uq_mobile_device_active_installation`, `_credential`, `_pubkey`. Mismatch → `403 DEVICE_PROOF_REJECTED`. | **YES** | `deviceIdentity.ts`, `secure-storage.ts:647-668`, `PersonalDeviceService.ts:169-196,411-446` |
| **Explicit revocation invalidates session** | Direct `PRIMARY` revocation forbidden (`403 PRIMARY_RECOVERY_REQUIRED`). `SECONDARY` revoked via `POST /auth/unified/devices/:deviceId/revoke`. Primary replacement requires OTP-verified `POST /auth/unified/devices/recovery/complete`. Increments `session_version`, sets `revoked_at`, inserts JTIs into `revoked_tokens`. Subsequent calls fail with **`401 MOBILE_DEVICE_REVOKED`** → client immediately clears session & logs out. | **YES** | `PersonalDeviceService.ts:335-361,928-1193`, `api-client.ts` |
| **App reinstall behavior** | Same preserved credentials → idempotent refresh (no slot consumed). **Wiped storage (fresh reinstall)** → generates new `installationId`/`deviceCredential` → consumes `SECONDARY` slot (emitting `NEW_SECONDARY_DEVICE` alert to `PRIMARY`) or hits `409 DEVICE_LIMIT_REACHED` if both slots active. | **YES** (expected risk on reinstall) | `PersonalDeviceService.ts:448-503` |
| **Legacy auth device binding** | **GAP**: Legacy `POST /api/v1/auth/customer/verify-otp` issues JWTs **without** `mobileDeviceId` binding (only `/api/v1/auth/unified/*` binds devices). | **NO (GAP)** | `CustomerAuthUseCases.ts`, `unified-auth.routes.ts` |
| **Account deletion interaction** | **GAP**: `AccountDeletionService.revokeDevicesIfNoRemainingActiveContexts()` checks `customer_dairy_memberships` + `users`, **ignoring `customer_buyer_memberships`**! Deleting last Farmer account can revoke devices while user is still an active `MILK_BUYER`. | **NO (GAP)** | `AccountDeletionService.ts:1288-1318` |
| **Device Recovery Routing Bug** | **BUG**: `device-recovery.tsx:100-104` checks `selectable.length === 1` and routes only `STAFF` or `/(main)` — **missing `MILK_BUYER` → `/(buyer)` branch**! | **BUG** | `src/app/(auth)/device-recovery.tsx:100-104` |
| **Buyer Device Security UI** | **GAP**: No Device Security screen linked inside `(buyer)/profile.tsx`. | **GAP** | `src/app/(buyer)/profile.tsx` |

### 1.2 Kiosk Station Device Auth (`devices.routes.ts`)
- `POST /api/v1/devices/register`, `POST /api/v1/devices/revoke` (admin/manager roles).
- `POST /api/v1/devices/heartbeat` (rejects `FARMER_CUSTOMER` with 403).
- `DeviceChallengeService`: 60 s single-use challenge in `device_auth_challenges`, `FOR UPDATE`, max 3 failed attempts, `HMAC-SHA256(SHA256(deviceToken), deviceId:challenge)`.
- Calibration endpoints: `GET/PUT/POST /api/v1/devices/:deviceId/calibration/{config,passcodes,developer-mode,adjustments,adjustments/:auditId/confirm,auto-sequence,keypad-audit,audit}`.

---

## 2. Face Recognition & Biometric Architecture

### 2.1 Bundled Models vs Actual Inference Path (`SOURCE VERIFIED`)
| Component | Path / Asset | Details | Actual Runtime Role |
|---|---|---|---|
| **YuNet Detection Model** | `assets/models/face_detection_yunet_2023mar.onnx` | **232,589 bytes**; `[1, 3, 640, 640]` BGR FP32 (`manifest.ts`) | **Bundled asset, NOT run on-device via Metro!** |
| **SFace Recognition Model** | `assets/models/face_recognition_sface_2021dec_int8.onnx` | **9,896,933 bytes**; `[1, 3, 112, 112]` BGR INT8, 128-D L2-normalized, cosine threshold `0.363` | **Bundled asset, NOT run on-device via Metro!** |
| **Metro Shims** | `metro.config.js:25-34` → `src/face-ai/ort-shim.ts` + `empty-shim.ts` | Redirects `onnxruntime-web` and `onnxruntime-node` to stub returning `{}` | Prevents native bundle crash; **disables on-device ONNX** |
| **Local Wrappers** | `src/face-ai/yunet-detector.ts`, `sface-embedder.ts` | Only load `onnxruntime-node` in Node/Jest or expect `globalThis.ort` | Return `{ faces: [] }` / throw `MODEL_NOT_LOADED` if unloaded |
| **Actual Enrollment Pipeline** | `src/features/registration/faceEnrollmentService.ts` (1003 lines) | Checks `GET /identity/face/readiness` (fallback `/health/live` on 404/403 `UNMAPPED_IDENTITY`), captures **5 photos** (`REQUIRED_FACE_SAMPLES = 5`) via `expo-camera` `takePictureAsync`, posts each to **server** `POST /identity/face/detect-and-embed`, averages & L2-normalizes 128-D vector, submits `POST /customers/register` or `POST /customers/:id/biometrics/update` | **Server-side inference** (client `faceRecognitionModelAvailable` hardcoded `false` in `detectExpoHardwareCapabilities`) |
| **UI Overlay Bug** | `src/app/(onboarding)/face-enroll.tsx:62` | `faceDetected` state initialized to **`true`** and never dynamically updated | Users see static "face detected" overlay without real-time camera detection |
| **Alignment Threshold Discrepancy** | `src/face-ai/preprocessor.ts:77 vs 86` | Comment states `angle must be < 15 degrees`, code checks `if (angleDeg > 18)` | Minor spec/code mismatch |
| **Backend Encryption Mismatch** | `Aes256GcmBiometricEncryptor.ts` (128-D) vs `src/biometric/encryption.ts` (512-D) | Both use AES-256-GCM (12B IV, 16B tag, AAD `DFARM:CUST=${id}:MODEL=${ver}`), but expect different vector dimensions | `BiometricService` checks `model.embeddingDimension * 4` dynamically |
| **Identification Engine** | `P07FaceEngineAdapter` (`modules/identification/face-engine.adapter.ts:26-43`) | `isEngineInitialized = false` by default → returns `P07_FACE_ENGINE_UNAVAILABLE` | Falls back in state machine to `WAITING_FOR_RFID` → `WAITING_FOR_SUPERVISOR` |

### 2.2 Face Template 3-Template Limit Rule Verification (`SOURCE VERIFIED`)

| Intended Rule | Actual Backend Implementation | Match? | Risk / Gap |
|---|---|---|---|
| **Maximum 3 face templates per customer identity** | DB constraint `uq_active_customer_face_template`: UNIQUE `(customer_id, model_version_id) WHERE status='ACTIVE'` (max 1 per model). Code `BiometricRepository.saveFaceEnrollment` (`biometric.repository.ts:309-334`) sets `MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3`, **silently superseding** oldest active templates across models rather than returning `409`. | **PARTIAL** | Does not block/alert user on 4th template — silently supersedes oldest |
| **Prevent duplicate face registration / reinstall bypass** | **NOT implemented!** Zero cross-customer or reinstall embedding deduplication in `BiometricService`, `BiometricRepository`, or `UpdateCustomerBiometricsUseCase`. | **NO (GAP)** | Re-enrollment/new customer with same face is not blocked server-side |
| **Offline biometric storage** | Prohibited everywhere (`BIOMETRIC_DATA` Tier 5; server returns `BIOMETRIC_OFFLINE_SYNC_PROHIBITED`). | **YES** | Verified both client & server |
| **Biometric update idempotency** | `biometricUpdateIdempotencyStore` is **in-memory only** (15m TTL, max 1000) in `customers.routes.ts`. Client `faceEnrollmentService.ts` generates idempotency key with `Math.random()`. | **PARTIAL / GAP** | Lost on backend restart |
| **Face-AI unit test coverage** | Only `selectPrimaryNearestFace` is tested (`d6-native-hardware-transport.test.ts`). Zero tests for `YuNetDetector`, `SFaceEmbedder`, or `runFaceDiagnostics`. | **GAP** | Only `diagnostics.ts` uses server endpoints when `imageBase64` provided |

---

## 3. Native Android Hardware Transport (`DfarmHardwareTransportModule.kt`)

Registered in `MainApplication.kt` via `DfarmHardwareTransportPackage()`. Orchestrated by `src/hardware/nativeAndroidTransport.ts` (636 L) and `src/hardware/collectionHardwareService.ts` (818 L).

| Hardware / Integration | Connection / Protocol | Data Format / UUIDs | Permissions Required (`AndroidManifest.xml`) | Error / Reconnect / Offline Buffering | Notable Findings / Bugs |
|---|---|---|---|---|---|
| **Milk Analyzer (EKOMILK) / ESP32 Bridge via BLE** | BLE GATT Nordic UART Service (`DfarmHardwareTransportModule.kt`, 1044 L) | Service `6e400001-b5a3-f393-e0a9-e50e24dcca9e`, RX `6e400002-...`, CCCD `0x2902`, MTU `247`, connect timeout `15s`, write queue max `4`. **RX write strictly restricted** to keypad regex `^KEY\|[1-9][0-9]{0,9}\|(MODE\|UP\|DOWN\|OK)$`. `EkomilkStreamDecoder`: KAM98_2A 29-digit ASCII & documented KV. `Esp32BridgeClientCoordinator`: CRC-16 + tenant/center trust. | `BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN` (`neverForLocation`), `BLUETOOTH`/`BLUETOOTH_ADMIN` (≤SDK 30), `ACCESS_FINE_LOCATION`/`COARSE_LOCATION`, `bluetooth_le` (`required=false`) | Max **3 auto-reconnect attempts**. `onHostPause()` stops BLE scan; `onHostDestroy()` disconnects BLE. No offline business queue buffering active (allowlist lock). | Physical analyzer BLE comms **`NOT VERIFIED`** |
| **Weighing Scale** | `ScaleStreamAdapter` (via BLE/serial abstraction) | Parsed stream reading (`receivedAtMs`) | Same BLE / USB permissions | Reconnect managed by orchestrator | Physical scale **`NOT VERIFIED`** |
| **USB OTG Serial** | `listUsbSerialDevices` (`PendingIntent` permission prompt) | Enumeration only (`android.hardware.usb.host`, `required=false`) | USB runtime permission dialog | **GAP**: No full USB serial read/write stream methods exist inside `DfarmHardwareTransportModule.kt`! | Enumeration only — **`PARTIALLY IMPLEMENTED`** |
| **RFID Reader** | `RfidScanAdapter` (USB HID keyboard wedge) | Card UID string, **2.5 s debounce** | HID keyboard input (no extra permission) | Online backend lookup `/api/v1/rfid/lookup`, `/assign`, `/mark-lost`, `/unassign` (`uq_active_card_assignment`, `uq_active_customer_card`) | `modules/rfid/rfid.routes.ts` unmounted (active route is `presentation/routes/rfid.routes.ts`). Physical reader **`NOT VERIFIED`** |
| **Thermal Printer (ESC/POS)** | Bluetooth SPP (`printEscPosBluetooth`) | RFCOMM UUID `00001101-0000-1000-8000-00805F9B34FB` | `BLUETOOTH_CONNECT` | Closes socket in `onHostDestroy()` | **INCONSISTENCY**: `getTransportCapabilities` hardcodes `verifiedOnPhysicalHardware: false`, whereas `printEscPosBluetooth` hardcodes `verifiedOnPhysicalHardware: true` on socket flush! |
| **Camera** | `expo-camera` (`~58.0.14`, `recordAudioAndroid: false`) | Still capture (`takePictureAsync`) for 5 face samples; staff scan screen | `CAMERA` | Shows permission prompt / error fallback | Physical camera runtime **`NOT VERIFIED`** |
| **Location / GPS** | `expo-location` (`~58.0.22`) | Lat/Lng for dairy discovery & buyer delivery address | `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | Manual coord entry / drag fallback | Google Maps API key missing in `.env` (`EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`) |
| **Image / Document Picker** | `expo-image-picker` (`~58.0.10`), `expo-document-picker` (`~58.0.5`) | Rate chart OCR images, support ticket attachments, Dairy Store product images | `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE` (≤SDK 32) | Upload error handling | Android 13+ scoped storage behavior **`NOT VERIFIED`** |
| **Biometric Auth (OS Fingerprint/FaceID)** | `USE_BIOMETRIC` permission declared in `AndroidManifest.xml:11` | **NO `expo-local-authentication` dependency** found in `package.json` | `USE_BIOMETRIC` (unused?) | N/A | Flag for Prompt 4 permission minimization review |
| **SMS Dispatch** | `src/services/smsService.ts` | Intentionally disabled stub | N/A | Server-only OTP via `DoveOtpService` | `DISABLED INTENTIONALLY` |
| **OTA Updates** | `expo.modules.updates.ENABLED=false` (`gradle.properties`) | Disabled | N/A | Store/APK manual updates only | `DISABLED INTENTIONALLY` |

---

## 4. Android Native Build & Security Flags (`android/gradle.properties` & `build.gradle`)
- `newArchEnabled=true`, `hermesEnabled=true`, `edgeToEdgeEnabled=true`
- `android.enableMinifyInReleaseBuilds=true`
- `expo.sqlite.useSQLCipher=true`
- `EX_DEV_CLIENT_NETWORK_INSPECTOR=true`
- `reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64`
- `validateReleaseSigning` blocks debug keystore on release builds
- `usesCleartextTraffic: !isProduction` (`app.config.ts:18`)
- `supportsTablet: false`, `screenOrientation="portrait"`, `launchMode="singleTask"`, `scheme="dfarm"`
- `android:allowBackup="true"` with `secure_store_backup_rules.xml` & `secure_store_data_extraction_rules.xml` (excludes `sharedpref/SecureStore` only — does NOT exclude `database/`)
- Evidence: `SOURCE VERIFIED`.
