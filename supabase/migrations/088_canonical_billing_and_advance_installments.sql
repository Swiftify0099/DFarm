-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 088: CANONICAL BILLING, FEED CREDIT PARITY & ADVANCE INSTALLMENTS
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Additive, forward-only migration preserving all immutable historical ledger
-- entries and legacy advance postings.
-- ==============================================================================

-- 1. Ensure DAILY cycle type is permitted on billing_periods (idempotent with 065)
ALTER TABLE public.billing_periods DROP CONSTRAINT IF EXISTS chk_billing_cycle_type;
ALTER TABLE public.billing_periods ADD CONSTRAINT chk_billing_cycle_type CHECK (
    cycle_type IN ('DAILY', 'CALENDAR_MONTH', 'TEN_DAY', 'FIFTEEN_DAY', 'CUSTOM_PERIOD')
);

-- 2. Extend ledger_transactions CHECK constraints for ADVANCE_INSTALLMENT_DEBIT
ALTER TABLE public.ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_txn_type;
ALTER TABLE public.ledger_transactions ADD CONSTRAINT chk_ledger_txn_type CHECK (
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
        'RETAIL_MILK_PAYMENT_CREDIT',
        'RETAIL_MILK_SALE_REVERSAL_CREDIT',
        'BILL_REVERSAL_CREDIT',
        'CUSTOMER_ADVANCE_DEBIT',
        'ADVANCE_DEBIT',
        'ADVANCE_INSTALLMENT_DEBIT',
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
        'BILL_REVERSAL_DEBIT',
        'ADVANCE_RECOVERY_REVERSAL_DEBIT'
    )
);

ALTER TABLE public.ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_ref_entity;
ALTER TABLE public.ledger_transactions ADD CONSTRAINT chk_ledger_ref_entity CHECK (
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
        'ADVANCE_INSTALLMENT',
        'OPENING_BALANCE',
        'CUSTOMER_INCENTIVE',
        'DAIRY_MILK_SALE',
        'RETAIL_MILK_SALE',
        'RETAIL_MILK_PAYMENT',
        'RETAIL_MILK_RETURN',
        'ANNUAL_BONUS',
        'MONTHLY_BILL',
        'BULK_MILK_DISPATCH'
    )
);

-- 3. Extend monthly_bill_items CHECK constraint for explicit feed repayments & returns
ALTER TABLE public.monthly_bill_items DROP CONSTRAINT IF EXISTS chk_bill_item_type;
ALTER TABLE public.monthly_bill_items ADD CONSTRAINT chk_bill_item_type CHECK (
    item_type IN (
        'MILK_COLLECTION',
        'FEED_PURCHASE',
        'FEED_REPAYMENT',
        'FEED_RETURN',
        'ADVANCE_RECOVERY',
        'DEDUCTION',
        'SETTLED_PAYMENT',
        'INCENTIVE_CREDIT',
        'LEDGER_ADJUSTMENT'
    )
);

-- 4. Additive canonical breakdown columns on monthly_bills
ALTER TABLE public.monthly_bills
    ADD COLUMN IF NOT EXISTS feed_repayment_credits NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS feed_return_credits NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS advance_installment_debit NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS pending_payout_reservations NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS amount_due_to_dairy NUMERIC(12,2) NOT NULL DEFAULT 0.00;

-- 5. Additive accounting mode & installment schedule metadata on customer_advances
--    All pre-existing rows preserve LEGACY_FULL_PRINCIPAL_DEBIT so they are NEVER double-debited.
ALTER TABLE public.customer_advances
    ADD COLUMN IF NOT EXISTS accounting_mode VARCHAR(40) NOT NULL DEFAULT 'LEGACY_FULL_PRINCIPAL_DEBIT',
    ADD COLUMN IF NOT EXISTS first_due_date DATE,
    ADD COLUMN IF NOT EXISTS installment_frequency VARCHAR(20) NOT NULL DEFAULT 'MONTHLY';

ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_accounting_mode;
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_accounting_mode CHECK (
    accounting_mode IN ('LEGACY_FULL_PRINCIPAL_DEBIT', 'INSTALLMENT_SCHEDULE')
);

ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_installment_frequency;
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_installment_frequency CHECK (
    installment_frequency IN ('MONTHLY', 'FORTNIGHTLY', 'TEN_DAY', 'DAILY', 'ONE_TIME')
);

