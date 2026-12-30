-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 085: BUYER DELIVERY ADDRESSES (ADDITIVE CONTROL PLANE)
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Linked strictly to authenticated global_customer_id + buyer_membership_id
--    + organization_id (never trusts client-supplied ownership or org IDs).
-- 2. Stores coordinates ONLY when reliably obtained (nullable lat/lng with bounds
--    and source tag). Does NOT grant or imply delivery coverage eligibility.
-- 3. Soft-delete via deleted_at preserves historical integrity for future orders.
-- 4. Strict least-privilege RLS matching migration 069/075/081/084 conventions.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS buyer_delivery_addresses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    global_customer_id UUID NOT NULL REFERENCES global_customer_identities(id) ON DELETE RESTRICT,
    buyer_membership_id UUID NOT NULL REFERENCES customer_buyer_memberships(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    label VARCHAR(20) NOT NULL DEFAULT 'HOME',
    custom_label VARCHAR(40),
    recipient_name VARCHAR(120),
    house_building VARCHAR(160) NOT NULL,
    street_area VARCHAR(200) NOT NULL,
    landmark VARCHAR(160),
    city VARCHAR(100) NOT NULL,
    state VARCHAR(100),
    pin_code VARCHAR(10) NOT NULL,
    formatted_address TEXT,
    latitude NUMERIC(10,7),
    longitude NUMERIC(10,7),
    coord_source VARCHAR(24),
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CONSTRAINT chk_buyer_addr_label CHECK (label IN ('HOME', 'WORK', 'OTHER')),
    CONSTRAINT chk_buyer_addr_pin_len CHECK (LENGTH(pin_code) = 6),
    CONSTRAINT chk_buyer_addr_lat CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
    CONSTRAINT chk_buyer_addr_lng CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180)),
    CONSTRAINT chk_buyer_addr_coord_pair CHECK (
        (latitude IS NULL AND longitude IS NULL)
        OR (latitude IS NOT NULL AND longitude IS NOT NULL)
    ),
    CONSTRAINT chk_buyer_addr_coord_src CHECK (
        coord_source IS NULL OR coord_source IN ('GPS', 'PIN_ADJUST', 'GEOCODE')
    )
);

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_membership
    ON buyer_delivery_addresses (buyer_membership_id, organization_id, deleted_at);

CREATE INDEX IF NOT EXISTS idx_buyer_addresses_global_cust
    ON buyer_delivery_addresses (global_customer_id, deleted_at);

-- Updated-at trigger when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_buyer_delivery_addresses_updated_at') THEN
            CREATE TRIGGER set_buyer_delivery_addresses_updated_at
            BEFORE UPDATE ON buyer_delivery_addresses
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Strict Row-Level Security & Least-Privilege Grants (service_role only)
ALTER TABLE buyer_delivery_addresses ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    v_tbl TEXT := 'buyer_delivery_addresses';
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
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
END $$;
