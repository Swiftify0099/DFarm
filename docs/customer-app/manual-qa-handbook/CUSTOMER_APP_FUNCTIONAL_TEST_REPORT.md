# DFarm Customer Mobile App — Functional Test Report (Prompt 3)

> **Branch**: `fix/category-aware-milk-measurement-parity` | **Commit**: `4e442b222145177eef9f2469b0224e90670b41c0` | **App**: `apps/dfarm-customer-app`  
> **Scope Note**: Read-only on application source code (`0` modifications). Functional verification combines: (a) Prompt 2 Jest suite (37/41 suites, 180/180 assertions PASS), (b) Prompt 3 isolated disk `node:sqlite` + `SyncCoordinator` + policy + Gorilla harness (**18/18 PASS**), (c) backend Express + `pg-mem` integration suites, (d) APK binary inspection, and (e) safe read-only live HTTP probes. **Android native UI runtime = `BLOCKED`** (`BUG-P2-005`).

## 1. Execution Rollup Across All **111** `CM-*` Functionalities (`CUSTOMER_APP_MANUAL_TEST_EXECUTION_SHEET.csv`)

| Status | Count | % (`n/111`) | Notes |
|---|---:|---:|---|
| **`PASS`** (Engine / Jest / `pg-mem` / HTTP — Android UI pending) | **48** | **43.2% (`48/111`)** | Verified at logic/API/local-DB/unit layer |
| **`FAIL`** | **14** | **12.6% (`14/111`)** | 4 Jest suite breaks (`BUG-P2-001`), 5 Hooks bugs (`BUG-P2-008..012`), recovery/re-apply/modal-back bugs |
| **`BLOCKED`** | **40** | **36.0% (`40/111`)** | Blocked by Android device/RAM (`BUG-P2-005`), synthetic live auth, or physical hardware |
| **`NOT RUN`** | **1** | **0.9% (`1/111`)** | `CM-OFFLINE-001` (binary SQLCipher proven in APK; live Android open pending) |
| **`NOT APPLICABLE`** | **8** | **7.2% (`8/111`)** | Disabled/backend-only/unimplemented features |
| **TOTAL** | **111** | **100% (`111/111` mapped)** | Zero omissions, zero duplicate IDs |

## 2. Module Readiness Verdict (Prompt Section 18)

| Workflow / Area | Classification | Why |
|---|---|---|
| Unified Auth & 2-Device Limit (`M02`, `M04`) | **`PARTIALLY VERIFIED`** | `pg-mem` 7/7 + Jest PASS; `device-recovery` `MILK_BUYER` bug (`BUG-P2-013`), deletion buyer gap (`BUG-P2-020`), Android UI blocked |
| Public Legal & Account Deletion (`M11`) | **`PARTIALLY VERIFIED`** | `pg-mem` 9/9 + live `200` HTML/policy; `BUG-P2-020` open |
| Farmer Onboarding & Face (`M05`, `M06`) | **`FAILED` / `BLOCKED`** | Rejected re-apply drops params (`BUG-P2-014`); readiness `401` (`BUG-P2-027`); 0 `.onnx` in APK; no dedup |
| Farmer Passbook / Bills / Ledger / Support (`M07–M10`) | **`PARTIALLY VERIFIED`** | Unit/logic tests PASS; `updateBankDetails` dead; PDF/profile tests blocked by `BUG-P2-001` |
| Buyer Fresh Milk & `hasOwnShop` (`M12–M14`) | **`PARTIALLY VERIFIED`** | Backend `pg-mem` + unit rules verify Fresh Milk independent of `hasOwnShop`; EN-only, Web-only cart, 12 modal back bugs, `ONLINE` `503` |
| Staff 14 Modules (`M15–M16`) | **`FAILED`** | **5 Rules-of-Hooks bugs (`CRITICAL`)** + `DairyStore` `ImagePicker` breaking 4 Jest suites (`BUG-P2-001`) + missing offline guard |
| Hardware / BLE / Calibration (`M17`) | **`BLOCKED`** | Unit/mocked + `pg-mem` RFID (4/4) PASS; 0 physical devices; `EkomilkCalibration` unmount bug |
| Local SQLite Integrity (`M18`) | **`PARTIALLY VERIFIED`** | `node:sqlite` **18/18 PASS** + APK SQLCipher statically linked; Android `expo-sqlite` runtime pending; `MILK_BUYER` CHECK gap |
| Offline Sync Engine (`M18`) | **`PARTIALLY VERIFIED`** | Engine + `pg-mem` `phase5` (5/5) + `offline-sync` (4/4) PASS; **UI unwired + allowlist lock**; `d4` timed out 90s; Render cold start >25s |
| Push Notifications (`M18`) | **`NOT IMPLEMENTED`** | Backend routes unmounted + `POST_NOTIFICATIONS` missing (`BUG-P2-004`) |
