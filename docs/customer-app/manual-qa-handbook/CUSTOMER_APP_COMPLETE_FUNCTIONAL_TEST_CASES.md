# DFarm Customer Mobile App — Complete Functional Test Cases Reference (Prompt 3)

This catalogue pairs all **111** permanent `CM-*` IDs (`CUSTOMER_APP_AUTOMATED_TEST_MATRIX.md`) with executable Prompt 3 functional test groups and the RFC-4180 spreadsheet `CUSTOMER_APP_MANUAL_TEST_EXECUTION_SHEET.csv` (**111 rows** — 1 row per `CM-*` ID + exact 14 required columns).

## Core End-to-End Test Groups

| Group | `TC` Range | Covered `CM-*` IDs | Key Verified / Blocked Scenarios |
|---|---|---|---|
| **G1: Boot, Splash & Locale** | `TC-P3-001..003` | `CM-SPLASH-001..003` | Video asset (`res/oa.mp4` 3.2 MB), cold auth redirect, locale hydration (`BUG-P2-029`) |
| **G2: Unified & Legacy Auth** | `TC-P3-004..013` | `CM-AUTH-001..007`, `CM-LEGACY-AUTH-001..003` | `pg-mem` unified auth (7/7 PASS), single-flight 401 refresh, live `401`/`400`, legacy device-bind gap |
| **G3: Personal Devices & Recovery** | `TC-P3-014..017` | `CM-DEV-001..004` | 2-device cap (`pg-mem` 7/7 PASS), `MILK_BUYER` recovery bug (`BUG-P2-013`), deletion buyer gap (`BUG-P2-020`), unused `USE_BIOMETRIC` (`BUG-P2-003`) |
| **G4: Onboarding & Face Biometrics** | `TC-P3-018..026` | `CM-DAIRY-001`, `CM-ONB-001..003`, `CM-FACE-001..005` | Live `/dairies/nearby` `200`, rejected re-apply bug (`BUG-P2-014`), 0 `.onnx` in APK, readiness `401` (`BUG-P2-027`), max-3 silent supersede, no dedup |
| **G5: Farmer Passbook & Support** | `TC-P3-027..046` | `CM-HOME-*`, `CM-COL-*`, `CM-BILL-*`, `CM-LEDGER-*`, `CM-PROFILE-*`, `CM-NOTIF-001`, `CM-SUPPORT-*`, `CM-LEGAL-*` | Mixed-unit guard, PDF exports, dead `updateBankDetails`, `account-deletion-compliance` (9/9 `pg-mem` PASS), live `/privacy` & `/account-deletion` `200` |
| **G6: Buyer Fresh Milk, `hasOwnShop` & Orders** | `TC-P3-047..067` | `CM-BUYER-*` | `hasOwnShop` rule (`pg-mem` `prompt2` 4/4, `prompt3` 3/3 + unit), 12 modals missing `onRequestClose` (`BUG-P2-015`), EN-only (`BUG-P2-018`), Web-only cart (`BUG-P2-019`), `ONLINE` `503` |
| **G7: Staff Shell & 14 Operational Modules** | `TC-P3-068..090` | `CM-STAFF-*` | 5 Rules-of-Hooks bugs (`BUG-P2-008..012`), `DairyStore` `ImagePicker` breaking 4 Jest suites (`BUG-P2-001`) + missing offline guard (`BUG-P2-016`), `StockInventory` (`BUG-P2-021`), `RateCharts` (`BUG-P2-022`), `MilkCollection` (`BUG-P2-023`) |
| **G8: Hardware, BLE & Calibration** | `TC-P3-091..097` | `CM-HW-001..007` | `offline-sync-provisional-rfid-ledger` (4/4 `pg-mem`), `EkomilkCalibration` unmount bug (`BUG-P2-024`), USB enum-only, physical HW `BLOCKED` |
| **G9: SQLite, Sync, Encryption, Policy & i18n** | `TC-P3-098..111` | `CM-OFFLINE-001..009`, `CM-SYNC-001`, `CM-I18N-001`, `CM-SMS-001`, `CM-UPD-001`, `CM-PUSH-001` | Disk `node:sqlite` **18/18 PASS**, APK SQLCipher statically linked (`SQLCipher=159/171`), `phase5-offline-outbox-idempotency` (5/5 `pg-mem`), `BUG-P3-001` `.toFixed` crash, `MILK_BUYER` CHECK gap, `POST_NOTIFICATIONS` missing (`BUG-P2-004`) |

*(See `CUSTOMER_APP_MANUAL_TEST_EXECUTION_SHEET.csv` for the complete row-by-row 111-case execution sheet.)*
