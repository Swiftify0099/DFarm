# DFarm Customer Mobile App — Role & Permission Matrix

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`.  
> Sources: `src/features/auth/unified/routeGuard.ts`, `src/features/auth/unified/permissions.ts`, `src/features/auth/unified/dataScope.ts`, `services/backend/src/application/services/UnifiedAccountResolutionService.ts`, `services/backend/src/infrastructure/security/AccountAuthorityService.ts`. All facts **`SOURCE VERIFIED`**.

---

## 1. Core Security Principles of Mobile Access Control

1. **Multi-Role Single Mobile App**: `apps/dfarm-customer-app` hosts **3 distinct portal shells** in one binary:
   - `(main)` — Farmer Member Portal (`actorType = 'CUSTOMER'`, `role = 'FARMER_CUSTOMER'`)
   - `(buyer)` — Fresh Milk & Store Buyer Portal (`actorType = 'CUSTOMER'`, `role = 'MILK_BUYER'`)
   - `(staff)` — Dairy Staff Mobile Portal (`actorType = 'STAFF'`, authorized staff role)
2. **Forbidden Mobile Roles**: `SUPER_ADMIN` and `PLATFORM_OPERATOR` are **explicitly blocked** from mobile login contexts in both backend (`UnifiedAccountResolutionService.ts:164-167`) and client (`routeGuard.ts` / `permissions.ts`). Those belong exclusively to `apps/dfarm-super-admin`.
3. **Zero Role-Label Fallback**: `hasEffectivePermission()` checks **strictly server-issued `session.permissions`**, explicitly rejecting wildcard tokens `'ALL'` and `'*'`.
4. **Scope Separation**:
   - **Organization-wide** endpoints (`/dashboard/metrics`, `/collections/sessions`, `/reports/cash-bank-book`, `/payments/batches`, `/feed/financial-summary`, `/customers/pending`, `/bills`, `/bonus/*`, `/reports/profit-loss`, `/reports/collections`, `/sales/retail/summary`, `/sales/bulk-dispatch/summary`) require `dataScope.isOrganizationWide === true`.
   - **Center-scoped** staff (`CENTER_MANAGER`, `BRANCH_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`, etc. with assigned center IDs) are blocked from org-wide calls and require `dataScope.verifiedCenterId`.
   - `CENTER_MANAGER` / `BRANCH_MANAGER` receive **zero client default permissions** (`permissions.ts`).

---

## 2. Role-by-Role Capability Matrix

| Role / Actor | `actorType` | Login / Entry Flow | Registration Flow | Home Route | Accessible Portals / Tabs | Restricted Operations | Dairy Association | Offline Capability | Device / Session Behavior |
|---|---|---|---|---|---|---|---|---|---|
| **`GUEST_FARMER`** | `CUSTOMER` | Unified/Legacy OTP (`1h` guest token) | Public `/dairy-discovery` → `/register` → `/face-enroll` → `/pending-approval` | `/(onboarding)/dairy-discovery` or `pending-approval` | `(onboarding)` only + public legal routes | Cannot access `(main)`, `(buyer)`, `(staff)`, offline business writes (`FORBIDDEN_ROLES_FOR_OFFLINE_BUSINESS_WRITES`) | Selected during registration (multi-dairy switch via legacy `select-dairy`!) | None (online-only) | Unified flow binds device (max 2); legacy flow skips device binding |
| **`FARMER_CUSTOMER`** (APPROVED) | `CUSTOMER` | Unified OTP → `DIRECT_FARMER_DASHBOARD` or `CONTEXT_CHOOSER` / `CUSTOMER_SELECT_DAIRY` | Self-registered + Dairy Admin approved (or staff-created) | `/(main)` | Home, Collection History, Ledger (incl. Advances & Bonus view), Bills, Support Tickets, Profile, Diagnostics, Update Face, Device Security | Cannot access `(buyer)` or `(staff)`, cannot approve/edit other farmers, cannot edit own profile/bank details in UI (dead hook) | Single active dairy per session; multi-dairy switch via `DairySwitchModal` / `select-dairy` | Read-only memory cache while open; locale persisted; business records online-only | Bound to personal device slot (`PRIMARY`/`SECONDARY`), max 2 active, 24h access / 30d refresh |
| **`MILK_BUYER`** | `CUSTOMER` | Unified OTP → `DIRECT_BUYER_DASHBOARD` or `CONTEXT_CHOER` (requires `buyer:profile:read` + active status) | Provisioned by Dairy Admin (`/customers/buyers`) — **NO public self-registration in app!** | `/(buyer)` | Home, Explore, Product Detail, Cart, Checkout, Orders, Subscriptions (COD), Addresses, Notifications, Profile | Blocked from `(main)`, `(staff)`, `/customers/me`, biometrics/face/RFID (`/biometrics/*`, `/identification/*`), Support Ticket API (static modal only), Device Security screen (no UI link!) | Tied to `customer_buyer_memberships` (`has_own_shop` controls Dairy Store tab) | Locale persisted; cart persisted Web-only (`localStorage`, **lost on native restart**); favorites memory-only | Bound to personal device slot (**BUG**: `device-recovery.tsx:100-104` missing `MILK_BUYER` → `/(buyer)` redirect!; `AccountDeletionService` ignores buyer memberships!) |
| **`PRIMARY_DAIRY_ADMIN` / `DAIRY_OWNER` / `DAIRY_ADMIN`** | `STAFF` | Unified OTP → `DIRECT_STAFF_DASHBOARD` or `STAFF_DAIRY_SELECT` | Invited via `/staff/invitations` (`staff-invite-activate.tsx`) or platform-provisioned | `/(staff)` (`OWNER` variant) | Full Staff shell + Analytics + Scan + Notifications + More + Security + Support + permitted dynamic modules (`STAFF_MODULES`) | Only restricted by server-issued `session.permissions`; `settings` module UI is read-only (`hasInteractiveModuleWriteAccess('settings') === false`) | Single org (`organization_id`) per session; multi-dairy switch via `staff-dairy-select` | Online-only for business ops (allowlist lock active); locale persisted | Personal device slot (max 2 active across ALL roles & dairies) |
| **`CENTER_MANAGER` / `BRANCH_MANAGER`** | `STAFF` | Unified OTP → Staff shell (`MANAGER` variant) | Staff invite activation | `/(staff)` | Strictly server-issued permissions; center-scoped views only | Zero client default perms; org-wide financial/reports endpoints blocked unless org-wide scope verified | Assigned center(s) via `user_center_assignments` | Same (allowlist lock active) | Personal device slot (max 2) |
| **`SUPERVISOR`** (`SHIFT_SUPERVISOR` normalized) | `STAFF` | Unified OTP → Staff shell (`SUPERVISOR` variant) | Staff invite activation | `/(staff)` | Active shift, pending approvals (if org-wide), permitted collection/module views | Blocked from unauthorized modules & org-wide restricted reports | Assigned center(s) or org | Same | Personal device slot (max 2) |
| **`COLLECTION_OPERATOR`** | `STAFF` | Unified OTP → Staff shell (`OPERATOR` variant) | Staff invite activation | `/(staff)` | Active session, Scan/Collection (if permitted), Hardware/BLE/EKOMILK (if permitted) | Cannot access unpermitted accounting/billing/bonus/rate-approval modules | Assigned center(s) | Same (**intended** offline collection is currently locked & unwired!) | Personal device slot (max 2) |
| **`ACCOUNTANT`** | `STAFF` | Unified OTP → Staff shell (`ACCOUNTANT` variant) | Staff invite activation | `/(staff)` | Billing, Payments, Advances, Ledger, Bonus, Reports (if org-wide + permitted) | Blocked from unauthorized hardware/biometrics/collection | Org or assigned centers | Same (payments online-only) | Personal device slot (max 2) |
| **`INVENTORY_MANAGER`** | `STAFF` | Unified OTP → Staff shell (`INVENTORY` variant) | Staff invite activation | `/(staff)` | Feed products, low-stock alerts, financial summary (if org-wide), Dairy Store (if permitted) | Blocked from unauthorized finance/biometrics | Org or assigned centers | Same | Personal device slot (max 2) |
| **`REGISTRATION_OFFICER`** | `STAFF` | Unified OTP → Staff shell (`REGISTRATION` variant) | Staff invite activation | `/(staff)` | Pending farmer approvals (if org-wide), directory count, farmer registration/face enroll (if permitted) | Blocked from unauthorized finance/collection settlement | Org or assigned centers | Same | Personal device slot (max 2) |
| **Custom Staff Role** (`/^[A-Z][A-Z0-9_]{1,48}$/`) | `STAFF` | Unified OTP → Staff shell (`CUSTOM` variant) | Staff invite activation | `/(staff)` | Strictly intersection of server-issued `session.permissions` & `dataScope` | Default DENY on all unlisted routes/modules | Org or assigned centers | Same | Personal device slot (max 2) |
| **`SUPER_ADMIN` / `PLATFORM_OPERATOR`** | FORBIDDEN | **Blocked** at OTP resolution & `routeGuard.ts` | N/A | Rejected | **Zero mobile access** (uses `apps/dfarm-super-admin` web app) | Cannot complete device recovery or mobile login | N/A | Forbidden | Forbidden |

---

## 3. Staff Route & 14 Dynamic Module Permission Gates (`routeGuard.ts:801-958`)

Every unknown `(staff)/*` or `(staff)/module/<unknown>` defaults to **DENY** → redirect `/(staff)`.

| Staff Route / `moduleId` | Gate Check | Redirect on Deny | Notes |
|---|---|---|---|
| `/(staff)` (`index`), `notifications`, `more`, `security` | `canAccessRouteGroup(session, '(staff)')` | `/(auth)/unified-login` or actor home | Authenticated Staff shell routes |
| `/(staff)/analytics` | `canAccessStaffTab(perms, 'analytics')` (`ANALYTICS_TAB_PERMISSIONS`) | `/(staff)` | Also target of `module/reports` redirect |
| `/(staff)/scan` | `canAccessStaffTab(perms, 'scan')` (`SCAN_ACTION_TAB_PERMISSIONS`) | `/(staff)` | Collection / RFID scan |
| `/(staff)/support` | `canAccessStaffModule(perms, 'support')` | `/(staff)` | Also target of `module/support` redirect |
| `module/milk-collection` | `canAccessStaffModule(perms, 'milk-collection')` | `/(staff)` | Center- or org-scoped |
| `module/farmers` | `canAccessStaffModule(perms, 'farmers')` | `/(staff)` | Pending list requires org-wide |
| `module/biometrics-rfid` | `canAccessStaffModule(perms, 'biometrics-rfid')` | `/(staff)` | Face readiness + RFID |
| `module/billing-payments` | `canAccessStaffModule(perms, 'billing-payments')` | `/(staff)` | Org-wide for bills/batches |
| `module/advances` | `canAccessStaffModule(perms, 'advances')` | `/(staff)` | Org-wide for report/list |
| `module/ledger` | `canAccessStaffModule(perms, 'ledger')` | `/(staff)` | Org-wide for cash-bank book |
| `module/bonus-incentives` | `canAccessStaffModule(perms, 'bonus-incentives')` | `/(staff)` | Org-wide for periods/summary |
| `module/stock-inventory` | `canAccessStaffModule(perms, 'stock-inventory')` | `/(staff)` | Financial summary requires org-wide |
| `module/dairy-store` | `canAccessStaffModule(perms, 'dairy-store')` | `/(staff)` | Also requires `organizations.has_own_shop = TRUE` server-side |
| `module/retail-dispatch` | `canAccessStaffModule(perms, 'retail-dispatch')` | `/(staff)` | Org-wide for summaries |
| `module/rate-charts` | `canAccessStaffModule(perms, 'rate-charts')` | `/(staff)` | Center-filtered for center-scoped staff |
| `module/reports` | Redirects to `/(staff)/analytics` (permission-gated) | `/(staff)` | 4 org-wide restricted reports (`milk-sales`, `farmer-outstanding`, `staff-activity`, `device-health`) |
| `module/support` | Redirects to `/(staff)/support` (permission-gated) | `/(staff)` | Support helpdesk |
| `module/settings` | `canAccessStaffModule(perms, 'settings')` | `/(staff)` | `hasInteractiveModuleWriteAccess('settings')` returns `false` (read-only wrapper) |

---

## 4. Cross-Application Distinction (Mobile vs Web Admin Portals)

| Application | Primary Users | Not Inside Customer Mobile App |
|---|---|---|
| **`apps/dfarm-customer-app`** (this audit) | Farmers (`FARMER_CUSTOMER`), Milk Buyers (`MILK_BUYER`), Mobile Dairy Staff (`STAFF`) | No platform admin, no central store catalog CRUD, no `has_own_shop` toggle, no staff payroll disbursement, no full tenant DB provisioning |
| **`apps/dfarm-dairy-admin`** (web) | Dairy Owner / Admin / Accountant | Full employee payroll, full web accounting, buyer onboarding & shop management, account deletion completion queue |
| **`apps/dfarm-super-admin`** (web) | `SUPER_ADMIN`, `PLATFORM_OPERATOR` | Tenant provisioning, `has_own_shop` control, Central Store catalog CRUD, platform schedulers |
| **`apps/dfarm-collection-app`** (separate PWA/app) | Collection kiosk station | Legacy IndexedDB `dfarm_collection_local_db` v4 & kiosk device-auth sync |
