# Migration Impact & Rollback Plan: `056` and `057`

## Overview

Both migrations introduced in `fix/dfarm-offline-sync-registration-rfid-feed-accounting` target `TENANT_OPERATIONAL` schemas (as registered in `packages/database/src/catalog.ts`, `services/backend/src/infrastructure/database/PostgresPool.ts`, and `services/backend/src/infrastructure/database/TenantDatabaseManager.ts`). Neither migration deletes existing columns or records, nor alters production data automatically.

> **Important Scope Note:** Validated in this branch via `npm run db:validate` (`56` disk SQL files checked, `55` active entries, `1` quarantined) and executed against isolated `pg-mem` control-plane/tenant doubles (`services/backend/tests/*.test.mjs`). **Physical PostgreSQL 17 execution must be run against staging before production rollout** using `npm run db:migrate` / tenant migration runner.

---

## 1. Migration `056_feed_accounting_supplier_payments_cash_ledger.sql`

### Schema Changes (Additive & Backward-Compatible)
- **`feed_products`**:
  - Adds `cost_basis_known BOOLEAN NOT NULL DEFAULT TRUE` so newly created products without an explicit cost price report `cost_basis_known = FALSE` instead of synthesizing an "85% selling price" cost.
  - Widens `weighted_avg_cost` to `NUMERIC(12, 4)` for 4-decimal Weighted Average Cost (WAC) precision.
- **`feed_purchases`**:
  - Adds `discount_amount`, `paid_amount`, `payable_amount`, `payment_status` (`UNPAID` | `PARTIALLY_PAID` | `PAID`), `payment_mode`, `payment_reference`, and `stock_receipt_idempotency_key`.
- **`feed_sales` & `feed_sale_items`**:
  - Extends `chk_feed_sale_payment_mode` to `('CREDIT', 'LEDGER_DEBIT', 'CASH', 'ONLINE')`.
  - Adds `payment_channel`, `payment_reference`, `total_cogs`, `gross_profit`, `cost_basis_complete`, `cash_ledger_entry_id`, `notes` on `feed_sales`, and `unit_cost_wac`, `cogs_amount`, `cost_basis_known` on `feed_sale_items`.
- **`stock_movements`**:
  - Widens `unit_cost` to `NUMERIC(12, 4)` and adds `supplier_id`, `purchase_id`, `cost_basis_known`.
- **`feed_returns`**:
  - Adds `refund_mode` (`LEDGER_CREDIT` | `CASH_REFUND` | `ONLINE_REFUND`), `unit_cost_wac`, `cogs_reversed`, `cash_ledger_entry_id`.
- **New Subledgers**:
  - `feed_cash_bank_ledger`: Isolated Feed Store Cash & Bank Treasury subledger (`CASH`, `ONLINE`, `BANK`), strictly separated from farmer milk collection payouts.
  - `feed_supplier_payments`: Idempotent Accounts Payable settlement trail (`CASH`, `ONLINE`, `BANK_TRANSFER`, `UPI`, `CHEQUE`).
  - `feed_customer_repayments`: Idempotent direct customer feed credit repayment trail so direct settlements never collide with milk-bill deductions.
- **`ledger_transactions` Constraints**:
  - Extends `chk_ledger_txn_type` to include `'FEED_RETURN_CREDIT'` and `'FEED_REPAYMENT_CREDIT'` alongside `'DAIRY_MILK_SALE_DEBIT'`.
  - Extends `chk_ledger_ref_entity` to include `'FEED_RETURN'` and `'FEED_REPAYMENT'` alongside `'DAIRY_MILK_SALE'`.

### Pre-Existing Records Impact
- Existing `feed_products`, `feed_purchases`, `feed_sales`, `stock_movements`, and `feed_returns` rows receive safe defaults (`cost_basis_known = TRUE`, `payment_status = 'UNPAID'`, `refund_mode = 'LEDGER_CREDIT'`). Zero existing financial rows are mutated or deleted.

### Rollback SQL (Non-Destructive Revert)
> Only execute if rolling back application code BEFORE any production `056` rows exist, or export `feed_cash_bank_ledger`, `feed_supplier_payments`, and `feed_customer_repayments` prior to rollback.

