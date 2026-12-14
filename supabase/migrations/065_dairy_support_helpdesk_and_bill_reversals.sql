-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 065: DAIRY SUPPORT HELPDESK, SLA, FAQ & BILL CANCELLATION TRAIL
-- ==============================================================================
-- Target: TENANT_OPERATIONAL

-- 1. Non-destructive Bill Cancellation/Reversal Audit Columns, Cycle Types & Bonus Line Item Support
ALTER TABLE monthly_bills ADD COLUMN IF NOT EXISTS bonus_credits_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE monthly_bills ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE monthly_bills ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE monthly_bills ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE monthly_bills ADD COLUMN IF NOT EXISTS reversal_ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL;

ALTER TABLE billing_periods DROP CONSTRAINT IF EXISTS chk_billing_cycle_type;
ALTER TABLE billing_periods ADD CONSTRAINT chk_billing_cycle_type CHECK (
    cycle_type IN ('DAILY', 'CALENDAR_MONTH', 'TEN_DAY', 'FIFTEEN_DAY', 'CUSTOM_PERIOD')
);

ALTER TABLE monthly_bills DROP CONSTRAINT IF EXISTS uq_customer_bill_per_period;

-- 2. Dairy Support SLA Configuration (Tenant-scoped, isolated from platform support sessions)
CREATE TABLE IF NOT EXISTS dairy_support_sla_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    priority VARCHAR(20) NOT NULL,
    first_response_minutes INT NOT NULL CHECK (first_response_minutes > 0),
    resolution_minutes INT NOT NULL CHECK (resolution_minutes > 0),
    escalation_minutes INT NOT NULL CHECK (escalation_minutes > 0),
    updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_sla_priority CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT uq_dairy_sla_org_prio UNIQUE (organization_id, priority)
);

ALTER TABLE dairy_support_sla_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_sla_configs ON dairy_support_sla_configs;
CREATE POLICY tenant_session_dairy_support_sla_configs ON dairy_support_sla_configs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 3. Dairy Support Helpdesk Tickets
CREATE TABLE IF NOT EXISTS dairy_support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_number VARCHAR(60) NOT NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    requester_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    requester_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    requester_actor_type VARCHAR(20) NOT NULL DEFAULT 'STAFF',
    requester_name VARCHAR(150) NOT NULL,
    category VARCHAR(40) NOT NULL,
    priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    subject VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    attachment_names JSONB NOT NULL DEFAULT '[]'::jsonb,
    assigned_to_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    assigned_to_name VARCHAR(150),
    escalation_level INT NOT NULL DEFAULT 0,
    escalated_at TIMESTAMPTZ,
    sla_response_due_at TIMESTAMPTZ,
    sla_resolution_due_at TIMESTAMPTZ,
    first_responded_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_ticket_actor CHECK (requester_actor_type IN ('STAFF', 'FARMER')),
    CONSTRAINT chk_ticket_cat CHECK (
        category IN (
            'COLLECTION_HARDWARE', 'BILLING_PAYMENTS', 'ADVANCES_LEDGER',
            'FEED_INVENTORY', 'ACCOUNT_ACCESS', 'SYNC_OFFLINE', 'GENERAL'
        )
    ),
    CONSTRAINT chk_ticket_prio CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT chk_ticket_status CHECK (
        status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'ESCALATED', 'RESOLVED', 'CLOSED')
    ),
    CONSTRAINT uq_dairy_ticket_org_num UNIQUE (organization_id, ticket_number)
);

CREATE INDEX IF NOT EXISTS idx_dairy_tickets_org_status
    ON dairy_support_tickets (organization_id, status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dairy_tickets_cust
    ON dairy_support_tickets (requester_customer_id, created_at DESC);

ALTER TABLE dairy_support_tickets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_tickets ON dairy_support_tickets;
CREATE POLICY tenant_session_dairy_support_tickets ON dairy_support_tickets
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 4. Support Ticket Replies & Escalation Activity
CREATE TABLE IF NOT EXISTS dairy_support_ticket_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES dairy_support_tickets(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    author_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    author_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    author_name VARCHAR(150) NOT NULL,
    author_role VARCHAR(40) NOT NULL,
    message TEXT NOT NULL,
    is_internal_note BOOLEAN NOT NULL DEFAULT FALSE,
    attachment_names JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_comments_ticket
    ON dairy_support_ticket_comments (ticket_id, created_at ASC);

ALTER TABLE dairy_support_ticket_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_support_ticket_comments ON dairy_support_ticket_comments;
CREATE POLICY tenant_session_dairy_support_ticket_comments ON dairy_support_ticket_comments
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 5. Knowledge Base / FAQ Articles
CREATE TABLE IF NOT EXISTS dairy_kb_articles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    category VARCHAR(40) NOT NULL,
    title VARCHAR(200) NOT NULL,
    title_mr VARCHAR(200),
    body TEXT NOT NULL,
    body_mr TEXT,
    tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE dairy_kb_articles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_kb_articles ON dairy_kb_articles;
CREATE POLICY tenant_session_dairy_kb_articles ON dairy_kb_articles
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
