-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 063: RETAIL MILK SALES, BULK PLANT DISPATCH & DAIRY CASH/BANK BOOK
-- ==============================================================================
-- Target: TENANT_OPERATIONAL

-- 1. General Dairy Cash & Bank Book (Unified Operational Treasury Register)
CREATE TABLE IF NOT EXISTS dairy_cash_bank_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID REFERENCES dairy_centers(id) ON DELETE SET NULL,
    entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
    entry_type VARCHAR(50) NOT NULL,
    payment_channel VARCHAR(30) NOT NULL,
    direction VARCHAR(10) NOT NULL,
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0.00),
    reference_entity VARCHAR(50),
    reference_id UUID,
    payment_reference VARCHAR(120),
    counterparty_name VARCHAR(150),
    description TEXT NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dairy_cash_dir CHECK (direction IN ('INFLOW', 'OUTFLOW')),
    CONSTRAINT chk_dairy_cash_channel CHECK (payment_channel IN ('CASH', 'ONLINE', 'BANK_TRANSFER', 'UPI', 'CHEQUE')),
    CONSTRAINT uq_dairy_cash_org_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_dairy_cash_org_date
    ON dairy_cash_bank_entries (organization_id, entry_date DESC, occurred_at DESC);

ALTER TABLE dairy_cash_bank_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_cash_bank_entries ON dairy_cash_bank_entries;
CREATE POLICY tenant_session_dairy_cash_bank_entries ON dairy_cash_bank_entries
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 2. Retail Milk Sales (POS: Cash, Online, Bank, Credit Ledger)
CREATE TABLE IF NOT EXISTS retail_milk_sales (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_code VARCHAR(64) NOT NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    buyer_name VARCHAR(150) NOT NULL DEFAULT 'Walk-in Customer',
    buyer_phone VARCHAR(25),
    milk_category VARCHAR(20) NOT NULL,
    quantity_liters NUMERIC(10,3) NOT NULL CHECK (quantity_liters > 0.000),
    returned_quantity_liters NUMERIC(10,3) NOT NULL DEFAULT 0.000 CHECK (returned_quantity_liters >= 0.000),
    fat_percentage NUMERIC(5,2),
    snf_percentage NUMERIC(5,2),
    clr_density NUMERIC(6,2),
    rate_per_liter NUMERIC(10,2) NOT NULL CHECK (rate_per_liter > 0.00),
    gross_amount NUMERIC(12,2) NOT NULL CHECK (gross_amount > 0.00),
    returned_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (returned_amount >= 0.00),
    net_amount NUMERIC(12,2) NOT NULL CHECK (net_amount >= 0.00),
    payment_mode VARCHAR(30) NOT NULL DEFAULT 'CASH',
    payment_status VARCHAR(30) NOT NULL DEFAULT 'PAID',
    payment_reference VARCHAR(120),
    business_date DATE NOT NULL DEFAULT CURRENT_DATE,
    shift_type VARCHAR(20) NOT NULL DEFAULT 'MORNING',
    ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL,
    cash_ledger_entry_id UUID REFERENCES dairy_cash_bank_entries(id) ON DELETE SET NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'COMPLETED',
    idempotency_key VARCHAR(128) NOT NULL,
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_retail_milk_cat CHECK (milk_category IN ('COW', 'BUFFALO')),
    CONSTRAINT chk_retail_pay_mode CHECK (payment_mode IN ('CASH', 'ONLINE', 'BANK_TRANSFER', 'CREDIT_LEDGER')),
    CONSTRAINT chk_retail_pay_status CHECK (payment_status IN ('PAID', 'CREDIT_DUE', 'PARTIALLY_PAID', 'RETURNED', 'VOIDED')),
    CONSTRAINT chk_retail_shift CHECK (shift_type IN ('MORNING', 'EVENING')),
    CONSTRAINT chk_retail_status CHECK (status IN ('COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'CANCELLED')),
    CONSTRAINT uq_retail_sale_org_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_retail_sales_org_date
    ON retail_milk_sales (organization_id, business_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_retail_sales_customer
    ON retail_milk_sales (customer_id, business_date DESC);

ALTER TABLE retail_milk_sales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_retail_milk_sales ON retail_milk_sales;
CREATE POLICY tenant_session_retail_milk_sales ON retail_milk_sales
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 3. Retail Milk Sale Returns / Corrections
CREATE TABLE IF NOT EXISTS retail_milk_sale_returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id UUID NOT NULL REFERENCES retail_milk_sales(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    return_quantity_liters NUMERIC(10,3) NOT NULL CHECK (return_quantity_liters > 0.000),
    refund_amount NUMERIC(12,2) NOT NULL CHECK (refund_amount > 0.00),
    refund_mode VARCHAR(30) NOT NULL DEFAULT 'CASH',
    reason TEXT NOT NULL,
    ledger_transaction_id UUID REFERENCES ledger_transactions(id) ON DELETE SET NULL,
    cash_ledger_entry_id UUID REFERENCES dairy_cash_bank_entries(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_retail_refund_mode CHECK (refund_mode IN ('CASH', 'ONLINE', 'BANK_TRANSFER', 'LEDGER_CREDIT')),
    CONSTRAINT uq_retail_return_org_idem UNIQUE (organization_id, idempotency_key)
);

ALTER TABLE retail_milk_sale_returns ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_retail_milk_sale_returns ON retail_milk_sale_returns;
CREATE POLICY tenant_session_retail_milk_sale_returns ON retail_milk_sale_returns
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 4. Bulk Milk Buyers (Plants, Milk Unions, Bulk & Institutional Buyers)
CREATE TABLE IF NOT EXISTS bulk_milk_buyers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    buyer_code VARCHAR(40) NOT NULL,
    name VARCHAR(150) NOT NULL,
    buyer_type VARCHAR(30) NOT NULL,
    contact_person VARCHAR(120),
    phone_number VARCHAR(25),
    email VARCHAR(150),
    address TEXT,
    gst_number VARCHAR(30),
    default_cow_rate NUMERIC(10,2),
    default_buffalo_rate NUMERIC(10,2),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bulk_buyer_type CHECK (buyer_type IN ('MILK_PLANT', 'MILK_UNION', 'BULK_BUYER', 'INSTITUTIONAL')),
    CONSTRAINT uq_bulk_buyer_org_code UNIQUE (organization_id, buyer_code)
);

ALTER TABLE bulk_milk_buyers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_bulk_milk_buyers ON bulk_milk_buyers;
CREATE POLICY tenant_session_bulk_milk_buyers ON bulk_milk_buyers
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 5. Bulk Milk Dispatches (Tanker Challans, Acceptance, Shortages, Invoicing)
CREATE TABLE IF NOT EXISTS bulk_milk_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    challan_number VARCHAR(64) NOT NULL,
    invoice_number VARCHAR(64),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES dairy_centers(id) ON DELETE RESTRICT,
    buyer_id UUID NOT NULL REFERENCES bulk_milk_buyers(id) ON DELETE RESTRICT,
    dispatch_date DATE NOT NULL DEFAULT CURRENT_DATE,
    dispatch_time VARCHAR(20) NOT NULL DEFAULT '08:00',
    shift_type VARCHAR(20),
    milk_category VARCHAR(20) NOT NULL DEFAULT 'MIXED',
    dispatched_quantity_liters NUMERIC(12,3) NOT NULL CHECK (dispatched_quantity_liters > 0.000),
    accepted_quantity_liters NUMERIC(12,3),
    rejected_quantity_liters NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    shortage_liters NUMERIC(12,3) NOT NULL DEFAULT 0.000,
    fat_percentage NUMERIC(5,2),
    snf_percentage NUMERIC(5,2),
    clr_density NUMERIC(6,2),
    accepted_fat_percentage NUMERIC(5,2),
    accepted_snf_percentage NUMERIC(5,2),
    rate_per_liter NUMERIC(10,2) NOT NULL CHECK (rate_per_liter > 0.00),
    gross_dispatch_value NUMERIC(14,2) NOT NULL,
    accepted_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    deduction_adjustment_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    net_receivable_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    settled_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
    source_procurement_liters NUMERIC(12,3),
    tanker_number VARCHAR(60),
    driver_name VARCHAR(120),
    driver_phone VARCHAR(25),
    seal_number VARCHAR(60),
    status VARCHAR(30) NOT NULL DEFAULT 'DISPATCHED',
    payment_status VARCHAR(30) NOT NULL DEFAULT 'UNPAID',
    rejection_notes TEXT,
    notes TEXT,
    idempotency_key VARCHAR(128) NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    received_by UUID REFERENCES users(id) ON DELETE SET NULL,
    received_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bulk_disp_cat CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED')),
    CONSTRAINT chk_bulk_disp_status CHECK (status IN ('DISPATCHED', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'REJECTED', 'SETTLED', 'CANCELLED')),
    CONSTRAINT chk_bulk_disp_pay CHECK (payment_status IN ('UNPAID', 'PARTIALLY_PAID', 'SETTLED')),
    CONSTRAINT uq_bulk_disp_org_idem UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_bulk_disp_org_date
    ON bulk_milk_dispatches (organization_id, dispatch_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bulk_disp_buyer
    ON bulk_milk_dispatches (buyer_id, dispatch_date DESC);

ALTER TABLE bulk_milk_dispatches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_bulk_milk_dispatches ON bulk_milk_dispatches;
CREATE POLICY tenant_session_bulk_milk_dispatches ON bulk_milk_dispatches
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- 6. Bulk Dispatch Settlements (Plant/Buyer Payments Received)
CREATE TABLE IF NOT EXISTS bulk_dispatch_settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispatch_id UUID NOT NULL REFERENCES bulk_milk_dispatches(id) ON DELETE RESTRICT,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    buyer_id UUID NOT NULL REFERENCES bulk_milk_buyers(id) ON DELETE RESTRICT,
    amount NUMERIC(14,2) NOT NULL CHECK (amount > 0.00),
    payment_channel VARCHAR(30) NOT NULL,
    payment_reference VARCHAR(120) NOT NULL,
    settlement_date DATE NOT NULL DEFAULT CURRENT_DATE,
    cash_ledger_entry_id UUID REFERENCES dairy_cash_bank_entries(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(128) NOT NULL,
    notes TEXT,
    recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_bulk_settle_channel CHECK (payment_channel IN ('CASH', 'ONLINE', 'BANK_TRANSFER', 'CHEQUE', 'UPI')),
    CONSTRAINT uq_bulk_settle_org_idem UNIQUE (organization_id, idempotency_key)
);

ALTER TABLE bulk_dispatch_settlements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_bulk_dispatch_settlements ON bulk_dispatch_settlements;
CREATE POLICY tenant_session_bulk_dispatch_settlements ON bulk_dispatch_settlements
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
