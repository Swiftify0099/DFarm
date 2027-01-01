# DFarm Customer Mobile App (`DDFarm`) — Complete Manual Tester Handbook

> **Document Purpose**: Practical, plain-language guide for human QA testers verifying the **DDFarm Customer Mobile App** (`apps/dfarm-customer-app`, Android package `com.dfarm.customer`, version `1.0.0`) without needing to read source code.  
> **Scope Baseline**: Branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, plus Prompt 5 targeted fixes.  
> **Honesty Labels Used Throughout**:
> - `IMPLEMENTED` — Screen/control exists in the app.
> - `PARTIALLY IMPLEMENTED` — Works with documented gaps (for example English-only Buyer text or unwired offline UI).
> - `DISABLED INTENTIONALLY` — Turned off by design (for example client SMS, OTA updates, on-device ONNX inference, offline business vault lock).
> - `NOT IMPLEMENTED` — Does not exist yet (for example Buyer self-registration, online payment gateway, push notifications/FCM, cross-customer face dedup).
> - `NOT VERIFIED` — Automated/source checks exist, but physical Android phone/emulator execution is still required before release.

---

## Chapter 1 — Application Introduction

### 1.1 What the Customer App Does
`DDFarm` is a **single multi-role mobile app** that connects dairy businesses with three groups of people:
1. **Farmers / Customers (`FARMER_CUSTOMER`)**: View daily milk pours (weight, FAT, SNF, Degree/CLR, rate, amount), monthly bills, debit/credit ledger, advances/loans, annual bonus, notifications, support tickets, face updates, and device security.
2. **Milk Buyers (`MILK_BUYER`)**: Browse fresh milk and (when enabled by the dairy) dairy store products, manage delivery addresses, place Cash-on-Delivery (COD) orders, manage recurring milk subscriptions, and track order history.
3. **Dairy Staff (`STAFF`)**: Owners, Managers, Supervisors, Collection Operators, Accountants, Inventory Managers, and Registration Officers who run day-to-day dairy tasks on mobile according to permissions assigned by the server.

*(Note: **Super Admin** and **Platform Operator** accounts are blocked from logging into this mobile app. They use the separate Super Admin web portal.)*

### 1.2 Supported Platforms & Languages
- **Platform**: Android (`com.dfarm.customer`, `minSdk 24` / Android 7.0+, `targetSdk 36`). iOS bundle ID is configured (`com.dfarm.customer`), not runtime-verified in this QA cycle.
- **Languages**: **English (`en`)**, **Marathi (`mr` — मराठी)**, and **Kannada (`kn` — ಕನ್ನಡ)**.
  - *Known gap*: Farmer, Auth, and Onboarding screens are localized across all 3 languages (`1,313` keys each). **9 of 10 Buyer screens** and several Staff module views still show hardcoded English text (`BUG-P2-018`).

### 1.3 Main Business Workflows at a Glance
- **New Farmer**: Open app → Find nearby dairy → Fill registration form → Capture 5 face photos → Wait for Dairy Admin approval → Farmer dashboard opens.
- **Existing Farmer / Buyer / Staff**: Mobile number → 6-digit OTP → App detects account role(s) → Single role opens its dashboard automatically; multiple roles show the **Account Context Chooser**.
- **Milk Buyer Fresh Milk**: Select dairy products → Cart → Choose delivery address & slot → COD checkout → Orders & Subscriptions.
- **Dairy Staff Operations**: Home KPIs → Milk Collection / Farmers / Biometrics & RFID / Billing & Payments / Advances / Ledger / Bonus / Stock & Feed / Dairy Store / Retail & Bulk Dispatch / Rate Charts / Reports / Support / Settings (read-only).

---

## Chapter 2 — App Installation and Test Setup

### 2.1 Hardware & Emulator Requirements
- **Preferred**: Physical Android phone (Android 10–16, minimum 4 GB RAM, USB debugging enabled for evidence logs).
- **Emulator**: Android Virtual Device (AVD) configured with **3–4 GB RAM** (do NOT use a 15 GB RAM emulator on an 8 GB laptop — `BUG-P2-005`).
- **Build Variants**:
  - Use **Debug/Dev** APK only for local/staging test servers.
  - Use **Release** APK (`app-release.apk`, signed properly, never debug keystore) for pre-UAT acceptance testing. *After Prompt 5 native config changes (`app.json`, `AndroidManifest.xml`, backup XML), rebuild the APK before testing backup/permission changes.*

