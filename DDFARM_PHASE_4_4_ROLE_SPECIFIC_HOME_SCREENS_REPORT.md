# DDFarm — Phase 4.4: Role-Specific Home Screens Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD:** `046ed8e5d887eb49ffdeae401c32374804c7e206`  
**Base HEAD Referenced:** `dd49abf3fdf12e8a74b73a1886ceb17e3700c82a`  
**Target Package:** `apps/dfarm-customer-app` (`com.dfarm.customer` unchanged)  

---

## 1. Branch, HEAD & Complete Worktree Status

- **Checked Branch:** `feat/unified-dairy-operations-platform`
- **Checked HEAD:** `046ed8e5d887eb49ffdeae401c32374804c7e206`
- **Worktree Preservation:** All uncommitted Gate 4.3.1 and Gate 4.3.1.2 working-tree files were preserved cleanly without reset, stash, commit, merge, rebase, or push.

Current worktree status before adding this report:
- `M` [apps/dfarm-customer-app/src/app/(staff)/index.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(staff)/index.tsx) *(updated in Gate 4.4, preserving Owner Command Center)*
- `M` [apps/dfarm-customer-app/src/design-system/KpiCard.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/design-system/KpiCard.tsx) *(preserved from Gate 4.3.1)*
- `M` [apps/dfarm-customer-app/src/features/auth/unified/permissions.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/permissions.ts) *(updated in Gate 4.4)*
- `M` [apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts) *(updated in Gate 4.4 with optional `UseStaffDashboardOptions`)*
- `M` [apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts) *(updated in Gate 4.4 with EN/MR/KN role-home copy)*
- `M` [apps/dfarm-customer-app/src/test/phase4-3-owner-command-center.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/phase4-3-owner-command-center.test.tsx) *(preserved untouched from Gate 4.3.1.2)*
- `??` [DDFARM_PHASE_4_3_1_DASHBOARD_DATA_ACCURACY_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_4_3_1_DASHBOARD_DATA_ACCURACY_REPORT.md) *(preserved)*
- `??` [DDFARM_PHASE_4_3_1_2_MIXED_UNIT_AGGREGATION_GUARD_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_4_3_1_2_MIXED_UNIT_AGGREGATION_GUARD_REPORT.md) *(preserved)*
- `??` [apps/dfarm-customer-app/src/components/StaffHomeSharedSections.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/StaffHomeSharedSections.tsx) *(created in Gate 4.4)*
- `??` [apps/dfarm-customer-app/src/components/RoleHomeScreens.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/RoleHomeScreens.tsx) *(created in Gate 4.4)*
- `??` [apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts) *(created in Gate 4.4)*
- `??` [apps/dfarm-customer-app/src/test/phase4-4-role-home-screens.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/phase4-4-role-home-screens.test.tsx) *(created in Gate 4.4)*
- `??` [DDFARM_PHASE_4_4_ROLE_SPECIFIC_HOME_SCREENS_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_4_4_ROLE_SPECIFIC_HOME_SCREENS_REPORT.md) *(this report)*

---

## 2. Files Created and Modified in Phase 4.4

1. [apps/dfarm-customer-app/src/features/auth/unified/permissions.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/permissions.ts)
   - Added `StaffHomeVariant` and pure `resolveStaffHomeVariant(role)` presentation preset resolver (strictly UI routing only; zero permission grants).
   - Added verified backend read-permission arrays & helper functions matching `authorizePermission(...)` across:
     - `ACTIVE_SESSION_READ_PERMISSIONS` / `canReadActiveSession`
     - `CASH_BANK_BOOK_READ_PERMISSIONS` / `canReadCashBankBook`
     - `PAYMENT_BATCHES_READ_PERMISSIONS` / `canReadPaymentBatches`
     - `ADVANCES_REPORT_READ_PERMISSIONS` / `canReadAdvancesReport`
     - `FEED_PRODUCTS_READ_PERMISSIONS` / `canReadFeedProducts`
     - `FEED_FINANCIAL_SUMMARY_READ_PERMISSIONS` / `canReadFeedFinancialSummary`
     - `CUSTOMERS_PENDING_READ_PERMISSIONS` / `canReadPendingCustomers`
     - `CUSTOMERS_DIRECTORY_READ_PERMISSIONS` / `canReadCustomerDirectory`
   - Added `StaffQuickTileDescriptor` and `getVisibleRoleQuickTiles(effectivePermissions, preferredOrder)` strictly filtering every tile through `canAccessStaffModule`.
