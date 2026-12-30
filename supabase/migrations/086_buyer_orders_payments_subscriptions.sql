-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 086: BUYER ORDERS, MULTI-SELLER CHECKOUT, PAYMENTS, DELIVERY
--                COVERAGE, RESERVATIONS, REFUNDS, SUBSCRIPTIONS & NOTIFICATIONS
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Supports atomic mixed-seller checkout splitting into separate Dairy and
--    DFarm Central Store orders connected by a common parent buyer_checkout.
-- 2. Strict ownership constraints: DFARM_STORE orders must have NULL
--    organization_id; DAIRY orders must have NOT NULL organization_id.
-- 3. Seller delivery coverage (PIN-based) is completely separate from Dairy
--    discovery radius and defaults FAIL-CLOSED (delivery_enabled = FALSE).
-- 4. Append-only order status history, idempotent reservations & refunds,
--    replay-protected webhook event table, and durable notification outbox.
-- 5. Least-privilege RLS matching migration 069/075/081/084/085 conventions.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS buyer_seller_delivery_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_type VARCHAR(24) NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    policy_key VARCHAR(120) NOT NULL UNIQUE,
    delivery_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    serviceable_pin_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
    cod_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    online_payment_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    delivery_charge NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    free_delivery_min_order NUMERIC(12,2),
    tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
    slots_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    subscriptions_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bsdp_seller_type CHECK (seller_type IN ('DAIRY', 'DFARM_STORE')),
    CONSTRAINT chk_bsdp_org_scope CHECK (
        (seller_type = 'DAIRY' AND organization_id IS NOT NULL)
        OR (seller_type = 'DFARM_STORE' AND organization_id IS NULL)
    ),
    CONSTRAINT chk_bsdp_charge_non_neg CHECK (delivery_charge >= 0.00),
    CONSTRAINT chk_bsdp_tax_range CHECK (tax_rate_percent >= 0.00 AND tax_rate_percent <= 100.00)
);

CREATE TABLE IF NOT EXISTS buyer_checkouts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    checkout_ref VARCHAR(40) NOT NULL UNIQUE,
    global_customer_id UUID NOT NULL REFERENCES global_customer_identities(id) ON DELETE RESTRICT,
    buyer_membership_id UUID NOT NULL REFERENCES customer_buyer_memberships(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    idempotency_key VARCHAR(128) NOT NULL,
    address_id UUID NOT NULL REFERENCES buyer_delivery_addresses(id) ON DELETE RESTRICT,
    address_snapshot JSONB NOT NULL,
    payment_method VARCHAR(24) NOT NULL,
    payment_status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    checkout_status VARCHAR(30) NOT NULL DEFAULT 'PLACED',
    grand_subtotal NUMERIC(12,2) NOT NULL,
    grand_delivery_charge NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    grand_tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    grand_total NUMERIC(12,2) NOT NULL,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_buyer_checkout_idemp UNIQUE (buyer_membership_id, idempotency_key),
    CONSTRAINT chk_bc_payment_method CHECK (payment_method IN ('COD', 'ONLINE')),
    CONSTRAINT chk_bc_grand_total CHECK (grand_total >= 0.00)
);

CREATE INDEX IF NOT EXISTS idx_buyer_checkouts_buyer
    ON buyer_checkouts (buyer_membership_id, created_at DESC);

