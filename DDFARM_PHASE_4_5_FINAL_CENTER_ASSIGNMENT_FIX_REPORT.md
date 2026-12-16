# DDFarm — Phase 4.5 Final Center Assignment Fix Report

**Repository:** `Swiftify0099/DFarm`  
**Initial & Final Branch:** `feat/unified-dairy-operations-platform`  
**Initial & Final HEAD:** `839f2814b0eac442b7559340396d05c4a5cbc23c` (`fix: implement backend rate-charts center isolation and support SLA read-only security remediation`)  
**Git Safety Confirmation:** Prior changes and commit `839f2814b0eac442b7559340396d05c4a5cbc23c` (including Rate Charts center isolation and Support SLA read-only remediation) were preserved intact. Zero commits, amends, pushes, merges, rebases, resets, stashes, or cleans occurred.

---

## 1. Exact Files Changed

Only the targeted `resolveStaffScopeInTx()` fix, its compiled backend build output, its narrowly scoped regression test suite, and this report were modified/created:

| File | Action | Purpose |
| :--- | :--- | :--- |
| [SupportHelpdeskService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/SupportHelpdeskService.ts) | Modified | Hardened `resolveStaffScopeInTx()` to query authoritative `user_center_assignments INNER JOIN dairy_centers`, remove the unvalidated catch-fallback query and `actor.centerIds` fallback, fail closed on DB/schema errors (`503`), and reject center-scoped roles with zero active DB assignments (`403`). |
| [SupportHelpdeskService.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/dist/application/services/SupportHelpdeskService.js) (plus `.js.map` and `.d.ts.map`) | Rebuilt | Recompiled backend output via `npm run build --workspace=services/backend`. |
| [phase4-5-support-center-assignment-authority.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/phase4-5-support-center-assignment-authority.test.mjs) | Created | Dedicated 12-test suite covering all required DB assignment authority, stale JWT rejection, orphaned/inactive/cross-org rejection, DB error fail-closed, and preserved org-wide / unpinned `DAIRY_ADMIN` cases. |
| [DDFARM_PHASE_4_5_FINAL_CENTER_ASSIGNMENT_FIX_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_4_5_FINAL_CENTER_ASSIGNMENT_FIX_REPORT.md) | Created | This final targeted fix and verification report. |

No changes were made to database migrations/schemas, routes, permissions, `centerScope.ts`, Rate Charts, Support SLA read-only analytics logic, shared workspace packages (`packages/*`), or Expo frontend (`apps/dfarm-customer-app/*`).

---

## 2. Schema & Convention Alignment

Inspected before editing:
- [002_organizations_and_centers.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/002_organizations_and_centers.sql): `dairy_centers` defines `id`, `organization_id`, and `status` (`NOT NULL DEFAULT 'ACTIVE'`, `CHECK (status IN ('ACTIVE', 'SUSPENDED', 'INACTIVE'))`), with no `deleted_at` or `is_deleted` column.
- [003_user_identity_foundation.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/003_user_identity_foundation.sql) & [full_schema.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/full_schema.sql): `user_center_assignments` defines `id`, `user_id`, `center_id`, `is_primary`, and `assigned_at` (with no `status`, `is_active`, `revoked_at`, or `deleted_at` columns; revocations delete rows).
- [centerScope.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/centerScope.ts): Gate 4.4.2 `resolveStaffCenterScope()` contract (`PRIMARY_DAIRY_ADMIN`/`DAIRY_OWNER` always org-wide eligible; `DAIRY_ADMIN` org-wide only when unpinned; center-scoped roles fail closed with `403 CENTER_ASSIGNMENT_REQUIRED` when active assignments are empty; stale session `centerId` fails closed with `403`).

---

## 3. Before / After Assignment-Resolution Behavior (`resolveStaffScopeInTx()`)

### Before
In [SupportHelpdeskService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/SupportHelpdeskService.ts), `resolveStaffScopeInTx()`:
1. Queried `user_center_assignments uca LEFT JOIN dairy_centers dc ON dc.id = uca.center_id WHERE uca.user_id = $1 AND (dc.id IS NULL OR UPPER(COALESCE(dc.status, 'ACTIVE')) = 'ACTIVE')` without validating `dc.organization_id`.
2. Caught any query error and fell back to `SELECT center_id FROM user_center_assignments WHERE user_id = $1`.
3. When `assignedSet.size === 0`, populated `assignedSet` from `actor.centerIds`.

