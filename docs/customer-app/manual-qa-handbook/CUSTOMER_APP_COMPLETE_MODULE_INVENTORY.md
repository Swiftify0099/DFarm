# DFarm Customer Mobile App — Complete Module Inventory

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app path `apps/dfarm-customer-app`.  
> **App Identity (`SOURCE VERIFIED`)**: Name `DDFarm` | Slug `dfarm-customer-app` | Version `1.0.0` | Android package `com.dfarm.customer` | iOS bundle `com.dfarm.customer` (`supportsTablet: false`) | Scheme `dfarm` | Expo SDK `~58.0.0` | React `19.3.0` | React Native `0.88.1` | `expo-router ~58.0.31` | `hermesEnabled=true` | `newArchEnabled=true` | `edgeToEdgeEnabled=true`.

---

## 1. Exact Repository & App File Counts (`SOURCE VERIFIED`)

| Category | Count | Details |
|---|---:|---|
| Files under `apps/dfarm-customer-app/src/` | **261** | Complete listing captured during discovery |
| Files under `src/app/` | **50** | **45** screen routes + **5** `_layout.tsx` files |
| Root / Legal routes (`src/app/`) | **5** | `index.tsx`, `privacy.tsx`, `privacy-policy.tsx`, `account-deletion.tsx`, `delete-account.tsx` (+ `_layout.tsx`) |
| Auth routes (`src/app/(auth)/`) | **9** | 6 unified + 3 legacy farmer routes |
| Onboarding routes (`src/app/(onboarding)/`) | **4** | `dairy-discovery`, `register`, `face-enroll`, `pending-approval` |
| Farmer portal routes (`src/app/(main)/`) | **9** | `index`, `collection`, `ledger`, `bills`, `support`, `profile/index`, `profile/diagnostics`, `profile/update-face`, `security/devices` (+ 2 layouts) |
| Buyer portal routes (`src/app/(buyer)/`) | **10** | `index`, `explore`, `cart`, `checkout`, `orders`, `subscriptions`, `addresses`, `notifications`, `profile`, `product/[source]/[id]` (+ 1 layout) |
| Staff portal routes (`src/app/(staff)/`) | **8** | `index`, `analytics`, `scan`, `notifications`, `more`, `security`, `support`, `module/[moduleId]` (+ 1 layout) |
| Dynamic `STAFF_MODULES` specs | **14** | 12 rendered views + 2 redirect specs (`reports` → `/analytics`, `support` → `/support`) |
| Shared UI components (`src/components/`) | **41** | Incl. 13 module view files + `moduleStyles.ts` + buyer + analytics + headers/modals |
| Offline & SQLite engine (`src/offline/`) | **26** | Schema, adapters, crypto, migrations, outbox, conflict repo, sync coordinator |
| Face-AI files (`src/face-ai/`) | **8** | Shimmed on native via Metro; 2 `.onnx` assets in `assets/models/` |
| Test files (`src/test/`) | **43** | **41** `*.test.{ts,tsx}` files + 2 helpers (`fileMock.js`, `nodeSqliteTestDriver.ts`) |
| **Logical QA Modules** | **18** | `M01`–`M18` |
| **Permanent Individual Functionalities** | **111** | Prefix `CM-*` (preserved across Prompts 1–5) |

---

## 2. Module Catalogue (`M01`–`M18`)

