# DDFarm — Gate 4.4.2: Server-Side Center Authorization & Data Isolation Report

Repository: `Swiftify0099/DFarm`  
Branch: `feat/unified-dairy-operations-platform`  
Starting HEAD: `50d2306344a4444891d4cd7d9a7a4f9b91f49aaa` (`feat: implement phase 4.4.1 center scope and role home API isolation`)  
Commit / Push Status: No commit, push, merge, rebase, reset, stash, or clean performed.  
Database / Migrations Impact: None (0 migrations created or modified; RLS policies preserved untouched).

---

## 1. Executive Summary

Gate 4.4.2 closes all server-side collection-center authorization and cross-center data-exposure bypasses identified across authentication, permission evaluation, tenant center fallback, and operational REST endpoints in `services/backend`.

Previously, Gate 4.4.1 (`apps/dfarm-customer-app`) prevented center-scoped mobile views from issuing unscoped API requests, but direct API requests (bypassing the UI) could still retrieve another center's metrics, shift sessions, active kiosk session state, customer directory entries, pending farmer approvals, feed stock/movements/cash ledgers, or organization-wide accounting data.

All center-scoped endpoints now resolve authorization server-side via [`centerScope.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/centerScope.ts) using the authenticated `req.user` context (`userId`, `organizationId`, `centerId`, `centerIds`, `role`, `actorType`, `permissions`) backed by active DB `user_center_assignments` and `dairy_centers` records. Unknown, unassigned, revoked, cross-center, cross-dairy, or permission-revoked callers fail closed with HTTP `403`.

---

## 2. Files Modified & Created

### Backend Source Files (`services/backend/src`)

| File | Change Summary | Link |
| :--- | :--- | :--- |
| `centerScope.ts` (New) | Shared fail-closed center scope resolver (`resolveStaffCenterScope`), org center ownership/ACTIVE check (`verifyCenterBelongsToOrg`), UUID validator (`isValidUuid`), permission helper (`hasEffectiveStaffPermission`), and parameterized SQL `IN (...)` predicate builder (`buildSqlInClause`). | [centerScope.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/centerScope.ts) |
| `authenticate.ts` | Removed `DAIRY_ADMIN` from unrestricted dairy-wide bypass (`isOwnerOrgWideRole` now strictly `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`). Immediately rejects with `403 CENTER_ACCESS_REVOKED` when a session JWT carries a `centerId` that has been revoked/removed from DB `user_center_assignments`. | [authenticate.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/authenticate.ts) |
| `AccountAuthorityService.ts` | Added `UPPER(COALESCE(dc.status, 'ACTIVE')) = 'ACTIVE'` filter to `user_center_assignments` query and prevented silent fallback to `centerIds[0]` when multi-center staff has no `is_primary = TRUE` assignment. | [AccountAuthorityService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/security/AccountAuthorityService.ts) |
| `PermissionService.ts` | Fixed fail-open fallback in `checkEffectivePermission`: an explicit empty permission array (`[]`) now denies instead of falling back to `getCombinedRoleDefaults`. Synchronized `MANAGE_STAFF` alias removal when `dairy:manage_staff` is revoked. | [PermissionService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/PermissionService.ts) |
| `tenant-mirror.ts` | Added `options: { allowOrgFirstFallback?: boolean }` to `resolveAuthoritativeTenantCenterId` so center-scoped callers can disable organization-first center fallback cleanly. | [tenant-mirror.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/tenant-mirror.ts) |
| `dashboard.routes.ts` | Enforced `resolveStaffCenterScope` with `requireExplicitCenterForCenterScoped: true` on `/metrics` & `/summary`; filtered ALL 5 metric sources (`customers`, `milk_collections`, `participation`, `center_product_inventory`/`feed_products`, `devices`, and `customer_ledger_accounts` joined to `customers`) by authorized center(s). | [dashboard.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dashboard.routes.ts) |
| `dairy-admin.routes.ts` | Replaced inline `resolveAndValidateCenterScoping` logic with `resolveStaffCenterScope` (blocking `DAIRY_ADMIN` bypass when center-bound and blocking multi-center fallback without explicit `centerId`). | [dairy-admin.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairy-admin.routes.ts) |
| `collections.routes.ts` | Filtered `GET /sessions` by `allowedCenterIds` (`s.center_id` included in DTO), rejected `?centerId=B`/`?centerId=ALL`/`?allCenters=true` for center staff; hardened `GET /sessions/active` & `POST /sessions/open` with `resolveStaffCenterScope` + `allowOrgFirstFallback: false` BEFORE `getActiveSessionUseCase.resolveState` (preventing side effects like session auto-close on unauthorized GET); hardened `GET /transactions` & `GET /participation`. | [collections.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/collections.routes.ts) |
| `customers.routes.ts` | Hardened `GET /`, `GET /pending`, `GET /directory-sync` (removed `DAIRY_ADMIN` center bypass & prevented Center B tombstones), `GET /reconciliations/conflicts`, `GET /:id`, `GET /:id/status` (using `hasEffectiveStaffPermission`), and `POST/PATCH /:id/approve` & `/:id/reject` with `resolveStaffCenterScope`. | [customers.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/customers.routes.ts) |
| `CustomerDirectoryUseCases.ts` & `PostgresCustomerRepository.ts` & `ports/index.ts` | Added `centerIds` & `centerId` filtering to `listPaginatedCustomers`, `listCustomers`, `listPendingRegistrations`, and `GetPendingCustomerRegistrationsUseCase`; exposed `centerId` and `maskedMobile` on pending registration items while preserving `bankDetails` masking and `PendingApprovals.tsx` shape compatibility. | [CustomerDirectoryUseCases.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/use-cases/customers/CustomerDirectoryUseCases.ts) |
| `feed.routes.ts` | Removed role-name bypass `DAIRY_WIDE_FEED_ROLES` and fail-open `isCenterRestrictedFeedCaller`; enforced `resolveStaffCenterScope` across `GET /products`, `POST /stock`, `POST /sales`, `GET /sales`, `GET /movements`, `GET /purchases`, `GET /cash-ledger`, `GET /customer-outstanding`, and `GET /financial-summary` (`requireOrganizationWide: true`). | [feed.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/feed.routes.ts) |
| `reports.routes.ts` | Enforced `resolveStaffCenterScope` (`requireOrganizationWide: true`, `allowSuperAdmin: false`) on `GET /reports/cash-bank-book`, blocking center-bound `ACCOUNTANT` and center staff with HTTP `403`. | [reports.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/reports.routes.ts) |
| `payments.routes.ts` | Enforced `resolveStaffCenterScope` on `GET /payments/payable-customers` (filtering center-bound `ACCOUNTANT` to assigned centers) and `requireOrganizationWide: true` on `GET /payments/batches`. | [payments.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/payments.routes.ts) |

### Backend Build & Test Files (`services/backend/dist` & `services/backend/tests`)

- Rebuilt TypeScript artifacts in `services/backend/dist/` via `npm run build --workspace=services/backend`.
- Created [`phase4-4-2-center-isolation.test.mjs`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/phase4-4-2-center-isolation.test.mjs) covering all 12 Gate 4.4.2 isolation scenarios + `resolveStaffCenterScope` fail-closed boundary cases.
- Aligned 6 legacy test fixtures (without weakening or relaxing any assertions) where tests exercised organization-wide operations while previously relying on the unhardened `DAIRY_ADMIN` center bypass or missing `user_center_assignments`:
  - `services/backend/tests/feed-accounting-lifecycle.test.mjs` (`adminRole: 'PRIMARY_DAIRY_ADMIN'`)
  - `services/backend/tests/global-401-auth-regression.test.mjs` (`adminRole: 'PRIMARY_DAIRY_ADMIN'`)
  - `services/backend/tests/shift-automation-ledger-feed.test.mjs` (`adminRole: 'PRIMARY_DAIRY_ADMIN'`)
  - `services/backend/tests/offline-sync-provisional-rfid-ledger.test.mjs` (`adminRole: 'PRIMARY_DAIRY_ADMIN'`)
  - `services/backend/tests/unified-dairy-operations.test.mjs` (`Meena Accountant` seeded with `{ assignCenter: false }` to accurately represent an org-wide accountant)
  - `services/backend/tests/root-cause-fixes-regression.test.mjs` (`createStaffUser` updated to persist `user_center_assignments` matching its signed `centerId` claim)

---

## 3. Endpoint Authorization Matrix

| Endpoint | `PRIMARY_DAIRY_ADMIN` / `DAIRY_OWNER` (w/ Perms) | Unpinned `DAIRY_ADMIN` / `ACCOUNTANT` / `INVENTORY_MANAGER` (`centerIds = []`) | Center-Bound `DAIRY_ADMIN` / `ACCOUNTANT` / `INVENTORY_MANAGER` / `CENTER_MANAGER` / `SUPERVISOR` / `COLLECTION_OPERATOR` / `REGISTRATION_OFFICER` / `BRANCH_MANAGER` | Revoked / Missing Assignment / Custom Unknown Role | `FARMER_CUSTOMER` | Cross-Dairy / `PLATFORM_OPERATOR` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /api/v1/dashboard/metrics` & `/summary` | Org-wide (or filtered to valid `?centerId=`) | Org-wide (or `?centerId=`) | **Center A w/ `?centerId=A` ONLY** (`403` on omitted `centerId`, `?centerId=ALL`, or `?centerId=B`) | `403` | `403` | `403` |
| `GET /api/v1/collections/sessions` | All org centers (requires `collections:view_all`) | Filtered by `?centerId=` or org-wide (when authorized) | **Assigned center(s) only** (`403` on `?centerId=B`, `?centerId=ALL`, `?allCenters=true`) | `403` | `403` | `403` |
| `GET /api/v1/collections/sessions/active` | Resolved center / `?centerId=` | Resolved center / `?centerId=` | **Assigned center only** (no org-first fallback; multi-center w/o primary or `?centerId=` -> `403`; `?centerId=B` -> `403` w/ zero auto-close side effects) | `403` | `403` | `403` |
| `GET /api/v1/customers` | All org (or `?centerId=`) | All org (or `?centerId=`) | **Pinned to assigned center(s)** (`403` on `?centerId=B` or `?centerId=ALL`) | `403` | `403` | `403` |
| `GET /api/v1/customers/pending` | All org pending (or `?centerId=`) | All org pending (or `?centerId=`) | **Assigned center(s) only** (zero Center B rows; `403` on `?centerId=B` or `?allCenters=true`) | `403` | `403` | `403` |
| `GET /api/v1/customers/:id`, `POST/PATCH /:id/approve`, `/:id/reject` | Any center in dairy | Any center in dairy | **Assigned center(s) only** (`403` on Center B farmer) | `403` | Self only (`GET /:id` / `/status`), `403` approve/reject | `403` |
| `GET /api/v1/feed/products`, `/movements`, `/purchases`, `/sales`, `/cash-ledger`, `/customer-outstanding` | All org (or `?centerId=`) | All org stock & movements | **Assigned center(s) stock & records only** (`403` on `?centerId=B`, `?centerId=ALL`) | `403` | Self center `/products` & own `/sales` (`403` on `?centerId=B`) | `403` |
| `GET /api/v1/feed/financial-summary` | Allowed (w/ `feed:read` or `feed:manage`) | Allowed (when unpinned) | **`403 ORGANIZATION_SCOPE_REQUIRED`** | `403` | `403` | `403` |
| `GET /api/v1/reports/cash-bank-book` | Allowed (w/ cashbook/report perms) | Allowed (when unpinned `ACCOUNTANT` / `DAIRY_ADMIN`) | **`403 ORGANIZATION_SCOPE_REQUIRED`** | `403` | `403` | `403` |
| `GET /api/v1/payments/batches` | Allowed (w/ billing perms) | Allowed (when unpinned) | **`403 ORGANIZATION_SCOPE_REQUIRED`** | `403` | `403` | `403` |
| `GET /api/v1/payments/payable-customers` | All org (or `?centerId=`) | All org (or `?centerId=`) | **Assigned center(s) payable customers only** (`403` on `?centerId=B` / `?allCenters=true`) | `403` | `403` | `403` |

---

## 4. Before / After Center Access Behavior

1. **Authentication & Role Scope (`authenticate.ts`, `AccountAuthorityService.ts`, `PermissionService.ts`):**
   - **Before:** `DAIRY_ADMIN` bypassed `user_center_assignments` checks completely; revoked `centerId` on a JWT succeeded whenever DB `centerIds` became empty (`staff.centerIds.length > 0` failed open); empty permission arrays (`[]`) fell back to role defaults; multi-center users silently inherited `centerIds[0]` even without `is_primary`.
   - **After:** Only `PRIMARY_DAIRY_ADMIN` and `DAIRY_OWNER` remain org-wide eligible across centers (still strictly gated by server-issued `req.user.permissions`); `DAIRY_ADMIN`, `ACCOUNTANT`, and `INVENTORY_MANAGER` are strictly center-bound whenever assigned to any center; revoked assignments fail immediately with `403 CENTER_ACCESS_REVOKED`; `[]` permissions fail closed (`403`); suspended centers are excluded from `user_center_assignments`.
2. **Dashboard Metrics (`GET /api/v1/dashboard/metrics` & `/summary`):**
   - **Before:** Trusted client `?centerId`, returned org-wide totals when center-scoped staff omitted `centerId`, and left `feed_products`/`center_product_inventory`, `devices`, and `customer_ledger_accounts` unfiltered organization-wide even when `?centerId` was supplied.
   - **After:** Rejects unscoped or `?centerId=ALL` requests from center-scoped staff with `403`; rejects unassigned `?centerId=B` with `403`; filters all 5 data sections (`customers`, `milk_collections`, `participation`, `center_product_inventory`, `devices`, and `customer_ledger_accounts`) to the authorized center(s).
3. **Shift Sessions (`GET /collections/sessions` & `/sessions/active` & `POST /sessions/open`):**
   - **Before:** `GET /sessions` queried `WHERE organization_id = $1` with no `center_id` filter; `GET /sessions/active` accepted `?centerId=B`, fell back to org's first ACTIVE center, and executed `reconcileScheduledShiftSession` (which could auto-close shifts) before center authorization.
   - **After:** `GET /sessions` returns only `allowedCenterIds` sessions for center staff and rejects `?centerId=B`/`ALL`/`?allCenters=true` with `403`; `GET /sessions/active` authorizes `req.user.centerIds` BEFORE `resolveAuthoritativeTenantCenterId(..., { allowOrgFirstFallback: false })` and BEFORE `getActiveSessionUseCase.resolveState`, eliminating cross-center queries and unauthorized auto-close side effects.
4. **Customers & Pending Approvals (`customers.routes.ts`, `PostgresCustomerRepository.ts`, `CustomerDirectoryUseCases.ts`):**
   - **Before:** `GET /customers?centerId=B` allowed Center A staff to query Center B; `GET /customers/pending` returned all org-wide pending farmers; `GET /directory-sync` exempted `DAIRY_ADMIN` and leaked Center B farmer IDs/codes in tombstones; `GET /:id`, `approve`, and `reject` had no cross-center checks.
   - **After:** All customer listing, pending queue, offline sync, conflict queue, detail lookup, and approval/rejection routes enforce `resolveStaffCenterScope`.
5. **Feed, Cash/Bank Book & Payment Batches (`feed.routes.ts`, `reports.routes.ts`, `payments.routes.ts`):**
   - **Before:** `DAIRY_WIDE_FEED_ROLES` exempted `DAIRY_ADMIN`, `ACCOUNTANT`, and `INVENTORY_MANAGER` by role name regardless of center assignment, and `?centerId=ALL` stripped client filter strings; `GET /feed/movements`, `purchases`, `cash-ledger`, `customer-outstanding`, `financial-summary`, `reports/cash-bank-book`, and `payments/batches` leaked org-wide financial/stock records to center-bound staff.
   - **After:** All center-specific feed endpoints isolate data to `allowedCenterIds`, while organization-wide financial endpoints (`GET /feed/financial-summary`, `GET /reports/cash-bank-book`, `GET /payments/batches`) require `requireOrganizationWide: true` (`403 ORGANIZATION_SCOPE_REQUIRED` for any center-bound staff).

---

## 5. Verification & Integration Test Evidence

> **Environment Note:** Backend route-level integration tests run in-process via `supertest` against the Express app backed by `pg-mem` (an in-memory PostgreSQL test engine provisioned per dairy in `test-harness.mjs`) plus `@dfarm/backend` compiled TypeScript (`dist/`). No live physical Supabase/PostgreSQL server or physical mobile device was connected in this workspace session.

| Verification Check | Command | Exact Result |
| :--- | :--- | :--- |
| **Backend TypeScript Build (`tsc`)** | `npm run build --workspace=services/backend` | **PASS** — exit code `0`, 0 errors (verified after final backend edit). |
| **Gate 4.4.2 Center Isolation Suite** | `node --test services\backend\tests\phase4-4-2-center-isolation.test.mjs` | **PASS** — `8/8` subtests passed, `0` failed, `0` skipped. Covers Center A allowed, Center B 403, omitted `centerId` no fallback, all-center `/sessions` & `/dashboard/metrics` 403, Reg Officer `/pending` isolation, center-bound vs unpinned `INVENTORY_MANAGER` & `ACCOUNTANT`, Owner access + revoked server permissions 403, direct API bypasses, cross-dairy 403, `PLATFORM_OPERATOR` 403, `BRANCH_MANAGER`/unknown role/actor fail-closed, missing & DB-revoked center assignments 403, and Farmer Portal + Collection PWA functional verification. |
| **Complete Backend Integration Suite (All 21 Files)** | `$files = Get-ChildItem 'services\backend\tests\*.test.mjs' \| Select-Object -ExpandProperty FullName; node --test @files` | **PASS** — `21/21` test files, `25/25` suites, **`134/134` tests passed**, `0` failed, `0` skipped, `0` cancelled. |
| **Expo TypeScript Check (`dfarm-customer-app`)** | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS** — `tsc --noEmit` exit code `0`, 0 errors. |
| **Complete Expo Jest Suite (`dfarm-customer-app`)** | `Push-Location 'apps\dfarm-customer-app'; npx jest --verbose` | **PASS** — **`12/12` suites, `56/56` tests passed**, `0` failed, `0` skipped (includes all Gate 4.1, 4.2, 4.2.1, 4.2.1.1, 4.3, 4.3.1.2, 4.4, and 4.4.1 UI/scope suites). |
| **Expo Android Bundle Export** | `npx expo export --platform android --clear --output-dir <scratch\expo-android>` | **PASS** — exit code `0`, `1456` modules bundled (`entry-*.hbc`, 3.9 MB). |
| **Expo Web Bundle Export** | `npx expo export --platform web --output-dir <scratch\expo-web>` | **PASS** — exit code `0`, `1109` modules bundled (`39` JS chunks + `index.html`). |

---

## 6. Database, Migration & Frontend Compatibility Assessment

- **Database & Migrations:** Zero schema changes, zero migrations created, and zero RLS modifications. All enforcement reuses `user_center_assignments`, `dairy_centers`, and `staff_permission_grants` cleanly.
- **Gate 4.4.1 Mobile Compatibility (`apps/dfarm-customer-app`):** Unchanged (`git status` confirms zero modified files in `apps/dfarm-customer-app`). All 56 Jest tests—including Gate 4.4.1 cross-center data-scope tests—remain green. When `dfarm-customer-app` requests `/collections/sessions/active` for center-scoped staff or `/dashboard/metrics` / `/collections/sessions` / `/reports/cash-bank-book` / `/payments/batches` for org-wide Owner/unpinned Accountant, backend responses align identically.
- **Collection PWA (`apps/dfarm-collection-app`) & Dairy Admin Web (`apps/dfarm-dairy-admin`):** Preserved unmodified. Collection PWA `GET /collections/sessions` (omitting `centerId`), `GET /collections/sessions/active`, and `POST /collections/intake` remain fully functional within the operator's assigned center, and `GetPendingCustomerRegistrationsUseCase` retains `mobileNumber` and masked `bankDetails` compatibility alongside `centerId` and `maskedMobile`.

---

## 7. Remaining Limitations

1. **`GET /api/v1/feed/financial-summary` & `FeedAccountingService`:** Because `feed_suppliers` has no `center_id` column in the database schema, full supplier payable balances are organization-wide; `GET /feed/financial-summary` therefore enforces `requireOrganizationWide: true` and returns HTTP `403` for center-scoped callers until a future center-level accounting breakdown is designed.
2. **Other Report Routes Outside Explicit Gate Scope:** Sibling summary reports in `reports.routes.ts` (`/milk-sales`, `/farmer-outstanding`, `/staff-activity`, `/device-health`) currently lack center-level SQL filters across all underlying tables (e.g. `audit_logs`); per Gate 4.4.2 scope boundaries, they were preserved without breaking existing callers (`support-071`, `auth-role-policy-readiness`, `unified-dairy-operations`) and remain candidates for a dedicated reporting scope pass.
3. **Live Database / Physical Device Testing:** Integration suites executed against `pg-mem` and local `supertest` HTTP transport; live Supabase PostgreSQL RLS & staging environment smoke testing should be run upon deployment.

---

**STOP:** Gate 4.4.2 is complete. Waiting for user review and approval before beginning Gate 4.5.
