# DFarm Dairy Admin — Role & Permission Matrix

**दस्तऐवज क्रमांक:** Document 8 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Source Authorities:** `packages/shared-types/src/enums.ts`, `packages/shared-types/src/permissions.ts` (**76 `CORE_DAIRY_PERMISSIONS`**), `services/backend/src/application/services/PermissionService.ts`, `services/backend/src/presentation/middleware/authenticate.ts`, `authorize.ts`, `centerScope.ts`.

---

## 1. All 14 Actual Roles in the Repository (`UserRole`)

| # | Role Key | Dairy Admin Web Login? | Tenant Scope | मुख्य जबाबदारी (Business Responsibility) |
|---|---|---|---|---|
| 1 | `SUPER_ADMIN` | **BLOCKED (403 `PORTAL_ROLE_FORBIDDEN`)** | All Dairies (Platform) | DFarm Super Admin app वापरतो; Dairy तयार करतो, DB provision करतो, `hasOwnShop` सेट करतो |
| 2 | `PLATFORM_OPERATOR` | **BLOCKED (403 `PORTAL_ROLE_FORBIDDEN`)** | All Dairies (Read-heavy) | Super Admin app मधील मर्यादित platform operator |
| 3 | `PRIMARY_DAIRY_ADMIN` | **YES** | Single Dairy (All Centers) | Dairy चा मुख्य owner/admin; पूर्ण `FULL_DAIRY_ADMIN_DEFAULTS` + `MANAGE_RATE_CHART_PERMISSIONS` |
| 4 | `DAIRY_OWNER` | **YES** | Single Dairy (All Centers) | `PRIMARY_DAIRY_ADMIN` सारखेच पूर्ण अधिकार |
| 5 | `DAIRY_ADMIN` | **YES** | Single Dairy (All Centers) | पूर्ण अधिकार **वगळून** `MANAGE_RATE_CHART_PERMISSIONS` |
| 6 | `CENTER_MANAGER` | **YES** | Assigned Center(s) | केंद्राचे दैनंदिन व्यवस्थापन, approve customers/advances, dispatch settle, staff read |
| 7 | `SUPERVISOR` *(alias: `SHIFT_SUPERVISOR`)* | **YES** | Assigned Center(s) | Shift supervision, rate draft, adjust collection, approve advance, helpdesk |
| 8 | `COLLECTION_OPERATOR` | **YES** | Assigned Center(s) | Milk intake, retail sale, RFID/face, feed sale, advance request |
| 9 | `ACCOUNTANT` | **YES** | Single Dairy | Billing, ledger adjustments, advance disburse/recover, payouts maker, bonus post, cashbook, expenses |
| 10 | `INVENTORY_MANAGER` | **YES** | Single Dairy / Center | Cattle feed stock/sales, cashbook read, reports |
| 11 | `REGISTRATION_OFFICER` | **YES** | Assigned Center(s) | Provisional registration, reconcile, update customer, face/RFID enroll |
| 12 | `FARMER_CUSTOMER` | **Embedded Portal Only (`/farmer/*`)** | Own farmer account only | Staff routes `/dashboard` वगैरे blocked (redirect to `/farmer/home`) |
| 13 | `GUEST_FARMER` | **No Staff Access** | Unapproved | Zero default permissions (`[]`) |
| 14 | `MILK_BUYER` | **BLOCKED (403 `PORTAL_ROLE_FORBIDDEN`)** | Own Buyer membership | फक्त Buyer Mobile App वापरतो (`buyer:*` permissions) |

---

## 2. Default Module Permission Matrix (`UNIFIED_ROLE_DEFAULT_PERMISSIONS` — Exact Source Truth)

*(Legend: `V`=View/Read, `C`=Create, `U`=Update/Manage, `D`=Delete/Revoke, `A`=Approve/Post/Checker, `—`=No default)*

