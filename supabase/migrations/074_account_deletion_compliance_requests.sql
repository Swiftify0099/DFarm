-- ==============================================================================
-- DFARM - SMART DAIRY MULTI-TENANT ARCHITECTURE
-- MIGRATION 074: ACCOUNT & BIOMETRIC DELETION COMPLIANCE TRACKING
-- ==============================================================================
-- Target: CONTROL_PLANE
-- Execution Reference: DFARM-ACCOUNT-DELETION-COMPLIANCE-074
--
-- Architectural Guarantees:
-- 1. Durable control-plane tracking across external web requests (OTP-verified
--    without app reinstall) and in-app authenticated ACCOUNT_ACCESS requests.
-- 2. Duplicate-request idempotency per normalized mobile number + deletion scope
--    while an active request is open/in-progress/failed.
-- 3. Immutable audit trail covering creation, ticket dispatch, biometric purge,
--    device revocation, soft deletion, overdue escalation, and completion.
-- 4. Strictly additive DDL; never mutates or destroys financial ledgers or audit logs.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS account_deletion_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_code VARCHAR(32) NOT NULL UNIQUE,
    normalized_mobile_number VARCHAR(20) NOT NULL,
    requester_channel VARCHAR(30) NOT NULL,
    scope VARCHAR(30) NOT NULL DEFAULT 'FULL_ACCOUNT',
    reason TEXT,
    dairy_hint VARCHAR(180),
    verification_method VARCHAR(30) NOT NULL,
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status VARCHAR(32) NOT NULL DEFAULT 'VERIFIED_PENDING_REVIEW',
    global_customer_id UUID REFERENCES global_customer_identities(id) ON DELETE SET NULL,
    linked_tenants JSONB NOT NULL DEFAULT '[]'::jsonb,
    sla_target_days INTEGER NOT NULL DEFAULT 30,
    sla_due_at TIMESTAMPTZ NOT NULL,
    overdue_escalated_at TIMESTAMPTZ,
    escalation_notes TEXT,
    completed_at TIMESTAMPTZ,
    completed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    completion_summary JSONB,
    failure_reason TEXT,
    retry_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_adr_channel CHECK (
        requester_channel IN ('EXTERNAL_WEB', 'CUSTOMER_APP', 'STAFF_APP', 'SUPPORT_ADMIN')
    ),
    CONSTRAINT chk_adr_scope CHECK (
        scope IN ('FULL_ACCOUNT', 'BIOMETRIC_ONLY')
    ),
    CONSTRAINT chk_adr_verification_method CHECK (
        verification_method IN ('OTP_VERIFIED', 'AUTHENTICATED_SESSION')
    ),
    CONSTRAINT chk_adr_status CHECK (
        status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'FAILED')
    )
);

CREATE INDEX IF NOT EXISTS idx_adr_mobile_status
    ON account_deletion_requests (normalized_mobile_number, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_adr_sla_due_open
    ON account_deletion_requests (sla_due_at ASC)
    WHERE status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'FAILED');

CREATE UNIQUE INDEX IF NOT EXISTS uq_adr_active_mobile_scope
    ON account_deletion_requests (normalized_mobile_number, scope)
    WHERE status IN ('VERIFIED_PENDING_REVIEW', 'IN_PROGRESS', 'FAILED');

CREATE TABLE IF NOT EXISTS account_deletion_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    deletion_request_id UUID NOT NULL REFERENCES account_deletion_requests(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
    actor_type VARCHAR(30) NOT NULL,
    actor_id UUID,
    event_type VARCHAR(50) NOT NULL,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_adae_actor_type CHECK (
        actor_type IN ('REQUESTER_OTP', 'CUSTOMER_SESSION', 'STAFF_SESSION', 'DAIRY_ADMIN', 'PLATFORM_ADMIN', 'SYSTEM_ESCALATOR')
    )
);

CREATE INDEX IF NOT EXISTS idx_adae_request_created
    ON account_deletion_audit_events (deletion_request_id, created_at ASC);

CREATE OR REPLACE FUNCTION prevent_account_deletion_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'account_deletion_audit_events is immutable and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_immutable_account_deletion_audit ON account_deletion_audit_events;
CREATE TRIGGER trg_immutable_account_deletion_audit
    BEFORE UPDATE OR DELETE ON account_deletion_audit_events
    FOR EACH ROW EXECUTE FUNCTION prevent_account_deletion_audit_mutation();

ALTER TABLE account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_deletion_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_adr_service_or_platform ON account_deletion_requests;
CREATE POLICY rls_adr_service_or_platform ON account_deletion_requests
    FOR ALL TO authenticated
    USING (
        public.current_user_role() IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR')
        OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements(COALESCE(linked_tenants, '[]'::jsonb)) AS elem
            WHERE (elem->>'organizationId')::uuid = public.current_org_id()
        )
    )
    WITH CHECK (
        public.current_user_role() IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR')
    );

DROP POLICY IF EXISTS rls_adae_service_or_platform ON account_deletion_audit_events;
CREATE POLICY rls_adae_service_or_platform ON account_deletion_audit_events
    FOR SELECT TO authenticated
    USING (
        public.current_user_role() IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR')
        OR organization_id = public.current_org_id()
    );
