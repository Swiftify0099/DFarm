-- ==============================================================================
-- DFARM / DDFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 069: UNIFIED IDENTITY, STAFF INVITATIONS & PERSONAL MOBILE DEVICE REGISTRY
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Separate control-plane personal mobile identity registry (`global_mobile_app_identities`)
--    and personal mobile app device registry (`global_mobile_app_devices`), strictly isolated
--    from operational collection station terminals (`devices`).
-- 2. Atomic maximum-two active personal mobile installations per verified person identity:
--    - At most one ACTIVE PRIMARY and one ACTIVE SECONDARY via partial unique indexes
--      plus BEFORE INSERT OR UPDATE trigger with FOR UPDATE row locking on the person row.
-- 3. Dedicated durable `unified_otp_challenges` table for UNIFIED_AUTH, DEVICE_RECOVERY,
--    and STAFF_INVITATION lifecycles (without conflating CUSTOMER_AUTH and ADMIN_LOGIN).
-- 4. Expiring, single-use, SHA-256 hashed `staff_invitations` bound to phone, org, role, center.
-- 5. Immutable device security event audit trail (`global_mobile_app_device_events`),
--    security alerts (`global_mobile_app_security_alerts`), and session JTI tracking
--    (`global_mobile_app_sessions`) for immediate token invalidation on device revocation.
-- ==============================================================================

-- 1. Dedicated Unified OTP Challenges Table
CREATE TABLE IF NOT EXISTS unified_otp_challenges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone VARCHAR(30) NOT NULL,
    purpose VARCHAR(50) NOT NULL DEFAULT 'UNIFIED_AUTH',
    otp_hash VARCHAR(128) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    used_at TIMESTAMPTZ,
    ip_address VARCHAR(50),
    verified_invitation_id UUID,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_unified_otp_purpose CHECK (
        purpose IN ('UNIFIED_AUTH', 'DEVICE_RECOVERY', 'STAFF_INVITATION')
    )
);

CREATE INDEX IF NOT EXISTS idx_unified_otp_challenges_lookup
    ON unified_otp_challenges (phone, purpose, is_used, expires_at DESC);

-- 2. Canonical Personal Mobile Identity Master (One verified E.164 phone -> One Person)
CREATE TABLE IF NOT EXISTS global_mobile_app_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    normalized_mobile_number VARCHAR(20) NOT NULL UNIQUE,
    global_customer_identity_id UUID REFERENCES global_customer_identities(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    token_version INTEGER NOT NULL DEFAULT 1 CHECK (token_version >= 1),
    phone_verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_authenticated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_global_mobile_identity_status CHECK (status IN ('ACTIVE', 'SUSPENDED'))
);

CREATE INDEX IF NOT EXISTS idx_global_mobile_identities_phone
    ON global_mobile_app_identities (normalized_mobile_number);

CREATE INDEX IF NOT EXISTS idx_global_mobile_identities_cust
    ON global_mobile_app_identities (global_customer_identity_id)
    WHERE global_customer_identity_id IS NOT NULL;

-- 3. Personal Mobile App Installations (Strictly separate from operational station `devices`)
CREATE TABLE IF NOT EXISTS global_mobile_app_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id UUID NOT NULL REFERENCES global_mobile_app_identities(id) ON DELETE RESTRICT,
    installation_id VARCHAR(128) NOT NULL,
    slot VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    credential_hash VARCHAR(128) NOT NULL,
    public_key TEXT,
    device_name VARCHAR(150),
    device_model VARCHAR(120),
    platform VARCHAR(30) NOT NULL DEFAULT 'ANDROID',
    os_version VARCHAR(60),
    app_version VARCHAR(40),
    session_version INTEGER NOT NULL DEFAULT 1 CHECK (session_version >= 1),
    registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ,
    revoked_by_device_id UUID,
    revocation_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_mobile_device_slot CHECK (slot IN ('PRIMARY', 'SECONDARY')),
    CONSTRAINT chk_mobile_device_status CHECK (status IN ('ACTIVE', 'REVOKED')),
    CONSTRAINT chk_mobile_device_platform CHECK (platform IN ('ANDROID', 'IOS', 'WEB')),
    CONSTRAINT chk_mobile_device_revocation_state CHECK (
        (status = 'ACTIVE' AND revoked_at IS NULL)
        OR (status = 'REVOKED' AND revoked_at IS NOT NULL)
    )
);

