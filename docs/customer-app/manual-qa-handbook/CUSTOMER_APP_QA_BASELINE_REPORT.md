# DFarm Customer Mobile App — QA Baseline Report (Prompt 1 of 5)

> **Date**: 2026-12-31  
> **Repository**: `Swiftify0099/DFarm`  
> **Target Application (verified path)**: `apps/dfarm-customer-app`  
> **Branch**: `fix/category-aware-milk-measurement-parity`  
> **Exact HEAD Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`  
> **Mode**: **READ-ONLY Discovery & Documentation** (zero app/backend/DB/git edits)

---

## 1. Git & Working-Tree Safety Baseline (`SOURCE VERIFIED`)

| Item | State |
|---|---|
| Current Branch | `fix/category-aware-milk-measurement-parity` |
| HEAD Commit | `4e442b222145177eef9f2469b0224e90670b41c0` |
| Staged Files | **0** |
| Pre-existing Unstaged Modified Files | **55** (2,018 insertions, 234 deletions — 18 in `apps/dfarm-dairy-admin/`, 37 in `services/backend/src/` + `dist/`) — **untouched** |
| Pre-existing Untracked Files | **2** (`apps/dfarm-dairy-admin/e2e/06-final-remediation-verification.spec.ts`, `services/backend/tests/dairy-admin-final-remediation.test.mjs`) — **untouched** |
| New Files Created by Prompt 1 | **16** Markdown reports under `docs/customer-app/manual-qa-handbook/` only |

**Android Runtime Check**: `adb` present at `C:\Users\panka\AppData\Local\Android\Sdk\platform-tools\adb.exe`; `adb devices -l` returned **0 attached devices/emulators**. Available AVD (not booted): `Pixel_9_Pro_XL_API_Baklava`. **Zero Android runtime tests, zero Jest test runs, and zero live DB queries were executed during Prompt 1.**

---

## 2. Exact Baseline Metrics

| Metric | Exact Count | Evidence |
|---|---:|---|
| Expo SDK / React / React Native | `~58.0.0` / `19.3.0` / `0.88.1` | `SOURCE VERIFIED` (`package.json`) |
| Total `src/` files | **261** | `SOURCE VERIFIED` |
| Total `src/app/` files | **50** (**45** screens + **5** `_layout.tsx`) | `SOURCE VERIFIED` |
| Dynamic `STAFF_MODULES` specs | **14** (12 rendered + 2 redirects) | `SOURCE VERIFIED` |
| Logical Modules (`M01`–`M18`) | **18** | `SOURCE VERIFIED` |
| Permanent Functionalities (`CM-*`) | **111** | `SOURCE VERIFIED` |
| `FULLY IMPLEMENTED – SOURCE VERIFIED` | **8** | `SOURCE VERIFIED` |
| `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | **46** | `SOURCE VERIFIED` |
| `PARTIALLY IMPLEMENTED` | **37** | `SOURCE VERIFIED` |
| `FRONTEND ONLY` | **1** (`CM-BUYER-PROD-002`) | `SOURCE VERIFIED` |
| `BACKEND ONLY` | **1** (`CM-PROFILE-002`) | `SOURCE VERIFIED` |
| `UI PLACEHOLDER / MOCK DATA` | **1** (`CM-BUYER-PROF-002`) | `SOURCE VERIFIED` |
| `DISABLED INTENTIONALLY` | **4** (`CM-FACE-003`, `CM-OFFLINE-009`, `CM-SMS-001`, `CM-UPD-001`) | `SOURCE VERIFIED` |
| `DISABLED UNINTENTIONALLY` | **1** (`CM-BUYER-ADDR-003` — missing Maps key) | `SOURCE VERIFIED` |
| `NOT IMPLEMENTED` | **5** (`CM-FACE-005`, `CM-HOME-003`, `CM-BUYER-CAT-002`, `CM-BUYER-CHK-002`, `CM-PUSH-001`) | `SOURCE VERIFIED` |
| `BROKEN` | **7** (`CM-DEV-003`, `CM-ONB-003`, `CM-STAFF-MOD-004,005,006,007,010`) | `SOURCE VERIFIED` |
| SQLite tables (`ddfarm_customer_offline.db`, v1) | **5** (+ **6** IndexedDB v2 stores) | `SQLITE SCHEMA VERIFIED` (DDL) |
| Backend SQL migrations (`supabase/migrations/`) | **85** files (**84** active, **1** quarantined `031_remove_*`) | `SOURCE VERIFIED` |
| Localization keys (`en` / `mr` / `kn`) | **1,313** / **1,313** / **1,313** (0 missing) | `SOURCE VERIFIED` (AST) |
| Unit test files (`src/test/`) | **41** `*.test.{ts,tsx}` (+ 2 helpers) | `SOURCE VERIFIED` (not executed) |

