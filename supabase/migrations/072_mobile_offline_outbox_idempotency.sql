-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 072: PHASE 5 MOBILE OFFLINE OUTBOX IDEMPOTENCY & SYNC CURSORS
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Predecessor: 071_dairy_support_helpdesk.sql
-- Purpose:
--   Additive server-side idempotency registry, optimistic entity version ledger,
--   and per-actor/device sync cursor tracking for the DDFarm Customer App
--   offline-first transactional outbox engine.
--   Strictly isolated from edge hardware sync_journal/devices and from legacy
--   Collection PWA IndexedDB (dfarm_collection_local_db v4).

-- ==============================================================================
-- 1. IDEMPOTENT OUTBOX RECEIPT REGISTRY (UNIQUE PER ORGANIZATION + IDEMPOTENCY_KEY)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.mobile_offline_outbox_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(255) NOT NULL,
    event_id VARCHAR(120) NOT NULL,
    aggregate_type VARCHAR(80) NOT NULL,
    aggregate_id VARCHAR(160) NOT NULL,
    operation_type VARCHAR(20) NOT NULL CHECK (operation_type IN ('CREATE', 'UPDATE', 'UPSERT', 'DELETE')),
    sequence_number BIGINT NOT NULL DEFAULT 1,
    request_hash VARCHAR(128) NOT NULL,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
    actor_id VARCHAR(120) NOT NULL,
    center_id UUID REFERENCES public.dairy_centers(id) ON DELETE RESTRICT,
    device_id VARCHAR(160) NOT NULL,
    status VARCHAR(32) NOT NULL CHECK (status IN ('PROCESSING', 'APPLIED', 'CONFLICT', 'REJECTED')),
    server_record_id VARCHAR(160),
    server_version INT,
    conflict_code VARCHAR(80),
    conflict_details JSONB,
    response_snapshot JSONB,
    error_code VARCHAR(80),
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_mobile_offline_outbox_org_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_mobile_offline_receipts_actor
    ON public.mobile_offline_outbox_receipts (organization_id, actor_type, actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mobile_offline_receipts_aggregate
    ON public.mobile_offline_outbox_receipts (organization_id, aggregate_type, aggregate_id, updated_at DESC);

ALTER TABLE public.mobile_offline_outbox_receipts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_mobile_offline_outbox_receipts ON public.mobile_offline_outbox_receipts;
CREATE POLICY tenant_session_mobile_offline_outbox_receipts ON public.mobile_offline_outbox_receipts
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_mobile_offline_outbox_receipts ON public.mobile_offline_outbox_receipts;
CREATE POLICY service_role_mobile_offline_outbox_receipts ON public.mobile_offline_outbox_receipts
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ==============================================================================
-- 2. VERSIONED ENTITY SYNC STATE FOR OPTIMISTIC CONFLICT DETECTION
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.mobile_offline_entity_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    center_id UUID REFERENCES public.dairy_centers(id) ON DELETE RESTRICT,
    entity_type VARCHAR(80) NOT NULL,
    entity_id VARCHAR(160) NOT NULL,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
    actor_id VARCHAR(120) NOT NULL,
    last_device_id VARCHAR(160) NOT NULL,
    server_version INT NOT NULL DEFAULT 1,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_mobile_offline_entity_key UNIQUE (organization_id, entity_type, entity_id)
);

CREATE INDEX IF NOT EXISTS idx_mobile_offline_entity_scope
    ON public.mobile_offline_entity_versions (organization_id, center_id, actor_type, actor_id);

ALTER TABLE public.mobile_offline_entity_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_mobile_offline_entity_versions ON public.mobile_offline_entity_versions;
CREATE POLICY tenant_session_mobile_offline_entity_versions ON public.mobile_offline_entity_versions
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_mobile_offline_entity_versions ON public.mobile_offline_entity_versions;
CREATE POLICY service_role_mobile_offline_entity_versions ON public.mobile_offline_entity_versions
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ==============================================================================
-- 3. ACTOR + DEVICE SYNC CURSORS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.mobile_offline_sync_cursors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    actor_type VARCHAR(20) NOT NULL CHECK (actor_type IN ('CUSTOMER', 'STAFF')),
    actor_id VARCHAR(120) NOT NULL,
    device_id VARCHAR(160) NOT NULL,
    resource VARCHAR(80) NOT NULL DEFAULT 'outbox',
    last_cursor VARCHAR(200),
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_mobile_offline_sync_cursor UNIQUE (organization_id, actor_type, actor_id, device_id, resource)
);

ALTER TABLE public.mobile_offline_sync_cursors ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_mobile_offline_sync_cursors ON public.mobile_offline_sync_cursors;
CREATE POLICY tenant_session_mobile_offline_sync_cursors ON public.mobile_offline_sync_cursors
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_mobile_offline_sync_cursors ON public.mobile_offline_sync_cursors;
CREATE POLICY service_role_mobile_offline_sync_cursors ON public.mobile_offline_sync_cursors
    FOR ALL TO service_role USING (true) WITH CHECK (true);
