# DFarm — Phase 1B.1: Migration Design Correction Review Report

**Repository:** `Swiftify0099/DFarm`  
**Worktree:** `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init`  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD SHA:** `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8`  
**Ancestor Base SHA:** `d45ce0aafecfa88b30b54f015ecf1b021ab25064`  
**Mode:** AUDIT & DESIGN REVIEW ONLY (Zero SQL, catalog, backend, frontend, shared-type, or package edits made)  
**Target Reviewed:** [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md)

---

## 1. Git Safety Preflight & Repository Scope Confirmation

Before auditing, Git state and sibling branches/worktrees were verified read-only:

- **Current branch:** `feat/unified-dairy-operations-platform`
- **Current HEAD:** `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` (descendant of selected base `d45ce0aafecfa88b30b54f015ecf1b021ab25064`)
- **Untouched reference branches:**
  - `main`: `cdcb3878e05e5d810179ad836545ab3c1f8b8a46`
  - `feat/dfarm-trilingual-localization`: `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1`
- **Existing dirty / untracked work preserved intact before writing this report:**
  - 10 modified backend `.ts` files and 31 modified `services/backend/dist/*` build artifacts from Phase 1A
  - 2 untracked Phase 1A files
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md)
- **Inventory baseline:** 64 SQL files in `supabase/migrations/` (`001`–`065`, skipping `030` and `036`, with dual `031` including `031_quarantine`), zero `CREATE VIEW` / `MATERIALIZED VIEW` definitions across `supabase/migrations/*.sql`, and 431 `NUMERIC(` / `DECIMAL(` column/parameter/variable declarations scanned.
- **No destructive or mutating Git commands were run**, and zero code, migration SQL, or catalog files were touched.

---

## 2. Executive Summary of Corrections

The Phase 1B migration design for `066`–`069` correctly identified the missing constraint, ledger-widening, reversal, and RLS hardening areas, but reviewing it directly against `supabase/migrations/001`–`065`, backend application services, `packages/shared-types`, `packages/shared-validation`, and Phase 1A auth policies revealed **13 confirmed design/implementation defects** and **5 design concerns** that would cause runtime SQL failures, accounting overflows, broken immutability triggers, portal-isolation violations, or cross-tenant foreign-key bypasses if implemented verbatim.

| # | Review Area | Finding | Classification | Target Migration / Co-Change |
|---|---|---|---|---|
| 1.1 | Ledger & Monetary Precision | Widening `ledger_transactions.amount` & `ledger_entries.amount` omitted `customer_deductions.amount` (`009:103`), `customer_adjustments.amount` (`009:123`), and `019`/`047` SP local/param vars (`v_new_recovered`, `v_new_outstanding`, `v_final_amount`) | **CONFIRMED DEFECT** | `066`, `068` |
| 1.2 | Ledger & Monetary Precision | `dairy_cash_bank_entries.amount` (`063:16`) is `NUMERIC(12,2)` while `bulk_dispatch_settlements.amount` (`063:216`) is `NUMERIC(14,2)`, and `RetailAndBulkMilkSalesService.ts:998-1039` copies settlement amounts directly into cash/bank entries | **CONFIRMED DEFECT** | `067` |
| 1.3 | Ledger & Monetary Precision | Need explicit 3-tier precision boundary (`NUMERIC(10,2)` rates/unit amounts, `(12,2)` per-farmer ledger/bills/retail, `(14,2)` org-wide bulk/treasury) without silently widening unrelated unit/collection columns | **DESIGN CONCERN** | `066`–`069` Policy |
| 2.1 | Bulk Settlement & Conservation | Proposed `chk_bulk_disp_over_settled` exempted `'DISPATCHED'` and added `+ 0.01`, while `RetailAndBulkMilkSalesService.ts:978` permits settling `'DISPATCHED'` rows; missing strict `CANCELLED`/`REJECTED` settled-amount invariants | **CONFIRMED DEFECT** | `067` + `RetailAndBulkMilkSalesService.ts` |
| 2.2 | Bulk Settlement & Conservation | Proposed `ABS(accepted + rejected + shortage - dispatched) <= 0.010` omitted non-negative bounds on quantity columns (allowing negative shortages/rejections) and used coarse `0.010` instead of `0.001` | **CONFIRMED DEFECT** | `067` |
| 2.3 | Bulk Settlement & Conservation | Acceptance initializes `accepted_value = gross_dispatch_value` while `accepted_quantity_liters IS NULL` (`RetailAndBulkMilkSalesService.ts:789`), clamps excess deductions (`:878-879`), and allows editing accepted rows (`:863`) after settlement | **DESIGN CONCERN** | `067` + `RetailAndBulkMilkSalesService.ts` |
| 3.1 | Append-Only Support History | `dairy_support_ticket_history` paired `ON DELETE CASCADE` (`ticket_id`) and `ON DELETE SET NULL` (`actor_user_id`/`actor_customer_id`) with a `BEFORE UPDATE OR DELETE` immutability trigger — PG cascades/set-nulls trigger SQL `DELETE`/`UPDATE` and fail; same hazard if immutability trigger is added to `064` `annual_bonus_audit_logs` (`064:103`) | **CONFIRMED DEFECT** | `069`, `068` |
| 4.1 | Role & Portal Isolation | Phase 1B `approve_customer_advance` granted `SUPER_ADMIN` and `ACCOUNTANT` dairy approval rights, violating Phase 1A portal isolation and `permissions.ts`; legacy `019:424,554` checks only `v_actor.role` (ignores `user_role`), omits `PRIMARY_DAIRY_ADMIN`/`DAIRY_ADMIN`, omits `status = 'ACTIVE'` & org check | **CONFIRMED DEFECT** | `066` |
| 4.2 | Role & Portal Isolation | Backend guards (`AdvanceService.ts:410`, `AnnualBonusService.ts:560`, route helpers, `tenant-payment-context.ts:73-140` `ensureAuthorizedSuperAdminInTenantDb`) still grant `SUPER_ADMIN` dairy owner/approver bypasses | **CONFIRMED DEFECT** | Backend follow-up (post-1B.1) |
| 5.1 | Advance Reversal Accounting | Missing `'ADVANCE_RECOVERY_REVERSAL_DEBIT'` in `chk_ledger_txn_type` (`062:10-40`) blocks compensating ledger debits when reversing `MANUAL_CASH`/`MANUAL_ONLINE` recoveries | **CONFIRMED DEFECT** | `066` |
| 5.2 | Advance Reversal Accounting | Must preserve strict accounting asymmetry (`BILL_DEDUCTION` reversal updates `customer_advances` + marks recovery `REVERSED` without fake cash/ledger entries; `MANUAL_*` reversal posts compensating ledger debit + cash outflow idempotently) and status-scoped balance conservation | **DESIGN CONCERN** | `066` + `AdvanceService.ts` |
| 6.1 | Tenant Consistency & RLS | RLS alone is bypassed by `postgres`/`BYPASSRLS`/`SECURITY DEFINER`/direct `.query()`, `062`–`065` omitted `service_role_*` parity and left legacy `010` `rls_advances_*` active, and `020` bill item/adjustment tables lack `organization_id` and `tenant_session_*` policies | **CONFIRMED DEFECT** | `066`–`069` |
| 6.2 | Tenant Consistency & RLS | Single-column `REFERENCES parent(id)` FKs permit cross-tenant child->parent links (`OrgA` child -> `OrgB` parent) whenever RLS is bypassed; `users` FKs cannot be composite due to `051:9` nullable `users.organization_id` | **CONFIRMED DEFECT** | `066`–`069` |
| 7.1 | Execution Safety & Testing | Adding `chk_adv_status_outstanding` in `066` breaks `AdvanceService.ts:350` immediately because `requestAdvance` inserts `outstanding_amount = requestedAmount` on `PENDING_APPROVAL` rows; `019:368` has same mismatch | **CONFIRMED DEFECT** | `066` + `AdvanceService.ts` lockstep |
| 7.2 | Execution Safety & Testing | `020:264-287` `enforce_finalized_period_immutability` blocks cancelling a bill (`bills.routes.ts:425`) inside a `FINALIZED` period; `020` `uq_center_billing_period` ignores `CANCELLED` unlike `024:19` GiST `EXCLUDE` | **CONFIRMED DEFECT** | `069` |
| 7.3 | Execution Safety & Testing | Solo-owner maker-checker DB constraints vs `NULL` override reason (`AdvanceService.ts:426`, `AnnualBonusService.ts:574`) and `randomBytes(2)` document code collision pre-flight checks | **DESIGN CONCERN** | `066`–`069` + Services |
| 7.4 | Execution Safety & Testing | `pg-mem` harness (`PostgresPool.ts:440-469`, `TenantDatabaseManager.ts:1891-1922`) strips functions, triggers, `DO $$`, RLS, and `028` CHECKs and swallows SQL errors — real PostgreSQL test harness is mandatory | **CONFIRMED DEFECT** | Real PG Integration Harness |