### 2.2 Required Test Setup Checklist
1. **Backend Target**: Verify whether the build points to **local**, **staging**, or **live** API (`https://dfarm-backend.onrender.com/api/v1` is Render-hosted; note cold start after idle may take **25+ seconds** — `BUG-P2-002`).
2. **Test Accounts (SYNTHETIC ONLY)**: Never test with real farmer, buyer, or dairy owner phone numbers. Prepare:
   - `QA_FARMER_A`: Approved Farmer at Synthetic Dairy A (plus a second dairy membership if testing dairy switching).
   - `QA_FARMER_B`: Approved Farmer at Synthetic Dairy B (for cross-dairy isolation checks).
   - `QA_BUYER_NO_SHOP`: Active Milk Buyer at a dairy where `hasOwnShop = false`.
   - `QA_BUYER_WITH_SHOP`: Active Milk Buyer at a dairy where `hasOwnShop = true`.
   - `QA_STAFF_OWNER`: Dairy Owner/Admin with organization-wide scope.
   - `QA_STAFF_CENTER`: Center-scoped Collection Operator / Manager (1 assigned center only).
   - `QA_SUPER_ADMIN`: Web-only admin account (must be rejected inside the mobile app).
3. **Permissions**: Prepare to test both **Allow** and **Deny** for Camera, Location, Bluetooth Scan/Connect (Android 12+), and Photos/Media.
4. **Evidence Rules**: For every `FAIL` or `BLOCKED` case, capture:
   - Screenshot (or short screen recording for lifecycle/loading bugs).
   - Exact date/time, device model, Android version, app version, active role, active language.
   - Masked HTTP error / reference code if visible. **NEVER screenshot or paste OTP codes, JWT tokens, passwords, bank account numbers, or real people's faces.**

---

## Chapter 3 — Login and Authentication

### 3.1 Screens Covered
- **Unified Login** (`/(auth)/unified-login`)
- **Unified OTP Verification** (`/(auth)/unified-verify-otp`)
- **Account Context Chooser** (`/(auth)/account-context`)
- **Staff Multi-Dairy Selector** (`/(auth)/staff-dairy-select`)
- **Staff Invite Activation** (`/(auth)/staff-invite-activate`)
- **Primary Device Recovery** (`/(auth)/device-recovery`)
- **Legacy Farmer Login / OTP / Dairy Select** (`/(auth)/login`, `verify-otp`, `select-dairy`)

### 3.2 Validation & Business Rules
- Mobile number must be a valid **10-digit Indian mobile starting with `6`, `7`, `8`, or `9`**.
- OTP is **6 digits**, time-limited, and verified strictly by the server.
- Wrong, expired, or reused OTP must fail with a clear message and must not open any protected screen.
- **2-Device Limit**: One person can keep **at most 2 active phones** (`PRIMARY` and `SECONDARY`) across all roles and dairies. A 3rd phone is blocked with `DEVICE_LIMIT_REACHED` until a `SECONDARY` phone is revoked or `PRIMARY` recovery is completed.
- **Prompt 5 Fix (`SEC-013` / `BUG-P2-013`)**: Completing Primary Device Recovery for a single-context **Milk Buyer** now routes to the **Buyer dashboard**, not the Farmer dashboard.
- **Logout**: Clears the active session tokens locally and returns to login while keeping app language and persistent installation ID intact.

### 3.3 Step-by-Step Quick Test (`TC-AUTH-001`)
1. Launch `DDFarm` fresh → Confirm splash animation plays and navigates to login.
2. Enter invalid number `12345` → Tap Send OTP → **Expected**: Inline error; no network OTP sent.
3. Enter `QA_FARMER_A` number → Tap Send OTP → **Expected**: OTP screen opens; resend cooldown works.
4. Enter wrong 6-digit OTP `000000` → Tap Verify → **Expected**: Clear error message; stays on OTP screen.
5. Enter valid synthetic OTP → **Expected**: Single context opens dashboard directly; multi-context opens Account Context Chooser.
6. Force-close and reopen app → **Expected**: User remains logged in to the same role and dairy.
7. Tap Logout → Press Android Back → **Expected**: Cannot return to dashboard without logging in again.

