-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 078: EKOMILK MACHINE CALIBRATION VAULT & AUDIT TRAIL
-- TARGET: TENANT_OPERATIONAL
-- ==============================================================================
-- Strictly separated from `dairy_measurement_configs` (rate/display settings)
-- and from milk collections, rate charts, billing, and financial ledgers.
--
-- Security model:
-- - Passcode slots 1..3 store AES-256-GCM envelope ciphertext ONLY (never plaintext),
--   bound via AAD to organization_id + center_id + device_id + slot.
-- - Audit logs never store passcode values or ciphertext.
-- - Developer mode requires explicit operator display confirmation (or future
--   verified machine protocol ACK); automatic OEM sequences remain gated with
--   HARDWARE_SEQUENCE_NOT_VERIFIED until physically verified.
-- - Calibration adjustment deltas use fixed-point integer hundredths (+10 / -10),
--   never floating-point accumulation.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS device_calibration_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    passcode_1_enc TEXT,
    passcode_1_key_ref VARCHAR(64),
    passcode_1_updated_at TIMESTAMPTZ,
    passcode_2_enc TEXT,
    passcode_2_key_ref VARCHAR(64),
    passcode_2_updated_at TIMESTAMPTZ,
    passcode_3_enc TEXT,
    passcode_3_key_ref VARCHAR(64),
    passcode_3_updated_at TIMESTAMPTZ,
    developer_mode_state VARCHAR(32) NOT NULL DEFAULT 'UNCONFIRMED',
    developer_mode_confirmed_at TIMESTAMPTZ,
    developer_mode_confirmed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    developer_mode_confirmation_note TEXT,
    automation_status VARCHAR(48) NOT NULL DEFAULT 'HARDWARE_SEQUENCE_NOT_VERIFIED',
    last_adjustment_channel VARCHAR(40),
    last_adjustment_hundredths INT,
    last_adjustment_status VARCHAR(40),
    firmware_version VARCHAR(64),
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_device_calibration_org_device UNIQUE (organization_id, device_id),
    CONSTRAINT chk_dev_calib_dev_mode_state CHECK (
        developer_mode_state IN ('UNCONFIRMED', 'OFF', 'OPERATOR_CONFIRMED_ON', 'MACHINE_VERIFIED_ON')
    ),
    CONSTRAINT chk_dev_calib_automation_status CHECK (
        automation_status IN ('HARDWARE_SEQUENCE_NOT_VERIFIED', 'VERIFIED')
    ),
    CONSTRAINT chk_dev_calib_last_delta_hundredths CHECK (
        last_adjustment_hundredths IS NULL OR last_adjustment_hundredths IN (-10, 10)
    )
);

CREATE INDEX IF NOT EXISTS idx_device_calibration_configs_org_center
    ON device_calibration_configs (organization_id, center_id);

CREATE TABLE IF NOT EXISTS device_calibration_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(40),
    event_type VARCHAR(64) NOT NULL,
    channel VARCHAR(40),
    delta_hundredths INT,
    before_hundredths INT,
    target_hundredths INT,
    after_hundredths INT,
    keypad_command_id BIGINT,
    keypad_key VARCHAR(16),
    verification_status VARCHAR(48) NOT NULL,
    developer_mode_state VARCHAR(32),
    notes TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dev_calib_audit_delta CHECK (
        delta_hundredths IS NULL OR delta_hundredths IN (-10, 10)
    ),
    CONSTRAINT chk_dev_calib_audit_key CHECK (
        keypad_key IS NULL OR keypad_key IN ('MODE', 'UP', 'DOWN', 'OK')
    ),
    CONSTRAINT chk_dev_calib_audit_dev_mode CHECK (
        developer_mode_state IS NULL OR developer_mode_state IN ('UNCONFIRMED', 'OFF', 'OPERATOR_CONFIRMED_ON', 'MACHINE_VERIFIED_ON')
    )
);

CREATE INDEX IF NOT EXISTS idx_device_calibration_audit_device_date
    ON device_calibration_audit_logs (organization_id, device_id, created_at DESC);

ALTER TABLE device_calibration_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE device_calibration_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON device_calibration_configs FROM anon;
REVOKE ALL ON device_calibration_audit_logs FROM anon;
GRANT SELECT, INSERT, UPDATE ON device_calibration_configs TO authenticated;
GRANT SELECT, INSERT ON device_calibration_audit_logs TO authenticated;
GRANT ALL ON device_calibration_configs TO service_role;
GRANT ALL ON device_calibration_audit_logs TO service_role;

DROP POLICY IF EXISTS rls_device_calibration_configs_owner_admin ON device_calibration_configs;
CREATE POLICY rls_device_calibration_configs_owner_admin ON device_calibration_configs
    FOR ALL TO PUBLIC
    USING (
        organization_id = public.current_app_org_id()
        AND (
            public.current_user_role() IS NULL
            OR public.current_user_role() IN ('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
        )
    )
    WITH CHECK (
        organization_id = public.current_app_org_id()
        AND (
            public.current_user_role() IS NULL
            OR public.current_user_role() IN ('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
        )
    );

DROP POLICY IF EXISTS rls_device_calibration_audit_select ON device_calibration_audit_logs;
CREATE POLICY rls_device_calibration_audit_select ON device_calibration_audit_logs
    FOR SELECT TO PUBLIC
    USING (
        organization_id = public.current_app_org_id()
        AND (
            public.current_user_role() IS NULL
            OR public.current_user_role() IN ('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
        )
    );

DROP POLICY IF EXISTS rls_device_calibration_audit_insert ON device_calibration_audit_logs;
CREATE POLICY rls_device_calibration_audit_insert ON device_calibration_audit_logs
    FOR INSERT TO PUBLIC
    WITH CHECK (
        organization_id = public.current_app_org_id()
        AND (
            public.current_user_role() IS NULL
            OR public.current_user_role() IN ('SUPER_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
        )
    );