### After
In [SupportHelpdeskService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/SupportHelpdeskService.ts#L310-L470):
1. Validates staff actor context (`actor.actorType === 'STAFF'`, non-empty `actor.userId`, non-farmer, non-platform).
2. Looks up the staff user row in `users` inside a `try/catch` that fails closed with `AppError('Unable to verify staff identity.', 503, 'STAFF_VERIFICATION_FAILED')` on database error, and enforces non-platform role, matching `organizationId`, and `ACTIVE` status when a user row is present.
3. Executes a single authoritative query with no unvalidated SQL fallback:
   ```sql
   SELECT uca.center_id
   FROM user_center_assignments uca
   INNER JOIN dairy_centers dc ON dc.id = uca.center_id
   WHERE uca.user_id = $1
     AND dc.organization_id = $2
     AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE';
   ```
4. Populates `assignedSet` strictly from the database query result.

---

## 4. Security Controls Implemented

### Stale JWT Center Claims (`actor.centerIds` & `actor.centerId`)
- Removed `if (assignedSet.size === 0 && Array.isArray(actor.centerIds))` completely. `actor.centerIds` never adds any ID to `assignedSet` and never grants access to any center.
- When the database assigns Center A and JWT `actor.centerIds` also includes Center B, `allowedCenterIds` contains only Center A; Center B requests fail closed (`403`).
- `actor.centerId` (`sessionCenterPin`) is treated solely as a requested session pin for non-always-org-wide roles (`!ALWAYS_DAIRY_WIDE_ROLES.has(effectiveRole)`): if `actor.centerId` does not match an active DB assignment in `assignedSet`, `resolveStaffScopeInTx()` throws `403 ForbiddenError`.
- For `DAIRY_ADMIN`, non-empty `actor.centerId` or `actor.centerIds` is also checked in `hasCenterPin` solely as a restriction so stale center claims cannot escalate an unassigned/revoked `DAIRY_ADMIN` into an unpinned org-wide session (`!isDairyWide && assignedSet.size === 0` throws `403 CENTER_ASSIGNMENT_REQUIRED`).

### Missing, Inactive, Orphaned & Cross-Organization Assignments
- **Missing / Revoked assignment (0 DB rows):** Center-scoped roles fail closed with `403 ForbiddenError('No active collection-center assignment found for this staff account.', 'CENTER_ASSIGNMENT_REQUIRED')`.
- **Orphaned / Deleted center:** `INNER JOIN dairy_centers dc ON dc.id = uca.center_id` rejects assignments with no existing `dairy_centers` row (`dc.id IS NULL` is never accepted).
- **Inactive / Suspended center:** `AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE'` rejects `'INACTIVE'`, `'SUSPENDED'`, and null/empty center statuses.
- **Cross-organization center:** `AND dc.organization_id = $2` rejects centers belonging to any other `organization_id`.

### Fail-Closed Database Error Handling
- Both the `users` verification query and the `user_center_assignments` `INNER JOIN` query wrap errors without falling back to an unvalidated query, without reading `actor.centerIds` / `actor.centerId`, and without returning `isDairyWide: true`.
- Database/schema errors (`42703`, `42P01`, `ECONNREFUSED`, etc.) are logged via `logger.error` using `sanitizePostgresLogMessage(err)` and throw a safe `AppError(..., 503, 'CENTER_ASSIGNMENT_VERIFICATION_FAILED' | 'STAFF_VERIFICATION_FAILED')` with zero raw SQL/table details exposed.

### Preservation of Deliberate Organization-Wide Rules
- `PRIMARY_DAIRY_ADMIN` and `DAIRY_OWNER` remain in `ALWAYS_DAIRY_WIDE_ROLES`, preserving org-wide eligibility (`isDairyWide: true`, subject to existing effective permission checks such as `helpdesk:manage` and `reports:dairy_read`) whether or not they have a `user_center_assignments` row.
- `DAIRY_ADMIN` remains in `UNPINNED_DAIRY_WIDE_ROLES` and retains org-wide access only when genuinely unpinned (`0` active DB assignments, no `actor.centerId`, and no `actor.centerIds` claim); pinned `DAIRY_ADMIN` remains strictly center-scoped.
- The `resolveStaffScopeInTx()` return shape (`{ userId, fullName, effectiveRole, isDairyWide, allowedCenterIds }`) and all existing consumers, Rate Charts isolation, and read-only Support SLA analytics remain unchanged.

---

## 5. Verification Results

### Testing Boundary Separation
- **In-Memory PostgreSQL (`pg-mem`) + Express / Service Tests:** All backend tests executed against compiled `services/backend/dist` using `pg-mem` (`REQUIRE_REAL_POSTGRES=0`). Test 6 (orphaned center) used an isolated `getStrictTenantDb` / `tx.query` proxy over the real `pg-mem` transaction to verify the SQL `INNER JOIN dairy_centers` predicate and emulate a non-cascaded orphan row, and Test 9 injected `42703`, `42P01`, and `ECONNREFUSED` errors on the assignment query to verify fail-closed `503` behavior.
- **Mocked-API Expo Tests:** Expo Jest tests use mocked REST responses.
- **Not Performed:** Live PostgreSQL / Supabase database execution was **not** performed in this offline workspace. Expo Web and Android exports were **not** rerun because this change touched only `services/backend/src/application/services/SupportHelpdeskService.ts` (plus its compiled `dist` and backend test suite), with zero modifications to `packages/*` or `apps/dfarm-customer-app/*`.

### Exact Commands & Observed Outputs

| Verification Step | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **1. Backend TypeScript Build** | `npm run build --workspace=services/backend` | **PASS (Exit 0)** | Compiled `services/backend/src` to `services/backend/dist` with `0` errors (`22s`). |
| **2. Targeted Assignment-Authority & Security Remediation Tests (`pg-mem`)** | `node --test tests/phase4-5-support-center-assignment-authority.test.mjs tests/phase4-5-security-remediation.test.mjs` (in `services/backend`) | **PASS (21/21 Tests, Exit 0)** | `phase4-5-support-center-assignment-authority.test.mjs`: `12/12` passed (`12.05s`). `phase4-5-security-remediation.test.mjs`: `9/9` passed (`13.64s`). |
| **3. Full Backend Regression Suite (`pg-mem`)** | `node --test` across all `23` files in `services/backend/tests/*.test.*` | **19/23 Files Passed (`139` passed, `3` failed, `13` cancelled, Exit 1)** | **All Support, Security Remediation, Auth, Advances, Bonus, Feed, Billing/Retail, OCR, and Unified Ops suites passed** — including `phase4-5-support-center-assignment-authority.test.mjs` (`12/12`), `phase4-5-security-remediation.test.mjs` (`9/9`), `support-071-helpdesk.test.mjs` (`7/7`), and `unified-dairy-operations.test.mjs` (`6/6`). The `4` failing files (`audit-problems-1-to-4.test.mjs`, `offline-sync-provisional-rfid-ledger.test.mjs` subtest 3, `phase4-4-2-center-isolation.test.mjs`, and `root-cause-fixes-regression.test.mjs` subtests 3 & 5) are pre-existing wall-clock shift-window suites that failed strictly because the local `Asia/Kolkata` clock during the run (`23:08 IST`) was outside the configured `05:00–12:00` / `16:00–23:00` shift hours (`resolveShiftInTimeZone(new Date(), 'Asia/Kolkata')` returned `null` / `409 SHIFT_CLOSED`). Zero failures were related to Support Helpdesk or `SupportHelpdeskService.ts`. |
| **4. Expo TypeScript Check** | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS (Exit 0)** | `tsc --noEmit` reported `0` errors. |
| **5. Expo Jest Suite (Mocked API)** | `npx jest --verbose` (in `apps/dfarm-customer-app`) | **PASS (13/13 Suites, 62/62 Tests, Exit 0, `18.23s`)** | All 13 suites and 62 tests passed (standard Jest worker force-exit notice from mocked timers, zero test failures). |
| **6. Expo Web & Android Exports** | Not rerun | **Skipped (No Frontend/Shared Impact)** | Zero files changed under `packages/*` or `apps/dfarm-customer-app/*` (`git status` confirmed changes are strictly scoped to `services/backend`). |

---

## 6. Remaining Limitations

1. **Live PostgreSQL / Supabase Verification:** All automated checks ran against `pg-mem` (`REQUIRE_REAL_POSTGRES=0`), not a live PostgreSQL / Supabase instance.
2. **Pre-Existing Wall-Clock Shift-Window Tests:** Four pre-existing non-support backend test files depend on the local `Asia/Kolkata` wall clock falling inside `05:00–12:00` or `16:00–23:00` IST (`resolveShiftInTimeZone(new Date(), 'Asia/Kolkata') !== null`) and fail when executed between `23:00` and `04:59` IST; they were left untouched per scope rules.
3. **Scope Boundary:** Other services outside `SupportHelpdeskService.ts` (such as `SupportHelpdeskService.updateTicketWorkflow` target-assignee center check or unrelated modules) were left untouched per the targeted fix scope.