-- 6. Deterministic Installment Schedule Table for INSTALLMENT_SCHEDULE advances
CREATE TABLE IF NOT EXISTS public.customer_advance_installments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    advance_id UUID NOT NULL REFERENCES public.customer_advances(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES public.dairy_centers(id) ON DELETE RESTRICT,
    installment_number INT NOT NULL CHECK (installment_number >= 1),
    due_date DATE NOT NULL,
    principal_amount NUMERIC(12,2) NOT NULL CHECK (principal_amount > 0.00),
    recovered_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (recovered_amount >= 0.00),
    status VARCHAR(20) NOT NULL DEFAULT 'DUE',
    bill_id UUID REFERENCES public.monthly_bills(id) ON DELETE RESTRICT,
    recovery_id UUID REFERENCES public.customer_advance_recoveries(id) ON DELETE RESTRICT,
    ledger_transaction_id UUID REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
    reversal_ledger_transaction_id UUID REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
    recovered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_adv_installment_num UNIQUE (advance_id, installment_number),
    CONSTRAINT chk_adv_inst_status CHECK (status IN ('DUE', 'RECOVERED', 'REVERSED', 'WAIVED')),
    CONSTRAINT chk_adv_inst_bounds CHECK (recovered_amount <= principal_amount)
);

CREATE INDEX IF NOT EXISTS idx_adv_inst_org_cust_due
    ON public.customer_advance_installments (organization_id, customer_id, status, due_date);

CREATE INDEX IF NOT EXISTS idx_adv_inst_bill
    ON public.customer_advance_installments (bill_id)
    WHERE bill_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_adv_inst_advance
    ON public.customer_advance_installments (advance_id, installment_number ASC);

DROP TRIGGER IF EXISTS trg_set_customer_advance_installments_updated_at ON public.customer_advance_installments;
CREATE TRIGGER trg_set_customer_advance_installments_updated_at
    BEFORE UPDATE ON public.customer_advance_installments
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

ALTER TABLE public.customer_advance_installments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_customer_advance_installments ON public.customer_advance_installments;
CREATE POLICY tenant_session_customer_advance_installments ON public.customer_advance_installments
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS service_role_customer_advance_installments ON public.customer_advance_installments;
CREATE POLICY service_role_customer_advance_installments ON public.customer_advance_installments
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

-- 7. Balanced Double-Entry Subledger for Advance Receivable movements
--    Records DISBURSEMENT (Debit ADVANCE_RECEIVABLE / Credit CASH_BANK) and
--    DIRECT REPAYMENT / REVERSAL without prematurely debiting CUSTOMER_PAYABLE.
CREATE TABLE IF NOT EXISTS public.advance_receivable_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES public.dairy_centers(id) ON DELETE RESTRICT,
    advance_id UUID NOT NULL REFERENCES public.customer_advances(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
    journal_group_id UUID NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    account_type VARCHAR(30) NOT NULL,
    entry_type VARCHAR(10) NOT NULL,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0.00),
    reference_entity VARCHAR(40),
    reference_id UUID,
    idempotency_key VARCHAR(128) NOT NULL,
    description TEXT,
    created_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_adv_rec_entry_event CHECK (
        event_type IN ('DISBURSEMENT', 'INSTALLMENT_RECOVERY', 'INSTALLMENT_REVERSAL', 'MANUAL_REPAYMENT', 'MANUAL_REPAYMENT_REVERSAL')
    ),
    CONSTRAINT chk_adv_rec_entry_acct CHECK (
        account_type IN ('ADVANCE_RECEIVABLE', 'CASH_BANK', 'CUSTOMER_PAYABLE')
    ),
    CONSTRAINT chk_adv_rec_entry_dir CHECK (entry_type IN ('DEBIT', 'CREDIT')),
    CONSTRAINT uq_adv_rec_entry_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_adv_rec_entries_advance
    ON public.advance_receivable_entries (organization_id, advance_id, created_at ASC);

ALTER TABLE public.advance_receivable_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_advance_receivable_entries ON public.advance_receivable_entries;
CREATE POLICY tenant_session_advance_receivable_entries ON public.advance_receivable_entries
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS service_role_advance_receivable_entries ON public.advance_receivable_entries;
CREATE POLICY service_role_advance_receivable_entries ON public.advance_receivable_entries
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

-- 8. Ensure payment_bill_allocations lookup index for deterministic batch/bill reconciliation
CREATE INDEX IF NOT EXISTS idx_payment_bill_alloc_org_bill
    ON public.payment_bill_allocations (organization_id, bill_id);