---

## 3. Detailed Review Findings & Corrected SQL Designs

---

### Review 1: Ledger & Monetary Precision Policy

#### Issue 1.1 — Partial Widening Mismatch in Legacy Accounting Tables & SP Variables (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - `supabase/migrations/009*`: `customer_ledger_accounts.current_balance` (`NUMERIC(12,2)`, line 12), `ledger_transactions.amount` (`NUMERIC(10,2)`, line 31), `ledger_transactions.balance_after` (`NUMERIC(12,2)`, line 32), `ledger_entries.amount` (`NUMERIC(10,2)`, line 65), `customer_advances.(principal_amount, total_recovered_amount, outstanding_amount)` (`NUMERIC(10,2)`, lines 82, 84, 85), `customer_deductions.amount` (`NUMERIC(10,2)`, line 103), `customer_adjustments.amount` (`NUMERIC(10,2)`, line 123).
  - `supabase/migrations/019_customer_accounting_and_double_entry_ledger.sql`: lines 141, 403, 609–610 (`NUMERIC(10,2)` parameters and internal PL/pgSQL locals `v_new_recovered`, `v_new_outstanding`, `v_final_amount`).
  - `supabase/migrations/047*`: matching advance SP parameters/locals in `NUMERIC(10,2)`.
- **Root Cause:** Phase 1B widened `ledger_transactions.amount` and `ledger_entries.amount` (`009`) in `068` and `customer_advances` (`009`) in `066` to `NUMERIC(12,2)`, but overlooked:
  1. `customer_deductions.amount` (`009:103`) and `customer_adjustments.amount` (`009:123`), both `NUMERIC(10,2)` sources that post directly into `ledger_transactions.amount`.
  2. PL/pgSQL stored-procedure parameter types and internal variables (`v_new_recovered`, `v_new_outstanding`, `v_final_amount`) in `019`/`047`, which still truncate/overflow at `NUMERIC(10,2)` (`99,999,999.99`) even if the underlying table columns are `NUMERIC(12,2)`.