---

## Chapter 4 — Registration and Account Setup

- **Farmer Self-Registration (`IMPLEMENTED`)**:
  1. From login, open **Find Nearby Dairy** (`/(onboarding)/dairy-discovery`). Test search and GPS permission (allow & deny).
  2. Select a synthetic dairy → Opens **Registration Form** (`/(onboarding)/register`).
  3. Fill Full Name (min 3 chars), Village, Milk Type (`COW`/`BUFFALO`), optional bank beneficiary details (verify account number confirmation matches), and consent checkbox.
  4. Continue to **Face Enrollment** (`/(onboarding)/face-enroll`) → Capture 5 samples using synthetic/approved fixture only *(never enroll random bystanders)*.
  5. Note: On-device real-time face-box detection is `DISABLED INTENTIONALLY` (`faceDetected` starts `true`); embeddings are generated **on the server**.
  6. Submit → Opens **Pending Approval** (`/(onboarding)/pending-approval`), which polls every 10 seconds.
  7. If Dairy Admin **Rejects** the test application, tap **Re-apply** → **Prompt 5 Fix (`BUG-P2-014`)**: Dairy selection and mobile number (when provided) now carry forward to the registration screen.
- **Milk Buyer Self-Registration**: **`NOT IMPLEMENTED`**. Buyers are created by Dairy Admin in the web portal first, then sign in with OTP on mobile.
- **Staff Registration**: **`IMPLEMENTED`** via **Staff Invite Activation** (`staff-invite-activate`) using a Dairy Admin invite code + OTP.

---

## Chapter 5 — Profile and Dairy Management

- **Farmer Profile**: Displays name, farmer code, connected dairy, language selector (`mr`/`en`/`kn`), **App Diagnostics** (50-event safe ring buffer), **Update Face**, **Device Security**, **Support**, and **Delete Account** (opens a support ticket / links to legal deletion flow).
  - *Known gap*: **Edit Profile / Bank Details UI** is `BACKEND ONLY` (`CM-PROFILE-002` — no edit form exists in the mobile screen yet).
- **Dairy Switching**: Farmers with memberships in multiple dairies can switch via the Dairy Switch modal / `select-dairy`. Staff with multiple dairies use `staff-dairy-select`.
- **Buyer Profile**: Shows Buyer name, connected dairy, language selector, Orders, Subscriptions, Addresses, Help & Support (*static placeholder modal* — `CM-BUYER-PROF-002`), About, and Logout.
  - *Known gap*: Buyer Profile does **not** yet link to Device Security (`BUG-P2-026`).
- **Isolation Check**: After switching account or dairy, verify previous dairy's farmer name, bills, or milk quantities never appear.

---

## Chapter 6 — Customer / Farmer Module

Verify each screen using `QA_FARMER_A`:
1. **Home (`/(main)`)**: Displays total milk KPIs (**must NOT add `KG` and `LITERS` together into one fake total** — mixed-unit guard), recent pours, active shift status, and realtime sync (8 s polling fallback).
2. **Collection History (`/(main)/collection`)**: Filter by date/shift/category, open any receipt detail modal, export **Milk Diary PDF**.
3. **Bills (`/(main)/bills`)**: View monthly billing list and detail, download **Bill PDF**.
4. **Ledger (`/(main)/ledger`)**: Check debit/credit entries, running balance, **Annual Bonus** summary & PDF, and submit a synthetic **Advance Request** (online only).
5. **Support (`/(main)/support`)**: Browse Knowledge Base articles, view existing tickets, create a synthetic ticket with attachment.
6. **Notifications**: Displays up to 50 recent in-app notifications (*OS push/FCM is `NOT IMPLEMENTED`*).

---

## Chapter 7 — Buyer Module & `hasOwnShop` Business Rule

