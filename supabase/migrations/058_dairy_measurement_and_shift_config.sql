-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 058: DAIRY-WISE MEASUREMENT, RATE MATCHING & SHIFT BOUNDARY CONFIG
-- ==============================================================================
-- Target: SHARED (Control-plane provisioning & tenant operational enforcement)
-- Additive, non-destructive migration.

-- 1. Versioned Dairy / Center Measurement & Shift Boundary Configurations
CREATE TABLE IF NOT EXISTS dairy_measurement_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE CASCADE,
    version_number INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,

    -- Measurement Enabled / Required / Used for Rate Matching flags
    fat_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    fat_required BOOLEAN NOT NULL DEFAULT TRUE,
    fat_used_for_rate BOOLEAN NOT NULL DEFAULT TRUE,

    snf_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    snf_required BOOLEAN NOT NULL DEFAULT TRUE,
    snf_used_for_rate BOOLEAN NOT NULL DEFAULT TRUE,

    -- Degree = Corrected Lactometer Reading (CLR) in Lactometer Degrees (18.0 - 38.0 / 15.0 - 45.0)
    -- Matches hardware MilkAnalyzerDriver frame field CLR=... and IS 10083 lactometer reading.
    degree_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    degree_required BOOLEAN NOT NULL DEFAULT FALSE,
    degree_used_for_rate BOOLEAN NOT NULL DEFAULT FALSE,
    degree_field_meaning VARCHAR(60) NOT NULL DEFAULT 'CLR_LACTOMETER_DEGREE',
    degree_unit VARCHAR(30) NOT NULL DEFAULT 'CLR',

    pricing_axes_mode VARCHAR(30) NOT NULL DEFAULT 'FAT_SNF',

    -- Configurable Dairy Shift Boundaries (in dairy IANA timezone; default 04:00..14:59 Morning)
    morning_shift_start_hour INTEGER NOT NULL DEFAULT 4,
    morning_shift_end_hour INTEGER NOT NULL DEFAULT 15,

    -- Optional dairy-level biological bounds overrides
    fat_min NUMERIC(4, 2),
    fat_max NUMERIC(4, 2),
    snf_min NUMERIC(4, 2),
    snf_max NUMERIC(4, 2),
    degree_min NUMERIC(5, 2),
    degree_max NUMERIC(5, 2),

    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_dmc_pricing_axes_mode CHECK (
        pricing_axes_mode IN ('FAT_ONLY', 'FAT_SNF', 'FAT_SNF_DEGREE')
    ),
    CONSTRAINT chk_dmc_shift_hours CHECK (
        morning_shift_start_hour >= 0 AND morning_shift_start_hour <= 23
        AND morning_shift_end_hour >= 1 AND morning_shift_end_hour <= 24
        AND morning_shift_start_hour <> morning_shift_end_hour
    ),
    CONSTRAINT chk_dmc_fat_consistency CHECK (
        (NOT fat_required OR fat_enabled) AND (NOT fat_used_for_rate OR fat_enabled)
    ),
    CONSTRAINT chk_dmc_snf_consistency CHECK (
        (NOT snf_required OR snf_enabled) AND (NOT snf_used_for_rate OR snf_enabled)
    ),
    CONSTRAINT chk_dmc_degree_consistency CHECK (
        (NOT degree_required OR degree_enabled) AND (NOT degree_used_for_rate OR degree_enabled)
    )
);

CREATE INDEX IF NOT EXISTS idx_dairy_meas_cfg_org_active
    ON dairy_measurement_configs (organization_id, center_id, is_active, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_dairy_meas_cfg_version_lookup
    ON dairy_measurement_configs (organization_id, version_number DESC);

-- 2. Extend organizations with default shift boundary hours alongside timezone (053)
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS morning_shift_start_hour INTEGER NOT NULL DEFAULT 4;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS morning_shift_end_hour INTEGER NOT NULL DEFAULT 15;
