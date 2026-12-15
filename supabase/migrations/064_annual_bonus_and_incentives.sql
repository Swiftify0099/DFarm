-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 064: ANNUAL BONUS & INCENTIVE MANAGEMENT MODULE
-- ==============================================================================
-- Target: TENANT_OPERATIONAL

-- 1. Annual Bonus Schemes (Versioned, Maker-Checker, Multi-Criteria)
CREATE TABLE IF NOT EXISTS annual_bonus_schemes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    scheme_code VARCHAR(60) NOT NULL,
    name VARCHAR(150) NOT NULL,
    financial_year VARCHAR(20) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    milk_category_filter VARCHAR(20) NOT NULL DEFAULT 'ALL',
    calculation_model VARCHAR(30) NOT NULL,
    fixed_amount_per_farmer NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    rate_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    min_avg_fat NUMERIC(4,2),
    min_avg_snf NUMERIC(4,2),
    quality_bonus_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    min_collection_liters NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    min_active_days INT NOT NULL DEFAULT 0,
    version INT NOT NULL DEFAULT 1,
    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    eligible_farmers_count INT NOT NULL DEFAULT 0,
    total_estimated_payout NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    total_posted_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    created_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    submitted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    submitted_at TIMESTAMPTZ,
    approved_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    approved_at TIMESTAMPTZ,
    posted_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    posted_at TIMESTAMPTZ,
    reversed_by UUID REFERENCES users(id) ON DELETE RESTRICT,
    reversed_at TIMESTAMPTZ,
    reversal_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bonus_dates CHECK (start_date <= end_date),
    CONSTRAINT chk_bonus_cat CHECK (milk_category_filter IN ('ALL', 'COW', 'BUFFALO')),
    CONSTRAINT chk_bonus_model CHECK (calculation_model IN ('FIXED_AMOUNT', 'PER_LITER', 'QUALITY_BASED', 'HYBRID')),
    CONSTRAINT chk_bonus_status CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'REVERSED', 'CANCELLED')),
    CONSTRAINT uq_bonus_scheme_org_code UNIQUE (organization_id, scheme_code, version)
);

CREATE INDEX IF NOT EXISTS idx_bonus_schemes_org_fy
    ON annual_bonus_schemes (organization_id, financial_year, status);

ALTER TABLE annual_bonus_schemes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_schemes ON annual_bonus_schemes;
CREATE POLICY tenant_session_annual_bonus_schemes ON annual_bonus_schemes
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 2. Annual Bonus Farmer Allocations (Per-farmer Preview, Posting & Reversal)
CREATE TABLE IF NOT EXISTS annual_bonus_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scheme_id UUID NOT NULL REFERENCES annual_bonus_schemes(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    total_liters NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    active_days INT NOT NULL DEFAULT 0,
    avg_fat NUMERIC(5,2),
    avg_snf NUMERIC(5,2),
    fixed_component NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    volume_component NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    quality_component NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    calculated_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    adjusted_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    final_bonus_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    is_eligible BOOLEAN NOT NULL DEFAULT TRUE,
    ineligibility_reason TEXT,
    payout_status VARCHAR(20) NOT NULL DEFAULT 'PREVIEW',
    ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL,
    reversal_ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bonus_alloc_status CHECK (payout_status IN ('PREVIEW', 'APPROVED', 'POSTED', 'REVERSED')),
    CONSTRAINT uq_bonus_alloc_scheme_cust UNIQUE (scheme_id, customer_id),
    CONSTRAINT uq_bonus_alloc_org_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bonus_alloc_cust
    ON annual_bonus_allocations (organization_id, customer_id, payout_status);

ALTER TABLE annual_bonus_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_allocations ON annual_bonus_allocations;
CREATE POLICY tenant_session_annual_bonus_allocations ON annual_bonus_allocations
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 3. Annual Bonus Audit Trail
CREATE TABLE IF NOT EXISTS annual_bonus_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scheme_id UUID NOT NULL REFERENCES annual_bonus_schemes(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    actor_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    action VARCHAR(40) NOT NULL,
    notes TEXT,
    metadata_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bonus_audit_scheme
    ON annual_bonus_audit_logs (scheme_id, created_at DESC);

ALTER TABLE annual_bonus_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_audit_logs ON annual_bonus_audit_logs;
CREATE POLICY tenant_session_annual_bonus_audit_logs ON annual_bonus_audit_logs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
