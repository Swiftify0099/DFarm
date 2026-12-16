# DDFarm — Gate 4.4.1: Center Scope & Role Home API Isolation Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**Current HEAD:** `99e19d805b4ccb423db373eb60bde6212556aedd` *(immediately above prior HEAD `046ed8e5d887eb49ffdeae401c32374804c7e206`)*  
**Target Package:** `apps/dfarm-customer-app` (`com.dfarm.customer` unchanged)  

---

## 1. Branch, HEAD & Working Tree Status

- **Branch:** `feat/unified-dairy-operations-platform`
- **Recent History:**
  - `99e19d80` — `feat: add phase 4.3.1.2 mixed measurement unit aggregation guard and role home screens`
  - `046ed8e5` — `feat: add phase 4.2.1.1 registration identity reports, hooks, and test suites`
  - `dd49abf3` — `feat: implement design tokens, vector assets, and staff shell for Phase 4.1 and 4.2`
- **Modified / Created in Gate 4.4.1:**
  - `??` [apps/dfarm-customer-app/src/features/auth/unified/dataScope.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/dataScope.ts)
  - `M` [apps/dfarm-customer-app/src/features/auth/unified/routeGuard.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/routeGuard.ts)
  - `M` [apps/dfarm-customer-app/src/features/auth/unified/permissions.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/permissions.ts)
  - `M` [apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useStaffDashboard.ts)
  - `M` [apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useRoleHomeData.ts)
  - `M` [apps/dfarm-customer-app/src/components/RoleHomeScreens.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/RoleHomeScreens.tsx)
  - `M` [apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts)
  - `M` [apps/dfarm-customer-app/src/test/phase4-4-role-home-screens.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/phase4-4-role-home-screens.test.tsx)
  - `??` [apps/dfarm-customer-app/src/test/phase4-4-1-center-scope-isolation.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/phase4-4-1-center-scope-isolation.test.tsx)
  - `??` [DDFARM_PHASE_4_4_1_CENTER_SCOPE_ISOLATION_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_4_4_1_CENTER_SCOPE_ISOLATION_REPORT.md)

No backend, database, migration, auth flow, OTP, Farmer Portal (`(main)`), or sibling application files were changed. Zero git commits, pushes, resets, stashes, rebases, or merges were executed.

---

## 2. Verified Role Scope & Authoritative Staff Context Contract

Inspected [UnifiedAccountResolutionService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/UnifiedAccountResolutionService.ts), [AccountAuthorityService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/security/AccountAuthorityService.ts), [authenticate.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/authenticate.ts), [useAuth.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/useAuth.ts), and [useUnifiedAuth.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/useUnifiedAuth.ts):

