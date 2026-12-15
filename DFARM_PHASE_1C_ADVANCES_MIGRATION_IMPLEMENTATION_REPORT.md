# DFarm — Phase 1C: Customer Advances Migration 066 Implementation Report

**Date:** 2026-12-15  
**Repository:** `Swiftify0099/DFarm`  
**Worktree Path:** `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init`  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD SHA:** `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8`  
**Selected Base Ancestor:** `d45ce0aafecfa88b30b54f015ecf1b021ab25064` (verified via `git merge-base --is-ancestor`, exit `0`)

---

## 1. Git Preflight and Final Git State

- **Active Branch / HEAD:** `feat/unified-dairy-operations-platform` at `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (unchanged before and after Phase 1C).
- **Protected / Sibling Branches Verified Untouched:**
  - `main`: `cdcb3878e05e5d810179ad836545ab3c1f8b8a46`
  - `feat/dfarm-trilingual-localization`: `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1`
- **Other Repository Worktrees Preserved:**
  - `C:/Users/panka/OneDrive/Desktop/DFarm` (`f6faf199`)
  - `dfarm_customer_mobile_app` (`6a3b890c`)
  - `dfarm_trilingual_localization` (`37cfcdb4`)
- **Pre-existing Working-Tree Work Preserved:** All prior modified files (Phase 1A auth/regression code across `packages/*` and `services/backend/*`) and prior untracked files (`DFARM_PHASE_1A_REGRESSION_AND_AUTH_READINESS_REPORT.md`, `DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md`, `DFARM_PHASE_1B_DESIGN_CORRECTIONS_REPORT.md`, `services/backend/tests/auth-role-policy-readiness.test.mjs`) were preserved without reset, clean, stash, checkout, commit, or merge.
- **Migration Sequence Verification:** Confirmed prior to authoring that `supabase/migrations/066_*` did not exist and `065_dairy_support_helpdesk_and_bill_reversals.sql` was the latest canonical migration in `packages/database/src/catalog.ts`.

---

## 2. Files Added and Modified in Phase 1C (with Reasons)

### Added Files (Phase 1C)
1. [supabase/migrations/066_advances_sp_sync_and_bill_reversal_hardening.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/066_advances_sp_sync_and_bill_reversal_hardening.sql) — Forward-only migration `066` hardening `customer_advances`, `customer_advance_recoveries`, Tier B monetary precision, ledger constraints, composite organization FKs, RLS policies, and synchronized PL/pgSQL procedures.
2. [services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs) — Automated end-to-end backend tests covering pending/approved `0.00` balance invariant, role/center/platform isolation, maker-checker override reason requirement, partial and full bill cancellation reversals, manual recovery reversals, and concurrent over-recovery prevention.
3. [scripts/test-migration-066-pg.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/test-migration-066-pg.mjs) — Standalone 20-gate Real PostgreSQL verification script targeting an explicit disposable `TEST_POSTGRES_URL` (strictly refusing remote Supabase DB URLs).
4. [DFARM_PHASE_1C_ADVANCES_MIGRATION_IMPLEMENTATION_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1C_ADVANCES_MIGRATION_IMPLEMENTATION_REPORT.md) — This implementation & verification report.

### Modified Files (Phase 1C)
1. [packages/database/src/catalog.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts) (plus rebuilt `packages/database/dist/*`) — Registered `066_advances_sp_sync_and_bill_reversal_hardening.sql` as `MigrationTarget.TENANT_OPERATIONAL`.
2. [packages/shared-types/src/enums.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-types/src/enums.ts) and [packages/shared-types/src/operations.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-types/src/operations.ts) (plus rebuilt `dist/*`) — Added `LedgerTransactionType.ADVANCE_RECOVERY_REVERSAL_DEBIT`, advance audit fields (`requestedCustomerId`, `makerCheckerOverrideReason`, `disbursementReceiptNumber`, `writtenOff*`), and `AdvanceRecoveryRecordDTO` reversal fields (`status`, `reversedAt`, `reversedBy`, `reversalReason`, `reversalIdempotencyKey`, `reversalLedgerTransactionId`, `reversalCashLedgerEntryId`).
3. [packages/shared-validation/src/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-validation/src/index.ts) (plus rebuilt `dist/*`) — Added optional `makerCheckerOverrideReason` (min 5 chars) to `AdvanceApproveSchema` and added `AdvanceRecoveryReverseSchema`.
4. [services/backend/src/application/services/AdvanceService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AdvanceService.ts) (plus rebuilt `dist/*`) — Enforced strict advance role sets and center restrictions, blocked `SUPER_ADMIN`/`PLATFORM_OPERATOR` and removed `SUPER_ADMIN` from `isOwner`, set `outstanding_amount = 0.00` on `PENDING_APPROVAL` and `APPROVED`, enforced explicit `makerCheckerOverrideReason` (>= 5 chars, never auto-synthesized), populated `requested_customer_id` and unique `disbursement_receipt_number`, hardened recovery tenant/idempotency/bill checks, and implemented `reverseBillAdvanceRecoveriesInTransaction` and `reverseManualAdvanceRecovery`.
5. [services/backend/src/presentation/routes/ledger.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/ledger.routes.ts) — Tightened advance routes: blocked `SUPER_ADMIN`/`PLATFORM_OPERATOR` in `resolveAdvanceOrgId`, removed `'billing:manage'` permission bypasses on `/approve`, `/reject`, `/disburse`, `/recover` (blocking `ACCOUNTANT` from approval and enforcing strict `advances:*` permissions), added center scoping (`resolveAdvanceCenterScope`), and mounted `POST /advances/recoveries/:recoveryId/reverse`.
6. [services/backend/src/presentation/routes/bills.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/bills.routes.ts) — Replaced ad-hoc org resolution with `resolveBillOrgId` blocking `SUPER_ADMIN` and `PLATFORM_OPERATOR` (`403`), removed `ensureAuthorizedSuperAdminInTenantDb` import and call on `/generate`, eliminated hardcoded fallback UUID `'00000000-0000-0000-0000-000000000011'` when auto-recovering advances on `/generate`, and wired `advanceService.reverseBillAdvanceRecoveriesInTransaction` atomically inside `POST /:billId/cancel`.
7. [services/backend/src/infrastructure/database/PostgresPool.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts) and [services/backend/src/infrastructure/database/TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts) — Added `'066_advances_sp_sync_and_bill_reversal_hardening.sql'` to `testMigrationFiles` for automated `pg-mem` test execution.

> Note: `modules/ledger/ledger.routes.ts` remains unmounted, no frontend UI files were modified, and `supabase/full_schema.sql` (which ends at migration `055`) was left untouched per Section 6 (`npm run db:validate` and `npm run db:migrate` operate directly on individual SQL files via `@dfarm/database`).

---

## 3. Migration 066 Schema Changes

Applied in `supabase/migrations/066_advances_sp_sync_and_bill_reversal_hardening.sql`:

### A. Pre-flight Safety & Backfill
- Backfills `customer_advances.organization_id` from `dairy_centers.organization_id` and historical `customer_advances.ledger_transaction_id` from `ledger_transactions` where `reference_entity = 'CUSTOMER_ADVANCE'`.
- Pre-flight `DO $$` diagnostics fail fast with explicit errors if:
  - dependent SQL views/materialized views reference widened Tier B columns (`MIGRATION_066_DEPENDENT_VIEW`);
  - orphan `customer_advances` rows still have `organization_id IS NULL` (`MIGRATION_066_ORPHAN_ADVANCES`);
  - cross-tenant FK mismatches exist in `customer_advances` or `customer_advance_recoveries` (`MIGRATION_066_CROSS_TENANT_ADVANCES` / `MIGRATION_066_CROSS_TENANT_RECOVERIES`);
  - historical recovery math is corrupted (`MIGRATION_066_INVALID_ADVANCE_BALANCES`);
  - any prior self-approved advance lacks a >= 5-char `maker_checker_override_reason` (`MIGRATION_066_UNAUDITED_SELF_APPROVAL` — never fabricates a fake default reason);
  - duplicate `advance_number` exists within an organization (`MIGRATION_066_DUPLICATE_ADVANCE_NUMBER`).
- Normalizes undisbursed `PENDING_APPROVAL`/`APPROVED`/`REJECTED` rows (`outstanding_amount = 0.00`) without altering valid `ACTIVE` or `FULLY_RECOVERED` historical balances, generates missing `advance_number` / `disbursement_receipt_number`, and enforces `customer_advances.organization_id NOT NULL`.

### B. `customer_advances` Hardening
- Ensures columns: `requested_customer_id`, `maker_checker_override_reason`, `disbursement_receipt_number`, `ledger_transaction_id`, `written_off_by`, `written_off_at`, `write_off_reason`, plus nullable `disbursed_by` / `disbursed_at`.
- Constraints (`chk_*`):
  - `chk_advance_status`: `('PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'REJECTED', 'FULLY_RECOVERED', 'WRITTEN_OFF')`
  - `chk_advance_recovery_type`: `('MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS', 'MANUAL')`
  - `chk_advance_principal`: `principal_amount > 0.00`
  - `chk_adv_positive_requested`: `requested_amount IS NULL OR requested_amount > 0.00`
  - `chk_adv_approved_amount`: requires positive `approved_amount` once beyond `PENDING_APPROVAL`/`REJECTED`
  - `chk_advance_recovery_bounds`: `0.00 <= total_recovered_amount <= principal_amount`
  - `chk_adv_recovery_accounting`: enforces `total_recovered_amount = 0.00 AND outstanding_amount = 0.00` for `PENDING_APPROVAL`/`APPROVED`/`REJECTED`; `total_recovered_amount + outstanding_amount = principal_amount` for `ACTIVE` (`outstanding > 0`) and `FULLY_RECOVERED` (`outstanding = 0`); `outstanding_amount = 0.00` for `WRITTEN_OFF`.
  - `chk_adv_disbursement_state`: forbids disbursement fields before disbursement and requires `disbursed_by`, `disbursed_at`, `disbursement_receipt_number` once `ACTIVE`/`FULLY_RECOVERED`.
  - `chk_adv_rejected_reason`: requires `rejected_by`, `rejected_at`, and >= 3 chars reason when `REJECTED`.
  - `chk_adv_maker_checker`: blocks `approved_by = requested_by` unless `LENGTH(TRIM(COALESCE(maker_checker_override_reason, ''))) >= 5`.
  - `chk_adv_disbursement_channel`: `('CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE')`.
  - `chk_adv_requester_exclusive`: `requested_by IS NULL OR requested_customer_id IS NULL`.
- Indexes & trigger: `uidx_customer_advances_org_idem`, `uidx_customer_advances_org_number`, `uidx_customer_advances_org_receipt`, `idx_customer_advances_center_status`, `idx_customer_advances_cust_status`, and `trg_set_customer_advances_updated_at`.

### C. `customer_advance_recoveries` & `ledger_transactions` Hardening
- Added reversal columns on `customer_advance_recoveries`: `status` (`DEFAULT 'POSTED'`), `reversed_at`, `reversed_by`, `reversal_reason`, `reversal_idempotency_key`, `reversal_ledger_transaction_id`, `reversal_cash_ledger_entry_id`.
- Constraints & indexes: `chk_adv_rec_status` (`('POSTED', 'REVERSED')`), `chk_adv_rec_reversal_state` (enforcing NULL reversal metadata while `POSTED` and mandatory `reversed_at`, `reversed_by`, >= 3 char `reversal_reason` when `REVERSED`), `uidx_adv_rec_org_rev_idem`, `uidx_adv_rec_active_bill_adv` (unique active `BILL_DEDUCTION` per org/bill/advance), `idx_adv_rec_bill_status`.
- Trigger `trg_adv_recovery_immutable` (`trigger_enforce_advance_recovery_immutability`): blocks `DELETE`, blocks any update once `REVERSED`, allows only `POSTED -> REVERSED` transition, and prevents mutation of immutable attributes (`id`, `advance_id`, `organization_id`, `center_id`, `customer_id`, `amount`, `recovery_mode`, `reference_bill_id`, `reference_number`, `ledger_transaction_id`, `cash_ledger_entry_id`, `idempotency_key`, `recovered_by`, `recovered_at`, `created_at`).
- Extended `chk_ledger_txn_type` on `ledger_transactions` to include `'ADVANCE_RECOVERY_REVERSAL_DEBIT'`.

---

## 4. Synchronized Stored-Procedure Signatures and Behavior

All functions execute with `SECURITY DEFINER`, `SET search_path = pg_catalog, public`, `OWNER TO postgres`, and explicit `GRANT EXECUTE ... TO authenticated, service_role` (except `_resolve_dairy_advance_actor`, which revokes `PUBLIC` execute):

1. `public._resolve_dairy_advance_actor(p_actor_id UUID, p_target_org_id UUID, p_target_center_id UUID, p_allowed_roles TEXT[], p_action_label TEXT)` — Validates non-null `current_app_org_id()` session match, `ACTIVE` target organization, `ACTIVE` actor in `users`, authoritative role via `COALESCE(NULLIF(UPPER(TRIM(COALESCE(v_actor.user_role, ''))), ''), UPPER(TRIM(COALESCE(v_actor.role, ''))))`, hard rejection of `SUPER_ADMIN`/`PLATFORM_OPERATOR`, same-organization membership, allowed role set check, and center restriction via `user_center_assignments`.
2. `public.request_customer_advance(p_customer_id UUID, p_center_id UUID, p_actor_id UUID, p_amount NUMERIC(12,2), p_reason TEXT, p_recovery_type VARCHAR(30) DEFAULT 'MONTHLY_BILL_DEDUCTION', p_advance_date DATE DEFAULT CURRENT_DATE, p_idempotency_key VARCHAR(128) DEFAULT NULL, p_installment_count INT DEFAULT NULL)` — Supports dairy staff (`requested_by`) and self-service active farmers (`requested_customer_id`), inserts `PENDING_APPROVAL` with `outstanding_amount = 0.00`.
3. `public.approve_customer_advance(p_advance_id UUID, p_actor_id UUID, p_approved_amount NUMERIC(12,2) DEFAULT NULL, p_maker_checker_override_reason TEXT DEFAULT NULL)` — Enforces approval roles (`PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`), blocks non-owner self-approval when other approvers exist, mandates >= 5-char explicit override reason on any self-approval exception, sets `APPROVED` with `outstanding_amount = 0.00`.
4. `public.reject_customer_advance(p_advance_id UUID, p_actor_id UUID, p_rejection_reason TEXT)` — Enforces approval roles, requires >= 3-char reason, transitions `PENDING_APPROVAL`/`APPROVED` -> `REJECTED` with `outstanding_amount = 0.00`.
5. `public.disburse_customer_advance(p_advance_id UUID, p_actor_id UUID, p_disbursement_channel VARCHAR(30) DEFAULT 'CASH', p_disbursement_reference VARCHAR(120) DEFAULT NULL, p_advance_date DATE DEFAULT NULL, p_idempotency_key VARCHAR(128) DEFAULT NULL)` — Enforces disbursement roles (`PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `ACCOUNTANT`), debits customer ledger & records cash/bank `OUTFLOW`, transitions `APPROVED` -> `ACTIVE`, sets `outstanding_amount = approved_amount`, and issues unique `disbursement_receipt_number`.
6. `public.post_customer_advance(p_customer_id UUID, p_center_id UUID, p_actor_id UUID, p_amount NUMERIC(12,2), p_reason TEXT, p_recovery_type VARCHAR(30) DEFAULT 'MONTHLY_BILL_DEDUCTION', p_idempotency_key VARCHAR(128) DEFAULT NULL, p_advance_date DATE DEFAULT CURRENT_DATE, p_disbursement_channel VARCHAR(30) DEFAULT 'CASH', p_disbursement_reference VARCHAR(120) DEFAULT NULL)` — Direct atomic disbursement restricted to disbursement roles with organization scoping and normalized `balanceAfter` + `disbursementReceiptNumber` response fields.
7. `public.recover_customer_advance(p_advance_id UUID, p_actor_id UUID, p_recovery_amount NUMERIC(12,2), p_idempotency_key VARCHAR(128) DEFAULT NULL, p_notes TEXT DEFAULT NULL, p_recovery_mode VARCHAR(30) DEFAULT 'MANUAL_CASH', p_reference_bill_id UUID DEFAULT NULL, p_reference_number VARCHAR(120) DEFAULT NULL)` — Locks advance row `FOR UPDATE`, validates `BILL_DEDUCTION` non-cancelled bill existence, prevents over-recovery, credits ledger & cashbook on `MANUAL_CASH`/`MANUAL_ONLINE`, records `customer_advance_recoveries`.
8. `public.reverse_bill_advance_recoveries(p_bill_id UUID, p_actor_id UUID, p_reason TEXT, p_idempotency_key VARCHAR(128) DEFAULT NULL)` — Requires `monthly_bills.bill_status = 'CANCELLED'`, locks eligible `POSTED` `BILL_DEDUCTION` recoveries and linked advances deterministically (`ORDER BY id ASC FOR UPDATE`), flips recoveries `POSTED -> REVERSED`, restores advance recovered/outstanding/status once, and writes `audit_logs` idempotently.
9. `public.reverse_manual_advance_recovery(p_recovery_id UUID, p_actor_id UUID, p_reason TEXT, p_idempotency_key VARCHAR(128))` — Restricted to `MANUAL_CASH`/`MANUAL_ONLINE`, locks recovery and advance `FOR UPDATE`, inserts compensating `ADVANCE_RECOVERY_REVERSAL_DEBIT` ledger transaction + double entries + `ADVANCE_RECOVERY_REVERSAL` `OUTFLOW` treasury entry, transitions recovery `POSTED -> REVERSED`, restores advance balance/status, and preserves idempotency.
10. Tier-B & actor-validation parity updates for existing `019` procedures: `public.post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR)`, `public.post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR)`, and `public.post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR)`.

---

## 5. Role Matrix and Tenant Authorization Rules

Authoritative staff role precedence (both SQL and `AdvanceService` TX checks):  
`COALESCE(NULLIF(UPPER(TRIM(user_role)), ''), UPPER(TRIM(role)))`

| Operation / Endpoint | Allowed Roles | Explicitly Blocked Roles | Tenant & Center Constraints |
| :--- | :--- | :--- | :--- |
| View Advances (`GET /advances`, `/:id`) | `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`, `ACCOUNTANT`, `FARMER_CUSTOMER` (own only) | `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `INVENTORY_MANAGER`, other farmers | Org isolation + center scope for non-dairy-wide roles |
| Advances Report (`GET /advances/report`) | `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`, `ACCOUNTANT` (`advances:read`/`reports:dairy_read`) | `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `FARMER_CUSTOMER`, `COLLECTION_OPERATOR` | Org isolation + center filter enforcement |
| Request Advance (`POST /advances/request`) | `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`, `FARMER_CUSTOMER` (self only) | `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `ACCOUNTANT`, `INVENTORY_MANAGER`, cross-farmer | Active customer + same org + center scope |
| Approve / Reject (`POST /approve`, `/reject`) | `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR` | `ACCOUNTANT` (`billing:manage` bypass removed), `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`, `FARMER_CUSTOMER`, `SUPER_ADMIN`, `PLATFORM_OPERATOR` | Active user + same org + center scope; explicit >= 5-char override reason on owner self-approval |
| Disburse / Recover / Manual Reverse (`POST /disburse`, `/recover`, `/recoveries/:recoveryId/reverse`) | `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `ACCOUNTANT` | `SUPERVISOR`, `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`, `FARMER_CUSTOMER`, `SUPER_ADMIN`, `PLATFORM_OPERATOR` | Active user + same org + center scope (`CENTER_MANAGER` center-bound) |
| Bill Generate / Cancel (`POST /bills/generate`, `/:billId/cancel`) | `PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `ACCOUNTANT` (`billing:manage`) | `SUPER_ADMIN`, `PLATFORM_OPERATOR` (`ensureAuthorizedSuperAdminInTenantDb` removed), other roles | Strict isolated dairy tenant org resolution |

---

## 6. Monetary Precision Changes (Tier B Only)

- Widened to `NUMERIC(12,2)` across table columns and PL/pgSQL signatures/locals (`v_new_recovered`, `v_new_outstanding`, `v_final_amount`, `v_prev_balance`, `v_new_balance`, etc.):
  - `customer_advances`: `principal_amount`, `total_recovered_amount`, `outstanding_amount`, `requested_amount`, `approved_amount`
  - `customer_advance_recoveries`: `amount` (aligned)
  - `customer_deductions`: `amount`
  - `customer_adjustments`: `amount`
  - `ledger_transactions`: `amount`
  - `ledger_entries`: `amount`
- Tier A collection weights/volumes/rates remain unchanged; Tier C bulk/treasury precision remains deferred to Phase `067`.

---

## 7. RLS and Composite Foreign-Key Verification

- Dropped conflicting `010` policies (`rls_advances_select`, `rls_advances_modify`) on `customer_advances`.
- Enabled and standardized strict tenant-session RLS (`tenant_session_customer_advances`, `tenant_session_customer_advance_recoveries`) bound to `organization_id = public.current_app_org_id()` (`WITH CHECK` included) plus `service_role_*` policy parity matching existing repo conventions.
- Added idempotent `UNIQUE (organization_id, id)` parent keys on `dairy_centers`, `customers`, `ledger_transactions`, `customer_advances`, `monthly_bills`, and `dairy_cash_bank_entries` inside `DO $$`, and enforced composite `MATCH SIMPLE` `ON DELETE RESTRICT` foreign keys on both `customer_advances` (`fk_advances_org_customer`, `fk_advances_org_center`, `fk_advances_org_req_customer`, `fk_advances_org_ledger_txn`) and `customer_advance_recoveries` (`fk_adv_rec_org_advance`, `fk_adv_rec_org_center`, `fk_adv_rec_org_customer`, `fk_adv_rec_bill`, `fk_adv_rec_org_bill`, `fk_adv_rec_org_ledger_txn`, `fk_adv_rec_cash_entry`, `fk_adv_rec_org_cash_entry`, `fk_adv_rec_org_rev_ledger_txn`, `fk_adv_rec_org_rev_cash_entry`).
- Kept user relationships nullable/separate from cross-plane Control Plane FKs in accordance with `users.organization_id` nullable design (`051`).

---

## 8. Reversal Accounting Explanation

- **`BILL_DEDUCTION` Reversal (Atomic Bill Cancellation):** Because bill-cycle recovery only amortized the advance balance (`total_recovered_amount`/`outstanding_amount`) without issuing an extra ledger debit or cash inflow at recovery time, cancelling a `monthly_bills` row transitions linked `POSTED` `BILL_DEDUCTION` recoveries to `REVERSED`, decreases `total_recovered_amount`, increases `outstanding_amount`, restores `FULLY_RECOVERED` -> `ACTIVE` when `outstanding > 0`, logs `ADVANCE_BILL_RECOVERY_REVERSED`, and inserts zero synthetic cashbook/ledger entries. Repeated cancellations find zero remaining `POSTED` rows and return `isIdempotentReplay: true` cleanly.
- **`MANUAL_CASH` / `MANUAL_ONLINE` Reversal (`POST /api/v1/ledger/advances/recoveries/:recoveryId/reverse` & `reverse_manual_advance_recovery`):** Preserves the original `ADVANCE_RECOVERY_CREDIT` and cash inflow records untouched while appending a compensating `'ADVANCE_RECOVERY_REVERSAL_DEBIT'` ledger transaction (`direction = 'DEBIT'`), balanced double-entry lines (`CUSTOMER_PAYABLE DEBIT`, `CASH_BANK CREDIT`), and an `'ADVANCE_RECOVERY_REVERSAL'` `'OUTFLOW'` entry in `dairy_cash_bank_entries`, linking both compensating IDs onto the `REVERSED` recovery row and restoring the advance balance and status.

---

## 9. Real PostgreSQL Test Gate

- **PostgreSQL Environment Audit:**
  - `com.docker.service`: `STOPPED` (`WIN32_EXIT_CODE: 1077`); WSL `docker-desktop`: `Stopped`; no local `postgres`/`psql` installation or listening ports (`5432`, `5433`, `54322`); `TEST_POSTGRES_URL` unset.
  - Remote `.env` Supabase hosts were intentionally ignored per strict safety policy.
- **Result:** `REAL_POSTGRES_UNAVAILABLE` — Live PostgreSQL execution of the 20 Section 7 checks could **NOT** be executed in this workspace. `scripts/test-migration-066-pg.mjs` implements all 20 Real PostgreSQL gates (clean `001`–`066`, rerun/checksum mismatch, legacy backfill, orphan failure, constraints, duplicate prevention, maker-checker, role & `user_role` precedence, cross-tenant/cross-center failures, non-`BYPASSRLS` RLS isolation, `service_role` parity, composite FKs, 2-client concurrent over-recovery lock, bill partial/full cancellation reversals, manual cash/online reversal, idempotency, immutability triggers, and Tier B numeric precision), passed `node --check` (`exit 0`), and failed closed on dry-run execution with `exit 2` (`STATUS: REAL_POSTGRES_UNAVAILABLE`).

---

## 10. Build, Catalog Validation, and Test Results (with Exact Exit Codes)

| Check / Command | Scope | Result | Exit Code |
| :--- | :--- | :--- | :--- |
| `npm run build --workspace=packages/shared-types` | Shared enums & DTOs | Passed | `0` |
| `npm run build --workspace=packages/shared-validation` | Shared Zod schemas | Passed | `0` |
| `npm run build --workspace=packages/database` | Migration catalog & runner | Passed | `0` |
| `npm run db:validate` | 65 catalog entries (`64` active, `1` quarantined; `20` control-plane, `53` tenant-operational, `65` SQL files) | Passed | `0` |
| `npm run build --workspace=services/backend` | Complete backend TypeScript build | Passed | `0` |
| `node --test services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs services/backend/tests/unified-dairy-operations.test.mjs services/backend/tests/auth-role-policy-readiness.test.mjs` | 3 targeted suites (`20` tests) on `pg-mem` | `20` pass, `0` fail | `0` |
| Full backend suite (`16` `.test.mjs` files in `services/backend/tests/`) | All `16` files / `18` suites on `pg-mem` | `96` pass, `0` fail, `0` skipped | `0` |
| `node --check scripts/test-migration-066-pg.mjs` | Real-PG harness syntax check | Passed | `0` |
| `node scripts/test-migration-066-pg.mjs` | Live PG availability check (`TEST_POSTGRES_URL` unset) | `REAL_POSTGRES_UNAVAILABLE` (fail-closed) | `2` |

> **Honest Scope Caveat:** All passing runtime test suites executed against the `pg-mem` in-memory test harness (`PostgresPool.ts` / `TenantDatabaseManager.ts`), which strips PL/pgSQL `CREATE FUNCTION`, `DO $$`, triggers, and PostgreSQL RLS policies. Runtime enforcement of PL/pgSQL procedures, immutability triggers, RLS policies, and composite FKs inside migration `066` remains unverified against a live PostgreSQL engine until `TEST_POSTGRES_URL` is provided in CI/local Docker.

---

## 11. Unresolved Blockers / Remaining Actions

1. **Execute Live PostgreSQL Gate:** Run `TEST_POSTGRES_URL=<disposable_pg_url> node scripts/test-migration-066-pg.mjs` in CI or once local Docker/PostgreSQL is available before deploying `066` to staging/production.
2. **Next Phases Out of Scope:** Migrations `067` (Bulk Tanker Settlement / Retail Sales), `068` (Annual Bonus), `069` (Support Helpdesk), and unrelated `modules/*` / UI work were not started in Phase 1C.

---

## 12. Non-Negotiable Safety Confirmations

- Confirmed via `git diff --name-only supabase/migrations`: **migrations `001`–`065` were NOT edited.**
- Confirmed via `Get-ChildItem supabase/migrations`: **migrations `067`–`069` were NOT created or modified.**
- Confirmed via `git rev-parse main` (`cdcb3878e05e5d810179ad836545ab3c1f8b8a46`) and `git rev-parse feat/dfarm-trilingual-localization` (`37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1`): **neither branch was touched.**
- Confirmed via `git rev-parse HEAD` (`bb262a2edc3bb60cbfdc57f252ba00d94b3771f8`) and command history: **no `git commit`, `git push`, `git reset`, `git clean`, `git stash`, `git merge`, or `git rebase` occurred.**
