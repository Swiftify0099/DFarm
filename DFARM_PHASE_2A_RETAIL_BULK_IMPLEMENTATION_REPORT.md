# DFarm Phase 2A: Retail Milk Sales & Bulk Milk Dispatch Implementation Report

## 1. Git Preflight and Final State

- **Repository root:** `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init`
- **Active branch:** `feat/unified-dairy-operations-platform`
- **HEAD commit:** `f6f8e5c02a30603b5a93ce7dda1eb09f305c37e0`
- **Required ancestry verified:** Both `bb262a2e` and `d45ce0aa` are confirmed ancestors of `HEAD` (`exit 0`).
- **Git worktrees checked:**
  - `c:\Users\panka\OneDrive\Desktop\DFarm` (`stabilization/dfarm-two-app-stability`) — untouched
  - `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init` (`feat/unified-dairy-operations-platform`) — active worktree
  - `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_mobile_app` (`dfarm_customer_mobile_app`) — untouched
  - `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_trilingual_localization` (`feat/dfarm-trilingual-localization`) — untouched
- **Branch integrity:** `main` (`cdcb3878e05e5d810179ad836545ab3c1f8b8a46`) and `feat/dfarm-trilingual-localization` (`37cfcdb4`) remain untouched. All pre-existing Phase 1A, 1B, 1C, and 1C.2 changes (including untracked `supabase/migrations/067_advances_security_rpc_lockdown.sql`, verification reports, modified backend/catalog/deployment files, and tracked `dist/*` outputs) were preserved.
- **No git history mutations:** Zero `commit`, `push`, `merge`, `rebase`, `reset`, `clean`, or `stash` operations were executed.

---

## 2. Existing Functionality Reused

Before authoring migration `068` or modifying services, the existing schema (`001`–`067`) and backend modules were audited and reused directly without creating duplicate tables:

