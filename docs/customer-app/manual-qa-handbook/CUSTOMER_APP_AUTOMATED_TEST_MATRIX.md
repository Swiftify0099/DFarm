# DFarm Customer Mobile App — Complete Automated Test Matrix (All 111 `CM-*` IDs)

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Denominator**: **111** unique `CM-*` Functionality IDs from Prompt 1 (`CUSTOMER_APP_FUNCTIONALITY_STATUS_REGISTER.md`).  
> **Honesty Rule**: `PASS` = executed Jest unit/integration assertion OR executed live HTTP probe passed (NOT native Android UI!). Android native UI runtime = **`BLOCKED`** across all screens (`Pixel_9_Pro_XL_API_Baklava` 15.5 GB > 7.35 GB host RAM, 0 USB devices). Tests inside the 4 failed Jest suites are marked **`FAIL`** (`BUG-P2-001` `expo-image-picker` import error) or **`BLOCKED`** where dependent.

## Exact Disposition Rollup (Total = **111** `CM-*` IDs)

| Prompt 2 Disposition | Meaning | Count |
|---|---|---:|
| `PASS` | Executed Jest test suite(s) / TypeScript / safe live HTTP probe passed (Android runtime still `BLOCKED`) | **46** |
| `FAIL` | Real executed Jest failure (`BUG-P2-001`) OR confirmed critical/high defect blocking flow | **9** |
| `TEST CREATED` | Maestro YAML flow created (NOT executed — blocked by host RAM / missing Maestro) | **10** |
| `BLOCKED` | Needs Android device/emulator, live synthetic auth token, or physical hardware | **31** |
| `MANUAL TEST REQUIRED` | Needs visual inspection, physical camera/BLE/printer, or real user UX evaluation | **7** |
| `NOT AUTOMATABLE – REASON DOCUMENTED` | Server-only/disabled/placeholder stub with no active client execution path | **8** |
| **TOTAL** | **100% of Prompt 1 Functionality IDs Mapped** | **111** |

*(Programmatically verified across all 111 rows below: 0 duplicates, exact sum = 111.)*

---

## Full 111-Row Mapping (`M01`–`M18`)

