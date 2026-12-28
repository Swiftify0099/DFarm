-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 080: EKOMILK CALIBRATION EXECUTION TICKETS & PER-DEVICE KEY METADATA
-- TARGET: TENANT_OPERATIONAL
-- ==============================================================================
-- Extends migration 078 additively to support:
-- 1. Unique per-device 256-bit ticket encryption key (stored AES-256-GCM encrypted
--    ONLY; zero shared defaults; bound by AAD to org + center + device + purpose).
-- 2. Monotonic server-side calibration ticket sequence tracking per device.
-- 3. Immutable secret-free audit & replay ledger for execution tickets
--    (`device_calibration_execution_tickets` NEVER stores passcodes or ciphertext).
--
-- SAFETY:
-- Does NOT modify milk collections, dairy_measurement_configs, rate charts,
-- farmer ledgers, or financial snapshots.
-- ==============================================================================

ALTER TABLE device_calibration_configs
    ADD COLUMN IF NOT EXISTS device_ticket_key_enc TEXT,
    ADD COLUMN IF NOT EXISTS device_ticket_key_id VARCHAR(16),
    ADD COLUMN IF NOT EXISTS device_ticket_key_provisioned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS device_ticket_key_revoked_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_cal_seq BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS machine_profile_id VARCHAR(64);

CREATE TABLE IF NOT EXISTS device_calibration_execution_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(40),
    ticket_seq BIGINT NOT NULL,
    nonce_hex VARCHAR(32) NOT NULL,
    key_id VARCHAR(16) NOT NULL,
    profile_id VARCHAR(64) NOT NULL,
    firmware_version VARCHAR(64),
    parameter_id VARCHAR(64) NOT NULL,
    direction CHAR(1) NOT NULL,
    points INT NOT NULL,
    step_value_int INT NOT NULL,
    scale_divisor INT NOT NULL,
    delta_value_int INT NOT NULL,
    current_value_int INT,
    target_value_int INT,
    confirmed_value_raw VARCHAR(32),
    status VARCHAR(32) NOT NULL DEFAULT 'ISSUED',
    failure_stage VARCHAR(48),
    failure_code VARCHAR(64),
    failure_reason TEXT,
    key_command_count INT NOT NULL DEFAULT 0,
    key_command_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    stage_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    completed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_dev_calib_ticket_device_seq UNIQUE (device_id, ticket_seq),
    CONSTRAINT uq_dev_calib_ticket_device_nonce UNIQUE (device_id, nonce_hex),
    CONSTRAINT chk_dev_calib_ticket_dir CHECK (direction IN ('+', '-')),
    CONSTRAINT chk_dev_calib_ticket_points CHECK (points > 0),
    CONSTRAINT chk_dev_calib_ticket_scale CHECK (scale_divisor > 0),
    CONSTRAINT chk_dev_calib_ticket_status CHECK (
        status IN (
            'ISSUED',
            'TRANSFERRED',
            'ACCEPTED',
            'EXECUTING',
            'COMPLETED',
            'FAILED',
            'ABORTED',
            'EXPIRED',
            'REJECTED'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_dev_calib_tickets_org_device
    ON device_calibration_execution_tickets (organization_id, device_id, issued_at DESC);

ALTER TABLE device_calibration_execution_tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON device_calibration_execution_tickets FROM anon;
GRANT SELECT, INSERT, UPDATE ON device_calibration_execution_tickets TO authenticated;
GRANT ALL ON device_calibration_execution_tickets TO service_role;

DROP POLICY IF EXISTS rls_dev_calib_tickets_owner_admin ON device_calibration_execution_tickets;
CREATE POLICY rls_dev_calib_tickets_owner_admin ON device_calibration_execution_tickets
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
