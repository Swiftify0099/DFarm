# DFarm — Phase 1B: Database Audit & Migration Design Report (AUDIT ONLY)

> **Scope Guard:** This document is strictly an audit and migration design deliverable for Phase 1B. Zero SQL migration files, catalog entries, application source files, shared packages, or lockfiles were created or modified during Phase 1B.

---

## 1. Git Preflight and Exact Repository State

| Property | Verified Value |
| --- | --- |
| **Repository** | `Swiftify0099/DFarm` |
| **Repository Root (Active Worktree)** | `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init` |
| **Current Branch** | `feat/unified-dairy-operations-platform` |
| **Current `HEAD` SHA** | `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` |
| **Selected Base Commit** | `d45ce0aafecfa88b30b54f015ecf1b021ab25064` |
| **Ancestor Verification** | `git merge-base --is-ancestor d45ce0aafecfa88b30b54f015ecf1b021ab25064 HEAD` exited `0` (preserved) |
| **`main` Branch SHA** | `cdcb3878e05e5d810179ad836545ab3c1f8b8a46` (untouched) |
| **`feat/dfarm-trilingual-localization` SHA** | `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1` (untouched) |

### Recent Commit History & Reflog
- `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (`2026-12-14 22:09:23 +0530`, author & committer: `samuDattawadkar <samruddhi.dattawadkar75@gmai.com>`): `feat: initialize collection app drivers, customer app features, dairy admin UI, and shared packages` (`159 files changed, 20315 insertions(+), 406 deletions(-)`, including Phase 0 services/routes/UI and `supabase/migrations/062`–`065`).
- `d45ce0aafecfa88b30b54f015ecf1b021ab25064` (`2026-12-14 19:30:59 +0530` commit / checked out `20:03:04 +0530`): `feat: implement collection app workspace components, hardware context, and backend sync APIs` (`123 files changed, 6227 insertions(+), 1520 deletions(-)`).
- `275ca7cb` (`2026-12-14 12:27:06 +0530`): `feat: initialize dfarm-collection-app and shared backend packages`.

### Worktree Inventory & Working-Tree Status

| Worktree Path | Branch | HEAD SHA | Status |
| --- | --- | --- | --- |
| `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init` | `feat/unified-dairy-operations-platform` | `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` | **Dirty (Phase 1A work only):** 10 modified backend `.ts` files, 31 modified `services/backend/dist/*` compiled artifacts, and 2 untracked files (`DFARM_PHASE_1A_REGRESSION_AND_AUTH_READINESS_REPORT.md`, `services/backend/tests/auth-role-policy-readiness.test.mjs`). Preserved intact; zero edits during Phase 1B. |
| `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_trilingual_localization` | `feat/dfarm-trilingual-localization` | `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1` | **Dirty (untouched):** **199** entries in `git status --short --untracked-files=all` (**72** modified tracked files, **127** untracked paths). Not touched. |
| `C:/Users/panka/OneDrive/Desktop/DFarm` | `stabilization/dfarm-two-app-stability` | `f6faf199c4f47c9ebf0d237c4b3cdd495de02170` | **Clean** (`git status --short` empty). Not touched. |
| `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_mobile_app` | `dfarm_customer_mobile_app` | `6a3b890c619eced44c8f0b2242222737783aff7a` | **Clean** (`git status --short` empty). Not touched. |

---

## 2. Reconciliation of the Phase 1A Commit-History Contradiction

The Phase 1A report contained two statements that read ambiguously without distinguishing **who** performed the commit:
1. Section 2/10 noted that the initial **100 modified tracked files and 59 untracked paths** (159 total) present at session start (`d45ce0aa`, observed `22:08:45 +0530`) were committed as `bb262a2e`.
2. Section 10 also stated *"no commits, pushes, or destructive Git commands were performed"*.

**Verified Explanation from `git reflog` and `git log --format="%H %ai %an <%ae> | %ci %cn <%ce> | %s"`:**
- At `2026-12-14 22:09:23 +0530` (while Phase 1A read-only preflight inspection was underway), the **repository owner (`samuDattawadkar <samruddhi.dattawadkar75@gmai.com>`) committed those exact 159 working-tree paths externally** into `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (`159 files changed, 20315 insertions(+), 406 deletions(-)`).
- The **AI coding agent performed zero `git commit`, `git push`, `git reset`, `git stash`, or `git clean` operations**. Phase 1A changes remained uncommitted on top of `bb262a2e`, and no user work was discarded or overwritten.

---

## 3. Existing Migration Inventory and Catalog Findings

### 3.1 Catalog Structure & File Sequence
Inspected `packages/database/src/catalog.ts`, `packages/database/src/runner.ts`, `scripts/migrate.js`, and `supabase/migrations/*.sql`:
- **On-Disk SQL Files (`supabase/migrations/`):** **64** `.sql` files, ranging from `001_extensions_and_common.sql` through `065_dairy_support_helpdesk_and_bill_reversals.sql`.
- **Skipped Numbers in Sequence:** `030` and `036` do not exist on disk or in `MIGRATION_MANIFEST`.
- **Duplicate Numeric Prefix (`031`):**
  - `031_remove_dairy_admin_7507495615.sql` — registered with `version: '031_quarantine'`, `target: MigrationTarget.MANUAL_REVIEW_REQUIRED` (quarantined destructive user deletion stub).
  - `031_dairy_database_mappings.sql` — registered with `version: '031'`, `target: MigrationTarget.CONTROL_PLANE` (active).
- **Track Registration (`packages/database/src/catalog.ts`):**
  - `totalEntries: 64`, `activeEntries: 63`, `quarantinedEntries: 1`.
  - `CONTROL_PLANE` + `SHARED`: **20** active entries (`001`–`003`, `028`, `029`, `031` active, `032`, `033`, `035`, `037`, `038`, `040`, `043`, `044`, `050`, `051`, `052`, `053`, `058`, `061`).
  - `TENANT_OPERATIONAL` + `SHARED`: **52** active entries (`001`–`027`, `034`, `035`, `037`, `039`, `041`, `042`, `045`–`049`, `051`, `053`–`065`).
- **Ordering & Checksum Integrity (`packages/database/src/runner.ts`):**
  - `validateMigrationCatalog` requires `NNN_name.sql` filenames, strictly monotonic active numeric prefixes, zero unregistered/missing files, and exact `CONTROL_PLANE_MIGRATIONS` / `TENANT_OPERATIONAL_MIGRATIONS` track equality.
  - `executeMigrationTrackCore` acquires a session-affine PostgreSQL `pg_advisory_lock`, wraps each SQL script in `BEGIN`/`COMMIT`/`ROLLBACK`, computes SHA-256 checksums into `schema_migrations`, syncs `supabase_migrations.schema_migrations` via savepoints, and **throws on checksum mismatch** if an already-applied migration is modified in place.
  - **Next Available Sequence:** `065` is currently the highest migration on disk and in `MIGRATION_MANIFEST`; therefore all new migrations **must begin at `066`**.
- **Snapshot Drift:** `supabase/full_schema.sql` (`LastWriteTime: 03-12-2026`) ends at `055_snf_formula_provenance_and_timestamps.sql` and does not reflect `056`–`065`.

### 3.2 RLS, Tenant Isolation, Triggers, Constraints & Precision Findings
- **Dual RLS Patterns:**
  - Early migrations (`001`, `010`, `020`) use Supabase JWT extractors (`public.current_org_id()`, `public.current_user_role()`, `public.current_customer_id()`) plus explicit `service_role_*` policies.
  - Modern direct-tenant migrations (`048`, `059`, `060`, `062`–`065`) define `tenant_session_<table_name> FOR ALL TO PUBLIC USING (organization_id = public.current_app_org_id()) WITH CHECK (organization_id = public.current_app_org_id())`. In `TenantDatabaseManager.wrapPgPool()`, `withTransaction()` executes `SELECT set_config('app.current_organization_id', $1, true);` (transaction-local).
  - **RLS Gaps Observed:**
    1. Migrations `054`–`057` created tables (`dairy_milk_sales`, `dairy_sales_rate_configs`, `dairy_sales_ledger_journals`, `dairy_sales_ledger_entries`, `customer_offline_reconciliations`, `rfid_card_audit_logs`, `feed_cash_bank_ledger`, `feed_supplier_payments`, `feed_customer_repayments`) **without `ENABLE ROW LEVEL SECURITY` or any policies**.
    2. `062`–`065` enabled RLS with `tenant_session_*` policies but **omitted `service_role_*` policies** and (`062`) failed to drop legacy `010` policies (`rls_advances_select`, `rls_advances_modify`) on `customer_advances`. Because Postgres ORs permissive policies for the same command/role, leftover `010` policies weaken policy hygiene and create mixed semantics.
- **Test Harness (`pg-mem`) vs Real PostgreSQL Blind Spot:**
  - Both `PostgresPool.ts` (`lines 435-455`) and `TenantDatabaseManager.ts` (`lines 1887-1922`) strip `CREATE FUNCTION`, `DO $$ ... $$`, `CREATE TRIGGER`, `ENABLE ROW LEVEL SECURITY`, `CREATE POLICY`, `GRANT`/`REVOKE`, and swallow errors during `pg-mem` initialization.
  - There are **zero real-PostgreSQL migration execution tests** in `services/backend/tests/` (`npm run db:validate` validates filename/catalog consistency only).
  - Consequently, migrations `062`–`065` currently define **zero `CREATE TRIGGER` statements** (none have `trigger_set_updated_at()` on `updated_at`), **zero new PL/pgSQL functions**, and have never been tested against live PostgreSQL triggers (`019` `trg_ledger_transactions_immutable`, `020` `trg_enforce_finalized_bill_immutability`, `trg_enforce_finalized_period_immutability`) or `CHECK` constraints (`019` `chk_entry_account_type`).
- **Numeric Precision Inventory:**
  - Milk quantities: `008` `milk_collections.net_weight` is `NUMERIC(6,2)`; `054`/`063`/`064` use `NUMERIC(10,3)` (retail liters) and `NUMERIC(12,3)` (bulk dispatch & annual bonus liters).
  - Quality (FAT/SNF/CLR): `008` uses `NUMERIC(3,1)`; `054`/`063` use `NUMERIC(5,2)`/`NUMERIC(6,2)`; `064` mixes `NUMERIC(4,2)` (`min_avg_fat`/`min_avg_snf`) with `NUMERIC(5,2)` (`avg_fat`/`avg_snf`).
  - Money & balances: `009`/`019` use `NUMERIC(10,2)` for `ledger_transactions.amount`, `ledger_entries.amount`, `customer_advances.principal_amount`/`total_recovered_amount`/`outstanding_amount`, while `customer_ledger_accounts.current_balance`, `062` (`requested_amount`/`approved_amount`/`recoveries`), `063` (`retail_milk_sales`), `064` (`allocations`), and `065` (`monthly_bills`) use `NUMERIC(12,2)`, and `063` (`bulk_milk_dispatches`/`bulk_dispatch_settlements`) + `064` (`annual_bonus_schemes.total_*`) use `NUMERIC(14,2)`.
  - Service math uses `roundHalfUp` (`@dfarm/shared-types`) and BigInt/integer paise in billing (`bills.routes.ts`), with **no floating-point `REAL`/`DOUBLE PRECISION` money columns** in schema. However, **`ledger_transactions.amount` and `ledger_entries.amount` remain `NUMERIC(10,2)`** (max `99,999,999.99`), narrower than `NUMERIC(12,2)` / `NUMERIC(14,2)` columns on `062`–`064` that post into the ledger.

---

## 4. Existing Schema & Function Coverage by Domain

| Domain | Existing Migrations | Existing Tables / Columns / Functions | Active Application Code & Endpoints |
| --- | --- | --- | --- |
| **A. Customer Advances** | `009`, `010`, `019`, `047`, `062`, `063` (`dairy_cash_bank_entries`) | Tables: `customer_advances` (`009` + `019` + `062`), `customer_advance_recoveries` (`062`), `customer_ledger_accounts`, `ledger_transactions`, `ledger_entries`, `audit_logs`.<br>Functions (`019`/`047`): `post_customer_advance`, `request_customer_advance`, `approve_customer_advance`, `reject_customer_advance`, `recover_customer_advance`.<br>Trigger: `trg_ledger_transactions_immutable`. | **Active Path:** `AdvanceService.ts` + `presentation/routes/ledger.routes.ts` (`/api/v1/ledger/advances*`) + `presentation/routes/bills.routes.ts` (`POST /bills/generate` auto-deduction via `recoverAdvanceInTransaction`).<br>**Unmounted Legacy Path:** `modules/ledger/ledger.service.ts` calls the `019`/`047` SPs (not mounted in `app.ts` / `routes/index.ts`). |
| **B. Retail Milk Sales & Bulk Dispatch** | `054` (RFID Debit Sales), `063` | `054`: `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, `dairy_sales_ledger_entries`, `rfid_cards.card_purpose`.<br>`063`: `dairy_cash_bank_entries`, `retail_milk_sales`, `retail_milk_sale_returns`, `bulk_milk_buyers`, `bulk_milk_dispatches`, `bulk_dispatch_settlements`. | `DairyMilkSaleService.ts` (`/api/v1/sales`, `/api/v1/sales/sync/bulk`, `/api/v1/sales/rates`, `/api/v1/sales/summary`), `RetailAndBulkMilkSalesService.ts` (`/api/v1/sales/retail*`, `/api/v1/sales/bulk-buyers`, `/api/v1/sales/bulk-dispatch*`), `reports.routes.ts` (`/milk-sales`, `/cash-bank-book`, `/profit-loss`). |
| **C. Annual Bonus & Incentives** | `018`, `019`, `062` (ledger constraints), `064`, `065` (`monthly_bills.bonus_credits_amount`) | `019`: `post_customer_adjustment` (`INCENTIVE_EXPENSE`, `CUSTOMER_INCENTIVE_CREDIT`, `CUSTOMER_INCENTIVE`).<br>`064`: `annual_bonus_schemes`, `annual_bonus_allocations`, `annual_bonus_audit_logs`.<br>`065`: `monthly_bills.bonus_credits_amount`.<br>Enums (`shared-types/enums.ts`): `ANNUAL_BONUS_CREDIT`, `ANNUAL_BONUS_REVERSAL_DEBIT`, `ANNUAL_BONUS`, `BonusCalculationModel`, `BonusSchemeStatus`. | `AnnualBonusService.ts` + `presentation/routes/bonus.routes.ts` (`/api/v1/bonus/my`, `/schemes*`, `/recalculate`, `/allocations/:id`, `/submit`, `/post`, `/reverse`), `bills.routes.ts`, `reports.routes.ts` (`/profit-loss` `annualBonusExpense`). |
| **D. Dairy Support Helpdesk** | `033` (Control Plane Diagnostics), `065` (Tenant Helpdesk + Bill Cancellation) | `033` (`CONTROL_PLANE`): `support_diagnostic_sessions` (`PostgresSuperAdminRepository.ts`).<br>`065` (`TENANT_OPERATIONAL`): `dairy_support_sla_configs`, `dairy_support_tickets`, `dairy_support_ticket_comments`, `dairy_kb_articles` + `monthly_bills` cancellation columns (`cancelled_at`, `cancelled_by`, `cancellation_reason`, `reversal_ledger_transaction_id`). | `SupportHelpdeskService.ts` + `presentation/routes/support.routes.ts` (`/api/v1/support/kb`, `/sla`, `/analytics`, `/tickets*`), `bills.routes.ts` (`POST /:billId/cancel`). |

---

## 5. Gap Analysis: Implemented vs Partially Implemented vs Missing

### Domain A — Customer Advances
- **Already Implemented:** Multi-state lifecycle (`PENDING_APPROVAL` -> `APPROVED` -> `ACTIVE` -> `FULLY_RECOVERED` / `REJECTED` / `WRITTEN_OFF`), `customer_advance_recoveries` (`062`), disbursement outflow + manual cash/online repayment inflow in `dairy_cash_bank_entries`, bill-cycle recovery integration in `bills.routes.ts`, single-advance row locking + over-recovery rejection (`OVER_RECOVERY_BLOCKED`).
- **Partially Implemented / Defective:**
  1. **Stored Procedure Drift (`019`/`047` vs `062`):** `post_customer_advance` (`047`), `request_customer_advance`, `approve_customer_advance`, `reject_customer_advance`, and `recover_customer_advance` (`019`) do **not** write `organization_id`, `advance_number`, `requested_by`, `disbursement_channel`, `ledger_transaction_id`, or `customer_advance_recoveries` rows; `request_customer_advance` sets `outstanding_amount = p_amount` while still `PENDING_APPROVAL`; `approve_customer_advance` restricts role to `('SUPERVISOR', 'CENTER_MANAGER', 'DAIRY_OWNER', 'SUPER_ADMIN')` (omitting `PRIMARY_DAIRY_ADMIN`, `DAIRY_ADMIN`, `ACCOUNTANT`) and has no `approved_by <> requested_by` check. Rows inserted by these SPs get `organization_id = NULL` and fail `062` RLS.
  2. **Legacy Dual RLS Policies:** `062` enabled `tenant_session_customer_advances` without dropping `010`'s `rls_advances_select` / `rls_advances_modify`, and `customer_advances.organization_id` remains nullable.
  3. **Disbursement & Recovery FK Gaps:** `customer_advance_recoveries.reference_bill_id` has no FK to `monthly_bills(id)`; `cash_ledger_entry_id` has no FK to `dairy_cash_bank_entries(id)`; `requested_by` only references `users(id)` (`AdvanceService` sets `NULL` for farmer self-requests, losing `requested_customer_id` traceability).
  4. **Precision Skew:** `principal_amount`, `total_recovered_amount`, `outstanding_amount` on `customer_advances` and SP parameters remain `NUMERIC(10,2)` while `062` added `requested_amount`, `approved_amount`, and `customer_advance_recoveries.amount` as `NUMERIC(12,2)`.
- **Missing:**
  - **Bill-Cancellation Recovery Reversal:** `POST /api/v1/bills/:billId/cancel` in `bills.routes.ts` marks the bill `CANCELLED` **without reversing `customer_advance_recoveries` (`recovery_mode = 'BILL_DEDUCTION'`, `reference_bill_id = billId`)**. An advance marked `FULLY_RECOVERED` by a cancelled bill stays permanently `FULLY_RECOVERED` with `outstanding_amount = 0`. `customer_advance_recoveries` also has no `status`, `reversed_at`, `reversed_by`, `reversal_reason` columns or reversal function/trigger.
  - **Disbursement Receipts & Audit Consistency:** `customer_advances` lacks an explicit `disbursement_receipt_number` unique column (currently synthesized dynamically as `ADV-${id.slice(0,8)}`), `updated_at` trigger (`trigger_set_updated_at()`), DB-level `CHECK` for maker-checker & status invariants (`status = 'ACTIVE' => disbursed_at IS NOT NULL`, `status IN ('PENDING_APPROVAL','REJECTED') => outstanding_amount = 0.00`), and cross-plane `requested_customer_id` tracking for farmer self-requests.

### Domain B — Retail Milk Sales & Bulk Dispatch
- **Already Implemented:** Separate RFID debit card table (`dairy_milk_sales`, `054`) and `/api/v1/sales` routes preserved intact; POS `retail_milk_sales` + `retail_milk_sale_returns` + `bulk_milk_buyers` + `bulk_milk_dispatches` + `bulk_dispatch_settlements` + `dairy_cash_bank_entries` (`063`) wired into `/api/v1/sales/retail*`, `/api/v1/sales/bulk*`, and `/api/v1/reports/*`.
- **Partially Implemented / Defective:**
  1. **Real-PostgreSQL Double-Entry Broken / Inconsistent (`chk_entry_account_type` & Reference IDs):**
     - While `019`'s `chk_entry_account_type` on `ledger_entries` lacked `'MILK_SALES_REVENUE'` and `'DAIRY_DEBIT_RECEIVABLE'`, `054` updated `chk_entry_account_type` (lines 216–217) to add both `'MILK_SALES_REVENUE'` and `'DAIRY_DEBIT_RECEIVABLE'`. However, `RetailAndBulkMilkSalesService` (lines 317–319) for `CREDIT_LEDGER` sales still credits `CASH_BANK` instead of `MILK_SALES_REVENUE`, and sets `ledger_transactions.reference_id = saleUuidPlaceholder` (an unused random UUID instead of `retail_milk_sales.id`).
     - `RetailAndBulkMilkSalesService.returnRetailSale()` (`LEDGER_CREDIT`) updates `customer_ledger_accounts` and inserts `ledger_transactions`, **omitting `ledger_entries` completely** (breaking double-entry parity!).
  2. **Missing RLS on All `054` Sales & RFID Tables:** `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, and `dairy_sales_ledger_entries` have RLS **disabled** in migrations `001`–`065`.
  3. **Missing Uniqueness & Arithmetic Check Constraints (`063`):**
     - `retail_milk_sales.sale_code`, `bulk_milk_dispatches.challan_number`, and `bulk_milk_dispatches.invoice_number` have no `UNIQUE (organization_id, ...)` constraints.
     - No DB `CHECK` constraints enforce `returned_quantity_liters <= quantity_liters`, `returned_amount <= gross_amount`, `net_amount = ROUND(gross_amount - returned_amount, 2)`, `payment_mode = 'CREDIT_LEDGER' => customer_id IS NOT NULL`, `bulk_milk_dispatches` `settled_amount <= net_receivable_amount` (after acceptance), `deduction_adjustment_amount <= accepted_value` (or `>= 0`), or `accepted + rejected + shortage = dispatched`.
     - `bulk_dispatch_settlements` and `retail_milk_sale_returns` lack lookup indexes on `(dispatch_id)` and `(sale_id)`.
- **Missing:**
  - Formal `retail_milk_invoices` / receipt numbering column & credit-sale settlement tracking (`PARTIALLY_PAID` / `UNPAID` repayment table for non-customer credit or retail invoice void/correction flow).
  - Bulk buyer running receivable ledger/view & settlement reversal table (currently buyer outstanding balances exist only as ad-hoc sums across `bulk_milk_dispatches`, and cancelled/bounced settlement cheques/transfers have no `bulk_dispatch_settlement_reversals` or `CANCELLED` status on `bulk_dispatch_settlements`).
  - `accepted_clr_density` on `bulk_milk_dispatches`, plus dispatch cancellation audit columns (`cancelled_at`, `cancelled_by`, `cancellation_reason`) and `trigger_set_updated_at()` on `063` tables.

### Domain C — Annual Bonus & Incentives
- **Already Implemented:** Existing `CUSTOMER_INCENTIVE_CREDIT`, `CUSTOMER_INCENTIVE`, `INCENTIVE_EXPENSE` (`019`) preserved alongside new `ANNUAL_BONUS_CREDIT`, `ANNUAL_BONUS_REVERSAL_DEBIT`, `ANNUAL_BONUS` (`062` & `shared-types`), `annual_bonus_schemes`, `annual_bonus_allocations`, `annual_bonus_audit_logs` (`064`), `monthly_bills.bonus_credits_amount` (`065`), and P&L reporting integration.
- **Partially Implemented / Defective:**
  1. **Missing Domain Check Constraints (`064`):** `annual_bonus_schemes` lacks `CHECK` constraints ensuring non-negative rates/minimums (`fixed_amount_per_farmer >= 0`, `rate_per_liter >= 0`, `quality_bonus_per_liter >= 0`, `min_collection_liters >= 0`, `min_active_days >= 0`, `min_avg_fat`/`min_avg_snf >= 0`). `annual_bonus_allocations` lacks `total_liters >= 0`, `active_days >= 0`, `fixed/volume/quality/calculated/final_bonus_amount >= 0`.
  2. **Quality Precision Mismatch:** `annual_bonus_schemes.min_avg_fat`/`min_avg_snf` are `NUMERIC(4,2)` while `annual_bonus_allocations.avg_fat`/`avg_snf` are `NUMERIC(5,2)`.
  3. **Maker-Checker Enforceability & Reversal Idempotency:** Maker-checker exists only in `AnnualBonusService` TS code (`countOtherApprovers()` across `controlDb`), with no DB constraint (`approved_by IS NULL OR (approved_by <> created_by AND (submitted_by IS NULL OR approved_by <> submitted_by))` unless explicit solo-owner override reason is audited). `annual_bonus_allocations` only stores one `idempotency_key` (no `reversal_idempotency_key` or scheme-level `post_idempotency_key` / `reversal_idempotency_key`).
  4. **Legacy Billing / Settlement Queries Stale (`modules/billing` & `modules/payments`):** `settlement-calculation.service.ts` (`lines 228-237`) and `modules/billing/billing.service.ts` (`line 638`) still omit `ANNUAL_BONUS_CREDIT` and `ANNUAL_BONUS_REVERSAL_DEBIT` (and `RETAIL_MILK_*` / `ADVANCE_RECOVERY_CREDIT`), creating silent divergence risk if invoked alongside `bills.routes.ts`.
  5. **Ledger Amount Precision Skew:** `annual_bonus_schemes.total_posted_amount` is `NUMERIC(14,2)` and allocations `NUMERIC(12,2)`, while target `ledger_transactions.amount` and `ledger_entries.amount` remain `NUMERIC(10,2)`.
- **Missing:**
  - `trigger_set_updated_at()` on `annual_bonus_schemes` and `annual_bonus_allocations`.
  - Financial period overlap/duplicate scheme guard or active-posted scheme index, plus `approver_override_reason` audit column when solo-owner self-approval is used.
  - Farmer-level immutable `INCENTIVE` vs `ANNUAL_BONUS` unified statement SQL view / index, and DB prevention of mutating `POSTED` / `REVERSED` bonus allocations cleanly (`trigger_enforce_bonus_immutability`).

### Domain D — Dairy Support Helpdesk & Bill Reversals
- **Already Implemented:** Strict separation between Control-Plane `support_diagnostic_sessions` (`033`) and Tenant Operational `dairy_support_*` (`065`); SLA configs (`dairy_support_sla_configs`), tickets (`dairy_support_tickets`), public replies & private internal notes (`dairy_support_ticket_comments`), KB articles (`dairy_kb_articles`, English + Marathi), non-destructive bill cancellation columns on `monthly_bills` (`065`).
- **Partially Implemented / Defective:**
  1. **Critical Uniqueness Bug on `monthly_bills` (`065` line 19):** `ALTER TABLE monthly_bills DROP CONSTRAINT IF EXISTS uq_customer_bill_per_period;` was executed **without creating a replacement partial unique index** (`WHERE bill_status <> 'CANCELLED'`). Concurrent `POST /bills/generate` calls can now insert duplicate active bills for the same customer and period. Also, cancelling a bill whose period reached `FINALIZED` hits `020` `trg_enforce_finalized_period_immutability` unless handled via period status / version bump.
  2. **Attachments Stored Only as Bare Names:** `attachment_names JSONB NOT NULL DEFAULT '[]'::jsonb` stores raw string filenames only; lacks MIME type, size, storage object key, SHA-256 checksum, uploader identity, and array type check.
  3. **Collision Risk & Integrity Gaps on Tickets/Comments:** `ticket_number` uses `randomBytes(2)` (only 65k daily combinations); `requester_actor_type = 'FARMER'` does not enforce `requester_customer_id IS NOT NULL` at DB level; `dairy_support_ticket_comments` has no DB check blocking customers (`author_customer_id IS NOT NULL`) from setting `is_internal_note = TRUE`.
  4. **`dairy_kb_articles` Missing Constraints & Linkages:** No `category` CHECK constraint (unlike `dairy_support_tickets.chk_ticket_cat`), no `article_code`/`slug` unique key, no ticket->KB reference column.
- **Missing:**
  - **Ticket History & Audit Trail Table (`dairy_support_ticket_history`):** `SupportHelpdeskService` currently records neither `audit_logs` nor immutable ticket state-change/assignment/escalation history rows.
  - **Structured Attachment Metadata Table (`dairy_support_ticket_attachments`):** Needed alongside preserved `attachment_names` JSONB for backward compatibility.
  - **SLA Breach & Escalation Tracking Columns/Indexes:** No `escalation_reason`, `sla_response_breached_at`, `sla_resolution_breached_at`, `resolved_by_user_id`, `closed_by_user_id`, `resolved_kb_article_id` FK, or partial indexes for active SLA breach monitoring.
  - **`trigger_set_updated_at()` Triggers** on `dairy_support_sla_configs`, `dairy_support_tickets`, `dairy_kb_articles`.
  - **Unresolved `MBER`:** Explicitly documented in `apps/dfarm-dairy-admin/src/pages/support/SupportHelpdesk.tsx:291` as unimplemented pending stakeholder clarification. **Zero schema or protocol assumptions made for `MBER`.**

---

## 6. Proposed Migration Filenames (Actual Next Available Sequence)

Because `062`–`065` are already registered in `packages/database/src/catalog.ts` and present in `supabase/migrations/`, and modifying applied SQL files triggers checksum errors in `packages/database/src/runner.ts`, all remediation and completion work **must use forward-only migrations starting at `066`**:

| Order | Filename | Catalog Version | Target Track | Purpose |
| --- | --- | --- | --- | --- |
| 1 | `066_advances_sp_sync_and_bill_reversal_hardening.sql` | `066` | `TENANT_OPERATIONAL` | Unify `customer_advances` RLS, harden `019`/`047` advance SPs, enforce `NUMERIC(12,2)`, add advance recovery reversal support & FKs (`monthly_bills`, `dairy_cash_bank_entries`), receipt codes, and advance immutability/updated_at triggers. |
| 2 | `067_retail_bulk_sales_rls_constraints_and_invoices.sql` | `067` | `TENANT_OPERATIONAL` | Enable RLS on `054` sales/RFID tables (`service_role_*` + `tenant_session_*`), enforce `063` uniqueness/arithmetic checks, add `retail_milk_sales` invoice/credit settlement & reversal safety, add bulk buyer ledger summary/dispatch cancellation/settlement reversal schema, and add `updated_at` triggers. |
| 3 | `068_annual_bonus_constraints_maker_checker_and_ledger_precision.sql` | `068` | `TENANT_OPERATIONAL` | Widen `ledger_transactions.amount` & `ledger_entries.amount` to `NUMERIC(12,2)` (matching domain tables), standardize `064` FAT/SNF & monetary checks, add maker-checker audit constraint + reversal idempotency, immutability & `updated_at` triggers, and service_role RLS parity. |
| 4 | `069_dairy_support_history_attachments_and_bill_uniqueness.sql` | `069` | `TENANT_OPERATIONAL` | Restore partial uniqueness (`WHERE bill_status <> 'CANCELLED'`) on `monthly_bills` & `billing_periods`, add `dairy_support_ticket_history`, `dairy_support_ticket_attachments`, SLA breach & KB linkage columns, comment internal-note constraint, KB category checks, `updated_at` triggers, and RLS parity. |

*(Catalog update required when implementing: register `066`–`069` in `packages/database/src/catalog.ts` under `MigrationTarget.TENANT_OPERATIONAL`, rebuild `@dfarm/database`, and regenerate `supabase/full_schema.sql` cleanly.)*

---

## 7. Table-by-Table Design, Columns, Relationships & Constraints

> **Important Compatibility Rule:** All migrations are strictly **additive / constraint-hardening forward-only** DDL. Existing column names, JSON DTO shapes, `/api/v1/sales` RFID debit contracts (`dairy_milk_sales`), and `033` `support_diagnostic_sessions` remain intact.

### 7.1 Migration `066`: Customer Advances Hardening (`TENANT_OPERATIONAL`)
- **`customer_advances` (ALTER):**
  - Backfill `organization_id` from `dairy_centers` and `advance_number` where `NULL`, then enforce `ALTER COLUMN organization_id SET NOT NULL`.
  - Standardize monetary precision (`ALTER COLUMN principal_amount TYPE NUMERIC(12,2)`, `total_recovered_amount TYPE NUMERIC(12,2)`, `outstanding_amount TYPE NUMERIC(12,2)`).
  - Add columns:
    - `requested_customer_id UUID REFERENCES customers(id) ON DELETE RESTRICT` (for farmer-submitted advance requests where `requested_by` is `NULL`)
    - `disbursement_receipt_number VARCHAR(64)` (backfilled `ADV-RCPT-<short_id>`)
    - `maker_checker_override_reason TEXT`
    - `written_off_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `written_off_at TIMESTAMPTZ`, `write_off_reason TEXT`
  - Add `UNIQUE (organization_id, advance_number)` and `UNIQUE (organization_id, disbursement_receipt_number)` (partial `WHERE ... IS NOT NULL`).
  - Tighten `uidx_customer_advances_org_idem` to keep replay safety cleanly (`(organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL`).
  - Add CHECK constraints:
    - `chk_adv_positive_requested CHECK (requested_amount IS NULL OR requested_amount > 0.00)`
    - `chk_adv_recovery_accounting CHECK (total_recovered_amount >= 0.00 AND outstanding_amount >= 0.00 AND total_recovered_amount <= principal_amount)`
    - `chk_adv_maker_checker CHECK (approved_by IS NULL OR requested_by IS NULL OR approved_by <> requested_by OR maker_checker_override_reason IS NOT NULL)`
    - `chk_adv_active_disbursed CHECK (status <> 'ACTIVE' OR disbursed_at IS NOT NULL)`
- **`customer_advance_recoveries` (ALTER):**
  - Wait until `063` exists (guaranteed when running `066` after `065`!):
    - Add FKs (preserving existing nullability): `fk_adv_rec_bill FOREIGN KEY (reference_bill_id) REFERENCES monthly_bills(id) ON DELETE RESTRICT`, `fk_adv_rec_cash_entry FOREIGN KEY (cash_ledger_entry_id) REFERENCES dairy_cash_bank_entries(id) ON DELETE SET NULL`.
    - Add reversal columns:
      - `status VARCHAR(20) NOT NULL DEFAULT 'POSTED'` (`CHECK (status IN ('POSTED', 'REVERSED'))`)
      - `reversed_at TIMESTAMPTZ`, `reversed_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `reversal_reason TEXT`, `reversal_ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL`, `reversal_cash_ledger_entry_id UUID REFERENCES dairy_cash_bank_entries(id) ON DELETE SET NULL`, `reversal_idempotency_key VARCHAR(128)`.
      - Unique constraint `uq_adv_rec_org_rev_idem UNIQUE (organization_id, reversal_idempotency_key)` (Postgres treats multiple NULLs as distinct, or use partial unique index `WHERE reversal_idempotency_key IS NOT NULL`).
    - Why: enables idempotent recovery reversal when a bill is cancelled (`POST /api/v1/bills/:billId/cancel`) or a mistaken manual receipt is voided without deleting immutable history.

### 7.2 Migration `067`: Retail Milk Sales, Bulk Dispatch & RFID RLS Hardening (`TENANT_OPERATIONAL`)
- **Existing `054` Tables (`dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, `dairy_sales_ledger_entries`, `customer_offline_reconciliations`, `rfid_card_audit_logs`):**
  - No schema rewrites (full `/api/v1/sales` backward compatibility); add `ENABLE ROW LEVEL SECURITY` + `service_role_*` + `tenant_session_*` policies on every table (see Section 8).
- **`dairy_cash_bank_entries` (ALTER):**
  - Add `status VARCHAR(20) NOT NULL DEFAULT 'POSTED'` (`CHECK (status IN ('POSTED', 'REVERSED'))`), `reversed_entry_id UUID REFERENCES dairy_cash_bank_entries(id) ON DELETE RESTRICT`. Ensure `reference_entity` + `reference_id` index `(organization_id, reference_entity, reference_id)`.
- **`retail_milk_sales` (ALTER):**
  - Add `invoice_number VARCHAR(64)`, `receipt_number VARCHAR(64)`, `paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0.00)`, `cancelled_at TIMESTAMPTZ`, `cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `cancellation_reason TEXT`, `reversal_ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL`. (Backfill `invoice_number` / `receipt_number` / `paid_amount` from existing rows safely.)
  - Add unique constraints `uq_retail_sales_org_code UNIQUE (organization_id, sale_code)`, `uidx_retail_sales_org_invoice` (`UNIQUE (organization_id, invoice_number) WHERE invoice_number IS NOT NULL`).
  - Add arithmetic & integrity checks:
    - `chk_retail_return_bounds CHECK (returned_quantity_liters <= quantity_liters AND returned_amount <= gross_amount AND ABS(net_amount - ROUND(gross_amount - returned_amount, 2)) <= 0.01)`
    - `chk_retail_credit_customer CHECK (payment_mode <> 'CREDIT_LEDGER' OR customer_id IS NOT NULL)`
- **`retail_milk_sale_returns` (ALTER):**
  - Add `receipt_number VARCHAR(64)` and lookup index `idx_retail_sale_returns_sale ON retail_milk_sale_returns (sale_id, created_at DESC)`.
- **`bulk_milk_dispatches` (ALTER):**
  - Add quality & cancellation columns: `accepted_clr_density NUMERIC(6,2)`, `cancelled_at TIMESTAMPTZ`, `cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `cancellation_reason TEXT`, `dispatch_rate_mode VARCHAR(30) NOT NULL DEFAULT 'PER_LITER'` (`CHECK (dispatch_rate_mode IN ('PER_LITER', 'FAT_SNF_SLAB'))`).
  - Add uniqueness `uq_bulk_disp_org_challan UNIQUE (organization_id, challan_number)` and partial unique `uidx_bulk_disp_org_invoice UNIQUE (organization_id, invoice_number) WHERE invoice_number IS NOT NULL`.
  - Add arithmetic & settlement safety constraints:
    - `chk_bulk_disp_qty_conservation CHECK (accepted_quantity_liters IS NULL OR ABS(accepted_quantity_liters + rejected_quantity_liters + shortage_liters - dispatched_quantity_liters) <= 0.010)`
    - `chk_bulk_disp_amounts_nonneg CHECK (gross_dispatch_value >= 0.00 AND accepted_value >= 0.00 AND deduction_adjustment_amount >= 0.00 AND net_receivable_amount >= 0.00 AND settled_amount >= 0.00)`
    - `chk_bulk_disp_over_settled CHECK (status IN ('DISPATCHED', 'CANCELLED') OR settled_amount <= net_receivable_amount + 0.01)`
- **`bulk_dispatch_settlements` (ALTER):**
  - Add reversal columns (`status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED'))`, `reversed_at TIMESTAMPTZ`, `reversed_by UUID REFERENCES users(id) ON DELETE RESTRICT`, `reversal_reason TEXT`, `reversal_cash_entry_id UUID REFERENCES dairy_cash_bank_entries(id) ON DELETE SET NULL`, `reversal_idempotency_key VARCHAR(128)`) and indexes `idx_bulk_settle_dispatch (dispatch_id, settlement_date DESC)`, `idx_bulk_settle_buyer (buyer_id, settlement_date DESC)`.
- **New Read Model / View `v_bulk_buyer_receivable_balances`:** Summarizes total dispatched, accepted, net receivable, settled, and outstanding receivable per `(organization_id, buyer_id)` without duplicating mutable state.

### 7.3 Migration `068`: Annual Bonus Constraints, Maker-Checker & Ledger Precision (`TENANT_OPERATIONAL`)
- **Ledger Precision Upgrade (`ledger_transactions` & `ledger_entries`):**
  - Widen `ledger_transactions.amount` and `ledger_entries.amount` from `NUMERIC(10,2)` to `NUMERIC(12,2)` (and verify all dependent database views on real PostgreSQL during test execution). Why: prevents overflow when cooperative bonus schemes or bulk adjustments post amounts approaching `NUMERIC(12,2)` (`> 99,999,999.99`) matching `annual_bonus_allocations`.
- **`annual_bonus_schemes` (ALTER):**
  - Add `maker_checker_override_reason TEXT`, `post_idempotency_key VARCHAR(128)`, `reversal_idempotency_key VARCHAR(128)`, and widen `min_avg_fat` / `min_avg_snf` from `NUMERIC(4,2)` to `NUMERIC(5,2)` to match `annual_bonus_allocations.avg_fat` / `avg_snf`.
  - Add domain CHECK constraints:
    - `chk_bonus_nonneg_params CHECK (fixed_amount_per_farmer >= 0.00 AND rate_per_liter >= 0.00 AND quality_bonus_per_liter >= 0.00 AND min_collection_liters >= 0.00 AND min_active_days >= 0 AND eligible_farmers_count >= 0 AND total_estimated_payout >= 0.00 AND total_posted_amount >= 0.00)`
    - `chk_bonus_maker_checker CHECK (approved_by IS NULL OR (approved_by <> created_by AND (submitted_by IS NULL OR approved_by <> submitted_by)) OR maker_checker_override_reason IS NOT NULL)`
    - `chk_bonus_reversed_reason CHECK (status <> 'REVERSED' OR (reversed_by IS NOT NULL AND reversed_at IS NOT NULL AND LENGTH(TRIM(COALESCE(reversal_reason, ''))) >= 3))`
  - Add partial unique indexes on `post_idempotency_key` and `reversal_idempotency_key`.
- **`annual_bonus_allocations` (ALTER):**
  - Add `reversal_idempotency_key VARCHAR(128)`, `posted_at TIMESTAMPTZ`, `reversed_at TIMESTAMPTZ`.
  - Add partial unique index `uidx_bonus_alloc_org_rev_idem ON annual_bonus_allocations (organization_id, reversal_idempotency_key) WHERE reversal_idempotency_key IS NOT NULL`.
  - Add CHECK constraints:
    - `chk_bonus_alloc_nonneg CHECK (total_liters >= 0.000 AND active_days >= 0 AND fixed_component >= 0.00 AND volume_component >= 0.00 AND quality_component >= 0.00 AND calculated_amount >= 0.00 AND final_bonus_amount >= 0.00)`
    - `chk_bonus_alloc_final_math CHECK (ABS(final_bonus_amount - GREATEST(0.00, calculated_amount + adjusted_amount)) <= 0.01)`

### 7.4 Migration `069`: Dairy Support History, Attachments Metadata & Bill Uniqueness (`TENANT_OPERATIONAL`)
- **`monthly_bills` & `billing_periods` (ALTER — Fixing `065` Uniqueness Gap):**
  - Add replacement partial unique index:
    `CREATE UNIQUE INDEX IF NOT EXISTS uidx_monthly_bills_active_customer_period ON monthly_bills (customer_id, billing_period_id) WHERE bill_status <> 'CANCELLED';`
    (Restores concurrency-safe uniqueness lost when `065` dropped `uq_customer_bill_per_period`, while preserving cancelled bills for audit & regeneration.)
  - Replace `uq_center_billing_period` on `billing_periods` (`020`) with `CREATE UNIQUE INDEX IF NOT EXISTS uidx_billing_periods_active_range ON billing_periods (center_id, start_date, end_date) WHERE status <> 'CANCELLED';` so cancelled periods can also be regenerated cleanly.
  - Add `chk_monthly_bill_cancelled_meta CHECK (bill_status <> 'CANCELLED' OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL))`.
- **`dairy_support_tickets` (ALTER):**
  - Add columns: `escalation_reason TEXT`, `sla_response_breached_at TIMESTAMPTZ`, `sla_resolution_breached_at TIMESTAMPTZ`, `resolved_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL`, `closed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL`, `resolved_kb_article_id UUID REFERENCES dairy_kb_articles(id) ON DELETE SET NULL`.
  - Add integrity checks:
    - `chk_ticket_requester_ref CHECK ((requester_actor_type = 'FARMER' AND requester_customer_id IS NOT NULL) OR (requester_actor_type = 'STAFF' AND requester_user_id IS NOT NULL))`
    - `chk_ticket_attachment_names_arr CHECK (jsonb_typeof(attachment_names) = 'array')`
- **`dairy_support_ticket_comments` (ALTER):**
  - Enforce at DB level that farmers cannot author internal notes: `chk_ticket_comment_internal_staff CHECK (author_customer_id IS NULL OR is_internal_note = FALSE)` and `chk_ticket_comment_attach_arr CHECK (jsonb_typeof(attachment_names) = 'array')`.
- **New Table `dairy_support_ticket_history` (Immutable Ticket Audit Trail):**
  - Columns: `id UUID PK`, `ticket_id UUID NOT NULL REFERENCES dairy_support_tickets(id) ON DELETE CASCADE`, `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT`, `actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL`, `actor_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL`, `actor_role VARCHAR(40) NOT NULL`, `event_type VARCHAR(40) NOT NULL` (`CHECK (event_type IN ('CREATED','ASSIGNED','STATUS_CHANGED','PRIORITY_CHANGED','ESCALATED','SLA_BREACHED','COMMENT_ADDED','RESOLVED','CLOSED','REOPENED'))`), `previous_status VARCHAR(30)`, `new_status VARCHAR(30)`, `previous_assignee_id UUID`, `new_assignee_id UUID`, `notes TEXT`, `metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **New Table `dairy_support_ticket_attachments` (Structured Attachment Metadata):**
  - Columns: `id UUID PK`, `organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT`, `ticket_id UUID NOT NULL REFERENCES dairy_support_tickets(id) ON DELETE CASCADE`, `comment_id UUID REFERENCES dairy_support_ticket_comments(id) ON DELETE CASCADE`, `file_name VARCHAR(255) NOT NULL`, `mime_type VARCHAR(120) NOT NULL`, `byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 26214400)`, `storage_key VARCHAR(500) NOT NULL`, `checksum_sha256 VARCHAR(64) NOT NULL`, `uploaded_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL`, `uploaded_by_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- **`dairy_kb_articles` (ALTER):**
  - Add `article_code VARCHAR(60)`, CHECK on `category` matching ticket categories (`chk_kb_category`), unique `(organization_id, article_code) WHERE article_code IS NOT NULL`.
- **Sequence Helper for Collision-Free `ticket_number`:** Add `dairy_ticket_number_seq` or unique retry helper so `TKT-YYMMDD-######` cannot collide beyond 65k/day.

---

## 8. Proposed Functions, Triggers, Indexes & RLS Policies

### 8.1 Functions & Stored Procedures
1. **In `066` — Harmonize Legacy `019`/`047` Advance Procedures with `062` Schema & Ledger Recovery:**
   - Replace `public.post_customer_advance(...)`, `public.request_customer_advance(...)`, `public.approve_customer_advance(...)`, `public.reject_customer_advance(...)`, and `public.recover_customer_advance(...)` (`SECURITY DEFINER SET search_path = pg_catalog, public`) so that if invoked:
     - All inserts write `organization_id = v_center.organization_id`, `advance_number`, `requested_by`, `disbursement_channel`, `ledger_transaction_id`, `idempotency_key`, and numeric `(12,2)`.
     - `request_customer_advance` sets `outstanding_amount = 0.00` (not `p_amount`) until approved/disbursed.
     - `approve_customer_advance` permits all authorized dairy approver roles (`PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`, `ACCOUNTANT`, `SUPER_ADMIN`) and checks maker-checker segregation (`approved_by <> requested_by`).
     - `recover_customer_advance` inserts a corresponding `customer_advance_recoveries` row and checks `outstanding_amount` cleanly.
   - Add `public.reverse_bill_advance_recoveries(p_bill_id UUID, p_actor_id UUID, p_reason TEXT, p_idempotency_key VARCHAR(128))` (used atomically inside `POST /api/v1/bills/:billId/cancel` in follow-up implementation) to reverse all `POSTED` `BILL_DEDUCTION` rows referencing `p_bill_id` with `FOR UPDATE` locks and restore `outstanding_amount`, `total_recovered_amount`, and `status = 'ACTIVE'`.
2. **In `068` — Ledger Double-Entry & Bonus Immutability Helper:**
   - Trigger function `public.enforce_posted_bonus_immutability()` (`BEFORE UPDATE OR DELETE ON annual_bonus_allocations`) preventing alteration/deletion of allocations once `OLD.payout_status IN ('POSTED', 'REVERSED')` except transitioning `POSTED -> REVERSED` with `reversal_ledger_transaction_id IS NOT NULL`.
3. **In `069` — Support History Immutability:**
   - Trigger function blocking `UPDATE`/`DELETE` on `dairy_support_ticket_history` (`BEFORE UPDATE OR DELETE`), enforcing append-only ticket audit logs.
   - Update `public.enforce_finalized_period_immutability()` (`020`) strictly for controlled `payment_status`/`amount_paid`/`remaining_payable` updates and explicitly logged bill cancellations (`bill_status = 'CANCELLED'` when `amount_paid = 0`).

### 8.2 Triggers (`trigger_set_updated_at()` Parity)
Add `DROP TRIGGER IF EXISTS ...; CREATE TRIGGER ... BEFORE UPDATE ... FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();` on every table missing it across `062`–`065` & `069`:
- `066`: `customer_advances`
- `067`: `retail_milk_sales`, `bulk_milk_buyers`, `bulk_milk_dispatches`
- `068`: `annual_bonus_schemes`, `annual_bonus_allocations`
- `069`: `dairy_support_sla_configs`, `dairy_support_tickets`, `dairy_kb_articles`

### 8.3 Indexes
- `066`: `idx_customer_advances_center_status (center_id, status, advance_date DESC)`, `idx_adv_rec_bill (reference_bill_id) WHERE reference_bill_id IS NOT NULL`, `uidx_adv_rec_org_rev_idem (organization_id, reversal_idempotency_key) WHERE reversal_idempotency_key IS NOT NULL`.
- `067`: `idx_retail_sales_center_date (center_id, business_date DESC)`, `idx_retail_returns_sale (sale_id, created_at DESC)`, `idx_bulk_settle_dispatch (dispatch_id, settlement_date DESC)`, `idx_bulk_settle_buyer (buyer_id, settlement_date DESC)`, `idx_dairy_cash_ref (organization_id, reference_entity, reference_id)`.
- `068`: Partial unique indexes for `annual_bonus_schemes (organization_id, post_idempotency_key)` & `(organization_id, reversal_idempotency_key)`, `uidx_bonus_alloc_org_rev_idem`, `idx_bonus_audit_actor (organization_id, actor_id, created_at DESC)`.
- `069`: `uidx_monthly_bills_active_customer_period`, `uidx_billing_periods_active_range`, `idx_support_tickets_sla_open (organization_id, sla_resolution_due_at) WHERE status NOT IN ('RESOLVED','CLOSED')`, `idx_support_history_ticket (ticket_id, created_at ASC)`, `idx_support_attach_ticket (ticket_id, created_at ASC)`.

### 8.4 RLS Policies (Strict Dual-Plane Isolation + `service_role` Parity)
1. **Remove Dual Permissive Conflict on `customer_advances` (`066`):** `DROP POLICY IF EXISTS rls_advances_select ON customer_advances; DROP POLICY IF EXISTS rls_advances_modify ON customer_advances;`, keeping `tenant_session_customer_advances` (`organization_id = public.current_app_org_id()`) plus `service_role_*` bypass (`FOR ALL TO service_role USING (true) WITH CHECK (true)`), matching `048`.
2. **Add Missing RLS (`067`) on `054` Tables:** Enable RLS + `service_role_*` + `tenant_session_*` (`organization_id = public.current_app_org_id()`) on `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals` (and `journal_id IN (SELECT id FROM dairy_sales_ledger_journals WHERE organization_id = public.current_app_org_id())` for `dairy_sales_ledger_entries`), `customer_offline_reconciliations`, and `rfid_card_audit_logs`.
3. **Add `service_role_*` Policies (`066`–`069`) on `062`–`065` & New Tables:** Consistent with `048`/`020` so backend admin jobs / Supabase migrations running as `service_role` never fail while `PUBLIC` direct tenant sessions remain strictly bound to `public.current_app_org_id()`.
4. **Support Isolation (`069`):** Keep `033` `support_diagnostic_sessions` exclusively on `CONTROL_PLANE`. Do not add cross-plane references into `dairy_support_tickets`.

---

## 9. Financial Integrity, Idempotency, Reversal & Tenant-Isolation Strategy

1. **Tenant Scoping & Non-Trust of Client Org ID:** Every table carries `organization_id NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT`, enforced at DB level via `tenant_session_*` RLS (`set_config('app.current_organization_id', $1, true)` inside `TenantDatabaseManager.withTransaction()`), and at HTTP/service layer via authenticated JWT organization binding.
2. **No Floating-Point Money:** All monetary columns use fixed-point `NUMERIC(12,2)` / `NUMERIC(14,2)`; quantities use `NUMERIC(10,3)` / `NUMERIC(12,3)`. No float types (`REAL`/`DOUBLE PRECISION`) exist or are proposed.
3. **Idempotent Financial Writes:** Every advance request, disbursement, advance recovery, recovery reversal, retail sale, retail return, bulk dispatch, bulk settlement, settlement reversal, bonus posting, bonus reversal, and cash/bank entry carries a unique `(organization_id, idempotency_key)` constraint checked under `SELECT ... FOR UPDATE`.
4. **Non-Destructive Ledger & Compensating Reversals:** `ledger_transactions` remains strictly append-only (`trg_ledger_transactions_immutable`). Companion Phase 2 application fixes required alongside `066`–`069`:
   - `RetailAndBulkMilkSalesService`: fix `CREDIT_LEDGER` `reference_id` phantom UUID bug & credit `MILK_SALES_REVENUE`; add double-entry `ledger_entries` (`CUSTOMER_PAYABLE` CREDIT + `MILK_SALES_REVENUE` DEBIT) to `LEDGER_CREDIT` returns.
   - `bills.routes.ts` `POST /:billId/cancel`: invoke `reverse_bill_advance_recoveries` cleanly so cancelled bills un-recover any `BILL_DEDUCTION` advance recoveries.
   - `modules/payments/settlement-calculation.service.ts` & `modules/billing/billing.service.ts`: include `ANNUAL_BONUS_CREDIT`, `ANNUAL_BONUS_REVERSAL_DEBIT`, `RETAIL_MILK_SALE_DEBIT`, `RETAIL_MILK_RETURN_CREDIT`, and exclude `bill_status = 'CANCELLED'`.
   - `SupportHelpdeskService.ts`: persist `dairy_support_ticket_history` and `dairy_support_ticket_attachments` on create/comment/assign/escalate/resolve/close.

---

## 10. Data Migration and Backward-Compatibility Risks

| Risk | Mitigation Strategy |
| --- | --- |
| **1. `ledger_transactions.amount` `NUMERIC(10,2)` ALTER Fails if Views Reference It** | Before `ALTER TABLE ledger_transactions ALTER COLUMN amount TYPE NUMERIC(12,2)` in `068`, check PostgreSQL catalog for dependent views (none found in `001`–`065` via grep, verify on real Postgres integration test). |
| **2. Backfill of `customer_advances.organization_id` Before `SET NOT NULL`** | `066` backfills from `dairy_centers` AND raises an explicit migration error if any orphaned `organization_id IS NULL` row exists rather than deleting data silently. |
| **3. Existing `PENDING_APPROVAL` Advances Having `outstanding_amount = requested_amount`** | `066` preserves existing `ACTIVE`/`FULLY_RECOVERED` values untouched, resets `outstanding_amount = 0.00` strictly where `status IN ('PENDING_APPROVAL','REJECTED') AND total_recovered_amount = 0.00` before adding `chk_adv_active_disbursed`. |
| **4. Concurrent Duplicate Active Bills Created Between `065` & `069`** | Before adding `uidx_monthly_bills_active_customer_period`, `069` runs a pre-flight duplicate check in a `DO $$` block failing with an actionable diagnostic rather than silently deleting bills. |
| **5. Existing RFID `/api/v1/sales` Consumers (`dairy_milk_sales`)** | `067` keeps `dairy_milk_sales`, `dairy_sales_rate_configs`, `dairy_sales_ledger_journals`, and `dairy_sales_ledger_entries` column-compatible with `054`, adding only RLS and indexes. |
| **6. `pg-mem` In-Memory Test Harness Compatibility** | Since `pg-mem` ignores PL/pgSQL `DO $$` blocks, `CREATE FUNCTION`, `CREATE TRIGGER`, and `ALTER COLUMN ... TYPE`, SQL statements in `066`–`069` must keep `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` / standard `CREATE TABLE` / `CREATE UNIQUE INDEX ... WHERE ...` parseable by `pg-mem`, AND **real PostgreSQL migration tests** must be run separately. |

---

## 11. Required Database Tests for Each Domain (Real PostgreSQL + Catalog)

Currently **no tests run SQL migrations against real PostgreSQL** (only `pg-mem` with triggers/functions/RLS stripped). Each domain requires dedicated database tests covering both **real PostgreSQL execution (`001`–`069`)** and transaction/trigger/RLS enforcement:

1. **Migration Catalog, Checksum & Sequence Tests (`@dfarm/database` + real `pg`):**
   - Execute full `CONTROL_PLANE_MIGRATIONS` (`001`–`061`) and `TENANT_OPERATIONAL_MIGRATIONS` (`001`–`069`) against disposable real PostgreSQL schemas (assert `0` DDL/SQL errors, quarantined `031` skipped, checksum mismatch fails closed, idempotent re-run skips all cleanly, `supabase/full_schema.sql` parity).
2. **Domain A (Customer Advances) DB Tests:**
   - Verify `tenant_session_customer_advances` and `tenant_session_customer_advance_recoveries` RLS block cross-org reads/writes when `app.current_organization_id` mismatches and fail closed when unset.
   - Verify `post_customer_advance`, `request_customer_advance`, `approve_customer_advance`, `reject_customer_advance`, `recover_customer_advance`, and `reverse_bill_advance_recoveries` set `organization_id`, create double-entry `ledger_entries` (`SUM(DEBIT) = SUM(CREDIT)`), enforce maker-checker segregation (`chk_adv_maker_checker`), block over-recovery (`OVER_RECOVERY_BLOCKED` / stored-procedure recovery guard), and cleanly restore advance `outstanding_amount` + `ACTIVE` status when `reference_bill_id` bill is cancelled (even idempotently).
3. **Domain B (Retail Milk Sales & Bulk Dispatch) DB Tests:**
   - Verify RLS isolates `054` (`dairy_milk_sales`, `dairy_sales_rate_configs`) and `063` tables per tenant.
   - Verify `uq_retail_sales_org_code`, `uidx_retail_sales_org_invoice`, `uq_bulk_disp_org_challan`, `chk_retail_return_bounds`, `chk_retail_credit_customer`, `chk_bulk_disp_qty_conservation`, `chk_bulk_disp_over_settled`, `dairy_cash_bank_entries` idempotency, and RFID `DAIRY_MILK_DEBIT` backward compatibility + real Postgres `chk_entry_account_type` acceptance of `'MILK_SALES_REVENUE'`.
4. **Domain C (Annual Bonus & Incentives) DB Tests:**
   - Verify `annual_bonus_schemes` & `annual_bonus_allocations` non-negative checks (`chk_bonus_nonneg_params`, `chk_bonus_alloc_nonneg`, `chk_bonus_alloc_final_math`), `chk_bonus_maker_checker` DB rejection of un-overridden self-approval, `enforce_posted_bonus_immutability` trigger blocking modification/deletion of `POSTED`/`REVERSED` rows, ledger posting (`NUMERIC(12,2)` > `10^8` scale), reversal idempotency, and existing `CUSTOMER_INCENTIVE_CREDIT` compatibility.
5. **Domain D (Dairy Support Helpdesk & Bill Reversals) DB Tests:**
   - Verify `uidx_monthly_bills_active_customer_period` blocks concurrent duplicate active bills while allowing re-generation after `bill_status = 'CANCELLED'`.
   - Verify `dairy_support_tickets` (`chk_ticket_requester_ref`, `chk_ticket_attachment_names_arr`), `dairy_support_ticket_comments` (`chk_ticket_comment_internal_staff` blocking farmer `is_internal_note = TRUE`), append-only immutability trigger on `dairy_support_ticket_history`, `dairy_support_ticket_attachments` size/checksum constraints, and complete isolation from `033` `support_diagnostic_sessions`.

---

## 12. Dependency Order and Recommended Implementation Sequence

1. **Step 1 — Write & Register Migrations `066` -> `067` -> `068` -> `069`:**
   - Strictly in order `066` (Advances hardening; depends on `063.dairy_cash_bank_entries` & `020.monthly_bills`), `067` (Retail/Bulk sales & `054` RLS), `068` (Ledger amount widening & Annual Bonus constraints/triggers), `069` (Support History/Attachments & `monthly_bills` active partial unique index).
   - Update `packages/database/src/catalog.ts`, rebuild `@dfarm/database`, and run `npm run db:validate`.
2. **Step 2 — Run Real PostgreSQL Migration Harness & Update Snapshot:**
   - Execute full `CONTROL_PLANE` + `TENANT_OPERATIONAL` migrations on real Postgres to verify every trigger, SP, FK, CHECK, precision ALTER, and RLS policy; regenerate `supabase/full_schema.sql`.
3. **Step 3 — Align Backend Services with Hardened Schema (Next Implementation Phase):**
   - Fix `RetailAndBulkMilkSalesService.ts` (`reference_id` bug, `MILK_SALES_REVENUE` double-entry account, `LEDGER_CREDIT` `ledger_entries` rows, receipt/invoice population).
   - Wire `bills.routes.ts` `POST /:billId/cancel` to `reverse_bill_advance_recoveries` cleanly and align `modules/billing` + `modules/payments` ledger filters with `062`–`065` transaction types.
   - Update `SupportHelpdeskService.ts` to write `dairy_support_ticket_history` and `dairy_support_ticket_attachments`.
   - Update `AnnualBonusService.ts` / `AdvanceService.ts` to pass `reversal_idempotency_key` / `requested_customer_id` / `maker_checker_override_reason`.
4. **Step 4 — Verification Gate:**
   - Re-run real-Postgres migration tests + full `services/backend/tests/*.test.mjs` suite + `@dfarm/*` & backend TypeScript builds.

---

## 13. Exact Commands Run in Phase 1B & Exit Codes

All commands executed during Phase 1B were strictly read-only:

| Command | Purpose | Result / Output Summary | Exit Code |
| --- | --- | --- | --- |
| `git rev-parse --show-toplevel; git branch --show-current; git rev-parse HEAD; git rev-parse main; git rev-parse feat/dfarm-trilingual-localization; git merge-base --is-ancestor d45ce0aafecfa88b30b54f015ecf1b021ab25064 HEAD; ... npm run db:validate` | Initial Git safety preflight & migration catalog validation | Branch `feat/unified-dairy-operations-platform`, HEAD `bb262a2e`, `main` `cdcb3878`, `feat/dfarm-trilingual-localization` `37cfcdb4`, `ANCESTOR_EXIT=0`, `DB_VALIDATE_EXIT=0` (`totalEntries: 64`, `activeEntries: 63`, `quarantinedEntries: 1`, `diskSqlFilesChecked: 64`) | `0` |
| `git reflog -n 5 --date=iso; git -C <other worktrees> status --short; Get-ChildItem -File "supabase/migrations"` | Reflog provenance, worktree cleanliness, & migration filename enumeration | Confirmed `bb262a2e` committed by `samuDattawadkar`; `DFarm` desktop & mobile clean; `dfarm_trilingual_localization` 199 entries untouched; `001`–`065` (64 SQL files) | `0` |
| `git show --stat=100 bb262a2e...; git log -- supabase/migrations/062*..065*; ...` | Confirm provenance of `062`–`065` & localization worktree count breakdown | Confirmed `062`–`065` added in `bb262a2e` (`159 files changed, 20315+, 406-`); `dfarm_trilingual_localization` 72 modified + 127 untracked = 199 | `0` |
| `Select-String` across `supabase/migrations/*.sql`, `services/backend/src`, `packages/`, `apps/` | Search customer advances, `support_diagnostic_sessions`, `MBER`, RLS policies, triggers, numeric precision, & route wiring | Confirmed all existing tables/functions/checks and `MBER` intentionally unresolved (`SupportHelpdesk.tsx:291`) | `0` |
| `npm run db:validate` (final Phase 1B verification) | Canonical migration catalog validation | `PASSED`: `64` total, `63` active, `1` quarantined, `20` control-plane/shared, `52` tenant/shared, `64` SQL files checked (`DB_VALIDATE_EXIT=0`) | `0` |
| `node --test services/backend/tests/unified-dairy-operations.test.mjs` | Verify existing in-memory integration coverage for Domains A–D | **6/6 pass**, `0` fail, `0` skipped (`1` suite, `UNIFIED_TEST_EXIT=0`) | `0` |
| `git status --short` (final check after checks) | Confirm zero unintended code/migration/catalog/package changes during Phase 1B | Identical working tree to Phase 1A end state plus `DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md` | `0` |