| Func ID | Mod | Feature / Screen | Test ID | Type | Role | Disposition | Android Runtime | Evidence / Suite | Bug ID |
|---|---|---|---|---|---|---|---|---|---|
| `CM-SPLASH-001` | M01 | Splash video & branding | `TC-P2-001` | Jest + Maestro | All | `PASS` | BLOCKED | `splash-screen-video.test.ts` (4/4) + `01_splash...yaml` | — |
| `CM-SPLASH-002` | M01 | Cold-start auth hydration & redirect | `TC-P2-002` | Jest + Maestro | All | `BLOCKED` | BLOCKED | `phase4-2-shell` FAIL (`BUG-P2-001`) + `01_splash...yaml` | `BUG-P2-001` |
| `CM-SPLASH-003` | M01 | Cold-start locale hydration | `TC-P2-003` | Jest + Maestro | All | `PASS` | BLOCKED | `phase4-6-localization-parity` (5/5) + `01_splash...yaml` | `BUG-P2-029` |
| `CM-AUTH-001` | M02 | Unified OTP request | `TC-P2-004` | Jest + Auth | All | `PASS` | BLOCKED | `unified-auth-and-devices` (6/6); live OTP blocked | — |
| `CM-AUTH-002` | M02 | Unified OTP verify & resolution | `TC-P2-005` | Jest + Auth | All | `PASS` | BLOCKED | `unified-auth-and-devices` (6/6); live OTP blocked | — |
| `CM-AUTH-003` | M02 | Multi-role account context chooser | `TC-P2-006` | Jest | Multi | `FAIL` | BLOCKED | `phase4-2-shell-and-permissions` failed to compile | `BUG-P2-001` |
| `CM-AUTH-004` | M02 | Staff multi-dairy selector | `TC-P2-007` | Jest | Staff | `FAIL` | BLOCKED | `phase4-2-shell-and-permissions` failed to compile | `BUG-P2-001` |
| `CM-AUTH-005` | M02 | Single-flight 401 refresh & logout | `TC-P2-008` | Jest + HTTP | All | `PASS` | BLOCKED | `auth-401-refresh` (2/2) + 13 live `401` probes | — |
| `CM-AUTH-006` | M02 | Staff invite validate/OTP/activate | `TC-P2-009` | Jest + HTTP | Staff | `PASS` | BLOCKED | `api-error-extraction` (2/2) + live `400 MISSING_TOKEN` | — |
| `CM-AUTH-007` | M02 | Fail-closed route guard & perms | `TC-P2-010` | Jest | All | `PASS` | BLOCKED | `phase4-2-1-actor-isolation` (7/7), `phase4-4-1` (6/6) | — |
| `CM-LEGACY-AUTH-001` | M03 | Legacy Farmer OTP request | `TC-P2-011` | Jest | Farmer | `PASS` | BLOCKED | `normalizers-and-auth` (3/3) | — |
| `CM-LEGACY-AUTH-002` | M03 | Legacy Farmer OTP verify (no dev bind) | `TC-P2-012` | Auth Audit | Farmer | `BLOCKED` | BLOCKED | Live OTP blocked; gap noted | — |
| `CM-LEGACY-AUTH-003` | M03 | Farmer dairy switch (`select-dairy`) | `TC-P2-013` | Jest | Farmer | `PASS` | BLOCKED | `normalizers-and-auth` (3/3) | — |
| `CM-DEV-001` | M04 | View active devices & alerts | `TC-P2-014` | Jest + HTTP | Farmer/Staff | `PASS` | BLOCKED | `unified-auth-and-devices` (6/6) + live `401` | — |
| `CM-DEV-002` | M04 | Revoke `SECONDARY` device | `TC-P2-015` | Jest | Farmer/Staff | `PASS` | BLOCKED | `unified-auth-and-devices` (6/6); live revoke forbidden | `BUG-P2-020` |
| `CM-DEV-003` | M04 | Primary device OTP recovery | `TC-P2-016` | Static/Route | All | `FAIL` | BLOCKED | Missing `MILK_BUYER` → `/(buyer)` redirect L100-104 | `BUG-P2-013` |
| `CM-DEV-004` | M04 | Persistent install ID & credential | `TC-P2-017` | Jest + APK | All | `PASS` | BLOCKED | `phase7-web-storage-security` (1/1) + `aapt` check | `BUG-P2-003` |
| `CM-DAIRY-001` | M05 | Public nearby dairy discovery | `TC-P2-018` | HTTP Live | Public | `PASS` | BLOCKED | Live `200` w/ & w/o coords (2,037–2,315 ms) | — |
| `CM-ONB-001` | M05 | Farmer self-registration form | `TC-P2-019` | Jest | Guest | `PASS` | BLOCKED | `phase4-2-1-1-registration-identity` (2/2) | — |
| `CM-ONB-002` | M05 | Pending approval 10s poll | `TC-P2-020` | Manual/Live | Guest | `BLOCKED` | BLOCKED | Needs synthetic pending account | — |
| `CM-ONB-003` | M05 | Rejected re-apply navigation | `TC-P2-021` | Static/Route | Guest | `FAIL` | BLOCKED | Drops `dairyId`/`dairyName`/`mobileNumber` L68 | `BUG-P2-014` |
| `CM-FACE-001` | M06 | Onboarding 5-sample face enroll | `TC-P2-022` | HTTP + Cam | Guest | `BLOCKED` | BLOCKED | No camera/real face; live readiness `401` | `BUG-P2-027` |
| `CM-FACE-002` | M06 | Authenticated update face | `TC-P2-023` | Cam/Auth | Farmer | `BLOCKED` | BLOCKED | No biometric fixture or auth token | — |
| `CM-FACE-003` | M06 | On-device YuNet/SFace ONNX | `TC-P2-024` | N/A | N/A | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Intentionally shimmed via `ort-shim.ts` | — |
| `CM-FACE-004` | M06 | Face diagnostics tool | `TC-P2-025` | Manual | Dev/Staff | `MANUAL TEST REQUIRED` | BLOCKED | Needs live camera + backend model | — |
| `CM-FACE-005` | M06 | Cross-customer/reinstall face dedup | `TC-P2-026` | N/A | N/A | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Not implemented on backend | — |
| `CM-HOME-001` | M07 | Farmer home KPIs & unit guard | `TC-P2-027` | Jest + HTTP | Farmer | `PASS` | BLOCKED | `member-home-collection-redesign` (8/8) + live `401` | — |
| `CM-HOME-002` | M07 | Farmer SSE realtime (8s poll) | `TC-P2-028` | Live Auth | Farmer | `BLOCKED` | BLOCKED | Needs live authenticated session | — |
| `CM-HOME-003` | M07 | Member sponsored ad slot | `TC-P2-029` | Jest | Farmer | `PASS` | BLOCKED | `member-home-collection-redesign` (clean `null`) | — |
| `CM-COL-001` | M08 | Collection history list & filters | `TC-P2-030` | Jest + HTTP | Farmer | `PASS` | BLOCKED | `member-home-collection-redesign` (8/8) + live `401` | — |
| `CM-COL-002` | M08 | Collection detail & receipt modal | `TC-P2-031` | Jest | Farmer | `PASS` | BLOCKED | `cross-app-collection-rate-parity` (8/8) | — |
| `CM-COL-003` | M08 | Milk diary PDF export | `TC-P2-032` | Jest | Farmer | `FAIL` | BLOCKED | `phase4-6-screens-formatting-security` failed compile | `BUG-P2-001` |
| `CM-BILL-001` | M09 | Monthly bills list & detail | `TC-P2-033` | Jest + HTTP | Farmer | `PASS` | BLOCKED | `normalizers-and-auth` (3/3) + live `401` | — |
| `CM-BILL-002` | M09 | Bill PDF download | `TC-P2-034` | Live Auth | Farmer | `BLOCKED` | BLOCKED | Needs authenticated bill ID | — |
| `CM-LEDGER-001` | M09 | Ledger balance & entries | `TC-P2-035` | Jest | Farmer | `PASS` | BLOCKED | `normalizers-and-auth` (3/3) | — |
| `CM-LEDGER-002` | M09 | Farmer advance request form | `TC-P2-036` | Jest | Farmer | `PASS` | BLOCKED | `customer-operations` (4/4) | — |
| `CM-LEDGER-003` | M09 | Annual bonus view & PDF | `TC-P2-037` | Live Auth | Farmer | `BLOCKED` | BLOCKED | Needs authenticated bonus allocation | — |
| `CM-PROFILE-001` | M10 | View Farmer profile | `TC-P2-038` | Jest | Farmer | `BLOCKED` | BLOCKED | Covered inside failed `phase4-6-screens` suite | `BUG-P2-001` |
| `CM-PROFILE-002` | M10 | Edit profile / bank details | `TC-P2-039` | N/A | Farmer | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Backend-only; UI missing (`useProfile.ts:73` dead) | — |
| `CM-PROFILE-003` | M10 | In-app Delete Account (ticket) | `TC-P2-040` | Live Auth | Farmer | `BLOCKED` | BLOCKED | Needs synthetic Farmer session | — |
| `CM-PROFILE-004` | M10 | App diagnostics & ring buffer | `TC-P2-041` | Android UI | Farmer | `BLOCKED` | BLOCKED | Needs Android device/AVD | — |
| `CM-NOTIF-001` | M10 | Farmer notifications (last 50) | `TC-P2-042` | HTTP Live | Farmer | `PASS` | BLOCKED | Live `401` auth gate verified; push missing | `BUG-P2-004` |
| `CM-SUPPORT-001` | M10 | Farmer view tickets & KB | `TC-P2-043` | Jest | Farmer | `PASS` | BLOCKED | `support-071-operations` (2/2) | — |
| `CM-SUPPORT-002` | M10 | Farmer create ticket + attachment | `TC-P2-044` | Live Auth | Farmer | `BLOCKED` | BLOCKED | Write blocked on live | — |
| `CM-LEGAL-001` | M11 | Public Privacy Policy routes | `TC-P2-045` | Jest + HTTP + M | Public | `PASS` | BLOCKED | `account-deletion-compliance` (4/4), live `200`, `05_public...yaml` | — |
| `CM-LEGAL-002` | M11 | Public Account Deletion & status | `TC-P2-046` | Jest + HTTP + M | Public | `PASS` | BLOCKED | `account-deletion-compliance` (4/4), live `200`, `05_public...yaml` | `BUG-P2-020` |
| `CM-BUYER-HOME-001` | M12 | Buyer home (`hasOwnShop` rule) | `TC-P2-047` | Jest + M | Buyer | `TEST CREATED` | BLOCKED | `prompt4-buyer-app` (3/3) + `04_buyer...yaml` | `BUG-P2-018` |
| `CM-BUYER-CAT-001` | M12 | Buyer explore/search/filter | `TC-P2-048` | Jest + M | Buyer | `TEST CREATED` | BLOCKED | `buyer-ui-rules` (5/5) + `04_buyer...yaml` | `BUG-P2-015,018` |
| `CM-BUYER-CAT-002` | M12 | Buyer self-registration | `TC-P2-049` | N/A | N/A | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Not implemented (admin-provisioned only) | — |
| `CM-BUYER-PROD-001` | M12 | Product detail view | `TC-P2-050` | Maestro | Buyer | `BLOCKED` | BLOCKED | Needs synthetic buyer session | `BUG-P2-018` |
| `CM-BUYER-PROD-002` | M12 | Buyer favorites (memory-only) | `TC-P2-051` | Android UI | Buyer | `BLOCKED` | BLOCKED | Frontend-only; lost on restart | `BUG-P2-019` |
| `CM-BUYER-CART-001` | M13 | Mixed-seller cart (Web LS only) | `TC-P2-052` | Jest | Buyer | `PASS` | BLOCKED | `prompt4-buyer-app-and-cart` (3/3) | `BUG-P2-019` |
| `CM-BUYER-CART-002` | M13 | Cart live price/stock refresh | `TC-P2-053` | Live Auth | Buyer | `BLOCKED` | BLOCKED | Needs buyer auth session | — |
| `CM-BUYER-ADDR-001` | M13 | View & select delivery addresses | `TC-P2-054` | Live Auth | Buyer | `BLOCKED` | BLOCKED | Needs buyer auth session | `BUG-P2-018` |
| `CM-BUYER-ADDR-002` | M13 | Address CRUD + GPS + manual | `TC-P2-055` | Static/Live | Buyer | `FAIL` | BLOCKED | Modal missing `onRequestClose` + EN Alert | `BUG-P2-015,018` |
| `CM-BUYER-ADDR-003` | M13 | Google Maps pin drop | `TC-P2-056` | Jest | Buyer | `PASS` | BLOCKED | `buyer-map-config` (2/2); key missing in `.env` | — |
| `CM-BUYER-CHK-001` | M13 | Checkout quote & COD place order | `TC-P2-057` | Jest | Buyer | `PASS` | BLOCKED | `prompt5-buyer-orders` (2/2); live write blocked | `BUG-P2-018` |
| `CM-BUYER-CHK-002` | M13 | Buyer ONLINE payment gateway | `TC-P2-058` | N/A | Buyer | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Unconfigured (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`) | — |
| `CM-BUYER-ORD-001` | M14 | Buyer orders list & filters | `TC-P2-059` | Jest + M | Buyer | `TEST CREATED` | BLOCKED | `prompt5-buyer-orders` (2/2) + `04_buyer...yaml` | `BUG-P2-018` |
| `CM-BUYER-ORD-002` | M14 | Buyer order detail view | `TC-P2-060` | Live Auth | Buyer | `BLOCKED` | BLOCKED | Needs synthetic buyer order | `BUG-P2-018` |
| `CM-BUYER-ORD-003` | M14 | Cancel buyer order modal | `TC-P2-061` | Static/Live | Buyer | `FAIL` | BLOCKED | 2 modals missing `onRequestClose` | `BUG-P2-015` |
| `CM-BUYER-SUB-001` | M14 | View subscriptions & runs | `TC-P2-062` | Jest | Buyer | `PASS` | BLOCKED | `prompt5-buyer-orders` (2/2) | `BUG-P2-018` |
| `CM-BUYER-SUB-002` | M14 | Create COD subscription (12 cap) | `TC-P2-063` | Static/Live | Buyer | `FAIL` | BLOCKED | 2 modals missing `onRequestClose` + `.slice(0,12)` | `BUG-P2-015` |
| `CM-BUYER-SUB-003` | M14 | Pause/resume/skip/cancel sub | `TC-P2-064` | Live Auth | Buyer | `BLOCKED` | BLOCKED | Write blocked on live | — |
| `CM-BUYER-NOTIF-001` | M14 | Buyer in-app notifications | `TC-P2-065` | Live Auth | Buyer | `BLOCKED` | BLOCKED | Needs buyer auth session | `BUG-P2-018` |
| `CM-BUYER-PROF-001` | M14 | Buyer profile & language | `TC-P2-066` | Maestro | Buyer | `TEST CREATED` | BLOCKED | `04_buyer...yaml` (3 modals missing `onRequestClose`) | `BUG-P2-015,018,026` |
| `CM-BUYER-PROF-002` | M14 | Buyer Help & Support static modal | `TC-P2-067` | Manual | Buyer | `MANUAL TEST REQUIRED` | BLOCKED | Static placeholder modal | `BUG-P2-026` |
| `CM-STAFF-HOME-001` | M15 | Staff 7-variant role dashboards | `TC-P2-068` | Jest | Staff | `PASS` | BLOCKED | `phase4-4` (10/10), `phase4-3` (4/4), `phase4-4-1` (6/6) | — |
| `CM-STAFF-HOME-002` | M15 | Staff SSE realtime (30s poll) | `TC-P2-069` | Live Auth | Staff | `BLOCKED` | BLOCKED | Needs live staff session | — |
| `CM-STAFF-HOME-003` | M15 | Staff connectivity health pill | `TC-P2-070` | HTTP Live | Staff | `PASS` | BLOCKED | Warm `/health/live` `200`, cold timeout `BUG-P2-002` | `BUG-P2-002` |
| `CM-STAFF-ANALYT-001` | M15 | Staff Analytics & Charts | `TC-P2-071` | Live Auth | Staff | `BLOCKED` | BLOCKED | Needs org-wide staff session | — |
| `CM-STAFF-SCAN-001` | M15 | Staff Scan / RFID workspace | `TC-P2-072` | Live Auth | Staff | `BLOCKED` | BLOCKED | Needs staff session + RFID | — |
| `CM-STAFF-NOTIF-001` | M15 | Staff notifications & SLA alerts | `TC-P2-073` | Jest | Staff | `PASS` | BLOCKED | `phase4-7-notifications-permission` (3/3) | — |
| `CM-STAFF-PROF-001` | M15 | Staff More / Profile / Language | `TC-P2-074` | Jest | Staff | `PASS` | BLOCKED | `staff-header-and-profile-consolidation` (7/7) | — |
| `CM-STAFF-SEC-001` | M15 | Staff Device Security | `TC-P2-075` | Live Auth | Staff | `BLOCKED` | BLOCKED | Needs staff session | — |
| `CM-STAFF-SUP-001` | M15 | Staff Support Helpdesk Inbox | `TC-P2-076` | Jest | Staff | `PASS` | BLOCKED | `support-071-operations` (2/2) | — |
| `CM-STAFF-MOD-001` | M16 | Milk Collection intake/adjust/receipt | `TC-P2-077` | Jest | Staff | `PASS` | BLOCKED | `mobile-category-measurement-parity` (20/20) | `BUG-P2-023` |
| `CM-STAFF-MOD-002` | M16 | Farmers directory/edit/approval | `TC-P2-078` | Jest | Staff | `BLOCKED` | BLOCKED | Inside failed `phase6-business-operations` suite | `BUG-P2-001` |
| `CM-STAFF-MOD-003` | M16 | Biometrics & RFID module | `TC-P2-079` | Jest | Staff | `BLOCKED` | BLOCKED | Inside failed `phase6` suite | `BUG-P2-001` |
| `CM-STAFF-MOD-004` | M16 | Billing & Payments (**Hooks bug**) | `TC-P2-080` | Jest + M | Staff | `TEST CREATED` | BLOCKED | `03_staff_hooks...yaml` + failed `phase6` | `BUG-P2-001,008` |
| `CM-STAFF-MOD-005` | M16 | Advances & Loans (**Hooks bug**) | `TC-P2-081` | Jest + M | Staff | `TEST CREATED` | BLOCKED | `03_staff_hooks...yaml` + failed `phase6` | `BUG-P2-001,009` |
| `CM-STAFF-MOD-006` | M16 | Ledger & Cash/Bank (**Hooks bug**) | `TC-P2-082` | Jest + M | Staff | `TEST CREATED` | BLOCKED | `03_staff_hooks...yaml` + failed `phase6` | `BUG-P2-001,010` |
| `CM-STAFF-MOD-007` | M16 | Annual Bonus (**Hooks bug**) | `TC-P2-083` | Jest + M | Staff | `TEST CREATED` | BLOCKED | `03_staff_hooks...yaml` + failed `phase6` | `BUG-P2-001,011` |
| `CM-STAFF-MOD-008` | M16 | Stock & Feed Inventory (8 tabs) | `TC-P2-084` | Jest | Staff | `BLOCKED` | BLOCKED | Inside failed `phase6` suite | `BUG-P2-001,021` |
| `CM-STAFF-MOD-009` | M16 | Dairy Store mobile management | `TC-P2-085` | Jest | Staff | `FAIL` | BLOCKED | **Causes 4 Jest suite failures** (`ImagePicker`) + 3 modals | `BUG-P2-001,015,016` |
| `CM-STAFF-MOD-010` | M16 | Retail & Bulk Dispatch (**Hooks bug**) | `TC-P2-086` | Jest + M | Staff | `TEST CREATED` | BLOCKED | `03_staff_hooks...yaml` + failed `phase6` | `BUG-P2-001,012` |
| `CM-STAFF-MOD-011` | M16 | Rate Charts & Vision OCR | `TC-P2-087` | Jest | Staff | `PASS` | BLOCKED | `cross-app-collection-rate-parity` (8/8) | `BUG-P2-022` |
| `CM-STAFF-MOD-012` | M16 | Reports Hub (19 reports + 8 docs) | `TC-P2-088` | Jest | Staff | `PASS` | BLOCKED | `phase8-mobile-reports-parity` (3/3) | — |
| `CM-STAFF-MOD-013` | M16 | `module/reports` → `/analytics` | `TC-P2-089` | Jest | Staff | `BLOCKED` | BLOCKED | Inside failed `phase4-2-shell` suite | `BUG-P2-001` |
| `CM-STAFF-MOD-014` | M16 | Settings read-only config | `TC-P2-090` | Jest | Staff | `BLOCKED` | BLOCKED | Inside failed `phase4-5-module-shells` suite | `BUG-P2-001` |
| `CM-HW-001` | M17 | Hardware Diagnostics & Registry | `TC-P2-091` | Jest | Staff | `PASS` | BLOCKED | `phase9-hardware-workflow` (3/3) | — |
| `CM-HW-002` | M17 | EKOMILK Calibration & Vault | `TC-P2-092` | Jest | Owner | `PASS` | BLOCKED | `ekomilk-calibration-mobile` (3/3) | `BUG-P2-024` |
| `CM-HW-003` | M17 | Android BLE GATT NUS Transport | `TC-P2-093` | Jest + HW | Staff | `MANUAL TEST REQUIRED` | BLOCKED | `phase9-ekomilk-ble` (9/9); physical BLE needed | — |
| `CM-HW-004` | M17 | BT SPP ESC/POS Thermal Printer | `TC-P2-094` | Jest + HW | Staff | `MANUAL TEST REQUIRED` | BLOCKED | `d6-native-hardware` (3/3); physical printer needed | — |
| `CM-HW-005` | M17 | USB OTG Serial (enum only) | `TC-P2-095` | Jest + HW | Staff | `MANUAL TEST REQUIRED` | BLOCKED | `d6-native-hardware` (3/3); USB cable/device needed | — |
| `CM-HW-006` | M17 | USB HID Wedge RFID Adapter | `TC-P2-096` | Jest + HW | Staff | `MANUAL TEST REQUIRED` | BLOCKED | `phase9-hardware` (3/3); physical RFID needed | — |
| `CM-HW-007` | M17 | Weighing Scale Stream Adapter | `TC-P2-097` | Jest + HW | Staff | `MANUAL TEST REQUIRED` | BLOCKED | `phase9-hardware` (3/3); physical scale needed | — |
| `CM-OFFLINE-001` | M18 | Native SQLite/SQLCipher init | `TC-P2-098` | Android | All | `BLOCKED` | BLOCKED | 0 unit tests for `SQLiteStorageAdapter.native.ts` | `BUG-P2-030` |
| `CM-OFFLINE-002` | M18 | Schema v1 migrations | `TC-P2-099` | Jest | All | `PASS` | BLOCKED | `phase5-sqlite-storage-and-outbox` (8/8) | `BUG-P2-007` |
| `CM-OFFLINE-003` | M18 | 5-tier policy & allowlist lock | `TC-P2-100` | Jest | All | `PASS` | BLOCKED | `d4-offline-policy-and-sync` (3/3) | `BUG-P2-017` |
| `CM-OFFLINE-004` | M18 | Transactional Outbox Queue | `TC-P2-101` | Jest | All | `PASS` | BLOCKED | `phase5-sqlite-storage-and-outbox` (8/8) | — |
| `CM-OFFLINE-005` | M18 | Conflict Repo (no Review UI) | `TC-P2-102` | Jest | All | `PASS` | BLOCKED | `phase5-sync-coordinator-and-security` (6/6) | `BUG-P2-017` |
| `CM-OFFLINE-006` | M18 | Sync Metadata & Cursors | `TC-P2-103` | Jest | All | `PASS` | BLOCKED | `phase5-sqlite-storage-and-outbox` (8/8) | — |
| `CM-OFFLINE-007` | M18 | SQLCipher migration & key rotation | `TC-P2-104` | Jest (sim) | All | `PASS` | BLOCKED | `phase5-7-encryption-and-rotation` (9/9, XOR sim) | — |
| `CM-OFFLINE-008` | M18 | Web IndexedDB v2 AES-GCM | `TC-P2-105` | Browser | All | `BLOCKED` | BLOCKED | Metadata only tested; needs browser runtime | — |
| `CM-OFFLINE-009` | M18 | Provisional offline business ops | `TC-P2-106` | Jest | Staff | `BLOCKED` | BLOCKED | Locked + unwired + `phase6` compile fail | `BUG-P2-001,017` |
| `CM-SYNC-001` | M18 | `SyncCoordinator` + HTTP batch | `TC-P2-107` | Jest + M | All | `TEST CREATED` | BLOCKED | `phase5-sync` (6/6) + `02_offline...yaml` | `BUG-P2-002,017,028` |
| `CM-I18N-001` | M18 | Trilingual `en`/`mr`/`kn` (1,313) | `TC-P2-108` | Jest | All | `PASS` | BLOCKED | `phase4-6-localization-parity` (5/5) | `BUG-P2-018` |
| `CM-SMS-001` | M18 | Client SMS stub | `TC-P2-109` | N/A | N/A | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Intentionally disabled server-only OTP | — |
| `CM-UPD-001` | M18 | OTA App Updates (`ENABLED=false`) | `TC-P2-110` | N/A | N/A | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Disabled in `gradle.properties` | — |
| `CM-PUSH-001` | M18 | Push Notifications / FCM | `TC-P2-111` | N/A | N/A | `NOT AUTOMATABLE – REASON DOCUMENTED` | N/A | Unmounted backend routes + no `POST_NOTIFICATIONS` | `BUG-P2-004` |
