-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 071: PHASE 2C DAIRY SUPPORT HELPDESK, ATTACHMENTS, IMMUTABLE HISTORY,
--                SLA PAUSE/RESUME, NOTIFICATIONS DEDUPE & PLATFORM ESCALATION
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Predecessor: 070_annual_bonus_and_incentives.sql
-- Additive atop 065_dairy_support_helpdesk_and_bill_reversals.sql
-- Strictly isolated from 033_central_platform_policies_and_support.sql
-- (support_diagnostic_sessions remains separate privileged diagnostic access).

-- ==============================================================================
-- 1. SLA CONFIGURATION HARDENING
-- ==============================================================================
ALTER TABLE public.dairy_support_sla_configs ADD COLUMN IF NOT EXISTS auto_escalate_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.dairy_support_sla_configs ADD COLUMN IF NOT EXISTS warning_threshold_percent INT NOT NULL DEFAULT 80;
ALTER TABLE public.dairy_support_sla_configs ADD COLUMN IF NOT EXISTS pause_on_waiting_customer BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE public.dairy_support_sla_configs ADD COLUMN IF NOT EXISTS default_platform_route BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.dairy_support_sla_configs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.dairy_support_sla_configs DROP CONSTRAINT IF EXISTS chk_sla_warning_pct;
ALTER TABLE public.dairy_support_sla_configs ADD CONSTRAINT chk_sla_warning_pct
    CHECK (warning_threshold_percent BETWEEN 10 AND 99);

DROP POLICY IF EXISTS service_role_dairy_support_sla_configs ON public.dairy_support_sla_configs;
CREATE POLICY service_role_dairy_support_sla_configs ON public.dairy_support_sla_configs
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_dairy_support_sla_configs ON public.dairy_support_sla_configs;
CREATE TRIGGER set_timestamp_dairy_support_sla_configs
    BEFORE UPDATE ON public.dairy_support_sla_configs
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ==============================================================================
-- 2. EXTEND DAIRY_SUPPORT_TICKETS (SUBCATEGORY, ROLE SNAPSHOT, SLA PAUSE/BREACH,
--    PLATFORM ESCALATION ROUTING, SOFT CLOSURE & REOPEN AUDIT)
-- ==============================================================================
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS requester_role_snapshot VARCHAR(40) NOT NULL DEFAULT 'STAFF';
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS subcategory VARCHAR(80);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS assigned_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS priority_updated_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS first_responded_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS last_public_reply_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS last_message_by_actor_type VARCHAR(20);

-- Escalation & ticket-scoped Platform Support Queue metadata (zero dairy business data exposure)
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS escalation_target VARCHAR(30) NOT NULL DEFAULT 'NONE';
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS escalation_reason TEXT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS escalated_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS escalated_to_platform_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS platform_queue_status VARCHAR(30);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS platform_team VARCHAR(60);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS platform_assigned_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS platform_assigned_name VARCHAR(150);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS platform_resolved_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS platform_resolution_note TEXT;

