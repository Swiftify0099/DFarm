-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 055: CONFIGURABLE SNF FORMULA, MEASUREMENT PROVENANCE & TIMESTAMPS
-- ==============================================================================
-- Target: TENANT_OPERATIONAL

-- 1. Configurable SNF Derivation Formula per Dairy / Collection Center
CREATE TABLE IF NOT EXISTS snf_formula_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE CASCADE,
    formula_name VARCHAR(120) NOT NULL DEFAULT 'Standard Richmond Modified (IS 10083)',
    clr_divisor NUMERIC(8, 4) NOT NULL DEFAULT 4.0000 CHECK (clr_divisor > 0),
    fat_coefficient NUMERIC(8, 4) NOT NULL DEFAULT 0.2100 CHECK (fat_coefficient >= 0),
    constant_offset NUMERIC(8, 4) NOT NULL DEFAULT 0.3600,
    reference_temp_c NUMERIC(6, 2) NOT NULL DEFAULT 27.00,
    temp_correction_per_c NUMERIC(6, 4) NOT NULL DEFAULT 0.2000,
    enable_temp_correction BOOLEAN NOT NULL DEFAULT FALSE,
    min_valid_clr NUMERIC(6, 2) NOT NULL DEFAULT 18.00,
    max_valid_clr NUMERIC(6, 2) NOT NULL DEFAULT 38.00,
    version_number INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_snf_formula_org_center
    ON snf_formula_configs (organization_id, center_id, is_active, version_number DESC);

-- 2. Extend milk_collections with measurement provenance, CLR/temp, kiosk shift link & authoritative timestamps
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS clr_density NUMERIC(6, 2);
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS temperature_c NUMERIC(6, 2);
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS kiosk_shift_session_id UUID REFERENCES kiosk_shift_sessions(id) ON DELETE SET NULL;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS weight_source VARCHAR(20) NOT NULL DEFAULT 'MACHINE';
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS fat_source VARCHAR(20) NOT NULL DEFAULT 'MACHINE';
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS snf_source VARCHAR(20) NOT NULL DEFAULT 'MACHINE';
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS clr_source VARCHAR(20) NOT NULL DEFAULT 'MACHINE';
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS manual_override BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS override_reason TEXT;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS raw_scale_frame TEXT;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS raw_analyzer_frame TEXT;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS device_id VARCHAR(120);
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS scale_device_id VARCHAR(120);
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS analyzer_device_id VARCHAR(120);
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS snf_formula_version INTEGER;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS snf_formula_expression VARCHAR(200);
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS device_captured_at TIMESTAMPTZ;
ALTER TABLE milk_collections ADD COLUMN IF NOT EXISTS server_received_at TIMESTAMPTZ;

ALTER TABLE milk_collections DROP CONSTRAINT IF EXISTS chk_mc_weight_source;
ALTER TABLE milk_collections ADD CONSTRAINT chk_mc_weight_source CHECK (weight_source IN ('MACHINE', 'MANUAL', 'DERIVED'));

ALTER TABLE milk_collections DROP CONSTRAINT IF EXISTS chk_mc_fat_source;
ALTER TABLE milk_collections ADD CONSTRAINT chk_mc_fat_source CHECK (fat_source IN ('MACHINE', 'MANUAL', 'DERIVED'));

ALTER TABLE milk_collections DROP CONSTRAINT IF EXISTS chk_mc_snf_source;
ALTER TABLE milk_collections ADD CONSTRAINT chk_mc_snf_source CHECK (snf_source IN ('MACHINE', 'MANUAL', 'DERIVED'));

ALTER TABLE milk_collections DROP CONSTRAINT IF EXISTS chk_mc_clr_source;
ALTER TABLE milk_collections ADD CONSTRAINT chk_mc_clr_source CHECK (clr_source IN ('MACHINE', 'MANUAL', 'DERIVED'));

CREATE INDEX IF NOT EXISTS idx_milk_collections_kiosk_shift
    ON milk_collections (organization_id, kiosk_shift_session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_milk_collections_device_captured
    ON milk_collections (organization_id, device_captured_at DESC);
