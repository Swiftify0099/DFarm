-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 054: OFFLINE CUSTOMER RECONCILIATION, DAIRY DEBIT RFID & MILK SALES
-- ==============================================================================
-- Target: TENANT_OPERATIONAL

-- 1. Idempotent Provisional Offline Customer Registration & Conflict Reconciliation
CREATE TABLE IF NOT EXISTS customer_offline_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    provisional_client_uuid UUID NOT NULL,
    resolved_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    reconciliation_status VARCHAR(40) NOT NULL DEFAULT 'PENDING_SERVER_RECONCILIATION',
    normalized_mobile_number VARCHAR(20),
    conflict_reason TEXT,
    submitted_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    idempotency_key VARCHAR(128) NOT NULL,
    device_id VARCHAR(120),
    operator_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reconciled_at TIMESTAMPTZ,
    CONSTRAINT chk_offline_recon_status CHECK (
        reconciliation_status IN (
            'PENDING_SERVER_RECONCILIATION',
            'RECONCILED_EXISTING',
            'CREATED_NEW',
            'CONFLICT_REVIEW_REQUIRED'
        )
    ),
    CONSTRAINT uq_offline_recon_provisional_uuid UNIQUE (organization_id, provisional_client_uuid),
    CONSTRAINT uq_offline_recon_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_offline_recon_org_status
    ON customer_offline_reconciliations (organization_id, reconciliation_status, created_at DESC);

-- 2. Distinct RFID Card Classification: FARMER_MILK_INTAKE vs DAIRY_MILK_DEBIT
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS card_purpose VARCHAR(40) NOT NULL DEFAULT 'FARMER_MILK_INTAKE';
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS assigned_center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL;
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS issued_label VARCHAR(120);
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS holder_name VARCHAR(150);
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS linked_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS max_daily_liters NUMERIC(10, 2);
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS issued_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS issued_at TIMESTAMPTZ;
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS revoked_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;
ALTER TABLE rfid_cards ADD COLUMN IF NOT EXISTS revocation_reason TEXT;

ALTER TABLE rfid_cards DROP CONSTRAINT IF EXISTS chk_rfid_card_purpose;
ALTER TABLE rfid_cards ADD CONSTRAINT chk_rfid_card_purpose CHECK (
    card_purpose IN ('FARMER_MILK_INTAKE', 'DAIRY_MILK_DEBIT')
);

CREATE INDEX IF NOT EXISTS idx_rfid_cards_purpose
    ON rfid_cards (organization_id, card_purpose, status);

-- 3. Immutable RFID Card Lifecycle & Security Audit Logs
CREATE TABLE IF NOT EXISTS rfid_card_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    rfid_card_id UUID REFERENCES rfid_cards(id) ON DELETE SET NULL,
    card_uid VARCHAR(64) NOT NULL,
    card_purpose VARCHAR(40) NOT NULL DEFAULT 'FARMER_MILK_INTAKE',
    action VARCHAR(50) NOT NULL,
    previous_status VARCHAR(30),
    new_status VARCHAR(30),
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rfid_audit_org_created
    ON rfid_card_audit_logs (organization_id, created_at DESC);

-- 4. Separate Dairy Milk Sales Rate Configs (Never mixed with Farmer Procurement Buy Rates)
CREATE TABLE IF NOT EXISTS dairy_sales_rate_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    milk_category VARCHAR(20) NOT NULL,
    rate_per_liter NUMERIC(10, 2) NOT NULL CHECK (rate_per_liter > 0),
    pricing_mode VARCHAR(30) NOT NULL DEFAULT 'FLAT_PER_LITER',
    fat_factor NUMERIC(8, 2) NOT NULL DEFAULT 0.00,
    snf_factor NUMERIC(8, 2) NOT NULL DEFAULT 0.00,
    effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    effective_to TIMESTAMPTZ,
    version_number INTEGER NOT NULL DEFAULT 1,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dairy_sales_milk_cat CHECK (milk_category IN ('COW', 'BUFFALO')),
    CONSTRAINT chk_dairy_sales_pricing_mode CHECK (pricing_mode IN ('FLAT_PER_LITER', 'QUALITY_FORMULA'))
);

CREATE INDEX IF NOT EXISTS idx_dairy_sales_rates_org_cat
    ON dairy_sales_rate_configs (organization_id, milk_category, is_active, effective_from DESC);