-- Resolution, rejection/duplicate closure, reopening (no destructive DELETEs allowed)
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS resolution_summary TEXT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS resolved_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS resolved_by_name VARCHAR(150);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS closed_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS closed_by_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS closure_reason TEXT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS duplicate_of_ticket_id UUID REFERENCES public.dairy_support_tickets(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS reopened_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS reopened_by_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS reopened_by_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS reopened_by_name VARCHAR(150);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS reopen_count INT NOT NULL DEFAULT 0;

-- SLA pause/resume & breach telemetry
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_escalation_due_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_paused_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_paused_reason VARCHAR(40);
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_total_paused_seconds BIGINT NOT NULL DEFAULT 0;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_response_breached_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_resolution_breached_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_breach_warning_sent_at TIMESTAMPTZ;
ALTER TABLE public.dairy_support_tickets ADD COLUMN IF NOT EXISTS sla_breached_flag BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS chk_ticket_cat;
ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT chk_ticket_cat CHECK (
    category IN (
        'COLLECTION_HARDWARE',
        'BILLING_PAYMENTS',
        'ADVANCES_LEDGER',
        'FEED_INVENTORY',
        'ACCOUNT_ACCESS',
        'SYNC_OFFLINE',
        'QUALITY_TESTING',
        'BONUS_INCENTIVES',
        'MOBILE_APP',
        'GENERAL'
    )
);

ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS chk_ticket_status;
ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT chk_ticket_status CHECK (
    status IN (
        'OPEN',
        'ASSIGNED',
        'IN_PROGRESS',
        'WAITING_FOR_CUSTOMER',
        'AWAITING_CUSTOMER',
        'ESCALATED',
        'RESOLVED',
        'REJECTED',
        'CLOSED'
    )
);

ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS chk_ticket_escalation_target;
ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT chk_ticket_escalation_target CHECK (
    escalation_target IN ('NONE', 'INTERNAL', 'PLATFORM')
);

ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS chk_ticket_platform_queue_status;
ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT chk_ticket_platform_queue_status CHECK (
    platform_queue_status IS NULL OR platform_queue_status IN ('PENDING', 'ACKNOWLEDGED', 'INFO_REQUESTED', 'ESCALATED_TEAM', 'RESOLVED')
);

ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS chk_ticket_nonneg_counters;
ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT chk_ticket_nonneg_counters CHECK (
    escalation_level >= 0 AND reopen_count >= 0 AND sla_total_paused_seconds >= 0
);

ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS uq_support_ticket_org_id;
ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT uq_support_ticket_org_id UNIQUE (organization_id, id);

-- Ensure 065's nullable/SET NULL foreign keys on dairy_support_tickets use ON DELETE RESTRICT in Postgres
DO $$
DECLARE
    fk RECORD;
BEGIN
    FOR fk IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'dairy_support_tickets'
          AND c.contype = 'f'
          AND c.confdeltype IN ('c', 'n')
    LOOP
        EXECUTE format('ALTER TABLE public.dairy_support_tickets DROP CONSTRAINT IF EXISTS %I;', fk.conname);
    END LOOP;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_dairy_centers_org_id') THEN
        ALTER TABLE public.dairy_centers ADD CONSTRAINT uq_dairy_centers_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_customers_org_id') THEN
        ALTER TABLE public.customers ADD CONSTRAINT uq_customers_org_id UNIQUE (organization_id, id);
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_ticket_org_center') THEN
        ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT fk_support_ticket_org_center
            FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_ticket_org_customer') THEN
        ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT fk_support_ticket_org_customer
            FOREIGN KEY (organization_id, requester_customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_ticket_req_user') THEN
        ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT fk_support_ticket_req_user
            FOREIGN KEY (requester_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_ticket_assigned_user') THEN
        ALTER TABLE public.dairy_support_tickets ADD CONSTRAINT fk_support_ticket_assigned_user
            FOREIGN KEY (assigned_to_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_dairy_tickets_center
    ON public.dairy_support_tickets (organization_id, center_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dairy_tickets_assignee
    ON public.dairy_support_tickets (organization_id, assigned_to_user_id, status);

CREATE INDEX IF NOT EXISTS idx_dairy_tickets_platform_queue
    ON public.dairy_support_tickets (organization_id, escalation_target, platform_queue_status, escalated_to_platform_at DESC)
    WHERE escalation_target = 'PLATFORM';

DROP POLICY IF EXISTS service_role_dairy_support_tickets ON public.dairy_support_tickets;
CREATE POLICY service_role_dairy_support_tickets ON public.dairy_support_tickets
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_dairy_support_tickets ON public.dairy_support_tickets;
CREATE TRIGGER set_timestamp_dairy_support_tickets
    BEFORE UPDATE ON public.dairy_support_tickets
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

CREATE OR REPLACE FUNCTION public.fn_guard_support_ticket_no_delete()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'SUPPORT_TICKET_DELETE_FORBIDDEN: Support tickets are immutable for retention and audit compliance; use CLOSED or REJECTED state instead.'
        USING ERRCODE = '22000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_support_ticket_no_delete ON public.dairy_support_tickets;
CREATE TRIGGER trg_guard_support_ticket_no_delete
    BEFORE DELETE ON public.dairy_support_tickets
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_support_ticket_no_delete();

-- ==============================================================================
-- 3. APPEND-ONLY MESSAGES (REPURPOSE & HARDEN DAIRY_SUPPORT_TICKET_COMMENTS)
-- ==============================================================================
ALTER TABLE public.dairy_support_ticket_comments ADD COLUMN IF NOT EXISTS sender_actor_type VARCHAR(20) NOT NULL DEFAULT 'DAIRY_STAFF';
ALTER TABLE public.dairy_support_ticket_comments ADD COLUMN IF NOT EXISTS visibility_scope VARCHAR(30) NOT NULL DEFAULT 'PUBLIC';
ALTER TABLE public.dairy_support_ticket_comments ADD COLUMN IF NOT EXISTS request_info_flag BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.dairy_support_ticket_comments
SET sender_actor_type = CASE
        WHEN author_customer_id IS NOT NULL OR author_role = 'FARMER_CUSTOMER' THEN 'FARMER'
        WHEN author_role IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR') THEN 'PLATFORM_SUPPORT'
        ELSE 'DAIRY_STAFF'
    END,
    visibility_scope = CASE
        WHEN is_internal_note = TRUE THEN 'INTERNAL_DAIRY'
        ELSE 'PUBLIC'
    END;

ALTER TABLE public.dairy_support_ticket_comments DROP CONSTRAINT IF EXISTS chk_ticket_msg_sender_actor;
ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT chk_ticket_msg_sender_actor CHECK (
    sender_actor_type IN ('FARMER', 'DAIRY_STAFF', 'PLATFORM_SUPPORT', 'SYSTEM')
);

ALTER TABLE public.dairy_support_ticket_comments DROP CONSTRAINT IF EXISTS chk_ticket_msg_visibility;
ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT chk_ticket_msg_visibility CHECK (
    visibility_scope IN ('PUBLIC', 'INTERNAL_DAIRY', 'PLATFORM_SHARED')
);

ALTER TABLE public.dairy_support_ticket_comments DROP CONSTRAINT IF EXISTS chk_ticket_msg_no_farmer_internal;
ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT chk_ticket_msg_no_farmer_internal CHECK (
    NOT (sender_actor_type = 'FARMER' AND (is_internal_note = TRUE OR visibility_scope <> 'PUBLIC'))
);

ALTER TABLE public.dairy_support_ticket_comments DROP CONSTRAINT IF EXISTS uq_support_comment_org_id;
ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT uq_support_comment_org_id UNIQUE (organization_id, id);

-- Remove 065 ON DELETE CASCADE on ticket_id and SET NULL FKs to prevent conflict with append-only trigger
DO $$
DECLARE
    fk RECORD;
BEGIN
    FOR fk IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE n.nspname = 'public'
          AND t.relname = 'dairy_support_ticket_comments'
          AND c.contype = 'f'
    LOOP
        EXECUTE format('ALTER TABLE public.dairy_support_ticket_comments DROP CONSTRAINT IF EXISTS %I;', fk.conname);
    END LOOP;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_comment_org_ticket') THEN
        ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT fk_support_comment_org_ticket
            FOREIGN KEY (organization_id, ticket_id) REFERENCES public.dairy_support_tickets(organization_id, id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_comment_author_user') THEN
        ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT fk_support_comment_author_user
            FOREIGN KEY (author_user_id) REFERENCES public.users(id) ON DELETE RESTRICT;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_support_comment_org_customer') THEN
        ALTER TABLE public.dairy_support_ticket_comments ADD CONSTRAINT fk_support_comment_org_customer
            FOREIGN KEY (organization_id, author_customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;
    END IF;
END $$;

DROP POLICY IF EXISTS service_role_dairy_support_ticket_comments ON public.dairy_support_ticket_comments;
CREATE POLICY service_role_dairy_support_ticket_comments ON public.dairy_support_ticket_comments
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_support_append_only()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: Support ticket messages and history entries cannot be modified or deleted.'
        USING ERRCODE = '22000';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_support_comments_append_only ON public.dairy_support_ticket_comments;
CREATE TRIGGER trg_guard_support_comments_append_only
    BEFORE UPDATE OR DELETE ON public.dairy_support_ticket_comments
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_support_append_only();

-- ==============================================================================
-- 4. IMMUTABLE TICKET HISTORY (STATE, PRIORITY, ASSIGNMENT, ESCALATION, REOPEN)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.dairy_support_ticket_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    ticket_id UUID NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    from_status VARCHAR(30),
    to_status VARCHAR(30),
    from_priority VARCHAR(20),
    to_priority VARCHAR(20),
    from_assignee_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    from_assignee_name VARCHAR(150),
    to_assignee_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    to_assignee_name VARCHAR(150),
    actor_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    actor_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT,
    actor_actor_type VARCHAR(20) NOT NULL DEFAULT 'DAIRY_STAFF',
    actor_name VARCHAR(150) NOT NULL,
    actor_role VARCHAR(40) NOT NULL,
    reason TEXT,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_support_hist_event CHECK (
        event_type IN (
            'CREATED',
            'STATUS_CHANGED',
            'PRIORITY_CHANGED',
            'ASSIGNED',
            'REASSIGNED',
            'ESCALATED_INTERNAL',
            'ESCALATED_PLATFORM',
            'PLATFORM_ASSIGNED',
            'PLATFORM_ESCALATED',
            'PUBLIC_REPLY',
            'INTERNAL_NOTE',
            'ATTACHMENT_ADDED',
            'INFO_REQUESTED',
            'RESOLVED',
            'CLOSED',
            'REJECTED_DUPLICATE',
            'REOPENED',
            'SLA_PAUSED',
            'SLA_RESUMED',
            'SLA_BREACH_WARNING',
            'SLA_BREACHED'
        )
    ),
    CONSTRAINT chk_support_hist_actor_type CHECK (
        actor_actor_type IN ('FARMER', 'DAIRY_STAFF', 'PLATFORM_SUPPORT', 'SYSTEM')
    ),
    CONSTRAINT fk_support_hist_org_ticket
        FOREIGN KEY (organization_id, ticket_id) REFERENCES public.dairy_support_tickets(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_support_history_ticket
    ON public.dairy_support_ticket_history (organization_id, ticket_id, created_at ASC);

ALTER TABLE public.dairy_support_ticket_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_ticket_history ON public.dairy_support_ticket_history;
CREATE POLICY tenant_session_dairy_support_ticket_history ON public.dairy_support_ticket_history
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_support_ticket_history ON public.dairy_support_ticket_history;
CREATE POLICY service_role_dairy_support_ticket_history ON public.dairy_support_ticket_history
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_guard_support_history_append_only ON public.dairy_support_ticket_history;
CREATE TRIGGER trg_guard_support_history_append_only
    BEFORE UPDATE OR DELETE ON public.dairy_support_ticket_history
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_support_append_only();

-- ==============================================================================
-- 5. TENANT-SAFE ATTACHMENT METADATA (STORAGE KEYS + VALIDATION, ZERO BLOBS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.dairy_support_ticket_attachments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    ticket_id UUID NOT NULL,
    comment_id UUID,
    storage_key TEXT NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    byte_size BIGINT NOT NULL,
    checksum_sha256 VARCHAR(64) NOT NULL,
    uploader_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    uploader_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT,
    uploader_actor_type VARCHAR(20) NOT NULL DEFAULT 'DAIRY_STAFF',
    uploader_name VARCHAR(150) NOT NULL,
    uploader_role VARCHAR(40) NOT NULL,
    validation_state VARCHAR(30) NOT NULL DEFAULT 'VALIDATED',
    validation_reason TEXT,
    is_internal_only BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_support_att_size CHECK (byte_size > 0 AND byte_size <= 10485760),
    CONSTRAINT chk_support_att_actor CHECK (uploader_actor_type IN ('FARMER', 'DAIRY_STAFF', 'PLATFORM_SUPPORT')),
    CONSTRAINT chk_support_att_validation CHECK (validation_state IN ('PENDING', 'VALIDATED', 'QUARANTINED', 'REJECTED')),
    CONSTRAINT chk_support_att_no_farmer_internal CHECK (NOT (uploader_actor_type = 'FARMER' AND is_internal_only = TRUE)),
    CONSTRAINT uq_support_att_org_storage UNIQUE (organization_id, storage_key),
    CONSTRAINT fk_support_att_org_ticket
        FOREIGN KEY (organization_id, ticket_id) REFERENCES public.dairy_support_tickets(organization_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_support_att_org_comment
        FOREIGN KEY (organization_id, comment_id) REFERENCES public.dairy_support_ticket_comments(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket
    ON public.dairy_support_ticket_attachments (organization_id, ticket_id, created_at ASC);

ALTER TABLE public.dairy_support_ticket_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_ticket_attachments ON public.dairy_support_ticket_attachments;
CREATE POLICY tenant_session_dairy_support_ticket_attachments ON public.dairy_support_ticket_attachments
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_support_ticket_attachments ON public.dairy_support_ticket_attachments;
CREATE POLICY service_role_dairy_support_ticket_attachments ON public.dairy_support_ticket_attachments
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_dairy_support_ticket_attachments ON public.dairy_support_ticket_attachments;
CREATE TRIGGER set_timestamp_dairy_support_ticket_attachments
    BEFORE UPDATE ON public.dairy_support_ticket_attachments
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

CREATE OR REPLACE FUNCTION public.fn_guard_support_attachment_retention()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'SUPPORT_ATTACHMENT_DELETE_FORBIDDEN: Ticket attachment metadata is immutable for audit retention.'
            USING ERRCODE = '22000';
    END IF;
    IF NEW.organization_id <> OLD.organization_id
       OR NEW.ticket_id <> OLD.ticket_id
       OR NEW.storage_key <> OLD.storage_key
       OR NEW.checksum_sha256 <> OLD.checksum_sha256 THEN
        RAISE EXCEPTION 'IMMUTABLE_ATTACHMENT_METADATA: Storage key, checksum, and ticket binding cannot change.'
            USING ERRCODE = '22000';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_support_attachment_retention ON public.dairy_support_ticket_attachments;
CREATE TRIGGER trg_guard_support_attachment_retention
    BEFORE UPDATE OR DELETE ON public.dairy_support_ticket_attachments
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_support_attachment_retention();

-- ==============================================================================
-- 6. SLA BREACH HISTORY & DEDUPLICATED NOTIFICATION LOG
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.dairy_support_sla_breach_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    ticket_id UUID NOT NULL,
    breach_type VARCHAR(40) NOT NULL,
    due_at TIMESTAMPTZ NOT NULL,
    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    elapsed_active_minutes INT NOT NULL DEFAULT 0,
    paused_seconds BIGINT NOT NULL DEFAULT 0,
    resolved_at TIMESTAMPTZ,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_sla_breach_type CHECK (
        breach_type IN ('RESPONSE_WARNING', 'RESPONSE_BREACHED', 'RESOLUTION_WARNING', 'RESOLUTION_BREACHED', 'AUTO_ESCALATED')
    ),
    CONSTRAINT uq_sla_breach_org_ticket_type UNIQUE (organization_id, ticket_id, breach_type),
    CONSTRAINT fk_sla_breach_org_ticket
        FOREIGN KEY (organization_id, ticket_id) REFERENCES public.dairy_support_tickets(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_sla_breach_org_detected
    ON public.dairy_support_sla_breach_events (organization_id, breach_type, detected_at DESC);

ALTER TABLE public.dairy_support_sla_breach_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_sla_breach_events ON public.dairy_support_sla_breach_events;
CREATE POLICY tenant_session_dairy_support_sla_breach_events ON public.dairy_support_sla_breach_events
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_support_sla_breach_events ON public.dairy_support_sla_breach_events;
CREATE POLICY service_role_dairy_support_sla_breach_events ON public.dairy_support_sla_breach_events
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE TABLE IF NOT EXISTS public.dairy_support_notifications_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    ticket_id UUID NOT NULL,
    event_type VARCHAR(40) NOT NULL,
    dedupe_key VARCHAR(200) NOT NULL,
    recipient_actor_type VARCHAR(20) NOT NULL,
    recipient_user_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    recipient_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT,
    title VARCHAR(200) NOT NULL,
    body_preview TEXT NOT NULL,
    delivery_status VARCHAR(30) NOT NULL DEFAULT 'DELIVERED',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_support_notif_event CHECK (
        event_type IN (
            'TICKET_CREATED',
            'PUBLIC_REPLY',
            'ASSIGNED',
            'ESCALATED',
            'RESOLVED',
            'REOPENED',
            'CLOSED',
            'SLA_BREACH_WARNING',
            'SLA_BREACHED'
        )
    ),
    CONSTRAINT chk_support_notif_recipient CHECK (
        recipient_actor_type IN ('FARMER', 'DAIRY_STAFF', 'PLATFORM_SUPPORT')
    ),
    CONSTRAINT chk_support_notif_status CHECK (
        delivery_status IN ('DELIVERED', 'SUPPRESSED_DUPLICATE', 'SKIPPED_PRIVACY')
    ),
    CONSTRAINT uq_support_notif_org_dedupe UNIQUE (organization_id, dedupe_key),
    CONSTRAINT fk_support_notif_org_ticket
        FOREIGN KEY (organization_id, ticket_id) REFERENCES public.dairy_support_tickets(organization_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_support_notif_recipient_user
    ON public.dairy_support_notifications_log (organization_id, recipient_user_id, is_read, created_at DESC)
    WHERE recipient_user_id IS NOT NULL;

ALTER TABLE public.dairy_support_notifications_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_notifications_log ON public.dairy_support_notifications_log;
CREATE POLICY tenant_session_dairy_support_notifications_log ON public.dairy_support_notifications_log
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_support_notifications_log ON public.dairy_support_notifications_log;
CREATE POLICY service_role_dairy_support_notifications_log ON public.dairy_support_notifications_log
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Extend customer_notifications check constraint to include helpdesk event types
ALTER TABLE public.customer_notifications DROP CONSTRAINT IF EXISTS chk_notification_type;
ALTER TABLE public.customer_notifications ADD CONSTRAINT chk_notification_type CHECK (
    notification_type IN (
        'MILK_COLLECTION',
        'BILL_GENERATED',
        'BILL_FINALIZED',
        'PAYMENT_DISBURSED',
        'PAYMENT_RECEIVED',
        'FEED_PURCHASE',
        'FEED_RETURN',
        'ADVANCE_APPROVED',
        'RATE_REVISED',
        'GENERAL_ANNOUNCEMENT',
        'SUPPORT_TICKET_CREATED',
        'SUPPORT_TICKET_REPLY',
        'SUPPORT_TICKET_ASSIGNED',
        'SUPPORT_TICKET_ESCALATED',
        'SUPPORT_TICKET_RESOLVED',
        'SUPPORT_TICKET_REOPENED',
        'SUPPORT_TICKET_CLOSED',
        'SUPPORT_TICKET_SLA_BREACH'
    )
);

-- ==============================================================================
-- 7. KNOWLEDGE BASE HARDENING & SLA REPORT VIEW
-- ==============================================================================
ALTER TABLE public.dairy_kb_articles ADD COLUMN IF NOT EXISTS subcategory VARCHAR(80);
ALTER TABLE public.dairy_kb_articles ADD COLUMN IF NOT EXISTS is_platform_managed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.dairy_kb_articles ADD COLUMN IF NOT EXISTS helpful_count INT NOT NULL DEFAULT 0;

DROP POLICY IF EXISTS service_role_dairy_kb_articles ON public.dairy_kb_articles;
CREATE POLICY service_role_dairy_kb_articles ON public.dairy_kb_articles
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_dairy_kb_articles ON public.dairy_kb_articles;
CREATE TRIGGER set_timestamp_dairy_kb_articles
    BEFORE UPDATE ON public.dairy_kb_articles
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

CREATE OR REPLACE VIEW public.v_dairy_support_sla_report
WITH (security_invoker = true) AS
SELECT
    t.organization_id,
    t.center_id,
    t.category,
    t.priority,
    t.status,
    COUNT(*)::int AS ticket_count,
    COALESCE(SUM(CASE WHEN t.sla_breached_flag THEN 1 ELSE 0 END), 0)::int AS breached_count,
    AVG(
        CASE WHEN t.first_responded_at IS NOT NULL
             THEN GREATEST(0, EXTRACT(EPOCH FROM (t.first_responded_at - t.created_at)) / 60.0)
             ELSE NULL
        END
    ) AS avg_first_response_minutes,
    AVG(
        CASE WHEN t.resolved_at IS NOT NULL
             THEN GREATEST(0, (EXTRACT(EPOCH FROM (t.resolved_at - t.created_at)) - t.sla_total_paused_seconds) / 60.0)
             ELSE NULL
        END
    ) AS avg_resolution_minutes
FROM public.dairy_support_tickets t
GROUP BY t.organization_id, t.center_id, t.category, t.priority, t.status;
