# DFarm — Phase 1A: Baseline Regression Repair & Multi-Role Authentication Readiness Report

## 1. Branch and HEAD SHA

- **Repository:** `Swiftify0099/DFarm`
- **Active Worktree:** `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init`
- **Working Branch:** `feat/unified-dairy-operations-platform`
- **Selected Base Commit (Preserved Ancestor):** `d45ce0aafecfa88b30b54f015ecf1b021ab25064` (`git merge-base --is-ancestor d45ce0aafecfa88b30b54f015ecf1b021ab25064 HEAD` exited `0`)
- **Current `HEAD` SHA:** `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (`feat: initialize collection app drivers, customer app features, dairy admin UI, and shared packages`, authored/committed by `samuDattawadkar` at `2026-12-14 22:09:23 +0530`)
- **Other Branches/Worktrees Untouched:**
  - `main`: `cdcb3878e05e5d810179ad836545ab3c1f8b8a46` (unmodified)
  - `feat/dfarm-trilingual-localization` (`C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_trilingual_localization`): `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1` (untouched)

---

## 2. Initial Working-Tree State

At session start (`git status --short` on `d45ce0aafecfa88b30b54f015ecf1b021ab25064`), the active worktree contained **100 modified tracked files** and **59 untracked paths** (159 total changed/new paths from Phase 0 / workspace initialization).

Shortly after inspection (`2026-12-14 22:09:23 +0530`), the repository owner (`samuDattawadkar`) committed those exact 159 paths (`159 files changed, 20315 insertions(+), 406 deletions(-)`) on `feat/unified-dairy-operations-platform` as commit `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8`. No uncommitted changes were reset, stashed, or overwritten.

Current Phase 1A uncommitted modifications sit cleanly on top of `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (10 modified backend `.ts` files, their compiled `services/backend/dist` outputs, 1 new backend integration test suite `services/backend/tests/auth-role-policy-readiness.test.mjs`, and this report).

---

## 3. Root Cause of Each Regression Failure

Investigation of `services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` against selected base `d45ce0aafecfa88b30b54f015ecf1b021ab25064` and `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` established the exact root causes of both baseline failures (and verified both fixes were already present in the Phase 0 working-tree changes committed into `bb262a2e`):

### Failure 1 — Rate Chart Preview Field Contract (`POST /api/v1/rate-charts/preview`)
- **Affected Test:** Subtest 2 in `services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` (lines 250 & 265–266), which asserts both `ratePerLiter` and `totalAmount` on `res.body.data`.
- **Expected vs Actual on Base (`d45ce0aa`):**
  - Expected: `res.body.data.ratePerLiter` AND `res.body.data.totalAmount` defined (e.g., `60.5` and `605.0` for `10 L` @ FAT `7.0`, SNF `9.0`).
  - Actual on `d45ce0aa`: `POST /api/v1/rate-charts/preview` in `services/backend/src/presentation/routes/rate-charts.routes.ts` returned `ratePerLiter: calculation.ratePerLiter` and `totalPayable: calculation.totalAmount`, omitting `totalAmount`, so `res.body.data.totalAmount` was `undefined`.
- **Root Cause:** DTO response serialization mismatch (`rate-charts.routes.ts` emitted `totalPayable` without `totalAmount` alias expected by unified preview consumers and regression test assertions).
- **Resolution Verified (`bb262a2e` / current `HEAD`):** `rate-charts.routes.ts` line 1888 now includes `totalAmount: calculation.totalAmount` alongside preserved `ratePerLiter` (line 1887) and `totalPayable` (line 1889).