**Critical Business Rule — Never Miss This!**
- **Fresh Milk** is the **dairy's own product** and **MUST stay visible and orderable even when `hasOwnShop = false`**.
- `hasOwnShop` (controlled strictly by **Super Admin** on web) controls **additional dairy-shop products only** (paneer, ghee, curd, etc.).

### How to Test Both Cases
- **Case 1 (`QA_BUYER_NO_SHOP`, `hasOwnShop = false`)**:
  1. Open Buyer Home & Explore → **Expected**: Fresh milk listings from the connected dairy ARE visible and can be added to cart and ordered (COD).
  2. Additional dairy-shop products are restricted according to the dairy's setting.
- **Case 2 (`QA_BUYER_WITH_SHOP`, `hasOwnShop = true`)**:
  1. Open Buyer Home & Explore → **Expected**: Both fresh milk AND the dairy's additional shop products appear under the connected dairy supplier.
- **Cart, Addresses, Checkout, Orders, Subscriptions**:
  1. Add items to Cart → *Note*: On Android native builds, cart persistence is **not yet backed by SQLite/SecureStore** (`BUG-P2-019` — verify current behavior and log if cart clears after force-stop).
  2. Open **Addresses** → Add/edit manual address (Google Maps pin drop is `DISABLED UNINTENTIONALLY` if Maps API key is not configured — `CM-BUYER-ADDR-003`). Press Android Back inside the modal → **Prompt 5 Fix (`BUG-P2-015`)**: Modal closes cleanly.
  3. Open **Checkout** → Select delivery slot → Confirm payment shows **COD only** (Online payment gateway is `NOT IMPLEMENTED`, returns `503`).
  4. Place synthetic COD order → Confirm it appears in **Orders** with the correct seller/dairy name. Test **Cancel Order** modal + Android Back.
  5. Open **Subscriptions** → Create a synthetic COD subscription (max 12 items), test Pause / Resume / Skip Date / Cancel, and test Android Back inside both modals.

---

## Chapter 8 — Collection and Measurement (Staff Portal)

- Accessible only to `STAFF` roles with collection permissions (`/(staff)/module/milk-collection`).
- Displays the dairy's configured **Milk Category** (`COW` / `BUFFALO` / `MIXED`), **Measurement Unit** (`KG` or `LITERS` — never assumed blindly), and enabled quality fields (**FAT**, and **SNF** and/or **Degree/CLR** based on dairy settings).
- **Important**: Confirm that when a user types or changes quantity/FAT/SNF, the screen handles validation errors clearly without creating duplicate pours on retry (*known risk `BUG-P2-023`: `intakeAttemptKey` behavior on keystrokes and `MANUAL_OVERRIDE` duplicate guard*).
- Confirm **Prompt 5 Fixes (`BUG-P2-008..012`)**: Switch between an org-wide Staff account and a center-scoped Staff account on `Billing & Payments`, `Advances`, `Ledger`, `Bonus`, and `Retail Dispatch` — **Expected**: Restricted accounts see the scope-restricted notice cleanly with **zero React hook crash**.

---

## Chapter 9 — Offline Functionality

**Truth About Current Offline Behavior**:
- **Works Offline Today (`Category A`)**: Language switching (`en`/`mr`/`kn`), static Privacy Policy, Diagnostics view, and 6 non-sensitive draft entity types inside the internal SQLite engine (no UI forms wired yet).
- **Cached In Memory Only (`Category B`)**: Screens already loaded during the current app run stay visible briefly if internet drops, **but disappear after force-close/restart**.
- **Built But Locked / Unwired (`Category C`)**: Offline provisional writes for `MILK_COLLECTION`, `RETAIL_SALE`, and `ADVANCE` exist in code, **but are intentionally locked behind `strictNonSensitiveAllowlistEnforced = true`** and not yet wired to UI screens (`BUG-P2-017`). Do NOT expect a milk pour form to save offline today!
- **Online-Only / Server-Confirmed (`Category D`)**: Login, OTP, Registration, Face enroll/update, Bills, Payments, Bulk Dispatch, Approvals, Checkout, Orders, Subscriptions, Support, Device Management, Account Deletion.