CREATE TABLE IF NOT EXISTS buyer_seller_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number VARCHAR(40) NOT NULL UNIQUE,
    checkout_id UUID NOT NULL REFERENCES buyer_checkouts(id) ON DELETE RESTRICT,
    global_customer_id UUID NOT NULL REFERENCES global_customer_identities(id) ON DELETE RESTRICT,
    buyer_membership_id UUID NOT NULL REFERENCES customer_buyer_memberships(id) ON DELETE RESTRICT,
    seller_type VARCHAR(24) NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    seller_name VARCHAR(160) NOT NULL,
    order_status VARCHAR(30) NOT NULL DEFAULT 'PLACED',
    payment_method VARCHAR(24) NOT NULL,
    payment_status VARCHAR(30) NOT NULL DEFAULT 'COD_PENDING',
    delivery_slot_code VARCHAR(40),
    delivery_slot_label VARCHAR(120),
    delivery_address_snapshot JSONB NOT NULL,
    buyer_name_snapshot VARCHAR(150),
    buyer_phone_snapshot VARCHAR(24),
    subtotal_amount NUMERIC(12,2) NOT NULL,
    delivery_charge NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(12,2) NOT NULL,
    cod_amount_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    cod_collected_at TIMESTAMPTZ,
    cod_collected_by UUID REFERENCES users(id) ON DELETE SET NULL,
    delivery_assignee_name VARCHAR(120),
    rejection_reason TEXT,
    cancellation_reason TEXT,
    cancelled_by_actor_type VARCHAR(24),
    cancelled_by_user_id UUID,
    delivered_at TIMESTAMPTZ,
    subscription_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bso_seller_type CHECK (seller_type IN ('DAIRY', 'DFARM_STORE')),
    CONSTRAINT chk_bso_org_scope CHECK (
        (seller_type = 'DAIRY' AND organization_id IS NOT NULL)
        OR (seller_type = 'DFARM_STORE' AND organization_id IS NULL)
    ),
    CONSTRAINT chk_bso_total_non_neg CHECK (total_amount >= 0.00),
    CONSTRAINT chk_bso_order_status CHECK (
        order_status IN (
            'PENDING_PAYMENT', 'PLACED', 'ACCEPTED', 'PREPARING',
            'READY_FOR_DISPATCH', 'OUT_FOR_DELIVERY', 'DELIVERED',
            'CANCELLED', 'REJECTED'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_bso_checkout ON buyer_seller_orders (checkout_id);
CREATE INDEX IF NOT EXISTS idx_bso_buyer ON buyer_seller_orders (buyer_membership_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bso_org_status ON buyer_seller_orders (organization_id, order_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bso_seller_type ON buyer_seller_orders (seller_type, order_status, created_at DESC);

CREATE TABLE IF NOT EXISTS buyer_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_order_id UUID NOT NULL REFERENCES buyer_seller_orders(id) ON DELETE RESTRICT,
    source_type VARCHAR(24) NOT NULL,
    source_product_id VARCHAR(100) NOT NULL,
    sku VARCHAR(64) NOT NULL,
    product_name VARCHAR(160) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    pack_size VARCHAR(60),
    quantity NUMERIC(12,3) NOT NULL,
    unit_price NUMERIC(12,2) NOT NULL,
    line_total NUMERIC(12,2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_boi_source CHECK (source_type IN ('DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE')),
    CONSTRAINT chk_boi_qty_pos CHECK (quantity > 0),
    CONSTRAINT chk_boi_price_non_neg CHECK (unit_price >= 0.00)
);

CREATE INDEX IF NOT EXISTS idx_boi_order ON buyer_order_items (seller_order_id);

CREATE TABLE IF NOT EXISTS buyer_order_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_order_id UUID NOT NULL REFERENCES buyer_seller_orders(id) ON DELETE RESTRICT,
    previous_status VARCHAR(30),
    new_status VARCHAR(30) NOT NULL,
    actor_type VARCHAR(24) NOT NULL,
    actor_role VARCHAR(60),
    actor_user_id UUID,
    reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bosh_order ON buyer_order_status_history (seller_order_id, created_at ASC);

CREATE TABLE IF NOT EXISTS buyer_inventory_reservations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    seller_order_id UUID NOT NULL REFERENCES buyer_seller_orders(id) ON DELETE RESTRICT,
    source_type VARCHAR(24) NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    source_product_id VARCHAR(100) NOT NULL,
    reserved_quantity NUMERIC(12,3) NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'RESERVED',
    expires_at TIMESTAMPTZ,
    committed_at TIMESTAMPTZ,
    released_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bir_order_item UNIQUE (seller_order_id, source_type, source_product_id),
    CONSTRAINT chk_bir_status CHECK (status IN ('RESERVED', 'COMMITTED', 'RELEASED', 'EXPIRED'))
);

CREATE TABLE IF NOT EXISTS buyer_payment_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    checkout_id UUID NOT NULL REFERENCES buyer_checkouts(id) ON DELETE RESTRICT,
    provider VARCHAR(40) NOT NULL,
    provider_order_ref VARCHAR(128),
    provider_payment_ref VARCHAR(128),
    payment_method VARCHAR(24) NOT NULL,
    amount NUMERIC(12,2) NOT NULL,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bpt_amount_non_neg CHECK (amount >= 0.00)
);

CREATE TABLE IF NOT EXISTS buyer_payment_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_transaction_id UUID NOT NULL REFERENCES buyer_payment_transactions(id) ON DELETE RESTRICT,
    seller_order_id UUID NOT NULL REFERENCES buyer_seller_orders(id) ON DELETE RESTRICT,
    seller_type VARCHAR(24) NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    allocated_amount NUMERIC(12,2) NOT NULL,
    refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
    allocation_status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    settlement_status VARCHAR(30) NOT NULL DEFAULT 'UNSETTLED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bpa_tx_order UNIQUE (payment_transaction_id, seller_order_id)
);

CREATE TABLE IF NOT EXISTS buyer_webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    provider VARCHAR(40) NOT NULL,
    event_id VARCHAR(128) NOT NULL,
    event_type VARCHAR(80) NOT NULL,
    payload_sha256 VARCHAR(64) NOT NULL,
    processing_status VARCHAR(24) NOT NULL DEFAULT 'PROCESSED',
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bwe_provider_event UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS buyer_refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_ref VARCHAR(40) NOT NULL UNIQUE,
    seller_order_id UUID NOT NULL REFERENCES buyer_seller_orders(id) ON DELETE RESTRICT,
    payment_allocation_id UUID REFERENCES buyer_payment_allocations(id) ON DELETE RESTRICT,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    amount NUMERIC(12,2) NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'INITIATED',
    provider_refund_ref VARCHAR(128),
    initiated_by UUID,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_br_amount_pos CHECK (amount > 0.00),
    CONSTRAINT chk_br_status CHECK (status IN ('INITIATED', 'PROCESSING', 'FAILED', 'COMPLETED'))
);

