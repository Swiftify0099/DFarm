-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 059: MULTI-AXIS RATES, BILL PAYMENT STATE, UNION BANK FILE & DAIRY P&L
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Additive, non-destructive migration preserving all existing financial history.

-- 1. Rate Charts & Versions: Multi-axis support (FAT_ONLY, FAT_SNF, FAT_SNF_DEGREE) + OCR metadata
ALTER TABLE rate_charts
    ADD COLUMN IF NOT EXISTS axes_mode VARCHAR(30) NOT NULL DEFAULT 'FAT_SNF';

ALTER TABLE rate_charts DROP CONSTRAINT IF EXISTS chk_rate_chart_axes_mode;
ALTER TABLE rate_charts ADD CONSTRAINT chk_rate_chart_axes_mode
    CHECK (axes_mode IN ('FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE'));

ALTER TABLE rate_charts DROP CONSTRAINT IF EXISTS chk_rate_chart_pricing_type;
ALTER TABLE rate_charts ADD CONSTRAINT chk_rate_chart_pricing_type
    CHECK (pricing_type IN ('GRID', 'TOTAL_SOLIDS_FORMULA', 'TWO_AXIS_FORMULA', 'FORMULA'));

ALTER TABLE rate_chart_versions
    ADD COLUMN IF NOT EXISTS axes_mode VARCHAR(30) NOT NULL DEFAULT 'FAT_SNF',
    ADD COLUMN IF NOT EXISTS degree_min NUMERIC(5, 2),
    ADD COLUMN IF NOT EXISTS degree_max NUMERIC(5, 2),
    ADD COLUMN IF NOT EXISTS ocr_source_metadata JSONB;

ALTER TABLE rate_chart_versions DROP CONSTRAINT IF EXISTS chk_rate_version_axes_mode;
ALTER TABLE rate_chart_versions ADD CONSTRAINT chk_rate_version_axes_mode
    CHECK (axes_mode IN ('FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE'));

-- 2. Rate Chart Cells: Allow NULL snf_percentage (Fat-only charts) and optional degree_percentage
ALTER TABLE rate_chart_cells ALTER COLUMN snf_percentage DROP NOT NULL;
ALTER TABLE rate_chart_cells ADD COLUMN IF NOT EXISTS degree_percentage NUMERIC(5, 2);

ALTER TABLE rate_chart_cells DROP CONSTRAINT IF EXISTS uq_rate_chart_cell;

CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_chart_cell_fat_only
    ON rate_chart_cells (rate_chart_version_id, fat_percentage)
    WHERE snf_percentage IS NULL AND degree_percentage IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_chart_cell_fat_snf
    ON rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage)
    WHERE snf_percentage IS NOT NULL AND degree_percentage IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_rate_chart_cell_fat_snf_deg
    ON rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, degree_percentage)
    WHERE snf_percentage IS NOT NULL AND degree_percentage IS NOT NULL;

-- 3. Milk Collections & Quality Readings: Allow NULL snf_percentage (Fat-only dairies) + config snapshot
ALTER TABLE milk_collections ALTER COLUMN snf_percentage DROP NOT NULL;
ALTER TABLE collection_quality_readings ALTER COLUMN snf_percentage DROP NOT NULL;
ALTER TABLE collection_adjustments ALTER COLUMN original_snf DROP NOT NULL;
ALTER TABLE collection_adjustments ALTER COLUMN new_snf DROP NOT NULL;

ALTER TABLE milk_collections
    ADD COLUMN IF NOT EXISTS measurement_config_id UUID,
    ADD COLUMN IF NOT EXISTS measurement_config_version INTEGER,
    ADD COLUMN IF NOT EXISTS pricing_rule VARCHAR(60),
    ADD COLUMN IF NOT EXISTS applied_rate_snapshot JSONB;

-- 4. Bank Submissions: Durable file content persistence for safe idempotent re-download
ALTER TABLE bank_submissions ADD COLUMN IF NOT EXISTS file_content TEXT;

-- 5. Customer Payouts: Explicit optional linked_bill_id for bill-level settlement tracking
ALTER TABLE customer_payouts
    ADD COLUMN IF NOT EXISTS linked_bill_id UUID REFERENCES monthly_bills(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_customer_payouts_linked_bill
    ON customer_payouts (linked_bill_id)
    WHERE linked_bill_id IS NOT NULL;

-- 6. Monthly Bills: Separate Payment State (never mutates finalized snapshot totals)
ALTER TABLE monthly_bills
    ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID',
    ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS remaining_payable NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_payment_reference VARCHAR(120);

ALTER TABLE monthly_bills DROP CONSTRAINT IF EXISTS chk_monthly_bill_payment_status;
ALTER TABLE monthly_bills ADD CONSTRAINT chk_monthly_bill_payment_status
    CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID'));

-- Safe additive backfill for existing monthly_bills rows without touching finalized snapshot columns
UPDATE monthly_bills
SET amount_paid = COALESCE(settled_payouts_amount, 0.00),
    remaining_payable = GREATEST(0.00, COALESCE(net_payable_amount, 0.00) - COALESCE(settled_payouts_amount, 0.00)),
    payment_status = CASE
        WHEN COALESCE(net_payable_amount, 0.00) <= 0.00 AND COALESCE(settled_payouts_amount, 0.00) > 0.00 THEN 'PAID'
        WHEN COALESCE(settled_payouts_amount, 0.00) >= COALESCE(net_payable_amount, 0.00) AND COALESCE(net_payable_amount, 0.00) > 0.00 THEN 'PAID'
        WHEN COALESCE(settled_payouts_amount, 0.00) > 0.00 THEN 'PARTIALLY_PAID'
        ELSE 'UNPAID'
    END
WHERE remaining_payable = 0.00 AND COALESCE(net_payable_amount, 0.00) > 0.00;

-- 7. Dairy Operating Expenses (Real P&L Cost Tracking)
CREATE TABLE IF NOT EXISTS dairy_operating_expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    expense_date DATE NOT NULL,
    category VARCHAR(60) NOT NULL,
    description TEXT NOT NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0.00),
    payment_mode VARCHAR(30) NOT NULL DEFAULT 'CASH',
    payment_reference VARCHAR(120),
    status VARCHAR(20) NOT NULL DEFAULT 'POSTED',
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dairy_op_exp_category CHECK (
        category IN (
            'ELECTRICITY', 'RENT', 'SALARY_WAGES', 'MAINTENANCE',
            'TRANSPORT', 'PACKAGING', 'CHEMICALS_LAB', 'OTHER'
        )
    ),
    CONSTRAINT chk_dairy_op_exp_mode CHECK (
        payment_mode IN ('CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE', 'ONLINE')
    ),
    CONSTRAINT chk_dairy_op_exp_status CHECK (status IN ('POSTED', 'REVERSED'))
);

CREATE INDEX IF NOT EXISTS idx_dairy_op_exp_org_date
    ON dairy_operating_expenses (organization_id, expense_date DESC);

CREATE INDEX IF NOT EXISTS idx_dairy_op_exp_center_date
    ON dairy_operating_expenses (center_id, expense_date DESC)
    WHERE center_id IS NOT NULL;

ALTER TABLE dairy_operating_expenses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_operating_expenses ON dairy_operating_expenses;
CREATE POLICY tenant_session_dairy_operating_expenses ON dairy_operating_expenses
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