2. [apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts)
   - Added optional `UseStaffDashboardOptions` (`fetchMetrics?: boolean`, `fetchSessions?: boolean`, defaulting to `true`) so non-metrics home presets do not needlessly query `/dashboard/metrics` while preserving 100% backward compatibility and Gate 4.3.1.2 mixed-unit safety.
3. [apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts) *(new)*
   - Exported `resolveRoleHomeQueryGates(variant, permissions, isStaffSession)` ensuring `enabled` for every React Query hook is gated strictly on server-issued `session.permissions` plus home relevance.
   - Added pure typed parsers (`parseActiveSessionPayload`, `parseCashBankBookPayload`, `parsePaymentBatchesPayload`, `parseAdvancesReportPayload`, `parseFeedProductsPayload`, `parseFeedFinancialSummaryPayload`, `parsePendingCustomersPayload`, `parseCustomerDirectoryCountPayload`) with mixed-unit fail-closed enforcement and masked customer phone numbers (`***XXXX`).
4. [apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts)
   - Added 56 `roleHome...` translation entries in English (`en`), Marathi (`mr`), and Kannada (`kn`).
5. [apps/dfarm-customer-app/src/components/StaffHomeSharedSections.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/StaffHomeSharedSections.tsx) *(new)*
   - Shared fail-closed `resolveDashboardKpiStrings`, `StaffMixedUnitsNoticeBanner`, `StaffErrorRetryBanner`, `StaffQuickModuleGrid`, `StaffSecurityConnectivityStrip` (with `Refresh Status`), and `StaffUpcomingActivitiesCard` (including an explicit `Restricted` badge on `activities-restricted-state`).
6. [apps/dfarm-customer-app/src/components/RoleHomeScreens.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/RoleHomeScreens.tsx) *(new)*
   - Implemented role-specific views for `MANAGER`, `SUPERVISOR`, `ACCOUNTANT`, `OPERATOR`, `INVENTORY`, `REGISTRATION`, and `CUSTOM` (`BRANCH_MANAGER` and custom staff roles).
7. [apps/dfarm-customer-app/src/app/(staff)/index.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(staff)/index.tsx)
   - Preserved `OWNER` (`PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`) Command Center via shared sections while dispatching all other staff roles through `RoleHomeScreenRouter` inside the same `ConnectedStaffShellHeader` and guarded navigation shell.
8. [apps/dfarm-customer-app/src/test/phase4-4-role-home-screens.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/phase4-4-role-home-screens.test.tsx) *(new)*
   - Added focused Gate 4.4 tests across all 7 role groups, `BRANCH_MANAGER`/custom/empty permissions, zero unauthorized endpoint invocation, mixed-unit safety, error/empty states, and EN/MR/KN translation parity.

---

## 3. Role-Specific Home Screen Behavior

1. **Dairy Owner / Primary Dairy Admin (`DAIRY_OWNER`, `PRIMARY_DAIRY_ADMIN` → `OWNER`)**
   - Preserves the Gate 4.3 / 4.3.1 / 4.3.1.2 Owner Command Center verbatim (Hero Banner with pasture artwork, 3 KPI cards with mixed-unit fail-closed quantity protection, 12 permission-gated command tiles, Security & Connectivity strip with `Refresh Status`, and Upcoming Activities).
2. **Dairy Admin / Center Manager (`DAIRY_ADMIN`, `CENTER_MANAGER` → `MANAGER`)**
   - Hero Banner (`Center Operations`), 3 KPI cards (`Today's Milk Qty` guarded as `Mixed units / Total unavailable`, `Today's Collection ₹`, `Pending Approvals`), Center Operations Summary card (`Open Shifts`, `Active Farmers`, `Devices Not Online`), curated priority operation tiles (`Milk Collection`, `Farmers`, `Stock & Inventory`, `Retail & Bulk Dispatch`, `Advances`, `Reports`, `Billing & Payments`, `Ledger`, `Support` — hiding admin `Settings`), Connectivity strip, and Upcoming Activities.