### Offline Classification Rollup (Honest Actual Runtime)
- **Offline-enabled business operations usable from mobile UI today**: **0**! (Hardcoded `strictNonSensitiveAllowlistEnforced = true` locks SQLite/IndexedDB to 6 non-sensitive plaintext draft entities, and `OfflineBusinessOperations` has **0 UI imports**.)
- **Offline-capable local utilities/assets/preferences today**: Locale persistence (`CM-SPLASH-003`, `CM-I18N-001`), static legal views (`CM-LEGAL-001`), diagnostics viewer (`CM-PROFILE-004`), route/permission logic (`CM-AUTH-007`, `CM-STAFF-MOD-013`), persistent device credential (`CM-DEV-004`), offline engine modules (`CM-OFFLINE-001..008`, `CM-SYNC-001` — engine only; no business UI wired), BLE keypad pulse (`CM-HW-002` — audit upload online).
- **Cached/in-memory only (lost on restart)**: Active React Query screens (`CM-HOME-001`, `CM-COL-001`, `CM-STAFF-HOME-001`), Buyer favorites (`CM-BUYER-PROD-002`), Buyer cart on **native** (`CM-BUYER-CART-001` persists Web `localStorage` only).
- **Server-confirmed / Online-only**: All remaining auth, onboarding, face, collection, billing, ledger, advances, bonus, stock, dairy store, retail/bulk, rate charts, reports, buyer orders/subscriptions/addresses, support, device mgmt, and account deletion operations.

---

## 3. Top 10 Discovery Highlights

1. **Multi-role single app**: Serves `FARMER_CUSTOMER`, `MILK_BUYER`, and `STAFF` (14 modules / 7 role dashboards); blocks `SUPER_ADMIN`/`PLATFORM_OPERATOR`.
2. **Offline business engine locked & unwired**: SQLCipher + outbox + `SyncCoordinator` + server `/sync/outbox/batch` are extensively built, but locked by `strictNonSensitiveAllowlistEnforced = true` and unwired from UI; no `@react-native-community/netinfo`; no manual sync/conflict UI.
3. **5 React Rules of Hooks violations**: `BillingPaymentsModuleView`, `AdvancesModuleView`, `LedgerModuleView`, `BonusModuleView`, `RetailDispatchModuleView` early-return before hooks.
4. **Device limit enforced, 2 bugs/gaps**: Exact 2-device cap (`PRIMARY`+`SECONDARY`) with trigger + partial unique indexes. Gaps: `device-recovery.tsx:100-104` missing `MILK_BUYER` redirect; `AccountDeletionService` ignores `customer_buyer_memberships`; legacy auth skips device binding.
5. **Face recognition is server-side**: `.onnx` models are bundled but shimmed via `ort-shim.ts`; 5-sample server embedding used; `faceDetected` stuck `true`; max-3 silently supersedes oldest; **no cross-customer/reinstall dedup**.
6. **Hardware BLE/EKOMILK well-engineered but untested physically**: Strict keypad regex, CRC-16 ESP32 bridge, KAM98-2A decoder. Defects: `EkomilkCalibrationSection` unmount calls `handleAppBackground()`, USB OTG is enum-only, ESC/POS `verifiedOnPhysicalHardware` contradiction.
7. **Buyer Portal lacks i18n, native cart persistence, online payments & Maps key**: 9/10 screens skip `t()`; cart Web-only; `ONLINE` payment returns `503`; Google Maps key missing; Help modal static.
8. **Dairy Store mobile missing offline guard & Android back handling**: Zero `isOffline` guard, missing `categoryId` picker, missing `onRequestClose` on 3 modals.
9. **Push notifications unmounted**: `modules/notifications/routes/*` not mounted; notifications are in-app only (`customer_notifications` last 50 / `IN_APP_STORED`).
10. **Strong trilingual foundation under-adopted**: 1,313/1,313/1,313 exact key parity in `en`/`mr`/`kn`, bypassed mainly by `(buyer)` and heavy Staff module views.