-- Atomic slot & cryptographic proof uniqueness constraints
CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_device_active_primary
    ON global_mobile_app_devices (person_id)
    WHERE status = 'ACTIVE' AND slot = 'PRIMARY';

CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_device_active_secondary
    ON global_mobile_app_devices (person_id)
    WHERE status = 'ACTIVE' AND slot = 'SECONDARY';

CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_device_active_installation
    ON global_mobile_app_devices (installation_id)
    WHERE status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_device_active_credential
    ON global_mobile_app_devices (credential_hash)
    WHERE status = 'ACTIVE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_mobile_device_active_pubkey
    ON global_mobile_app_devices (public_key)
    WHERE status = 'ACTIVE' AND public_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_mobile_devices_person_status
    ON global_mobile_app_devices (person_id, status, registered_at DESC);

-- Database-level atomic two-device cap trigger (belt-and-suspenders alongside partial unique indexes)
CREATE OR REPLACE FUNCTION enforce_max_two_active_mobile_devices()
RETURNS TRIGGER AS $$
DECLARE
    v_active_count INTEGER;
BEGIN
    IF NEW.status = 'ACTIVE' THEN
        -- Lock person identity row to serialize concurrent registrations across transactions
        PERFORM id FROM global_mobile_app_identities WHERE id = NEW.person_id FOR UPDATE;

        SELECT COUNT(*)::INTEGER
          INTO v_active_count
          FROM global_mobile_app_devices
         WHERE person_id = NEW.person_id
           AND status = 'ACTIVE'
           AND id <> NEW.id;

        IF v_active_count >= 2 THEN
            RAISE EXCEPTION 'DEVICE_LIMIT_REACHED: Maximum of 2 active personal mobile devices allowed per verified person'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_enforce_max_two_active_mobile_devices ON global_mobile_app_devices;
CREATE TRIGGER trg_enforce_max_two_active_mobile_devices
BEFORE INSERT OR UPDATE ON global_mobile_app_devices
FOR EACH ROW EXECUTE FUNCTION enforce_max_two_active_mobile_devices();

REVOKE ALL ON FUNCTION enforce_max_two_active_mobile_devices() FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION enforce_max_two_active_mobile_devices() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION enforce_max_two_active_mobile_devices() FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION enforce_max_two_active_mobile_devices() TO service_role;
    END IF;
END $$;