3. **Supervisor (`SUPERVISOR`, `SHIFT_SUPERVISOR` → `SUPERVISOR`)**
   - Focused shift Hero Banner (`Shift Supervision`), 3 KPI cards (`Shift Status`: Open/Closed, `Shift Entries`: integer count, `Today's Milk Qty` with mixed-unit fail-closed guard), Shift Collection Supervision card showing active session metadata and an honest note directing detailed quality/manual-review inspection to permitted modules (zero fabricated exception numbers), curated shift quick tiles (including `Face & RFID Identity`), Connectivity strip, and Upcoming Activities.
4. **Accountant (`ACCOUNTANT` → `ACCOUNTANT`)**
   - Finance & Billing Hero Banner, 3 financial KPI cards backed by authorized APIs (`Cash & Bank Net` with Cash/Bank breakdown, `Farmer Payables`, `Pending Batches`), Authorized Ledger Position card (`Cash`, `Bank`, `Active Farmer Advances`), explicit note clarifying that payout release and ledger mutations execute inside billing/ledger modules, curated finance tiles, and Connectivity strip.
5. **Collection Operator (`COLLECTION_OPERATOR` → `OPERATOR`)**
   - Focused Collection Desk Hero Banner, prominent primary CTA card (`Start Milk Collection` / `Open Center Scan`, strictly gated by `evaluateRouteAccess`, plus active shift banner and explicit notice that dairy-wide financial metrics stay restricted), 3 KPI cards (`Shift Status`, `Shift Entries` integer count, `Today's Collection`: `Restricted / By role grants`), operator quick shortcuts, and Connectivity strip noting live server check only (offline queue belongs to Phase 5). **Makes zero calls to `/dashboard/metrics` or finance endpoints.**
6. **Inventory Manager (`INVENTORY_MANAGER` → `INVENTORY`)**
   - Feed & Stock Room Hero Banner, 3 inventory KPI cards (`Total Products`, `Low Stock Alerts`, `Stock Value` at cost — with `Stock Value` restricted when only `feed:sell` is granted without `feed:read` / `feed:manage`), Low Stock Watchlist card listing real products at/below minimum stock with each SKU's own `baseUnit` (plus `Farmer Feed Due` when financial summary is permitted, or an empty watchlist confirmation), store/dispatch tiles, and Connectivity strip.
7. **Registration Officer (`REGISTRATION_OFFICER` → `REGISTRATION`)**
   - Farmer Registration Desk Hero Banner, 3 KPI cards (`Pending Approvals`, `Registered Farmers`, `Identity Tools`: `Face & RFID` vs `Lookup Only` derived solely from held permissions), Pending Registration Queue card listing real pending records (masked phone + farmer code), registration/identity tiles, Connectivity strip, and Upcoming Activities showing its honest restricted notice without calling `/dashboard/metrics` or `/collections/sessions`.
8. **Branch Manager & Custom Roles (`BRANCH_MANAGER` / custom / unknown → `CUSTOM`)**
   - Permission-Driven Workspace showing only the KPIs, summary panels, and quick tiles backed by the user's actual `session.permissions`. Unknown/empty permissions render `Restricted` / `No Operational Modules Granted` and issue zero business API calls.

---

## 4. API Endpoint & Backend Permission Mapping

Every query in [useRoleHomeData.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts) and [useStaffDashboard.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts) checks server-issued `session.permissions` via `hasEffectivePermission(...)` before issuing any network request:

| Backend Endpoint | Verified Backend `authorizePermission(...)` | Consumers (when permitted) |
|---|---|---|
| `GET /api/v1/dashboard/metrics` | `reports:dairy_read`, `dairy:read_staff`, `collections:view_all`, `billing:read` | `OWNER`, `MANAGER`, `SUPERVISOR`, `ACCOUNTANT`, `CUSTOM` |
| `GET /api/v1/collections/sessions` | `collections:view_all`, `collections:view_session`, `sessions:active`, `sessions:read`, `sessions:manage` | `OWNER`, `MANAGER`, `SUPERVISOR`, `OPERATOR`, `CUSTOM` |
| `GET /api/v1/collections/sessions/active` | `sessions:active`, `sessions:open`, `collections:view_session`, `collections:view_all` | `MANAGER`, `SUPERVISOR`, `OPERATOR`, `CUSTOM` |
| `GET /api/v1/reports/cash-bank-book` | `reports:dairy_read`, `accounts:cashbook_read`, `billing:read` | `ACCOUNTANT`, `CUSTOM` |
| `GET /api/v1/payments/batches` | `billing:read`, `billing:manage` | `ACCOUNTANT`, `CUSTOM` |
| `GET /api/v1/ledger/advances/report` | `advances:read`, `reports:dairy_read`, `billing:read` | `ACCOUNTANT`, `MANAGER` |
| `GET /api/v1/feed/products` | `feed:read`, `feed:manage`, `feed:sell`, `feed:sale`, `feed:view_own` | `INVENTORY`, `CUSTOM` |
| `GET /api/v1/feed/financial-summary` | `feed:read`, `feed:manage` | `INVENTORY`, `CUSTOM` |
| `GET /api/v1/customers/pending` | `customers:read`, `customers:approve` | `REGISTRATION`, `MANAGER`, `SUPERVISOR`, `CUSTOM` |
| `GET /api/v1/customers?limit=1` | `customers:read`, `customers:identify_face`, `customers:identify_rfid`, `customers:identify_manual` | `REGISTRATION`, `CUSTOM` |
| `GET /health/live` | Public liveness probe | Security & Connectivity strip across staff views |

---

## 5. Data Accuracy, Mixed-Unit Guard & API Gaps

- **Mixed-Unit Aggregation Guard Preserved:** `OWNER`, `MANAGER`, `SUPERVISOR`, `OPERATOR`, and `CUSTOM` all enforce Gate 4.3.1.2 (`resolveQuantityUnitConsistency`) across `/dashboard/metrics`, `/collections/sessions`, and `/collections/sessions/active`, refusing to render combined numeric milk volumes when units are unverified or mixed, while preserving verified integer entry counts and INR amounts.
- **Confirmed API Gaps (Handled Truthfully Without Fabrication):**
  - *Quality exceptions & manual-review counts:* Backend `/api/v1/collections/quality/readings` does not provide a dedicated pending manual-review / quality-exception count summary endpoint for mobile KPI cards; `SupervisorHomeView` displays live active-shift status and entry count plus a factual advisory directing staff to permitted workflows instead of fabricating numbers.
  - *KYC discrepancy queue:* Backend `/customers/pending` exposes pending farmer approvals (`fullName`, `farmerCode`, `phone`), not a separate biometric/KYC discrepancy count; `RegistrationHomeView` displays real pending registrations and permission-derived readiness (`Face & RFID` vs `Lookup Only`).
  - *Cross-SKU stock quantities:* Backend `GET /api/v1/feed/products` returns heterogeneous `baseUnit` values (`bag`, `kg`, `unit`); `InventoryHomeView` shows total SKU count, low-stock count, cost valuation (when financial summary is permitted), and per-SKU stock using each product's own `baseUnit` rather than mixing units in a sum.
  - *Offline sync:* Connectivity strip strictly uses `/health/live` (`Refresh Status`) and notes Phase 5 offline queue availability cleanly without claiming offline synchronization.

---

## 6. English, Marathi & Kannada (EN/MR/KN) Coverage

All 56 new `roleHome...` keys in [useCustomerLanguage.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts) plus existing shared keys (`modBiometricsRfidTitle`, `dashboardKpiRestricted`, `dashboardMixedUnitsNotice`, etc.) provide complete, verified translations across `en`, `mr`, and `kn`, with zero fake offline-sync wording.

---

## 7. Automated Verification & Test Results

