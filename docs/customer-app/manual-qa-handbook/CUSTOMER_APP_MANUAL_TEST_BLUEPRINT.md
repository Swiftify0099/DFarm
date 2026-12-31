# DFarm Customer Mobile App — Manual & Automation QA Test Blueprint (Prompts 2–5)

> **Evidence Scope Notice**: Preparation blueprint derived from Prompt 1 discovery (`fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`). Designed to drive **Prompt 2** (AI mobile automation & UI testing), **Prompt 3** (offline/online, DB, sync, integration & Gorilla testing), **Prompt 4** (security audit), and **Prompt 5** (fixes, regression & human manual tester handbook) without omitting any `CM-*` ID.

---

## 1. Prerequisites for Runtime Testing (Prompt 2 Entry Gate)

1. **Android Target**: Attach physical Android device OR start AVD `Pixel_9_Pro_XL_API_Baklava` (currently 0 devices attached).
2. **Build Type**: Use **custom dev client / release-like build** (`npx expo run:android`) — **NOT Expo Go** (Expo Go lacks SQLCipher and throws `SQLCIPHER_UNAVAILABLE`).
3. **Test Accounts (Never use owner's real devices/data)**:
   - Unregistered phone (for onboarding/dairy discovery/face enroll)
   - Approved `FARMER_CUSTOMER` (single & multi-dairy)
   - Active `MILK_BUYER` (single-context & combined Farmer+Buyer)
   - `STAFF` accounts: `DAIRY_OWNER`, `CENTER_MANAGER`, `COLLECTION_OPERATOR`, `ACCOUNTANT`, `INVENTORY_MANAGER`, `REGISTRATION_OFFICER`, custom restricted role
   - Forbidden check: `SUPER_ADMIN` phone (must be rejected on mobile!)
4. **Maps Key Decision**: Confirm whether `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` will be supplied for testing `CM-BUYER-ADDR-003`.
5. **Hardware Bench (Optional/Phase 3)**: ESP32 BLE bridge + EKOMILK KAM98-2A, Bluetooth SPP thermal printer, USB HID RFID reader, USB OTG serial adapter.

---

## 2. Prioritized Prompt 2 Test Matrix (AI Mobile Automation, UI & Bug Discovery)

| Priority | Test Suite | Target `CM-*` IDs | Key Scenarios & Known Defects to Confirm |
|---|---|---|---|
| **P0** | Cold Start, Splash & Locale Persistence | `CM-SPLASH-001..003`, `CM-I18N-001` | Splash video plays once; cold start with `mr`/`kn` checks EN flash; locale survives logout |
| **P0** | Unified Auth, Role Routing & Device Limit | `CM-AUTH-001..007`, `CM-DEV-001..004` | Invalid OTP (5-try lockout), 60s resend, multi-role chooser, 3rd device `409 DEVICE_LIMIT_REACHED`, revoke `SECONDARY` → immediate `401`, **`MILK_BUYER` device recovery redirect (`GAP-B06`)** |
| **P0** | Staff Hooks Crash Stress | `CM-STAFF-MOD-004,005,006,007,010` | Open each of the 5 modules with org-wide & center-scoped staff; verify React Hooks crash on scope transition (`GAP-B01..B05`) |
| **P0** | Farmer Onboarding & Rejected Re-Apply | `CM-DAIRY-001`, `CM-ONB-001..003`, `CM-FACE-001` | GPS denied fallback, 5-sample capture, static `faceDetected` overlay, reject → re-apply losing params (`GAP-B07`) |
| **P1** | Farmer Passbook, Bills, Ledger & Support | `CM-HOME-001..002`, `CM-COL-001..003`, `CM-BILL-001..002`, `CM-LEDGER-001..003`, `CM-SUPPORT-001..002` | Mixed-unit `KG`/`L` guard, receipt modal EN labels, PDF exports, advance request, delete-account ticket prefill |
| **P1** | Buyer Shopping End-to-End | `CM-BUYER-*` | Verify EN-only leaks in `mr`/`kn`, cart loss after Android force-stop, favorites loss after restart, Maps blocker card, COD checkout split (`DAIRY` + `DFARM_STORE`), `ONLINE` `503` handling, cancel modal, subscription 12-item cap |
| **P1** | Staff Operational Modules (UI + Errors) | `CM-STAFF-MOD-001,002,003,008,009,011,012,014` | `DairyStoreMobileView` Android back button on 3 modals + offline action + missing category picker; `StockInventory` `minStock=0→10` + 9 hidden query errors; `RateCharts` 40-row manual cap + OCR; `MilkCollection` keystroke idempKey + blank adjust reason |
| **P2** | Role Home Screens & Analytics | `CM-STAFF-HOME-001..003`, `CM-STAFF-ANALYT-001` | All 7 variants; Supervisor unconditional mixed-unit banner; Operator hardcoded Restricted KPI |
| **P2** | Trilingual UI Sweep (`en`/`mr`/`kn`) | All 45 routes | Screenshot verification confirming zero overflow, Indian lakh/crore grouping, flagging all hardcoded EN screens |
| **P2** | Legal & External Deletion | `CM-LEGAL-001..002` | Privacy & deletion views in EN/MR/KN; verify `DEL-YYYYMMDD-XXXXXX` status lookup |

---

## 3. Prompt 3 Test Scope (Offline/Online, SQLCipher, Sync, DB, Integration & Gorilla)

- **Real Android SQLCipher Verification**: Confirm `PRAGMA cipher_version;` non-empty, header bytes NOT plaintext SQLite magic, key stored in Android Keystore, survival across app update & restart, behavior on Auto-Backup restore.
- **Allowlist Lock Verification**: Attempt writing `MILK_COLLECTION`, `CUSTOMER_PROFILE`, `BIOMETRIC_DATA` in current build → verify fail-closed `SECURITY_PHASE6_ALLOWLIST_LOCK` / `BIOMETRIC_OFFLINE_SYNC_PROHIBITED`.
- **Offline Transition Tests**: Airplane mode toggle mid-screen (expose missing `NetInfo` lag!), `DairyStoreMobileView` missing offline banner, `EkomilkCalibrationSection` BLE keypad offline vs audit upload.
- **Sync Engine & Backend Reconciliation**: Execute `POST /api/v1/sync/outbox/batch` with duplicate keys, payload mismatch (`409`), stale `server_version`, revoked device (`401`/`403`), missing ACK in `200`, airplane toggle mid-batch, kill app mid-`SYNCING`.
- **Cross-Plane DB Integrity**: Verify `BuyerOrderService` COD collection/reversal/refund mirrors cleanly into tenant `dairy_cash_bank_entries` (testing unstaged user edits!). Verify `AccountDeletionService` bug when Farmer+Buyer user deletes Farmer account.
- **Gorilla / Stress Testing**: Double-tap submit across `DairyStore`, `Advances`, `Ledger`, `Retail`, `Billing` (missing idempKeys/confirm modals); rotate screen/background app during BLE calibration (`handleAppBackground()` unmount bug!); huge OCR image base64 OOM check; invalid dates (`2025-99-99`).

---

## 4. Prompt 4 Security Audit Focus Areas

1. **Legacy auth bypass**: `POST /api/v1/auth/customer/verify-otp` lacks personal device binding + dual `/api/v1/auth` mount.
2. **Android Auto-Backup**: `android:allowBackup="true"` with XML rules omitting `domain="database"`.
3. **Predictable IDs**: `Math.random()` used in `checkout.tsx`, `faceEnrollmentService.ts`, `queryLifecycle.ts`, `api-client.ts`, `operations.service.ts`.
4. **Device & Session Security**: 3rd device block, `PRIMARY` recovery OTP isolation, revoked JTI replay (`401`), reinstall slot consumption, `AccountDeletionService` Buyer gap.
5. **Biometrics**: Max-3 silent supersede, absence of cross-customer/reinstall face dedup, in-memory `biometricUpdateIdempotencyStore`, `128-D` vs `512-D` encryptor check.
6. **Unused Permissions & Hardening**: `USE_BIOMETRIC` unused, `EX_DEV_CLIENT_NETWORK_INSPECTOR=true` in release check, `usesCleartextTraffic` prod guard, `validateReleaseSigning`.
7. **Token Storage & Logging**: Verify Web `ddfarm_web_keystore_v1` non-extractability, ring buffer redaction, raw `fetch()` in `LegalPrivacyDeletionViews.tsx`.
8. **RBAC / Tenant / Center Isolation**: Attempt center-scoped staff hitting org-wide endpoints, `MILK_BUYER` hitting `/customers/me` or `/biometrics/*`, `SUPER_ADMIN` mobile login, spoofed `X-Dairy-Id`/`X-Center-Id`.
