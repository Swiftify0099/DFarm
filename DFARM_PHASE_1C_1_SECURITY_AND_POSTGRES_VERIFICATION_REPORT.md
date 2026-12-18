# DFarm — Phase 1C.1: Migration 066 Security Audit & Real PostgreSQL Verification Report

**Date:** 2026-12-15  
**Repository:** `Swiftify0099/DFarm`  
**Worktree Path:** `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init`  
**Branch:** `feat/unified-dairy-operations-platform`  
**Observed HEAD SHA:** `f6f8e5c02a30603b5a93ce7dda1eb09f305c37e0` (`feat: add authentication, database migrations, and backend services for customer app`)  
**Expected Pre-Commit Base:** `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (verified direct parent of `HEAD`, `git merge-base --is-ancestor` exit `0`)  
**Deployment Readiness Verdict:** **BLOCKED — NOT DEPLOYABLE AS-IS** (Confirmed SQL privilege / RPC spoofing / direct-post bypass defects require a small forward-only follow-up patch, and all 20 Real PostgreSQL gates remain unexecuted due to `REAL_POSTGRES_UNAVAILABLE`).

---

## 1. Git Safety Preflight & State Verification

- **Repository Root & Branch:** `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init` on `feat/unified-dairy-operations-platform`.
- **HEAD Reconciliation:** `HEAD` moved forward from `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` to `f6f8e5c02a30603b5a93ce7dda1eb09f305c37e0` (`88 files` committed by the user containing the Phase 1A, 1B, and 1C changes and reports). `bb262a2e` is the immediate parent (`%P`) of `f6f8e5c0`.
- **Initial Working Tree Status:** Clean prior to creating this report.
- **Untouched Branches & Worktrees Verified:**
  - `main`: `cdcb3878e05e5d810179ad836545ab3c1f8b8a46`
  - `feat/dfarm-trilingual-localization`: `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1`
  - Sibling worktrees (`DFarm` at `f6faf199`, `dfarm_customer_mobile_app` at `6a3b890c`, `dfarm_trilingual_localization` at `37cfcdb4`) were left untouched.
- **Strict Constraints Upheld:** Migration `066` and migrations `001`–`065` were not modified; migration `067` was not started; no `git reset`, `clean`, `stash`, `checkout`, `commit`, `push`, or `rebase` occurred.

---

## 2. SECURITY DEFINER Audit of Migration 066

Inspected all **13** functions created or replaced in [supabase/migrations/066_advances_sp_sync_and_bill_reversal_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/066_advances_sp_sync_and_bill_reversal_hardening.sql) alongside session GUC behavior in [001_extensions_and_common.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/001_extensions_and_common.sql), [048_union_bank_reconciliation_idempotency_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/048_union_bank_reconciliation_idempotency_hardening.sql), and PostgREST exposure settings in [supabase/config.toml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/config.toml).

### 2.1 Function Privilege & Isolation Matrix

| Function Name | Security Mode | Owner | `search_path` | `PUBLIC` / `anon` Revoked? | Granted Roles | Caller Identity Bound (`auth.uid()`/session)? | Org & Center Isolation Enforced? |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `trigger_enforce_advance_recovery_immutability` | `INVOKER` | Invoking role | `pg_catalog, public` | Default `PUBLIC` (`TRIGGER` cannot be called via RPC/SQL) | N/A | Trigger only | Table RLS + row invariants |
| `_resolve_dairy_advance_actor` | `DEFINER` | `postgres` | `pg_catalog, public` | **YES** (`REVOKE ALL ... FROM PUBLIC`) | Internal only (`service_role`/`authenticated` not granted) | No (receives `p_actor_id`) | Org & role checked; passes if `current_app_org_id() IS NULL` and passes center if `user_center_assignments` has 0 rows |
| `request_customer_advance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** (`GRANT` does not revoke `PUBLIC`/`anon`) | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (`p_actor_id = p_customer_id` skips `_resolve_dairy_advance_actor`) | Org verified via customer/center; passes if `current_app_org_id() IS NULL`; allows `ACCOUNTANT` unlike `permissions.ts` |
| `approve_customer_advance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `reject_customer_advance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `disburse_customer_advance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `post_customer_advance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` (cross-tenant actor blocked if org matches `p_actor_id`) |
| `recover_customer_advance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `reverse_bill_advance_recoveries` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `reverse_manual_advance_recovery` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `post_customer_deduction` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `post_customer_opening_balance` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |
| `post_customer_adjustment` | `DEFINER` | `postgres` | `pg_catalog, public` | **NO** | `PUBLIC` (default), `authenticated`, `service_role` | **NO** (arbitrary `p_actor_id`) | Via `_resolve_dairy_advance_actor` |

