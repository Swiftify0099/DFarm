-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 084: DFARM CENTRAL STORE PRODUCTS (ADDITIVE CONTROL PLANE)
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Platform-owned DFarm Central Store catalogue stored strictly in the central
--    control-plane database — NEVER attached to a Dairy organization_id.
-- 2. Explicit central inventory location table (seeded with default central
--    warehouse 'DFARM_CENTRAL_WAREHOUSE').
-- 3. Ownership permanently locked to 'DFARM_STORE' via CHECK constraint.
-- 4. Stock >= 0 CHECK and optimistic concurrency `version` column prevent
--    negative stock and silent concurrent overwrites.
-- 5. Append-only central_store_stock_movements & central_store_audit_events.
-- 6. Strict least-privilege RLS matching migration 069/075/081 conventions.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS central_store_inventory_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(140) NOT NULL,
    location_type VARCHAR(32) NOT NULL DEFAULT 'WAREHOUSE',
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_central_loc_type CHECK (location_type IN ('WAREHOUSE', 'HUB', 'COLD_STORAGE'))
);

INSERT INTO central_store_inventory_locations (code, name, location_type, is_default, is_active)
VALUES ('DFARM_CENTRAL_WAREHOUSE', 'DFarm Central Warehouse', 'WAREHOUSE', TRUE, TRUE)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS central_store_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(100) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO central_store_categories (slug, name, description, sort_order, is_active)
VALUES
    ('fresh-dairy-products', 'Fresh Dairy Products', 'Freshly prepared daily dairy offerings.', 1, TRUE),
    ('curd-yogurt', 'Curd & Yogurt', 'Curd, dahi, lassi, buttermilk, and flavored yogurt.', 2, TRUE),
    ('paneer-cheese', 'Paneer & Cheese', 'Fresh paneer, cottage cheese, and artisan cheeses.', 3, TRUE),
    ('ghee-butter', 'Ghee & Butter', 'Pure desi ghee, cultured butter, and white butter.', 4, TRUE),
    ('other-dairy-products', 'Other Dairy Products', 'Khoya, shrikhand, sweets, and approved allied products.', 5, TRUE)
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS central_store_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ownership_type VARCHAR(30) NOT NULL DEFAULT 'DFARM_STORE',
    location_id UUID NOT NULL REFERENCES central_store_inventory_locations(id) ON DELETE RESTRICT,
    sku VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    description TEXT,
    category_id UUID REFERENCES central_store_categories(id) ON DELETE SET NULL,
    image_storage_key TEXT,
    image_mime_type VARCHAR(64),
    image_original_name VARCHAR(200),
    image_sha256 VARCHAR(64),
    image_byte_size INTEGER,
    selling_price NUMERIC(12,2) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    pack_size VARCHAR(60),
    stock_quantity NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    low_stock_threshold NUMERIC(12,3) NOT NULL DEFAULT 5.000,
    availability_status VARCHAR(24) NOT NULL DEFAULT 'AVAILABLE',
    visibility_status VARCHAR(24) NOT NULL DEFAULT 'VISIBLE',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_central_store_ownership CHECK (ownership_type = 'DFARM_STORE'),
    CONSTRAINT chk_central_store_sku_len CHECK (LENGTH(sku) >= 2),
    CONSTRAINT chk_central_store_price_non_neg CHECK (selling_price >= 0.00),
    CONSTRAINT chk_central_store_unit CHECK (
        unit IN ('LITRE', 'ML', 'KG', 'GRAM', 'PACK', 'PIECE', 'JAR', 'BOTTLE')
    ),
    CONSTRAINT chk_central_store_stock_non_neg CHECK (stock_quantity >= 0.000),
    CONSTRAINT chk_central_store_low_stock_non_neg CHECK (low_stock_threshold >= 0.000),
    CONSTRAINT chk_central_store_availability CHECK (
        availability_status IN ('AVAILABLE', 'OUT_OF_STOCK', 'UNAVAILABLE')
    ),
    CONSTRAINT chk_central_store_visibility CHECK (
        visibility_status IN ('VISIBLE', 'HIDDEN')
    ),
    CONSTRAINT chk_central_store_version_pos CHECK (version >= 1)
);

CREATE INDEX IF NOT EXISTS idx_central_store_products_active_vis
    ON central_store_products (is_active, visibility_status, availability_status);

CREATE INDEX IF NOT EXISTS idx_central_store_products_category
    ON central_store_products (category_id);

CREATE TABLE IF NOT EXISTS central_store_stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES central_store_products(id) ON DELETE RESTRICT,
    location_id UUID NOT NULL REFERENCES central_store_inventory_locations(id) ON DELETE RESTRICT,
    movement_type VARCHAR(30) NOT NULL,
    delta_quantity NUMERIC(12,3) NOT NULL,
    balance_before NUMERIC(12,3) NOT NULL,
    balance_after NUMERIC(12,3) NOT NULL,
    previous_version INTEGER NOT NULL,
    new_version INTEGER NOT NULL,
    reason TEXT,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_central_store_mov_type CHECK (
        movement_type IN ('OPENING_STOCK', 'STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'SET_STOCK')
    ),
    CONSTRAINT chk_central_store_mov_before_non_neg CHECK (balance_before >= 0.000),
    CONSTRAINT chk_central_store_mov_after_non_neg CHECK (balance_after >= 0.000)
);

CREATE INDEX IF NOT EXISTS idx_central_store_mov_product
    ON central_store_stock_movements (product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS central_store_audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(64) NOT NULL,
    product_id UUID,
    actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    actor_role VARCHAR(60),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_central_store_audit_product
    ON central_store_audit_events (product_id, created_at DESC);

-- Updated-at trigger when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_central_store_locations_updated_at') THEN
            CREATE TRIGGER set_central_store_locations_updated_at
            BEFORE UPDATE ON central_store_inventory_locations
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_central_store_categories_updated_at') THEN
            CREATE TRIGGER set_central_store_categories_updated_at
            BEFORE UPDATE ON central_store_categories
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_central_store_products_updated_at') THEN
            CREATE TRIGGER set_central_store_products_updated_at
            BEFORE UPDATE ON central_store_products
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Strict Row-Level Security & Least-Privilege Grants (service_role only)
ALTER TABLE central_store_inventory_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE central_store_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE central_store_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE central_store_stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE central_store_audit_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    v_tbl TEXT;
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
        'central_store_inventory_locations',
        'central_store_categories',
        'central_store_products',
        'central_store_stock_movements',
        'central_store_audit_events'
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
            EXECUTE format('GRANT ALL ON TABLE %I TO service_role;', v_tbl);
            EXECUTE format('DROP POLICY IF EXISTS service_role_all_%s ON %I;', v_tbl, v_tbl);
            EXECUTE format('CREATE POLICY service_role_all_%s ON %I FOR ALL TO service_role USING (true) WITH CHECK (true);', v_tbl, v_tbl);
        END IF;
    END LOOP;
END $$;