### Safe Airplane Mode Test Steps
1. Open the app while online on a synthetic account.
2. Turn **Airplane Mode ON** (disconnect Wi-Fi and mobile data).
3. Navigate across cached tabs → Check offline notice banners appear clearly and no fake "Success" message shows when attempting a save.
4. Note: Native `@react-native-community/netinfo` is not installed (`BUG-P2-028`), so the offline badge may only update after an API attempt or app resume.
5. Turn **Airplane Mode OFF** → Pull to refresh / tap Retry → Confirm data loads cleanly.

---

## Chapter 10 — SQLite and Local Data

- The mobile app stores its local offline database in `ddfarm_customer_offline.db` (Android sandbox) using `expo-sqlite` with **SQLCipher** compiled statically into `libexpo-sqlite.so` across all 4 Android CPU architectures.
- On Web, IndexedDB uses `ddfarm_customer_offline_v1` with AES-256-GCM encryption (separate from the legacy Collection PWA database `dfarm_collection_local_db`).
- **Prompt 5 Fix (`SEC-006` / `BUG-P2-030`)**: New Android backup rules (`dfarm_backup_rules.xml` and `dfarm_data_extraction_rules.xml`) exclude **both** `SecureStore` and the `database` directory from Android Auto-Backup and device-to-device transfer so an encrypted database cannot be restored onto another phone without its key. *(Requires rebuilt APK to verify on device.)*
- **Prompt 5 Fix (`BUG-P3-001`)**: `OfflineBusinessOperations.enqueueProvisionalMilkCollection()` now rejects missing/negative/NaN FAT, SNF, and Degree values cleanly instead of crashing on `.toFixed()`.
- **Tester Safety Rule**: **Never manually delete app database files, edit SQLite rows, or clear real user data** to force a test to pass.

---

## Chapter 11 — Offline Sync

- When offline outbox syncing is active (engine verified on disk `node:sqlite` + backend `pg-mem`), the lifecycle is:
  `Save locally → Create Outbox entry → SyncCoordinator sends batch of up to 10 (max 50) → Backend checks device/actor/tenant/idempotency SHA-256 hash → Returns per-event ACK (APPLIED, DUPLICATE, CONFLICT, REJECTED_AUTH, REJECTED_VALIDATION) → Local row updated`.
- **Duplicate Protection**: Same idempotency key + same payload → `DUPLICATE` (no double row!). Same key + different payload → `CONFLICT` (no silent overwrite!).
- **Missing Server Reply**: If the server finishes saving but the phone loses connection before receiving ACK, the event stays `PENDING` and retries safely with the same idempotency key.
- **Known UI Gaps (`BUG-P2-017`)**: Today there is **no manual "Sync Now" button**, **no Outbox Queue screen**, and **no Conflict Review screen** in the mobile UI.

---

## Chapter 12 — API and Backend Verification

- Every mobile action talks to `/api/v1/*` through `apiClient` (Axios).
- **Prompt 5 Fix (`SEC-012`)**: Public Account Deletion screens (`LegalPrivacyDeletionViews.tsx`) now also route through `apiClient` instead of raw `fetch()`, inheriting timeouts, correlation IDs, and safe public-endpoint handling.
- **Prompt 5 Fix (`SEC-004`)**: Correlation and idempotency key helpers now prefer cryptographic randomness (`crypto.getRandomValues`).
- **Common HTTP Status Meanings**:
  - `200/201` — Success
  - `400/422` — Invalid input (check form message)
  - `401` — Not logged in / expired session / revoked device (must redirect to login or refresh once)
  - `403` — Role, center, dairy, or permission denied (must NOT show restricted data)
  - `404` — Resource not found
  - `409` — Conflict (e.g., `DEVICE_LIMIT_REACHED` or duplicate/version conflict)
  - `429` — Rate limit active (wait briefly and retry — active in live backend!)
  - `500/503` — Server error or unavailable feature (e.g., Buyer `ONLINE` payment returns `503`)
- When logging a bug, record: screen name, action clicked, time, HTTP status code, and error message/code (never tokens or OTPs).

---

## Chapter 13 — Security and Privacy

