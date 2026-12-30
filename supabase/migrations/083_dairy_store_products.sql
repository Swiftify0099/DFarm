-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 083: DAIRY STORE PRODUCTS & CATEGORIES (ADDITIVE TENANT OPERATIONAL)
-- TARGET: TENANT_OPERATIONAL
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Strictly separated from cattle feed tables (feed_*), milk inventory tables
--    (milk_tanks / milk_batches / milk_inventory_movements), and milk sales rate
--    configs (dairy_sales_rate_configs).
-- 2. Scoped strictly by organization_id with tenant RLS using current_app_org_id().
-- 3. Ownership is permanently locked to 'DAIRY_STORE' via CHECK constraint.
-- 4. Stock quantity >= 0 CHECK and optimistic concurrency `version` column prevent
--    negative stock and silent concurrent overwrites.
-- 5. Append-only dairy_store_stock_movements records every stock change.
-- 6. Product images store only object storage keys & integrity metadata (no base64).
-- 7. Never alters existing milk sales, retail POS, feed, or collection tables.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS dairy_store_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    slug VARCHAR(100) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_dairy_store_categories_org_slug UNIQUE (organization_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_dairy_store_categories_org
    ON dairy_store_categories (organization_id, sort_order, is_active);

CREATE TABLE IF NOT EXISTS dairy_store_products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    ownership_type VARCHAR(30) NOT NULL DEFAULT 'DAIRY_STORE',
    sku VARCHAR(64) NOT NULL,
    name VARCHAR(160) NOT NULL,
    description TEXT,
    category_id UUID REFERENCES dairy_store_categories(id) ON DELETE SET NULL,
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
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INTEGER NOT NULL DEFAULT 1,
    created_by UUID,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_dairy_store_products_org_sku UNIQUE (organization_id, sku),
    CONSTRAINT chk_dairy_store_ownership CHECK (ownership_type = 'DAIRY_STORE'),
    CONSTRAINT chk_dairy_store_sku_len CHECK (LENGTH(sku) >= 2),
    CONSTRAINT chk_dairy_store_price_non_neg CHECK (selling_price >= 0.00),
    CONSTRAINT chk_dairy_store_unit CHECK (
        unit IN ('LITRE', 'ML', 'KG', 'GRAM', 'PACK', 'PIECE', 'JAR', 'BOTTLE')
    ),
    CONSTRAINT chk_dairy_store_stock_non_neg CHECK (stock_quantity >= 0.000),
    CONSTRAINT chk_dairy_store_low_stock_non_neg CHECK (low_stock_threshold >= 0.000),
    CONSTRAINT chk_dairy_store_availability CHECK (
        availability_status IN ('AVAILABLE', 'OUT_OF_STOCK', 'UNAVAILABLE')
    ),
    CONSTRAINT chk_dairy_store_version_pos CHECK (version >= 1)
);

CREATE INDEX IF NOT EXISTS idx_dairy_store_products_org_active
    ON dairy_store_products (organization_id, is_active, availability_status);

CREATE INDEX IF NOT EXISTS idx_dairy_store_products_org_cat
    ON dairy_store_products (organization_id, category_id);

CREATE TABLE IF NOT EXISTS dairy_store_stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES dairy_store_products(id) ON DELETE RESTRICT,
    movement_type VARCHAR(30) NOT NULL,
    delta_quantity NUMERIC(12,3) NOT NULL,
    balance_before NUMERIC(12,3) NOT NULL,
    balance_after NUMERIC(12,3) NOT NULL,
    previous_version INTEGER NOT NULL,
    new_version INTEGER NOT NULL,
    reason TEXT,
    actor_user_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dairy_store_mov_type CHECK (
        movement_type IN ('OPENING_STOCK', 'STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'SET_STOCK')
    ),
    CONSTRAINT chk_dairy_store_mov_before_non_neg CHECK (balance_before >= 0.000),
    CONSTRAINT chk_dairy_store_mov_after_non_neg CHECK (balance_after >= 0.000)
);

CREATE INDEX IF NOT EXISTS idx_dairy_store_mov_product
    ON dairy_store_stock_movements (organization_id, product_id, created_at DESC);

-- Updated-at trigger when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_dairy_store_categories_updated_at') THEN
            CREATE TRIGGER set_dairy_store_categories_updated_at
            BEFORE UPDATE ON dairy_store_categories
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_dairy_store_products_updated_at') THEN
            CREATE TRIGGER set_dairy_store_products_updated_at
            BEFORE UPDATE ON dairy_store_products
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Row-Level Security matching tenant_operational convention (076/077)
ALTER TABLE dairy_store_categories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_store_categories ON dairy_store_categories;
CREATE POLICY tenant_session_dairy_store_categories ON dairy_store_categories
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

ALTER TABLE dairy_store_products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_store_products ON dairy_store_products;
CREATE POLICY tenant_session_dairy_store_products ON dairy_store_products
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

ALTER TABLE dairy_store_stock_movements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_store_stock_movements ON dairy_store_stock_movements;
CREATE POLICY tenant_session_dairy_store_stock_movements ON dairy_store_stock_movements
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
