# DFarm — Phase 1C.2: Advances RPC Security Lockdown Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD:** `f6f8e5c02a30603b5a93ce7dda1eb09f305c37e0`  
**Direct Parent:** `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8`  
**Selected Phase Base Ancestor:** `d45ce0aafecfa88b30b54f015ecf1b021ab25064`  
**Migration Implemented:** `supabase/migrations/067_advances_security_rpc_lockdown.sql` (`TENANT_OPERATIONAL`)

---

## 1. Git Preflight & Final Repository State

- **Branch & Ancestor Checks:**
  - `git rev-parse HEAD` -> `f6f8e5c02a30603b5a93ce7dda1eb09f305c37e0`
  - `git merge-base --is-ancestor bb262a2edc3bb60cbfdc57f252ba00d94b3771f8 HEAD` -> exit `0`
  - `git merge-base --is-ancestor d45ce0aafecfa88b30b54f015ecf1b021ab25064 HEAD` -> exit `0`
- **Sibling Branches & Worktrees Preserved Untouched:**
  - `main` (`cdcb3878`) — untouched.
  - `feat/dfarm-trilingual-localization` (`37cfcdb4`, worktree `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_trilingual_localization`) — untouched.
  - `dfarm_customer_mobile_app` (`6a3b890c`) and `stabilization/dfarm-two-app-stability` (`f6faf199`) — untouched.
- **Immutability of Prior Migrations & Scope Guardrails:**
  - `git diff --name-only supabase/migrations` returned empty (`001`–`066` were **never** modified in place).
  - Future migrations `068`–`070` were **not** created in this phase.
  - Zero `git commit`, `git push`, `git reset`, `git clean`, `git stash`, `git merge`, or `git rebase` operations were executed.
- **Files Created / Modified in Working Tree:**
  - `?? supabase/migrations/067_advances_security_rpc_lockdown.sql` — forward-only Phase 1C.2 security lockdown migration.
  - `?? DFARM_PHASE_1C_2_ADVANCES_SECURITY_LOCKDOWN_REPORT.md` — this verification report.
  - `?? DFARM_PHASE_1C_1_SECURITY_AND_POSTGRES_VERIFICATION_REPORT.md` — pre-existing untracked report preserved.
  - `M packages/database/src/catalog.ts` (+ tracked build outputs `packages/database/dist/catalog.{d.ts.map,js,js.map}`) — registered `067_advances_security_rpc_lockdown.sql` as `TENANT_OPERATIONAL`.
  - `M services/backend/src/application/services/AdvanceService.ts` (+ tracked build outputs `services/backend/dist/application/services/AdvanceService.{d.ts.map,js,js.map}`) — fail-closed active center assignment check and strict `IDEMPOTENCY_CONFLICT` alignment.
  - `M services/backend/src/infrastructure/database/PostgresPool.ts` (+ tracked build outputs `services/backend/dist/infrastructure/database/PostgresPool.{d.ts.map,js,js.map}`) — added `'067_advances_security_rpc_lockdown.sql'` to `testMigrationFiles`.
  - `M services/backend/src/infrastructure/database/TenantDatabaseManager.ts` (+ tracked build outputs `services/backend/dist/infrastructure/database/TenantDatabaseManager.{d.ts.map,js,js.map}`) — added `'067_advances_security_rpc_lockdown.sql'` to `testMigrationFiles`.
  - `M scripts/test-migration-066-pg.mjs` — corrected `app.current_org_id` -> `app.current_organization_id`, audited all 20 PG gates, and added Phase 1C.2 ACL, PostgREST/JWT, missing tenant context, unassigned center, `ACCOUNTANT` denial, direct-post restriction, and idempotency collision gates.
  - `M services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs` — added Test #6 covering Phase 1C.2 static SQL lockdown + live API checks on `pg-mem`.

---

## 2. Independent Caller Verification (Active Backend / Frontend / Packages)

Repo-wide search before locking down RPC ACLs confirmed:
- Zero callers in `apps/*`, `packages/*`, or active `services/backend/src/{application,presentation,infrastructure}/` invoke `.rpc(...)` or any of the 11 operational PostgreSQL advance/ledger procedures.
- Only the unmounted legacy file `services/backend/src/modules/ledger/ledger.service.ts` references legacy `019` SQL procedure calls, and `services/backend/src/presentation/routes/index.ts` does **not** mount `modules/ledger/ledger.routes.ts`.
- Active backend traffic routes through `AdvanceService.ts` and `TenantDatabaseManager.ts`, executing parameterized SQL queries directly inside tenant-scoped transactions (`app.current_organization_id`).