1. **Tenant Isolation**: Log in as `QA_FARMER_A` (Dairy A). Confirm you can never see `QA_FARMER_B` (Dairy B) collections, bills, or orders.
2. **Center Isolation**: Log in as `QA_STAFF_CENTER` (Center 1). Confirm org-wide financial modules (`Billing`, `Advances`, `Ledger`, `Bonus`, `Retail Dispatch`) show the scope-restricted view cleanly (and do **not** crash!).
3. **2-Device Rule & Account Deletion (`SEC-002` / `BUG-P2-020` Fixed)**: If a synthetic user is **both** a Farmer and an active Buyer, deleting their Farmer account now **keeps their personal device ACTIVE** until the Buyer membership (and any Staff account) is also revoked.
4. **Permissions (`SEC-007` Fixed)**: Unused `USE_BIOMETRIC` was removed from `app.json` and `AndroidManifest.xml`. Verify rebuilt APK only asks for Camera, Location, Bluetooth, and Media when the related screen is opened.
5. **Sensitive Data**: Verify no OTP, JWT token, password, bank account number, or face embedding ever appears in on-screen messages, screenshots, or crash logs.

---

## Chapter 14 — Language Testing (`en` / `mr` / `kn`)

1. Switch language to **Marathi (`मराठी`)** on Login → Verify labels, buttons, errors, and onboarding steps render in clean Devanagari script without truncation or `?` boxes.
2. Force-close and reopen app → Confirm Marathi stays selected (**known minor risk `BUG-P2-029`**: brief English flash on cold start).
3. Repeat for **Kannada (`ಕನ್ನಡ`)**.
4. Log into **Buyer** portal in Marathi/Kannada → Record every remaining English screen (`BUG-P2-018` is an open known issue until Buyer i18n sprint).
5. Check Indian currency (`₹`), dates, and milk units (`kg`/`किलो`/`ಕೆ.ಜಿ` vs `L`/`लि`/`ಲೀ`).

---

## Chapter 15 — Device, Face and Hardware

- **Camera & Face Enrollment**:
  - Deny Camera permission → Verify friendly error + retry/settings guidance (no crash).
  - Never enroll real customer faces during QA; use approved synthetic test images only.
  - Note: Cross-customer / reinstall duplicate face check is **`NOT IMPLEMENTED`** (`SEC-003`) — track as an open security requirement.
- **EKOMILK / ESP32 BLE & Calibration (`Staff Only`)**:
  - Deny Bluetooth permission → Confirm clear message.
  - Open Calibration section → **Prompt 5 Fix (`BUG-P2-024` / `SEC-018`)**: `After Value` field now opens numeric decimal keypad (`decimal-pad`), and typed passcodes clear immediately on error or leaving the screen.
  - *Physical Analyzer / Scale / RFID / Thermal Printer tests require actual hardware (`BLOCKED` without devices).*

---

## Chapter 16 — Error and Recovery Testing

Test each scenario safely:
- **Network Drop During Form Submit**: Confirm spinner stops, clear error appears, no duplicate record created on retry.
- **Backend Cold Start (Render)**: After idle, first load may wait >25 seconds (`BUG-P2-002`). Retry once warm and record timing.
- **Android Back Button**: Press Back inside **all 12 modals** (`Addresses`, `Explore Filters`, `Order Details`, `Cancel Order`, `Buyer Settings/Help/About`, `Create Subscription`, `Skip Date`, `Dairy Store Form/Price/Stock`) — **Prompt 5 Fix (`BUG-P2-015`)**: Every modal must close cleanly without exiting the app.
- **App Background & Resume**: Switch to another app for 30 seconds, lock/unlock phone, return to `DDFarm` → Verify session preserved and no frozen screen.
- **Rapid Double-Tap**: Tap Save / Submit / Place Order twice rapidly → Confirm button disables while loading and only 1 record is created.

---

## Chapter 17 — Complete Manual Test Execution Index

