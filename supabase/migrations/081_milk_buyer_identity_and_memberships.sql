-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 081: MILK BUYER MEMBERSHIPS & AUDIT EVENTS (ADDITIVE CONTROL PLANE)
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Reuses canonical `global_customer_identities` (one verified E.164 phone ->
--    one global identity) without creating a duplicate phone identity registry.
-- 2. Stores Milk Buyer dairy associations in a dedicated table
--    `customer_buyer_memberships`, completely separate from Farmer
--    `customer_dairy_memberships` and tenant `customers` records.
-- 3. Enables the same global identity to simultaneously hold:
--    - Farmer membership and Buyer membership in the same dairy,
--    - Buyer memberships across multiple dairies,
--    - Staff + Farmer + Buyer roles without overwriting any existing role.
-- 4. Never requires farmer_code, face template, RFID, animal details, milk
--    supply type, or bank/payout details. Never marks phone_verified_at.
-- 5. Strict least-privilege RLS matching migration 069/075 conventions.
-- ==============================================================================
-- Ensure global_customer_identities.phone_verified_at can remain NULL when a
-- buyer membership is created prior to OTP verification (additive; preserves all
-- existing verified timestamps and default behavior).
ALTER TABLE global_customer_identities
    ALTER COLUMN phone_verified_at DROP NOT NULL;

CREATE TABLE IF NOT EXISTS customer_buyer_memberships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    global_customer_id UUID NOT NULL REFERENCES global_customer_identities(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    display_name VARCHAR(150) NOT NULL,
    membership_status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
    status_reason TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    audit_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_customer_buyer_membership UNIQUE (organization_id, global_customer_id),
    CONSTRAINT chk_buyer_membership_status CHECK (
        membership_status IN ('ACTIVE', 'PENDING_APPROVAL', 'SUSPENDED', 'REVOKED')
    ),
    CONSTRAINT chk_buyer_membership_revoked_state CHECK (
        (membership_status = 'REVOKED' AND revoked_at IS NOT NULL)
        OR (membership_status <> 'REVOKED' AND revoked_at IS NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_buyer_memberships_global_cust
    ON customer_buyer_memberships (global_customer_id, membership_status);

CREATE INDEX IF NOT EXISTS idx_buyer_memberships_org_status
    ON customer_buyer_memberships (organization_id, membership_status);

CREATE TABLE IF NOT EXISTS customer_buyer_membership_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    buyer_membership_id UUID NOT NULL REFERENCES customer_buyer_memberships(id) ON DELETE RESTRICT,
    global_customer_id UUID NOT NULL REFERENCES global_customer_identities(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    event_type VARCHAR(50) NOT NULL,
    previous_status VARCHAR(30),
    new_status VARCHAR(30),
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(60),
    reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_buyer_membership_audit_event_type CHECK (
        event_type IN (
            'BUYER_MEMBERSHIP_CREATED',
            'BUYER_MEMBERSHIP_DUPLICATE_IGNORED',
            'BUYER_MEMBERSHIP_STATUS_CHANGED',
            'BUYER_MEMBERSHIP_PROFILE_UPDATED',
            'BUYER_MEMBERSHIP_REVOKED'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_buyer_membership_audit_membership
    ON customer_buyer_membership_audit_events (buyer_membership_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_buyer_membership_audit_org
    ON customer_buyer_membership_audit_events (organization_id, created_at DESC);

-- Updated-at trigger when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_customer_buyer_memberships_updated_at') THEN
            CREATE TRIGGER set_customer_buyer_memberships_updated_at
            BEFORE UPDATE ON customer_buyer_memberships
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Row-Level Security & Least-Privilege Grants (service_role CRUD only)
ALTER TABLE customer_buyer_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_buyer_membership_audit_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    v_tbl TEXT;
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
        'customer_buyer_memberships',
        'customer_buyer_membership_audit_events'
    ]
    LOOP
        EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC;', v_tbl);
        IF v_has_anon THEN
            EXECUTE format('REVOKE ALL ON TABLE %I FROM anon;', v_tbl);
        END IF;
        IF v_has_auth THEN
            EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated;', v_tbl);
        END IF;
        IF v_has_service THEN
            EXECUTE format('REVOKE ALL ON TABLE %I FROM service_role;', v_tbl);
            IF v_tbl = 'customer_buyer_membership_audit_events' THEN
                EXECUTE format('GRANT SELECT, INSERT ON TABLE %I TO service_role;', v_tbl);
            ELSE
                EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO service_role;', v_tbl);
            END IF;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = current_schema()
              AND tablename = v_tbl
              AND policyname = 'deny_all_non_service'
        ) THEN
            EXECUTE format(
                'CREATE POLICY deny_all_non_service ON %I FOR ALL TO PUBLIC USING (false) WITH CHECK (false);',
                v_tbl
            );
        END IF;

        IF v_has_service AND NOT EXISTS (
            SELECT 1 FROM pg_policies
            WHERE schemaname = current_schema()
              AND tablename = v_tbl
              AND policyname = 'service_role_full_access'
        ) THEN
            IF v_tbl = 'customer_buyer_membership_audit_events' THEN
                EXECUTE format(
                    'CREATE POLICY service_role_full_access ON %I FOR SELECT TO service_role USING (true);',
                    v_tbl
                );
                EXECUTE format(
                    'CREATE POLICY service_role_insert_access ON %I FOR INSERT TO service_role WITH CHECK (true);',
                    v_tbl
                );
            ELSE
                EXECUTE format(
                    'CREATE POLICY service_role_full_access ON %I FOR ALL TO service_role USING (true) WITH CHECK (true);',
                    v_tbl
                );
            END IF;
        END IF;
    END LOOP;
END $$;