> **Environment Note:** Jest tests use mocked `apiClient` responses and SSR rendering (`renderToStaticMarkup`); Playwright screenshots run against the exported web bundle (`dist/`) with mocked HTTP routes in headless Chromium. Live backend database integration and physical Android/iOS device runs were **not** executed in this pass.

| Check | Command | Outcome | Scope & Notes |
|---|---|---|---|
| TypeScript Check | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS** (exit 0) | Full `tsc --noEmit` across `apps/dfarm-customer-app`. |
| Complete Jest Suite | `npx jest --verbose` (in `apps/dfarm-customer-app`) | **PASS** (`11 passed, 11 total` suites; `50 passed, 50 total` tests, `8.354 s`) | Includes Gate 4.4 (`10/10`), untouched Gate 4.3 (`4/4`), Gate 4.2 (`7/7`), Gate 4.2.1 (`7/7`), Gate 4.2.1.1 (`2/2`), Phase 4.1 (`4/4`), `unified-auth-and-devices` (`5/5`), `auth-401-refresh` (`2/2`), `customer-operations` (`4/4`), `normalizers-and-auth` (`3/3`), `support-071-operations` (`2/2`). |
| Android Expo Export | `npx expo export --platform android --clear` | **PASS** (exit 0) | Built `_expo/static/js/android/entry-dac9ff9aa9d0373e6629ad7df1a74298.hbc` (`3.9MB`, `1455 modules`). |
| Web Expo Export | `npx expo export --platform web` | **PASS** (exit 0) | Built `39` web bundles including `_expo/static/js/web/entry-d02f3b5371c2a3ab1ab7a569139d560b.js` (`1.1MB`, `1108 modules`). |
| Playwright Chromium Verification | `node verify_gate44_visual.js` | **PASS** (exit 0) | Verified 10 rendered role/viewport captures (`390×844` and `840×1024`), `pageErrors: []`, `horizontalOverflow: false` across all captures, and verified zero unauthorized API paths per role. |

---

## 8. Visual Verification & Screenshots

Visual screenshots captured in `C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/`:
- `gate44_owner_390x844.png` — Owner Command Center preserved (`390×844`, `scrollWidth: 390`)
- `gate44_manager_390x844.png` & `gate44_manager_840x1024.png` — Center Manager operations view (`390×844` & `840×1024`, zero overflow)
- `gate44_supervisor_390x844.png` — Shift Supervisor supervision view (`390×844`, `Face & RFID Identity` label verified)
- `gate44_accountant_390x844.png` & `gate44_accountant_840x1024.png` — Finance & Billing Desk (`390×844` & `840×1024`)
- `gate44_operator_390x844.png` — Collection Desk quick CTA + `Restricted` KPI card (`390×844`, zero `/dashboard/metrics` requests)
- `gate44_inventory_390x844.png` — Feed & Stock Room with low-stock watchlist & cost valuation (`390×844`)
- `gate44_registration_390x844.png` — Farmer Registration Desk with pending queue & Face/RFID readiness (`390×844`)
- `gate44_branch_custom_390x844.png` — `BRANCH_MANAGER` permission-driven view (`390×844`, zero KPI text truncation)

Initial visual inspection caught an untranslated key on the biometrics tile (`modBiometricsTitle` → corrected to `modBiometricsRfidTitle`) and tight 2-card KPI heading truncation on `BRANCH_MANAGER` (`layout="row"` → `layout={layout.kpiLayout}`); both were fixed, rebuilt, and re-verified cleanly.

---

## 9. Confirmation of Safeguards & Stop Condition

- **Preserved:** Gate 4.3 Owner Command Center (`phase4-3-owner-command-center.test.tsx` untouched and passing), Farmer Portal `(main)` workflows, OTP/authentication/device security (`phase4-2-1` and `unified-auth-and-devices` passing), registration identity consistency (`phase4-2-1-1` passing), Super Admin isolation, `com.dfarm.customer` application ID, backend APIs, database/migrations, and all sibling applications.
- **Git Safety:** Zero commits, pushes, merges, rebases, resets, stashes, or cleans performed.
- **Stop Condition:** Gate 4.4 is complete and stopped pending review prior to Gate 4.5.
