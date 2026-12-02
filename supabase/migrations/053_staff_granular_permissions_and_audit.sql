-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 053: GRANULAR STAFF PERMISSIONS, AUDIT TRAIL & DAIRY TIMEZONE
-- ==============================================================================
-- Target: SHARED (Applies cleanly across control-plane and tenant operational DBs)

-- 1. Organization-level timezone config & user counter assignment
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata';
ALTER TABLE users ADD COLUMN IF NOT EXISTS counter_name VARCHAR(120);

-- 2. Durable Staff Permission Overrides (Grant / Revoke on top of Role Defaults)
CREATE TABLE IF NOT EXISTS staff_permission_grants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    permission_key VARCHAR(100) NOT NULL,
    grant_type VARCHAR(20) NOT NULL,
    scope_center_id UUID,
    reason TEXT,
    granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    revoked_at TIMESTAMPTZ,
    revocation_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_staff_perm_grant_type CHECK (grant_type IN ('GRANT', 'REVOKE'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_active_staff_permission_override
    ON staff_permission_grants (organization_id, user_id, permission_key)
    WHERE (is_active = TRUE);

CREATE INDEX IF NOT EXISTS idx_staff_perm_grants_user
    ON staff_permission_grants (organization_id, user_id, is_active);

-- 3. Immutable Staff & Rate Chart Permission Audit Trail
CREATE TABLE IF NOT EXISTS staff_permission_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    target_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(60),
    action VARCHAR(40) NOT NULL,
    permission_key VARCHAR(100) NOT NULL,
    previous_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    new_state JSONB NOT NULL DEFAULT '{}'::jsonb,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_staff_perm_audit_action CHECK (action IN ('GRANTED', 'REVOKED', 'RESTORED_DEFAULT'))
);

CREATE INDEX IF NOT EXISTS idx_staff_perm_audit_org_created
    ON staff_permission_audit_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_perm_audit_target
    ON staff_permission_audit_logs (target_user_id, created_at DESC);