| Module | `PRIMARY_DAIRY_ADMIN` / `DAIRY_OWNER` | `DAIRY_ADMIN` | `CENTER_MANAGER` | `SUPERVISOR` | `COLLECTION_OPERATOR` | `ACCOUNTANT` | `INVENTORY_MANAGER` | `REGISTRATION_OFFICER` | `FARMER_CUSTOMER` |
|---|---|---|---|---|---|---|---|---|---|
| Dashboard / Reports (`reports:dairy_read`) | V | V | V | V | — | V | V | — | — |
| Dairy Profile & Sales Rates / SNF | V,U | V,U | — | — | — | — | — | — | — |
| Rate Charts (`VIEW`/`CREATE`/`EDIT`/`SUBMIT`/`APPROVE`/`PUBLISH`) | V,C,U,A | V,C,U,A *(no perm mgmt)* | V,C,U *(submit)* | V,C,U *(submit)* | V | V | — | V | — |
| Farmers (`customers:*`) | V,C,U,D,A | V,C,U,D,A | V,C,U,A | V,C *(prov/rec)* | V,C *(prov/rec)* | V | V | V,C,U | — |
| Milk Buyers (`customers:buyer_*`) | V,C,U | V,C,U | — | — | — | — | — | — | — |
| Face Biometrics (`biometrics:manage`) | V,C,U,D | V,C,U,D | V,C,U,D | — *(identify only)* | V,C,U,D | — | — | V,C,U,D | — |
| RFID Cards (`rfid:manage` / `debit`) | V,C,U,D *(UI **BUG**: hidden by `MANAGE_RFID`!)* | V,C,U,D *(UI **BUG**)* | V,C,U,D *(UI **BUG**)* | V,C,U *(no debit)* | V,C,U *(no debit)* | — | — | V,C,U *(no debit)* | — |
| Collections & Sessions | V,C,U,A *(adjust)* | V,C,U,A | V,C,U | V,C,U | V,C *(no adjust)* | V | — | — | V *(own)* |
| Retail Sales & Bulk Dispatch | V,C,U,A *(settle)* | V,C,U,A | V,C,U,A | V,C *(no return/settle)* | V,C *(no return/settle)* | V,U *(return/settle)* | — | — | — |
| Advances (`advances:*`) | V,C,U,A | V,C,U,A | V,C,U,A | V,C,A *(no disburse)* | V,C *(request)* | V,U *(disburse/recover)* | — | — | V,C *(request)* |
| Annual Bonus (`bonus:*`) | V,C,U,A | V,C,U,A | V,C,U *(no approve/post)* | V | — | V,C,U *(post; no approve)* | — | — | V *(own)* |
| Ledger & Billing | V,C,U,A | V,C,U,A | V *(read only)* | V *(ledger only)* | V *(ledger only)* | V,C,U | — | — | V *(own)* |
| Payouts (`payouts:maker` / `approve`) | V,C,A | V,C,A | V,C *(maker)* | — | — | V,C *(maker)* | — | — | — |
| Cash & Bank Book / Expenses | V,C,U | V,C,U | V,C *(expenses)* | — | — | V,C,U | V *(read)* | — | — |
| Feed Inventory & Sales | V,C,U | V,C,U | V,C,U | V,C *(sale)* | V,C *(sale)* | — | V,C,U | — | — |
| Dairy Store Products (`hasOwnShop` + `dairy_store:*`) | V,C,U | V,C,U | — | — | — | — | — | — | — |
| Buyer Orders (`dairy_orders:*`) | V,C,U | V,C,U | — | — | — | — | — | — | — |
| Devices (`devices:read` / `manage`) | V,C,U | V,C,U | V | V | V | — | — | — | — |
| Staff & Permissions (`dairy:*_staff`) | V,C,U,A *(incl. RC perms)* | V,C,U *(no RC perms)* | V *(read)* | — | — | — | — | — | — |
| Audit Trail (`audit:read`) | V | V | V | — | — | V | — | — | — |
| Support Helpdesk (`helpdesk:*`) | V,C,U | V,C,U | V,C,U | V,C,U | V,C | V,C | V,C | V,C | V,C |

> [!NOTE]
> `staff_permission_grants` (migration `053`) द्वारे कोणत्याही staff सदस्याला वरील defaults व्यतिरिक्त **granular `GRANT` किंवा `REVOKE` override** (optional expiry सह) देता येतो. प्रत्येक बदलाची नोंद `staff_permission_audit_logs` मध्ये राहते.

---

