-- ==============================================================================
-- Migration 077: D3 Milk Tank/Batch Inventory Ledger & Reconciliation Traceability
-- ==============================================================================
-- Track: TENANT_OPERATIONAL
-- Rollback / Recovery Strategy:
--   Forward-only additive schema. If rollback of feature routes is required, stop
--   issuing movement writes via MilkInventoryService; existing retail/bulk sales
--   rows retain nullable source_tank_id/source_batch_id/source_movement_id links.
-- ==============================================================================

-- 1. Milk Chilling / Storage Tanks per Center
CREATE TABLE IF NOT EXISTS milk_tanks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    tank_code VARCHAR(50) NOT NULL,
    tank_name VARCHAR(120) NOT NULL,
    tank_type VARCHAR(30) NOT NULL DEFAULT 'CHILLER_VAT',
    milk_category VARCHAR(20) NOT NULL DEFAULT 'MIXED',
    measurement_unit VARCHAR(10) NOT NULL DEFAULT 'LITERS',
    capacity_quantity NUMERIC(12,3) NOT NULL CHECK (capacity_quantity > 0.000),
    current_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (current_quantity >= 0.000),
    held_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (held_quantity >= 0.000),
    weighted_avg_cost_per_unit NUMERIC(12,4) NOT NULL DEFAULT 0.0000 CHECK (weighted_avg_cost_per_unit >= 0.0000),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_milk_tanks_org_center_code UNIQUE (organization_id, center_id, tank_code),
    CONSTRAINT chk_milk_tank_type CHECK (tank_type IN ('CHILLER_VAT', 'BULK_COOLER', 'SILO', 'CAN_STORAGE', 'TANKER')),
    CONSTRAINT chk_milk_tank_cat CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED')),
    CONSTRAINT chk_milk_tank_unit CHECK (measurement_unit IN ('LITERS', 'KG')),
    CONSTRAINT chk_milk_tank_held_bounds CHECK (held_quantity <= current_quantity)
);

CREATE INDEX IF NOT EXISTS idx_milk_tanks_org_center ON milk_tanks(organization_id, center_id, is_active);

ALTER TABLE milk_tanks ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_milk_tanks ON milk_tanks;
CREATE POLICY tenant_session_milk_tanks ON milk_tanks
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 2. Traceable Milk Batches (Intake Shift / Procurement Lots Stored in Tanks)
CREATE TABLE IF NOT EXISTS milk_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    tank_id UUID NOT NULL REFERENCES milk_tanks(id) ON DELETE RESTRICT,
    batch_code VARCHAR(80) NOT NULL,
    milk_category VARCHAR(20) NOT NULL,
    measurement_unit VARCHAR(10) NOT NULL,
    business_date DATE NOT NULL,
    shift_type VARCHAR(20) NOT NULL DEFAULT 'MORNING',
    source_collection_id UUID REFERENCES milk_collections(id) ON DELETE RESTRICT,
    initial_quantity NUMERIC(12,3) NOT NULL CHECK (initial_quantity > 0.000),
    available_quantity NUMERIC(12,3) NOT NULL CHECK (available_quantity >= 0.000),
    held_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (held_quantity >= 0.000),
    rejected_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (rejected_quantity >= 0.000),
    dispatched_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (dispatched_quantity >= 0.000),
    wastage_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000 CHECK (wastage_quantity >= 0.000),
    unit_cost NUMERIC(12,4) NOT NULL DEFAULT 0.0000 CHECK (unit_cost >= 0.0000),
    cost_basis_known BOOLEAN NOT NULL DEFAULT TRUE,
    quality_status VARCHAR(25) NOT NULL DEFAULT 'CLEARED',
    avg_fat_percentage NUMERIC(5,2),
    avg_snf_percentage NUMERIC(5,2),
    temperature_celsius NUMERIC(5,2),
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_milk_batches_org_code UNIQUE (organization_id, batch_code),
    CONSTRAINT chk_milk_batch_cat CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED')),
    CONSTRAINT chk_milk_batch_unit CHECK (measurement_unit IN ('LITERS', 'KG')),
    CONSTRAINT chk_milk_batch_shift CHECK (shift_type IN ('MORNING', 'EVENING', 'GENERAL')),
    CONSTRAINT chk_milk_batch_quality CHECK (quality_status IN ('CLEARED', 'QUALITY_HOLD', 'REJECTED', 'EXHAUSTED')),
    CONSTRAINT chk_milk_batch_held_bounds CHECK (held_quantity <= available_quantity)
);

CREATE INDEX IF NOT EXISTS idx_milk_batches_org_tank ON milk_batches(organization_id, tank_id, quality_status);
CREATE INDEX IF NOT EXISTS idx_milk_batches_org_date ON milk_batches(organization_id, business_date DESC);