#### Issue 1.2 — `dairy_cash_bank_entries.amount` vs `bulk_dispatch_settlements.amount` Overflow Hazard (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - `supabase/migrations/063*`: `dairy_cash_bank_entries.amount` is `NUMERIC(12,2)` (line 16), whereas `bulk_dispatch_settlements.amount` is `NUMERIC(14,2)` (line 216).
  - [packages/shared-validation/src/index.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-validation/src/index.ts#L1286): `BulkDispatchSettlementSchema` permits single settlements up to `100,000,000` (`10^8`), and cumulative plant invoices fit `NUMERIC(14,2)`.
  - [RetailAndBulkMilkSalesService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/RetailAndBulkMilkSalesService.ts#L998-L1039): copies `bulk_dispatch_settlements.amount` directly into `dairy_cash_bank_entries.amount`.
- **Root Cause:** A valid bulk settlement exceeding `9,999,999,999.99` (`NUMERIC(12,2)` ceiling) — or if bulk ceilings expand toward `10^12 - 0.01` (`NUMERIC(14,2)`) — would pass `bulk_dispatch_settlements` and fail on `dairy_cash_bank_entries` insertion, rolling back settlement recording. Conversely, keeping `dairy_cash_bank_entries.amount` at `NUMERIC(14,2)` aligns all org-level treasury and bulk receivables consistently.

#### Issue 1.3 — Consistent 3-Tier Monetary Precision Policy (**DESIGN CONCERN**)
- **Verified Source Locations:** Scanned all 431 `NUMERIC(`/`DECIMAL(` occurrences in `supabase/migrations/*.sql`:
  - Unit rates & per-collection line items: `008:84` (`milk_collections.total_amount`), `014` (`feed_purchases`/`feed_sales` line unit prices), `054:86,120`, `063:56,132,170`, `064:20,23` (`NUMERIC(10,2)`).
  - Farmer/bill/retail columns: `009:12,32`, `020:90-109`, `021:34,83,131-137`, `054:121`, `059:74-75`, `062:71-72,130`, `063:57-59,101`, `064:71-76`, `065:8` (`NUMERIC(12,2)`).
  - Org-wide bulk / scheme / cash-running-balance / payroll totals: `016:237-241`, `056:113`, `063:171-175,216`, `064:29-30` (`NUMERIC(14,2)`).
- **Transaction & Posting Path Limits Check:**
  - **Milk collections (`008:84`):** Max `weight` is `NUMERIC(6,2)` (`9999.99`) so `weight * rate` stays comfortably inside `NUMERIC(10,2)` (< ₹10 crore per single weighing). **Do NOT silently widen `milk_collections`, `rate_per_liter`, or `014` feed unit prices.**
  - **Bulk milk dispatches (`063`):** Post only to `bulk_milk_dispatches`, `bulk_dispatch_settlements`, and `dairy_cash_bank_entries` (they do **not** post to farmer `ledger_transactions`).
  - **Retail sales / RFID linked debits / Advances / Annual Bonus (`062`–`064`):** Post **per-farmer** rows to `ledger_transactions` and `ledger_entries`. All per-farmer totals (`monthly_bills`, `customer_payouts`, `customer_ledger_accounts.current_balance`, `annual_bonus_allocations`) are `NUMERIC(12,2)` (`<= 9,999,999,999.99`).
  - **Dairy Cash/Bank Treasury (`dairy_cash_bank_entries`):** Receives org-level inflows from bulk plant settlements (`NUMERIC(14,2)`) as well as retail/advance inflows/outflows, so it belongs in Tier C (`NUMERIC(14,2)`).

#### Corrected SQL Design Recommendation (Precision)
1. **Standardized 3-Tier Policy (do not widen outside these tiers):**
   - **Tier A — `NUMERIC(10,2)` (Leave Untouched):** Unit rates, per-liter rates (`054`, `063`, `064`), `014` feed line unit prices, and single weighing `milk_collections.total_amount` (`008:84`).
   - **Tier B — `NUMERIC(12,2)` (Farmer / Individual Accounts, Bills, Retail, Bonus Allocations):**
     - In `066`: Widen `customer_advances.(principal_amount, total_recovered_amount, outstanding_amount)` (`009`), `customer_deductions.amount` (`009:103`), `customer_adjustments.amount` (`009:123`), and rewrite `019`/`047` SP signatures/locals (`v_new_recovered`, `v_new_outstanding`, `v_final_amount`) from `NUMERIC(10,2)` to `NUMERIC(12,2)`.
     - In `068`: Widen `ledger_transactions.amount` (`009:31`) and `ledger_entries.amount` (`009:65`) from `NUMERIC(10,2)` to `NUMERIC(12,2)`. (Note: `ledger_transactions.balance_after` and `customer_ledger_accounts.current_balance` are already `NUMERIC(12,2)`.)
   - **Tier C — `NUMERIC(14,2)` (Org-Wide Bulk Receivables, Treasury Entries, Scheme Totals):**
     - In `067`: Widen `dairy_cash_bank_entries.amount` (`063:16`) from `NUMERIC(12,2)` to `NUMERIC(14,2)`.
- **Data Migration Risk:** Zero views (`CREATE VIEW`/`MATERIALIZED VIEW`) depend on `009`, `062`, `063`, or `064` columns in the current schema, avoiding view-drop failures. However, `ALTER TABLE ... ALTER COLUMN ... TYPE NUMERIC(12,2)` / `NUMERIC(14,2)` acquires an `ACCESS EXCLUSIVE` lock and rewrites heap pages on populated tables; run inside maintenance windows with an explicit `SET LOCAL lock_timeout = '5s';`.

---

### Review 2: Bulk Settlement & Quantity Conservation Constraints

#### Issue 2.1 — `DISPATCHED` Bypass & Tolerant Rounding Loophole in `chk_bulk_disp_over_settled` (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L218): proposed `CHECK (status IN ('DISPATCHED', 'CANCELLED') OR settled_amount <= net_receivable_amount + 0.01)`.
  - [RetailAndBulkMilkSalesService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/RetailAndBulkMilkSalesService.ts#L978): blocks only `['CANCELLED', 'REJECTED']`, which allows `settleBulkDispatch()` on rows still in `'DISPATCHED'` status.
- **Root Cause:** Exempting `'DISPATCHED'` in `chk_bulk_disp_over_settled` lets pre-acceptance settlements exceed `net_receivable_amount` unchecked, and later plant acceptance with quality/shortage deductions can leave a row with `settled_amount > net_receivable_amount`. Adding `+ 0.01` permits intentional ₹0.01 over-settlements on `NUMERIC(14,2)` columns that already hold exact 2-decimal paise values. Furthermore, `'CANCELLED'` and `'REJECTED'` dispatches lacked a DB constraint guaranteeing `settled_amount = 0.00`.

#### Issue 2.2 — Quantity Conservation Permits Negative Quantities & Loose Tolerance (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L216): proposed `ABS(accepted + rejected + shortage - dispatched) <= 0.010` without checking `>= 0` on individual terms.
- **Root Cause:** Without `accepted_quantity_liters >= 0.000`, `rejected_quantity_liters >= 0.000`, and `shortage_liters >= 0.000`, negative `shortage_liters` or negative `rejected_quantity_liters` could offset inflated `accepted_quantity_liters` and still pass `ABS(...) <= 0.010`. Additionally, `0.010` is unnecessarily loose for `NUMERIC(12,3)` liter weights (`roundHalfUp(..., 3)` gives max rounding difference `<= 0.001`).

#### Issue 2.3 — Pre-Acceptance Default Values, Deduction Clamping & Mutable Acceptance After Settlement (**DESIGN CONCERN**)
- **Verified Source Locations:**
  - [RetailAndBulkMilkSalesService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/RetailAndBulkMilkSalesService.ts#L789): `createBulkDispatch` initializes `accepted_value = gross_dispatch_value` and `net_receivable_amount` while `accepted_quantity_liters IS NULL`.
  - [RetailAndBulkMilkSalesService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/RetailAndBulkMilkSalesService.ts#L863): `recordBulkDispatchAcceptance` only rejects `'CANCELLED'` and `'SETTLED'`, permitting overwriting acceptance quantities on `'PARTIALLY_ACCEPTED'` / `'ACCEPTED'` rows even after partial settlements exist.
  - [RetailAndBulkMilkSalesService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/RetailAndBulkMilkSalesService.ts#L878-L879): `netReceivable = Math.max(0, acceptedValue - deduction)`.

#### Corrected SQL Design Recommendation (`067`)
Replace the Phase 1B `067` bulk dispatch checks with the following exact constraint set (plus settlement state rules):

```sql
-- 1. Strict non-negativity for money and quantities
ALTER TABLE public.bulk_milk_dispatches
  ADD CONSTRAINT chk_bulk_disp_amounts_nonneg CHECK (
    gross_dispatch_value > 0.00
    AND accepted_value >= 0.00
    AND deduction_adjustment_amount >= 0.00
    AND net_receivable_amount >= 0.00
    AND settled_amount >= 0.00
  ),
  ADD CONSTRAINT chk_bulk_disp_qty_nonneg CHECK (
    dispatched_quantity_liters > 0.000
    AND (accepted_quantity_liters IS NULL OR accepted_quantity_liters >= 0.000)
    AND rejected_quantity_liters >= 0.000
    AND shortage_liters >= 0.000
  ),
  -- 2. Strict over-settlement prevention across ALL statuses (no DISPATCHED bypass, no +0.01)
  ADD CONSTRAINT chk_bulk_disp_over_settled CHECK (
    settled_amount <= net_receivable_amount
  ),
  -- 3. Cancellation and full rejection must carry zero settled amount
  ADD CONSTRAINT chk_bulk_disp_cancelled_settled CHECK (
    status <> 'CANCELLED' OR settled_amount = 0.00
  ),
  ADD CONSTRAINT chk_bulk_disp_rejected_invariants CHECK (
    status <> 'REJECTED' OR (
      COALESCE(accepted_quantity_liters, 0.000) = 0.000
      AND accepted_value = 0.00
      AND net_receivable_amount = 0.00
      AND settled_amount = 0.00
    )
  ),
  -- 4. Exact quantity conservation (dispatched vs accepted + rejected + shortage)
  ADD CONSTRAINT chk_bulk_disp_qty_conservation CHECK (
    (
      status IN ('DISPATCHED', 'CANCELLED')
      AND accepted_quantity_liters IS NULL
      AND rejected_quantity_liters = 0.000
      AND shortage_liters = 0.000
    )
    OR (
      accepted_quantity_liters IS NOT NULL
      AND ABS(
        (accepted_quantity_liters + rejected_quantity_liters + shortage_liters)
        - dispatched_quantity_liters
      ) <= 0.001
    )
  ),
  -- 5. Deduction cannot silently exceed accepted value once accepted
  ADD CONSTRAINT chk_bulk_disp_receivable_balance CHECK (
    accepted_quantity_liters IS NULL
    OR (
      deduction_adjustment_amount <= accepted_value
      AND ABS(net_receivable_amount - ROUND(accepted_value - deduction_adjustment_amount, 2)) <= 0.01
    )
  );
```

- **State & Settlement Rules:**
  - `DISPATCHED` -> may transition only to `ACCEPTED`, `PARTIALLY_ACCEPTED`, `REJECTED`, or `CANCELLED`. (**Open Decision #1:** confirm whether `settleBulkDispatch()` on `'DISPATCHED'` should be blocked cleanly in both `RetailAndBulkMilkSalesService.ts:978` and DB `CHECK (status <> 'DISPATCHED' OR settled_amount = 0.00)`, which is strongly recommended so settlements only occur against verified plant acceptance.)
  - `PARTIALLY_ACCEPTED` / `ACCEPTED` -> valid partial-settlement states (`0 <= settled_amount < net_receivable_amount`) and transitions cleanly to `'SETTLED'` when `settled_amount = net_receivable_amount`.
  - Acceptance updates must be blocked in `RetailAndBulkMilkSalesService.ts:863` (and/or via a DB `BEFORE UPDATE` trigger) if `OLD.settled_amount > 0.00`, unless settlements are reversed first.
- **Data Migration Risk:** Existing rows created before `067` where `deduction_adjustment_amount > accepted_value` or where `settled_amount > 0.00` while `'DISPATCHED'` must be audited in a `DO $$` pre-flight check before `ADD CONSTRAINT`.

---

### Review 3: Append-Only Support History Triggers vs Foreign Key Actions

#### Issue 3.1 — Trigger/FK Deadlock & Audit Mutation Hazard (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L255): proposed `dairy_support_ticket_history` with `ticket_id ... ON DELETE CASCADE`.
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L257): proposed `actor_user_id ... ON DELETE SET NULL` and `actor_customer_id ... ON DELETE SET NULL`.
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L277): paired those FKs with a `BEFORE UPDATE OR DELETE` append-only immutability trigger on `dairy_support_ticket_history`.
  - `supabase/migrations/064_annual_bonus_and_incentives.sql:103`: `annual_bonus_audit_logs.scheme_id` uses `ON DELETE CASCADE` (currently has no immutability trigger, so adding one without fixing the FK creates the same trap).
  - `supabase/migrations/065*:99-102`: `dairy_support_ticket_comments` references `tickets`, `users`, and `customers`.
- **Root Cause:** In PostgreSQL, referential actions (`ON DELETE CASCADE`, `ON DELETE SET NULL`) execute via internal `AFTER DELETE` triggers on the referenced table that run SQL `DELETE` or `UPDATE` statements against the child table. Those internal statements **fire `BEFORE UPDATE OR DELETE` triggers** on `dairy_support_ticket_history`. Consequently:
  1. Deleting a support ticket would fail abruptly with `APPEND_ONLY_VIOLATION` instead of cascading.
  2. Hard-deleting a staff `users` row or a `customers` row referenced by any history event would fail with `APPEND_ONLY_VIOLATION` because PostgreSQL attempts `UPDATE dairy_support_ticket_history SET actor_user_id = NULL`!

#### Corrected SQL Design Recommendation (`069` & `068`)
1. **Change Referential Actions to `ON DELETE RESTRICT` on Append-Only Child Tables (`069`):**
   - `dairy_support_ticket_history`:
     - `ticket_id ... REFERENCES public.dairy_support_tickets(id) ON DELETE RESTRICT` (paired with composite FK `(organization_id, ticket_id)` — see Review 6)
     - `actor_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT`
     - `actor_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT`
     - Add immutable denormalized actor attribution columns captured at insert time:
       - `actor_name VARCHAR(150) NOT NULL`
       - `actor_role VARCHAR(40) NOT NULL`
   - `dairy_support_ticket_attachments`:
     - `ticket_id ... ON DELETE RESTRICT` and `comment_id ... ON DELETE RESTRICT` (if keeping attachment metadata for closed-ticket compliance audit).
   - **Immutability trigger (`069`):**
     ```sql
     CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
     RETURNS TRIGGER
     LANGUAGE plpgsql
     AS $$
     BEGIN
       RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: % on %.% is prohibited',
         TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
         USING ERRCODE = '22000';
     END;
     $$;

     CREATE TRIGGER trg_support_ticket_history_immutable
       BEFORE UPDATE OR DELETE ON public.dairy_support_ticket_history
       FOR EACH ROW
       EXECUTE FUNCTION public.prevent_append_only_mutation();
     ```
2. **Apply the Same Fix to `annual_bonus_audit_logs` (`068`):**
   - Before attaching `prevent_append_only_mutation()` to `annual_bonus_audit_logs`, drop and recreate its `scheme_id` FK (`064:103`) with `ON DELETE RESTRICT` (composite `(organization_id, scheme_id)`), and add immutable `actor_name`/`actor_role` snapshot columns + `ON DELETE RESTRICT` on actor FK if FK-linked.
3. **Retention & Deactivation Strategy:**
   - Staff accounts (`users`) and farmers (`customers`) already use soft deactivation (`users.status = 'INACTIVE'`, `customers.is_deleted = TRUE`) and should never be hard-deleted when financial or support history exists (`ON DELETE RESTRICT` guarantees referential integrity).
   - Support tickets should transition to `status = 'CLOSED'` (plus optional archival metadata columns) instead of `DELETE`. Any future GDPR/regulatory purge of expired closed tickets must execute as an explicit, audited archival/partition-drop procedure rather than `ON DELETE CASCADE` over an append-only log.

---

### Review 4: Role Authorization & Portal Isolation

#### Issue 4.1 — Advance Stored-Procedure Approval Roles Contradict Phase 1A Policy (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L271): proposed allowing `'SUPER_ADMIN'` and `'ACCOUNTANT'` inside `approve_customer_advance`.
  - [DFARM_PHASE_1A_REGRESSION_AND_AUTH_READINESS_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PHASE_1A_REGRESSION_AND_AUTH_READINESS_REPORT.md): established strict separation between Platform Admin (`SUPER_ADMIN`, `PLATFORM_OPERATOR`) and Dairy Staff / Farmer auth flows.
  - [DoveOtpService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/otp/DoveOtpService.ts#L13-L26) & [authenticate.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/middleware/authenticate.ts#L158-L171): reject `SUPER_ADMIN` and `PLATFORM_OPERATOR` from dairy-side authentication & SSE streams.
  - [packages/shared-types/src/permissions.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/shared-types/src/permissions.ts#L420-L630):
    - `advances:approve` is granted ONLY to `PRIMARY_DAIRY_ADMIN` (`:420`), `DAIRY_OWNER` (`:479`), `DAIRY_ADMIN` (`:480`), `CENTER_MANAGER` (`:515`), `SUPERVISOR` (`:558`).
    - `ACCOUNTANT` (`:593-621`) intentionally holds `advances:disburse` and `advances:recover`, **not** `advances:approve` (duty separation between approval and cash disbursement).
    - `COLLECTION_OPERATOR` (`:586-587`) holds only `advances:read`/`advances:request`; `INVENTORY_MANAGER` (`:622-630`) holds zero advance permissions.
  - `supabase/migrations/019_customer_accounting_and_double_entry_ledger.sql:424,554`: legacy SPs inspect only `v_actor.role` (ignoring `v_actor.user_role`!), omit `PRIMARY_DAIRY_ADMIN` and `DAIRY_ADMIN`, include `SUPER_ADMIN`, and omit `v_actor.status = 'ACTIVE'` and `v_actor.organization_id = v_center.organization_id` checks.
  - [AccountAuthorityService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/security/AccountAuthorityService.ts#L92): authoritative role resolution uses `COALESCE` preference of `user_role` over legacy `role`.

#### Issue 4.2 — Backend Service & Route Bypass Leakage for `SUPER_ADMIN` (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [AdvanceService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AdvanceService.ts#L410) (`isOwner`) and [AnnualBonusService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AnnualBonusService.ts#L560) (`isOwner`) currently treat `SUPER_ADMIN` as equivalent to a dairy owner during maker-checker self-approval checks.
  - [ledger.routes.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/ledger.routes.ts#L307), [bills.routes.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/bills.routes.ts#L395), [bonus.routes.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/bonus.routes.ts#L26), [dairy-sales.routes.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/dairy-sales.routes.ts#L361), [support.routes.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/support.routes.ts#L27), and [tenant-payment-context.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/modules/payments/tenant-payment-context.ts#L73-L140) (`ensureAuthorizedSuperAdminInTenantDb`) retain legacy patterns allowing `SUPER_ADMIN` org-header overrides or projecting platform super admins into tenant `users` tables. (Note: `modules/ledger/` is unmounted legacy code; live advance routes call `AdvanceService` directly.)

#### Corrected SQL & Architecture Policy (`066` + Backend Follow-Up)
1. **Strict Dairy Staff Role Resolution inside SPs (`066`):**
   Every dairy financial SP (`approve_customer_advance`, `reject_customer_advance`, `post_customer_advance`, `recover_customer_advance`, `reverse_bill_advance_recoveries`) MUST resolve the caller's role and active status using the canonical rule matching `AccountAuthorityService.ts:92`:
   ```sql
   v_effective_role := COALESCE(UPPER(NULLIF(TRIM(v_actor.user_role), '')), UPPER(TRIM(v_actor.role)));

   IF v_actor.id IS NULL OR UPPER(COALESCE(v_actor.status, '')) <> 'ACTIVE' THEN
     RAISE EXCEPTION 'FORBIDDEN_INACTIVE_ACTOR';
   END IF;

   IF v_actor.organization_id IS DISTINCT FROM v_target_org_id THEN
     RAISE EXCEPTION 'FORBIDDEN_CROSS_TENANT_ACTOR';
   END IF;
   ```
2. **Exact Function-Level Role Matrix:**
   - `approve_customer_advance` & `reject_customer_advance`: `('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR')` — **excludes** `ACCOUNTANT`, `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`, `FARMER_CUSTOMER`, `SUPER_ADMIN`, `PLATFORM_OPERATOR`.
   - `post_customer_advance` (disbursement) & `recover_customer_advance`: `('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT')` — **excludes** `SUPERVISOR` (cannot disburse/recover per `permissions.ts:555-558`), `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`, `SUPER_ADMIN`, `PLATFORM_OPERATOR`.
   - `request_customer_advance`: active farmer (`customers`) or staff with advance-request authority (`PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, `DAIRY_ADMIN`, `CENTER_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`, `ACCOUNTANT`).
3. **Separate Exceptional Platform-Level Emergency Workflow (Explicitly Isolated):**
   - `SUPER_ADMIN` (never `PLATFORM_OPERATOR`) has **zero standing dairy approval authority** in `066`–`069` SPs.
   - Any future extraordinary platform break-glass action MUST be isolated into a dedicated emergency endpoint/procedure that requires ALL of:
     1. An active, unrevoked, non-expired `support_diagnostic_sessions` record (`supabase/migrations/033*`: lines 25–42) with `authorized_scope = 'EMERGENCY_SUPPORT'`, explicit ticket/justification reference, and explicit second-person dairy-owner authorization or break-glass consent flag;
     2. Dual immutable audit entries (`platform_audit_logs` on the control plane + `audit_logs` on the tenant DB) stamped with `session_id` and `emergency_justification`;
     3. Never adding `'SUPER_ADMIN'` into routine dairy role arrays or silently projecting a platform admin into a tenant `users` row (`ensureAuthorizedSuperAdminInTenantDb` should be deprecated/removed — see Open Decision #4).

---

### Review 5: Advance Reversal Accounting & Idempotency

#### Issue 5.1 — Missing `'ADVANCE_RECOVERY_REVERSAL_DEBIT'` Check Value (`CONFIRMED DEFECT`)
- **Verified Source Locations:**
  - `supabase/migrations/062*`: lines 10–40 (`chk_ledger_txn_type` on `ledger_transactions.transaction_type`).
  - [AdvanceService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AdvanceService.ts#L786-L872): creates `ADVANCE_RECOVERY_CREDIT` ledger transactions and `ADVANCE_RECOVERY_RECEIPT` cash inflows on manual recoveries (`MANUAL_CASH`, `MANUAL_ONLINE`).
- **Root Cause:** `chk_ledger_txn_type` (`062:10-40`) does not include `'ADVANCE_RECOVERY_REVERSAL_DEBIT'`. Reversing a bounced/voided `MANUAL_CASH` or `MANUAL_ONLINE` advance recovery while writing a compensating debit to `ledger_transactions` would violate `chk_ledger_txn_type` and abort the reversal transaction.

#### Issue 5.2 — Accounting Asymmetry, Repeated Bill Cancellation, Partial/Full Reversal & Historical Immutability (**DESIGN CONCERN**)
- **Verified Accounting Mechanics:**
  - At advance disbursement (`post_customer_advance`), `CUSTOMER_ADVANCE_DEBIT` already decreases `customer_ledger_accounts.current_balance` once.
  - **`BILL_DEDUCTION` / `LEDGER_OFFSET` recoveries:** Deduct against the customer's monthly bill payable and intentionally store `ledger_transaction_id = NULL` and `cash_ledger_entry_id = NULL` on `customer_advance_recoveries` (`AdvanceService.ts:786-872`) so `current_balance` is not debited twice.
    - **When reversing a `BILL_DEDUCTION` recovery (bill cancellation):** Restore `customer_advances.total_recovered_amount -= r.amount`, `outstanding_amount += r.amount`, restore `status = 'ACTIVE'` if `status = 'FULLY_RECOVERED'`, and mark the recovery row `status = 'REVERSED'`. **Do NOT emit a `ledger_transactions` debit or `dairy_cash_bank_entries` outflow** — doing so would fabricate a duplicate debit/cash outflow. (Bill cancellation itself handles any bill-level ledger reversal separately.)
  - **`MANUAL_CASH` / `MANUAL_ONLINE` / cash-receipt recoveries:** Paid by the customer at the counter/bank, posting `ADVANCE_RECOVERY_CREDIT` (`ledger_transactions`) and `INFLOW` / `ADVANCE_RECOVERY_RECEIPT` (`dairy_cash_bank_entries`).
    - **When reversing a manual recovery (void / cheque or UPI bounce):** Atomically in one transaction:
      1. Mark the historical `customer_advance_recoveries` row `status = 'REVERSED'` (never delete or overwrite its `amount`).
      2. Restore `customer_advances` (`total_recovered_amount -= r.amount`, `outstanding_amount += r.amount`, `'FULLY_RECOVERED' -> 'ACTIVE'`).
      3. Insert a compensating `ledger_transactions` row (`transaction_type = 'ADVANCE_RECOVERY_REVERSAL_DEBIT'`, `reference_entity = 'ADVANCE_RECOVERY'`, `reference_id = recovery.id`) with balanced `ledger_entries` (`CUSTOMER_PAYABLE` DEBIT + `CASH_BANK` CREDIT) adjusting `customer_ledger_accounts.current_balance`.
      4. Insert a compensating `dairy_cash_bank_entries` `'OUTFLOW'` row (`entry_type = 'ADVANCE_RECOVERY_REVERSAL'`, `reversed_entry_id = recovery.cash_ledger_entry_id`, referencing the original cash receipt row).

#### Corrected SQL Design Recommendation (`066` & `067`)
1. **Expand `062`/`063` CHECK constraints in `066` / `067`:**
   - Extend `chk_ledger_txn_type` to include `'ADVANCE_RECOVERY_REVERSAL_DEBIT'`.
   - Ensure `dairy_cash_bank_entries` allows `entry_type = 'ADVANCE_RECOVERY_REVERSAL'` and stores `reversed_entry_id UUID` (unique partial index `WHERE reversed_entry_id IS NOT NULL` to prevent double cash-entry reversal).
   - Ensure `customer_advance_recoveries` has:
     - `status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED'))`
     - `reversed_at TIMESTAMPTZ`, `reversed_by UUID REFERENCES public.users(id)`, `reversal_reason TEXT`, `reversal_idempotency_key VARCHAR(120)`
     - `reversal_ledger_transaction_id UUID REFERENCES public.ledger_transactions(id)`
     - `reversal_cash_entry_id UUID REFERENCES public.dairy_cash_bank_entries(id)`
     - Partial unique index: `UNIQUE (organization_id, reversal_idempotency_key) WHERE reversal_idempotency_key IS NOT NULL`.
     - Append-only/state-transition trigger on `customer_advance_recoveries`: prohibit `DELETE`, prohibit modifying `amount`/`recovery_mode`/`advance_id`/`reference_bill_id`, and allow `UPDATE` **only** for valid `OLD.status = 'POSTED' -> NEW.status = 'REVERSED'`.
2. **Status-Scoped Advance Conservation Invariant (`chk_adv_recovery_accounting` & `chk_adv_status_outstanding`):**
   - For `status IN ('PENDING_APPROVAL', 'REJECTED')`: `total_recovered_amount = 0.00 AND outstanding_amount = 0.00`.
   - For `status IN ('APPROVED', 'ACTIVE', 'FULLY_RECOVERED')`: `principal_amount > 0.00 AND total_recovered_amount >= 0.00 AND outstanding_amount >= 0.00 AND total_recovered_amount + outstanding_amount = principal_amount`.
   - For `status = 'FULLY_RECOVERED'`: `outstanding_amount = 0.00`.
   - For `status = 'WRITTEN_OFF'`: `outstanding_amount = 0.00 AND total_recovered_amount <= principal_amount` (recording any write-off amount cleanly rather than violating sum equality).
3. **Deterministic, Deadlock-Free & Idempotent `reverse_bill_advance_recoveries` (`066`):**
   - Inputs: `(p_bill_id UUID, p_actor_id UUID, p_reason TEXT, p_idempotency_key VARCHAR DEFAULT NULL)`.
   - Behavior:
     1. Lock `monthly_bills` row `FOR UPDATE`; require `bill_status = 'CANCELLED'`.
     2. Validate active dairy actor & `organization_id` match (per Review 4 policy).
     3. Verify `reversal_idempotency_key` does not conflict across another bill.
     4. Lock all matching recoveries `WHERE reference_bill_id = p_bill_id AND recovery_mode = 'BILL_DEDUCTION' AND status = 'POSTED' ORDER BY id ASC FOR UPDATE`.
     5. Lock distinct parent `customer_advances` rows `ORDER BY id ASC FOR UPDATE` (sorted UUID lock order prevents deadlocks across partial/multi-advance bills).
     6. Loop over each recovery: mark `'REVERSED'`, decrement `total_recovered_amount`, increment `outstanding_amount`, restore `'FULLY_RECOVERED' -> 'ACTIVE'`.
     7. **Repeated cancellation (`POST /bills/:billId/cancel` called twice):** second call locks 0 `'POSTED'` recovery rows and returns an idempotent no-op (`reversed_count = 0, reversed_amount = 0.00`) without altering balances twice.

---

### Review 6: Tenant Consistency & Row-Level Security (RLS) Architecture

#### Issue 6.1 — Why RLS Alone Is Insufficient (`048`, `062`–`065`, `010`, `020`) (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - `supabase/migrations/048*:332-356`: `public.current_app_org_id()` reads session GUCs (`app.current_organization_id` / JWT claims).
  - [PostgresPool.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts#L350-L750) & [TenantDatabaseManager.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts#L1450-L1930): migration runner and `TenantDatabaseManager` pool often connect as table owner / `postgres` / `BYPASSRLS` role, and plain `tenantDb.query()` calls (outside `withTransaction()`) do not execute `setTenantTransactionContext()`, so `current_app_org_id()` returns `NULL`.
  - `supabase/migrations/062*`–`065*`: omitted `service_role_*` policies, and `062` left legacy `010` policies (`rls_advances_select`, `rls_advances_modify`) active on `customer_advances`.
  - `supabase/migrations/020*` (`monthly_bill_items`, `monthly_bill_adjustments`) and `supabase/migrations/054*` (`dairy_sales_ledger_entries`): child tables lack an `organization_id` column and rely only on legacy `auth.uid()` RLS policies rather than `tenant_session_*`.

#### Issue 6.2 — Cross-Tenant Foreign Key Bypass Across Parent–Child Edges (**CONFIRMED DEFECT**)
- **Root Cause:** Every foreign key across `002`–`065` references single-column `(id)`. Whenever RLS is bypassed (`service_role`, `postgres` owner, `SECURITY DEFINER` SPs, or a query missing `WHERE organization_id = ...`), a bug or tampered payload can insert `child (organization_id = OrgA, parent_id = <OrgB parent UUID>)` and PostgreSQL will accept it.

#### Corrected SQL Design Recommendation (`066`–`069`)
1. **Composite Tenant-Scoped Foreign Keys (`MATCH SIMPLE`):**
   - Add `UNIQUE (organization_id, id)` constraints on tenant parent tables (`066`–`069`):
     - `dairy_centers`, `customers`, `monthly_bills`, `billing_periods`, `ledger_transactions`, `customer_advances`, `dairy_cash_bank_entries`, `retail_milk_sales`, `bulk_milk_buyers`, `bulk_milk_dispatches`, `annual_bonus_schemes`, `dairy_support_tickets`, `dairy_support_ticket_comments`, `dairy_kb_articles`, `dairy_sales_ledger_journals` (`054`).
   - Replace/supplement child FKs with composite FKs `FOREIGN KEY (organization_id, <fk_col>) REFERENCES public.<parent>(organization_id, id)`:
     - **`066`:** `customer_advances` (`customers`, `dairy_centers`, `ledger_transactions`), `customer_advance_recoveries` (`customer_advances`, `customers`, `monthly_bills` with `MATCH SIMPLE`, `ledger_transactions` with `MATCH SIMPLE`, `dairy_cash_bank_entries` with `MATCH SIMPLE`). *(Because PostgreSQL `MATCH SIMPLE` is the default, nullable columns like `center_id` or `reference_bill_id` allow `NULL` without blocking optional links, while strictly rejecting any non-`NULL` cross-org parent UUID!)*
     - **`067`:** `retail_milk_sales` (`dairy_centers`, `customers`, `ledger_transactions`, `dairy_cash_bank_entries`), `retail_milk_sale_returns` (`retail_milk_sales`, `ledger_transactions`, `dairy_cash_bank_entries`), `bulk_milk_dispatches` (`dairy_centers`, `bulk_milk_buyers`), `bulk_dispatch_settlements` (`bulk_milk_dispatches`, `bulk_milk_buyers`, `dairy_cash_bank_entries`), `dairy_sales_ledger_entries` (after adding & backfilling `organization_id` from `dairy_sales_ledger_journals`).
     - **`068`:** `annual_bonus_allocations` (`annual_bonus_schemes`, `customers`, `ledger_transactions`), `annual_bonus_audit_logs` (`annual_bonus_schemes`).
     - **`069`:** `dairy_support_tickets` (`customers`, `dairy_centers`), `dairy_support_ticket_comments` (`dairy_support_tickets`), `dairy_support_ticket_history` (`dairy_support_tickets`), `dairy_support_ticket_attachments` (`dairy_support_tickets`, `dairy_support_ticket_comments`), `monthly_bill_items` & `monthly_bill_adjustments` (after adding & backfilling `organization_id` from `monthly_bills`).
   - **Critical Exception — `users` FKs Must Remain Single-Column (`REFERENCES public.users(id)`):** Verified `supabase/migrations/051*:9` allows `users.organization_id IS NULL` for platform/global records in shared-DB mode. Putting `(organization_id, actor_user_id)` as a composite FK against `users` would break NULL-org edge cases; enforce actor-organization equivalence explicitly inside SPs and service queries instead.
2. **RLS Parity, Legacy Policy Cleanup & Runtime Non-`BYPASSRLS` Hardening:**
   - Drop conflicting `010` policies (`rls_advances_select`, `rls_advances_modify`) in `066` and `020` `auth.uid()` policies on `monthly_bill_*` in `069`.
   - Ensure consistent `tenant_session_*` (`TO PUBLIC` scoped by `organization_id = public.current_app_org_id()`) AND `service_role_*` (`TO service_role USING (true) WITH CHECK (true)`) across `062`–`069` tables (including newly tenant-columned `monthly_bill_items`, `monthly_bill_adjustments`, and `dairy_sales_ledger_entries`).
   - Run pre-flight `DO $$` cross-org check before adding each composite FK so any orphaned/cross-tenant historical rows are surfaced clearly rather than failing mid-transaction with an opaque FK violation.
   - Recommend running backend application queries under a **non-superuser, non-`BYPASSRLS` runtime DB role** with `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` (and optionally `FORCE ROW LEVEL SECURITY` once application transactions consistently call `setTenantTransactionContext()`).

---

### Review 7: Migration Execution Safety & Real PostgreSQL Integration Harness

#### Issue 7.1 — Immediate Runtime Breakage Between `066` (`chk_adv_status_outstanding`) and `AdvanceService.ts:350` (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [AdvanceService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AdvanceService.ts#L350): inserts `outstanding_amount = requestedAmount` (`$6`) alongside `status = 'PENDING_APPROVAL'`.
  - `supabase/migrations/019_customer_accounting_and_double_entry_ledger.sql:368`: same pre-approval `outstanding_amount` initialization pattern.
- **Root Cause:** Adding `CHECK (status NOT IN ('PENDING_APPROVAL', 'REJECTED') OR outstanding_amount = 0.00)` in `066` without simultaneously deploying a backend fix to `AdvanceService.ts:350` (inserting `0.00` until disbursement) AND running a pre-constraint data normalization (`UPDATE public.customer_advances SET outstanding_amount = 0.00 WHERE status IN ('PENDING_APPROVAL', 'REJECTED') AND outstanding_amount <> 0.00`) + updating `019:368` inside `066` will break `POST /advances/request` in production immediately.

#### Issue 7.2 — Bill Cancellation Trigger & Billing Period Uniqueness Conflicts in `020` (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - `supabase/migrations/020*:264-287`: `enforce_finalized_period_immutability` blocks updates on `monthly_bills` inside `FINALIZED` periods unless only payment columns change and `version` increments (`NEW.bill_status <> 'FINALIZED'` triggers rejection).
  - [bills.routes.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/bills.routes.ts#L425): bill cancellation updates `bill_status = 'CANCELLED'` without incrementing `version`.
  - `supabase/migrations/024*:19`: `ex_billing_periods_no_overlap` GiST `EXCLUDE` already exempts `'CANCELLED'`, whereas `020`'s unconditional `uq_center_billing_period` still collides with cancelled periods.
- **Corrected SQL Design (`069`):**
  1. Update `enforce_finalized_period_immutability()` in `069` to explicitly permit transitioning `OLD.bill_status <> 'CANCELLED' AND NEW.bill_status = 'CANCELLED' AND NEW.amount_paid = 0.00` (with cancellation metadata) while maintaining finalized immutability for all other mutations.
  2. Drop unconditional `uq_center_billing_period` and replace it with partial unique index `uidx_billing_periods_active_range ... WHERE status <> 'CANCELLED'`.
  3. Add partial unique index `uidx_monthly_bills_active_customer_period ON public.monthly_bills(organization_id, billing_period_id, customer_id) WHERE bill_status <> 'CANCELLED'`.
  4. Run a `DO $$` duplicate check prior to index creation on `billing_periods` and `monthly_bills` so duplicate historical active rows fail cleanly with actionable diagnostics.

#### Issue 7.3 — Maker-Checker Override Coupling & `randomBytes(2)` Code Collisions (**DESIGN CONCERN**)
- **Verified Source Locations:**
  - [AdvanceService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AdvanceService.ts#L426) & [AnnualBonusService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/AnnualBonusService.ts#L574): when a solo owner/admin self-approves (`otherApprovers === 0`), the backend currently leaves override reason `NULL`. Adding a strict DB check requiring `maker_checker_override_reason IS NOT NULL` on `approved_by = created_by` would reject legitimate solo-owner operations unless coordinated (Open Decision #3).
  - Retail `sale_code`, `challan_number`, `invoice_number`, and `ticket_number` currently derive from `randomBytes(2)` (only 65,536 values/day), so adding tenant-scoped `UNIQUE` constraints in `067`/`069` MUST run `DO $$` pre-flight duplicate scans first and pair with a backend upgrade to sequences or `randomBytes(4)`.

#### Issue 7.4 — Existing `pg-mem` Test Harness Blind Spots (**CONFIRMED DEFECT**)
- **Verified Source Locations:**
  - [PostgresPool.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts#L440-L469) & [TenantDatabaseManager.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts#L1891-L1922) & [test-harness.mjs](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/test-harness.mjs): strip PL/pgSQL functions, `DO $$` blocks, triggers, RLS enablement, RLS policies, `GRANT`s, and `CHECK` constraints on `028`, split SQL crudely, and silently swallow SQL errors.
  - [packages/database/src/runner.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/runner.ts) (`executeMigrationTrackCore`) & [packages/database/src/catalog.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts): provide the actual production checksummed migration runner and catalog.
- **Why `pg-mem` Cannot Validate `066`–`069`:** Practically every Phase 1B.1 security and integrity safeguard — composite FKs under RLS, `BEFORE UPDATE OR DELETE` immutability triggers, `enforce_finalized_period_immutability`, `approve_customer_advance`/`reverse_bill_advance_recoveries` PL/pgSQL execution, `SET LOCAL app.current_organization_id`, and strict `CHECK` constraints — is stripped out or unexecuted in `pg-mem`.
- **Sequence & Catalog Dependencies Confirmed:** `062` -> `063` -> `064` -> `065` -> `066` -> `067` -> `068` -> `069` executes cleanly in strict order (since `065` is already applied; `066` alters `009`/`019`/`047`/`062`/`063`, `067` alters `054`/`063`, `068` alters `009`/`064`, `069` alters `020`/`024`/`065`). When implemented, [packages/database/src/catalog.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts), `testMigrationFiles` lists in `PostgresPool.ts` & `TenantDatabaseManager.ts`, and `supabase/full_schema.sql` must be updated in lockstep.

---

## 4. Real PostgreSQL Integration Test Harness Design

Environment tools confirmed available locally: Node `v22.20.0`, `supabase` CLI `3.1.0`, and `docker.exe` at `C:\Program Files\Docker\Docker\resources\bin\docker.exe` *(Docker daemon running state was not probed in this read-only audit)*.

### Harness Architecture (`scripts/test-migrations-pg.mjs` or `services/backend/tests/real-postgres-migrations.test.mjs`)

1. **PostgreSQL Lifecycle:**
   - Connect to `TEST_POSTGRES_URL` if set, otherwise launch an ephemeral `postgres:16-alpine` container via Docker (or `supabase start` ephemeral instance) with a unique database per track:
     - `dfarm_test_control_plane`
     - `dfarm_test_tenant_a` (contains `Org A` and `Org B` multi-tenant rows)
     - `dfarm_test_tenant_b`
   - Execute full tracks from `001` through `069` using `executeMigrationTrackCore` from `@dfarm/database` directly via `pg` (never `.split(';')` sanitization), plus test a non-superuser runtime role (`dfarm_app_runtime` with `NOBYPASSRLS`) for RLS verification.
2. **Mandatory Automated PostgreSQL Test Cases:**
   - **Migration Runner & Catalog Integrity:**
     1. Full `001`–`069` cold execution on control plane + two tenant databases with zero swallowed errors.
     2. Re-running `executeMigrationTrackCore` is strictly idempotent (`0` re-applied migrations) and skips `031_quarantine`.
     3. Tampering a migration file checksum fails closed before altering schema.
     4. Pre-flight `DO $$` guard aborts cleanly when duplicate active billing periods, duplicate document codes, or cross-org child rows exist.
   - **Monetary Precision & Boundaries:**
     5. Insert `999999999.99` (`NUMERIC(12,2)` beyond old `10,2`) into `customer_advances`, `customer_deductions`, `customer_adjustments`, `ledger_transactions`, and `ledger_entries` via `post_customer_advance` / SP paths — succeeds.
     6. Insert `99999999999.99` (`NUMERIC(14,2)`) into `bulk_dispatch_settlements` and settle directly into `dairy_cash_bank_entries` (`067`) — succeeds without `12,2` overflow.
   - **Bulk Settlement & Quantity Conservation (`067`):**
     7. Attempt `settled_amount > net_receivable_amount` on `'DISPATCHED'`, `'PARTIALLY_ACCEPTED'`, and `'ACCEPTED'` rows — all rejected by `chk_bulk_disp_over_settled`.
     8. Attempt `status = 'CANCELLED'` or `'REJECTED'` with `settled_amount > 0.00` — rejected.
     9. Attempt negative `rejected_quantity_liters` or `shortage_liters` (`-5.000` with `accepted = dispatched + 5`) — rejected by `chk_bulk_disp_qty_nonneg`.
     10. Accept partial quantity (`accepted + rejected + shortage = dispatched` within `0.001`), settle partially (`PARTIALLY_ACCEPTED`), then settle remainder -> `'SETTLED'`.
   - **Append-Only Support & Bonus Audit History (`068`, `069`):**
     11. Attempt `UPDATE` or `DELETE` on `dairy_support_ticket_history` and `annual_bonus_audit_logs` — both raise `22000` (`APPEND_ONLY_VIOLATION`).
     12. Attempt `DELETE` on a `dairy_support_tickets` parent row, an actor `users` row, or a `customers` row referenced by ticket history — all blocked cleanly by `ON DELETE RESTRICT` without hitting append-only cascade deadlock; verify denormalized `actor_name`/`actor_role` preserved.
   - **Role & Portal Isolation (`066`):**
     13. Call `approve_customer_advance` as `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `ACCOUNTANT`, `COLLECTION_OPERATOR`, `INVENTORY_MANAGER`, `FARMER_CUSTOMER`, an `INACTIVE` `DAIRY_OWNER`, and an active `DAIRY_OWNER` from `Org B` — **all 8 rejected**.
     14. Call `approve_customer_advance` as active `Org A` user with `user_role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR')` (including when legacy `role` column differs) — **succeeds**.
     15. Call `post_customer_advance` / `recover_customer_advance` as `SUPERVISOR` -> rejected; as active `Org A` `ACCOUNTANT` / `CENTER_MANAGER` / `DAIRY_ADMIN` / `DAIRY_OWNER` / `PRIMARY_DAIRY_ADMIN` -> succeeds.
   - **Advance Recovery Reversals & Finalized Period Bills (`066`, `069`):**
     16. Approve -> disburse (`1000.00`) -> post `BILL_DEDUCTION` (`400.00`) + `MANUAL_CASH` (`200.00`) -> reverse `BILL_DEDUCTION` via `reverse_bill_advance_recoveries` (`066`) -> verify `outstanding_amount = 800.00`, zero new ledger debit / cash outflow added for `BILL_DEDUCTION`, and repeated second call is an exact no-op (`0` double-restoration).
     17. Reverse `MANUAL_CASH` recovery -> verify `outstanding_amount = 1000.00`, `ADVANCE_RECOVERY_REVERSAL_DEBIT` ledger transaction + balanced entries created, and `ADVANCE_RECOVERY_REVERSAL` cash outflow entry created; retry with same `reversal_idempotency_key` is idempotent.
     18. Cancel an unpaid bill inside a `FINALIZED` billing period (`069`) -> succeeds (`bill_status = 'CANCELLED'`); cancel an already paid bill inside a `FINALIZED` period -> still blocked by `enforce_finalized_period_immutability`.
   - **Multi-Tenant Isolation & Composite FKs (`066`–`069`):**
     19. Using `dfarm_app_runtime` (`NOBYPASSRLS`): query under `SET LOCAL app.current_organization_id = '<OrgA>'` vs `'<OrgB>'` vs unset (`NULL`) across `062`–`069`, `monthly_bill_items`, `monthly_bill_adjustments`, and `dairy_sales_ledger_entries` — `OrgA` cannot see or write `OrgB`, unset context returns 0 rows.
     20. Bypassing RLS as table owner, attempt `INSERT` of `customer_advance_recoveries`, `bulk_dispatch_settlements`, `annual_bonus_allocations`, or `dairy_support_tickets` with `organization_id = OrgA` and parent UUID belonging to `OrgB` — **rejected by PostgreSQL composite FK constraint**.

---

## 5. Final Corrected 066–069 Migration Plan

> **Pre-Implementation Lockstep Requirement:** Before deploying `066`–`069`, fix `AdvanceService.ts:350` (`outstanding_amount = 0.00` on `PENDING_APPROVAL`), update maker-checker / `SUPER_ADMIN` bypass checks (`AdvanceService.ts:410`, `AnnualBonusService.ts:560`, `tenant-payment-context.ts`, route helpers) per Open Decisions, and add pre-flight `DO $$` data checks inside each migration.

### Migration 066 — `066_customer_advances_integrity_and_reversal.sql`
- **Scope:** Customer Advances, Recoveries, Legacy SP Role/Precision Alignment, Advance Reversal Accounting.
- **Objects & Changes:**
  - Pre-flight `DO $$` checks: normalize `PENDING_APPROVAL`/`REJECTED` `outstanding_amount = 0.00`, check negative/unbalanced existing rows, verify zero cross-org links.
  - Widen `customer_advances.(principal_amount, total_recovered_amount, outstanding_amount)`, `customer_deductions.amount`, `customer_adjustments.amount` (`009`) from `NUMERIC(10,2)` -> `NUMERIC(12,2)` (`lock_timeout = '5s'`).
  - Add recovery reversal columns on `customer_advance_recoveries` (`reversed_at`, `reversed_by`, `reversal_reason`, `reversal_idempotency_key`, `reversal_ledger_transaction_id`, `reversal_cash_entry_id`) + append/state-transition trigger (no `DELETE`, only `POSTED -> REVERSED`).
  - Extend `chk_ledger_txn_type` (`062`) with `'ADVANCE_RECOVERY_REVERSAL_DEBIT'`.
  - Add status-scoped checks `chk_adv_status_outstanding` and `chk_adv_recovery_accounting`.
  - Add `UNIQUE (organization_id, id)` on parent tables (`customers`, `dairy_centers`, `ledger_transactions`, `customer_advances`, `monthly_bills`, `dairy_cash_bank_entries`) and composite FKs `(organization_id, <fk>)` (`MATCH SIMPLE`) on `customer_advances` and `customer_advance_recoveries` (`users` FKs remain single-column).
  - Replace `019`/`047` advance SPs (`request_customer_advance`, `approve_customer_advance`, `reject_customer_advance`, `post_customer_advance`, `recover_customer_advance`) with `NUMERIC(12,2)` variables (`v_new_recovered`, `v_new_outstanding`, `v_final_amount`), `COALESCE(user_role, role)` + `ACTIVE` + same-org enforcement, **excluding `SUPER_ADMIN`, `PLATFORM_OPERATOR`, and `ACCOUNTANT` from approval**, and enforcing `SUPERVISOR` exclusion from disbursement/recovery.
  - Add `reverse_bill_advance_recoveries(p_bill_id, p_actor_id, p_reason, p_idempotency_key)` + manual recovery reversal integrity (compensating ledger debit + cash outflow only for cash/online modes).
  - Drop conflicting legacy `010` `rls_advances_*` policies; enforce `tenant_session_*` + `service_role_*` parity.

### Migration 067 — `067_retail_bulk_milk_sales_integrity_and_treasury.sql`
- **Scope:** Retail Milk Sales, Bulk Dispatch Conservation & Settlement Safety, Treasury Precision Alignment.
- **Objects & Changes:**
  - Pre-flight `DO $$` checks: scan duplicate tenant `sale_code`/`challan_number`/`invoice_number`, excess deductions (`deduction_adjustment_amount > accepted_value`), pre-acceptance `settled_amount > 0`, and cross-org child links.
  - Widen `dairy_cash_bank_entries.amount` (`063:16`) from `NUMERIC(12,2)` -> `NUMERIC(14,2)`, add reversal support (`entry_type = 'ADVANCE_RECOVERY_REVERSAL'`, `reversed_entry_id`, partial unique index), aligning bulk settlement inflows (`063:216`).
  - Add `chk_bulk_disp_amounts_nonneg`, `chk_bulk_disp_qty_nonneg`, strict `chk_bulk_disp_over_settled CHECK (settled_amount <= net_receivable_amount)`, `chk_bulk_disp_cancelled_settled`, `chk_bulk_disp_rejected_invariants`, `chk_bulk_disp_qty_conservation` (`<= 0.001`), and `chk_bulk_disp_receivable_balance`.
  - Add `UNIQUE (organization_id, id)` on `retail_milk_sales`, `bulk_milk_buyers`, `bulk_milk_dispatches`, `dairy_sales_ledger_journals` (`054`), add composite `(organization_id, <fk>)` FKs (`MATCH SIMPLE`) on retail/bulk children, add & backfill `organization_id` onto `dairy_sales_ledger_entries` (`054`), and unify `tenant_session_*` + `service_role_*` RLS.

### Migration 068 — `068_annual_bonus_and_ledger_precision_hardening.sql`
- **Scope:** Core Ledger Amount Widening & Annual Bonus Audit / Allocation Integrity.
- **Objects & Changes:**
  - Pre-flight `DO $$` checks: verify `annual_bonus_allocations` / `annual_bonus_audit_logs` cross-org integrity and existing audit log states.
  - Widen `ledger_transactions.amount` (`009:31`) and `ledger_entries.amount` (`009:65`) from `NUMERIC(10,2)` -> `NUMERIC(12,2)` (`lock_timeout = '5s'`).
  - Alter `annual_bonus_audit_logs.scheme_id` (`064:103`) from `ON DELETE CASCADE` to `ON DELETE RESTRICT`, add immutable `actor_name`/`actor_role` snapshot columns + actor `ON DELETE RESTRICT`, and attach `BEFORE UPDATE OR DELETE` trigger (`prevent_append_only_mutation()`).
  - Protect `POSTED` / `APPROVED` `annual_bonus_schemes` and `annual_bonus_allocations` from silent mutation after posting.
  - Add `UNIQUE (organization_id, id)` on `annual_bonus_schemes`, composite `(organization_id, <fk>)` FKs (`MATCH SIMPLE`) on `annual_bonus_allocations` & `annual_bonus_audit_logs`, and `tenant_session_*` + `service_role_*` RLS parity.

### Migration 069 — `069_support_helpdesk_and_monthly_billing_hardening.sql`
- **Scope:** Dairy Support Helpdesk Immutability & Tenant Isolation + Monthly Billing Finalized Cancellation / Partial Uniqueness Fixes.
- **Objects & Changes:**
  - Pre-flight `DO $$` checks: scan duplicate `ticket_number`, duplicate active `billing_periods` / `monthly_bills` (`status <> 'CANCELLED'`), and orphan/cross-org child rows.
  - Harden `dairy_support_ticket_history`: enforce `ON DELETE RESTRICT` on `ticket_id`, `actor_user_id`, `actor_customer_id` (replacing `CASCADE`/`SET NULL`), add immutable `actor_name` & `actor_role` snapshot columns, and attach `trg_support_ticket_history_immutable` (`BEFORE UPDATE OR DELETE`).
  - Harden `dairy_support_ticket_attachments`: enforce `ON DELETE RESTRICT` on `ticket_id` & `comment_id`.
  - Add `UNIQUE (organization_id, id)` on `dairy_support_tickets`, `dairy_support_ticket_comments`, `dairy_kb_articles`, `billing_periods`, and composite `(organization_id, <fk>)` FKs (`MATCH SIMPLE`) across support tables and billing children.
  - Add & backfill `organization_id` onto `020` `monthly_bill_items` and `monthly_bill_adjustments`; drop legacy `auth.uid()` policies and enforce `tenant_session_*` + `service_role_*` RLS parity.
  - Replace `020` `enforce_finalized_period_immutability()` to allow cancelling unpaid bills (`OLD.bill_status <> 'CANCELLED' -> NEW.bill_status = 'CANCELLED' AND NEW.amount_paid = 0.00`), drop `020` unconditional `uq_center_billing_period`, and create partial unique indexes `uidx_billing_periods_active_range` and `uidx_monthly_bills_active_customer_period` (`WHERE status/bill_status <> 'CANCELLED'`).

---

## 6. Unresolved Decisions Requiring Human Approval

1. **Pre-Acceptance Settlement Policy for Bulk Tankers (`'DISPATCHED'` Status):**
   - `RetailAndBulkMilkSalesService.ts:978` currently allows `settleBulkDispatch()` while `status = 'DISPATCHED'`.
   - **Decision needed:** Approve adding `CHECK (status <> 'DISPATCHED' OR settled_amount = 0.00)` (blocking pre-acceptance settlement in DB and service, recommended) vs explicitly supporting advance/provisional tanker pre-payments up to `gross_dispatch_value` in a separate `provisional_prepayment` field.
2. **Hard Deletion vs Soft Archival Policy for Staff, Customers & Support Tickets:**
   - Making `dairy_support_ticket_history` and `annual_bonus_audit_logs` strictly `ON DELETE RESTRICT` blocks SQL `DELETE` on any ticket, user, or customer that has audit history.
   - **Decision needed:** Confirm that staff (`users.status = 'INACTIVE'`), farmers (`customers.is_deleted = TRUE`), and support tickets (`status = 'CLOSED'`) must strictly use soft deactivation/archival in production, and that tenant deprovisioning uses database/schema drop or an explicit offline archival workflow rather than row-level `DELETE`.
3. **Solo-Owner Maker-Checker DB Constraint vs Auto-Populated Reason (`AdvanceService.ts:426`, `AnnualBonusService.ts:574`):**
   - Services currently allow solo owners/admins (`otherApprovers === 0`) to self-approve with `maker_checker_override_reason = NULL`.
   - **Decision needed:** Should the service populate a standard audit string (e.g., `'SOLO_DAIRY_OWNER_SELF_APPROVAL'`) when `otherApprovers === 0` so the DB can enforce `CHECK (approved_by <> created_by OR NULLIF(TRIM(maker_checker_override_reason), '') IS NOT NULL)` unconditionally, OR should solo-owner override exemptions stay checked in application/SP logic?
4. **Deprecation of `ensureAuthorizedSuperAdminInTenantDb` & Platform Diagnostic Escalation:**
   - [tenant-payment-context.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/modules/payments/tenant-payment-context.ts#L73-L140) (`ensureAuthorizedSuperAdminInTenantDb`) and `isOwner` / org-header checks in `AdvanceService.ts:410`, `AnnualBonusService.ts:560`, and route files (`ledger.routes.ts:307`, `bills.routes.ts:395`, `bonus.routes.ts:26`, `dairy-sales.routes.ts:361`, `support.routes.ts:27`) still permit cross-plane `SUPER_ADMIN` actions.
   - **Decision needed:** Approve removing `SUPER_ADMIN` owner/approver privileges from all dairy endpoints (`066` lockstep) and isolating any emergency intervention behind an explicit `EMERGENCY_SUPPORT` diagnostic workflow requiring second-person dairy-owner consent.
5. **Handling Excess Bulk Quality Deductions (`deduction_adjustment_amount > accepted_value`):**
   - `RetailAndBulkMilkSalesService.ts:878-879` silently clamps `netReceivable = Math.max(0, acceptedValue - deduction)`.
   - **Decision needed:** Approve rejecting requests where `deduction_adjustment_amount > accepted_value` at validation + DB CHECK (`chk_bulk_disp_receivable_balance`) rather than silently truncating negative receivables to `0.00`.

---

## 7. Verification Summary & Commands

No migrations, catalog entries, TypeScript sources, or Git commits were modified during Phase 1B.1. Only this report file (`DFARM_PHASE_1B_DESIGN_CORRECTIONS_REPORT.md`) was added alongside preserved Phase 1A and Phase 1B workspace files.

| Check Command | Verified Output / Scope | Exit Code |
|---|---|---|
| `git branch --show-current` | `feat/unified-dairy-operations-platform` | `0` |
| `git rev-parse HEAD` | `bb262a2edc3bb60cbfdc57f252ba00d94b3771f8` | `0` |
| `git rev-parse main` | `cdcb3878e05e5d810179ad836545ab3c1f8b8a46` | `0` |
| `git rev-parse feat/dfarm-trilingual-localization` | `37cfcdb4a888f35bc221a12e9dfde10dc76ad3d1` | `0` |
| `git status --short --untracked-files=all` | Preserves 41 modified Phase 1A backend/dist files + 3 untracked Phase 1A/1B files + this report | `0` |
| `npm run db:validate` | `Canonical migration catalog validation PASSED` (`totalEntries: 64`, `activeEntries: 63`, `quarantinedEntries: 1`, `controlPlaneCount: 20`, `tenantOperationalCount: 52`, `diskSqlFilesChecked: 64`) | `0` |