### Failure 2 — Swapped OCR Axis Cells Returning `INVALID` Instead of `UNCERTAIN`
- **Affected Test:** Subtest 3 in `services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` (lines 585–611), passing swapped COW cells (`{ fat: 8.5, snf: 3.5 }`, `{ fat: 8.5, snf: 4.0 }`, `{ fat: 9.0, snf: 4.5 }`) and asserting `warnings` includes `AXIS_ORIENTATION_SUSPECT` and every extracted cell has `status === 'UNCERTAIN'` without silently transposing `fatPercentage`.
- **Expected vs Actual on Base (`d45ce0aa`):**
  - Expected: `status === 'UNCERTAIN'` for every swapped cell so human operators review FAT vs SNF column orientation.
  - Actual on `d45ce0aa`: `VisionOcrProvider.ts` detected `axisOrientationUncertain`, but inside per-row validation, rows whose SNF fell below `snfMinBound` (e.g., `snf: 3.5 < 4.0` for COW milk) unconditionally set `status = 'INVALID'`. Because the post-loop ambiguity check only downgraded `status === 'VALID'` to `'UNCERTAIN'`, swapped cells with `snf: 3.5` remained `'INVALID'`.
- **Root Cause:** Premature `INVALID` classification on SNF bounds before evaluating whether the coordinate pair matched a transposed FAT/SNF axis when `axisOrientationUncertain` was already raised.
- **Resolution Verified (`bb262a2e` / current `HEAD`):** `VisionOcrProvider.ts` (lines 1659–1688) computes `isPlausibleTransposedAxisRow` when `axisOrientationUncertain` is true (`COW`: `snf` in `[1.0..6.5]` and `fat` in `[7.0..snfMaxBound]`; `BUFFALO`: `snf` in `[4.0..7.5)` and `fat` in `[7.5..snfMaxBound]`), preserving `status = 'UNCERTAIN'` instead of `'INVALID'` while never silently swapping `fatPercentage`/`snfPercentage`.

---

## 4. Files Changed in Phase 1A and Why

| File | Why Changed |
| --- | --- |
| `services/backend/src/infrastructure/otp/DoveOtpService.ts` | Separated `DAIRY_ADMIN_STAFF_ROLES` and `PLATFORM_ADMIN_ROLES` (retaining `ALLOWED_ADMIN_ROLES` union for `ANY_ADMIN`), exported `AdminAuthScope`, `resolveAuthoritativeRoleFromColumns`, and `isRoleAllowedForAdminScope`, and enforced scope-aware checks inside `ensureAdminWhitelisted` and `sendOtp`. |
| `services/backend/src/application/use-cases/auth/AdminAuthUseCases.ts` | Added `AdminAuthScope` enforcement to `resolveActiveAdminByPhone`, `RequestAdminOtpUseCase`, and `VerifyAdminOtpUseCase`; resolved one authoritative role from `(user_role, role)` so `SUPER_ADMIN` cannot fall back to a secondary `DAIRY_ADMIN` column; returned `403 PORTAL_ROLE_FORBIDDEN` on cross-portal login attempts. |
| `services/backend/src/application/use-cases/auth/OperatorAuthUseCases.ts` | Added `DAIRY_OWNER` and removed `SUPER_ADMIN` from `AUTHORIZED_OPERATOR_ROLES`; enforced `resolveActiveOperatorRecord` both pre- and post-OTP verification; blocked `PLATFORM_ADMIN_ROLES` (`403 PORTAL_ROLE_FORBIDDEN`) and customer roles; required active `organization_id` and `org_status === 'ACTIVE'`; rejected cross-center terminal logins (`403 CROSS_CENTER_DEVICE_BLOCKED`) for non-dairy-wide roles. |
| `services/backend/src/presentation/routes/auth.routes.ts` | Added `resolveAdminAuthScope` (`portal`/`authScope`/`X-Client-App`), dedicated portal routes (`/dairy-admin/otp/request`, `/dairy-admin/otp/verify`, `/dairy-admin/me`, `/super-admin/otp/request`, `/super-admin/otp/verify`, `/super-admin/me`), portal-aware `/admin/*` handlers, and center-aware server time lookup on `/me`. |
| `services/backend/src/infrastructure/security/AccountAuthorityService.ts` | Unified staff role resolution in `verifyStaff` using `resolveAuthoritativeRoleFromColumns` and failed closed (`403 ROLE_UNAUTHORIZED` / `ROLE_MISSING`) for non-staff or invalid roles. |
| `services/backend/src/presentation/middleware/authenticate.ts` | Enforced live collection-center assignment checks in `resolveVerifiedPresentationUser` (`403 CENTER_ACCESS_REVOKED`) for center-scoped staff; updated `DAIRY_ADMIN_SSE_ROLES` to include dairy staff roles (including `INVENTORY_MANAGER`) while excluding `SUPER_ADMIN` and `PLATFORM_OPERATOR`. |
| `services/backend/src/presentation/routes/dairy-admin.routes.ts` | Restricted `POST /events/ticket` to dairy staff roles (`allowedAdminRoles` excluding `SUPER_ADMIN` and `PLATFORM_OPERATOR`) and required `req.user.actorType === 'STAFF'`. |
| `services/backend/src/application/services/PermissionService.ts` | Added `INVENTORY_MANAGER: ['feed:read', 'feed:sell']` to `LEGACY_ROLE_COMPAT_TOKENS` while keeping full least-privilege separation from collection, billing, rate-chart approval, and staff management permissions. |
| `services/backend/src/application/use-cases/auth/CustomerAuthUseCases.ts` | Updated `RefreshTokenUseCase` to verify staff center assignments (`loadCenterAssignments: true`) and reject stale center-scoped refresh tokens with `403 CENTER_ACCESS_REVOKED`. |
| `services/backend/src/modules/billing/billing.routes.ts` | Hardened `resolveScopedAuth` so non-`SUPER_ADMIN` callers supplying a mismatched `organizationId` in headers, query string, or body fail closed with `403 CROSS_TENANT_ACCESS_DENIED`. |
| `services/backend/tests/auth-role-policy-readiness.test.mjs` | New 9-test integration suite covering all 9 required roles, portal separation, Super Admin / Platform Operator rejection, customer membership isolation, account/org/device suspension & revocation, cross-dairy & cross-center isolation, least-privilege permissions, and OTP/refresh/logout lifecycle. |

