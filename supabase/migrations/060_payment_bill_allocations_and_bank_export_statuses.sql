-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 060: MULTI-BILL PAYMENT ALLOCATIONS & BANK FILE EXPORT STATES
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Additive, non-destructive migration preserving all existing financial history.

-- 1. Customer Payouts: bill_allocations JSONB snapshot & org-scoped idempotency index
ALTER TABLE customer_payouts
    ADD COLUMN IF NOT EXISTS bill_allocations JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS uq_customer_payouts_org_idempotency
    ON customer_payouts (organization_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 2. Payment-to-Bill Allocation Junction Table (Problem 4E: Multiple Open Bills)
CREATE TABLE IF NOT EXISTS payment_bill_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    payout_id UUID NOT NULL REFERENCES customer_payouts(id) ON DELETE CASCADE,
    bill_id UUID NOT NULL REFERENCES monthly_bills(id) ON DELETE RESTRICT,
    allocated_amount NUMERIC(12, 2) NOT NULL CHECK (allocated_amount > 0.00),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_payment_bill_allocation UNIQUE (payout_id, bill_id)
);

CREATE INDEX IF NOT EXISTS idx_payment_bill_allocations_org
    ON payment_bill_allocations (organization_id);

CREATE INDEX IF NOT EXISTS idx_payment_bill_allocations_payout
    ON payment_bill_allocations (payout_id);

CREATE INDEX IF NOT EXISTS idx_payment_bill_allocations_bill
    ON payment_bill_allocations (bill_id);

ALTER TABLE payment_bill_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_payment_bill_allocations ON payment_bill_allocations;
CREATE POLICY tenant_session_payment_bill_allocations ON payment_bill_allocations
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 3. Accurate Bank Bulk Export States (Problem 4G: FILE_READY / FILE_EXPORTED vs SUBMITTED_TO_BANK)
ALTER TABLE bank_submissions DROP CONSTRAINT IF EXISTS chk_submission_status;
ALTER TABLE bank_submissions ADD CONSTRAINT chk_submission_status CHECK (status IN (
    'GENERATED', 'FILE_READY', 'FILE_EXPORTED',
    'SUBMITTED_TO_BANK', 'ACKNOWLEDGED', 'PROCESSING',
    'COMPLETED', 'FAILED', 'TIMEOUT_UNKNOWN'
));

ALTER TABLE payment_batches DROP CONSTRAINT IF EXISTS chk_batch_status;
ALTER TABLE payment_batches ADD CONSTRAINT chk_batch_status CHECK (status IN (
    'DRAFT', 'CALCULATED', 'UNDER_REVIEW', 'APPROVED',
    'FILE_READY', 'FILE_EXPORTED',
    'SUBMITTED', 'SUBMITTED_TO_BANK', 'PROCESSING', 'SETTLED', 'PAID',
    'PARTIALLY_SETTLED', 'PARTIALLY_PAID', 'FAILED', 'UNKNOWN', 'CANCELLED', 'RECONCILED'
));

ALTER TABLE payment_batch_items DROP CONSTRAINT IF EXISTS chk_batch_item_status;
ALTER TABLE payment_batch_items ADD CONSTRAINT chk_batch_item_status CHECK (status IN (
    'PENDING', 'CALCULATED', 'APPROVED',
    'FILE_READY', 'FILE_EXPORTED',
    'SUBMITTED', 'SUBMITTED_TO_BANK',
    'PROCESSING', 'SETTLED', 'PAID', 'FAILED', 'UNKNOWN', 'CANCELLED', 'RECONCILED'
));
