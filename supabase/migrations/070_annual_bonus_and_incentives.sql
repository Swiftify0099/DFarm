-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 070: ANNUAL BONUS & INCENTIVES FULL LIFECYCLE, SNAPSHOTS & HARDENING
-- ==============================================================================
-- Track: TENANT_OPERATIONAL
-- Predecessors: 064_annual_bonus_and_incentives.sql, 068_retail_milk_sales_and_bulk_dispatch.sql
-- Goals:
--   1. Preserve 064 tables/data while upgrading the Annual Bonus & Incentives
--      schema to full Phase 2B production requirements without duplicating
--      customer ledger or financial accounting tables.
--   2. Add annual_bonus_periods (annual/custom bonus cycles & safe period closure),
--      annual_bonus_eligibility_rules (cow/buffalo & center-specific criteria),
--      annual_bonus_calculation_snapshots (immutable calculation inputs & formula
--      reproducibility), annual_bonus_approvals (review/approval/override history),
--      annual_bonus_posting_failures (retry diagnostics), and
--      annual_bonus_idempotency_records.
--   3. Support full workflow DRAFT -> CALCULATED -> REVIEWED -> APPROVED -> POSTED,
--      plus REJECTED, CANCELLED, and REVERSED with strict maker-checker constraints,
--      Tier A/B precision, composite tenant FKs, RLS parity, and append-only
--      audit/snapshot triggers.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. PRE-FLIGHT INTEGRITY CHECKS & SAFE NORMALIZATION
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_count BIGINT;
    v_sample TEXT;
BEGIN
    -- Verify zero cross-tenant or orphan annual_bonus_allocations rows
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT a.id
        FROM public.annual_bonus_allocations a
        LEFT JOIN public.annual_bonus_schemes s ON s.id = a.scheme_id
        LEFT JOIN public.customers c ON c.id = a.customer_id
        WHERE s.id IS NULL
           OR c.id IS NULL
           OR s.organization_id <> a.organization_id
           OR c.organization_id <> a.organization_id
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_070_ORPHAN_ALLOCATION: % annual_bonus_allocations row(s) have missing or cross-tenant scheme/customer references (sample: %)', v_count, v_sample;
    END IF;

    -- Verify zero cross-tenant or orphan annual_bonus_audit_logs rows
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT l.id
        FROM public.annual_bonus_audit_logs l
        LEFT JOIN public.annual_bonus_schemes s ON s.id = l.scheme_id
        WHERE s.id IS NULL
           OR s.organization_id <> l.organization_id
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_070_ORPHAN_AUDIT: % annual_bonus_audit_logs row(s) have missing or cross-tenant scheme references (sample: %)', v_count, v_sample;
    END IF;

    -- Ensure parent composite unique keys exist for organization-aware FKs
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_dairy_centers_org_id') THEN
        ALTER TABLE public.dairy_centers ADD CONSTRAINT uq_dairy_centers_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_customers_org_id') THEN
        ALTER TABLE public.customers ADD CONSTRAINT uq_customers_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_ledger_transactions_org_id') THEN
        ALTER TABLE public.ledger_transactions ADD CONSTRAINT uq_ledger_transactions_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_bonus_schemes_org_id') THEN
        ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT uq_bonus_schemes_org_id UNIQUE (organization_id, id);
    END IF;
END $$;

-- Note: Pre-070 PENDING_APPROVAL rows are normalized below after reviewed_by/reviewed_at columns are added.