-- 5. Dairy Milk Sales / Debit Register (Special DAIRY_MILK_DEBIT RFID Mode)
CREATE TABLE IF NOT EXISTS dairy_milk_sales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_code VARCHAR(64) NOT NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    session_id UUID REFERENCES kiosk_shift_sessions(id) ON DELETE SET NULL,
    rfid_card_id UUID NOT NULL REFERENCES rfid_cards(id) ON DELETE RESTRICT,
    card_uid VARCHAR(64) NOT NULL,
    holder_name VARCHAR(150),
    issued_label VARCHAR(120),
    linked_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    milk_category VARCHAR(20) NOT NULL CHECK (milk_category IN ('COW', 'BUFFALO')),
    quantity_liters NUMERIC(10, 3) NOT NULL CHECK (quantity_liters > 0),
    fat_percentage NUMERIC(5, 2),
    snf_percentage NUMERIC(5, 2),
    clr_density NUMERIC(6, 2),
    applied_rate_per_liter NUMERIC(10, 2) NOT NULL CHECK (applied_rate_per_liter > 0),
    total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount > 0),
    sales_rate_config_id UUID REFERENCES dairy_sales_rate_configs(id) ON DELETE SET NULL,
    business_date DATE NOT NULL,
    shift_type VARCHAR(20) NOT NULL CHECK (shift_type IN ('MORNING', 'EVENING')),
    weight_source VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
    fat_source VARCHAR(20) DEFAULT 'MANUAL',
    snf_source VARCHAR(20) DEFAULT 'MANUAL',
    clr_source VARCHAR(20) DEFAULT 'MANUAL',
    raw_scale_frame TEXT,
    raw_analyzer_frame TEXT,
    device_id VARCHAR(120) NOT NULL DEFAULT 'KIOSK_MAIN',
    operator_id UUID REFERENCES users(id) ON DELETE SET NULL,
    operator_name VARCHAR(150) NOT NULL DEFAULT 'Operator',
    device_captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    server_received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    client_sale_uuid UUID,
    idempotency_key VARCHAR(128) NOT NULL,
    transaction_status VARCHAR(40) NOT NULL DEFAULT 'COMPLETED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dairy_milk_sale_status CHECK (transaction_status IN ('COMPLETED', 'REVERSED')),
    CONSTRAINT uq_dairy_milk_sale_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_dairy_milk_sales_org_date
    ON dairy_milk_sales (organization_id, business_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dairy_milk_sales_card
    ON dairy_milk_sales (rfid_card_id, business_date DESC);

-- 6. Balanced Double-Entry Accounting Journal for Dairy Milk Sales / Debits
CREATE TABLE IF NOT EXISTS dairy_sales_ledger_journals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    dairy_milk_sale_id UUID NOT NULL UNIQUE REFERENCES dairy_milk_sales(id) ON DELETE RESTRICT,
    rfid_card_id UUID NOT NULL REFERENCES rfid_cards(id) ON DELETE RESTRICT,
    card_uid VARCHAR(64) NOT NULL,
    linked_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    direction VARCHAR(20) NOT NULL DEFAULT 'DEBIT',
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    idempotency_key VARCHAR(128) NOT NULL,
    description TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dairy_sale_journal_dir CHECK (direction IN ('DEBIT', 'CREDIT')),
    CONSTRAINT uq_dairy_sales_journal_idem UNIQUE (organization_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS dairy_sales_ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    journal_id UUID NOT NULL REFERENCES dairy_sales_ledger_journals(id) ON DELETE CASCADE,
    account_id UUID NOT NULL,
    account_type VARCHAR(40) NOT NULL,
    entry_type VARCHAR(10) NOT NULL CHECK (entry_type IN ('DEBIT', 'CREDIT')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    CONSTRAINT chk_dairy_sale_entry_acct CHECK (
        account_type IN ('DAIRY_DEBIT_RECEIVABLE', 'MILK_SALES_REVENUE', 'CASH_BANK', 'CUSTOMER_PAYABLE')
    )
);

CREATE INDEX IF NOT EXISTS idx_dairy_sales_entries_journal ON dairy_sales_ledger_entries (journal_id);

-- 7. Extend customer ledger constraints safely for linked buyer DAIRY_MILK_SALE_DEBIT postings
ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_txn_type;
ALTER TABLE ledger_transactions ADD CONSTRAINT chk_ledger_txn_type CHECK (transaction_type IN (
    'MILK_COLLECTION_CREDIT', 'CUSTOMER_INCENTIVE_CREDIT', 'APPROVED_ADJUSTMENT_CREDIT',
    'LEDGER_ADJUSTMENT_CREDIT', 'OPENING_BALANCE_CREDIT', 'ADVANCE_RECOVERY_CREDIT',
    'CUSTOMER_RECEIPT_CREDIT', 'PAYOUT_REVERSAL_CREDIT',
    'CUSTOMER_ADVANCE_DEBIT', 'ADVANCE_DEBIT', 'FEED_PURCHASE_DEBIT',
    'AUTHORIZED_DEDUCTION_DEBIT', 'DEDUCTION_DEBIT', 'PAYOUT_SETTLEMENT_DEBIT',
    'PAYMENT_PAYOUT_DEBIT', 'APPROVED_ADJUSTMENT_DEBIT', 'LEDGER_ADJUSTMENT_DEBIT',
    'COLLECTION_REVERSAL_DEBIT', 'RECEIPT_REVERSAL_DEBIT', 'OPENING_BALANCE_DEBIT',
    'DAIRY_MILK_SALE_DEBIT'
));

ALTER TABLE ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_ref_entity;
ALTER TABLE ledger_transactions ADD CONSTRAINT chk_ledger_ref_entity CHECK (reference_entity IN (
    'MILK_COLLECTION', 'FEED_SALE', 'CUSTOMER_ADVANCE',
    'CUSTOMER_DEDUCTION', 'CUSTOMER_PAYMENT', 'MANUAL_ADJUSTMENT',
    'CUSTOMER_PAYOUT', 'CUSTOMER_RECEIPT', 'PAYMENT_BATCH',
    'ADVANCE_RECOVERY', 'OPENING_BALANCE', 'DAIRY_MILK_SALE'
));

ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS chk_entry_account_type;
ALTER TABLE ledger_entries ADD CONSTRAINT chk_entry_account_type CHECK (account_type IN (
    'CUSTOMER_PAYABLE',
    'MILK_PURCHASE_EXPENSE',
    'FEED_INVENTORY',
    'CASH_BANK',
    'ADVANCE_RECEIVABLE',
    'DEDUCTION_INCOME',
    'INCENTIVE_EXPENSE',
    'OPENING_BALANCE_EQUITY',
    'RECONCILIATION_SUSPENSE',
    'MILK_SALES_REVENUE',
    'DAIRY_DEBIT_RECEIVABLE'
));
