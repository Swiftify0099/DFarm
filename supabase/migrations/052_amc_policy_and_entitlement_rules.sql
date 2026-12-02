-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 052: AMC POLICY, GRACE PERIOD, SUSPENSION & ENTITLEMENT AUDIT RULES
-- ==============================================================================
-- Target: CONTROL_PLANE (Control-plane SaaS AMC tables only)

-- 1. Extend amc_plans with configurable grace period, renewal warning, and expiry policies
ALTER TABLE amc_plans ADD COLUMN IF NOT EXISTS grace_period_days INTEGER NOT NULL DEFAULT 14;
ALTER TABLE amc_plans ADD COLUMN IF NOT EXISTS renewal_warning_days INTEGER NOT NULL DEFAULT 30;
ALTER TABLE amc_plans ADD COLUMN IF NOT EXISTS collection_expiry_policy VARCHAR(40) NOT NULL DEFAULT 'ALLOW_WITH_WARNING';
ALTER TABLE amc_plans ADD COLUMN IF NOT EXISTS dairy_admin_expiry_policy VARCHAR(40) NOT NULL DEFAULT 'ALLOW_WITH_WARNING';
ALTER TABLE amc_plans ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE amc_plans DROP CONSTRAINT IF EXISTS chk_amc_plan_grace_days;
ALTER TABLE amc_plans ADD CONSTRAINT chk_amc_plan_grace_days CHECK (grace_period_days >= 0 AND grace_period_days <= 365);

ALTER TABLE amc_plans DROP CONSTRAINT IF EXISTS chk_amc_plan_warning_days;
ALTER TABLE amc_plans ADD CONSTRAINT chk_amc_plan_warning_days CHECK (renewal_warning_days >= 0 AND renewal_warning_days <= 365);

ALTER TABLE amc_plans DROP CONSTRAINT IF EXISTS chk_amc_plan_collection_policy;
ALTER TABLE amc_plans ADD CONSTRAINT chk_amc_plan_collection_policy CHECK (
    collection_expiry_policy IN ('ALLOW_WITH_WARNING', 'READ_ONLY', 'BLOCK')
);

ALTER TABLE amc_plans DROP CONSTRAINT IF EXISTS chk_amc_plan_admin_policy;
ALTER TABLE amc_plans ADD CONSTRAINT chk_amc_plan_admin_policy CHECK (
    dairy_admin_expiry_policy IN ('ALLOW_WITH_WARNING', 'READ_ONLY', 'BLOCK')
);

-- 2. Extend amc_subscriptions with GRACE_PERIOD, SUSPENDED, per-subscription policy overrides & closure metadata
ALTER TABLE amc_subscriptions DROP CONSTRAINT IF EXISTS chk_amc_status;
ALTER TABLE amc_subscriptions ADD CONSTRAINT chk_amc_status CHECK (
    status IN ('PENDING_PAYMENT', 'ACTIVE', 'RENEWAL_DUE', 'GRACE_PERIOD', 'EXPIRED', 'REACTIVATED', 'CANCELLED', 'SUSPENDED')
);

ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS grace_period_days INTEGER;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS renewal_warning_days INTEGER;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS collection_expiry_policy VARCHAR(40);
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS dairy_admin_expiry_policy VARCHAR(40);
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS suspended_reason TEXT;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS suspended_by UUID;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS closed_by UUID;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS closure_reason TEXT;
ALTER TABLE amc_subscriptions ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE amc_subscriptions DROP CONSTRAINT IF EXISTS chk_amc_sub_collection_policy;
ALTER TABLE amc_subscriptions ADD CONSTRAINT chk_amc_sub_collection_policy CHECK (
    collection_expiry_policy IS NULL OR collection_expiry_policy IN ('ALLOW_WITH_WARNING', 'READ_ONLY', 'BLOCK')
);

ALTER TABLE amc_subscriptions DROP CONSTRAINT IF EXISTS chk_amc_sub_admin_policy;
ALTER TABLE amc_subscriptions ADD CONSTRAINT chk_amc_sub_admin_policy CHECK (
    dairy_admin_expiry_policy IS NULL OR dairy_admin_expiry_policy IN ('ALLOW_WITH_WARNING', 'READ_ONLY', 'BLOCK')
);

-- 3. Immutable AMC policy & lifecycle audit history
CREATE TABLE IF NOT EXISTS amc_policy_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID REFERENCES amc_subscriptions(id) ON DELETE SET NULL,
    plan_id UUID REFERENCES amc_plans(id) ON DELETE SET NULL,
    dairy_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    action VARCHAR(60) NOT NULL,
    previous_status VARCHAR(40),
    new_status VARCHAR(40),
    policy_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    actor_id UUID,
    actor_role VARCHAR(50),
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_amc_policy_audit_dairy ON amc_policy_audit_logs (dairy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_amc_policy_audit_sub ON amc_policy_audit_logs (subscription_id, created_at DESC);