- **Server-Issued Context Fields:**
  - `accessToken` JWT claims carry `{ userId, organizationId, centerId?, personId, role, actorType: 'STAFF' }` (verified in `UnifiedAccountResolutionService.ts` lines 905–921).
  - Session storage hydrates `{ dairyId, centerId, centerName, centerIds, permissions, role, actorType, identityEstablished }` (`useAuth.ts` lines 41–81).
  - Backend middleware `authenticate.ts` treats `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, and `DAIRY_ADMIN` as `isDairyWideRole`, while validating `claims.centerId` against `user_center_assignments` (`staff.centerIds`) for center-scoped staff.

- **Client Fail-Closed Scope Resolver (`resolveStaffDataScope` in [dataScope.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/unified/dataScope.ts)):**
  1. Verifies valid `STAFF` identity via `isValidStaffIdentity(session)` (rejects Farmer roles, `SUPER_ADMIN`, `PLATFORM_OPERATOR`, missing/malformed tokens).
  2. Cross-checks JWT `organizationId` vs stored `dairyId`, JWT `centerId` vs stored `centerId`, and selected `verifiedCenterId` vs `session.centerIds`. Any mismatch yields `mode: 'INCONSISTENT'` (`isValid: false`), denying both org-wide and center-scoped queries.
  3. **Organization-wide scope (`ORGANIZATION_WIDE`)** is NEVER granted by role label alone; it additionally requires explicit server-issued organization permissions (`ORG_SCOPE_EVIDENCE_PERMISSIONS`):
     - `PRIMARY_DAIRY_ADMIN` & `DAIRY_OWNER`: Eligible when valid `ORG_SCOPE_EVIDENCE_PERMISSIONS` exist and center claims are consistent. Without org-wide permissions, falls back to `CENTER_SCOPED` or `DENIED`.
     - `DAIRY_ADMIN`, `ACCOUNTANT`, `INVENTORY_MANAGER`: Eligible for `ORGANIZATION_WIDE` **only** when server context imposes no center lock (`!verifiedCenterId && centerIds.length === 0`) **and** `ORG_SCOPE_EVIDENCE_PERMISSIONS` are present. If assigned to a center (`centerId` or non-empty `centerIds`), restricted to `CENTER_SCOPED` (or `MISSING_CENTER` if ambiguous across multiple assigned centers without an active center).
     - `CENTER_MANAGER`, `SUPERVISOR` (`SHIFT_SUPERVISOR`), `COLLECTION_OPERATOR`, `REGISTRATION_OFFICER`, `BRANCH_MANAGER`, and custom/unknown roles: Always denied `ORGANIZATION_WIDE` (`isOrganizationWide: false`); require an unambiguous `verifiedCenterId` (`CENTER_SCOPED`), failing closed to `MISSING_CENTER` when absent.

---

## 3. Organization-Wide vs. Center-Scoped Backend Endpoint Audit

| Backend Endpoint | Verified Backend Filtering & Gaps | Gate 4.4.1 Frontend Policy |
|---|---|---|
| `GET /api/v1/dashboard/metrics` | Feeds, devices, and farmer payables queries always run `WHERE organization_id = $1`; `customers` & collections default org-wide if `centerId` omitted; query `centerId` is unvalidated against `req.user.centerIds` (`dashboard.routes.ts` lines 66–196). | **Organization-wide only** (`dataScope.isOrganizationWide && canAccessDashboardMetrics`). Blocked for all center-scoped staff (`CENTER_MANAGER`, `SUPERVISOR`, `OPERATOR`, `REGISTRATION_OFFICER`, center-bound `DAIRY_ADMIN`, `BRANCH_MANAGER`, custom). |
| `GET /api/v1/collections/sessions` | Queries `WHERE s.organization_id = $1` with no center filter (`collections.routes.ts` lines 111–117). | **Organization-wide + explicit permission only** (`dataScope.isOrganizationWide && canReadOrgShiftSessionsList(['collections:view_all'])`). Holding `sessions:manage`, `sessions:active`, or `collections:view_session` alone does not trigger it. |
| `GET /api/v1/collections/sessions/active` | Resolves `preferredCenterId`, **but `resolveAuthoritativeTenantCenterId` falls back to `ORDER BY created_at ASC LIMIT 1` org-first center if missing** (`collections.routes.ts` lines 178–190, `tenant-mirror.ts` lines 118–124). | **Center-scoped with strict verified `centerId`** (`dataScope.isValid && Boolean(dataScope.verifiedCenterId) && canReadActiveSession`). Passes `?centerId=verifiedCenterId`; **blocked** when `verifiedCenterId` is missing/inconsistent. |
| `GET /api/v1/customers/pending` | Queries `WHERE c.registration_status = 'PENDING_APPROVAL' AND c.organization_id = $1` with no center filter (`PostgresCustomerRepository.ts` lines 667–680). | **Organization-wide only** (`dataScope.isOrganizationWide && canReadPendingCustomers`). Strictly hidden/blocked for `REGISTRATION_OFFICER`, `CENTER_MANAGER`, `SUPERVISOR`, and custom roles. |
| `GET /api/v1/customers?limit=1` | Filters by `c.primary_center_id = $2` only when `centerId` is non-empty; otherwise returns full org customer count (`PostgresCustomerRepository.ts` lines 421–424). | Allowed only when `dataScope.isOrganizationWide` OR `(dataScope.isCenterScoped && Boolean(dataScope.verifiedCenterId))` (passing verified `centerId`); blocked when center context is missing/inconsistent. |
| `GET /api/v1/reports/cash-bank-book` | Queries dairy treasury, feed ledger, and posted expenses `WHERE organization_id = $1` (`reports.routes.ts` lines 1002–1061). | **Organization-wide only** (`dataScope.isOrganizationWide && canReadCashBankBook`). Blocked for center-bound staff. |
| `GET /api/v1/payments/batches` | Queries `WHERE pb.organization_id = $1` with no center filter (`payments.routes.ts` line 408). | **Organization-wide only** (`dataScope.isOrganizationWide && canReadPaymentBatches`). Blocked for center-bound staff. |
| `GET /api/v1/ledger/advances/report` | Filters `ca.center_id` and enforces `allowedCenterIds` (`AdvanceService.ts` lines 404–445). | Allowed on `ACCOUNTANT` only when `isOrganizationWide` or verified `centerId` exists; removed unused call from `MANAGER`. |
| `GET /api/v1/feed/products` | Filters `cpi.center_id = $2` when `centerId` provided, else sums all centers (`feed.routes.ts` lines 233–310). | Allowed only when `isOrganizationWide` or verified `centerId` exists (passing verified `centerId`); blocked when center context is missing/inconsistent. |
| `GET /api/v1/feed/financial-summary` | Customer receivable query runs `WHERE lt.organization_id = $1` with no center filter (`FeedAccountingService.ts` lines 371–378). | **Organization-wide only** (`dataScope.isOrganizationWide && canReadFeedFinancialSummary`). Blocked for center-bound storekeepers/custom roles. |

---

## 4. Before / After Endpoint Invocation Matrix

| Role & Context | Before Gate 4.4.1 | After Gate 4.4.1 |
|---|---|---|
| `DAIRY_OWNER` / `PRIMARY_DAIRY_ADMIN` (org-wide perms) | `/dashboard/metrics`, `/collections/sessions` | **Preserved:** `/dashboard/metrics`, `/collections/sessions` (if `collections:view_all`) |
| `DAIRY_ADMIN` (unrestricted global context + perms) | `/dashboard/metrics`, `/collections/sessions`, `/customers/pending` | **Preserved:** `/dashboard/metrics`, `/collections/sessions`, `/customers/pending` |
| `DAIRY_ADMIN` (center-bound `centerId` / `centerIds`) | Called unscoped org endpoints | **Restricted:** `/collections/sessions/active?centerId=...` only; `0` org-wide requests |
| `CENTER_MANAGER` (center-scoped) | Called `/dashboard/metrics`, `/collections/sessions`, `/customers/pending`, `/ledger/advances/report` | **Isolated:** `/collections/sessions/active?centerId=...` only; `By Center` shown cleanly (`0` org-wide calls) |
| `SUPERVISOR` / `SHIFT_SUPERVISOR` | `/collections/sessions`, `/collections/sessions/active`, `/dashboard/metrics`, `/customers/pending` | **Isolated:** `/collections/sessions/active?centerId=...` only (`0` `/collections/sessions` or `/dashboard/metrics`) |
| `COLLECTION_OPERATOR` | `/collections/sessions`, `/collections/sessions/active` | **Isolated:** `/collections/sessions/active?centerId=...` only (`0` `/collections/sessions`) |
| `REGISTRATION_OFFICER` (center-scoped) | Called org-wide `/customers/pending` + `/customers` | **Isolated:** `/customers?limit=1&centerId=...` only (`0` `/customers/pending` requests; honest queue restriction shown) |
| `ACCOUNTANT` (no center lock / org finance) | `/dashboard/metrics`, `/reports/cash-bank-book`, `/payments/batches`, `/ledger/advances/report` | **Preserved** when global; center-bound Accountant blocks org-wide treasury/batches/metrics |
| `INVENTORY_MANAGER` (no center lock / org feed) | `/feed/products`, `/feed/financial-summary` | **Preserved** when global; center-bound staff get `/feed/products?centerId=...` only (`0` `/feed/financial-summary`) |
| `BRANCH_MANAGER` / Custom (missing or conflicting center) | Called `/customers/pending`, `/feed/...` unscoped | **Fail Closed (`MISSING_CENTER` / `INCONSISTENT`):** `0` business requests; `Center Context Required` banner shown |

---

## 5. Exact Automated Verification & Results

> **Environment Scope:** Jest suites run against mocked `apiClient` responses and SSR (`renderToStaticMarkup`); Playwright screenshots run against the exported web bundle (`dist/`) with mocked HTTP interceptors in headless Chromium. Live backend database execution and physical Android/iOS runs were not executed in this pass.

| Verification Check | Command | Exact Result |
|---|---|---|
| Expo TypeScript Check | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS** (exit 0, 0 diagnostics) |
| Complete Expo Jest Suite | `npx jest --verbose` (from `apps/dfarm-customer-app`) | **PASS** — **`12 passed, 12 total` suites; `56 passed, 56 total` tests** (`8.107 s`), including `phase4-4-1-center-scope-isolation.test.tsx` (`6/6`), `phase4-4-role-home-screens.test.tsx` (`10/10`), untouched `phase4-3-owner-command-center.test.tsx` (`4/4`), `phase4-2` (`7/7`), `phase4-2-1` (`7/7`), `phase4-2-1-1` (`2/2`), `phase4-1` (`4/4`), and Farmer/Auth suites (`16/16`). |
| Android Expo Export | `npx expo export --platform android --clear` | **PASS** — Built `_expo/static/js/android/entry-8c509f24f2be88fdc6975fc1ef0c9425.hbc` (`3.9MB`, exit 0) |
| Web Expo Export | `npx expo export --platform web` | **PASS** — Built `39` bundles including `_expo/static/js/web/entry-91a8ccca5b6b3fc1abf5502ad3e84eb7.js` (`1.1MB`, exit 0) |
| Playwright Visual & API Count Audit | `node verify_gate44_1_visual.js` | **PASS** — Verified all `9` captures (`390×844` and `840×1024`), `pageErrors: []`, `horizontalOverflow: false` on every viewport, and verified exact filtered request URLs per role. |

---

## 6. Visual Verification & Screenshots

Visual screenshots saved in `C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/`:
- `gate44_1_owner_390x844.png` — Owner Command Center intact (`Mixed units`, `₹ 1,24,850`, 12 tiles)
- `gate44_1_center_manager_390x844.png` & `gate44_1_center_manager_840x1024.png` — Center Manager showing `By Center` (`Org-wide metrics hidden`), `Open Shifts: 1 Open` from center active session, zero overflow and zero ellipsis
- `gate44_1_supervisor_390x844.png` — Shift Supervisor (`MORNING`, `27` entries, `Mixed units` guard)
- `gate44_1_operator_390x844.png` — Collection Operator (`/collections/sessions/active?centerId=...` only)
- `gate44_1_registration_390x844.png` — Registration Officer (`By Center`, `Registered Farmers: 44`, honest `Pending Registration Queue` restriction notice)
- `gate44_1_inventory_390x844.png` — Inventory Manager (`6` products, `2` low stock, `₹ 82,500`)
- `gate44_1_accountant_840x1024.png` — Accountant (`840×1024` Finance Desk)
- `gate44_1_missing_center_390x844.png` — `BRANCH_MANAGER` with missing center context showing `Center Context Required` and zero business API requests

*(Visual inspection during the Gate 4.4.1 pass caught `"Center Scoped"` truncating as `"Center Sc..."` in 3-up `390×844` KPI cards and an unused `/ledger/advances/report` call on `CENTER_MANAGER`; replacing the compact KPI label with `"By Center"` and pruning the unused query resolved both issues cleanly.)*

---

## 7. Remaining Backend API Limitations

The following limitations belong to backend endpoints (intentionally unmodified per Gate 4.4.1 scope restrictions):
1. **`GET /api/v1/dashboard/metrics`** still queries `feed_products`, `devices`, and `customer_ledger_accounts` at organization scope (`WHERE organization_id = $1`) and does not enforce `req.user.centerIds` on the query `centerId` parameter.
2. **`GET /api/v1/collections/sessions`** has no `center_id` filter (`WHERE s.organization_id = $1`) and `kiosk_shift_sessions` queries all org sessions.
3. **`GET /api/v1/collections/sessions/active`** falls back via `resolveAuthoritativeTenantCenterId` to the organization's earliest created center (`ORDER BY created_at ASC LIMIT 1`) when `centerId` is omitted; frontend Gate 4.4.1 now prevents calling it without a verified assigned `centerId`.
4. **`GET /api/v1/customers/pending`** (`PostgresCustomerRepository.listPendingRegistrations`) lacks a `primary_center_id` filter for center-scoped registration officers.
5. **`GET /api/v1/reports/cash-bank-book`**, **`GET /api/v1/payments/batches`**, and **`GET /api/v1/feed/financial-summary`** (`customerFeedOutstandingNet`) compute organization-wide totals.

**Stopped after Gate 4.4.1 as requested. Gate 4.5 has not started.**