-- ------------------------------------------------------------------------------
-- 2. BONUS EFFECTIVE PERIODS & SAFE PERIOD CLOSURE
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_bonus_periods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    period_code VARCHAR(60) NOT NULL,
    name VARCHAR(150) NOT NULL,
    period_type VARCHAR(30) NOT NULL DEFAULT 'ANNUAL',
    financial_year VARCHAR(20) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    closed_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    closed_at TIMESTAMPTZ,
    closure_notes TEXT,
    reopened_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    reopened_at TIMESTAMPTZ,
    reopen_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bonus_period_org_id UNIQUE (organization_id, id),
    CONSTRAINT uq_bonus_period_org_code UNIQUE (organization_id, period_code),
    CONSTRAINT chk_bonus_period_dates CHECK (start_date <= end_date),
    CONSTRAINT chk_bonus_period_type CHECK (period_type IN ('ANNUAL', 'HALF_YEARLY', 'QUARTERLY', 'CUSTOM')),
    CONSTRAINT chk_bonus_period_status CHECK (status IN ('OPEN', 'CLOSED')),
    CONSTRAINT chk_bonus_period_closed_meta CHECK (
        status <> 'CLOSED' OR (closed_by IS NOT NULL AND closed_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_bonus_periods_org_fy
    ON public.annual_bonus_periods (organization_id, financial_year, status);

ALTER TABLE public.annual_bonus_periods ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_periods ON public.annual_bonus_periods;
CREATE POLICY tenant_session_annual_bonus_periods ON public.annual_bonus_periods
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_annual_bonus_periods ON public.annual_bonus_periods;
CREATE POLICY service_role_annual_bonus_periods ON public.annual_bonus_periods
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_annual_bonus_periods ON public.annual_bonus_periods;
CREATE TRIGGER set_timestamp_annual_bonus_periods
    BEFORE UPDATE ON public.annual_bonus_periods
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ------------------------------------------------------------------------------
-- 3. EXTEND ANNUAL_BONUS_SCHEMES (VERSIONS, ELIGIBILITY, WORKFLOW, MAKER-CHECKER)
-- ------------------------------------------------------------------------------
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS period_id UUID REFERENCES public.annual_bonus_periods(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS parent_scheme_id UUID REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS scheme_type VARCHAR(30) NOT NULL DEFAULT 'ANNUAL_BONUS';
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS period_type VARCHAR(30) NOT NULL DEFAULT 'ANNUAL';
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS ledger_transaction_type VARCHAR(40) NOT NULL DEFAULT 'CUSTOMER_INCENTIVE_CREDIT';
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS bonus_percentage NUMERIC(6,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS max_bonus_per_farmer NUMERIC(12,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS min_collection_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS quality_gate_mode VARCHAR(30) NOT NULL DEFAULT 'COMPONENT_ONLY';
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS missing_measurement_policy VARCHAR(40) NOT NULL DEFAULT 'REJECT_IF_REQUIRED';
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS rounding_mode VARCHAR(30) NOT NULL DEFAULT 'ROUND_HALF_UP';
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cow_rate_per_liter NUMERIC(10,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS buffalo_rate_per_liter NUMERIC(10,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cow_quality_bonus_per_liter NUMERIC(10,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS buffalo_quality_bonus_per_liter NUMERIC(10,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cow_min_avg_fat NUMERIC(5,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS buffalo_min_avg_fat NUMERIC(5,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cow_min_avg_snf NUMERIC(5,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS buffalo_min_avg_snf NUMERIC(5,2);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS eligibility_config_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS formula_config_json JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS calculation_run_no INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS last_calculated_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS last_calculated_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS review_notes TEXT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS maker_checker_override_reason TEXT;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS post_idempotency_key VARCHAR(128);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS reversal_idempotency_key VARCHAR(128);
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS posted_allocations_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS failed_allocations_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_schemes ADD COLUMN IF NOT EXISTS snapshot_locked_at TIMESTAMPTZ;

-- Standardize FAT/SNF threshold precision from NUMERIC(4,2) to NUMERIC(5,2)
ALTER TABLE public.annual_bonus_schemes ALTER COLUMN min_avg_fat TYPE NUMERIC(5,2);
ALTER TABLE public.annual_bonus_schemes ALTER COLUMN min_avg_snf TYPE NUMERIC(5,2);

-- Backfill legacy pre-070 PENDING_APPROVAL rows cleanly into REVIEWED
UPDATE public.annual_bonus_schemes
SET status = 'REVIEWED',
    reviewed_by = COALESCE(reviewed_by, submitted_by, created_by),
    reviewed_at = COALESCE(reviewed_at, submitted_at, updated_at, created_at)
WHERE status = 'PENDING_APPROVAL';

-- Backfill calculation_run_no on pre-existing schemes with allocations
UPDATE public.annual_bonus_schemes
SET calculation_run_no = 1,
    last_calculated_by = COALESCE(last_calculated_by, created_by),
    last_calculated_at = COALESCE(last_calculated_at, updated_at, created_at)
WHERE calculation_run_no = 0
  AND (eligible_farmers_count > 0 OR status IN ('CALCULATED', 'REVIEWED', 'APPROVED', 'POSTED', 'REVERSED'));

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_status;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_status CHECK (
    status IN ('DRAFT', 'CALCULATED', 'REVIEWED', 'APPROVED', 'POSTED', 'REJECTED', 'CANCELLED', 'REVERSED')
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_scheme_type;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_scheme_type CHECK (
    scheme_type IN ('ANNUAL_BONUS', 'INCENTIVE', 'FESTIVAL_BONUS', 'QUALITY_INCENTIVE')
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_period_type_scheme;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_period_type_scheme CHECK (
    period_type IN ('ANNUAL', 'HALF_YEARLY', 'QUARTERLY', 'CUSTOM')
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_ledger_txn_type;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_ledger_txn_type CHECK (
    ledger_transaction_type IN ('CUSTOMER_INCENTIVE_CREDIT', 'ANNUAL_BONUS_CREDIT')
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_quality_gate_mode;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_quality_gate_mode CHECK (
    quality_gate_mode IN ('COMPONENT_ONLY', 'FULL_SCHEME_GATE')
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_missing_meas_policy;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_missing_meas_policy CHECK (
    missing_measurement_policy IN ('REJECT_IF_REQUIRED', 'REQUIRE_ALL_MEASUREMENTS')
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_nonneg_params;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_nonneg_params CHECK (
    fixed_amount_per_farmer >= 0.00
    AND rate_per_liter >= 0.00
    AND quality_bonus_per_liter >= 0.00
    AND bonus_percentage >= 0.00
    AND bonus_percentage <= 500.00
    AND (max_bonus_per_farmer IS NULL OR max_bonus_per_farmer >= 0.00)
    AND min_collection_liters >= 0.00
    AND min_active_days >= 0
    AND min_collection_count >= 0
    AND (min_avg_fat IS NULL OR (min_avg_fat >= 0.00 AND min_avg_fat <= 18.00))
    AND (min_avg_snf IS NULL OR (min_avg_snf >= 0.00 AND min_avg_snf <= 16.00))
    AND (cow_rate_per_liter IS NULL OR cow_rate_per_liter >= 0.00)
    AND (buffalo_rate_per_liter IS NULL OR buffalo_rate_per_liter >= 0.00)
    AND (cow_quality_bonus_per_liter IS NULL OR cow_quality_bonus_per_liter >= 0.00)
    AND (buffalo_quality_bonus_per_liter IS NULL OR buffalo_quality_bonus_per_liter >= 0.00)
    AND eligible_farmers_count >= 0
    AND posted_allocations_count >= 0
    AND failed_allocations_count >= 0
    AND total_estimated_payout >= 0.00
    AND total_posted_amount >= 0.00
    AND version >= 1
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_maker_checker;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_maker_checker CHECK (
    approved_by IS NULL
    OR (
        approved_by <> created_by
        AND (submitted_by IS NULL OR approved_by <> submitted_by)
        AND (reviewed_by IS NULL OR approved_by <> reviewed_by)
    )
    OR LENGTH(BTRIM(COALESCE(maker_checker_override_reason, ''))) >= 5
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_rejected_reason;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_rejected_reason CHECK (
    status <> 'REJECTED' OR (rejected_by IS NOT NULL AND rejected_at IS NOT NULL AND LENGTH(BTRIM(COALESCE(rejection_reason, ''))) >= 3)
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_cancelled_reason;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_cancelled_reason CHECK (
    status <> 'CANCELLED' OR (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL AND LENGTH(BTRIM(COALESCE(cancellation_reason, ''))) >= 3)
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS chk_bonus_reversed_reason;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT chk_bonus_reversed_reason CHECK (
    status <> 'REVERSED' OR (reversed_by IS NOT NULL AND reversed_at IS NOT NULL AND LENGTH(BTRIM(COALESCE(reversal_reason, ''))) >= 3)
);

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS fk_bonus_scheme_org_period;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT fk_bonus_scheme_org_period
    FOREIGN KEY (organization_id, period_id) REFERENCES public.annual_bonus_periods(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.annual_bonus_schemes DROP CONSTRAINT IF EXISTS fk_bonus_scheme_org_center;
ALTER TABLE public.annual_bonus_schemes ADD CONSTRAINT fk_bonus_scheme_org_center
    FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_bonus_scheme_org_post_idem
    ON public.annual_bonus_schemes (organization_id, post_idempotency_key)
    WHERE post_idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_bonus_scheme_org_rev_idem
    ON public.annual_bonus_schemes (organization_id, reversal_idempotency_key)
    WHERE reversal_idempotency_key IS NOT NULL;

DROP POLICY IF EXISTS service_role_annual_bonus_schemes ON public.annual_bonus_schemes;
CREATE POLICY service_role_annual_bonus_schemes ON public.annual_bonus_schemes
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_annual_bonus_schemes ON public.annual_bonus_schemes;
CREATE TRIGGER set_timestamp_annual_bonus_schemes
    BEFORE UPDATE ON public.annual_bonus_schemes
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ------------------------------------------------------------------------------
-- 4. STRUCTURED ELIGIBILITY & CENTER/CATEGORY CRITERIA RULES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_bonus_eligibility_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    scheme_id UUID NOT NULL REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES public.dairy_centers(id) ON DELETE RESTRICT,
    milk_category VARCHAR(20) NOT NULL DEFAULT 'ALL',
    min_collection_liters NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    min_active_days INT NOT NULL DEFAULT 0,
    min_collection_count INT NOT NULL DEFAULT 0,
    min_avg_fat NUMERIC(5,2),
    min_avg_snf NUMERIC(5,2),
    fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    rate_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    quality_bonus_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0.00,
    bonus_percentage NUMERIC(6,2) NOT NULL DEFAULT 0.00,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bonus_rule_cat CHECK (milk_category IN ('ALL', 'COW', 'BUFFALO')),
    CONSTRAINT chk_bonus_rule_nonneg CHECK (
        min_collection_liters >= 0.000
        AND min_active_days >= 0
        AND min_collection_count >= 0
        AND fixed_amount >= 0.00
        AND rate_per_liter >= 0.00
        AND quality_bonus_per_liter >= 0.00
        AND bonus_percentage >= 0.00
    ),
    CONSTRAINT fk_bonus_rule_org_scheme FOREIGN KEY (organization_id, scheme_id)
        REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bonus_rule_org_center FOREIGN KEY (organization_id, center_id)
        REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_bonus_rules_scheme
    ON public.annual_bonus_eligibility_rules (organization_id, scheme_id, is_active);

ALTER TABLE public.annual_bonus_eligibility_rules ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_eligibility_rules ON public.annual_bonus_eligibility_rules;
CREATE POLICY tenant_session_annual_bonus_eligibility_rules ON public.annual_bonus_eligibility_rules
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_annual_bonus_eligibility_rules ON public.annual_bonus_eligibility_rules;
CREATE POLICY service_role_annual_bonus_eligibility_rules ON public.annual_bonus_eligibility_rules
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_annual_bonus_eligibility_rules ON public.annual_bonus_eligibility_rules;
CREATE TRIGGER set_timestamp_annual_bonus_eligibility_rules
    BEFORE UPDATE ON public.annual_bonus_eligibility_rules
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ------------------------------------------------------------------------------
-- 5. EXTEND & HARDEN ANNUAL_BONUS_ALLOCATIONS (SNAPSHOTS, FAILURES, REVERSALS)
-- ------------------------------------------------------------------------------
-- Replace 064 ON DELETE CASCADE on annual_bonus_allocations.scheme_id with ON DELETE RESTRICT
DO $$
DECLARE
    v_fk_name TEXT;
BEGIN
    SELECT tc.constraint_name
    INTO v_fk_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'annual_bonus_allocations'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'scheme_id'
    LIMIT 1;
    IF v_fk_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT %I;', v_fk_name);
    END IF;
    ALTER TABLE public.annual_bonus_allocations
        ADD CONSTRAINT fk_bonus_alloc_scheme_restrict
        FOREIGN KEY (scheme_id) REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT;
END $$;

ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS calculation_run_no INT NOT NULL DEFAULT 1;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS farmer_code_snapshot VARCHAR(30);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS customer_name_snapshot VARCHAR(150);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS center_name_snapshot VARCHAR(150);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS customer_status_snapshot VARCHAR(30);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS cow_liters NUMERIC(12,3) NOT NULL DEFAULT 0.000;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS buffalo_liters NUMERIC(12,3) NOT NULL DEFAULT 0.000;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS collection_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS eligible_milk_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS missing_fat_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS missing_snf_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS invalid_measurement_count INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS quality_basis VARCHAR(150);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS applied_rate_per_liter NUMERIC(10,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS applied_percentage NUMERIC(6,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS applied_fixed_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS percentage_component NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS override_reason TEXT;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS adjusted_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS adjusted_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS ledger_transaction_type VARCHAR(40);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS reversal_idempotency_key VARCHAR(128);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS posted_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS reversal_reason TEXT;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS posting_attempts INT NOT NULL DEFAULT 0;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS last_posting_attempt_at TIMESTAMPTZ;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS posting_error_code VARCHAR(80);
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS posting_error_message TEXT;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS is_snapshot_locked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.annual_bonus_allocations ADD COLUMN IF NOT EXISTS calculated_at TIMESTAMPTZ;

UPDATE public.annual_bonus_allocations
SET is_snapshot_locked = TRUE
WHERE payout_status IN ('APPROVED', 'POSTED', 'REVERSED')
  AND is_snapshot_locked = FALSE;

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS uq_bonus_alloc_org_id;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT uq_bonus_alloc_org_id UNIQUE (organization_id, id);

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS chk_bonus_alloc_status;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT chk_bonus_alloc_status CHECK (
    payout_status IN ('PREVIEW', 'CALCULATED', 'REVIEWED', 'APPROVED', 'POSTED', 'FAILED', 'REVERSED', 'INELIGIBLE')
);

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS chk_bonus_alloc_nonneg;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT chk_bonus_alloc_nonneg CHECK (
    total_liters >= 0.000
    AND cow_liters >= 0.000
    AND buffalo_liters >= 0.000
    AND active_days >= 0
    AND collection_count >= 0
    AND eligible_milk_amount >= 0.00
    AND missing_fat_count >= 0
    AND missing_snf_count >= 0
    AND invalid_measurement_count >= 0
    AND fixed_component >= 0.00
    AND volume_component >= 0.00
    AND quality_component >= 0.00
    AND percentage_component >= 0.00
    AND calculated_amount >= 0.00
    AND final_bonus_amount >= 0.00
    AND posting_attempts >= 0
);

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS chk_bonus_alloc_final_math;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT chk_bonus_alloc_final_math CHECK (
    ABS(final_bonus_amount - GREATEST(0.00, calculated_amount + adjusted_amount)) <= 0.01
);

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS fk_bonus_alloc_org_scheme;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT fk_bonus_alloc_org_scheme
    FOREIGN KEY (organization_id, scheme_id) REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS fk_bonus_alloc_org_customer;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT fk_bonus_alloc_org_customer
    FOREIGN KEY (organization_id, customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS fk_bonus_alloc_org_center;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT fk_bonus_alloc_org_center
    FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.annual_bonus_allocations DROP CONSTRAINT IF EXISTS fk_bonus_alloc_org_ledger;
ALTER TABLE public.annual_bonus_allocations ADD CONSTRAINT fk_bonus_alloc_org_ledger
    FOREIGN KEY (organization_id, ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_bonus_alloc_org_rev_idem
    ON public.annual_bonus_allocations (organization_id, reversal_idempotency_key)
    WHERE reversal_idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_bonus_alloc_one_ledger_txn
    ON public.annual_bonus_allocations (ledger_transaction_id)
    WHERE ledger_transaction_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_bonus_alloc_one_rev_txn
    ON public.annual_bonus_allocations (reversal_ledger_transaction_id)
    WHERE reversal_ledger_transaction_id IS NOT NULL;

DROP POLICY IF EXISTS service_role_annual_bonus_allocations ON public.annual_bonus_allocations;
CREATE POLICY service_role_annual_bonus_allocations ON public.annual_bonus_allocations
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_annual_bonus_allocations ON public.annual_bonus_allocations;
CREATE TRIGGER set_timestamp_annual_bonus_allocations
    BEFORE UPDATE ON public.annual_bonus_allocations
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

CREATE OR REPLACE FUNCTION public.fn_guard_bonus_allocation_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD.is_snapshot_locked = TRUE OR OLD.payout_status IN ('APPROVED', 'POSTED', 'REVERSED') THEN
            RAISE EXCEPTION 'IMMUTABLE_BONUS_ALLOCATION: Deleting approved, posted, or reversed bonus allocations is strictly forbidden.'
                USING ERRCODE = '22000';
        END IF;
        RETURN OLD;
    END IF;

    IF OLD.is_snapshot_locked = TRUE OR OLD.payout_status IN ('APPROVED', 'POSTED', 'REVERSED') THEN
        IF NEW.scheme_id <> OLD.scheme_id
           OR NEW.organization_id <> OLD.organization_id
           OR NEW.customer_id <> OLD.customer_id
           OR NEW.total_liters <> OLD.total_liters
           OR NEW.active_days <> OLD.active_days
           OR NEW.calculated_amount <> OLD.calculated_amount
           OR NEW.adjusted_amount <> OLD.adjusted_amount
           OR NEW.final_bonus_amount <> OLD.final_bonus_amount
           OR NEW.idempotency_key <> OLD.idempotency_key THEN
            RAISE EXCEPTION 'IMMUTABLE_BONUS_ALLOCATION: Locked calculation inputs and amounts cannot be modified after approval or posting.'
                USING ERRCODE = '22000';
        END IF;

        IF OLD.payout_status = 'REVERSED' AND NEW.payout_status <> 'REVERSED' THEN
            RAISE EXCEPTION 'IMMUTABLE_BONUS_ALLOCATION: Reversed bonus allocations cannot transition back.'
                USING ERRCODE = '22000';
        END IF;
        IF OLD.payout_status = 'POSTED' AND NEW.payout_status NOT IN ('POSTED', 'REVERSED') THEN
            RAISE EXCEPTION 'IMMUTABLE_BONUS_ALLOCATION: Posted bonus allocations can only transition to REVERSED.'
                USING ERRCODE = '22000';
        END IF;
        IF OLD.payout_status = 'POSTED' AND OLD.ledger_transaction_id IS NOT NULL
           AND NEW.ledger_transaction_id IS DISTINCT FROM OLD.ledger_transaction_id THEN
            RAISE EXCEPTION 'IMMUTABLE_BONUS_ALLOCATION: Posted ledger_transaction_id cannot be overwritten.'
                USING ERRCODE = '22000';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_bonus_allocation_immutability ON public.annual_bonus_allocations;
CREATE TRIGGER trg_guard_bonus_allocation_immutability
    BEFORE UPDATE OR DELETE ON public.annual_bonus_allocations
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bonus_allocation_immutability();

-- ------------------------------------------------------------------------------
-- 6. APPEND-ONLY CALCULATION INPUT SNAPSHOTS (HISTORICAL REPRODUCIBILITY)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_bonus_calculation_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    scheme_id UUID NOT NULL REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT,
    allocation_id UUID NOT NULL REFERENCES public.annual_bonus_allocations(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
    calculation_run_no INT NOT NULL CHECK (calculation_run_no >= 1),
    snapshot_phase VARCHAR(20) NOT NULL DEFAULT 'PREVIEW' CHECK (snapshot_phase IN ('PREVIEW', 'APPROVED_LOCKED')),
    scheme_config_snapshot JSONB NOT NULL,
    customer_snapshot JSONB NOT NULL,
    collections_snapshot JSONB NOT NULL,
    formula_breakdown JSONB NOT NULL,
    calculated_amount NUMERIC(12,2) NOT NULL CHECK (calculated_amount >= 0.00),
    is_eligible BOOLEAN NOT NULL,
    exclusion_reason TEXT,
    snapshot_hash VARCHAR(64) NOT NULL,
    calculated_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bonus_snapshot_run UNIQUE (scheme_id, allocation_id, calculation_run_no),
    CONSTRAINT fk_bonus_snap_org_scheme FOREIGN KEY (organization_id, scheme_id)
        REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bonus_snap_org_alloc FOREIGN KEY (organization_id, allocation_id)
        REFERENCES public.annual_bonus_allocations(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bonus_snap_org_customer FOREIGN KEY (organization_id, customer_id)
        REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_bonus_snapshots_alloc
    ON public.annual_bonus_calculation_snapshots (organization_id, allocation_id, calculation_run_no DESC);

ALTER TABLE public.annual_bonus_calculation_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_calculation_snapshots ON public.annual_bonus_calculation_snapshots;
CREATE POLICY tenant_session_annual_bonus_calculation_snapshots ON public.annual_bonus_calculation_snapshots
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_annual_bonus_calculation_snapshots ON public.annual_bonus_calculation_snapshots;
CREATE POLICY service_role_annual_bonus_calculation_snapshots ON public.annual_bonus_calculation_snapshots
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_bonus_append_only()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: Bonus snapshot, approval, and audit log tables are strictly append-only.'
        USING ERRCODE = '22000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_bonus_snapshots_append_only ON public.annual_bonus_calculation_snapshots;
CREATE TRIGGER trg_guard_bonus_snapshots_append_only
    BEFORE UPDATE OR DELETE ON public.annual_bonus_calculation_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bonus_append_only();

-- ------------------------------------------------------------------------------
-- 7. APPEND-ONLY BONUS APPROVALS, POSTING FAILURES & IDEMPOTENCY RECORDS
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.annual_bonus_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    scheme_id UUID NOT NULL REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT,
    from_status VARCHAR(30),
    to_status VARCHAR(30) NOT NULL,
    decision VARCHAR(30) NOT NULL CHECK (
        decision IN ('CALCULATED', 'REVIEWED', 'APPROVED', 'REJECTED', 'CANCELLED', 'POSTED', 'REVERSED', 'OVERRIDE_ADJUSTED')
    ),
    actor_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    actor_name VARCHAR(150),
    actor_role VARCHAR(40),
    notes TEXT,
    override_reason TEXT,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_bonus_app_org_scheme FOREIGN KEY (organization_id, scheme_id)
        REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_bonus_approvals_scheme
    ON public.annual_bonus_approvals (organization_id, scheme_id, created_at DESC);

ALTER TABLE public.annual_bonus_approvals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_approvals ON public.annual_bonus_approvals;
CREATE POLICY tenant_session_annual_bonus_approvals ON public.annual_bonus_approvals
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_annual_bonus_approvals ON public.annual_bonus_approvals;
CREATE POLICY service_role_annual_bonus_approvals ON public.annual_bonus_approvals
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_guard_bonus_approvals_append_only ON public.annual_bonus_approvals;
CREATE TRIGGER trg_guard_bonus_approvals_append_only
    BEFORE UPDATE OR DELETE ON public.annual_bonus_approvals
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bonus_append_only();

CREATE TABLE IF NOT EXISTS public.annual_bonus_posting_failures (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    scheme_id UUID NOT NULL REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT,
    allocation_id UUID NOT NULL REFERENCES public.annual_bonus_allocations(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
    attempt_number INT NOT NULL CHECK (attempt_number >= 1),
    error_code VARCHAR(80) NOT NULL,
    error_message TEXT NOT NULL,
    idempotency_key VARCHAR(128),
    actor_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    resolved_at TIMESTAMPTZ,
    resolved_ledger_transaction_id UUID REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_bonus_fail_org_scheme FOREIGN KEY (organization_id, scheme_id)
        REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bonus_fail_org_alloc FOREIGN KEY (organization_id, allocation_id)
        REFERENCES public.annual_bonus_allocations(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bonus_fail_org_customer FOREIGN KEY (organization_id, customer_id)
        REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_bonus_failures_scheme
    ON public.annual_bonus_posting_failures (organization_id, scheme_id, resolved_at, created_at DESC);

ALTER TABLE public.annual_bonus_posting_failures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_posting_failures ON public.annual_bonus_posting_failures;
CREATE POLICY tenant_session_annual_bonus_posting_failures ON public.annual_bonus_posting_failures
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_annual_bonus_posting_failures ON public.annual_bonus_posting_failures;
CREATE POLICY service_role_annual_bonus_posting_failures ON public.annual_bonus_posting_failures
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.annual_bonus_idempotency_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    operation_type VARCHAR(40) NOT NULL CHECK (
        operation_type IN ('CREATE_SCHEME', 'CALCULATE', 'POST_SCHEME', 'POST_ALLOCATION', 'REVERSE_SCHEME', 'REVERSE_ALLOCATION', 'CLOSE_PERIOD')
    ),
    idempotency_key VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    scheme_id UUID REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT,
    allocation_id UUID REFERENCES public.annual_bonus_allocations(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
    response_snapshot JSONB,
    created_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bonus_idem_org_op_key UNIQUE (organization_id, operation_type, idempotency_key),
    CONSTRAINT fk_bonus_idem_org_scheme FOREIGN KEY (organization_id, scheme_id)
        REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bonus_idem_org_alloc FOREIGN KEY (organization_id, allocation_id)
        REFERENCES public.annual_bonus_allocations(organization_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.annual_bonus_idempotency_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_annual_bonus_idempotency_records ON public.annual_bonus_idempotency_records;
CREATE POLICY tenant_session_annual_bonus_idempotency_records ON public.annual_bonus_idempotency_records
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_annual_bonus_idempotency_records ON public.annual_bonus_idempotency_records;
CREATE POLICY service_role_annual_bonus_idempotency_records ON public.annual_bonus_idempotency_records
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_annual_bonus_idempotency_records ON public.annual_bonus_idempotency_records;
CREATE TRIGGER set_timestamp_annual_bonus_idempotency_records
    BEFORE UPDATE ON public.annual_bonus_idempotency_records
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ------------------------------------------------------------------------------
-- 8. HARDEN ANNUAL_BONUS_AUDIT_LOGS (NO CASCADE, APPEND-ONLY, COMPOSITE FK, RLS)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_fk_name TEXT;
BEGIN
    SELECT tc.constraint_name
    INTO v_fk_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'annual_bonus_audit_logs'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND kcu.column_name = 'scheme_id'
    LIMIT 1;
    IF v_fk_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE public.annual_bonus_audit_logs DROP CONSTRAINT %I;', v_fk_name);
    END IF;
    ALTER TABLE public.annual_bonus_audit_logs
        ADD CONSTRAINT fk_bonus_audit_scheme_restrict
        FOREIGN KEY (scheme_id) REFERENCES public.annual_bonus_schemes(id) ON DELETE RESTRICT;
END $$;

ALTER TABLE public.annual_bonus_audit_logs ADD COLUMN IF NOT EXISTS actor_name VARCHAR(150);
ALTER TABLE public.annual_bonus_audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(40);
ALTER TABLE public.annual_bonus_audit_logs ADD COLUMN IF NOT EXISTS allocation_id UUID REFERENCES public.annual_bonus_allocations(id) ON DELETE RESTRICT;

ALTER TABLE public.annual_bonus_audit_logs DROP CONSTRAINT IF EXISTS fk_bonus_audit_org_scheme;
ALTER TABLE public.annual_bonus_audit_logs ADD CONSTRAINT fk_bonus_audit_org_scheme
    FOREIGN KEY (organization_id, scheme_id) REFERENCES public.annual_bonus_schemes(organization_id, id) ON DELETE RESTRICT;

DROP POLICY IF EXISTS service_role_annual_bonus_audit_logs ON public.annual_bonus_audit_logs;
CREATE POLICY service_role_annual_bonus_audit_logs ON public.annual_bonus_audit_logs
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_guard_bonus_audit_append_only ON public.annual_bonus_audit_logs;
CREATE TRIGGER trg_guard_bonus_audit_append_only
    BEFORE UPDATE OR DELETE ON public.annual_bonus_audit_logs
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bonus_append_only();

-- ------------------------------------------------------------------------------
-- 9. TENANT-SAFE REPORTING VIEWS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_annual_bonus_center_summary AS
SELECT
    a.organization_id,
    a.center_id,
    COALESCE(dc.name, a.center_name_snapshot, 'All / Unassigned Center') AS center_name,
    s.financial_year,
    COUNT(DISTINCT s.id)::INT AS schemes_count,
    COALESCE(SUM(CASE WHEN a.is_eligible = TRUE THEN 1 ELSE 0 END), 0)::INT AS eligible_allocations_count,
    COALESCE(SUM(CASE WHEN a.payout_status = 'POSTED' THEN 1 ELSE 0 END), 0)::INT AS posted_allocations_count,
    COALESCE(SUM(CASE WHEN a.payout_status = 'FAILED' THEN 1 ELSE 0 END), 0)::INT AS failed_allocations_count,
    COALESCE(SUM(CASE WHEN a.payout_status = 'REVERSED' THEN 1 ELSE 0 END), 0)::INT AS reversed_allocations_count,
    COALESCE(SUM(CASE WHEN a.is_eligible = TRUE THEN a.final_bonus_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_allocated_amount,
    COALESCE(SUM(CASE WHEN a.payout_status = 'POSTED' THEN a.final_bonus_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_posted_amount,
    COALESCE(SUM(CASE WHEN a.payout_status = 'REVERSED' THEN a.final_bonus_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_reversed_amount
FROM public.annual_bonus_allocations a
JOIN public.annual_bonus_schemes s ON s.id = a.scheme_id AND s.organization_id = a.organization_id
LEFT JOIN public.dairy_centers dc ON dc.id = a.center_id AND dc.organization_id = a.organization_id
GROUP BY a.organization_id, a.center_id, COALESCE(dc.name, a.center_name_snapshot, 'All / Unassigned Center'), s.financial_year;

DO $$
BEGIN
    IF current_setting('server_version_num')::INT >= 150000 THEN
        EXECUTE 'ALTER VIEW public.v_annual_bonus_center_summary SET (security_invoker = true)';
    END IF;
END $$;