CREATE TABLE IF NOT EXISTS buyer_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_ref VARCHAR(40) NOT NULL UNIQUE,
    global_customer_id UUID NOT NULL REFERENCES global_customer_identities(id) ON DELETE RESTRICT,
    buyer_membership_id UUID NOT NULL REFERENCES customer_buyer_memberships(id) ON DELETE RESTRICT,
    seller_type VARCHAR(24) NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    seller_name VARCHAR(160) NOT NULL,
    source_type VARCHAR(24) NOT NULL,
    source_product_id VARCHAR(100) NOT NULL,
    sku VARCHAR(64) NOT NULL,
    product_name VARCHAR(160) NOT NULL,
    unit VARCHAR(20) NOT NULL,
    quantity NUMERIC(12,3) NOT NULL,
    frequency VARCHAR(24) NOT NULL,
    delivery_slot_code VARCHAR(40),
    delivery_slot_label VARCHAR(120),
    address_id UUID NOT NULL REFERENCES buyer_delivery_addresses(id) ON DELETE RESTRICT,
    payment_method VARCHAR(24) NOT NULL DEFAULT 'COD',
    status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    start_date DATE NOT NULL,
    next_run_date DATE NOT NULL,
    skipped_dates JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bsub_seller_type CHECK (seller_type IN ('DAIRY', 'DFARM_STORE')),
    CONSTRAINT chk_bsub_source_type CHECK (source_type IN ('DAIRY_MILK', 'DAIRY_STORE', 'DFARM_STORE')),
    CONSTRAINT chk_bsub_freq CHECK (frequency IN ('DAILY', 'ALTERNATE_DAYS', 'WEEKLY')),
    CONSTRAINT chk_bsub_status CHECK (status IN ('ACTIVE', 'PAUSED', 'CANCELLED')),
    CONSTRAINT chk_bsub_qty_pos CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS idx_bsub_buyer ON buyer_subscriptions (buyer_membership_id, status);
CREATE INDEX IF NOT EXISTS idx_bsub_due ON buyer_subscriptions (status, next_run_date);

CREATE TABLE IF NOT EXISTS buyer_subscription_executions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    subscription_id UUID NOT NULL REFERENCES buyer_subscriptions(id) ON DELETE RESTRICT,
    scheduled_date DATE NOT NULL,
    execution_status VARCHAR(24) NOT NULL,
    seller_order_id UUID REFERENCES buyer_seller_orders(id) ON DELETE SET NULL,
    failure_reason TEXT,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_bsub_exec_date UNIQUE (subscription_id, scheduled_date),
    CONSTRAINT chk_bsub_exec_status CHECK (execution_status IN ('ORDER_CREATED', 'SKIPPED', 'FAILED'))
);

CREATE TABLE IF NOT EXISTS buyer_notification_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dedupe_key VARCHAR(160) NOT NULL UNIQUE,
    recipient_type VARCHAR(24) NOT NULL,
    recipient_org_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    recipient_buyer_membership_id UUID REFERENCES customer_buyer_memberships(id) ON DELETE RESTRICT,
    event_type VARCHAR(64) NOT NULL,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    delivery_status VARCHAR(24) NOT NULL DEFAULT 'IN_APP_STORED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bno_recip_type CHECK (recipient_type IN ('BUYER', 'DAIRY_ADMIN', 'PLATFORM_ADMIN'))
);

CREATE INDEX IF NOT EXISTS idx_bno_buyer ON buyer_notification_outbox (recipient_buyer_membership_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bno_org ON buyer_notification_outbox (recipient_org_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bno_recip_type ON buyer_notification_outbox (recipient_type, created_at DESC);

-- Strict Row-Level Security & Least-Privilege Grants (service_role only)
DO $$
DECLARE
    v_tbl TEXT;
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
        'buyer_seller_delivery_policies',
        'buyer_checkouts',
        'buyer_seller_orders',
        'buyer_order_items',
        'buyer_order_status_history',
        'buyer_inventory_reservations',
        'buyer_payment_transactions',
        'buyer_payment_allocations',
        'buyer_webhook_events',
        'buyer_refunds',
        'buyer_subscriptions',
        'buyer_subscription_executions',
        'buyer_notification_outbox'
    ]
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', v_tbl);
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
