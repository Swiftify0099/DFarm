-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 056: FEED ACCOUNTING, WAC/COGS, SUPPLIER PAYMENTS & CASH LEDGER
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Additive, non-destructive migration preserving all existing feed_products,
-- feed_purchases, stock_movements, feed_sales, feed_sale_items, and feed_returns.

-- 1. Feed Products: Explicit cost-basis tracking (never fabricate 85% guesses)
ALTER TABLE feed_products
    ADD COLUMN IF NOT EXISTS cost_basis_known BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE feed_products
    ALTER COLUMN weighted_avg_cost TYPE NUMERIC(12, 4);

-- 2. Feed Purchases: Discounts, paid amount, payable balance, payment metadata
ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS payable_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) NOT NULL DEFAULT 'UNPAID';

ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS payment_mode VARCHAR(30);

ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(120);

ALTER TABLE feed_purchases
    ADD COLUMN IF NOT EXISTS stock_receipt_idempotency_key VARCHAR(128);

ALTER TABLE feed_purchases DROP CONSTRAINT IF EXISTS chk_feed_purchase_payment_status;
ALTER TABLE feed_purchases ADD CONSTRAINT chk_feed_purchase_payment_status
    CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID'));

-- 3. Feed Sales & Items: Allow ONLINE / LEDGER_DEBIT alongside CREDIT / CASH + COGS snapshots
ALTER TABLE feed_sales DROP CONSTRAINT IF EXISTS chk_feed_sale_payment_mode;
ALTER TABLE feed_sales ADD CONSTRAINT chk_feed_sale_payment_mode
    CHECK (payment_mode IN ('CREDIT', 'LEDGER_DEBIT', 'CASH', 'ONLINE'));

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS payment_channel VARCHAR(30);

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(120);

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS total_cogs NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS gross_profit NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS cost_basis_complete BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS cash_ledger_entry_id UUID;

ALTER TABLE feed_sales
    ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE feed_sale_items
    ADD COLUMN IF NOT EXISTS unit_cost_wac NUMERIC(12, 4);

ALTER TABLE feed_sale_items
    ADD COLUMN IF NOT EXISTS cogs_amount NUMERIC(12, 2);

ALTER TABLE feed_sale_items
    ADD COLUMN IF NOT EXISTS cost_basis_known BOOLEAN NOT NULL DEFAULT TRUE;

-- 4. Stock Movements: Support 4-decimal WAC cost precision & supplier/cost tracking
ALTER TABLE stock_movements
    ALTER COLUMN unit_cost TYPE NUMERIC(12, 4);

ALTER TABLE stock_movements
    ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES feed_suppliers(id) ON DELETE SET NULL;

ALTER TABLE stock_movements
    ADD COLUMN IF NOT EXISTS purchase_id UUID REFERENCES feed_purchases(id) ON DELETE SET NULL;

ALTER TABLE stock_movements
    ADD COLUMN IF NOT EXISTS cost_basis_known BOOLEAN NOT NULL DEFAULT TRUE;

-- 5. Feed Returns: Track refund channel and COGS reversal
ALTER TABLE feed_returns
    ADD COLUMN IF NOT EXISTS refund_mode VARCHAR(30) NOT NULL DEFAULT 'LEDGER_CREDIT';

ALTER TABLE feed_returns
    ADD COLUMN IF NOT EXISTS unit_cost_wac NUMERIC(12, 4);

ALTER TABLE feed_returns
    ADD COLUMN IF NOT EXISTS cogs_reversed NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

ALTER TABLE feed_returns
    ADD COLUMN IF NOT EXISTS cash_ledger_entry_id UUID;

-- 6. Separate Feed Store Cash & Bank Treasury Subledger
--    Strictly isolated from farmer milk collection payouts.
CREATE TABLE IF NOT EXISTS feed_cash_bank_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    entry_type VARCHAR(40) NOT NULL,
    payment_channel VARCHAR(20) NOT NULL,
    direction VARCHAR(10) NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0.00),
    running_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    reference_entity VARCHAR(40),
    reference_id UUID,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    supplier_id UUID REFERENCES feed_suppliers(id) ON DELETE SET NULL,
    payment_reference VARCHAR(120),
    description TEXT NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_feed_cash_direction CHECK (direction IN ('INFLOW', 'OUTFLOW')),
    CONSTRAINT chk_feed_cash_channel CHECK (payment_channel IN ('CASH', 'ONLINE', 'BANK')),
    CONSTRAINT chk_feed_cash_entry_type CHECK (
        entry_type IN (
            'CASH_SALE_RECEIPT',
            'ONLINE_SALE_RECEIPT',
            'CUSTOMER_FEED_REPAYMENT',
            'SUPPLIER_PURCHASE_PAYMENT',
            'SUPPLIER_PAYMENT',
            'CUSTOMER_CASH_REFUND',
            'OPENING_FLOAT',
            'EXPENSE',
            'BANK_DEPOSIT',
            'REVERSAL'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_feed_cash_ledger_org_time
    ON feed_cash_bank_ledger (organization_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_cash_ledger_ref
    ON feed_cash_bank_ledger (reference_entity, reference_id);

-- 7. Feed Supplier Payments & Payables Settlement Trail
CREATE TABLE IF NOT EXISTS feed_supplier_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    supplier_id UUID NOT NULL REFERENCES feed_suppliers(id) ON DELETE RESTRICT,
    purchase_id UUID REFERENCES feed_purchases(id) ON DELETE SET NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0.00),
    payment_mode VARCHAR(30) NOT NULL,
    payment_reference VARCHAR(120),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cash_ledger_entry_id UUID REFERENCES feed_cash_bank_ledger(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_feed_supplier_pay_mode CHECK (
        payment_mode IN ('CASH', 'ONLINE', 'BANK_TRANSFER', 'UPI', 'CHEQUE')
    )
);

CREATE INDEX IF NOT EXISTS idx_feed_supplier_pay_org_sup
    ON feed_supplier_payments (organization_id, supplier_id, paid_at DESC);

-- 8. Direct Customer Feed Credit Repayments (distinct from milk deduction auto-settlement)
CREATE TABLE IF NOT EXISTS feed_customer_repayments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    sale_id UUID REFERENCES feed_sales(id) ON DELETE SET NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0.00),
    payment_channel VARCHAR(20) NOT NULL,
    payment_reference VARCHAR(120),
    ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL,
    cash_ledger_entry_id UUID REFERENCES feed_cash_bank_ledger(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    repaid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_feed_repay_channel CHECK (payment_channel IN ('CASH', 'ONLINE', 'BANK'))
);

CREATE INDEX IF NOT EXISTS idx_feed_repay_org_cust
    ON feed_customer_repayments (organization_id, customer_id, repaid_at DESC);

CREATE INDEX IF NOT EXISTS idx_feed_sales_org_mode_date
    ON feed_sales (organization_id, payment_mode, sale_date DESC);

-- 9. Extend customer ledger constraints safely for Feed Returns & Direct Feed Repayments
ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_txn_type;
ALTER TABLE ledger_transactions ADD CONSTRAINT chk_ledger_txn_type CHECK (transaction_type IN (
    'MILK_COLLECTION_CREDIT', 'CUSTOMER_INCENTIVE_CREDIT', 'APPROVED_ADJUSTMENT_CREDIT',
    'LEDGER_ADJUSTMENT_CREDIT', 'OPENING_BALANCE_CREDIT', 'ADVANCE_RECOVERY_CREDIT',
    'CUSTOMER_RECEIPT_CREDIT', 'PAYOUT_REVERSAL_CREDIT',
    'FEED_RETURN_CREDIT', 'FEED_REPAYMENT_CREDIT',
    'CUSTOMER_ADVANCE_DEBIT', 'ADVANCE_DEBIT', 'FEED_PURCHASE_DEBIT',
    'AUTHORIZED_DEDUCTION_DEBIT', 'DEDUCTION_DEBIT', 'PAYOUT_SETTLEMENT_DEBIT',
    'PAYMENT_PAYOUT_DEBIT', 'APPROVED_ADJUSTMENT_DEBIT', 'LEDGER_ADJUSTMENT_DEBIT',
    'COLLECTION_REVERSAL_DEBIT', 'RECEIPT_REVERSAL_DEBIT', 'OPENING_BALANCE_DEBIT',
    'DAIRY_MILK_SALE_DEBIT'
));

ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_ref_entity;
ALTER TABLE ledger_transactions ADD CONSTRAINT chk_ledger_ref_entity CHECK (reference_entity IN (
    'MILK_COLLECTION', 'FEED_SALE', 'FEED_RETURN', 'FEED_REPAYMENT', 'CUSTOMER_ADVANCE',
    'CUSTOMER_DEDUCTION', 'CUSTOMER_PAYMENT', 'MANUAL_ADJUSTMENT',
    'CUSTOMER_PAYOUT', 'CUSTOMER_RECEIPT', 'PAYMENT_BATCH',
    'ADVANCE_RECOVERY', 'OPENING_BALANCE', 'DAIRY_MILK_SALE'
));