-- 4. Mobile Device Token Session Registry (Enables instant JTI revocation on device removal)
CREATE TABLE IF NOT EXISTS global_mobile_app_sessions (
    jti UUID PRIMARY KEY,
    person_id UUID NOT NULL REFERENCES global_mobile_app_identities(id) ON DELETE CASCADE,
    mobile_device_id UUID NOT NULL REFERENCES global_mobile_app_devices(id) ON DELETE CASCADE,
    token_type VARCHAR(16) NOT NULL CHECK (token_type IN ('access', 'refresh')),
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
    organization_id UUID,
    role VARCHAR(40) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mobile_sessions_device_active
    ON global_mobile_app_sessions (mobile_device_id, expires_at)
    WHERE revoked_at IS NULL;

-- 5. Immutable Personal Device Audit Events
CREATE TABLE IF NOT EXISTS global_mobile_app_device_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id UUID NOT NULL REFERENCES global_mobile_app_identities(id) ON DELETE RESTRICT,
    mobile_device_id UUID REFERENCES global_mobile_app_devices(id) ON DELETE SET NULL,
    actor_mobile_device_id UUID,
    event_type VARCHAR(50) NOT NULL,
    slot VARCHAR(20),
    reason TEXT,
    ip_address VARCHAR(50),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_mobile_device_event_type CHECK (
        event_type IN (
            'DEVICE_REGISTERED_PRIMARY',
            'DEVICE_REGISTERED_SECONDARY',
            'DEVICE_LIMIT_REJECTED',
            'DEVICE_PROOF_REJECTED',
            'DEVICE_REVOKED_SECONDARY',
            'DEVICE_REVOKED_PRIMARY_RECOVERY',
            'SECONDARY_PROMOTED_TO_PRIMARY',
            'NEW_DEVICE_ALERT_CREATED'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_mobile_device_events_person
    ON global_mobile_app_device_events (person_id, created_at DESC);

-- 6. New-Device Login & Security Alerts (Notifies Primary device / person account)
CREATE TABLE IF NOT EXISTS global_mobile_app_security_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id UUID NOT NULL REFERENCES global_mobile_app_identities(id) ON DELETE CASCADE,
    target_mobile_device_id UUID REFERENCES global_mobile_app_devices(id) ON DELETE CASCADE,
    source_mobile_device_id UUID REFERENCES global_mobile_app_devices(id) ON DELETE SET NULL,
    alert_type VARCHAR(50) NOT NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_mobile_security_alerts_person_unread
    ON global_mobile_app_security_alerts (person_id, is_read, created_at DESC);

-- 7. Authorized Dairy Staff Invitations (Expiring, Single-Use, Bound to Phone + Org + Role + Center)
CREATE TABLE IF NOT EXISTS staff_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    invited_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    full_name VARCHAR(150) NOT NULL,
    normalized_mobile_number VARCHAR(20) NOT NULL,
    role VARCHAR(40) NOT NULL,
    counter_name VARCHAR(120),
    email VARCHAR(150),
    token_hash VARCHAR(64) NOT NULL UNIQUE,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours'),
    consumed_at TIMESTAMPTZ,
    consumed_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    revoked_at TIMESTAMPTZ,
    revoked_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_staff_invitation_status CHECK (
        status IN ('PENDING', 'CONSUMED', 'EXPIRED', 'REVOKED')
    ),
    CONSTRAINT chk_staff_invitation_role CHECK (
        role IN (
            'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR', 'COLLECTION_OPERATOR',
            'ACCOUNTANT', 'INVENTORY_MANAGER', 'REGISTRATION_OFFICER'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_staff_invitations_token_hash
    ON staff_invitations (token_hash);

CREATE INDEX IF NOT EXISTS idx_staff_invitations_org_phone
    ON staff_invitations (organization_id, normalized_mobile_number, status);

-- Updated-at triggers when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_global_mobile_identities_updated_at') THEN
            CREATE TRIGGER set_global_mobile_identities_updated_at
            BEFORE UPDATE ON global_mobile_app_identities
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_global_mobile_devices_updated_at') THEN
            CREATE TRIGGER set_global_mobile_devices_updated_at
            BEFORE UPDATE ON global_mobile_app_devices
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_staff_invitations_updated_at') THEN
            CREATE TRIGGER set_staff_invitations_updated_at
            BEFORE UPDATE ON staff_invitations
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Row-Level Security & Least-Privilege Grants:
-- Revoke all direct PUBLIC/anon/authenticated privileges (including TRUNCATE/REFERENCES/TRIGGER)
-- and deny non-service RLS access (backend service_role CRUD only).
ALTER TABLE unified_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE global_mobile_app_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE global_mobile_app_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE global_mobile_app_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE global_mobile_app_device_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE global_mobile_app_security_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_invitations ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    v_tbl TEXT;
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
        'unified_otp_challenges',
        'global_mobile_app_identities',
        'global_mobile_app_devices',
        'global_mobile_app_sessions',
        'global_mobile_app_device_events',
        'global_mobile_app_security_alerts',
        'staff_invitations'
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
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO service_role;', v_tbl);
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
            EXECUTE format(
                'CREATE POLICY service_role_full_access ON %I FOR ALL TO service_role USING (true) WITH CHECK (true);',
                v_tbl
            );
        END IF;
    END LOOP;
END $$;