---

## 4. Final Coverage Audit Matrix (Prompt Section 20)

| Audit Dimension | Source Coverage | Remaining Verification Gaps (NOT Claimed as 100%) |
|---|---|---|
| **Module Coverage** | All 18 modules, 45 screens, 5 layouts, 14 `STAFF_MODULES` inventoried | Live navigation traversal on Android (`NOT VERIFIED`) |
| **Functionality Coverage** | 111 individual `CM-*` IDs assigned with statuses & evidence | Runtime state transitions & backend response shapes on live server |
| **Offline Coverage** | Full `src/offline/` + `MobileOfflineSyncService.ts` analyzed | Real `SQLiteStorageAdapter.native.ts` SQLCipher + `HttpOutboxSyncTransport` + airplane mode |
| **Database Coverage** | 5 SQLite tables + 6 IDB stores + 85 SQL migrations mapped | Live PostgreSQL RLS/trigger/index execution checks |
| **Mobile & Hardware Coverage** | Config, Manifest, Gradle, Kotlin BLE/USB/SPP, permissions read | Physical Android device, BLE EKOMILK, USB scale/RFID, Bluetooth printer |
| **Business Coverage** | Purpose, rules, workflows & downstream impact documented | Confirm Buyer self-registration, max-3 face behavior, and `ONLINE` payment roadmap |
| **Security Baseline** | Auth, devices, tenant/center scope, backup XML, keys, roles scanned | Full dynamic pentest & static security audit reserved for **Prompt 4** |
| **Language Coverage** | AST audit of 1,313 keys + all 50 `src/app/` & 41 `src/components/` files | Visual RTL/wrapping/truncation inspection on Android screenshots in **Prompt 2** |

---

## 5. Complete Index of All 16 Prompt 1 Deliverables

All stored under `docs/customer-app/manual-qa-handbook/`:
1. `CUSTOMER_APP_COMPLETE_MODULE_INVENTORY.md`
2. `CUSTOMER_APP_FUNCTIONALITY_STATUS_REGISTER.md`
3. `CUSTOMER_APP_BUSINESS_LOGIC_CATALOGUE.md`
4. `CUSTOMER_APP_SCREEN_COMPONENT_API_MATRIX.md`
5. `CUSTOMER_APP_SQLITE_DATABASE_SCHEMA_MAP.md`
6. `CUSTOMER_APP_OFFLINE_SYNC_ARCHITECTURE_REPORT.md`
7. `CUSTOMER_APP_BACKEND_TENANT_RELATIONSHIP_MAP.md`
8. `CUSTOMER_APP_DISABLED_INCOMPLETE_FEATURES.md`
9. `CUSTOMER_APP_ROLE_PERMISSION_MATRIX.md`
10. `CUSTOMER_APP_DEVICE_AND_HARDWARE_INTEGRATION_MAP.md`
11. `CUSTOMER_APP_LANGUAGE_LOCALIZATION_REPORT.md`
12. `CUSTOMER_APP_BUSINESS_WORKFLOW_BLUEPRINT.md`
13. `CUSTOMER_APP_FORM_FIELD_INVENTORY.md`
14. `CUSTOMER_APP_API_DATABASE_SYNC_MATRIX.md`
15. `CUSTOMER_APP_MANUAL_TEST_BLUEPRINT.md`
16. `CUSTOMER_APP_QA_BASELINE_REPORT.md`