## 3. Equivalence Aliases & Legacy Compat Tokens
- `packages/shared-types/src/permissions.ts:417` मधील `PERMISSION_ALIASES` मुळे खालील equivalence चालते: `VIEW_RATE_CHARTS` ↔ `rate_charts:read`/`manage`; `MANAGE_STAFF` ↔ `dairy:manage_staff`; `sales:milk_debit` ↔ `collections:record_dairy_sale`; `collections:intake` ↔ `collections:create_milk_intake`/`collections:sync_offline_batch`; `MANAGE_DAIRY_SALES_RATES` ↔ `sales:manage_rates`/`settings:manage`; `MANAGE_SNF_FORMULA` ↔ `settings:manage_snf_formula`/`settings:manage`.
- `PermissionService.ts` मधील `LEGACY_ROLE_COMPAT_TOKENS` मुळे `feed:read`, `feed:sell`, `collections:view_all`, `collections:view_session`, `sessions:open` emit होतात.
- **Confirmed Missing Token (BUG):** `MANAGE_RFID` हा token **कुठेही नाही** — ना `CORE_DAIRY_PERMISSIONS`, ना `PERMISSION_ALIASES`, ना `LEGACY_ROLE_COMPAT_TOKENS`!

---

## 4. Frontend Restrictions vs Backend Authorization Gaps (Flagged for Prompt 4)

| # | Area | Frontend Check | Backend Check | Gap / Security Risk |
|---|---|---|---|---|
| 1 | RFID Management (`RfidManagement.tsx:24`) | `hasPermission('MANAGE_RFID')` (**always FALSE**) | `rfid:manage`, `rfid:manage_dairy_debit_cards` | Unintentionally blocks valid admins in UI; Revoke/Reactivate Debit card buttons have NO frontend guard. |
| 2 | Station Block/Unblock (`dairy-admin.routes.ts:1149, 1260`) | Shown on `/devices` | Hardcoded `allowedAdminRoles` (no `authorizePermission('devices:manage')`) | `CENTER_MANAGER` center check skips validation if `req.user.centerId` is empty or multi-center (`centerIds`). |
| 3 | Advances (`AdvancesManagement.tsx:50-58`) | Role-based fallback alongside permissions | `authorizePermission('advances:*')` | Revoked permission user still sees button (backend rejects 403). |
| 4 | Frontend-only mismatched tokens (`App.tsx`, `ReportsHub.tsx`) | `rate_charts:approve`, `reports:read`, `payments:read`, `customers:register`, `APPROVE_REGISTRATIONS`, `GENERATE_BILLS`, `MANAGE_COLLECTIONS`, `MANAGE_DEVICES`, `MANAGE_FACE_ENROLLMENT`, `MANAGE_FEED_INVENTORY`, `MANAGE_RATE_CHARTS`, `RECONCILE_PAYMENTS`, `RECORD_FEED_SALES`, `VIEW_AUDIT_LOGS`, `VIEW_DASHBOARD`, `VIEW_LEDGER`, `VIEW_REPORTS` | Canonical colon/uppercase tokens | Hidden/visible drift risk if a staff user receives custom `GRANT`/`REVOKE` override! |
| 5 | Unguarded Action Buttons | Missing FE permission guards on: Farmer soft-delete/restore, Face re-enroll/revoke, Close session, Adjust collection, Cancel bill, Ledger Adjustment, Register device, Profile edit | Backend enforces permissions (must verify EVERY endpoint in Prompt 4!) | Poor UX (user clicks button → gets 403); must confirm backend never trusts UI hiding. |
| 6 | Maker-Checker Bypass Rules | Rate charts, Advances, Bonus, Payouts show override fields | Backend enforces `created_by !== approved_by` (solo owner needs explicit audited override reason) | Prompt 4 must test self-approval API calls with empty/short reason. |
| 7 | Tenant Isolation & Forged Flags | `dairy-store.routes.ts:149` rejects client-supplied `hasOwnShop` | JWT `dairyId` + Physical Tenant DB + RLS | Prompt 4 must verify cross-Dairy ID spoofing on ALL 48 mounted routers. |

---

## 5. Expected Unauthorized Behavior
- **Unauthenticated / Expired / Revoked Token:** `401 Unauthorized` (FE auto-refreshes once via `POST /auth/refresh-token`; on failure clears encrypted sessionStorage and redirects to `/login`).
- **Wrong Portal Role (`SUPER_ADMIN`, `PLATFORM_OPERATOR`, `MILK_BUYER`):** `403 PORTAL_ROLE_FORBIDDEN` on login.
- **Missing Permission (Authenticated Staff):** `403 Forbidden` (API); Frontend route guard redirects to safe landing / unauthorized notice.
- **Farmer accessing `/dashboard` or staff routes:** `RoleLandingRedirect` → `/farmer/home` (UI) + `403` (Backend).
`,Overwrite:true,Path: