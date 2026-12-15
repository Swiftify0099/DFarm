-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 062: FARMER ADVANCES LIFECYCLE, RECOVERIES & LEDGER CONSTRAINTS
-- ==============================================================================
-- Target: TENANT_OPERATIONAL

-- 1. Extend ledger_transactions CHECK constraints cleanly for Advances, Bonus, Retail Milk Sales, and Bill Reversals
ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_txn_type;
ALTER TABLE ledger_transactions ADD CONSTRAINT chk_ledger_txn_type CHECK (
    transaction_type IN (
        'MILK_COLLECTION_CREDIT',
        'CUSTOMER_INCENTIVE_CREDIT',
        'ANNUAL_BONUS_CREDIT',
        'APPROVED_ADJUSTMENT_CREDIT',
        'LEDGER_ADJUSTMENT_CREDIT',
        'OPENING_BALANCE_CREDIT',
        'ADVANCE_RECOVERY_CREDIT',
        'CUSTOMER_RECEIPT_CREDIT',
        'PAYOUT_REVERSAL_CREDIT',
        'FEED_RETURN_CREDIT',
        'FEED_REPAYMENT_CREDIT',
        'RETAIL_MILK_RETURN_CREDIT',
        'BILL_REVERSAL_CREDIT',
        'CUSTOMER_ADVANCE_DEBIT',
        'ADVANCE_DEBIT',
        'FEED_PURCHASE_DEBIT',
        'AUTHORIZED_DEDUCTION_DEBIT',
        'DEDUCTION_DEBIT',
        'PAYOUT_SETTLEMENT_DEBIT',
        'PAYMENT_PAYOUT_DEBIT',
        'APPROVED_ADJUSTMENT_DEBIT',
        'LEDGER_ADJUSTMENT_DEBIT',
        'COLLECTION_REVERSAL_DEBIT',
        'RECEIPT_REVERSAL_DEBIT',
        'OPENING_BALANCE_DEBIT',
        'DAIRY_MILK_SALE_DEBIT',
        'RETAIL_MILK_SALE_DEBIT',
        'ANNUAL_BONUS_REVERSAL_DEBIT',
        'BILL_REVERSAL_DEBIT'
    )
);

ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_ref_entity;
ALTER TABLE ledger_transactions ADD CONSTRAINT chk_ledger_ref_entity CHECK (
    reference_entity IN (
        'MILK_COLLECTION',
        'FEED_SALE',
        'FEED_RETURN',
        'FEED_REPAYMENT',
        'CUSTOMER_ADVANCE',
        'CUSTOMER_DEDUCTION',
        'CUSTOMER_PAYMENT',
        'MANUAL_ADJUSTMENT',
        'CUSTOMER_PAYOUT',
        'CUSTOMER_RECEIPT',
        'PAYMENT_BATCH',
        'ADVANCE_RECOVERY',
        'OPENING_BALANCE',
        'CUSTOMER_INCENTIVE',
        'DAIRY_MILK_SALE',
        'RETAIL_MILK_SALE',
        'ANNUAL_BONUS',
        'MONTHLY_BILL',
        'BULK_MILK_DISPATCH'
    )
);

-- 2. Extend customer_advances for full multi-tenant Maker-Checker & Disbursement Lifecycle
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS advance_number VARCHAR(60);
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS requested_amount NUMERIC(12,2);
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS approved_amount NUMERIC(12,2);
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS installment_count INT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS requested_by UUID REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS disbursement_channel VARCHAR(30) DEFAULT 'CASH';
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS disbursement_reference VARCHAR(120);
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL;
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE customer_advances ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE customer_advances ALTER COLUMN disbursed_by DROP NOT NULL;

UPDATE customer_advances ca
SET organization_id = dc.organization_id
FROM dairy_centers dc
WHERE ca.center_id = dc.id
  AND ca.organization_id IS NULL;

UPDATE customer_advances
SET requested_amount = principal_amount
WHERE requested_amount IS NULL;

UPDATE customer_advances
SET approved_amount = principal_amount
WHERE approved_amount IS NULL AND status IN ('APPROVED', 'ACTIVE', 'FULLY_RECOVERED');

ALTER TABLE customer_advances DROP CONSTRAINT IF EXISTS chk_advance_status;
ALTER TABLE customer_advances ADD CONSTRAINT chk_advance_status CHECK (
    status IN ('PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'REJECTED', 'FULLY_RECOVERED', 'WRITTEN_OFF')
);

CREATE INDEX IF NOT EXISTS idx_customer_advances_org_status
    ON customer_advances (organization_id, status, advance_date DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_customer_advances_org_idem
    ON customer_advances (organization_id, idempotency_key);

ALTER TABLE customer_advances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_customer_advances ON customer_advances;
CREATE POLICY tenant_session_customer_advances ON customer_advances
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 3. Create customer_advance_recoveries (Partial/Full & Bill-linked recoveries)
CREATE TABLE IF NOT EXISTS customer_advance_recoveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    advance_id UUID NOT NULL REFERENCES customer_advances(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0.00),
    recovery_mode VARCHAR(30) NOT NULL DEFAULT 'MANUAL_CASH',
    reference_bill_id UUID,
    reference_number VARCHAR(120),
    ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL,
    cash_ledger_entry_id UUID,
    idempotency_key VARCHAR(128) NOT NULL,
    recovered_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    recovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_adv_rec_mode CHECK (
        recovery_mode IN ('BILL_DEDUCTION', 'MANUAL_CASH', 'MANUAL_ONLINE', 'LEDGER_OFFSET')
    ),
    CONSTRAINT uq_adv_recovery_org_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_adv_recoveries_advance
    ON customer_advance_recoveries (advance_id, recovered_at DESC);

CREATE INDEX IF NOT EXISTS idx_adv_recoveries_org_cust
    ON customer_advance_recoveries (organization_id, customer_id, recovered_at DESC);

ALTER TABLE customer_advance_recoveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_customer_advance_recoveries ON customer_advance_recoveries;
CREATE POLICY tenant_session_customer_advance_recoveries ON customer_advance_recoveries
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