Consequently, revoking `EXECUTE` from `PUBLIC`, `anon`, `authenticated`, and `service_role` breaks zero active application paths.

---

## 3. Exact SQL Privilege Changes & All 11 Operational RPC ACLs (+ Helper & Trigger)

Migration `067_advances_security_rpc_lockdown.sql` issues:
1. Unconditional `REVOKE ALL ON FUNCTION <exact_signature> FROM PUBLIC;` for all 12 `SECURITY DEFINER` procedures (internal helper + 11 operational RPCs).
2. A guarded `DO $$ ... END $$;` block iterating `ARRAY['anon', 'authenticated', 'service_role']` and executing `REVOKE ALL ON FUNCTION <exact_signature> FROM %I` whenever each role exists in `pg_roles`.
3. Zero `GRANT EXECUTE` statements anywhere in `067`.
4. All 6 functions defined/replaced in `067` are explicitly set `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, and `OWNER TO postgres`. The remaining 6 unchanged `066` procedures retain `SECURITY DEFINER`, `OWNER TO postgres`, and `SET search_path = pg_catalog, public` from `066`, while their external `EXECUTE` ACLs are revoked in `067`.

### Complete Function ACL Matrix

| # | Category | Exact Function Signature (`public`) | Security Mode | Owner | `search_path` | `PUBLIC` | `anon` | `authenticated` | `service_role` | Target State (`has_function_privilege`) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Helper | `_resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT)` | `SECURITY DEFINER` | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 2 | Operational RPC #1 | `request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE, VARCHAR, INT)` | `SECURITY DEFINER` | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 3 | Operational RPC #2 | `approve_customer_advance(UUID, UUID, NUMERIC, TEXT)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 4 | Operational RPC #3 | `reject_customer_advance(UUID, UUID, TEXT)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 5 | Operational RPC #4 | `disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR)` | `SECURITY DEFINER` | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 6 | Operational RPC #5 | `post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR, TEXT)` | `SECURITY DEFINER` | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` (legacy 10-arg dropped) |
| 7 | Operational RPC #6 | `recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT, VARCHAR, UUID, VARCHAR)` | `SECURITY DEFINER` | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 8 | Operational RPC #7 | `reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 9 | Operational RPC #8 | `reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 10 | Operational RPC #9 | `post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 11 | Operational RPC #10 | `post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 12 | Operational RPC #11 | `post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR)` | `SECURITY DEFINER` (`066`) | `postgres` | `pg_catalog, public` | Revoked | Revoked | Revoked | Revoked | `false` for all external roles |
| 13 | Trigger Function | `trigger_enforce_advance_recovery_immutability()` (`RETURNS TRIGGER`) | `SECURITY INVOKER` (`066`) | `postgres` | Inherited/trigger context | Unchanged | Unchanged | Unchanged | Unchanged | Trigger-only (not callable via RPC) |

