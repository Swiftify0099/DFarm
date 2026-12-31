# DFarm Customer Mobile App — Device, Face & Hardware Flow Test Report (Prompt 3)

## 1. Personal Device Sessions & 2-Device Limit (`pg-mem` + Express!)
- **`unified-auth-and-device-security.test.mjs`**: **`PASS (7/7, 0 fail)`** — real backend HTTP + `pg-mem` verification of unified OTP, `PRIMARY` + `SECONDARY` 2-device cap, 3rd device rejection, revocation session invalidation, recovery, and cross-role device isolation!
- **Known Gaps Carried Forward**:
  - **`BUG-P2-013` (`HIGH`)**: `device-recovery.tsx:100-104` missing `MILK_BUYER` → `/(buyer)` redirect.
  - **`BUG-P2-020` (`HIGH`)**: `AccountDeletionService.ts:1288-1318` ignores `customer_buyer_memberships` when revoking devices on account deletion.
  - Legacy `/auth/customer/verify-otp` skips personal device binding.
  - Buyer profile has no Device Security UI link.
  - Real 2-phone / 3-phone physical test: **`BLOCKED`** (safety: never touch real owner devices).

## 2. Face Recognition & Biometric Flows
- **Binary Proof**: **`0` `.onnx` model files** inside `app-release.apk` and `app-debug.apk` — confirms 100% server-side YuNet + SFace inference (Metro shims `ort-shim.ts`).
- **Live Probe Gap (`BUG-P2-027`, `HIGH`, `SUSPECTED`)**: `GET /api/v1/identity/face/readiness` returned `HTTP 401`, while `faceEnrollmentService.ts:308-332` falls back to `/health/live` only on `404`/`403 UNMAPPED_IDENTITY`.
- **Duplicate/Max-3 Policy**: DB enforces 1 active per `(customer_id, model_version_id)`; code `MAX_ACTIVE_TEMPLATES_PER_CUSTOMER = 3` silently supersedes oldest active (**no 409**). **NO cross-customer / reinstall duplicate face detection (`CM-FACE-005`)**.
- **Real Camera / Biometric Enrollment**: **`NOT EXECUTED`** (safety rule: never enroll real human face templates!).

## 3. Hardware Flows (BLE EKOMILK, USB OTG, RFID, ESC/POS Printer)
- **Backend Provisional RFID / Ledger (`pg-mem`)**: `offline-sync-provisional-rfid-ledger.test.mjs` — **`PASS (4/4, 0 fail)`**!
- **Physical Hardware Tests**: **`BLOCKED`** (0 BLE analyzers, 0 USB scales/RFID readers, 0 thermal printers attached).
- **Confirmed Static Hardware Defects**: `EkomilkCalibrationSection.tsx:124` unmount calls `handleAppBackground()` disconnecting BLE (`BUG-P2-024`), keypad fires while offline, `After Value` omits `decimal-pad`, USB OTG `listUsbSerialDevices` is enum-only (`CM-HW-005`), ESC/POS `verifiedOnPhysicalHardware` contradiction (`CM-HW-004`), `HardwareDiagnosticsPanel` `Revoke` lacks confirm modal.