### 2.2 Confirmed Security Defects & Cross-Tenant Risk Analysis

1. **Defect S1 (`CRITICAL`): Default `EXECUTE` on `PUBLIC` (and `anon`) Not Revoked on All 11 Exposed `SECURITY DEFINER` RPCs**
   - In PostgreSQL, newly created functions default to `GRANT EXECUTE ... TO PUBLIC`. Calling `GRANT EXECUTE ... TO authenticated, service_role;` in `066` leaves `PUBLIC` (and therefore `anon` and any unprivileged DB role) with `EXECUTE` privilege on `postgres`-owned `SECURITY DEFINER` procedures that bypass RLS.
   - Compounding factor: [supabase/config.toml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/config.toml#L12-L24) exposes `public` via Data API (`schemas = ["public", "graphql_public"]`, `auto_expose_new_tables` unset -> defaults to `true`).

2. **Defect S2 (`CRITICAL` / `HIGH`): Unbound `p_actor_id` + `current_app_org_id() = NULL` Under JWT Enables Cross-Tenant Impersonation**
   - Repo search confirmed neither frontend apps (`apps/*`) nor active backend routes (`AdvanceService.ts`) invoke these SQL RPCs via Supabase `authenticated` or `anon` JWTs (`AdvanceService.ts` runs backend-verified SQL transactions via `TenantDatabaseManager`, setting `app.current_organization_id`; only unmounted legacy `modules/ledger/ledger.service.ts` references them).
   - **However**, because `066` exposes the 11 `SECURITY DEFINER` functions to `authenticated` (and `PUBLIC`/`anon`) while accepting caller-supplied `p_actor_id` without binding it to `auth.uid()` or `current_user`:
     - When `request.jwt.claims` is set (PostgREST session), `public.current_app_org_id()` (`048:338-341`) explicitly returns `NULL`.
     - Inside `_resolve_dairy_advance_actor` (`066:663-664`) and `request_customer_advance` (`066:802-805`), `IF v_session_org IS NOT NULL AND v_session_org <> p_target_org_id` **does nothing when `v_session_org IS NULL`**.
     - Consequently, an `anon` or cross-tenant `authenticated` Supabase client invoking `/rest/v1/rpc/request_customer_advance`, `/rest/v1/rpc/approve_customer_advance`, or `/rest/v1/rpc/post_customer_advance` can pass **another tenant's** `p_customer_id`/`p_advance_id` and that tenant's active user/customer UUID as `p_actor_id` and execute mutations across tenant boundaries, completely bypassing RLS because the functions run as `SECURITY DEFINER` (`postgres`).

3. **Defect S3 (`MEDIUM`): Empty `user_center_assignments` Fails Open & `request_customer_advance` Allows `ACCOUNTANT`**
   - `_resolve_dairy_advance_actor` (`066:704`) only restricts center-scoped roles (`CENTER_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`) `IF EXISTS (SELECT 1 FROM public.user_center_assignments WHERE user_id = p_actor_id)`. A newly created or unassigned center-scoped user with 0 assignment rows passes across all centers in SQL instead of failing closed.
   - `request_customer_advance` (`066:819`) includes `'ACCOUNTANT'` in `p_allowed_roles`, whereas [permissions.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-types/src/permissions.ts#L593-L621) and `AdvanceService.ts` exclude `ACCOUNTANT` from `advances:request`.

4. **Smallest Safe Forward-Only SQL Correction Proposal (Do NOT Edit `066` In Place)**
   - In a small forward-only migration applied **before** production rollout (without modifying `066` checksums):
     1. Revoke all `PUBLIC`, `anon`, and `authenticated` `EXECUTE` privileges on all 11 operational `SECURITY DEFINER` functions (`REVOKE ALL ON FUNCTION ... FROM PUBLIC;` plus guarded `REVOKE ALL ON FUNCTION ... FROM anon, authenticated;`) and grant `EXECUTE` strictly `TO service_role` (matching DFarm's backend-only RPC architecture — no frontend PostgREST RPC callers exist). Also apply `REVOKE ALL ON FUNCTION public.trigger_enforce_advance_recovery_immutability() FROM PUBLIC;` for defense in depth.
     2. Update `_resolve_dairy_advance_actor` and `request_customer_advance` to **fail closed** when `current_user NOT IN ('postgres', 'service_role')` (or when `NULLIF(current_setting('request.jwt.claims', true), '') IS NOT NULL` unless invoking as `service_role`), and remove `'ACCOUNTANT'` from `request_customer_advance` plus fail closed for center-scoped roles lacking an explicit matching `user_center_assignments` row.

---

## 3. Direct Disbursement (`post_customer_advance`) & Maker-Checker (`disburse_customer_advance`)

### 3.1 `disburse_customer_advance` (`066:1082-1298`)
- **Can a caller disburse without an approved request?** **No.** Lines `1145-1150` require `v_advance.status = 'APPROVED'` (rejecting `PENDING_APPROVAL`, `REJECTED`, `WRITTEN_OFF`), and table constraints `chk_adv_disbursement_state` and `chk_adv_maker_checker` guarantee `approved_by IS NOT NULL`, `approved_at IS NOT NULL`, and maker-checker compliance (either distinct requester/approver or explicit `LENGTH(TRIM(maker_checker_override_reason)) >= 5`).
- **Authorized roles:** `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `ACCOUNTANT` (`066:1123`).
- **Idempotency:** Acquires `FOR UPDATE` on `customer_advances` first, checks `v_advance.status IN ('ACTIVE', 'FULLY_RECOVERED') AND v_advance.ledger_transaction_id IS NOT NULL`, then checks `(organization_id, idempotency_key)` on `ledger_transactions`.
  - *Minor defect noted:* If a caller supplies an explicit `p_idempotency_key` belonging to a **different** advance/ledger transaction while the target advance is still `APPROVED`, line `1157` returns that other transaction as an idempotent replay instead of raising `IDEMPOTENCY_CONFLICT` (whereas `AdvanceService.ts:774` properly throws `409 ConflictError`). Forward-only SQL patch should verify `v_existing_txn.reference_entity = 'CUSTOMER_ADVANCE' AND v_existing_txn.reference_id = p_advance_id`.

### 3.2 `post_customer_advance` (`066:1301-1521`) — **Confirmed Maker-Checker Bypass Defect**
- **Can a caller disburse without an approved request?** **Yes.** `post_customer_advance` inserts directly into `customer_advances` with `status = 'ACTIVE'`, `requested_by = NULL`, `requested_customer_id = NULL`, `approved_by = p_actor_id`, `disbursed_by = p_actor_id` (`066:1436-1450`), immediately posting ledger debit and treasury cashbook outflow.
- **Roles permitted by `066:1368`:** `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `ACCOUNTANT`.
- **Confirmed Policy Defect (S4 — `HIGH`):**
  1. Allowing `ACCOUNTANT` (who is explicitly blocked from `approve_customer_advance` in both `066` and `AdvanceService.ts`) plus `CENTER_MANAGER` / `DAIRY_ADMIN` to call `post_customer_advance` enables **unilateral advance approval and immediate cash disbursement**, completely bypassing two-step approval and maker-checker segregation.
  2. Because `post_customer_advance` leaves `requested_by = NULL` and `maker_checker_override_reason = NULL`, **no exception override reason is recorded or enforced** (`chk_adv_maker_checker` passes trivially when `requested_by IS NULL`).
  3. Default fallback `v_idempotency_key` (`'ADV-' || customer_id || '-' || date || '-' || amount`, `066:1375`) silently treats a same-day second advance of the same amount as a replay unless an explicit key is passed, and an explicit key colliding with a non-advance `ledger_transactions` row misses the `INNER JOIN customer_advances` (`066:1389`) and raises raw SQL `23505` instead of `IDEMPOTENCY_CONFLICT`.
- **Operational Impact & Forward-Only Remediation:** Active routes (`AdvanceService.ts` + `presentation/routes/ledger.routes.ts`) never call `post_customer_advance` (only unmounted legacy `modules/ledger/ledger.service.ts:400` calls it). Recommended smallest forward-only fix: add optional `p_maker_checker_override_reason TEXT DEFAULT NULL` to `post_customer_advance` (or restrict it strictly to `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER` with mandatory >= 5-char `maker_checker_override_reason` when `other_approvers > 0`, and **remove `ACCOUNTANT` / non-owners**), plus `REVOKE ALL ... FROM PUBLIC, anon, authenticated`.

---

## 4. Requester Integrity (`chk_adv_requester_exclusive`)

- Constraint (`066:415-417`): `CHECK (requested_by IS NULL OR requested_customer_id IS NULL)`.
- **Allows `(NULL, NULL)`?** **Yes.**
- **Historical & Workflow Verification:** Confirmed in [009_customer_ledger.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/009_customer_ledger.sql#L77-L93), [019_customer_accounting_and_double_entry_ledger.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/019_customer_accounting_and_double_entry_ledger.sql#L241-L251), and [062_advances_lifecycle_and_tenant_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/062_advances_lifecycle_and_tenant_hardening.sql#L75-L76):
  1. Pre-`062` `customer_advances` rows had neither `requested_by` nor `requested_customer_id`.
  2. Direct disbursements created by `post_customer_advance` (`019`/`047`/`066`) intentionally leave `requested_by = NULL` and `requested_customer_id = NULL`.
  3. Farmer-requested `PENDING_APPROVAL` advances created by pre-`066` `AdvanceService.ts` (`requesterUserId = actor.actorType === 'CUSTOMER' ? null : actor.userId`, before `requested_customer_id` existed) also legitimately have `(NULL, NULL)`.
- **Decision:** Keep `(NULL, NULL)` allowed on `chk_adv_requester_exclusive` as designed in `066` so historical `PENDING_APPROVAL` and direct-post records are never broken.

---

## 5. Real PostgreSQL Execution (`scripts/test-migration-066-pg.mjs`)

- **Host PostgreSQL Environment Audit (Fresh Check):**
  - Windows service `com.docker.service`: `Stopped` (`WIN32_EXIT_CODE: 1077`)
  - `docker info`: failed (`open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified`)
  - `docker desktop status`: failed (`Could not retrieve status. Is Docker Desktop running?`)
  - WSL distros (`wsl -l -v`): `* docker-desktop` (`Stopped`, version `2`)
  - Local PostgreSQL binaries (`psql`, `postgres`, `pg_ctl`, `initdb`, `C:\Program Files\PostgreSQL`): **Not installed**
  - TCP listeners (`5432`, `5433`, `54322`): **None**
  - `TEST_POSTGRES_URL`: **Unset**; `.env` contains only remote Supabase production/cloud URLs (prohibited for destructive test execution).
- **Command Executed:**
  ```powershell
  node scripts/test-migration-066-pg.mjs
  ```
  - **Observed Output:** `STATUS: REAL_POSTGRES_UNAVAILABLE — Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance.`
  - **Observed Exit Code:** `2`
- **Additional Harness Defect Identified During Static Audit (H1):**
  - In [scripts/test-migration-066-pg.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/test-migration-066-pg.mjs), RLS test gate #10 sets `app.current_org_id`, whereas `public.current_app_org_id()` (`048:343`) and `TenantDatabaseManager.ts:71` actually read **`app.current_organization_id`**. When run against live PostgreSQL, that GUC name mismatch will cause `validCtx` in gate #10 to return `0` instead of `1`; it must be updated to `app.current_organization_id` before executing the live 20-gate suite.

---

## 6. Schema Snapshot (`supabase/full_schema.sql`) & Deployment Workflow Analysis

- Verified `package.json`, `packages/database/src/{catalog.ts,runner.ts}`, [scripts/migrate.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/migrate.js), [MigrationRunner.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/MigrationRunner.ts), [TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts), `.github/` (none present), and [scripts/bundle-migrations.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/bundle-migrations.js).
- **Findings:**
  1. `supabase/full_schema.sql` (563,941 bytes, last modified `03-12-2026`) ends at `055_snf_formula_provenance_and_timestamps.sql` and has zero references in `package.json`, `scripts/migrate.js`, `@dfarm/database`, or backend provisioning.
  2. All supported bootstrap, tenant provisioning (`TenantDatabaseManager.provisionTenantDatabase` -> `MigrationRunner`), and CLI deployment flows (`npm run db:migrate -- --track=control-plane` / `--track=tenant --dairy-id=<uuid>`) run **individual track-scoped SQL files** governed by `@dfarm/database` (`CONTROL_PLANE_MIGRATIONS` and `TENANT_OPERATIONAL_MIGRATIONS`), with quarantine exclusions (`007_remove_dairy_admin_and_platform_hardening.sql`), PostgreSQL advisory locks, and SHA-256 checksum verification.
  3. Running `scripts/bundle-migrations.js` would combine Control Plane and Tenant Operational tracks into one monolithic SQL file (while missing `@dfarm/database`'s canonical quarantine list), making `full_schema.sql` unsuitable for split multi-tenant recovery or deployment.
- **Verdict:** **Individual track-filtered migrations are the ONLY supported deployment path.** Regenerating `supabase/full_schema.sql` is **NOT required** and is discouraged for operational use.

---

## 7. Final Regression Verification Results (Freshly Executed)

| Check / Command | Scope | Result | Exit Code |
| :--- | :--- | :--- | :--- |
| `npm run db:validate` | Canonical migration catalog (`65` entries: `64` active, `1` quarantined; `20` control-plane, `53` tenant-operational, `65` SQL files) | Passed | `0` |
| `npm run build --workspace=packages/shared-types` | TypeScript compilation | Passed | `0` |
| `npm run build --workspace=packages/shared-validation` | TypeScript compilation | Passed | `0` |
| `npm run build --workspace=packages/database` | TypeScript compilation | Passed | `0` |
| `npm run build --workspace=services/backend` | TypeScript compilation | Passed | `0` |
| `node --test` across all `16` backend `.test.mjs` files | `96` total tests across `18` suites (`pg-mem`) | **`88` pass, `3` fail, `5` cancelled** (see exact cause below) | `1` |
| Targeted Advances, Auth & Unified suites inside that run | `advances-066-lifecycle-reversal-auth.test.mjs` (`5/5`), `auth-role-policy-readiness.test.mjs` (`9/9`), `unified-dairy-operations.test.mjs` (`6/6`) | All `20` subtests passed (`0` failures in advances/auth/billing) | `0` (per-suite) |
| `node scripts/test-migration-066-pg.mjs` | Live 20-gate Real PostgreSQL harness (`TEST_POSTGRES_URL` unset) | **`REAL_POSTGRES_UNAVAILABLE`** | `2` |

### Exact Analysis of the 3 Non-Passing Suites in Full Run (`06:37–06:38 UTC` / `12:07–12:08 PM IST`)
All 3 failures / 5 parent-hook cancellations are **time-of-day wall-clock sensitivity in pre-existing collection-shift tests** during the afternoon closed window (`12:00–16:00 Asia/Kolkata`), completely unrelated to Migration `066`, advances, billing, or auth:
1. `audit-problems-1-to-4.test.mjs:100` (`before` hook -> `5` subtests cancelled): seeded `kiosk_shift_sessions` with `shift = null` at `12:07 PM IST`, violating `kiosk_shift_sessions_constraint_1`.
2. `offline-sync-provisional-rfid-ledger.test.mjs:463` (`11.3 & 11.5`): returned `409 SHIFT_CLOSED` (`"Evening shift opens at 16:00"`) instead of `201`.
3. `root-cause-fixes-regression.test.mjs:331` (`P3`) and `:581` (`P4G`): returned `shift: null` / `isCollectionOpen: false` (`"15 Dec 2026, 12:07:59 pm"`) where tests expected an active shift session from current wall-clock time.

---

## 8. Unresolved Defects & Required Actions Before Production Rollout

1. **Apply Small Forward-Only Security Hardening Migration (without modifying `066` in place):**
   - `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated;` + `GRANT EXECUTE ... TO service_role;` across all 11 RPC-callable `SECURITY DEFINER` functions from `066`.
   - Enforce `current_user IN ('postgres', 'service_role')` (and reject PostgREST `request.jwt.claims` callers with `v_session_org IS NULL`) inside `_resolve_dairy_advance_actor` and `request_customer_advance`.
   - Remove `'ACCOUNTANT'` from `request_customer_advance` allowed list, fail closed for center-scoped staff with zero `user_center_assignments` rows, restrict `post_customer_advance` to owner override with mandatory explicit reason (or deprecate/revoke), and tighten `IDEMPOTENCY_CONFLICT` target matching in `disburse_customer_advance`, `post_customer_advance`, and `recover_customer_advance`.
2. **Fix GUC Typo in PG Verification Harness:** Change `app.current_org_id` to `app.current_organization_id` in [scripts/test-migration-066-pg.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/test-migration-066-pg.mjs).
3. **Execute Live PostgreSQL Verification Gate:** Run `TEST_POSTGRES_URL=<disposable_pg_url> node scripts/test-migration-066-pg.mjs` once Docker Desktop / CI PostgreSQL is running and confirm all 20 gates pass before deploying `066` (plus the forward-only security patch) to staging/production.