*Verification Note:* Static ACL revocation statements across all 12 `SECURITY DEFINER` signatures passed (`advances-066-lifecycle-reversal-auth.test.mjs` Test #6); live PostgreSQL `has_function_privilege(...)` verification in `scripts/test-migration-066-pg.mjs` could not execute because disposable PostgreSQL is unavailable in this environment (Section 9).

---

## 4. Actor Identity Binding & Tenant Isolation

- **No `CURRENT_USER` Misuse:** Neither `_resolve_dairy_advance_actor` nor `request_customer_advance` relies on `CURRENT_USER` inside `SECURITY DEFINER` (which switches to function owner `postgres`). Static check in Test #6 verifies zero `\bCURRENT_USER\b` usage in `067` SQL code.
- **PostgREST / JWT Context Rejection (`42501`):**
  - Checks `pg_catalog.LOWER(COALESCE(pg_catalog.session_user, '')) = 'authenticator'` -> raises `FORBIDDEN_POSTGREST_SESSION`.
  - Checks `request.jwt.claims`, `request.jwt.claim.sub`, and `request.jwt.claim.role` -> if any is non-empty, raises `FORBIDDEN_POSTGREST_RPC_DISABLED`.
- **Server-Side Actor Binding (`app.current_actor_id`):**
  - Requires `p_actor_id IS NOT NULL` (`FORBIDDEN_ACTOR_REQUIRED`).
  - When `app.current_actor_id` is set in session/transaction context, validates UUID syntax (`FORBIDDEN_INVALID_ACTOR_CONTEXT`) and rejects mismatches (`FORBIDDEN_ACTOR_IDENTITY_MISMATCH`).
- **Fail-Closed Tenant Context (`app.current_organization_id`):**
  - Resolves `v_session_org := public.current_app_org_id()` (which reads `app.current_organization_id` and returns `NULL` when `request.jwt.claims` is set).
  - If `v_session_org IS NULL`, fails closed with `FORBIDDEN_MISSING_TENANT_CONTEXT` (`42501`).
  - If `v_session_org <> p_target_org_id` (or `v_center.organization_id`), fails closed with `FORBIDDEN_SESSION_TENANT_MISMATCH` (`42501`).
  - Validates `organizations.status = 'ACTIVE'`, `users.status = 'ACTIVE'`, non-platform role (`SUPER_ADMIN`, `PLATFORM_OPERATOR` -> `FORBIDDEN_PLATFORM_ROLE`), and authoritative role precedence `COALESCE(NULLIF(UPPER(TRIM(COALESCE(user_role, ''))), ''), UPPER(TRIM(COALESCE(role, ''))))`.
- **Active `AdvanceService.ts` Path Preserved:**
  - `AdvanceService.ts` runs inside `TenantDatabaseManager.ts` transactions that set `app.current_organization_id`, and all existing Phase 1C lifecycle, billing cancellation, and auth integration tests pass (`21/21`).

---

## 5. Direct-Post Policy (`post_customer_advance`)

- Dropped unsafe legacy 10-argument signature `public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR)`.
- Replaced with hardened 11-argument signature adding `p_maker_checker_override_reason TEXT DEFAULT NULL` (`SECURITY DEFINER`, `OWNER TO postgres`, external ACLs revoked).
- **Strict Owner-Only Policy:** Calls `_resolve_dairy_advance_actor(..., ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'], 'perform exceptional direct owner advance disbursement')`, strictly blocking `ACCOUNTANT`, `CENTER_MANAGER`, `DAIRY_ADMIN`, `SUPERVISOR`, `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`, `SUPER_ADMIN`, and `PLATFORM_OPERATOR`.
- **Mandatory Auditable Override Reason:** Rejects `NULL`, empty, or `< 5` character reasons with `MAKER_CHECKER_OVERRIDE_REASON_REQUIRED` (`22023`), never synthesizing a default string, and logs `CUSTOMER_ADVANCE_DIRECT_OWNER_DISBURSED` with `makerCheckerOverrideReason` in `audit_logs`.
- Preserves the standard `request -> approve -> disburse` workflow for day-to-day operations.

---

## 6. Center Assignment Fail-Closed Verification & `ACCOUNTANT` Request Removal

- **Database Layer (`_resolve_dairy_advance_actor` in `067` lines 129–147):**
  - Dairy-wide roles remain `('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT')`.
  - Center-scoped roles (`SUPERVISOR`, `CENTER_MANAGER`, `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`) require `p_target_center_id IS NOT NULL` (`FORBIDDEN_CENTER_REQUIRED`) and an explicit matching row in:
    ```sql
    FROM public.user_center_assignments uca
    JOIN public.dairy_centers dc ON dc.id = uca.center_id
    WHERE uca.user_id = p_actor_id
      AND uca.center_id = p_target_center_id
      AND dc.organization_id = p_target_org_id
      AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE'
    ```
  - Missing or zero center assignments fail closed with `FORBIDDEN_CROSS_CENTER_ACTOR` (`42501`), eliminating 066's empty-assignment fail-open defect.
- **Backend Service Layer (`AdvanceService.ts` lines 221–240):**
  - `assertStaffActorInTx` joins `user_center_assignments` with active `dairy_centers` (`dc.organization_id = $2 AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE'`) and throws `403 ForbiddenError` whenever a tenant `users` row lacks an active assignment for `targetCenterId`.
  - Verified at runtime on `pg-mem` in Test #6C (`advances-066-lifecycle-reversal-auth.test.mjs`): an unassigned `SUPERVISOR` (0 rows in `user_center_assignments`) receives HTTP `403`.
- **`ACCOUNTANT` Removed from `request_customer_advance`:**
  - `067` line 275 narrows staff requester roles to `ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR', 'COLLECTION_OPERATOR']` (while preserving farmer self-requests when `p_actor_id = p_customer_id`).
  - Matches `AdvanceService.ts` (`ADVANCE_STAFF_REQUEST_ROLES`) and `packages/shared-types/src/permissions.ts` (`ACCOUNTANT` holds `advances:read`, `advances:disburse`, `advances:recover`, not `advances:request`).
  - Verified at runtime on `pg-mem` in Test #6B: `ACCOUNTANT` request receives HTTP `403`.

---

## 7. Idempotency Conflict Hardening Results

| Operation | Database (`067`) Guard | Service (`AdvanceService.ts`) Guard | Verified Behavior |
|---|---|---|---|
| `disburse_customer_advance` / `disburseAdvance` | Queries `ledger_transactions` by `(organization_id, idempotency_key)` **before** early replay return; rejects mismatching `transaction_type`/`reference_entity`/`reference_id`, mismatched explicit replay key on `v_orig_txn`, or `dairy_cash_bank_entries` `'CASH-OUT-ADV-' \|\| v_idempotency_key` collision with `IDEMPOTENCY_CONFLICT` (`23505`). | Checks `ledger_transactions` key conflict before `ACTIVE`/`FULLY_RECOVERED` replay and compares explicit `input.idempotencyKey` against `origTxnRes.rows[0].idempotency_key`, throwing `409 ConflictError(..., 'IDEMPOTENCY_CONFLICT')`. | Tested in `advances-066` Test #6D (`409` on cross-advance key reuse and mismatched explicit key) and `scripts/test-migration-066-pg.mjs`. |
| `post_customer_advance` | Replaces inner join with `LEFT JOIN customer_advances` across **all** `ledger_transactions`, raising `IDEMPOTENCY_CONFLICT` (`23505`) if the key belongs to any non-advance txn or mismatches `customer_id`/`center_id`/`amount`, plus `dairy_cash_bank_entries` collision check. | Not exposed/called by active `AdvanceService`. | Covered by `067` SQL and `scripts/test-migration-066-pg.mjs` Gate 20 (`999.00` collision with `pg-tierb-1` -> `IDEMPOTENCY_CONFLICT`). |
| `recover_customer_advance` / `recoverAdvanceInTransaction` | Validates `advance_id`, `amount`, `recovery_mode`, and `reference_bill_id` match on `customer_advance_recoveries` replay (`IDEMPOTENCY_CONFLICT`), plus `'LEDGER-ADV-REC-'` and `'CASH-IN-ADV-REC-'` collision checks before posting. | Validates `prev.advance_id`, `prev.amount`, `prev.recovery_mode`, and `prev.reference_bill_id` on `existingRec` replay, throwing `409 ConflictError(..., 'IDEMPOTENCY_CONFLICT')` on mismatch. | Tested in `advances-066` Test #6D (valid replay `200`, different amount `409`, different advance `409`) and `scripts/test-migration-066-pg.mjs`. |

---

## 8. PG Harness GUC Correction, Audit, and Migration Numbering

- **GUC Correction (`scripts/test-migration-066-pg.mjs`):**
  - Replaced all occurrences of incorrect `app.current_org_id` with canonical `app.current_organization_id`, verified against `public.current_app_org_id()` (`048_union_bank_reconciliation_idempotency_hardening.sql`) and `TenantDatabaseManager.ts`.
  - Test #6A asserts `pgScript.includes('app.current_org_id') === false` and `pgScript.includes('app.current_organization_id') === true`.
- **Full 20-Gate & Security Harness Audit (`scripts/test-migration-066-pg.mjs`):**
  - Applies track through `067` cleanly and also verifies historical `001..065` -> `066` -> `067` upgrade + backfill + orphan rejection (`ORPHAN_ADVANCES`).
  - Added `anon` role in `ensureSupabaseAuxRoles`.
  - Wrapped operational SP calls in `withTenantSession` (`app.current_organization_id`).
  - Updated `post_customer_advance` to 11 args and `recover_customer_advance` to exact named parameters (`p_advance_id`, `p_actor_id`, `p_recovery_amount`, `p_idempotency_key`, `p_notes`, `p_recovery_mode`, `p_reference_bill_id`, `p_reference_number`).
  - Added `has_function_privilege` checks across all 12 `SECURITY DEFINER` procs (`public`, `anon`, `authenticated`, `service_role`, `dfarm_rls_verify`), `SET LOCAL ROLE authenticated` check, missing-tenant check, JWT check, unassigned supervisor check, `ACCOUNTANT` request rejection, direct-post blocks, and disburse/recover `IDEMPOTENCY_CONFLICT` assertions.
- **Canonical Catalog & Test Runner Registration:**
  - `packages/database/src/catalog.ts` (`MigrationTarget.TENANT_OPERATIONAL`, version `'067'`).
  - `services/backend/src/infrastructure/database/PostgresPool.ts` and `TenantDatabaseManager.ts` (`testMigrationFiles`).
- **Renumbered Planned Future Migrations (NOT created in this phase):**
  - `068` — Retail Milk Sales & Bulk Dispatch hardening/design
  - `069` — Annual Bonus & Incentives hardening/design
  - `070` — Dairy Support Helpdesk hardening/design

---

## 9. Real PostgreSQL Test Results

- `node --check scripts/test-migration-066-pg.mjs` -> **PASS** (exit `0`).
- `node scripts/test-migration-066-pg.mjs` -> **`STATUS: REAL_POSTGRES_UNAVAILABLE`** (exit `2`: `Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance`).
- Environment check (`Get-Service *postgres*,*docker*`): `com.docker.service` is `Stopped`; no local PostgreSQL service is installed; `TEST_POSTGRES_URL` is unset; remote production Supabase URLs are excluded by policy.
- **Honest Verification Status:** The 20+ gate PostgreSQL test suite in `scripts/test-migration-066-pg.mjs` has **not yet been executed against a live PostgreSQL engine**. Production deployment of `066`/`067` remains blocked on running this harness against a disposable PostgreSQL instance.

---

## 10. All Build, Catalog Validation, and Test Exit Codes

| Command | Result Summary | Exit Code |
|---|---|---|
| `npm run db:validate` | `PASSED` (`totalEntries: 66`, `activeEntries: 65`, `quarantinedEntries: 1`, `controlPlaneCount: 20`, `tenantOperationalCount: 54`, `diskSqlFilesChecked: 66`; `SHARED` entries count toward both tracks) | `0` |
| `npm run build --workspace=packages/shared-types` | Clean `tsc` build | `0` |
| `npm run build --workspace=packages/shared-validation` | Clean `tsc` build | `0` |
| `npm run build --workspace=packages/database` | Clean `tsc` build | `0` |
| `npm run build --workspace=services/backend` | Clean `tsc` build | `0` |
| `node --check scripts/test-migration-066-pg.mjs` | Valid ESM syntax | `0` |
| `node scripts/test-migration-066-pg.mjs` | `STATUS: REAL_POSTGRES_UNAVAILABLE` (no disposable PG) | `2` |
| `node --test services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs services/backend/tests/auth-role-policy-readiness.test.mjs services/backend/tests/unified-dairy-operations.test.mjs` | `21 tests, 3 suites, 21 pass, 0 fail, 0 cancelled, 0 skipped` (`advances-066`: `6/6`; `auth-role-policy`: `9/9`; `unified-dairy`: `6/6`) | `0` |
| `npm test --workspace=services/backend` | Fails with `Missing script: "test"` (`services/backend/package.json` only defines `build`, `lint`, `start`) | `1` |
| `node --test <all 16 files in services/backend/tests/*.test.mjs>` | `97 tests, 18 suites, 89 pass, 3 fail, 5 cancelled, 0 skipped` (run at `~12:40 PM IST`; 13/16 files passed completely, 3 pre-existing time-sensitive collection shift-window files failed) | `1` |

### Separate Accounting of Pre-Existing Time-Sensitive Collection Shift Failures

During closed collection hours (`12:00–15:59 Asia/Kolkata`, where automatic schedule returns `shift: null`, `"Evening shift opens at 16:00"`), three untouched pre-existing test files fail without any relation to advances or `067`:
1. `services/backend/tests/audit-problems-1-to-4.test.mjs` — `before` hook fails on `check constraint "kiosk_shift_sessions_constraint_1" is violated by some row`, causing its `5` subtests to be marked `cancelledByParent` (`cancelled 5`).
2. `services/backend/tests/offline-sync-provisional-rfid-ledger.test.mjs` — subtest `3` (`11.3 & 11.5: Dairy Milk Debit RFID...`) receives HTTP `409` (`SHIFT_CLOSED`, `"Evening shift opens at 16:00"`) instead of `201`.
3. `services/backend/tests/root-cause-fixes-regression.test.mjs` — subtest `3` throws `TypeError: Cannot read properties of null (reading '0')` inside `seedKioskSession` (`:50:68`), and subtest `5` fails asserting `schedule.isCollectionOpen` is `true` at `12:40:41 pm` (`shift: null`, `isCollectionOpen: false`).

---

## 11. Remaining Blockers

1. **Mandatory Live PostgreSQL Execution:** Execute `TEST_POSTGRES_URL=<disposable_pg_url> node scripts/test-migration-066-pg.mjs` once a disposable local/CI PostgreSQL instance or Docker Desktop is available, and confirm exit `0` across all 20+ Phase 1C/1C.2 gates before deploying `066`–`067` or starting Phase 2 (`068` Retail/Bulk).
2. **Pre-Existing Time-Sensitive Collection Tests:** Three pre-existing shift-window tests remain wall-clock dependent (`12:00–15:59 IST` and `23:00–04:59 IST` closed gaps) and were deliberately left unmodified in this phase.