| Module ID | Module Name | Primary Portal / Actor | Routes / Key Source Paths | Func Count | Key Functionalities (`CM-*`) | Evidence |
|---|---|---|---|---:|---|---|
| **`M01`** | App Boot, Splash & Routing | All | `src/app/_layout.tsx`, `src/app/index.tsx`, `src/components/DFarmSplashScreen.tsx` | **3** | `CM-SPLASH-001..003` | `SOURCE VERIFIED` |
| **`M02`** | Unified Authentication & Context Selection | All Mobile Roles | `(auth)/unified-login.tsx`, `unified-verify-otp.tsx`, `account-context.tsx`, `staff-dairy-select.tsx`, `staff-invite-activate.tsx`, `routeGuard.ts`, `permissions.ts`, `api-client.ts` | **7** | `CM-AUTH-001..007` | `SOURCE VERIFIED` |
| **`M03`** | Legacy Farmer Authentication | `FARMER_CUSTOMER` | `(auth)/login.tsx`, `verify-otp.tsx`, `select-dairy.tsx`, `DairySwitchModal.tsx` | **3** | `CM-LEGACY-AUTH-001..003` | `SOURCE VERIFIED` |
| **`M04`** | Personal Device Security & Recovery | All (UI missing for Buyer) | `(auth)/device-recovery.tsx`, `(main)/security/devices.tsx`, `(staff)/security.tsx`, `DeviceSecurityView.tsx`, `deviceIdentity.ts`, `secure-storage.ts` | **4** | `CM-DEV-001..004` | `SOURCE VERIFIED` |
| **`M05`** | Onboarding, Dairy Discovery & Approval | `GUEST_FARMER` | `(onboarding)/dairy-discovery.tsx`, `register.tsx`, `pending-approval.tsx`, `useDairyDiscovery.ts`, `useRegistration.ts` | **4** | `CM-DAIRY-001`, `CM-ONB-001..003` | `SOURCE VERIFIED` |
| **`M06`** | Face Recognition & Biometric Enrollment | `GUEST_FARMER`, `FARMER_CUSTOMER` | `(onboarding)/face-enroll.tsx`, `(main)/profile/update-face.tsx`, `faceEnrollmentService.ts`, `src/face-ai/*`, `assets/models/*.onnx` | **5** | `CM-FACE-001..005` | `SOURCE VERIFIED` |
| **`M07`** | Farmer Home & Realtime Sync | `FARMER_CUSTOMER` | `(main)/index.tsx`, `useCustomerRealtimeSync.ts`, `MemberSponsoredAdSlot.tsx` | **3** | `CM-HOME-001..003` | `SOURCE VERIFIED` |
| **`M08`** | Farmer Milk Collection History & Receipts | `FARMER_CUSTOMER` | `(main)/collection.tsx`, `useCollection.ts`, `memberCollectionAggregation.ts`, `milk-diary-export.ts` | **3** | `CM-COL-001..003` | `SOURCE VERIFIED` |
| **`M09`** | Farmer Bills, Ledger, Advances & Bonus | `FARMER_CUSTOMER` | `(main)/bills.tsx`, `(main)/ledger.tsx`, `useBills.ts`, `useLedger.ts` | **5** | `CM-BILL-001..002`, `CM-LEDGER-001..003` | `SOURCE VERIFIED` |
| **`M10`** | Farmer Profile, Diagnostics, Notifications & Support | `FARMER_CUSTOMER` | `(main)/profile/*`, `(main)/support.tsx`, `useProfile.ts` | **7** | `CM-PROFILE-001..004`, `CM-NOTIF-001`, `CM-SUPPORT-001..002` | `SOURCE VERIFIED` |
| **`M11`** | Public Legal & External Account Deletion | Public / Unauthenticated | `privacy.tsx`, `privacy-policy.tsx`, `account-deletion.tsx`, `delete-account.tsx`, `LegalPrivacyDeletionViews.tsx` | **2** | `CM-LEGAL-001..002` | `SOURCE VERIFIED` |
| **`M12`** | Buyer Storefront, Catalog & Product Detail | `MILK_BUYER` | `(buyer)/index.tsx`, `explore.tsx`, `product/[source]/[id].tsx`, `buyerApi.ts`, `buyerFavoritesStore.ts` | **5** | `CM-BUYER-HOME-001`, `CM-BUYER-CAT-001..002`, `CM-BUYER-PROD-001..002` | `SOURCE VERIFIED` |
| **`M13`** | Buyer Cart, Addresses & Checkout | `MILK_BUYER` | `(buyer)/cart.tsx`, `addresses.tsx`, `checkout.tsx`, `BuyerAddressMap.dom.tsx`, `buyerCartStore.ts` | **7** | `CM-BUYER-CART-001..002`, `CM-BUYER-ADDR-001..003`, `CM-BUYER-CHK-001..002` | `SOURCE VERIFIED` |
| **`M14`** | Buyer Orders, Subscriptions, Notifications & Profile | `MILK_BUYER` | `(buyer)/orders.tsx`, `subscriptions.tsx`, `notifications.tsx`, `profile.tsx`, `buyerFormat.ts` | **9** | `CM-BUYER-ORD-001..003`, `CM-BUYER-SUB-001..003`, `CM-BUYER-NOTIF-001`, `CM-BUYER-PROF-001..002` | `SOURCE VERIFIED` |
| **`M15`** | Staff Shell, Role Dashboards, Analytics, Scan & Profile | `STAFF` | `(staff)/index.tsx`, `analytics.tsx`, `scan.tsx`, `notifications.tsx`, `more.tsx`, `security.tsx`, `support.tsx`, `RoleHomeScreens.tsx`, `StaffHomeSharedSections.tsx`, `UnifiedStaffShellHeader.tsx` | **9** | `CM-STAFF-HOME-001..003`, `CM-STAFF-ANALYT-001`, `CM-STAFF-SCAN-001`, `CM-STAFF-NOTIF-001`, `CM-STAFF-PROF-001`, `CM-STAFF-SEC-001`, `CM-STAFF-SUP-001` | `SOURCE VERIFIED` |
| **`M16`** | Staff Operational Modules (`STAFF_MODULES`) | `STAFF` (permission-gated) | `(staff)/module/[moduleId].tsx`, `src/components/modules/*` (12 rendered + 2 redirect specs), `dairy-business.service.ts` | **14** | `CM-STAFF-MOD-001..014` | `SOURCE VERIFIED` |
| **`M17`** | Hardware, BLE/EKOMILK, USB, RFID & Thermal Printer | `STAFF` | `DfarmHardwareTransportModule.kt`, `nativeAndroidTransport.ts`, `collectionHardwareService.ts`, `HardwareDiagnosticsPanel.tsx`, `EkomilkCalibrationSection.tsx` | **7** | `CM-HW-001..007` | `SOURCE VERIFIED` |
| **`M18`** | Offline SQLite/IndexedDB, Sync, i18n & Platform Stubs | Cross-cutting | `src/offline/*`, `src/features/i18n/*`, `smsService.ts`, `gradle.properties` | **14** | `CM-OFFLINE-001..009`, `CM-SYNC-001`, `CM-I18N-001`, `CM-SMS-001`, `CM-UPD-001`, `CM-PUSH-001` | `SOURCE VERIFIED` |
| **TOTAL** | **18 Logical Modules** | **3 Actor Portals + Public** | **45 routes + 5 layouts + 14 staff modules** | **111** | **`CM-*` permanent IDs** | — |

