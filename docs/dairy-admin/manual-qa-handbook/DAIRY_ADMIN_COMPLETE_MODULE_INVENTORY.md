# DFarm Dairy Admin — Complete Module & Functionality Inventory

**दस्तऐवज क्रमांक:** Document 1 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/category-aware-milk-measurement-parity`  
**Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Application Scope:** `apps/dfarm-dairy-admin` (Dairy Admin Only; Embedded Farmer Portal `MOD-32` वेगळी boundary म्हणून दाखवली आहे; Super Admin-only screens समाविष्ट नाहीत)  
**Discovery Mode:** Read-Only Source Analysis (`SOURCE VERIFIED`). **Runtime Verification:** `0%` (Chrome remote debugging `DevToolsActivePort` अनुपलब्ध असल्याने live browser inspection होऊ शकली नाही). **DB Live Verification:** `0%` (schema/migrations source-verified only).

---
## 1. सारांश आकडेवारी (Actual Source-Verified Counts)

| मोजमाप (Metric) | संख्या | तपशील |
|---|---|---|
| एकूण Modules (`MOD-01`–`MOD-32`) | **32** | **31** Dairy Admin / Public / Shell modules (`MOD-01`–`MOD-31`) + **1** Embedded Farmer Portal boundary (`MOD-32`) |
| शुद्ध Dairy Operations Modules (`DAIRY_ADMIN_OPS`) | **28** | `MOD-04` ते `MOD-31` |
| `App.tsx` मधील `<Route>` declarations | **46** | 6 Public paths (4 pages + 2 aliases), 1 layout wrapper `/`, 1 `index` redirect, 1 `*` catch-all, 5 Farmer Portal routes, 1 shared `/support`, 31 Staff routes |
| Dairy Admin + Public concrete URL routes (Farmer वगळून) | **38** | 6 Public + 1 Shared (`/support`) + 31 Staff routes (Hidden: `/quality/analytics`, `/feed/sales` alias, `/customers/detail/:id`) |
| Distinct UI Screen Labels / States (Non-Farmer) | **66** | Pages, major tabs, backend-only gap slots व layout shell धरून |
| एकूण Permanent Functionality IDs (`DA-*`) | **179** | **178** Dairy Admin / Public / Shell + **1** Embedded Farmer Portal boundary (`DA-FARMERP-001`) |
| शुद्ध `DAIRY_ADMIN_OPS` Functionality IDs | **155** | `MOD-04`–`MOD-31` |
| `PUBLIC_AUTH` / `PUBLIC_LEGAL` / `SHELL` IDs | **11 / 2 / 10** | Login/Activation, Legal/Compliance, App Shell |
| Duplicate IDs | **0** | सर्व `DA-*` IDs पुढे Prompts 2–5 मध्ये कायम राहतील |

> [!NOTE]
> **Scope Separation Rule:** `apps/dfarm-super-admin` मधील कोणतीही Super Admin-only स्क्रीन या inventory मध्ये मोजलेली नाही. तसेच `MOD-32` (`/farmer/*`) ही `dfarm-dairy-admin` app मध्ये embedded असलेली **Farmer Self-Service boundary** असल्याने मुख्य Dairy Admin counts मधून वेगळी ठेवली आहे.

## 2. Module Directory Overview

| Code | Group | Module Name | Route(s) | Menu Visibility | Items | Primary Component | Backend Router |
|---|---|---|---|---|---|---|---|
| `MOD-01` | `PUBLIC_AUTH` | Public Auth, Activation & Unified Login | `/login, /activate` | Public (Unauthenticated) | **11** | `apps/dfarm-dairy-admin/src/pages/auth/Login.tsx, ActivationPage.tsx` | `auth.routes.ts, unified-auth.routes.ts, dairies.routes.ts` |
| `MOD-02` | `PUBLIC_LEGAL` | Public Legal & Compliance Pages | `/privacy, /privacy-policy, /account-deletion, /delete-account` | Public (Link from /login) | **2** | `PrivacyPolicyPage.tsx, AccountDeletionPage.tsx` | `publicPages.ts / publicDeletion.routes.ts (backend separate)` |
| `MOD-03` | `SHELL` | App Shell, Navigation, Notifications & Session | `/* (AdminLayout wrapper)` | All Authenticated Users | **10** | `AdminLayout.tsx, Header.tsx, Sidebar.tsx, AuthContext.tsx, I18nContext.tsx` | `notifications.routes.ts, devices.routes.ts, dairy-store.routes.ts` |
| `MOD-04` | `DAIRY_ADMIN_OPS` | Dairy Dashboard & Realtime Monitoring | `/dashboard` | Sidebar: Overview → Dairy Dashboard | **8** | `apps/dfarm-dairy-admin/src/pages/dashboard/Dashboard.tsx` | `dairy-admin.routes.ts, dashboard.routes.ts, reports.routes.ts, staff.routes.ts` |
| `MOD-05` | `DAIRY_ADMIN_OPS` | Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements | `/profile (?tab=...&centerId=...)` | Sidebar: Governance → Dairy Profile | **8** | `apps/dfarm-dairy-admin/src/pages/profile/DairyProfile.tsx` | `dairies.routes.ts, dairy-sales.routes.ts` |
| `MOD-06` | `DAIRY_ADMIN_OPS` | Farmer / Customer Directory & Dossier | `/customers/directory, /customers/detail/:id` | Sidebar: Daily Ops → Farmer Directory; Detail route hidden from sidebar | **6** | `CustomerDirectory.tsx, CustomerDetail.tsx` | `customers.routes.ts, collections.routes.ts, ledger.routes.ts, bills.routes.ts, feed.routes.ts, payments.routes.ts` |
| `MOD-07` | `DAIRY_ADMIN_OPS` | Pending Approvals & Offline Reconciliation | `/customers/approvals` | Sidebar: Daily Ops → Pending Approvals (badge count) | **5** | `apps/dfarm-dairy-admin/src/pages/customers/PendingApprovals.tsx` | `customers.routes.ts` |
| `MOD-08` | `DAIRY_ADMIN_OPS` | Milk Buyer Management | `/customers/buyers` | Sidebar: Daily Ops → Buyer Management (ALWAYS visible regardless of hasOwnShop!) | **5** | `apps/dfarm-dairy-admin/src/pages/customers/BuyerManagement.tsx` | `dairy-buyers.routes.ts` |
| `MOD-09` | `DAIRY_ADMIN_OPS` | Face Biometrics Lifecycle | `/biometrics/face-enrollment` | Sidebar: Daily Ops → Face Biometrics | **4** | `apps/dfarm-dairy-admin/src/pages/biometrics/FaceEnrollmentList.tsx` | `biometric.routes.ts (/identity/face/enrollments)` |
| `MOD-10` | `DAIRY_ADMIN_OPS` | RFID Card Registry & Dairy Debit Cards | `/rfid/cards` | Sidebar: Daily Ops → RFID Card Registry | **7** | `apps/dfarm-dairy-admin/src/pages/rfid/RfidManagement.tsx` | `rfid.routes.ts` |
| `MOD-11` | `DAIRY_ADMIN_OPS` | Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy | `/collection/live` | Sidebar: Daily Ops → Live Collection Desk | **6** | `apps/dfarm-dairy-admin/src/pages/collection/LiveCollectionCounter.tsx` | `collections.routes.ts, rate-charts.routes.ts` |
| `MOD-12` | `DAIRY_ADMIN_OPS` | Collection Sessions | `/collection/sessions` | Sidebar: Daily Ops → Collection Sessions | **4** | `apps/dfarm-dairy-admin/src/pages/collection/CollectionSessions.tsx` | `collections.routes.ts` |
| `MOD-13` | `DAIRY_ADMIN_OPS` | Milk Collection & Dairy Sales Register | `/collection/register` | Sidebar: Daily Ops → Milk Collection Register | **4** | `apps/dfarm-dairy-admin/src/pages/collection/MilkCollectionRegister.tsx` | `collections.routes.ts, dairy-sales.routes.ts` |
| `MOD-14` | `DAIRY_ADMIN_OPS` | Quality Analytics (HIDDEN ROUTE) | `/quality/analytics` | HIDDEN (Registered in App.tsx:266, NOT linked in Sidebar.tsx!) | **1** | `apps/dfarm-dairy-admin/src/pages/quality/QualityAnalytics.tsx` | `collections.routes.ts` |
| `MOD-15` | `DAIRY_ADMIN_OPS` | Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder | `/rate-charts` | Sidebar: Rates, Accounts & Store → Milk Rate Charts | **8** | `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx (4597L)` | `rate-charts.routes.ts, dairies.routes.ts` |
| `MOD-16` | `DAIRY_ADMIN_OPS` | Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory | `/milk-sales` | Sidebar: Daily Ops → Milk Sales & Bulk Dispatch | **14** | `MilkSalesAndDispatch.tsx, MilkTankInventoryTab.tsx` | `dairy-sales.routes.ts, milk-inventory.routes.ts` |
| `MOD-17` | `DAIRY_ADMIN_OPS` | Farmer Advances & Loan Recovery | `/advances` | Sidebar: Rates, Accounts & Store → Advances & Loans | **7** | `apps/dfarm-dairy-admin/src/pages/advances/AdvancesManagement.tsx` | `ledger.routes.ts (/ledger/advances/*)` |
| `MOD-18` | `DAIRY_ADMIN_OPS` | Annual Bonus & Incentives | `/bonus` | Sidebar: Rates, Accounts & Store → Annual Bonus | **6** | `apps/dfarm-dairy-admin/src/pages/bonus/AnnualBonusManagement.tsx (1699L)` | `bonus.routes.ts` |
| `MOD-19` | `DAIRY_ADMIN_OPS` | Customer Account Ledger (Khata) | `/ledger` | Sidebar: Rates, Accounts & Store → Customer Ledger | **2** | `apps/dfarm-dairy-admin/src/pages/ledger/CustomerLedgerView.tsx` | `ledger.routes.ts` |
| `MOD-20` | `DAIRY_ADMIN_OPS` | Milk Bills & Settlement Statements | `/billing` | Sidebar: Rates, Accounts & Store → Milk Bills & Statements | **4** | `apps/dfarm-dairy-admin/src/pages/billing/BillingManagement.tsx` | `bills.routes.ts` |
| `MOD-21` | `DAIRY_ADMIN_OPS` | Payment Register, Settlement Batches & Union Bank Payout | `/payments` | Sidebar: Rates, Accounts & Store → Payment Register | **6** | `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx (1465L)` | `payments.routes.ts, reconciliation.routes.ts` |
| `MOD-22` | `DAIRY_ADMIN_OPS` | Cash & Bank Book | `/cash-bank-book` | Sidebar: Rates, Accounts & Store → Cash & Bank Book | **3** | `apps/dfarm-dairy-admin/src/pages/accounts/CashBankBook.tsx` | `reports.routes.ts` |
| `MOD-23` | `DAIRY_ADMIN_OPS` | Feed & Stock Inventory (incl. /feed/sales alias) | `/feed/inventory, /feed/sales` | Sidebar: Rates, Accounts & Store → Feed & Stock Inventory (`/feed/sales` hidden alias!) | **7** | `FeedInventory.tsx (1951L), FeedAccountingTabs.tsx (340L)` | `feed.routes.ts` |
| `MOD-24` | `DAIRY_ADMIN_OPS` | Dairy Store Products (hasOwnShop Gated) | `/dairy-store/products` | Sidebar: Rates, Accounts & Store → Dairy Store Products (ONLY if hasOwnShop === true!) | **7** | `apps/dfarm-dairy-admin/src/pages/store/DairyStoreProducts.tsx (993L)` | `dairy-store.routes.ts` |
| `MOD-25` | `DAIRY_ADMIN_OPS` | Buyer Orders & Delivery Policy | `/dairy-store/orders` | Sidebar: Rates, Accounts & Store → Buyer Orders & Delivery (ALWAYS visible regardless of hasOwnShop!) | **6** | `apps/dfarm-dairy-admin/src/pages/store/DairyOrdersPage.tsx` | `dairy-orders.routes.ts` |
| `MOD-26` | `DAIRY_ADMIN_OPS` | Devices, Station Monitoring & EKOMILK Calibration Panel | `/devices` | Sidebar: Governance, Hardware & Support → Devices & Hardware | **5** | `DeviceManagement.tsx (829L), EkomilkCalibrationPanel.tsx (1740L)` | `devices.routes.ts, dairy-admin.routes.ts` |
| `MOD-27` | `DAIRY_ADMIN_OPS` | Reports Hub & Operating Expenses | `/reports` | Sidebar: Governance, Hardware & Support → Reports Hub | **5** | `apps/dfarm-dairy-admin/src/pages/reports/ReportsHub.tsx (1411L), DocumentPrintModal.tsx` | `reports.routes.ts` |
| `MOD-28` | `DAIRY_ADMIN_OPS` | Staff & Granular Permissions | `/staff` | Sidebar: Governance, Hardware & Support → Staff & Permissions | **5** | `apps/dfarm-dairy-admin/src/pages/staff/StaffManagement.tsx (692L)` | `staff.routes.ts` |
| `MOD-29` | `DAIRY_ADMIN_OPS` | HR: Employees, Attendance & Payroll | `/hr/employees, /hr/attendance, /hr/payroll` | Sidebar: Governance → Employees & Salary, Attendance & Leave, Payroll & Payslips | **6** | `EmployeesDirectory.tsx (1203L), AttendanceManagement.tsx (884L), PayrollManagement.tsx (818L)` | `employee.routes.ts, attendance.routes.ts, payroll.routes.ts` |
| `MOD-30` | `DAIRY_ADMIN_OPS` | Audit Trail & Governance Log | `/audit` | Sidebar: Governance, Hardware & Support → Audit Trail | **2** | `apps/dfarm-dairy-admin/src/pages/audit/AuditLogViewer.tsx` | `audit.routes.ts, reports.routes.ts` |
| `MOD-31` | `DAIRY_ADMIN_OPS` | Support & Helpdesk | `/support` | Sidebar: Governance, Hardware & Support → Support & Helpdesk (Shared layout w/ strict role isolation) | **4** | `apps/dfarm-dairy-admin/src/pages/support/SupportHelpdesk.tsx (1094L)` | `support.routes.ts` |
| `MOD-32` | `EMBEDDED_FARMER_PORTAL` | Embedded Farmer Self-Service Portal (NON-ADMIN BOUNDARY) | `/farmer/home, /collections, /ledger, /bills, /bonus` | FARMER_CUSTOMER role ONLY (Blocked for Staff/Admin — separate from Dairy Admin Ops) | **1** | `apps/dfarm-dairy-admin/src/pages/farmer/FarmerPortal.tsx (530L)` | `collections, ledger, advances, bills, bonus, reports` |

## 3. `App.tsx` Complete Route Registration Map (46 Declarations)

| # | Path | Scope | Notes |
|---|---|---|---|
| 1 | `/login` | PUBLIC | Public Login (Staff OTP / Farmer OTP / Unified OTP) |
| 2 | `/activate` | PUBLIC | Dairy Admin Activation Page (`?token=&dairyCode=`) |
| 3–4 | `/privacy`, `/privacy-policy` | PUBLIC | Static Privacy Policy (2 paths, 1 component) |
| 5–6 | `/account-deletion`, `/delete-account` | PUBLIC | Static info SPA page — backend OTP deletion form wired नाही |
| 7 | `/` | SHELL | `AdminLayout` protected wrapper |
| 8 | `(index)` | SHELL | `RoleLandingRedirect` |
| 9–13 | `/farmer/home`, `/collections`, `/ledger`, `/bills`, `/bonus` | FARMER_BOUNDARY | Embedded Farmer Self-Service (`MOD-32`) |
| 14 | `/support` | SHARED | Accessible to both Staff & Farmers (`SupportHelpdesk`) |
| 15 | `/dashboard` | DAIRY_ADMIN | Main Dairy Dashboard |
| 16–19 | `/customers/approvals`, `/directory`, `/buyers`, `/detail/:id` | DAIRY_ADMIN | `/detail/:id` is detail route (not in sidebar) |
| 20 | `/biometrics/face-enrollment` | DAIRY_ADMIN | Face Biometrics Lifecycle |
| 21 | `/rfid/cards` | DAIRY_ADMIN | RFID Cards & Dairy Debit Cards |
| 22–24 | `/collection/live`, `/sessions`, `/register` | DAIRY_ADMIN | Collection Operations |
| 25 | `/milk-sales` | DAIRY_ADMIN | Retail Sales, Bulk Dispatch & Tank/Batch Inventory |
| 26 | `/quality/analytics` | DAIRY_ADMIN (**HIDDEN**) | Registered in `App.tsx:280`, **Sidebar मध्ये link नाही** |
| 27 | `/rate-charts` | DAIRY_ADMIN | Rate Charts, Manual Matrix, Vision OCR, Auto Builder |
| 28 | `/advances` | DAIRY_ADMIN | Farmer Advances & Loans |
| 29 | `/bonus` | DAIRY_ADMIN | Annual Bonus & Incentives |
| 30 | `/ledger` | DAIRY_ADMIN | Customer Account Ledger (Khata) |
| 31 | `/billing` | DAIRY_ADMIN | Milk Bills & Settlement Statements |
| 32 | `/payments` | DAIRY_ADMIN | Payment Register & Union Bank Payout |
| 33 | `/cash-bank-book` | DAIRY_ADMIN | Cash & Bank Book |
| 34–35 | `/feed/inventory`, `/feed/sales` | DAIRY_ADMIN | `/feed/sales` hidden alias -> opens `FeedInventory` default tab |
| 36 | `/dairy-store/products` | DAIRY_ADMIN (`hasOwnShop`) | Sidebar gated by `hasOwnShop === true` |
| 37 | `/dairy-store/orders` | DAIRY_ADMIN | Always visible in sidebar (Fresh Milk orders) |
| 38 | `/devices` | DAIRY_ADMIN | Devices, Station Monitoring & EKOMILK Calibration |
| 39 | `/reports` | DAIRY_ADMIN | Reports Hub & Operating Expenses |
| 40 | `/staff` | DAIRY_ADMIN | Staff Accounts & Granular Permissions |
| 41–43 | `/hr/employees`, `/hr/attendance`, `/hr/payroll` | DAIRY_ADMIN | HR & Payroll Suite |
| 44 | `/audit` | DAIRY_ADMIN | Audit Trail & Governance Log |
| 45 | `/profile` | DAIRY_ADMIN | Dairy Profile, Timezone, SNF Formula, Sales Rates, Measurements |
| 46 | `*` | SHELL | Catch-all `RoleLandingRedirect` |

## 4. Detailed Functionality Inventory by Module

### MOD-01: Public Auth, Activation & Unified Login
- **Group:** `PUBLIC_AUTH` | **Route(s):** `/login, /activate` | **Menu:** Public (Unauthenticated)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/auth/Login.tsx, ActivationPage.tsx`
- **Backend Router(s):** `auth.routes.ts, unified-auth.routes.ts, dairies.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/auth-401-recovery.test.tsx`, `apps/dfarm-dairy-admin/src/test/phase7-web-security-and-i18n.test.tsx`, `services/backend/tests/unified-auth-and-device-security.test.mjs`, `services/backend/tests/global-401-auth-regression.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-AUTH-001` | Login | Staff/Admin OTP Request | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:38-73` | `POST /api/v1/auth/dairy-admin/otp/request` |
| `DA-AUTH-002` | Login | Staff/Admin OTP Verify & Tenant Binding | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:75-109, api/index.ts:402-459` | `POST /api/v1/auth/dairy-admin/otp/verify` |
| `DA-AUTH-003` | Login | Farmer Tab OTP Request & Verify | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:167-186, api/index.ts:537-627` | `POST /api/v1/auth/customer/request-otp, /verify-otp` |
| `DA-AUTH-004` | Login | Unified Sign In OTP Request | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:187-206, api/index.ts:460-476` | `POST /api/v1/auth/unified/otp/request` |
| `DA-AUTH-005` | Login | Unified OTP Verify & Device Registration | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:86-97, api/index.ts:477-513` | `POST /api/v1/auth/unified/otp/verify` |
| `DA-AUTH-006` | Login | Unified Workspace Context Selector | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:111-125, 250-292, api/index.ts:514-536` | `POST /api/v1/auth/unified/context/select` |
| `DA-AUTH-007` | Login | Resend OTP & Change Mobile | `/login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Login.tsx:338-357` | `Re-invokes OTP request endpoint` |
| `DA-AUTH-008` | ActivationPage | Primary Admin Invitation Token Validation | `/activate?token=...` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ActivationPage.tsx:56-120, api/index.ts:3452-3464` | `GET /api/v1/dairies/invitations/validate?token=...` |
| `DA-AUTH-009` | ActivationPage | Activation Mobile OTP Request | `/activate` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ActivationPage.tsx:122-142, api/index.ts:3465-3476` | `POST /api/v1/dairies/invitations/otp/request` |
| `DA-AUTH-010` | ActivationPage | Confirm & Complete Primary Admin Activation | `/activate` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ActivationPage.tsx:144-166, api/index.ts:3477-3489` | `POST /api/v1/dairies/invitations/activate` |
| `DA-AUTH-011` | Backend Only | Staff Email/OTP Invitation Flow (API Only) | `N/A (No UI)` | `BACKEND ONLY` | `None in StaffManagement.tsx` | `POST /api/v1/staff/invitations, GET /validate, POST /otp/request, /activate` |

### MOD-02: Public Legal & Compliance Pages
- **Group:** `PUBLIC_LEGAL` | **Route(s):** `/privacy, /privacy-policy, /account-deletion, /delete-account` | **Menu:** Public (Link from /login)
- **Component(s):** `PrivacyPolicyPage.tsx, AccountDeletionPage.tsx`
- **Backend Router(s):** `publicPages.ts / publicDeletion.routes.ts (backend separate)`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-LEGAL-001` | PrivacyPolicyPage | View Privacy Policy | `/privacy, /privacy-policy` | `FULLY IMPLEMENTED – SOURCE VERIFIED` | `PrivacyPolicyPage.tsx:1-67` | `None (Static React Page)` |
| `DA-LEGAL-002` | AccountDeletionPage | View Account & Data Deletion Policy | `/account-deletion, /delete-account` | `PARTIALLY IMPLEMENTED` | `AccountDeletionPage.tsx:1-64` | `None (Static Info Only — backend /api/v1/public/account-deletion NOT wired)` |

### MOD-03: App Shell, Navigation, Notifications & Session
- **Group:** `SHELL` | **Route(s):** `/* (AdminLayout wrapper)` | **Menu:** All Authenticated Users
- **Component(s):** `AdminLayout.tsx, Header.tsx, Sidebar.tsx, AuthContext.tsx, I18nContext.tsx`
- **Backend Router(s):** `notifications.routes.ts, devices.routes.ts, dairy-store.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/buyer-menu-and-permissions.test.tsx`, `apps/dfarm-dairy-admin/src/test/phase7-web-security-and-i18n.test.tsx`, `apps/dfarm-dairy-admin/src/test/auth-401-recovery.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-SHELL-001` | Sidebar | Permission & hasOwnShop Scoped Sidebar Navigation | `All protected routes` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Sidebar.tsx:73-269` | `GET /customers/pending (badge), GET /dairy-store/access (hasOwnShop)` |
| `DA-SHELL-002` | AdminLayout | AMC Entitlement Status Banner & Refresh | `All protected routes` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdminLayout.tsx:103-179` | `GET /api/v1/auth/dairy-admin/me` |
| `DA-SHELL-003` | AdminLayout | Offline Fail-Closed Banner & Request Blocker | `All protected routes` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdminLayout.tsx:125-136, api/client.ts:825-835` | `Blocks all non-public fetches when navigator.onLine === false` |
| `DA-SHELL-004` | AdminLayout | Center-Unassigned Warning Banner | `All protected routes` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdminLayout.tsx:137-145` | `Uses AuthContext dataScope` |
| `DA-SHELL-005` | Header | Language Selector (EN / MR / KN) | `All pages incl. /login` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Header.tsx:111, I18nContext.tsx:1-563` | `None (localStorage dfarm_unified_lang)` |
| `DA-SHELL-006` | Header | Device Sync Pill Indicator | `All staff routes` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Header.tsx:41-55, 113-134` | `GET /api/v1/devices` |
| `DA-SHELL-007` | Header | Notifications Bell & Drawer | `All staff routes` | `PARTIALLY IMPLEMENTED` | `Header.tsx:33-39, 137-170` | `GET /api/v1/notifications` |
| `DA-SHELL-008` | Header | Account Dropdown & Sign Out | `All protected routes` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Header.tsx:173-214, AuthContext.tsx:249-255, api/index.ts:825-849` | `POST /api/v1/auth/logout` |
| `DA-SHELL-009` | AdminLayout | Mobile Bottom Quick Navigation Bar | `Mobile viewport (< lg)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdminLayout.tsx:36-79, 185-204` | `None` |
| `DA-SHELL-010` | AuthClient | Automatic Access Token Refresh on 401 | `Global API Interceptor` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `api/client.ts:766-875` | `POST /api/v1/auth/refresh-token` |

### MOD-04: Dairy Dashboard & Realtime Monitoring
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/dashboard` | **Menu:** Sidebar: Overview → Dairy Dashboard
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/dashboard/Dashboard.tsx`
- **Backend Router(s):** `dairy-admin.routes.ts, dashboard.routes.ts, reports.routes.ts, staff.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/dashboard-and-feed-accounting.test.tsx`, `apps/dfarm-dairy-admin/src/test/metrics-429-and-payments.test.tsx`, `apps/dfarm-dairy-admin/src/test/audit-problems-1-to-4-ui.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-DASH-001` | Dashboard | Operational Overview KPI Cards | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:139-160, 622-725` | `GET /api/v1/dairy-admin/metrics, GET /api/v1/dashboard/summary` |
| `DA-DASH-002` | Dashboard | Multi-Filter Strip & Reset | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:534-614` | `Passes query params to metrics, centers/metrics, feed, sessions, participation, trends` |
| `DA-DASH-003` | Dashboard | Realtime SSE Event Stream & Polling Fallback | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:120-127, useDairyAdminRealtimeEvents.ts:1-304` | `POST /api/v1/dairy-admin/events/ticket, GET /api/v1/dairy-admin/events?ticket=...` |
| `DA-DASH-004` | Dashboard | Customer Delivery Participation & Breakdown Table | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:200-210, 728-850` | `GET /api/v1/dairy-admin/participation` |
| `DA-DASH-005` | Dashboard | Date-Wise Milk Collection Trends Bar Chart | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:222-235, 853-888` | `GET /api/v1/reports/collection-trends` |
| `DA-DASH-006` | Dashboard | Centre-Wise Live Overview Cards | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:162-171, 891-978` | `GET /api/v1/dairy-admin/centers/metrics` |
| `DA-DASH-007` | Dashboard | Live Collection Activity Feed (PII Redacted) | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:173-184, 981-998` | `GET /api/v1/dairy-admin/collections/feed?limit=25` |
| `DA-DASH-008` | Dashboard | Session Monitoring Table & Quick Action Buttons | `/dashboard` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `Dashboard.tsx:186-198, 495-531, 1001-1020` | `GET /api/v1/dairy-admin/sessions` |

### MOD-05: Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/profile (?tab=...&centerId=...)` | **Menu:** Sidebar: Governance → Dairy Profile
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/profile/DairyProfile.tsx`
- **Backend Router(s):** `dairies.routes.ts, dairy-sales.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/category-aware-parity-ui.test.tsx`, `apps/dfarm-dairy-admin/src/test/master-measurement-ocr-admin.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-PROFILE-001` | DairyProfile (PROFILE tab) | View Dairy Profile & AMC Summary Card | `/profile` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyProfile.tsx:160-176, 300-340` | `GET /api/v1/dairies/:id, GET /api/v1/dairies/:id/entitlement` |
| `DA-PROFILE-002` | DairyProfile (PROFILE tab) | Update Dairy Name, Phone, Email & Timezone | `/profile` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyProfile.tsx:222-241, 342-366` | `PATCH /api/v1/dairies/:id/config` |
| `DA-PROFILE-003` | DairyProfile (SNF tab) | View & Update SNF Derivation Formula | `/profile?tab=SNF` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyProfile.tsx:178-183, 243-263, 370-430` | `GET/PUT /api/v1/settings/snf-formula` |
| `DA-PROFILE-004` | DairyProfile (SALES_RATES tab) | Configure Outward Dairy Milk Sales Rates | `/profile?tab=SALES_RATES` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyProfile.tsx:184-188, 265-281, 433-496` | `GET/POST /api/v1/sales/rates` |
| `DA-PROFILE-005` | DairyProfile (MEASUREMENTS tab) | Global/Center Measurement Capture & Shift Window Config | `/profile?tab=MEASUREMENTS` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyProfile.tsx:66-158, 499-725` | `GET/PUT /api/v1/dairies/:id/measurement-config` |
| `DA-PROFILE-006` | Backend Only / Gap | Update Dairy Location Coordinates (No UI in Dairy Admin) | `N/A (No UI in Dairy Admin)` | `BACKEND ONLY` | `None in DairyProfile.tsx` | `PATCH /api/v1/dairies/:id/location` |
| `DA-PROFILE-007` | Missing Feature | Dairy Centers / Branches CRUD Management | `N/A (No UI in Dairy Admin)` | `NOT IMPLEMENTED` | `Read-only api.centers.getAll() only` | `GET /api/v1/staff/centers (No POST/PATCH center route in Dairy Admin)` |
| `DA-PROFILE-008` | Gap | hasOwnShop Visibility & Toggle (Read/Write Gap) | `/profile (missing)` | `NEEDS BUSINESS CONFIRMATION` | `Missing from DairyProfile.tsx; read only via /dairy-store/access` | `No PATCH endpoint accepts hasOwnShop (blocked in dairy-store.routes.ts:149)` |

### MOD-06: Farmer / Customer Directory & Dossier
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/customers/directory, /customers/detail/:id` | **Menu:** Sidebar: Daily Ops → Farmer Directory; Detail route hidden from sidebar
- **Component(s):** `CustomerDirectory.tsx, CustomerDetail.tsx`
- **Backend Router(s):** `customers.routes.ts, collections.routes.ts, ledger.routes.ts, bills.routes.ts, feed.routes.ts, payments.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-FARMER-001` | CustomerDirectory | List, Search & Filter Farmers | `/customers/directory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CustomerDirectory.tsx:31-93` | `GET /api/v1/customers?includeDeleted=...` |
| `DA-FARMER-002` | CustomerDirectory | Soft-Delete Farmer with Audit Reason | `/customers/directory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CustomerDirectory.tsx:46-59, 313-331` | `POST /api/v1/customers/:id/soft-delete` |
| `DA-FARMER-003` | CustomerDirectory | Restore Soft-Deleted Farmer | `/customers/directory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CustomerDirectory.tsx:62-74, 333-346` | `POST /api/v1/customers/:id/restore` |
| `DA-FARMER-004` | CustomerDirectory | Navigate to Pending Approvals | `/customers/directory` | `FULLY IMPLEMENTED – SOURCE VERIFIED` | `CustomerDirectory.tsx:229-236` | `None` |
| `DA-FARMER-005` | CustomerDetail | Farmer 360° Master Dossier (7 Tabs) | `/customers/detail/:id` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CustomerDetail.tsx:39-483` | `GET /customers/:id, /collections/transactions, /ledger/entries, /bills, /feed/sales, /feed/repayments, /payments` |
| `DA-FARMER-006` | Backend/API Only | Suspend, Reactivate & Edit Farmer Profile (No UI) | `N/A (No UI)` | `BACKEND ONLY` | `api/index.ts:1071-1089 (unused in UI!)` | `POST /customers/:id/suspend, /reactivate; PATCH /customers/:id` |

### MOD-07: Pending Approvals & Offline Reconciliation
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/customers/approvals` | **Menu:** Sidebar: Daily Ops → Pending Approvals (badge count)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/customers/PendingApprovals.tsx`
- **Backend Router(s):** `customers.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-APPROVAL-001` | PendingApprovals | List Pending Farmer Registrations | `/customers/approvals` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PendingApprovals.tsx:31-35, 111-228` | `GET /api/v1/customers/pending` |
| `DA-APPROVAL-002` | PendingApprovals | Review Registration Dossier Modal | `/customers/approvals` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PendingApprovals.tsx:188-198, 294-441` | `Uses row data` |
| `DA-APPROVAL-003` | PendingApprovals | Approve Farmer Registration | `/customers/approvals` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PendingApprovals.tsx:66-85, 444-459` | `POST /api/v1/customers/:requestId/approve` |
| `DA-APPROVAL-004` | PendingApprovals | Reject Farmer Registration (Mandatory Reason) | `/customers/approvals` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PendingApprovals.tsx:88-107, 461-479` | `POST /api/v1/customers/:requestId/reject` |
| `DA-APPROVAL-005` | PendingApprovals | Resolve Offline Provisional Identity Conflict | `/customers/approvals` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PendingApprovals.tsx:37-62, 245-287, 481-522` | `GET /customers/reconciliations/conflicts, POST /customers/reconciliations/:id/resolve` |

### MOD-08: Milk Buyer Management
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/customers/buyers` | **Menu:** Sidebar: Daily Ops → Buyer Management (ALWAYS visible regardless of hasOwnShop!)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/customers/BuyerManagement.tsx`
- **Backend Router(s):** `dairy-buyers.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/buyer-management.test.tsx`, `apps/dfarm-dairy-admin/src/test/buyer-menu-and-permissions.test.tsx`, `services/backend/tests/prompt2-shop-config-and-buyer-registration.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-BUYER-001` | BuyerManagement | List, Search & Filter Milk Buyers | `/customers/buyers` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BuyerManagement.tsx:86-90, 290-325` | `GET /api/v1/customers/buyers?search=&status=` |
| `DA-BUYER-002` | BuyerManagement | Register New Milk Buyer (+ Add Buyer) | `/customers/buyers` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BuyerManagement.tsx:99-121, 143-159, 327-390` | `POST /api/v1/customers/buyers` |
| `DA-BUYER-003` | BuyerManagement | View Buyer Detail & Audit History Modal | `/customers/buyers` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BuyerManagement.tsx:92-97, 392-458` | `GET /api/v1/customers/buyers/:buyerMembershipId` |
| `DA-BUYER-004` | BuyerManagement | Suspend Milk Buyer | `/customers/buyers` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BuyerManagement.tsx:123-141, 460-515` | `POST /api/v1/customers/buyers/:id/suspend` |
| `DA-BUYER-005` | BuyerManagement | Reactivate Milk Buyer | `/customers/buyers` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BuyerManagement.tsx:123-141, 229-241` | `POST /api/v1/customers/buyers/:id/reactivate` |

### MOD-09: Face Biometrics Lifecycle
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/biometrics/face-enrollment` | **Menu:** Sidebar: Daily Ops → Face Biometrics
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/biometrics/FaceEnrollmentList.tsx`
- **Backend Router(s):** `biometric.routes.ts (/identity/face/enrollments)`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-BIO-001` | FaceEnrollmentList | List Face Biometric Enrollments | `/biometrics/face-enrollment` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FaceEnrollmentList.tsx:29-33, 62-177` | `GET /api/v1/identity/face/enrollments` |
| `DA-BIO-002` | FaceEnrollmentList | View Biometric Audit History Modal | `/biometrics/face-enrollment` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FaceEnrollmentList.tsx:131-140, 224-243` | `Uses embedded auditLogs` |
| `DA-BIO-003` | FaceEnrollmentList | Request Face Re-Enrollment | `/biometrics/face-enrollment` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FaceEnrollmentList.tsx:36-47, 245-261` | `POST /api/v1/identity/face/enrollments/:id/re-enroll` |
| `DA-BIO-004` | FaceEnrollmentList | Revoke Biometric Template | `/biometrics/face-enrollment` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FaceEnrollmentList.tsx:50-61, 263-279` | `POST /api/v1/identity/face/enrollments/:id/revoke` |

### MOD-10: RFID Card Registry & Dairy Debit Cards
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/rfid/cards` | **Menu:** Sidebar: Daily Ops → RFID Card Registry
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/rfid/RfidManagement.tsx`
- **Backend Router(s):** `rfid.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-RFID-001` | RfidManagement | View Farmer Intake RFID Cards Tab | `/rfid/cards` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RfidManagement.tsx:46-49, 439-449` | `GET /api/v1/rfid` |
| `DA-RFID-002` | RfidManagement | Assign Farmer Intake RFID Card | `/rfid/cards` | `DISABLED UNINTENTIONALLY` | `RfidManagement.tsx:24, 344-354, 474-518` | `POST /api/v1/rfid/assign` |
| `DA-RFID-003` | RfidManagement | Unassign Farmer RFID Card | `/rfid/cards` | `DISABLED UNINTENTIONALLY` | `RfidManagement.tsx:24, 209-216` | `POST /api/v1/rfid/unassign` |
| `DA-RFID-004` | RfidManagement | Mark Farmer RFID Card Lost | `/rfid/cards` | `DISABLED UNINTENTIONALLY` | `RfidManagement.tsx:24, 217-227, 606-622` | `POST /api/v1/rfid/mark-lost` |
| `DA-RFID-005` | RfidManagement | View & Issue Dairy Milk Debit RFID Cards | `/rfid/cards` | `PARTIALLY IMPLEMENTED` | `RfidManagement.tsx:24, 51-55, 355-365, 520-604` | `GET /api/v1/rfid/dairy-debit, POST /api/v1/rfid/dairy-debit` |
| `DA-RFID-006` | RfidManagement | Revoke / Reactivate Dairy Debit RFID Card | `/rfid/cards` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RfidManagement.tsx:290-318, 624-644` | `PATCH/POST /api/v1/rfid/dairy-debit/:cardId/status` |
| `DA-RFID-007` | RfidManagement | RFID Audit Trail Tab | `/rfid/cards` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RfidManagement.tsx:57-61, 463-472` | `GET /api/v1/rfid/audit` |

### MOD-11: Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/collection/live` | **Menu:** Sidebar: Daily Ops → Live Collection Desk
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/collection/LiveCollectionCounter.tsx`
- **Backend Router(s):** `collections.routes.ts, rate-charts.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/unified-operations-ui.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-LIVECOL-001` | LiveCollectionCounter | Quick Farmer Search & RFID Auto-Select | `/collection/live` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `LiveCollectionCounter.tsx:136-147, 290-313` | `GET /api/v1/customers` |
| `DA-LIVECOL-002` | LiveCollectionCounter | Live Server Rate Preview | `/collection/live` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `LiveCollectionCounter.tsx:93-134, 369-384` | `POST /api/v1/rate-charts/preview` |
| `DA-LIVECOL-003` | LiveCollectionCounter | Submit Milk Collection & Post to Ledger | `/collection/live` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `LiveCollectionCounter.tsx:151-196, 336-394` | `POST /api/v1/collections/intake` |
| `DA-LIVECOL-004` | LiveCollectionCounter (HARDWARE tab) | ESP32 BLE GATT Gateway Pairing & Raw Frame Parser | `/collection/live` | `PARTIALLY IMPLEMENTED` | `LiveCollectionCounter.tsx:198-262, 415-485` | `Web Bluetooth API (Nordic UART 6e400001...)` |
| `DA-LIVECOL-005` | LiveCollectionCounter (HARDWARE tab) | Digital Scale Stability & Tare Guard Test | `/collection/live` | `PARTIALLY IMPLEMENTED` | `LiveCollectionCounter.tsx:218-231, 470-485` | `Client-side shared parser parseScaleFrameWithGuards` |
| `DA-LIVECOL-006` | LiveCollectionCounter (CALIBRATION tab) | Calibration Policy & App Software Offsets | `/collection/live` | `PARTIALLY IMPLEMENTED` | `LiveCollectionCounter.tsx:501-521` | `Client-side state (applied at DA-LIVECOL-003 submit)` |

### MOD-12: Collection Sessions
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/collection/sessions` | **Menu:** Sidebar: Daily Ops → Collection Sessions
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/collection/CollectionSessions.tsx`
- **Backend Router(s):** `collections.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-SESSION-001` | CollectionSessions | List Shift Collection Sessions | `/collection/sessions` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CollectionSessions.tsx:28-31, 175-184` | `GET /api/v1/collections/sessions` |
| `DA-SESSION-002` | CollectionSessions | Reconcile Session Detail Modal | `/collection/sessions` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CollectionSessions.tsx:125-134, 187-247` | `Uses loaded row` |
| `DA-SESSION-003` | CollectionSessions | Close Open Collection Session | `/collection/sessions` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CollectionSessions.tsx:34-48, 250-264` | `POST /api/v1/collections/sessions/:id/close` |
| `DA-SESSION-004` | Missing Feature | Manual Open Collection Session (Not in Web Admin) | `N/A` | `NOT IMPLEMENTED` | `Absent in CollectionSessions.tsx` | `Backend kiosk/scheduler handles session open` |

### MOD-13: Milk Collection & Dairy Sales Register
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/collection/register` | **Menu:** Sidebar: Daily Ops → Milk Collection Register
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/collection/MilkCollectionRegister.tsx`
- **Backend Router(s):** `collections.routes.ts, dairy-sales.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/milk-collection-register.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-COLLREG-001` | MilkCollectionRegister | List, Search & Filter Farmer Milk Intakes | `/collection/register` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkCollectionRegister.tsx:52-56, 84-96, 315-353` | `GET /api/v1/collections/transactions` |
| `DA-COLLREG-002` | MilkCollectionRegister | View Intake Receipt Modal (Provenance & Timestamps) | `/collection/register` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkCollectionRegister.tsx:180-189, 381-482` | `Uses loaded row` |
| `DA-COLLREG-003` | MilkCollectionRegister | Non-Destructive Collection Weight Adjustment | `/collection/register` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkCollectionRegister.tsx:64-82, 485-535` | `POST /api/v1/collections/transactions/:id/adjust` |
| `DA-COLLREG-004` | MilkCollectionRegister | View Dairy Sales / RFID Debit Tab | `/collection/register` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkCollectionRegister.tsx:58-62, 207-263, 286-294, 368-378` | `GET /api/v1/sales` |

### MOD-14: Quality Analytics (HIDDEN ROUTE)
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/quality/analytics` | **Menu:** HIDDEN (Registered in App.tsx:266, NOT linked in Sidebar.tsx!)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/quality/QualityAnalytics.tsx`
- **Backend Router(s):** `collections.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/quality-analytics.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-QUAL-001` | QualityAnalytics (Hidden) | Fat/SNF Line Chart & Sensor Readings Table | `/quality/analytics` | `INACCESSIBLE` | `QualityAnalytics.tsx:28-210, App.tsx:266` | `GET /api/v1/collections/quality/readings` |

### MOD-15: Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/rate-charts` | **Menu:** Sidebar: Rates, Accounts & Store → Milk Rate Charts
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx (4597L)`
- **Backend Router(s):** `rate-charts.routes.ts, dairies.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/category-aware-parity-ui.test.tsx`, `apps/dfarm-dairy-admin/src/test/master-measurement-ocr-admin.test.tsx`, `apps/dfarm-dairy-admin/src/test/ocr-402-error.test.tsx`, `apps/dfarm-dairy-admin/src/test/ocr-503-retry-recovery.test.tsx`, `apps/dfarm-dairy-admin/src/test/ocr-matrix-mapping.test.tsx`, `apps/dfarm-dairy-admin/src/test/ocr-network-and-upload.test.tsx`, `apps/dfarm-dairy-admin/src/test/rate-axes-mismatch-remediation.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-RATE-001` | RateChartManagement (EXISTING) | List Existing Rate Charts & Active Cow/Buffalo Overview | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:450-470, 2260, 2450-2530` | `GET /api/v1/rate-charts, GET /api/v1/staff/centers, GET /api/v1/dairies/:id/measurement-config` |
| `DA-RATE-002` | RateChartManagement | Inspect Persisted Rate Matrix Modal | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:633, 2469, 2514, 4427` | `GET /api/v1/rate-charts/:versionId/cells` |
| `DA-RATE-003` | RateChartManagement (MANUAL_MATRIX) | Create / Edit Draft Rate Chart (Manual Grid or Formula) | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:915, 947, 2165, 2270, 2638-2835` | `POST /api/v1/rate-charts/draft, PUT /api/v1/rate-charts/:versionId/draft` |
| `DA-RATE-004` | RateChartManagement (VISION_OCR) | Vision OCR Rate Chart Upload, Crop & Extract (Async Job) | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:1604, 1906, 2281, 2960-3740` | `POST /api/v1/rate-charts/ocr-jobs, GET /ocr-jobs/:id, POST /ocr-jobs/:id/cancel` |
| `DA-RATE-005` | RateChartManagement (AUTO_BUILDER) | Automatic Rate Chart Builder (Presets) | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:2289, 4061-4120+` | `POST /api/v1/rate-charts/draft` |
| `DA-RATE-006` | RateChartManagement | Submit, Approve & Publish Rate Chart (Maker-Checker) | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:1147-1165, 2171-2209, 4572` | `POST /rate-charts/:vId/submit, /approve, /activate` |
| `DA-RATE-007` | RateChartManagement | Deactivate Chart & Quick-Fix Mismatch Tools | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:1214, 1257, 2209, 2312, 2368, 2377, 2420` | `POST /rate-charts/:chartId/deactivate, PUT /dairies/:id/measurement-config` |
| `DA-RATE-008` | RateChartManagement | Live Rate Calculator Preview | `/rate-charts` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `RateChartManagement.tsx:2043` | `POST /api/v1/rate-charts/preview` |

### MOD-16: Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/milk-sales` | **Menu:** Sidebar: Daily Ops → Milk Sales & Bulk Dispatch
- **Component(s):** `MilkSalesAndDispatch.tsx, MilkTankInventoryTab.tsx`
- **Backend Router(s):** `dairy-sales.routes.ts, milk-inventory.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/d3-tank-inventory-and-pnl.test.tsx`, `services/backend/tests/retail-bulk-068-sales-dispatch.test.mjs`, `services/backend/tests/d3-inventory-and-pnl-reconciliation.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-SALES-001` | MilkSalesAndDispatch (RETAIL) | List Retail Milk Sales & Revenue KPIs | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:73-76, 333-355` | `GET /api/v1/sales/retail, GET /sales/rates` |
| `DA-SALES-002` | MilkSalesAndDispatch (RETAIL) | Record Retail Milk Sale (POS / Credit Ledger) | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:101-125, 396-455` | `POST /api/v1/sales/retail` |
| `DA-SALES-003` | MilkSalesAndDispatch (RETAIL) | Process Retail Milk Return & Refund | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:127-143, 458-470` | `POST /api/v1/sales/retail/:id/return` |
| `DA-SALES-004` | MilkSalesAndDispatch (BUYERS) | List & Register Bulk Milk Plant / Union Buyer | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:83-86, 145-160, 473-496` | `GET/POST /api/v1/sales/bulk-buyers` |
| `DA-SALES-005` | MilkSalesAndDispatch (BULK) | Create Bulk Tanker Dispatch Challan | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:162-182, 499-528` | `POST /api/v1/sales/bulk-dispatch` |
| `DA-SALES-006` | MilkSalesAndDispatch (BULK) | Record Plant Acceptance & Shortage Reconciliation | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:184-198, 531-543` | `POST /api/v1/sales/bulk-dispatch/:id/receive` |
| `DA-SALES-007` | MilkSalesAndDispatch (BULK) | Settle Bulk Dispatch Payment | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:200-215, 545-566` | `POST /api/v1/sales/bulk-dispatch/:id/settle` |
| `DA-SALES-008` | MilkSalesAndDispatch (BULK) | Print / Export Dispatch Challan (A4/PDF/Excel) | `/milk-sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkSalesAndDispatch.tsx:217-263, 568-578` | `GET /api/v1/reports/milk-sales?format=pdf\|xlsx` |
| `DA-SALES-009` | MilkTankInventoryTab | Register Milk Tank / VAT & Inspect Balances | `/milk-sales (Tank Tab)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkTankInventoryTab.tsx:54-110, 224-289` | `GET/POST /api/v1/milk-inventory/tanks, GET /reconciliation` |
| `DA-SALES-010` | MilkTankInventoryTab | Receive Verified Collections into Tank Batch | `/milk-sales (Tank Tab)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkTankInventoryTab.tsx:112-128, 291-304` | `POST /api/v1/milk-inventory/tanks/:id/receive` |
| `DA-SALES-011` | MilkTankInventoryTab | Atomic Tank-to-Tank Transfer | `/milk-sales (Tank Tab)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkTankInventoryTab.tsx:130-143, 306-318` | `POST /api/v1/milk-inventory/transfers` |
| `DA-SALES-012` | MilkTankInventoryTab | Wastage, Quality Hold / Release / Reject | `/milk-sales (Tank Tab)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkTankInventoryTab.tsx:145-160, 320-332` | `POST /api/v1/milk-inventory/wastage-quality` |
| `DA-SALES-013` | MilkTankInventoryTab | Physical Closing Stock Verification | `/milk-sales (Tank Tab)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkTankInventoryTab.tsx:162-178, 334-345` | `POST /api/v1/milk-inventory/verify` |
| `DA-SALES-014` | MilkTankInventoryTab | Reverse Tank Movement (Compensating Entry) | `/milk-sales (Tank Tab)` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `MilkTankInventoryTab.tsx:180-189, 226-237` | `POST /api/v1/milk-inventory/movements/:id/reverse` |

### MOD-17: Farmer Advances & Loan Recovery
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/advances` | **Menu:** Sidebar: Rates, Accounts & Store → Advances & Loans
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/advances/AdvancesManagement.tsx`
- **Backend Router(s):** `ledger.routes.ts (/ledger/advances/*)`
- **Related Automated Tests:** `services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-ADV-001` | AdvancesManagement | List, Search, Filter Advances & Summary KPIs | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:59-70, 355-408` | `GET /api/v1/ledger/advances, GET /ledger/advances/report` |
| `DA-ADV-002` | AdvancesManagement | Create Farmer Advance Request | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:86-103, 410-463` | `POST /api/v1/ledger/advances/request` |
| `DA-ADV-003` | AdvancesManagement | Approve Advance (Maker-Checker / Solo Owner Override) | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:105-128, 281-297, 483-536` | `POST /api/v1/ledger/advances/:id/approve` |
| `DA-ADV-004` | AdvancesManagement | Reject Advance Request | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:130-138, 298-309, 537-550` | `POST /api/v1/ledger/advances/:id/reject` |
| `DA-ADV-005` | AdvancesManagement | Disburse Approved Advance | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:140-152, 553-582` | `POST /api/v1/ledger/advances/:id/disburse` |
| `DA-ADV-006` | AdvancesManagement | Record Partial / Full Manual Recovery & View History | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:154-169, 584-644` | `POST /api/v1/ledger/advances/:id/recover, GET /ledger/advances/:id` |
| `DA-ADV-007` | AdvancesManagement | Print Advance Voucher Statement (PDF/A4) | `/advances` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AdvancesManagement.tsx:171-225, 646-699` | `GET /api/v1/reports/farmer-documents?type=ADVANCE_STATEMENT&format=pdf` |

### MOD-18: Annual Bonus & Incentives
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/bonus` | **Menu:** Sidebar: Rates, Accounts & Store → Annual Bonus
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/bonus/AnnualBonusManagement.tsx (1699L)`
- **Backend Router(s):** `bonus.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/bonus-070-ui.test.tsx`, `services/backend/tests/bonus-070-annual-incentives.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-BONUS-001` | AnnualBonusManagement | View Schemes, Allocations, Periods, Failures & Expense Summary (4 Tabs) | `/bonus` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AnnualBonusManagement.tsx:151-176, 640-1150` | `GET /bonus/periods, /bonus/schemes, /bonus/reports/summary, /bonus/failures, /bonus/schemes/:id` |
| `DA-BONUS-002` | AnnualBonusManagement | Create, Close & Reopen Bonus Cycle Periods | `/bonus` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AnnualBonusManagement.tsx:327-351, 645, 1109-1150, 1507-1565` | `POST /bonus/periods, /:id/close, /:id/reopen` |
| `DA-BONUS-003` | AnnualBonusManagement | Create / Edit Draft Bonus Scheme (3-Step Wizard) | `/bonus` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AnnualBonusManagement.tsx:299-304, 652, 867, 1281-1500` | `POST /bonus/schemes, PUT /bonus/schemes/:id` |
| `DA-BONUS-004` | AnnualBonusManagement | Recalculate Preview & Create New Scheme Version | `/bonus` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AnnualBonusManagement.tsx:374-375, 875, 975` | `POST /bonus/schemes/:id/recalculate, POST /bonus/schemes/:id/version` |
| `DA-BONUS-005` | AnnualBonusManagement | Verify Allocation Snapshot, Adjust & Reverse Single Allocation | `/bonus` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AnnualBonusManagement.tsx:421-449, 589-620, 1655` | `GET /bonus/allocations/:id/verify-snapshot, PUT /adjust, POST /reverse` |
| `DA-BONUS-006` | AnnualBonusManagement | Review → Approve → Post to Ledger / Reject / Cancel / Reverse Scheme | `/bonus` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AnnualBonusManagement.tsx:376, 403-418, 884-965, 1576` | `POST /bonus/schemes/:id/review, /approve, /post, /reject, /cancel, /reverse` |

### MOD-19: Customer Account Ledger (Khata)
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/ledger` | **Menu:** Sidebar: Rates, Accounts & Store → Customer Ledger
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/ledger/CustomerLedgerView.tsx`
- **Backend Router(s):** `ledger.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-LEDGER-001` | CustomerLedgerView | View Combined / Per-Farmer Double-Entry Ledger | `/ledger` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CustomerLedgerView.tsx:37-45, 200-221` | `GET /api/v1/ledger/entries?customerId=...` |
| `DA-LEDGER-002` | CustomerLedgerView | Post Authorized Ledger Adjustment (Credit/Debit) | `/ledger` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CustomerLedgerView.tsx:48-65, 224-315` | `POST /api/v1/ledger/adjustment` |

### MOD-20: Milk Bills & Settlement Statements
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/billing` | **Menu:** Sidebar: Rates, Accounts & Store → Milk Bills & Statements
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/billing/BillingManagement.tsx`
- **Backend Router(s):** `bills.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/utils/billing.test.ts`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-BILL-001` | BillingManagement | List Milk Bills & Payment States | `/billing` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BillingManagement.tsx:46-49, 250-260` | `GET /api/v1/bills` |
| `DA-BILL-002` | BillingManagement | Generate Single Farmer Settlement Bill | `/billing` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BillingManagement.tsx:57-83, 429-515` | `POST /api/v1/bills/generate` |
| `DA-BILL-003` | BillingManagement | View Itemized Statement & Download PDF | `/billing` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BillingManagement.tsx:29-33, 263-427` | `GET /api/v1/bills/:id, GET /api/v1/bills/:id/pdf` |
| `DA-BILL-004` | BillingManagement | Cancel Unpaid Bill (Non-Destructive Reversal) | `/billing` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `BillingManagement.tsx:85-98, 391-403, 517-549` | `POST /api/v1/bills/:id/cancel` |

### MOD-21: Payment Register, Settlement Batches & Union Bank Payout
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/payments` | **Menu:** Sidebar: Rates, Accounts & Store → Payment Register
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/payments/PaymentRegister.tsx (1465L)`
- **Backend Router(s):** `payments.routes.ts, reconciliation.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/metrics-429-and-payments.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-PAY-001` | PaymentRegister (Tab 1 & 2) | Payment Overview KPIs, Register & Payable Customers | `/payments` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PaymentRegister.tsx:114-150, 483-680` | `GET /payments/overview, /payments, /payments/payable-customers` |
| `DA-PAY-002` | PaymentRegister | Record Single Farmer Payout (Bill Allocation & Idempotency) | `/payments` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PaymentRegister.tsx:174-245, 518, 674, 1256-1460` | `POST /api/v1/payments` |
| `DA-PAY-003` | PaymentRegister | Approve & Settle Single Payout (Receipt PDF) | `/payments` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PaymentRegister.tsx:227-245, 440-476, 1199-1250` | `POST /payments/payouts/:id/approve, /confirm, GET /payments/:id/voucher.pdf` |
| `DA-PAY-004` | PaymentRegister (Tab 3 & 4) | Settlement Preview, Create Batch & Approve/Reject Batch | `/payments` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PaymentRegister.tsx:250-270, 357, 744, 916-970` | `POST /payments/settlement-preview, /payments/batches, GET /batches/:id, POST /approve, /reject` |
| `DA-PAY-005` | PaymentRegister (Tab 5 & 6) | Union Bank File Export, Mark Submitted & UTR Reconciliation | `/payments` | `PARTIALLY IMPLEMENTED` | `PaymentRegister.tsx:281-345, 1065, 1117` | `POST /payments/batches/:id/submit-union-bank, /mark-submitted, /reconcile-union-bank` |
| `DA-PAY-006` | Backend/API Only | Beneficiary Bank Edit, History & Item Status Inquiry (No UI) | `N/A (No UI)` | `BACKEND ONLY` | `api/index.ts:2632-2695 (unused in UI)` | `PUT /payments/beneficiaries/:id, GET /history, GET /payments/items/:id/status-inquiry, POST /review, GET /export` |

### MOD-22: Cash & Bank Book
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/cash-bank-book` | **Menu:** Sidebar: Rates, Accounts & Store → Cash & Bank Book
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/accounts/CashBankBook.tsx`
- **Backend Router(s):** `reports.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-CASHBOOK-001` | CashBankBook | View Consolidated Cash & Bank Book + KPIs | `/cash-bank-book` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CashBankBook.tsx:38-42, 136-152` | `GET /api/v1/reports/cash-bank-book?fromDate=&toDate=` |
| `DA-CASHBOOK-002` | CashBankBook | Add Manual Treasury Cash/Bank Entry | `/cash-bank-book` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CashBankBook.tsx:35, 44-63, 154-169` | `POST /api/v1/reports/cash-bank-book` |
| `DA-CASHBOOK-003` | CashBankBook | Export Cash & Bank Book (PDF / Excel / CSV / A4 Print) | `/cash-bank-book` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `CashBankBook.tsx:96-127` | `GET /api/v1/reports/cash-bank-book?format=pdf\|xlsx\|csv&locale=...` |

### MOD-23: Feed & Stock Inventory (incl. /feed/sales alias)
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/feed/inventory, /feed/sales` | **Menu:** Sidebar: Rates, Accounts & Store → Feed & Stock Inventory (`/feed/sales` hidden alias!)
- **Component(s):** `FeedInventory.tsx (1951L), FeedAccountingTabs.tsx (340L)`
- **Backend Router(s):** `feed.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/feed-inventory.test.tsx`, `apps/dfarm-dairy-admin/src/test/dashboard-and-feed-accounting.test.tsx`, `services/backend/tests/feed-accounting-lifecycle.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-FEED-001` | FeedInventory (8 Tabs) | View Feed Catalog, Stock, Purchases, Suppliers, Sales, Dues, Cash Ledger, Returns & Movements | `/feed/inventory, /feed/sales` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FeedInventory.tsx:172-258, 545-553, 1048` | `GET /feed/products, /categories, /movements, /sales, /suppliers, /purchases, /returns, /customer-outstanding, /cash-ledger, /financial-summary` |
| `DA-FEED-002` | FeedInventory | Add Feed Product & Opening Stock / Restock | `/feed/inventory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FeedInventory.tsx:343, 384, 875, 1147-1435` | `POST /feed/products, POST /feed/stock` |
| `DA-FEED-003` | FeedInventory | Record Customer Feed Sale (Ledger Debit / Cash / Online) | `/feed/inventory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FeedInventory.tsx:416, 883, 1438-1640` | `POST /api/v1/feed/sales` |
| `DA-FEED-004` | FeedInventory / FeedAccountingTabs | Suppliers & Procurement Purchase Invoices + Pay Supplier | `/feed/inventory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FeedInventory.tsx:468, 482, 496, 1646-1800` | `POST /feed/suppliers, /feed/purchases, /feed/supplier-payments` |
| `DA-FEED-005` | FeedInventory / FeedAccountingTabs | Direct Customer Feed Repayment & Treasury Entry | `/feed/inventory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FeedInventory.tsx:508, 533, 1801-1848, 1900-1950` | `POST /feed/repayments, POST /feed/cash-ledger/entry` |
| `DA-FEED-006` | FeedInventory | Process Customer Feed Return | `/feed/inventory` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FeedInventory.tsx:520, 1849-1899` | `POST /api/v1/feed/sales/:id/return` |
| `DA-FEED-007` | Backend/API Only | Feed Category Create, Product Edit, Manual Stock Adjust & Reconciliation (No UI) | `N/A (No UI)` | `BACKEND ONLY` | `api/index.ts:2140, 2184, 2374, 2489, 2502 (unused)` | `POST /feed/categories, PATCH /feed/products/:id, GET /feed/supplier-payments, POST /feed/adjustments, GET /feed/reconciliation` |

### MOD-24: Dairy Store Products (hasOwnShop Gated)
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/dairy-store/products` | **Menu:** Sidebar: Rates, Accounts & Store → Dairy Store Products (ONLY if hasOwnShop === true!)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/store/DairyStoreProducts.tsx (993L)`
- **Backend Router(s):** `dairy-store.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/dairy-store-products.test.tsx`, `apps/dfarm-dairy-admin/src/test/buyer-menu-and-permissions.test.tsx`, `services/backend/tests/prompt3-stores-and-catalog.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-STORE-001` | DairyStoreProducts | Read-Only Fresh Dairy Milk Offerings Strip | `/dairy-store/products` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyStoreProducts.tsx:136-140, 438-466` | `GET /api/v1/dairy-store/milk-offerings` |
| `DA-STORE-002` | DairyStoreProducts | List, Search & Filter Dairy Store Products + KPIs | `/dairy-store/products` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyStoreProducts.tsx:142-151, 468-540` | `GET /dairy-store/access, GET /dairy-store/products` |
| `DA-STORE-003` | DairyStoreProducts | Create / Edit Dairy Store Product (+ Image) | `/dairy-store/products` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyStoreProducts.tsx:163-227, 687-824` | `POST /dairy-store/products, PATCH /dairy-store/products/:id, POST /image` |
| `DA-STORE-004` | DairyStoreProducts | Update Product Selling Price | `/dairy-store/products` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyStoreProducts.tsx:229-248, 827-860` | `PATCH /dairy-store/products/:id/price` |
| `DA-STORE-005` | DairyStoreProducts | Atomic Stock Adjustment & Movement History | `/dairy-store/products` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyStoreProducts.tsx:250-276, 862-990` | `PATCH /dairy-store/products/:id/stock, GET /movements` |
| `DA-STORE-006` | DairyStoreProducts | Change Availability, Activate/Deactivate & Standalone Image Upload | `/dairy-store/products` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyStoreProducts.tsx:278-323, 595-665, 902-934` | `PATCH /availability, PATCH /status, POST /image` |
| `DA-STORE-007` | Backend/API Only | Custom Dairy Store Category Creation (No UI) | `N/A (No UI)` | `BACKEND ONLY` | `api/index.ts:4785, 4789 (unused)` | `GET/POST /api/v1/dairy-store/categories` |

### MOD-25: Buyer Orders & Delivery Policy
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/dairy-store/orders` | **Menu:** Sidebar: Rates, Accounts & Store → Buyer Orders & Delivery (ALWAYS visible regardless of hasOwnShop!)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/store/DairyOrdersPage.tsx`
- **Backend Router(s):** `dairy-orders.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/dairy-orders.test.tsx`, `apps/dfarm-dairy-admin/src/test/buyer-menu-and-permissions.test.tsx`, `services/backend/tests/prompt5-orders-payments-subscriptions.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-ORDER-001` | DairyOrdersPage | List & Filter Dairy Buyer Orders | `/dairy-store/orders` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyOrdersPage.tsx:66-70, 185-270` | `GET /api/v1/dairy-store/orders?status=` |
| `DA-ORDER-002` | DairyOrdersPage | Order Detail, Items & Status Timeline Modal | `/dairy-store/orders` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyOrdersPage.tsx:273-325` | `Uses loaded order detail` |
| `DA-ORDER-003` | DairyOrdersPage | Order Fulfilment Transitions (Accept → Prepare → Ready → Out → Deliver / Reject / Cancel) | `/dairy-store/orders` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyOrdersPage.tsx:29-42, 83-98, 240-262, 328-355` | `POST /api/v1/dairy-store/orders/:orderId/status` |
| `DA-ORDER-004` | DairyOrdersPage | Confirm Cash-on-Delivery (COD) Collected | `/dairy-store/orders` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyOrdersPage.tsx:100-108, 309-313` | `POST /api/v1/dairy-store/orders/:orderId/cod-collected` |
| `DA-ORDER-005` | DairyOrdersPage | Configure PIN-Based Delivery Coverage & Payment Policy | `/dairy-store/orders` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DairyOrdersPage.tsx:72-76, 110-143, 358-401` | `GET/PUT /api/v1/dairy-store/delivery-policy` |
| `DA-ORDER-006` | Backend/API Only | Initiate Order Refund & View Order Notifications (No UI) | `N/A (No UI)` | `BACKEND ONLY` | `api/index.ts:4958, 4968 (unused in UI)` | `POST /dairy-store/orders/:orderId/refund, GET /dairy-store/notifications` |

### MOD-26: Devices, Station Monitoring & EKOMILK Calibration Panel
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/devices` | **Menu:** Sidebar: Governance, Hardware & Support → Devices & Hardware
- **Component(s):** `DeviceManagement.tsx (829L), EkomilkCalibrationPanel.tsx (1740L)`
- **Backend Router(s):** `devices.routes.ts, dairy-admin.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/ekomilk-calibration-admin.test.tsx`, `apps/dfarm-dairy-admin/src/test/ekomilk-ble-client.test.ts`, `services/backend/tests/ekomilk-keypad-calibration.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-DEV-001` | DeviceManagement | Live Station Telemetry, KPI Cards & Filters | `/devices` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DeviceManagement.tsx:79-108, 439-515` | `GET /dairy-admin/stations, SSE /dairy-admin/events` |
| `DA-DEV-002` | DeviceManagement | Register / Re-authorize Station or ESP32 BLE Bridge | `/devices` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DeviceManagement.tsx:144-199, 535-695` | `POST /api/v1/devices/register` |
| `DA-DEV-003` | DeviceManagement | Block / Unblock Collection Station | `/devices` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `DeviceManagement.tsx:110-142, 697-735` | `POST /dairy-admin/stations/:id/block, /unblock` |
| `DA-DEV-004` | EkomilkCalibrationPanel | EKOMILK BLE Calibration Config, Encrypted Passcode Vault & Dev Mode | `/devices` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `EkomilkCalibrationPanel.tsx:254-534, 987-1608` | `GET /calibration/config, /audit; PUT /passcodes; POST /ticket-key, /developer-mode` |
| `DA-DEV-005` | EkomilkCalibrationPanel | EKOMILK Adjustment Request/Confirm, Signed Ticket & Execution Result | `/devices` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `EkomilkCalibrationPanel.tsx:559-746, 1180-1695` | `POST /adjustment/request, /confirm, /tickets, /execution-result` |

### MOD-27: Reports Hub & Operating Expenses
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/reports` | **Menu:** Sidebar: Governance, Hardware & Support → Reports Hub
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/reports/ReportsHub.tsx (1411L), DocumentPrintModal.tsx`
- **Backend Router(s):** `reports.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/phase8-reports-printing-i18n.test.tsx`, `apps/dfarm-dairy-admin/src/test/d3-tank-inventory-and-pnl.test.tsx`, `services/backend/tests/phase8-reports-exports-security.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-REPORT-001` | ReportsHub (Owner) | Owner Financial & Collection Reports (13 Reports) | `/reports` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ReportsHub.tsx:120-250, 364-396` | `GET /reports/{collections,shift-summary,period-collection,center-performance,farmer-collection,profit-loss,billing-obligations,cash-bank-book,farmer-outstanding,advances,bonus,milk-sales,feed}` |
| `DA-REPORT-002` | ReportsHub (Operations) | Staff & Operations Reports (6 Reports) | `/reports` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ReportsHub.tsx:251-305, 400-410` | `GET /reports/{staff-activity,device-health,pending-approvals,rate-charts,registration-directory,audit-history}` |
| `DA-REPORT-003` | ReportsHub (Farmer Docs) | Farmer Statements & Document Generator (8 Doc Types) | `/reports` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ReportsHub.tsx:66-76, 306-318, 412, 468` | `GET /reports/farmer-documents?type=...&customerId=...&format=...` |
| `DA-REPORT-004` | ReportsHub | Localized Export Engine (PDF / Excel XLSX / CSV / A4 Print Preview) | `/reports` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ReportsHub.tsx:460-500, 885-920, DocumentPrintModal.tsx` | `GET <reportEndpoint>?format=pdf\|xlsx\|csv&locale=en\|mr\|kn` |
| `DA-REPORT-005` | ReportsHub | Record Operating Expense (for P&L) | `/reports` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `ReportsHub.tsx:442, 878, 1337-1395` | `POST /api/v1/reports/operating-expenses` |

### MOD-28: Staff & Granular Permissions
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/staff` | **Menu:** Sidebar: Governance, Hardware & Support → Staff & Permissions
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/staff/StaffManagement.tsx (692L)`
- **Backend Router(s):** `staff.routes.ts`
- **Related Automated Tests:** `services/backend/tests/phase4-5-security-remediation.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-STAFF-001` | StaffManagement | List Staff Members & Effective Permissions | `/staff` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `StaffManagement.tsx:35-51, 160-290` | `GET /staff, GET /staff/centers, GET /staff/permissions/catalog` |
| `DA-STAFF-002` | StaffManagement | Onboard New Staff / Collection Operator | `/staff` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `StaffManagement.tsx:107-158, 355-495` | `POST /api/v1/staff` |
| `DA-STAFF-003` | StaffManagement | Suspend / Activate Staff Access | `/staff` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `StaffManagement.tsx:135-143, 250-270` | `PATCH /api/v1/staff/:id/status` |
| `DA-STAFF-004` | StaffManagement | Grant / Revoke Granular Permission Overrides (with Expiry) | `/staff` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `StaffManagement.tsx:73-105, 500-630` | `GET /staff/:id/permissions, POST /staff/:id/permissions` |
| `DA-STAFF-005` | StaffManagement | View Permission Audit Trail Modal | `/staff` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `StaffManagement.tsx:79-83, 632-678` | `GET /api/v1/staff/permissions/audit` |

### MOD-29: HR: Employees, Attendance & Payroll
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/hr/employees, /hr/attendance, /hr/payroll` | **Menu:** Sidebar: Governance → Employees & Salary, Attendance & Leave, Payroll & Payslips
- **Component(s):** `EmployeesDirectory.tsx (1203L), AttendanceManagement.tsx (884L), PayrollManagement.tsx (818L)`
- **Backend Router(s):** `employee.routes.ts, attendance.routes.ts, payroll.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/d2-hr-payroll.test.tsx`, `services/backend/tests/d2-employee-hr-payroll.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-HR-001` | EmployeesDirectory | List, Create, Edit & Archive Employees | `/hr/employees` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `EmployeesDirectory.tsx:163-343, 553-825, 1182` | `GET/POST /employees, GET/PUT /employees/:id, DELETE /employees/:id` |
| `DA-HR-002` | EmployeesDirectory | Assign Employee Center, Salary Structure & History | `/hr/employees` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `EmployeesDirectory.tsx:180, 364, 391, 898, 1033` | `POST /employees/:id/centers, GET/POST /employees/:id/salary` |
| `DA-HR-003` | EmployeesDirectory | Employee Advances Request & Approve/Reject | `/hr/employees` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `EmployeesDirectory.tsx:186, 413, 432, 1124-1165` | `GET/POST /employees/:id/advances, POST /approve` |
| `DA-HR-004` | AttendanceManagement | Work Shifts, Daily Attendance, Authorized Correction & Audit Trail | `/hr/attendance` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AttendanceManagement.tsx:127-266, 385, 468-825` | `GET/POST /attendance/shifts, GET/POST /attendance, PUT /attendance/:id, GET /audits, GET /report` |
| `DA-HR-005` | AttendanceManagement | Leave Requests Submit & Approve/Reject | `/hr/attendance` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AttendanceManagement.tsx:167, 287, 307, 434-445, 828-880` | `GET/POST /attendance/leaves, PUT /attendance/leaves/:id` |
| `DA-HR-006` | PayrollManagement | Initiate → Calculate → Approve → Finalize Payroll Run & Payslips | `/hr/payroll` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `PayrollManagement.tsx:100-204, 274-815` | `GET/POST /payroll, POST /calculate, /approve, /finalize, GET /:id, GET /audits, POST /payroll/payments, GET /payments` |

### MOD-30: Audit Trail & Governance Log
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/audit` | **Menu:** Sidebar: Governance, Hardware & Support → Audit Trail
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/audit/AuditLogViewer.tsx`
- **Backend Router(s):** `audit.routes.ts, reports.routes.ts`
- **Related Automated Tests:** None found

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-AUDIT-001` | AuditLogViewer | List, Search & Filter Immutable Dairy Audit Logs | `/audit` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AuditLogViewer.tsx:21-38, 150-192` | `GET /api/v1/audit` |
| `DA-AUDIT-002` | AuditLogViewer | Export Audit History (PDF / Excel / CSV / A4 Print) | `/audit` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `AuditLogViewer.tsx:100-137` | `GET /api/v1/reports/audit-history?format=pdf\|xlsx\|csv&locale=...` |

### MOD-31: Support & Helpdesk
- **Group:** `DAIRY_ADMIN_OPS` | **Route(s):** `/support` | **Menu:** Sidebar: Governance, Hardware & Support → Support & Helpdesk (Shared layout w/ strict role isolation)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/support/SupportHelpdesk.tsx (1094L)`
- **Backend Router(s):** `support.routes.ts`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/support-071-ui.test.tsx`, `services/backend/tests/support-071-helpdesk.test.mjs`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-SUPPORT-001` | SupportHelpdesk | List, Filter Tickets & Raise Support Ticket (+ Attachment) | `/support` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `SupportHelpdesk.tsx:151-225, 352-415, 951-998` | `GET/POST /support/tickets, POST /support/tickets/:id/attachments` |
| `DA-SUPPORT-002` | SupportHelpdesk | Ticket Conversation, Internal Notes, Attachments & Audit History | `/support` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `SupportHelpdesk.tsx:183, 240, 722-820` | `GET /support/tickets/:id, POST /comments, GET /attachments/:attId/download` |
| `DA-SUPPORT-003` | SupportHelpdesk | Workflow Transitions: Assign, Wait, Resume, Escalate (Internal/Platform), Resolve, Reject, Close, Reopen | `/support` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `SupportHelpdesk.tsx:273-275, 582-665, 1000-1055` | `PATCH /support/tickets/:id, POST /reopen, POST /close` |
| `DA-SUPPORT-004` | SupportHelpdesk (FAQ & SLA tabs) | Knowledge Base (FAQ) Publish & SLA Policies / Breach Scan | `/support` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `SupportHelpdesk.tsx:178, 189-195, 287-322, 860-895, 1057-1090` | `GET/POST /support/kb, GET/PUT /support/sla, POST /support/sla/evaluate, GET /support/reports/sla` |

### MOD-32: Embedded Farmer Self-Service Portal (NON-ADMIN BOUNDARY)
- **Group:** `EMBEDDED_FARMER_PORTAL` | **Route(s):** `/farmer/home, /collections, /ledger, /bills, /bonus` | **Menu:** FARMER_CUSTOMER role ONLY (Blocked for Staff/Admin — separate from Dairy Admin Ops)
- **Component(s):** `apps/dfarm-dairy-admin/src/pages/farmer/FarmerPortal.tsx (530L)`
- **Backend Router(s):** `collections, ledger, advances, bills, bonus, reports`
- **Related Automated Tests:** `apps/dfarm-dairy-admin/src/test/phase7-web-security-and-i18n.test.tsx`, `apps/dfarm-dairy-admin/src/test/bonus-070-ui.test.tsx`

| ID | Screen / Tab | Functionality Name | Route | Primary Status | Frontend Ref | API |
|---|---|---|---|---|---|---|
| `DA-FARMERP-001` | FarmerPortal | Farmer Home, Milk Diary, Khata/Advances, Bills, Bonus & Docs (Out-of-Admin Role) | `/farmer/*` | `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` | `FarmerPortal.tsx:1-529, App.tsx:246-252` | `GET /collections/transactions, /ledger/summary, /ledger/entries, /ledger/advances, /bills, /bonus/my, /reports/farmer-documents; POST /ledger/advances/request` |