- **RFID Dairy Milk Sales (`054_offline_customers_provisional_and_rfid_debit.sql` + `DairyMilkSaleService.ts`):** Reused `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, and `dairy_sales_ledger_entries`, keeping `/api/v1/sales` and `/api/v1/sales/rates` backward compatible while adding `MIXED` rate configuration support and `organization_id` tenant parity.
- **Retail Sales, Bulk Buyers, Dispatches & Treasury (`063_retail_milk_sales_and_bulk_dispatch.sql` + `RetailAndBulkMilkSalesService.ts`):** Extended the authoritative `dairy_cash_bank_entries`, `retail_milk_sales`, `retail_milk_sale_returns`, `bulk_milk_buyers`, `bulk_milk_dispatches`, and `bulk_dispatch_settlements` tables rather than duplicating them.
- **Customer Double-Entry Ledger (`009` / `019` / `054` / `062` / `066`):** Reused `customer_ledger_accounts`, `ledger_transactions`, `ledger_entries`, `audit_logs`, and `bills.routes.ts` / `reports.routes.ts` integration.
- **Tenant & Monetary Foundations:** Reused `TenantDatabaseManager.getStrictTenantDb`, `current_app_org_id()`, `trigger_set_updated_at()`, `AppError` / `cleanErrorHandler`, `DairyTimeService`, and BigInt decimal helpers (`toScaledInt`, `multiplyDecimalHalfUp`, `roundHalfUp`) from `@dfarm/shared-types`.
- **Legacy Modules Quarantine Preserved:** No legacy unscoped raw-pool routes from `services/backend/src/modules/*` were mounted.

---

## 3. New Migration Schema and Exact Filenames

- **New migration created:** `supabase/migrations/068_retail_milk_sales_and_bulk_dispatch.sql` (`MigrationTarget.TENANT_OPERATIONAL`)
- **Catalog & test runner registration updated:**
  - `packages/database/src/catalog.ts`
  - `services/backend/src/infrastructure/database/PostgresPool.ts` (`testMigrationFiles`)
  - `services/backend/src/infrastructure/database/TenantDatabaseManager.ts` (`testMigrationFiles`)

### New Tables & Views Added by Migration `068`

1. `public.retail_milk_sale_items` — Line-item detail (`line_number`, `milk_category`, `quantity_liters`, `returned_quantity_liters`, quality metrics, Tier A `rate_per_liter`, Tier B `line_gross_amount`, `line_discount_amount`, `line_net_amount`). Pre-existing `063` sales are backfilled with 1 line item each.
2. `public.retail_milk_sale_payments` — Append-only multi-mode payment & post-sale credit collection register (`CASH`, `ONLINE`, `UPI`, `BANK_TRANSFER`, `CHEQUE`) with `receipt_number`, `status` (`POSTED` | `REVERSED`), reversal metadata, and cash/ledger references. Pre-existing `063` paid sales are backfilled.
3. `public.bulk_milk_buyer_rate_agreements` — Dated buyer-specific rate agreements per `milk_category` (`COW`, `BUFFALO`, `MIXED`) with `effective_from`/`effective_to` range enforcement.
4. `public.bulk_dispatch_status_history` — Append-only state transition audit log per dispatch (`from_status`, `to_status`, `reason`, `changed_by`).
5. `public.v_retail_customer_outstanding` — Reporting view deriving per-customer retail totals (`total_net_sales_amount`, `total_paid_amount`, `outstanding_receivable_amount`, `open_credit_sales_count`) directly from `retail_milk_sales` (`status <> 'CANCELLED'`).
6. `public.v_bulk_buyer_receivable_balances` — Reporting view deriving per-buyer dispatch volume, accepted volume, net receivable, settled, and outstanding amounts directly from `bulk_milk_buyers` and `bulk_milk_dispatches`.

### Existing Tables Extended in Migration `068`

- **054 tables (`dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, `dairy_sales_ledger_entries`, `customer_offline_reconciliations`, `rfid_card_audit_logs`):** Backfilled & enforced `organization_id NOT NULL` on `dairy_sales_ledger_entries`, enabled `MIXED` on `dairy_sales_rate_configs`, added composite org FKs and `tenant_session_*` / `service_role_*` RLS parity.
- **`dairy_cash_bank_entries`:** Safely widened `amount` from `NUMERIC(12,2)` to Tier C `NUMERIC(14,2)`, added `receipt_number`, `status` (`POSTED` | `REVERSED`), `reversed_entry_id`, `reversal_reason`, `reversed_by`, `reversed_at`, single-reversal unique index `idx_dairy_cash_one_reversal_per_entry`, `service_role` RLS policy, and append-only immutability trigger.
- **`ledger_transactions`:** Extended `chk_ledger_txn_type` to include `'RETAIL_MILK_PAYMENT_CREDIT'` and `'RETAIL_MILK_SALE_REVERSAL_CREDIT'`, and `chk_ledger_ref_entity` to include `'RETAIL_MILK_PAYMENT'` and `'RETAIL_MILK_RETURN'`.
- **`retail_milk_sales` & `retail_milk_sale_returns`:** Added `invoice_number`, `receipt_number`, `discount_amount`, `paid_amount`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `corrected_from_sale_id`, amount coherency constraint `chk_retail_amounts_coherent`, `MIXED`/`UPI`/`CHEQUE` support, `return_number`, `sale_item_id`, return `status` & immutability trigger.
- **`bulk_milk_buyers`, `bulk_milk_dispatches`, `bulk_dispatch_settlements`:** Added `default_mixed_rate`, `credit_limit_amount`, `payment_terms_days`, soft deactivation columns; normalized pre-068 unsettled `DISPATCHED` rows (`accepted_quantity_liters IS NULL AND settled_amount = 0`); added `DRAFT` lifecycle, strict quantity conservation & zero-tolerance settlement constraints, settlement trigger guard & immutability trigger.

---

## 4. Retail Sale Workflow

- Supports both backward-compatible single-item requests (`milkCategory`, `quantityLiters`, `ratePerLiter?`) and multi-line POS checkouts (`items: [...]`) across `COW`, `BUFFALO`, and `MIXED` milk, registered farmers (`customerId`) and walk-in guests.
- Enforces line and header discounts (`0 <= totalDiscount <= grossAmount`), automatic active rate lookup fallback inside the database transaction, and `BigInt` paise/milli-liter arithmetic (`multiplyDecimalHalfUp`, `toScaledInt`).
- Supports `CASH`, `ONLINE`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `MIXED` (with `paymentAllocations`), and `CREDIT_LEDGER` (with optional upfront partial `paidAmount` or allocations). Walk-in sales must settle 100% upfront (`paid === net`); credit balances require an active registered `customerId` in the same organization.
- Generates unique `saleCode`, `invoiceNumber` (`RINV-...`), and `receiptNumber` (`RCP-...`).
- Supports subsequent partial or full collection via `POST /api/v1/sales/retail/:saleId/payments` (and `/pay`), customer outstanding queries (`GET /api/v1/sales/retail/outstanding/:customerId`), returns (`CASH`/channel or balanced `LEDGER_CREDIT`), full cancellation with compensating treasury outflow & ledger reversal credit (`POST /api/v1/sales/retail/:saleId/cancel`), and atomic cancellation + replacement (`POST /api/v1/sales/retail/:saleId/correct`).
- Historical `/api/v1/sales` RFID debit flows remain unchanged and backward compatible.

---

## 5. Bulk Buyer, Dispatch, Acceptance and Settlement Workflows

- **Bulk Buyers:** Supports registration, profile & default rate updates (`PATCH /api/v1/sales/bulk-buyers/:buyerId`), dated milk rate agreements (`GET/POST /api/v1/sales/bulk-buyers/:buyerId/rates`), single-source-of-truth buyer ledger & outstanding breakdown (`GET /api/v1/sales/bulk-buyers/:buyerId/ledger`), and soft deactivation (`POST /api/v1/sales/bulk-buyers/:buyerId/deactivate`) that blocks future dispatches while preserving all historical dispatches and settlements.
- **Bulk Dispatch Creation (`DRAFT` or `DISPATCHED`):** Creates challan (`CHLN-...`) and invoice reference (`BINV-...`), resolves rate automatically via `explicit manual rate -> active dated agreement -> buyer default rate`, issues `DRAFT -> DISPATCHED` via `POST /api/v1/sales/bulk-dispatch/:dispatchId/dispatch`, and initializes `accepted_quantity_liters = NULL`, `accepted_value = 0.00`, `net_receivable_amount = 0.00`, `settled_amount = 0.00`.
- **No Milk Inventory Table Limitation:** Per inspection of `001`–`067`, DFarm has no tank/batch milk inventory source table (`milk_collections` is farmer procurement intake only). As instructed, no synthetic inventory source was fabricated; `createBulkDispatch` records dispatched tanker quantities independently and captures `source_procurement_liters` as an organization- and center-scoped daily collection snapshot.
- **Receipt / Acceptance:** Records `acceptedQuantityLiters`, `rejectedQuantityLiters`, `shortageLiters` (or derives `shortage` cleanly from conservation), `deductionAdjustmentAmount`, accepted fat/SNF/CLR quality snapshot, and computes `acceptedValue = accepted * rate` and `netReceivableAmount = acceptedValue - deduction`.
- **Settlements, Cancellation & Reversal:** Supports partial and full settlements once accepted (`PARTIALLY_ACCEPTED` / `ACCEPTED`), settlement reversal via compensating `OUTFLOW` treasury entry (`BULK_DISPATCH_SETTLEMENT_REVERSAL`), and dispatch cancellation (`CANCELLED`) only when zero active posted settlements remain (`settled_amount = 0`).

---

## 6. State Machine and Quantity Conservation Rules

### State Machine

- `DRAFT` -> `DISPATCHED` (via `/dispatch`) or `CANCELLED` (via `/cancel`)
- `DISPATCHED` -> `ACCEPTED` | `PARTIALLY_ACCEPTED` | `REJECTED` (via `/receive`) or `CANCELLED` (via `/cancel`)
- `PARTIALLY_ACCEPTED` / `ACCEPTED` -> `SETTLED` (when `settled_amount === net_receivable_amount`) or `CANCELLED` (only when `settled_amount = 0` and zero posted settlements exist)
- `SETTLED` -> `PARTIALLY_ACCEPTED` | `ACCEPTED` (only via explicit compensating settlement reversal)

### Enforcement Verification Across All 12 Bulk Settlement Rules

1. **Non-negative quantities:** Enforced by Zod schemas, service checks, and PG `chk_bulk_disp_nonneg_quantities` (`dispatched > 0`, `accepted >= 0`, `rejected >= 0`, `shortage >= 0`).
2. **Quantity conservation:** Enforced by service logic and PG `chk_bulk_disp_qty_conservation` (`ABS(dispatched_quantity_liters - accepted_quantity_liters - rejected_quantity_liters - shortage_liters) <= 0.001`).
3. **Independent non-negativity:** `accepted`, `rejected`, and `shortage` are each validated independently `>= 0`.
4. **Net receivable consistency:** Computed with `multiplyDecimalHalfUp(accepted, rate, 2) - deduction`; excess deduction (`deduction > acceptedValue`) rejected (`INVALID_DISPATCH`), and PG checks `0 <= deduction_adjustment_amount <= accepted_value`.
5. **Settlement bound:** `settled_amount <= net_receivable_amount` enforced in both service `BigInt` paise logic, PG `chk_bulk_disp_receivable_coherent`, and PG `BEFORE INSERT` trigger.
6. **Zero `+ 0.01` slack:** Removed the prior `063` `+ 0.01` tolerance in `settleBulkDispatch`; exact 1-paisa excess (`amountPaise > remainingPaise`) fails with `409 SETTLEMENT_EXCEEDS_RECEIVABLE` and trigger rejection in PG.
7. **Prohibited while `DRAFT` / `DISPATCHED`:** Blocked in service with `409 DISPATCH_NOT_ACCEPTED`, prevented by PG `chk_bulk_disp_dispatched_no_settle`, and blocked in PG `fn_guard_bulk_dispatch_settlement_insert()`.
8. **Partial settlements:** Multiple partial settlements supported after `ACCEPTED` or `PARTIALLY_ACCEPTED`, maintaining `PARTIALLY_PAID`.
9. **Locked once settled:** `SETTLED` or `remaining <= 0` rejects additional settlement with `409 DISPATCH_ALREADY_SETTLED`.
10. **Cancellation preserves history:** Cancellation is blocked while active settlements exist (`settled_amount > 0`), and append-only triggers forbid `DELETE` on `bulk_dispatch_settlements` and `dairy_cash_bank_entries`.
11. **Compensating reversals:** Reversing a settlement inserts a compensating `OUTFLOW` row in `dairy_cash_bank_entries`, marks the original settlement/cash row `REVERSED` without deleting, and updates dispatch settled balance & status.
12. **Concurrent safety:** `settleBulkDispatch` locks `bulk_milk_dispatches` `FOR UPDATE` inside `db.withTransaction(...)`, and PG `fn_guard_bulk_dispatch_settlement_insert()` also locks the parent dispatch row `FOR UPDATE` at the database level.

---

## 7. Tier A / B / C Monetary Precision Verification

| Tier | Precision | Scope & Verified Columns |
|---|---|---|
| **Tier A** | `NUMERIC(10,2)` | Retained on `dairy_sales_rate_configs.rate_per_liter`, `dairy_milk_sales.applied_rate_per_liter`, `retail_milk_sales.rate_per_liter`, `retail_milk_sale_items.rate_per_liter`, `bulk_milk_buyers.default_*_rate` (`cow`, `buffalo`, `mixed`), `bulk_milk_buyer_rate_agreements.agreed_rate_per_liter`, and `bulk_milk_dispatches.rate_per_liter`. |
| **Tier B** | `NUMERIC(12,2)` | Retained on `dairy_milk_sales.total_amount`, `dairy_sales_ledger_journals`/`entries.amount`, `retail_milk_sales` (`gross_amount`, `discount_amount`, `returned_amount`, `net_amount`, `paid_amount`), `retail_milk_sale_items` (`line_*_amount`), `retail_milk_sale_payments.amount`, `retail_milk_sale_returns.refund_amount`, `ledger_transactions.amount`, and `ledger_entries.amount`. |
| **Tier C** | `NUMERIC(14,2)` | Pre-flight `pg_depend` view check verified zero blocking views; widened `dairy_cash_bank_entries.amount` from `NUMERIC(12,2)` to `NUMERIC(14,2)`. Verified `NUMERIC(14,2)` on `bulk_milk_dispatches` (`gross_dispatch_value`, `accepted_value`, `deduction_adjustment_amount`, `net_receivable_amount`, `settled_amount`), `bulk_dispatch_settlements.amount`, `bulk_milk_buyers.credit_limit_amount`, and balance views. |

Backend computations use `toScaledInt`, `multiplyDecimalHalfUp`, `roundHalfUp`, and `BigInt` paise/milli-liter integer math rather than floating-point arithmetic.

---

## 8. Tenant Isolation and RLS Implementation

- **Database layer (`068`):**
  - Pre-flight `DO $$` block asserts zero orphan or cross-organization links across `054` and `063` tables before adding constraints.
  - Backfilled and locked down `dairy_sales_ledger_entries.organization_id NOT NULL` from verified `dairy_sales_ledger_journals`.
  - Added organization-scoped composite unique keys (`uq_*_org_id`) and composite foreign keys (`FOREIGN KEY (organization_id, ...)`) on RFID sales, retail sales, items, payments, returns, bulk rate agreements, bulk dispatches, settlements, dispatch history, and cash/bank entries, while keeping nullable `users(id)` actor FK conventions intact.
  - Enabled RLS with both `tenant_session_*` (`USING / WITH CHECK (organization_id = public.current_app_org_id())`) and `service_role_*` parity across all `054`, `063`, and `068` tables.
  - Trigger guard functions are `SECURITY INVOKER` (zero unnecessary `SECURITY DEFINER` attack surface introduced), and reporting views set `security_invoker = true` dynamically on PostgreSQL >= 15.
- **Backend / Route layer:**
  - Removed the prior `SUPER_ADMIN` `x-dairy-tenant-id` override hole in `resolveSalesOrgId`: `SUPER_ADMIN`, `PLATFORM_OPERATOR`, `FARMER_CUSTOMER`, platform federation tenants, and mismatched `x-dairy-tenant-id` / `x-dairy-id` / `organizationId` parameters now fail closed with `403 CROSS_TENANT_ACCESS_DENIED`.
  - `RetailAndBulkMilkSalesService.assertSalesActorInTx` enforces active same-org user validation and `user_center_assignments` checks for center-scoped staff roles.

---

## 9. Ledger and Cash/Bank Posting Behavior

- **Cash / Online / UPI / Bank / Cheque Retail Sales:** Post `RETAIL_MILK_SALE_RECEIPT` `INFLOW` entries in `dairy_cash_bank_entries` with `reference_entity = 'RETAIL_MILK_SALE'` and the actual `saleId` (`reference_id`), leaving farmer `customer_ledger_accounts` untouched (`ledgerTransactionId = null`).
- **Credit & Partial Credit Retail Sales:** Lock `customer_ledger_accounts` `FOR UPDATE`; post `RETAIL_MILK_SALE_DEBIT` (`DEBIT`) referencing the actual `saleId` (fixing the prior random UUID placeholder bug) with balanced `ledger_entries` (`DEBIT CUSTOMER_PAYABLE`, `CREDIT MILK_SALES_REVENUE` — fixing the prior `'CASH_BANK'` misclassification). Any upfront partial or subsequent collection posts a `dairy_cash_bank_entries` `INFLOW` plus `RETAIL_MILK_PAYMENT_CREDIT` (`CREDIT CUSTOMER_PAYABLE`, `DEBIT CASH_BANK`).
- **Retail Returns & Cancellations:** `LEDGER_CREDIT` returns post `RETAIL_MILK_RETURN_CREDIT` plus balanced `ledger_entries` (`DEBIT MILK_SALES_REVENUE`, `CREDIT CUSTOMER_PAYABLE` — fixing the prior missing `ledger_entries` insert). Retail cancellations post compensating cash `OUTFLOW` (`RETAIL_MILK_SALE_CANCELLATION_REFUND`), mark `retail_milk_sale_payments` & cash entries `REVERSED`, and post `RETAIL_MILK_SALE_REVERSAL_CREDIT` so both cashbox and farmer ledger net accurately.
- **Monthly Bills Integration (`bills.routes.ts`):** Updated `other_credits` and itemized ledger queries to include `RETAIL_MILK_PAYMENT_CREDIT` and `RETAIL_MILK_SALE_REVERSAL_CREDIT` so customer statements remain reconciled.
- **Bulk Settlements & Reversals:** Posted settlements insert `BULK_DISPATCH_SETTLEMENT` `INFLOW` entries; reversals insert compensating `BULK_DISPATCH_SETTLEMENT_REVERSAL` `OUTFLOW` entries linked via unique `reversed_entry_id`, mark originals `REVERSED`, and never mutate or delete historical amounts.
- **Idempotency Conflict Detection:** Reused idempotency keys are verified against core request attributes (`amount`, target ID, mode/channel, quantities); mismatched payloads return `409 IDEMPOTENCY_CONFLICT`.

---

## 10. API Endpoints and Request/Response Contracts

All endpoints live under `/api/v1/sales` with Zod validation (`@dfarm/shared-validation`), tenant middleware (`authenticate` + `requirePermission`), and standardized error codes (`INVALID_SALE`, `INVALID_DISPATCH`, `DISPATCH_NOT_ACCEPTED`, `SETTLEMENT_EXCEEDS_RECEIVABLE`, `DISPATCH_ALREADY_SETTLED`, `IDEMPOTENCY_CONFLICT`, `CROSS_TENANT_ACCESS_DENIED`):

### Preserved RFID Milk Sales Contracts
- `GET /api/v1/sales/rates`, `POST /api/v1/sales/rates` (now also accepts `MIXED` rate configs for retail POS)
- `POST /api/v1/sales`, `POST /api/v1/sales/sync/bulk`, `GET /api/v1/sales/summary`, `GET /api/v1/sales`

### Retail Milk Sales (`/api/v1/sales/retail/*`)
- `GET /api/v1/sales/retail` — Filter by `centerId`, `date`, `fromDate`, `toDate`, `paymentMode`, `paymentStatus`, `status`, `customerId`, `walkInOnly`, `limit`.
- `GET /api/v1/sales/retail/summary` — Daily & date-range totals (`totalSalesCount`, `cancelledSalesCount`, `totalSoldLiters`, `netAmount`, `collectedAmount`, `creditOutstandingAmount`, `paymentModeTotals`).
- `GET /api/v1/sales/retail/outstanding/:customerId` — Customer credit receivable summary + open sales list.
- `GET /api/v1/sales/retail/:saleId` — Full sale DTO with `items`, `payments`, and `returns`.
- `POST /api/v1/sales/retail` — Create single-item or multi-line `items` retail sale with optional `discountAmount`, `paidAmount`, `paymentAllocations`, `MIXED` / `UPI` / `CHEQUE` / `CREDIT_LEDGER` modes (`201` created, `200` idempotent replay).
- `POST /api/v1/sales/retail/:saleId/payments` (alias `/pay`) — Post partial/full collection against open balance.
- `POST /api/v1/sales/retail/:saleId/return` — Return quantity (with `saleItemId` for multi-line sales) and post cash/channel refund or balanced `LEDGER_CREDIT`.
- `POST /api/v1/sales/retail/:saleId/cancel` — Cancel sale with compensating treasury outflow and/or ledger credit reversal.
- `POST /api/v1/sales/retail/:saleId/correct` — Atomically cancel wrong sale and create replacement sale linked via `correctedFromSaleId`.

### Bulk Buyers (`/api/v1/sales/bulk-buyers/*`)
- `GET /api/v1/sales/bulk-buyers` — List buyers with derived dispatch/receivable/settled/outstanding metrics.
- `POST /api/v1/sales/bulk-buyers` — Register buyer (with `defaultMixedRate`, `creditLimitAmount`, `paymentTermsDays`).
- `GET /api/v1/sales/bulk-buyers/:buyerId` — Buyer profile, metrics, and rate agreements.
- `PATCH /api/v1/sales/bulk-buyers/:buyerId` — Update contact, tax, terms, or default milk rates.
- `POST /api/v1/sales/bulk-buyers/:buyerId/deactivate` — Soft deactivate/reactivate (`isActive`, `reason`) without removing financial history.
- `GET /api/v1/sales/bulk-buyers/:buyerId/ledger` — Full buyer ledger summary, dispatches, and settlements.
- `GET /api/v1/sales/bulk-buyers/:buyerId/rates` & `POST /api/v1/sales/bulk-buyers/:buyerId/rates` — List and create dated rate agreements.

### Bulk Dispatch & Settlements (`/api/v1/sales/bulk-dispatch/*`)
- `GET /api/v1/sales/bulk-dispatch` — Filter by `buyerId`, `centerId`, `status`, `fromDate`, `toDate`, `limit`.
- `GET /api/v1/sales/bulk-dispatch/summary` — Operational & financial dispatch totals (counts by status, dispatched/accepted/rejected/shortage liters, receivable, settled, outstanding).
- `GET /api/v1/sales/bulk-dispatch/:dispatchId` — Detail including `dispatch`, `buyer`, `settlements`, and `statusHistory`.
- `POST /api/v1/sales/bulk-dispatch` — Create `DRAFT` or `DISPATCHED` challan with rate auto-resolution and zero pre-acceptance receivable.
- `POST /api/v1/sales/bulk-dispatch/:dispatchId/dispatch` — Issue `DRAFT -> DISPATCHED`.
- `POST /api/v1/sales/bulk-dispatch/:dispatchId/receive` — Record buyer receipt, acceptance, rejection, shortage conservation, deductions, and quality.
- `POST /api/v1/sales/bulk-dispatch/:dispatchId/settle` — Record partial/full settlement (`409 DISPATCH_NOT_ACCEPTED` while `DRAFT`/`DISPATCHED`, `409 SETTLEMENT_EXCEEDS_RECEIVABLE` on >0.00 excess, `409 DISPATCH_ALREADY_SETTLED` when settled).
- `POST /api/v1/sales/bulk-dispatch/:dispatchId/settlements/:settlementId/reverse` — Compensating outflow reversal restoring open receivable.
- `POST /api/v1/sales/bulk-dispatch/:dispatchId/cancel` — Cancel unsettled dispatch (`reason`).

---

## 11. Tests and Exact Exit Codes

> **Test Environment Note:** Backend integration tests execute against `pg-mem`, which emulates SQL tables and basic constraints in memory, while `TenantDatabaseManager` strips PL/pgSQL `DO $$` blocks, trigger definitions, `CREATE FUNCTION` blocks, and RLS policies. Therefore `pg-mem` tests verify HTTP routing, Zod validation, application transactions, ledger/cash entries, and application-level concurrency/tenant guards, but **do not** prove PostgreSQL RLS, PL/pgSQL trigger behavior, `CHECK` constraints dropped in `pg-mem`, or composite FK `23503` enforcement.

### Builds & Catalog Validation (Executed After Final Edits)

| Check / Command | Exit Code | Observed Output Summary |
|---|---|---|
| `npm run db:validate` | `0` | Passed: `totalEntries: 67, activeEntries: 66, quarantinedEntries: 1, controlPlaneCount: 20, tenantOperationalCount: 55, diskSqlFilesChecked: 67` |
| `npm run build --workspace=packages/shared-types` | `0` | `tsc` succeeded cleanly |
| `npm run build --workspace=packages/shared-validation` | `0` | `tsc` succeeded cleanly |
| `npm run build --workspace=packages/database` | `0` | `tsc` succeeded cleanly |
| `npm run build --workspace=services/backend` | `0` | `tsc` succeeded cleanly |
| `npx --workspace=apps/dfarm-dairy-admin tsc -b --noEmit` | `0` | Read-only type-check confirmed existing Dairy Admin UI compatibility |

### Phase 2A & Regression Test Suites (`pg-mem`, Executed After Final Edits)

| Test File (`services/backend/tests/...`) | Exit Code | Result & Scope |
|---|---|---|
| `retail-bulk-068-sales-dispatch.test.mjs` | `0` | **5/5 subtests passed:** cash/online/UPI/bank/walk-in/multi-line/discount, credit/partial pay/outstanding/returns/cancel/correct, RFID backward compatibility & `organization_id`, bulk buyer lifecycle/agreements/deactivation, strict state machine/conservation/DISPATCHED lock/zero `+0.01` slack/idempotency conflict/concurrent settlements/reversal/cancellation, cross-tenant/center/platform denial. |
| `unified-dairy-operations.test.mjs` | `0` | **6/6 subtests passed** (including retail sale, return, bulk buyer/dispatch/receive/settle, bills & cashbook P&L). |
| `advances-066-lifecycle-reversal-auth.test.mjs` | `0` | **6/6 subtests passed** (advances, bill recovery reversals, role/tenant/067 lockdown). |
| `auth-role-policy-readiness.test.mjs` | `0` | **9/9 subtests passed** (multi-role auth, platform rejection, cross-dairy isolation). |
| `feed-accounting-lifecycle.test.mjs` | `0` | **Passed** (`fail 0`) |
| `global-401-auth-regression.test.mjs` | `0` | **Passed** (`fail 0`) |
| `dairy-directory-schema-42703.test.mjs` | `0` | **Passed** (`fail 0`) |
| `rate-chart-schema-42703.test.mjs` | `0` | **Passed** (`fail 0`) |
| `hardware-protocol.test.mjs` | `0` | **Passed** (`fail 0`) |
| `bazaarlink-free-ocr-migration.test.mjs` | `0` | **Passed** (`fail 0`) |
| `master-measurement-ocr-shift-regression.test.mjs` | `0` | **Passed** (`fail 0`) |
| `vision-ocr-provider-auth.test.mjs` | `0` | **Passed** (`fail 0`) |
| `shift-automation-ledger-feed.test.mjs` | `0` | **Passed** (`fail 0`) |
| `three-critical-bugs-regression.test.mjs` | `0` | **Passed** (`fail 0`) |
| `offline-sync-provisional-rfid-ledger.test.mjs` | `1` | **Pre-existing IST shift-window failure:** 3/4 passed; subtest `11.3 & 11.5` failed (`409 SHIFT_CLOSED`, `"Evening shift opens at 16:00"`, executed ~13:30–14:02 IST between shift windows 12:00–15:59 IST). Untouched. |
| `audit-problems-1-to-4.test.mjs` | `1` | **Pre-existing IST shift-window failure:** `before` hook inserted `kiosk_shift_sessions` with `shift = null` (`SES-2026-12-15-null-...`) during closed 12:00–15:59 IST hours, violating check constraint; 5 subtests cancelled. Untouched. |
| `root-cause-fixes-regression.test.mjs` | `1` | **Pre-existing IST shift-window failure:** 4/6 passed; subtests `P3` and `P4G` failed because collection shift window was closed at ~14:02 IST (`"Evening shift opens at 16:00"`). Untouched. |

### Disposable Real PostgreSQL Harness

| Command | Exit Code | Observed Result |
|---|---|---|
| `node --check scripts/test-migration-068-pg.mjs` | `0` | Harness syntax validated cleanly |
| `node scripts/test-migration-068-pg.mjs` | `2` | `STATUS: REAL_POSTGRES_UNAVAILABLE — Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance.` |

---

## 12. Remaining Blockers and Unexecuted Tests

1. **Live PostgreSQL Verification Unexecuted (`exit 2`):** Local Docker service (`com.docker.service`) is `Stopped`, `psql` is not installed, and `TEST_POSTGRES_URL` is unset. Consequently, `scripts/test-migration-068-pg.mjs` has not yet been executed against a live PostgreSQL server to prove:
   - Cold execution of `001`–`068` and pre-`068` upgrade normalization under real PostgreSQL.
   - PostgreSQL `CHECK` constraints, `BEFORE INSERT` settlement trigger (`fn_guard_bulk_dispatch_settlement_insert`), append-only triggers (`fn_guard_dairy_cash_bank_entries_immutability`, `fn_guard_bulk_dispatch_settlement_immutability`, `fn_guard_retail_sale_payments_immutability`), composite FK `SQLSTATE 23503` cross-tenant rejections, real concurrent `FOR UPDATE` serialization across two database connections, and `security_invoker = true` RLS policies under `authenticated` role.
2. **Pre-existing Time-Sensitive Shift Tests:** Three pre-existing test suites (`offline-sync-provisional-rfid-ledger.test.mjs`, `audit-problems-1-to-4.test.mjs`, `root-cause-fixes-regression.test.mjs`) fail during closed IST shift hours (`12:00–15:59 IST`) as already known; they were left unmodified.
3. **Domain / Phase Boundaries:** No physical milk inventory/tank stock source exists in the repository (documented via independent dispatch quantities + procurement snapshot), and Phase 2B UI workspaces for Retail Sales, Bulk Buyers, Bulk Dispatch/Settlement, and Reports remain for the next UI phase.

---

## 13. Exact Files Added / Modified (Phase 2A)

### Added in Phase 2A
- `supabase/migrations/068_retail_milk_sales_and_bulk_dispatch.sql`
- `services/backend/tests/retail-bulk-068-sales-dispatch.test.mjs`
- `scripts/test-migration-068-pg.mjs`
- `DFARM_PHASE_2A_RETAIL_BULK_IMPLEMENTATION_REPORT.md`

### Modified in Phase 2A (with Rebuilt `dist/*` Outputs)
- `packages/shared-types/src/enums.ts` (+ `packages/shared-types/dist/enums.*`)
- `packages/shared-types/src/operations.ts` (+ `packages/shared-types/dist/operations.*`)
- `packages/shared-types/src/rfid.ts` (+ `packages/shared-types/dist/rfid.*`)
- `packages/shared-validation/src/index.ts` (+ `packages/shared-validation/dist/index.*`)
- `packages/database/src/catalog.ts` (+ `packages/database/dist/catalog.*`)
- `services/backend/src/infrastructure/database/PostgresPool.ts` (+ `services/backend/dist/infrastructure/database/PostgresPool.*`)
- `services/backend/src/infrastructure/database/TenantDatabaseManager.ts` (+ `services/backend/dist/infrastructure/database/TenantDatabaseManager.*`)
- `services/backend/src/application/services/DairyMilkSaleService.ts` (+ `services/backend/dist/application/services/DairyMilkSaleService.*`)
- `services/backend/src/application/services/RetailAndBulkMilkSalesService.ts` (+ `services/backend/dist/application/services/RetailAndBulkMilkSalesService.*`)
- `services/backend/src/presentation/routes/dairy-sales.routes.ts` (+ `services/backend/dist/presentation/routes/dairy-sales.routes.*`)
- `services/backend/src/presentation/routes/bills.routes.ts` (+ `services/backend/dist/presentation/routes/bills.routes.*`)

*(Pre-existing Phase 1C.2 changes on `067_advances_security_rpc_lockdown.sql`, `AdvanceService.ts`, `advances-066-lifecycle-reversal-auth.test.mjs`, `scripts/test-migration-066-pg.mjs`, `scripts/build-dairy-admin.mjs`, deployment docs/configs, and reports were preserved untouched.)*

---

## 14. Confirmation: Migrations `001`–`067` Unmodified

Confirmed via `git diff --name-only supabase/migrations` (empty output) and filesystem inspection: zero modifications were made to any migration file in `001`–`067`, and untracked `067_advances_security_rpc_lockdown.sql` remains intact.

---

## 15. Confirmation: Migrations `069`–`070` Not Created

Confirmed via `supabase/migrations/` directory check: neither `069_*` nor `070_*` exists on disk or in `packages/database/src/catalog.ts`.

---

## 16. Confirmation: User Work Preserved & No Commit/Push Occurred

Confirmed: all pre-existing user changes and sibling worktrees/branches remain intact on `feat/unified-dairy-operations-platform` at `f6f8e5c02a30603b5a93ce7dda1eb09f305c37e0`, and no `git commit`, `git push`, `git merge`, `git rebase`, `git reset`, or `git stash` was performed.