```sql
-- Restore constraint definitions if reverting before any FEED_RETURN_CREDIT/FEED_REPAYMENT_CREDIT rows exist:
ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_txn_type;
ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_ref_entity;

-- Drop new additive indexes & tables (only after backing up any newly recorded treasury/payment rows):
DROP INDEX IF EXISTS idx_feed_sales_org_mode_date;
DROP INDEX IF EXISTS idx_feed_repay_org_cust;
DROP INDEX IF EXISTS idx_feed_supplier_pay_org_sup;
DROP INDEX IF EXISTS idx_feed_cash_ledger_ref;
DROP INDEX IF EXISTS idx_feed_cash_ledger_org_time;

DROP TABLE IF EXISTS feed_customer_repayments;
DROP TABLE IF EXISTS feed_supplier_payments;
DROP TABLE IF EXISTS feed_cash_bank_ledger;

-- Optional column removals (not required if reverting to prior code reading explicit columns):
ALTER TABLE feed_returns
    DROP COLUMN IF EXISTS cash_ledger_entry_id,
    DROP COLUMN IF EXISTS cogs_reversed,
    DROP COLUMN IF EXISTS unit_cost_wac,
    DROP COLUMN IF EXISTS refund_mode;

ALTER TABLE stock_movements
    DROP COLUMN IF EXISTS cost_basis_known,
    DROP COLUMN IF EXISTS purchase_id,
    DROP COLUMN IF EXISTS supplier_id;

ALTER TABLE feed_sale_items
    DROP COLUMN IF EXISTS cost_basis_known,
    DROP COLUMN IF EXISTS cogs_amount,
    DROP COLUMN IF EXISTS unit_cost_wac;

ALTER TABLE feed_sales
    DROP COLUMN IF EXISTS notes,
    DROP COLUMN IF EXISTS cash_ledger_entry_id,
    DROP COLUMN IF EXISTS cost_basis_complete,
    DROP COLUMN IF EXISTS gross_profit,
    DROP COLUMN IF EXISTS total_cogs,
    DROP COLUMN IF EXISTS payment_reference,
    DROP COLUMN IF EXISTS payment_channel;

ALTER TABLE feed_purchases
    DROP COLUMN IF EXISTS stock_receipt_idempotency_key,
    DROP COLUMN IF EXISTS payment_reference,
    DROP COLUMN IF EXISTS payment_mode,
    DROP COLUMN IF EXISTS payment_status,
    DROP COLUMN IF EXISTS payable_amount,
    DROP COLUMN IF EXISTS paid_amount,
    DROP COLUMN IF EXISTS discount_amount;

ALTER TABLE feed_products
    DROP COLUMN IF EXISTS cost_basis_known;
```

---

## 2. Migration `057_provisional_approval_and_reporting_indexes.sql`

### Schema Changes (Additive & Backward-Compatible)
- **`customer_offline_reconciliations`**:
  - Adds `approval_status`, `bank_payload_encrypted`, `face_template_enrolled`, `approved_by`, `approved_at`.
  - Updates `chk_offline_recon_status` to permit `'PENDING_APPROVAL'`, `'APPROVED'`, `'REJECTED'`, `'RECONCILED_EXISTING'`, `'CREATED_NEW'`, `'PENDING_SERVER_RECONCILIATION'`, and `'CONFLICT_REVIEW_REQUIRED'`.
- **`customers`**:
  - Adds `provisional_client_uuid UUID` + partial unique/lookup index `idx_customers_provisional_uuid` for idempotent offline-to-cloud customer resolution.
- **Performance Indexes**:
  - `idx_milk_collections_participation` on `milk_collections (organization_id, center_id, business_date, shift_type, transaction_status, customer_id)`.
  - `idx_customers_org_approved_active` on `customers (organization_id, registration_status, status, is_deleted) WHERE is_deleted = FALSE`.

### Pre-Existing Records Impact
- Strictly additive columns with `NULL` / `FALSE` defaults and partial B-Tree indexes. Existing customer accounts retain their approval status; previously auto-approved rows are untouched.

### Rollback SQL

```sql
DROP INDEX IF EXISTS idx_customers_org_approved_active;
DROP INDEX IF EXISTS idx_milk_collections_participation;
DROP INDEX IF EXISTS idx_customers_provisional_uuid;

ALTER TABLE customers
    DROP COLUMN IF EXISTS provisional_client_uuid;

ALTER TABLE customer_offline_reconciliations
    DROP COLUMN IF EXISTS approved_at,
    DROP COLUMN IF EXISTS approved_by,
    DROP COLUMN IF EXISTS face_template_enrolled,
    DROP COLUMN IF EXISTS bank_payload_encrypted,
    DROP COLUMN IF EXISTS approval_status;
```

---

## 3. Staging Verification Queries (PostgreSQL 17)

```sql
-- Verify 056 tables & columns exist
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('feed_cash_bank_ledger', 'feed_supplier_payments', 'feed_customer_repayments');

-- Verify 057 indexes & columns exist
SELECT indexname
FROM pg_indexes
WHERE indexname IN (
  'idx_customers_provisional_uuid',
  'idx_milk_collections_participation',
  'idx_customers_org_approved_active'
);
```
