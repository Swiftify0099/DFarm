-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 089: DURABLE BUYER STOCK COMPENSATION OUTBOX & CENTRAL MOVEMENT
--                IDEMPOTENCY (ADDITIVE CONTROL PLANE)
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Adds nullable idempotency_key + unique index on central_store_stock_movements
--    so repeated retries or concurrent workers can NEVER restore DFARM_STORE stock
--    more than once for the same reservation release or rollback attempt.
-- 2. Creates durable buyer_stock_compensation_jobs outbox table so cross-database
--    (control-plane -> DAIRY_STORE tenant DB) and central-store stock restoration
--    intents are durably persisted, classified, retried with backoff, and visible
--    to monitoring even across failures and process restarts.
-- 3. Creates append-only buyer_stock_compensation_events audit table recording
--    every intent creation, attempt, version-conflict retry, failure, recovery,
--    and completion.
-- 4. Strict least-privilege RLS & service_role-only ACLs matching 084/085/086.
-- 5. Never alters existing orders, payments, ledgers, or financial accounting.
-- ==============================================================================

ALTER TABLE central_store_stock_movements
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(160);

-- Standard UNIQUE index permits multiple NULL values for legacy/manual movements
-- while strictly forbidding duplicate non-null idempotency keys (PG17 + pg-mem safe).
CREATE UNIQUE INDEX IF NOT EXISTS uq_central_store_mov_idemp
    ON central_store_stock_movements (idempotency_key);

CREATE TABLE IF NOT EXISTS buyer_stock_compensation_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key VARCHAR(160) NOT NULL UNIQUE,
    compensation_type VARCHAR(32) NOT NULL,
    source_type VARCHAR(24) NOT NULL,
    organization_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL,
    quantity NUMERIC(12,3) NOT NULL,
    seller_order_id UUID REFERENCES buyer_seller_orders(id) ON DELETE RESTRICT,
    reservation_id UUID REFERENCES buyer_inventory_reservations(id) ON DELETE RESTRICT,
    checkout_idempotency_key VARCHAR(128),
    reason TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    attempt_count INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 8,
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    locked_at TIMESTAMPTZ,
    locked_by VARCHAR(100),
    last_error_code VARCHAR(64),
    last_error_class VARCHAR(64),
    last_error_message TEXT,
    completed_at TIMESTAMPTZ,
    completed_movement_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bscj_comp_type CHECK (
        compensation_type IN ('CHECKOUT_ROLLBACK', 'RESERVATION_RELEASE')
    ),
    CONSTRAINT chk_bscj_source_type CHECK (
        source_type IN ('DAIRY_STORE', 'DFARM_STORE')
    ),
    CONSTRAINT chk_bscj_org_scope CHECK (
        (source_type = 'DAIRY_STORE' AND organization_id IS NOT NULL)
        OR (source_type = 'DFARM_STORE' AND organization_id IS NULL)
    ),
    CONSTRAINT chk_bscj_qty_pos CHECK (quantity > 0.000),
    CONSTRAINT chk_bscj_status CHECK (
        status IN ('PENDING', 'RETRYING', 'COMPLETED', 'PERMANENT_FAILURE')
    ),
    CONSTRAINT chk_bscj_attempts_non_neg CHECK (attempt_count >= 0),
    CONSTRAINT chk_bscj_max_attempts_pos CHECK (max_attempts >= 1)
);

CREATE INDEX IF NOT EXISTS idx_bscj_status_next_retry
    ON buyer_stock_compensation_jobs (status, next_retry_at, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_bscj_org_status
    ON buyer_stock_compensation_jobs (organization_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bscj_reservation
    ON buyer_stock_compensation_jobs (reservation_id);

CREATE INDEX IF NOT EXISTS idx_bscj_seller_order
    ON buyer_stock_compensation_jobs (seller_order_id);

CREATE TABLE IF NOT EXISTS buyer_stock_compensation_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id UUID NOT NULL REFERENCES buyer_stock_compensation_jobs(id) ON DELETE RESTRICT,
    idempotency_key VARCHAR(160) NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    attempt_number INTEGER NOT NULL DEFAULT 0,
    error_class VARCHAR(64),
    error_code VARCHAR(64),
    error_message TEXT,
    movement_id UUID,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bsce_event_type CHECK (
        event_type IN (
            'INTENT_CREATED',
            'ATTEMPT_STARTED',
            'VERSION_CONFLICT_RETRY',
            'RETRY_SCHEDULED',
            'COMPLETED',
            'RECONCILED_ALREADY_APPLIED',
            'PERMANENT_FAILURE'
        )
    )
);

CREATE INDEX IF NOT EXISTS idx_bsce_job_created
    ON buyer_stock_compensation_events (job_id, created_at ASC);

-- Updated-at trigger when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_bscj_updated_at') THEN
            CREATE TRIGGER set_bscj_updated_at
            BEFORE UPDATE ON buyer_stock_compensation_jobs
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Strict Row-Level Security & Least-Privilege Grants (service_role only)
DO $$
DECLARE
    v_tbl TEXT;
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY[
        'buyer_stock_compensation_jobs',
        'buyer_stock_compensation_events'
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