ALTER TABLE milk_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_milk_batches ON milk_batches;
CREATE POLICY tenant_session_milk_batches ON milk_batches
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 3. Immutable Milk Inventory Movement Ledger
CREATE TABLE IF NOT EXISTS milk_inventory_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    tank_id UUID NOT NULL REFERENCES milk_tanks(id) ON DELETE RESTRICT,
    batch_id UUID REFERENCES milk_batches(id) ON DELETE RESTRICT,
    counterparty_tank_id UUID REFERENCES milk_tanks(id) ON DELETE RESTRICT,
    movement_type VARCHAR(40) NOT NULL,
    direction VARCHAR(10) NOT NULL,
    quantity NUMERIC(12,3) NOT NULL CHECK (quantity >= 0.000),
    measurement_unit VARCHAR(10) NOT NULL,
    balance_after NUMERIC(12,3) NOT NULL CHECK (balance_after >= 0.000),
    unit_cost NUMERIC(12,4) NOT NULL DEFAULT 0.0000 CHECK (unit_cost >= 0.0000),
    total_cost_value NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (total_cost_value >= 0.00),
    cost_basis_known BOOLEAN NOT NULL DEFAULT TRUE,
    source_entity_type VARCHAR(50),
    source_entity_id UUID,
    physical_observed_quantity NUMERIC(12,3),
    book_quantity_before NUMERIC(12,3),
    variance_quantity NUMERIC(12,3),
    is_reversed BOOLEAN NOT NULL DEFAULT FALSE,
    reversed_by_movement_id UUID,
    reversal_of_movement_id UUID,
    reason TEXT,
    idempotency_key VARCHAR(128) NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_milk_inv_mov_idemp UNIQUE (organization_id, idempotency_key),
    CONSTRAINT chk_milk_mov_type CHECK (movement_type IN (
        'COLLECTION_RECEIPT',
        'TANK_TRANSFER_OUT',
        'TANK_TRANSFER_IN',
        'BULK_DISPATCH_OUT',
        'RETAIL_SALE_OUT',
        'QUALITY_HOLD',
        'QUALITY_RELEASE',
        'QUALITY_REJECT',
        'WASTAGE_LOSS',
        'PHYSICAL_VERIFICATION_SURPLUS',
        'PHYSICAL_VERIFICATION_DEFICIT',
        'REVERSAL'
    )),
    CONSTRAINT chk_milk_mov_dir CHECK (direction IN ('IN', 'OUT', 'HOLD', 'RELEASE', 'AUDIT')),
    CONSTRAINT chk_milk_mov_unit CHECK (measurement_unit IN ('LITERS', 'KG'))
);

CREATE INDEX IF NOT EXISTS idx_milk_mov_org_tank ON milk_inventory_movements(organization_id, tank_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_milk_mov_org_type ON milk_inventory_movements(organization_id, movement_type, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_milk_mov_batch ON milk_inventory_movements(batch_id) WHERE batch_id IS NOT NULL;

ALTER TABLE milk_inventory_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_milk_inventory_movements ON milk_inventory_movements;
CREATE POLICY tenant_session_milk_inventory_movements ON milk_inventory_movements
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 4. Collection-to-Batch Traceability & Double-Consumption Guard
CREATE TABLE IF NOT EXISTS milk_collection_batch_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    collection_id UUID NOT NULL REFERENCES milk_collections(id) ON DELETE RESTRICT,
    batch_id UUID NOT NULL REFERENCES milk_batches(id) ON DELETE RESTRICT,
    movement_id UUID NOT NULL REFERENCES milk_inventory_movements(id) ON DELETE RESTRICT,
    allocated_quantity NUMERIC(12,3) NOT NULL CHECK (allocated_quantity > 0.000),
    measurement_unit VARCHAR(10) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_mc_alloc_unit CHECK (measurement_unit IN ('LITERS', 'KG')),
    CONSTRAINT uq_mc_alloc_collection_batch UNIQUE (organization_id, collection_id, batch_id)
);

CREATE INDEX IF NOT EXISTS idx_mc_alloc_collection ON milk_collection_batch_allocations(organization_id, collection_id);
CREATE INDEX IF NOT EXISTS idx_mc_alloc_batch ON milk_collection_batch_allocations(batch_id);

ALTER TABLE milk_collection_batch_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_milk_collection_batch_allocations ON milk_collection_batch_allocations;
CREATE POLICY tenant_session_milk_collection_batch_allocations ON milk_collection_batch_allocations
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 5. Non-destructive Inventory Trace Links on Retail Sales & Bulk Dispatches
ALTER TABLE retail_milk_sales
    ADD COLUMN IF NOT EXISTS source_tank_id UUID REFERENCES milk_tanks(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_batch_id UUID REFERENCES milk_batches(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_movement_id UUID REFERENCES milk_inventory_movements(id) ON DELETE SET NULL;

ALTER TABLE bulk_milk_dispatches
    ADD COLUMN IF NOT EXISTS source_tank_id UUID REFERENCES milk_tanks(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_batch_id UUID REFERENCES milk_batches(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS source_movement_id UUID REFERENCES milk_inventory_movements(id) ON DELETE SET NULL;