*(Plus rebuilt compilation artifacts under `services/backend/dist`.)*

---

## 5. Exact Authentication Role Policy (Before vs After)

### A. Before Phase 1A
- **At Selected Base (`d45ce0aa`):**
  - `DoveOtpService.ts` `ALLOWED_ADMIN_ROLES`: `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `PRIMARY_DAIRY_ADMIN`, `DAIRY_ADMIN`, `DAIRY_OWNER`, `CENTER_MANAGER`, `SUPERVISOR`, `ACCOUNTANT` (missing `SHIFT_SUPERVISOR`, `INVENTORY_MANAGER`, `COLLECTION_OPERATOR`, `REGISTRATION_OFFICER`; `SUPER_ADMIN` & `PLATFORM_OPERATOR` mixed with dairy staff).
  - `OperatorAuthUseCases.ts` `AUTHORIZED_OPERATOR_ROLES`: `COLLECTION_OPERATOR`, `SHIFT_SUPERVISOR`, `SUPERVISOR`, `CENTER_MANAGER`, `PRIMARY_DAIRY_ADMIN`, `DAIRY_ADMIN`, `SUPER_ADMIN` (omitted `DAIRY_OWNER`; permitted `SUPER_ADMIN`).
- **At `bb262a2e` (Phase 0 Commit):**
  - `DoveOtpService.ts` `ALLOWED_ADMIN_ROLES` added `SHIFT_SUPERVISOR`, `INVENTORY_MANAGER`, `COLLECTION_OPERATOR`, and `REGISTRATION_OFFICER`, but still kept `SUPER_ADMIN` and `PLATFORM_OPERATOR` in the same unsplit set as dairy staff; `resolveActiveAdminByPhone` used `COALESCE(user_role, role)` SQL ordering rather than strict portal scoping.
  - `OperatorAuthUseCases.ts` `AUTHORIZED_OPERATOR_ROLES` remained unchanged (omitted `DAIRY_OWNER`; still allowed `SUPER_ADMIN` and did not enforce center-vs-device ownership).
  - `DAIRY_ADMIN_SSE_ROLES` and `dairy-admin.routes.ts` `/events/ticket` still permitted `SUPER_ADMIN`.
  - `billing.routes.ts` `resolveScopedAuth` ignored mismatched `organizationId` query/header/body parameters for non-`SUPER_ADMIN` callers.

### B. After Phase 1A (Current Verified Policy)

| Role | Canonical Normalized Role | Dairy Admin Auth (`/dairy-admin/*`, scoped `/admin/*`) | Super Admin Auth (`/super-admin/*`, scoped `/admin/*`) | Collection Terminal Auth (`/operator/*`) | Customer Auth (`/customer/*`) | Scope & Center Rules |
| --- | --- | --- | --- | --- | --- | --- |
| `PRIMARY_DAIRY_ADMIN` | `PRIMARY_DAIRY_ADMIN` | Allowed | Denied (`403`) | Allowed | Denied | Dairy-wide within bound `organization_id` |
| `DAIRY_OWNER` | `DAIRY_OWNER` | Allowed | Denied (`403`) | Allowed | Denied | Dairy-wide within bound `organization_id` |
| `DAIRY_ADMIN` | `DAIRY_ADMIN` | Allowed | Denied (`403`) | Allowed | Denied | Dairy-wide within bound `organization_id` |
| `CENTER_MANAGER` | `CENTER_MANAGER` | Allowed | Denied (`403`) | Allowed | Denied | Center-assigned (`user_center_assignments`) |
| `SUPERVISOR` / `SHIFT_SUPERVISOR` | `SUPERVISOR` | Allowed | Denied (`403`) | Allowed (station proof when device supplied / `requireDeviceAuth`) | Denied | Center-assigned (`user_center_assignments`) |
| `COLLECTION_OPERATOR` | `COLLECTION_OPERATOR` | Allowed | Denied (`403`) | Allowed (station challenge/proof mandatory) | Denied | Center-assigned (`user_center_assignments`) |
| `ACCOUNTANT` | `ACCOUNTANT` | Allowed | Denied (`403`) | Denied (`401`) | Denied | Center-assigned unless dairy-wide override granted |
| `INVENTORY_MANAGER` | `INVENTORY_MANAGER` | Allowed | Denied (`403`) | Denied (`401`) | Denied | Center-assigned; read/sell feed permissions preserved |
| `REGISTRATION_OFFICER` | `REGISTRATION_OFFICER` | Allowed | Denied (`403`) | Denied (`401`) | Denied | Center-assigned; farmer registration permissions |
| `FARMER_CUSTOMER` | `FARMER_CUSTOMER` | Denied (`401`/`403`) | Denied (`401`/`403`) | Denied (`401`) | Allowed (`customer_dairy_memberships`) | Isolated per approved dairy membership |
| `GUEST_FARMER` | `GUEST_FARMER` | Denied (`401`/`403`) | Denied (`401`/`403`) | Denied (`401`) | Allowed (discover/self-register only; refresh blocked `401`) | Unregistered global identity only |
| `SUPER_ADMIN` | `SUPER_ADMIN` | **Denied (`403 PORTAL_ROLE_FORBIDDEN` & SSE `ROLE_UNAUTHORIZED`)** | Allowed | **Denied (`403 PORTAL_ROLE_FORBIDDEN`)** | Denied | Platform control plane only |
| `PLATFORM_OPERATOR` | `PLATFORM_OPERATOR` | **Denied (`403 PORTAL_ROLE_FORBIDDEN` & SSE `ROLE_UNAUTHORIZED`)** | Allowed | **Denied (`403 PORTAL_ROLE_FORBIDDEN`)** | Denied | Platform control plane only |

Legacy `/api/v1/auth/admin/*` routes inspect explicit `portal` / `authScope` parameters or `X-Client-App` headers (`dfarm-dairy-admin`, `dfarm-collection-app` -> `DAIRY_ADMIN`; `dfarm-super-admin` -> `PLATFORM_ADMIN`), defaulting to `ANY_ADMIN` only when no portal header/scope is supplied so existing callers without headers continue working.

---

## 6. Allowed-Role and Forbidden-Role Test Coverage (`services/backend/tests/auth-role-policy-readiness.test.mjs`)

1. **Role Policy Invariants:** Asserts `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `FARMER_CUSTOMER`, and `GUEST_FARMER` are absent from `DAIRY_ADMIN_STAFF_ROLES` and `AUTHORIZED_OPERATOR_ROLES`, while `DAIRY_OWNER` is present in `AUTHORIZED_OPERATOR_ROLES` and back-office roles (`ACCOUNTANT`, `INVENTORY_MANAGER`) are excluded from `AUTHORIZED_OPERATOR_ROLES`.
2. **All Permitted Dairy Staff Roles:** Verifies OTP request, OTP verify, `/dairy-admin/me`, portal-scoped `/admin/*` (`X-Client-App: dfarm-dairy-admin`), exact normalized role, organization/center context, `isPrimaryAdmin`, and default permissions for `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`, `SHIFT_SUPERVISOR`, `COLLECTION_OPERATOR`, `ACCOUNTANT`, `INVENTORY_MANAGER`, and `REGISTRATION_OFFICER`.
3. **Collection Terminal Flow (`/operator/otp/*`):** Verifies allowed roles (`COLLECTION_OPERATOR`, `SUPERVISOR`, `SHIFT_SUPERVISOR`, `CENTER_MANAGER`, `DAIRY_OWNER`, `PRIMARY_DAIRY_ADMIN`, `DAIRY_ADMIN`) with cryptographic device challenge/proof, rejects `COLLECTION_OPERATOR` without station proof (`401`), and rejects `ACCOUNTANT`, `INVENTORY_MANAGER`, `REGISTRATION_OFFICER`, `FARMER_CUSTOMER` (`401`) and `SUPER_ADMIN`, `PLATFORM_OPERATOR` (`403`).
4. **Platform vs Dairy Admin Isolation:** Rejects `SUPER_ADMIN` and `PLATFORM_OPERATOR` on `/dairy-admin/otp/request`, `/dairy-admin/otp/verify`, `/dairy-admin/me`, `/admin/otp/*` (with `X-Client-App: dfarm-dairy-admin`), `/dairy-admin/events/ticket`, and `/dairy-admin/events` (`403`), while verifying they authenticate on `/super-admin/*`; rejects Dairy Owner/Admin on `/super-admin/*` (`403`).
5. **Farmer Customer Isolation & Memberships:** Verifies `GUEST_FARMER` refresh rejection (`401`), registered multi-dairy farmer OTP verification (`isRegistered: true`, memberships count `3`), switching to `APPROVED` second dairy (`200`), rejection of switching to `PENDING_APPROVAL` dairy (`400 VALIDATION_ERROR`), blocking all admin/staff endpoints (`401`/`403`) including `POST /api/v1/billing/periods`, and blocking staff/admin/operator/super-admin OTP routes (`401`/`403`).
6. **Invalid / Suspended / Inactive / Revoked Accounts & Devices:** Verifies unknown mobile rejection (`401`), `SUSPENDED` and `INACTIVE` staff blocked on OTP request, API access, and refresh (`401`/`403`), `SUSPENDED` organization blocking staff OTP, API, and refresh (`401`/`403`), `SUSPENDED` customer blocked on memberships (`403`), and `DECOMMISSIONED`/revoked device blocked on challenge (`403`).
7. **Cross-Dairy Isolation & Collection-Center Restrictions:** Verifies cross-dairy `organizationId` query on `/api/v1/billing/periods` and `X-Dairy-Id` header on `/api/v1/reports/profit-loss` return `403`, Center A `COLLECTION_OPERATOR` cannot log in on Center B's device (`403`), Center A operator cannot sync Center B-specific rate charts (`403`), and reassigning operator from Center A to Center B revokes active access and refresh tokens (`403`).
8. **Least-Privilege Permission Enforcement:** Verifies `INVENTORY_MANAGER` can read `/api/v1/feed/products` (`200`) but receives `403` on milk intake, bill generation, and staff creation; `ACCOUNTANT` can read P&L (`200`) but receives `403` on milk intake, feed product creation, and staff creation; `COLLECTION_OPERATOR`, `SUPERVISOR`, and `CENTER_MANAGER` receive `403` on bill generation and staff creation; `DAIRY_ADMIN` lacks `MANAGE_RATE_CHART_PERMISSIONS` (`false`) compared to `DAIRY_OWNER` (`true`) while retaining staff permission management (`200`).
9. **OTP Cooldown, Wrong OTP, Refresh Rotation & Logout Revocation:** Verifies 60s resend cooldown (`400`), wrong OTP rejection (`400`), single-use refresh token rotation (`200`) and replay rejection (`401`), and `/api/v1/auth/logout` revoking rotated access and refresh tokens (`401`).

---

## 7. Verification Results

All commands below were executed **after the final Phase 1A code and test edits**:

| Check Command | Scope | Result | Pass / Fail / Skipped Counts |
| --- | --- | --- | --- |
| `node --test services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` | Repaired regression suite | **PASS** (exit `0`) | **4 / 0 / 0** (1 suite) |
| `node --test services/backend/tests/auth-role-policy-readiness.test.mjs services/backend/tests/global-401-auth-regression.test.mjs` | Phase 1A auth readiness + global 401 regression | **PASS** (exit `0`) | **16 / 0 / 0** (including 9 subtests in `auth-role-policy-readiness.test.mjs` + 6 subtests in `global-401-auth-regression.test.mjs`) |
| `node --test services/backend/tests/*.test.mjs` | Complete backend test suite across all **15** `.test.mjs` files | **PASS** (exit `0`) | **91 / 0 / 0** across **17** suites (vs Phase 0/base 82 passing baseline in 14 files + 9 new Phase 1A tests = 91 passing, 0 failing) |
| `npm run db:validate` | Canonical migration catalog validation | **PASS** (exit `0`) | `totalEntries: 64`, `activeEntries: 63`, `quarantinedEntries: 1`, `controlPlaneCount: 20`, `tenantOperationalCount: 52`, `diskSqlFilesChecked: 64` (zero migration edits) |

---

## 8. TypeScript Build Results

All three required TypeScript builds succeeded with zero errors after all final edits:

- `npm run build --workspace=packages/shared-types` -> `tsc` exited `0`
- `npm run build --workspace=packages/shared-validation` -> `tsc` exited `0`
- `npm run build --workspace=services/backend` -> `tsc` exited `0`

---

## 9. Remaining Limitations and Blockers

1. **Legacy `/api/v1/auth/admin/*` Headerless Fallback:** Shared `/admin/otp/*` and `/admin/me` routes still fall back to `'ANY_ADMIN'` when neither `X-Client-App` nor `portal`/`authScope` is sent so `apps/dfarm-super-admin` (which calls `/auth/admin/*` without portal headers) continues functioning without frontend changes in Phase 1A. Callers should migrate to `/api/v1/auth/dairy-admin/*`, `/api/v1/auth/super-admin/*`, or pass `X-Client-App` before removing the headerless fallback in a later phase.
2. **Test Environment Fidelity:** All backend integration tests run against in-memory `pg-mem` control/tenant schemas and in-memory `DoveSmsService`/mock Vision OCR transports rather than live PostgreSQL, SMS gateways, or external Vision APIs.
3. **Out-of-Scope Phase 1B+ Work Deferred:** No frontend unified UI consolidation, database schema migrations, annual bonus features, retail/bulk milk sales changes, advance management changes, or hardware integration changes were performed in Phase 1A.

---

## 10. Explicit Confirmation on User Work & Git Safety

- Zero existing user work was discarded, reset, stashed, or overwritten; all 159 initial uncommitted Phase 0 paths were preserved intact and committed by `samuDattawadkar` as `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8`.
- `main` (`cdcb3878e05e5d810179ad836545ab3c1f8b8a46`) was not modified.
- Sibling worktree `feat/dfarm-trilingual-localization` (`37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1`) was not touched.
- Selected base `d45ce0aafecfa88b30b54f015ecf1b021ab25064` remains an ancestor of `HEAD`, and no commits, pushes, or destructive Git commands were performed.
