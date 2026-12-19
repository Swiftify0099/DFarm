# Native Android Hardware Transports & Physical Gate Status (D6)

> **Source of truth:** [DfarmHardwareTransportModule.kt](file:///apps/dfarm-customer-app/android/app/src/main/java/com/dfarm/customer/hardware/DfarmHardwareTransportModule.kt), [DfarmHardwareTransportPackage.kt](file:///apps/dfarm-customer-app/android/app/src/main/java/com/dfarm/customer/hardware/DfarmHardwareTransportPackage.kt), [nativeAndroidTransport.ts](file:///apps/dfarm-customer-app/src/hardware/nativeAndroidTransport.ts), [collectionHardwareService.ts](file:///apps/dfarm-customer-app/src/hardware/collectionHardwareService.ts), [AndroidManifest.xml](file:///apps/dfarm-customer-app/android/app/src/main/AndroidManifest.xml)

## 1. Native Android Bridge Architecture

1. **Kotlin Native Module (`DfarmHardwareTransport`):**
   - Registered via `DfarmHardwareTransportPackage` in [MainApplication.kt](file:///apps/dfarm-customer-app/android/app/src/main/java/com/dfarm/customer/MainApplication.kt).
   - Implements `LifecycleEventListener` (`onHostPause`, `onHostDestroy`) to close BLE scanners, `BluetoothGatt` connections, and RFCOMM sockets without native handle leaks.
   - Exposes real Android capability checks (`PackageManager.FEATURE_BLUETOOTH_LE`, `FEATURE_USB_HOST`, `BluetoothAdapter.isEnabled()`, runtime permissions), USB OTG host device enumeration (`UsbManager`), BLE GATT scanning & connection (`BluetoothLeScanner` + `BluetoothGattCallback` emitting `dfarmBleDataFrame` / `dfarmHardwareState`), and ESC/POS Bluetooth SPP RFCOMM printing (`UUID 00001101-0000-1000-8000-00805F9B34FB`).
2. **Permissions & Optional Features (`AndroidManifest.xml` / `app.json`):**
   - Declares Android 12+ (`API 31+`) `BLUETOOTH_SCAN` (`neverForLocation`) & `BLUETOOTH_CONNECT`, legacy `BLUETOOTH`/`BLUETOOTH_ADMIN` (`maxSdkVersion="30"`), and non-required hardware features (`android.hardware.bluetooth_le` & `android.hardware.usb.host` with `required="false"`).
3. **Fail-Closed TS Adapter (`nativeAndroidTransport.ts`):**
   - Reports exact runtime availability (`isLinked()`) — never fabricates `true` in Node, Web, or unlinked builds.

## 2. Biometric & Security Invariants

- **Single-Target Nearest Face:** [selectPrimaryNearestFace](file:///apps/dfarm-customer-app/src/face-ai/yunet-detector.ts) selects only the foreground face with the largest bounding box area above confidence threshold (`>= 0.65`), avoiding bystander false matches.
- **Template Cap (`<= 3`):** [BiometricRepository](file:///services/backend/src/modules/biometrics/biometric.repository.ts) enforces `MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3`.
- **Zero Raw Biometric Leakage:** Diagnostic payloads and native transport logs strip PII and never emit biometric vectors or offline templates.

## 3. Physical Hardware Gate Status

- **Software & Kotlin Compilation:** Verified (`:app:compileDebugKotlin` build succeeds, mocked transport & protocol simulator Jest tests pass).
- **ESP32 Firmware & Physical Peripherals:** **No ESP32 firmware source exists in the repository**, and physical RS232 EKOMILK analyzer, MAX3232 converter, ESP32 bridge, scale, RFID reader, and thermal printer remain **pending physical hardware testing** (`verifiedPhysicalHardwareCount = 0`).
