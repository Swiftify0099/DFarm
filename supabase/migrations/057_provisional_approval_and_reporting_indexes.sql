-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 057: PROVISIONAL APPROVAL WORKFLOW & PARTICIPATION REPORTING INDEXES
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Additive migration supporting non-auto-approved provisional registrations,
-- encrypted offline beneficiary bank persistence, and fast delivered vs not-delivered reporting.

ALTER TABLE customer_offline_reconciliations
    ADD COLUMN IF NOT EXISTS approval_status VARCHAR(30);

ALTER TABLE customer_offline_reconciliations
    ADD COLUMN IF NOT EXISTS bank_payload_encrypted BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE customer_offline_reconciliations
    ADD COLUMN IF NOT EXISTS face_template_enrolled BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE customer_offline_reconciliations
    ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE customer_offline_reconciliations
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE customer_offline_reconciliations DROP CONSTRAINT IF EXISTS chk_offline_recon_status;
ALTER TABLE customer_offline_reconciliations ADD CONSTRAINT chk_offline_recon_status CHECK (
    reconciliation_status IN (
        'PENDING_SERVER_RECONCILIATION',
        'PENDING_APPROVAL',
        'RECONCILED_EXISTING',
        'CREATED_NEW',
        'APPROVED',
        'REJECTED',
        'CONFLICT_REVIEW_REQUIRED'
    )
);

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS provisional_client_uuid UUID;

CREATE INDEX IF NOT EXISTS idx_customers_provisional_uuid
    ON customers (organization_id, provisional_client_uuid)
    WHERE provisional_client_uuid IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_milk_collections_participation
    ON milk_collections (organization_id, center_id, business_date, shift_type, transaction_status, customer_id);

CREATE INDEX IF NOT EXISTS idx_customers_org_approved_active
    ON customers (organization_id, registration_status, status, is_deleted)
    WHERE is_deleted = FALSE;