All step-by-step executable test cases (with exact Test Case ID, Functionality ID, Module, Feature, Scenario, Preconditions, Account Type, Synthetic Data ID, Environment, Step Number, Exact Steps, Expected Result, Actual Result, Status, Bug ID, Security Finding ID, Evidence Reference, and Tester Notes) live in the **5 Prompt 5 CSV Execution Sheets** in the same folder:
1. `CUSTOMER_APP_MASTER_MANUAL_TEST_EXECUTION_SHEET.csv` — Master roll-up across all `111` `CM-*` functionalities.
2. `CUSTOMER_APP_FUNCTIONAL_TEST_EXECUTION_SHEET.csv` — Functional workflows (Auth, Onboarding, Farmer, Buyer, Staff, Hardware, i18n).
3. `CUSTOMER_APP_OFFLINE_SYNC_TEST_EXECUTION_SHEET.csv` — SQLite integrity, encryption, allowlist lock, outbox, sync, idempotency, conflict tests.
4. `CUSTOMER_APP_SECURITY_TEST_EXECUTION_SHEET.csv` — Updated Prompt 4 + Prompt 5 security test sheet (`SEC-TC-001..040` + Prompt 5 regression rows).
5. `CUSTOMER_APP_REGRESSION_TEST_EXECUTION_SHEET.csv` — Prompt 5 bug-fix regression & business-rule protection checks.

---

## Chapter 18 — How to Report a Bug

Every bug ticket must include:
1. **Title** — `[Portal/Module] Short clear symptom` (example: `[Buyer/Cart] Cart empties after Android force-stop`).
2. **IDs** — Functionality ID (`CM-*`), Test Case ID, and linked Bug/Security ID if updating an existing issue.
3. **Environment** — App version, build type (debug/release), Android OS, device model, API target (`local`/`staging`/`live`), language (`en`/`mr`/`kn`).
4. **Role & Synthetic Account** — e.g. `QA_BUYER_NO_SHOP` (never real PII or tokens!).
5. **Exact Steps to Reproduce** — Numbered 1, 2, 3.
6. **Expected vs Actual Result**.
7. **Severity** — `CRITICAL` (crash/security/data loss), `HIGH` (broken major flow), `MEDIUM` (partial/workaround exists), `LOW` (cosmetic/minor).
8. **Evidence** — Screenshot/recording path and sanitized API status/error code.

---

## Chapter 19 — Final Release Checklist (Before Any Production Approval)

- [ ] Rebuild Android APK after Prompt 5 native config edits (`app.json`, `AndroidManifest.xml`, backup XML).
- [ ] Boot a **3–4 GB RAM AVD** or connect a real Android phone and execute blocked Android UI tests.
- [ ] Verify all **P0** fixes (`BUG-P2-001`, `BUG-P2-008..012`, `SEC-002`, `SEC-013`, `BUG-P2-014`) on real Android.
- [ ] Resolve or formally accept open **HIGH** items (`SEC-001` legacy OTP rollout, `SEC-003` cross-customer face dedup, `SEC-022` `zod` upgrade, `BUG-P2-002` Render cold start, `BUG-P2-017` offline UI wiring, `BUG-P2-018` Buyer i18n, `BUG-P2-019` native cart).
- [ ] Verify **Fresh Milk visible with `hasOwnShop = false`** on real Android with synthetic buyer accounts.
- [ ] Execute physical BLE / EKOMILK / RFID / Scale / Thermal Printer checks if releasing Staff hardware features.
- [ ] Confirm Android Auto-Backup excludes `SecureStore` and `ddfarm_customer_offline.db` on rebuilt release APK.
- [ ] Confirm zero secrets, zero test OTPs, and zero real user records exist in build/logs/reports.
- [ ] Obtain Product Owner + Security Lead + QA Lead sign-off.

---

## Chapter 20 — Plain-Language Glossary