---

## 3. Feature Discovery Checklist Coverage (Prompt Section 4 — Categories 1–48)

All 48 discovery categories were explicitly checked against actual source:
- **Implemented (source verified / runtime pending)**: Splash (1), Login (2), OTP Request (3), OTP Verify (4), Customer/Farmer Registration (5), Dairy Selection (7), Profile (8), Account Details (9), Dashboard (10), Milk Collection History (11), Daily Collection (12), Collection Details (13), Collection Reports (14), Bill History (15), Debit/Credit (16), Ledger (17), Payment History (18), Advances/Loans (20/21), Annual Bonus (22), Notifications — minimal in-app (23), Fresh Milk Shopping (24), Buyer Features (25), Product Listing (26), Orders (27), Order History (28), Delivery Status (29), Camera (31), RFID (32), Device Registration (33), BLE/Hardware Comms (34), SQLite Storage — allowlist-locked (36), Sync Queue — unwired (37), Background Sync — engine only (38), Retry (39), Conflict Handling — engine only (40), Language Selection (41), EN/MR/KN (42), App Settings — read-only (43), Device Management (44), Session Management (45), Logout (46).
- **Partially / Disabled / Missing**: Farmer Registration by Staff inside `FarmersModuleView` (6 — edit/approve only, no create form), Payment Operations for **Buyer ONLINE** / **Farmer direct pay** (19 — Staff records farmer payouts; Buyer `ONLINE` returns `503`), Face Recognition on-device (30 — server-side 5-sample only, Metro shims ONNX), Offline Mode for business records (35 — hardcoded allowlist lock), App Update Behavior / OTA (47 — `expo.modules.updates.ENABLED=false`).
- **Additional Discovered Features (48)**: Unified multi-role context chooser, Staff Invite Activation, Public external GDPR/Play Store account deletion, Dairy Store mobile SKU management, Rate Charts 6-tab authoring + Vision OCR, EKOMILK developer-mode calibration passcode vault, 19-report Reports Hub + 8 farmer document exports, Helpdesk Support Tickets + KB, SSE Realtime Sync.