| Term | Simple Meaning |
|---|---|
| **API** | The messenger URL that lets the mobile app ask the server for data or save changes. |
| **Backend** | The server program running DFarm's business rules, security checks, and database connections. |
| **SQLite** | A small database file saved directly inside the phone (sandboxed to the app). |
| **SQLCipher** | Encryption add-on for SQLite that scrambles the local database so others cannot read it. |
| **Offline Cache** | Saved copy of server data viewed while internet is unavailable (may be outdated). |
| **Outbox** | A waiting list of offline changes saved on the phone until internet returns. |
| **Sync** | Sending waiting outbox items to the server and updating the phone with the server's reply. |
| **Idempotency** | Safety rule ensuring that retrying the exact same save request never creates duplicate records. |
| **Tenant** | One dairy organization. Tenant isolation means Dairy A can never see Dairy B's data. |
| **Session** | Proof that you are logged in on this phone (expires automatically or when revoked/logged out). |
| **Token** | A secret passkey string sent behind the scenes with API requests (never share or screenshot it). |
| **RBAC** | Role-Based Access Control — rules controlling which screens/actions Farmer, Buyer, and Staff roles can use. |
| **Migration** | A controlled database upgrade script that adds tables/columns without erasing existing data. |
| **Server Acknowledgement (ACK)** | The server's explicit confirmation (`APPLIED`, `DUPLICATE`, `CONFLICT`, or `REJECTED`) for a synced item. |
| **Regression** | Re-testing existing features after a bug fix to make sure nothing else broke. |
| **Test Evidence** | Proof a test ran (screenshots, logs, test output JSON, sanitized HTTP status codes). |


---

## Chapter 21 — Phase 22 Operational QA Addendum (Optional Face Enrollment, Clean Dashboard, Bills/Ledger Parity & Offline Recovery)

> **Safety Boundary:** Read-only viewing tests do not modify records. Steps marked **[MUTATING]** submit real registration requests or support tickets — execute ONLY against an isolated QA/staging dairy.

### 21.1 New Customer Registration with Optional Face Enrollment
1. **Skip for Now Path [MUTATING]:**
   - Register Details -> OTP -> Select Dairy -> Fill Name, Village, Milk Type, Bank Details, Consent -> Tap Next.
   - On the Biometric screen, tap **`Skip for Now`**.
   - **Expected:** No camera permission prompt blocks submission; no waiting for biometric model readiness; registration completes as `PENDING_APPROVAL`; Pending Approval screen explicitly states **`Skipped (Optional — enroll from Profile)`** (never falsely claiming 128-D vector enrolled).
2. **Enroll Face Path & Retry [MUTATING]:**
   - Deny camera permission -> verify clear guidance + **`Skip for Now`** remains available.
   - Grant camera permission -> if model fails/times out, verify error message + Retry preserves all form inputs without losing dairy selection.
3. **Later Enrollment from Profile [MUTATING]:**
   - After approval, open **Profile -> Account & Biometrics -> Update Face** and enroll 5 quality-checked samples.

### 21.2 Simplified Farmer Dashboard Verification (Read-Only)
1. Confirm **NO** `Test Face` debug chip appears near the dairy selector.
2. Confirm **NO** redundant `Face Sensor` quick action card appears at the bottom of Home.
3. Confirm **NO** duplicate brass `Face Biometrics Not Enrolled` banner crowds the Home screen (enrollment lives cleanly in Profile).
4. Verify Home shows: Today's Milk Qty (Cow/Buffalo split), Quality (FAT/SNF/CLR when present) & Rate, Khata/Payable Balance, Recent Entries (max 3), and **Latest Bill Status** (status badge + remaining due).
5. Simulate server failure / offline -> verify explicit error message + Retry appears instead of silently displaying `₹0.00`.

### 21.3 Collection, Bills, Ledger & Payment History Parity (Read-Only)
1. Pull to refresh on Home, Collection, Bills, and Ledger; verify totals match Backend API / Dairy Admin down to `₹0.00` (including opening balance, feed repayments/returns, advance installment, prior settled payouts, closing balance, and negative balance due-to-dairy).
2. Switch tabs rapidly -> verify no infinite loading spinner or duplicate API burst on every focus.
3. Open **Bills** while offline or simulating `500` -> confirm Loading spinner clears and Retry button appears (never showing empty "No bills yet" on error).
4. Switch accounts / dairies (if multi-membership) -> confirm previous dairy's collection/bill/ledger/support cache is cleared completely.

### 21.4 Localization Check (EN / MR / KN)
1. Toggle language in **Profile** across **English**, **मराठी**, and **ಕನ್ನಡ**.
2. Verify all Phase 22 labels (`Skip for Now`, `Latest Bill Status`, `Opening Balance`, `Closing Balance`, `Feed Repayments`, `Feed Returns`, `Advance Installment Due`, `Previous Settled Payouts`, loading/error messages) translate cleanly without clipping or overlap.
