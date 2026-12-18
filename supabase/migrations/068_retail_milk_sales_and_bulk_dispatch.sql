-- ==============================================================================
-- Migration 068: Retail Milk Sales & Bulk Milk Dispatch Hardening (Phase 2A)
-- ==============================================================================
-- Track: TENANT_OPERATIONAL
-- Goals:
--   1. Preserve 001..067 schema & existing RFID /api/v1/sales compatibility while
--      hardening 054 RFID sales tables with composite org FKs and RLS parity.
--   2. Enforce Tier A/B/C monetary precision:
--      - Tier A: NUMERIC(10,2) milk rates
--      - Tier B: NUMERIC(12,2) retail sales, items, payments, returns, ledger
--      - Tier C: NUMERIC(14,2) bulk buyers/dispatches/settlements + widen
--        dairy_cash_bank_entries.amount from NUMERIC(12,2) to NUMERIC(14,2)
--   3. Add retail_milk_sale_items, retail_milk_sale_payments,
--      bulk_milk_buyer_rate_agreements, bulk_dispatch_status_history, and
--      single-source-of-truth balance/outstanding views.
--   4. Enforce strict PostgreSQL invariants for the Bulk Dispatch state machine,
--      quantity conservation (ABS <= 0.001, all >= 0), DISPATCHED zero-receivable
--      & zero-settlement lock, exact settled_amount <= net_receivable_amount,
--      append-only cash/bank & settlement immutability, and concurrency row locks.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. PRE-FLIGHT DATA INTEGRITY & DEPENDENCY VERIFICATION
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_views TEXT;
    v_count BIGINT;
    v_sample TEXT;
BEGIN
    -- A. Fail loudly if manual views depend on columns being altered
    SELECT STRING_AGG(DISTINCT (v.relnamespace::regnamespace::text || '.' || v.relname), ', ')
    INTO v_views
    FROM pg_depend d
    JOIN pg_rewrite rw ON rw.oid = d.objid
    JOIN pg_class v ON v.oid = rw.ev_class
    JOIN pg_class t ON t.oid = d.refobjid
    WHERE v.relkind IN ('v', 'm')
      AND t.relnamespace = 'public'::regnamespace
      AND t.relname IN (
          'dairy_cash_bank_entries',
          'retail_milk_sales',
          'retail_milk_sale_returns',
          'bulk_milk_buyers',
          'bulk_milk_dispatches',
          'bulk_dispatch_settlements'
      );

    IF v_views IS NOT NULL THEN
        RAISE EXCEPTION 'MIGRATION_068_DEPENDENT_VIEW: Cannot widen or alter sales/cash columns while dependent views exist: %', v_views;
    END IF;

    -- B. Verify 054 RFID sales cross-tenant & orphan integrity
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT dms.id
        FROM public.dairy_milk_sales dms
        LEFT JOIN public.dairy_centers dc ON dc.id = dms.center_id
        LEFT JOIN public.rfid_cards rc ON rc.id = dms.rfid_card_id
        LEFT JOIN public.customers c ON c.id = dms.linked_customer_id
        WHERE dc.id IS NULL
           OR rc.id IS NULL
           OR dc.organization_id <> dms.organization_id
           OR rc.organization_id <> dms.organization_id
           OR (dms.linked_customer_id IS NOT NULL AND (c.id IS NULL OR c.organization_id <> dms.organization_id))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_CROSS_TENANT_RFID_SALE: % dairy_milk_sales row(s) have orphan or cross-tenant references (sample IDs: %)', v_count, v_sample;
    END IF;

    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT j.id
        FROM public.dairy_sales_ledger_journals j
        LEFT JOIN public.dairy_centers dc ON dc.id = j.center_id
        LEFT JOIN public.dairy_milk_sales dms ON dms.id = j.dairy_milk_sale_id
        LEFT JOIN public.rfid_cards rc ON rc.id = j.rfid_card_id
        LEFT JOIN public.customers c ON c.id = j.linked_customer_id
        WHERE dc.id IS NULL
           OR dms.id IS NULL
           OR rc.id IS NULL
           OR dc.organization_id <> j.organization_id
           OR dms.organization_id <> j.organization_id
           OR rc.organization_id <> j.organization_id
           OR (j.linked_customer_id IS NOT NULL AND (c.id IS NULL OR c.organization_id <> j.organization_id))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_CROSS_TENANT_RFID_JOURNAL: % dairy_sales_ledger_journals row(s) have orphan or cross-tenant references (sample IDs: %)', v_count, v_sample;
    END IF;

    -- C. Verify 063 retail_milk_sales & returns integrity
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT r.id
        FROM public.retail_milk_sales r
        LEFT JOIN public.dairy_centers dc ON dc.id = r.center_id
        LEFT JOIN public.customers c ON c.id = r.customer_id
        LEFT JOIN public.ledger_transactions lt ON lt.id = r.ledger_transaction_id
        LEFT JOIN public.dairy_cash_bank_entries cb ON cb.id = r.cash_ledger_entry_id
        WHERE dc.id IS NULL
           OR dc.organization_id <> r.organization_id
           OR (r.customer_id IS NOT NULL AND (c.id IS NULL OR c.organization_id <> r.organization_id))
           OR (r.ledger_transaction_id IS NOT NULL AND (lt.id IS NULL OR lt.organization_id <> r.organization_id))
           OR (r.cash_ledger_entry_id IS NOT NULL AND (cb.id IS NULL OR cb.organization_id <> r.organization_id))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_CROSS_TENANT_RETAIL_SALE: % retail_milk_sales row(s) have orphan or cross-tenant references (sample IDs: %)', v_count, v_sample;
    END IF;

    SELECT COUNT(*), STRING_AGG(sale_code, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT sale_code
        FROM public.retail_milk_sales
        GROUP BY organization_id, sale_code
        HAVING COUNT(*) > 1
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_DUPLICATE_RETAIL_CODE: Duplicate retail sale_code values detected within organization (sample: %)', v_sample;
    END IF;

    -- D. Verify 063 bulk buyers, dispatches & settlements integrity
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT d.id
        FROM public.bulk_milk_dispatches d
        LEFT JOIN public.dairy_centers dc ON dc.id = d.center_id
        LEFT JOIN public.bulk_milk_buyers b ON b.id = d.buyer_id
        WHERE dc.id IS NULL
           OR b.id IS NULL
           OR dc.organization_id <> d.organization_id
           OR b.organization_id <> d.organization_id
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_CROSS_TENANT_DISPATCH: % bulk_milk_dispatches row(s) have orphan or cross-tenant references (sample IDs: %)', v_count, v_sample;
    END IF;

    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT s.id
        FROM public.bulk_dispatch_settlements s
        JOIN public.bulk_milk_dispatches d ON d.id = s.dispatch_id
        JOIN public.bulk_milk_buyers b ON b.id = s.buyer_id
        LEFT JOIN public.dairy_cash_bank_entries cb ON cb.id = s.cash_ledger_entry_id
        WHERE d.organization_id <> s.organization_id
           OR b.organization_id <> s.organization_id
           OR d.buyer_id <> s.buyer_id
           OR (s.cash_ledger_entry_id IS NOT NULL AND (cb.id IS NULL OR cb.organization_id <> s.organization_id))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_CROSS_TENANT_SETTLEMENT: % bulk_dispatch_settlements row(s) have cross-tenant or buyer mismatch (sample IDs: %)', v_count, v_sample;
    END IF;

    SELECT COUNT(*), STRING_AGG(challan_number, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT challan_number
        FROM public.bulk_milk_dispatches
        GROUP BY organization_id, challan_number
        HAVING COUNT(*) > 1
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_DUPLICATE_CHALLAN: Duplicate challan_number values detected within organization (sample: %)', v_sample;
    END IF;

    -- E. Fail loudly if any DISPATCHED/DRAFT dispatch already has posted settlements
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT d.id
        FROM public.bulk_milk_dispatches d
        WHERE d.status IN ('DRAFT', 'DISPATCHED')
          AND (
              d.settled_amount > 0.00
              OR EXISTS (
                  SELECT 1 FROM public.bulk_dispatch_settlements s WHERE s.dispatch_id = d.id
              )
          )
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_DISPATCHED_HAS_SETTLEMENT: % non-accepted dispatch(es) already carry settlement entries (sample IDs: %)', v_count, v_sample;
    END IF;

    -- F. Fail loudly if any dispatch breaks quantity conservation or settled > receivable
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT id
        FROM public.bulk_milk_dispatches
        WHERE dispatched_quantity_liters <= 0.000
           OR (accepted_quantity_liters IS NOT NULL AND accepted_quantity_liters < 0.000)
           OR rejected_quantity_liters < 0.000
           OR shortage_liters < 0.000
           OR settled_amount < 0.00
           OR (status NOT IN ('DRAFT', 'DISPATCHED', 'CANCELLED') AND (
                  accepted_quantity_liters IS NULL
                  OR ABS(dispatched_quantity_liters - accepted_quantity_liters - rejected_quantity_liters - shortage_liters) > 0.001
                  OR settled_amount > net_receivable_amount
              ))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_INVALID_BULK_DISPATCH_STATE: % bulk_milk_dispatches row(s) violate quantity conservation or settlement bounds (sample IDs: %)', v_count, v_sample;
    END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. SAFE NORMALIZATION OF PRE-068 UNSETTLED DISPATCHED ROWS & PARENT ORG KEYS
-- ------------------------------------------------------------------------------
UPDATE public.bulk_milk_dispatches
SET accepted_value = 0.00,
    deduction_adjustment_amount = 0.00,
    net_receivable_amount = 0.00,
    payment_status = 'UNPAID',
    updated_at = NOW()
WHERE status = 'DISPATCHED'
  AND accepted_quantity_liters IS NULL
  AND settled_amount = 0.00
  AND (accepted_value <> 0.00 OR net_receivable_amount <> 0.00);

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_dairy_centers_org_id') THEN
        ALTER TABLE public.dairy_centers ADD CONSTRAINT uq_dairy_centers_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_customers_org_id') THEN
        ALTER TABLE public.customers ADD CONSTRAINT uq_customers_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_ledger_transactions_org_id') THEN
        ALTER TABLE public.ledger_transactions ADD CONSTRAINT uq_ledger_transactions_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_dairy_cash_bank_entries_org_id') THEN
        ALTER TABLE public.dairy_cash_bank_entries ADD CONSTRAINT uq_dairy_cash_bank_entries_org_id UNIQUE (organization_id, id);
    END IF;
END $$;

ALTER TABLE public.rfid_cards DROP CONSTRAINT IF EXISTS uq_rfid_cards_org_id;
ALTER TABLE public.rfid_cards ADD CONSTRAINT uq_rfid_cards_org_id UNIQUE (organization_id, id);

ALTER TABLE public.dairy_milk_sales DROP CONSTRAINT IF EXISTS uq_dairy_milk_sales_org_id;
ALTER TABLE public.dairy_milk_sales ADD CONSTRAINT uq_dairy_milk_sales_org_id UNIQUE (organization_id, id);

ALTER TABLE public.dairy_sales_ledger_journals DROP CONSTRAINT IF EXISTS uq_dairy_sales_ledger_journals_org_id;
ALTER TABLE public.dairy_sales_ledger_journals ADD CONSTRAINT uq_dairy_sales_ledger_journals_org_id UNIQUE (organization_id, id);

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS uq_retail_milk_sales_org_id;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT uq_retail_milk_sales_org_id UNIQUE (organization_id, id);

ALTER TABLE public.bulk_milk_buyers DROP CONSTRAINT IF EXISTS uq_bulk_milk_buyers_org_id;
ALTER TABLE public.bulk_milk_buyers ADD CONSTRAINT uq_bulk_milk_buyers_org_id UNIQUE (organization_id, id);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS uq_bulk_milk_dispatches_org_id;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT uq_bulk_milk_dispatches_org_id UNIQUE (organization_id, id);

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS uq_bulk_dispatch_settlements_org_id;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT uq_bulk_dispatch_settlements_org_id UNIQUE (organization_id, id);

-- ------------------------------------------------------------------------------
-- 3. EXTEND 054 RFID SALES & RATE TABLES WITH TENANT ISOLATION & RLS PARITY
-- ------------------------------------------------------------------------------
ALTER TABLE public.dairy_sales_rate_configs DROP CONSTRAINT IF EXISTS chk_dairy_sales_milk_cat;
ALTER TABLE public.dairy_sales_rate_configs ADD CONSTRAINT chk_dairy_sales_milk_cat CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED'));

ALTER TABLE public.dairy_sales_ledger_entries ADD COLUMN IF NOT EXISTS organization_id UUID;

UPDATE public.dairy_sales_ledger_entries e
SET organization_id = j.organization_id
FROM public.dairy_sales_ledger_journals j
WHERE j.id = e.journal_id
  AND e.organization_id IS NULL;

DO $$
DECLARE
    v_orphans BIGINT;
BEGIN
    SELECT COUNT(*) INTO v_orphans FROM public.dairy_sales_ledger_entries WHERE organization_id IS NULL;
    IF v_orphans > 0 THEN
        RAISE EXCEPTION 'MIGRATION_068_ORPHAN_RFID_LEDGER_ENTRY: % dairy_sales_ledger_entries row(s) lack parent journal organization_id', v_orphans;
    END IF;
END $$;

ALTER TABLE public.dairy_sales_ledger_entries ALTER COLUMN organization_id SET NOT NULL;

ALTER TABLE public.dairy_sales_ledger_entries DROP CONSTRAINT IF EXISTS fk_dsle_org;
ALTER TABLE public.dairy_sales_ledger_entries ADD CONSTRAINT fk_dsle_org FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_sales_ledger_entries DROP CONSTRAINT IF EXISTS fk_dsle_org_journal;
ALTER TABLE public.dairy_sales_ledger_entries ADD CONSTRAINT fk_dsle_org_journal FOREIGN KEY (organization_id, journal_id) REFERENCES public.dairy_sales_ledger_journals(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_milk_sales DROP CONSTRAINT IF EXISTS fk_dms_org_center;
ALTER TABLE public.dairy_milk_sales ADD CONSTRAINT fk_dms_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_milk_sales DROP CONSTRAINT IF EXISTS fk_dms_org_card;
ALTER TABLE public.dairy_milk_sales ADD CONSTRAINT fk_dms_org_card FOREIGN KEY (organization_id, rfid_card_id) REFERENCES public.rfid_cards(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_milk_sales DROP CONSTRAINT IF EXISTS fk_dms_org_customer;
ALTER TABLE public.dairy_milk_sales ADD CONSTRAINT fk_dms_org_customer FOREIGN KEY (organization_id, linked_customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_sales_ledger_journals DROP CONSTRAINT IF EXISTS fk_dslj_org_center;
ALTER TABLE public.dairy_sales_ledger_journals ADD CONSTRAINT fk_dslj_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_sales_ledger_journals DROP CONSTRAINT IF EXISTS fk_dslj_org_sale;
ALTER TABLE public.dairy_sales_ledger_journals ADD CONSTRAINT fk_dslj_org_sale FOREIGN KEY (organization_id, dairy_milk_sale_id) REFERENCES public.dairy_milk_sales(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_sales_rate_configs DROP CONSTRAINT IF EXISTS fk_dsrc_org_center;
ALTER TABLE public.dairy_sales_rate_configs ADD CONSTRAINT fk_dsrc_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.customer_offline_reconciliations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_customer_offline_reconciliations ON public.customer_offline_reconciliations;
CREATE POLICY tenant_session_customer_offline_reconciliations ON public.customer_offline_reconciliations
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_customer_offline_reconciliations ON public.customer_offline_reconciliations;
CREATE POLICY service_role_customer_offline_reconciliations ON public.customer_offline_reconciliations
    FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.rfid_card_audit_logs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_rfid_card_audit_logs ON public.rfid_card_audit_logs;
CREATE POLICY tenant_session_rfid_card_audit_logs ON public.rfid_card_audit_logs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_rfid_card_audit_logs ON public.rfid_card_audit_logs;
CREATE POLICY service_role_rfid_card_audit_logs ON public.rfid_card_audit_logs
    FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.dairy_sales_rate_configs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_sales_rate_configs ON public.dairy_sales_rate_configs;
CREATE POLICY tenant_session_dairy_sales_rate_configs ON public.dairy_sales_rate_configs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_sales_rate_configs ON public.dairy_sales_rate_configs;
CREATE POLICY service_role_dairy_sales_rate_configs ON public.dairy_sales_rate_configs
    FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.dairy_milk_sales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_milk_sales ON public.dairy_milk_sales;
CREATE POLICY tenant_session_dairy_milk_sales ON public.dairy_milk_sales
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_milk_sales ON public.dairy_milk_sales;
CREATE POLICY service_role_dairy_milk_sales ON public.dairy_milk_sales
    FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.dairy_sales_ledger_journals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_sales_ledger_journals ON public.dairy_sales_ledger_journals;
CREATE POLICY tenant_session_dairy_sales_ledger_journals ON public.dairy_sales_ledger_journals
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_sales_ledger_journals ON public.dairy_sales_ledger_journals;
CREATE POLICY service_role_dairy_sales_ledger_journals ON public.dairy_sales_ledger_journals
    FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.dairy_sales_ledger_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_dairy_sales_ledger_entries ON public.dairy_sales_ledger_entries;
CREATE POLICY tenant_session_dairy_sales_ledger_entries ON public.dairy_sales_ledger_entries
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_dairy_sales_ledger_entries ON public.dairy_sales_ledger_entries;
CREATE POLICY service_role_dairy_sales_ledger_entries ON public.dairy_sales_ledger_entries
    FOR ALL TO service_role USING (true) WITH CHECK (true);

-- ------------------------------------------------------------------------------
-- 4. TIER C TREASURY WIDENING & APPEND-ONLY IMMUTABILITY: dairy_cash_bank_entries
-- ------------------------------------------------------------------------------
ALTER TABLE public.dairy_cash_bank_entries DROP CONSTRAINT IF EXISTS dairy_cash_bank_entries_amount_check;
ALTER TABLE public.dairy_cash_bank_entries DROP CONSTRAINT IF EXISTS chk_dairy_cash_amount_pos;
ALTER TABLE public.dairy_cash_bank_entries ALTER COLUMN amount TYPE NUMERIC(14,2);
ALTER TABLE public.dairy_cash_bank_entries ADD CONSTRAINT chk_dairy_cash_amount_pos CHECK (amount > 0.00);

ALTER TABLE public.dairy_cash_bank_entries ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(64);
ALTER TABLE public.dairy_cash_bank_entries ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'POSTED';
ALTER TABLE public.dairy_cash_bank_entries ADD COLUMN IF NOT EXISTS reversed_entry_id UUID REFERENCES public.dairy_cash_bank_entries(id) ON DELETE RESTRICT;
ALTER TABLE public.dairy_cash_bank_entries ADD COLUMN IF NOT EXISTS reversal_reason TEXT;
ALTER TABLE public.dairy_cash_bank_entries ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.dairy_cash_bank_entries ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ;

ALTER TABLE public.dairy_cash_bank_entries DROP CONSTRAINT IF EXISTS chk_dairy_cash_status;
ALTER TABLE public.dairy_cash_bank_entries ADD CONSTRAINT chk_dairy_cash_status CHECK (status IN ('POSTED', 'REVERSED'));

ALTER TABLE public.dairy_cash_bank_entries DROP CONSTRAINT IF EXISTS fk_dairy_cash_org_center;
ALTER TABLE public.dairy_cash_bank_entries ADD CONSTRAINT fk_dairy_cash_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.dairy_cash_bank_entries DROP CONSTRAINT IF EXISTS fk_dairy_cash_org_rev_entry;
ALTER TABLE public.dairy_cash_bank_entries ADD CONSTRAINT fk_dairy_cash_org_rev_entry FOREIGN KEY (organization_id, reversed_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_dairy_cash_one_reversal_per_entry
    ON public.dairy_cash_bank_entries (reversed_entry_id)
    WHERE reversed_entry_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_dairy_cash_ref
    ON public.dairy_cash_bank_entries (organization_id, reference_entity, reference_id);

DROP POLICY IF EXISTS service_role_dairy_cash_bank_entries ON public.dairy_cash_bank_entries;
CREATE POLICY service_role_dairy_cash_bank_entries ON public.dairy_cash_bank_entries
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_dairy_cash_bank_entries_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'IMMUTABLE_CASH_BANK_ENTRY: Deleting dairy_cash_bank_entries is forbidden; post a compensating reversal entry.';
    END IF;

    IF OLD.status <> 'POSTED' OR NEW.status <> 'REVERSED' THEN
        RAISE EXCEPTION 'IMMUTABLE_CASH_BANK_ENTRY: Posted dairy_cash_bank_entries rows are immutable except POSTED -> REVERSED transitions.';
    END IF;

    IF NEW.id <> OLD.id
       OR NEW.organization_id <> OLD.organization_id
       OR NEW.center_id IS DISTINCT FROM OLD.center_id
       OR NEW.entry_date <> OLD.entry_date
       OR NEW.entry_type <> OLD.entry_type
       OR NEW.payment_channel <> OLD.payment_channel
       OR NEW.direction <> OLD.direction
       OR NEW.amount <> OLD.amount
       OR NEW.reference_entity IS DISTINCT FROM OLD.reference_entity
       OR NEW.reference_id IS DISTINCT FROM OLD.reference_id
       OR NEW.idempotency_key <> OLD.idempotency_key
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'IMMUTABLE_CASH_BANK_ENTRY: Core financial columns on dairy_cash_bank_entries cannot be modified.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_dairy_cash_bank_entries_immutability ON public.dairy_cash_bank_entries;
CREATE TRIGGER trg_guard_dairy_cash_bank_entries_immutability
    BEFORE UPDATE OR DELETE ON public.dairy_cash_bank_entries
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_dairy_cash_bank_entries_immutability();

-- ------------------------------------------------------------------------------
-- 5. EXTEND CUSTOMER LEDGER CONSTRAINTS FOR RETAIL PAYMENTS & CANCELLATIONS
-- ------------------------------------------------------------------------------
ALTER TABLE public.ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_txn_type;
ALTER TABLE public.ledger_transactions ADD CONSTRAINT chk_ledger_txn_type CHECK (
    transaction_type IN (
        'MILK_COLLECTION_CREDIT',
        'CUSTOMER_INCENTIVE_CREDIT',
        'ANNUAL_BONUS_CREDIT',
        'APPROVED_ADJUSTMENT_CREDIT',
        'LEDGER_ADJUSTMENT_CREDIT',
        'OPENING_BALANCE_CREDIT',
        'ADVANCE_RECOVERY_CREDIT',
        'CUSTOMER_RECEIPT_CREDIT',
        'PAYOUT_REVERSAL_CREDIT',
        'FEED_RETURN_CREDIT',
        'FEED_REPAYMENT_CREDIT',
        'RETAIL_MILK_PAYMENT_CREDIT',
        'RETAIL_MILK_RETURN_CREDIT',
        'RETAIL_MILK_SALE_REVERSAL_CREDIT',
        'BILL_REVERSAL_CREDIT',
        'CUSTOMER_ADVANCE_DEBIT',
        'ADVANCE_DEBIT',
        'FEED_PURCHASE_DEBIT',
        'AUTHORIZED_DEDUCTION_DEBIT',
        'DEDUCTION_DEBIT',
        'PAYOUT_SETTLEMENT_DEBIT',
        'PAYMENT_PAYOUT_DEBIT',
        'APPROVED_ADJUSTMENT_DEBIT',
        'LEDGER_ADJUSTMENT_DEBIT',
        'COLLECTION_REVERSAL_DEBIT',
        'RECEIPT_REVERSAL_DEBIT',
        'OPENING_BALANCE_DEBIT',
        'DAIRY_MILK_SALE_DEBIT',
        'RETAIL_MILK_SALE_DEBIT',
        'ANNUAL_BONUS_REVERSAL_DEBIT',
        'BILL_REVERSAL_DEBIT',
        'ADVANCE_RECOVERY_REVERSAL_DEBIT'
    )
);

ALTER TABLE public.ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_ref_entity;
ALTER TABLE public.ledger_transactions ADD CONSTRAINT chk_ledger_ref_entity CHECK (
    reference_entity IN (
        'MILK_COLLECTION',
        'FEED_SALE',
        'FEED_RETURN',
        'FEED_REPAYMENT',
        'CUSTOMER_ADVANCE',
        'CUSTOMER_DEDUCTION',
        'CUSTOMER_PAYMENT',
        'MANUAL_ADJUSTMENT',
        'CUSTOMER_PAYOUT',
        'CUSTOMER_RECEIPT',
        'PAYMENT_BATCH',
        'ADVANCE_RECOVERY',
        'OPENING_BALANCE',
        'CUSTOMER_INCENTIVE',
        'DAIRY_MILK_SALE',
        'RETAIL_MILK_SALE',
        'RETAIL_MILK_PAYMENT',
        'RETAIL_MILK_RETURN',
        'ANNUAL_BONUS',
        'MONTHLY_BILL',
        'BULK_MILK_DISPATCH'
    )
);

-- ------------------------------------------------------------------------------
-- 6. RETAIL MILK SALES, LINE ITEMS, MULTI-MODE PAYMENTS & RETURNS (TIER B)
-- ------------------------------------------------------------------------------
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(64);
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(64);
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE public.retail_milk_sales ADD COLUMN IF NOT EXISTS corrected_from_sale_id UUID REFERENCES public.retail_milk_sales(id) ON DELETE RESTRICT;

UPDATE public.retail_milk_sales
SET invoice_number = COALESCE(invoice_number, sale_code),
    paid_amount = CASE
        WHEN status = 'CANCELLED' OR payment_status = 'VOIDED' OR payment_mode = 'CREDIT_LEDGER' THEN 0.00
        WHEN payment_status = 'PAID' THEN GREATEST(0.00, net_amount)
        WHEN payment_status = 'RETURNED' THEN 0.00
        ELSE LEAST(GREATEST(0.00, net_amount), GREATEST(0.00, paid_amount))
    END,
    receipt_number = CASE
        WHEN receipt_number IS NOT NULL THEN receipt_number
        WHEN payment_status IN ('PAID', 'PARTIALLY_PAID') AND cash_ledger_entry_id IS NOT NULL THEN 'RCP-' || SUBSTRING(id::text FROM 1 FOR 8)
        ELSE NULL
    END;

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS chk_retail_milk_cat;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT chk_retail_milk_cat CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED'));

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS chk_retail_pay_mode;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT chk_retail_pay_mode CHECK (
    payment_mode IN ('CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'CREDIT_LEDGER', 'MIXED')
);

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS chk_retail_amounts_coherent;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT chk_retail_amounts_coherent CHECK (
    gross_amount > 0.00
    AND discount_amount >= 0.00
    AND discount_amount <= gross_amount
    AND returned_amount >= 0.00
    AND net_amount >= 0.00
    AND paid_amount >= 0.00
    AND paid_amount <= net_amount
    AND (status = 'CANCELLED' OR net_amount = gross_amount - discount_amount - returned_amount)
);

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS uq_retail_sales_org_code;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT uq_retail_sales_org_code UNIQUE (organization_id, sale_code);

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS fk_retail_sales_org_center;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT fk_retail_sales_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS fk_retail_sales_org_customer;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT fk_retail_sales_org_customer FOREIGN KEY (organization_id, customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS fk_retail_sales_org_ledger_txn;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT fk_retail_sales_org_ledger_txn FOREIGN KEY (organization_id, ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS fk_retail_sales_org_cash_entry;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT fk_retail_sales_org_cash_entry FOREIGN KEY (organization_id, cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sales DROP CONSTRAINT IF EXISTS fk_retail_sales_org_corrected_from;
ALTER TABLE public.retail_milk_sales ADD CONSTRAINT fk_retail_sales_org_corrected_from FOREIGN KEY (organization_id, corrected_from_sale_id) REFERENCES public.retail_milk_sales(organization_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_retail_sales_org_invoice
    ON public.retail_milk_sales (organization_id, invoice_number)
    WHERE invoice_number IS NOT NULL;

DROP POLICY IF EXISTS service_role_retail_milk_sales ON public.retail_milk_sales;
CREATE POLICY service_role_retail_milk_sales ON public.retail_milk_sales
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_retail_milk_sales ON public.retail_milk_sales;
CREATE TRIGGER set_timestamp_retail_milk_sales
    BEFORE UPDATE ON public.retail_milk_sales
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- Retail Sale Line Items
CREATE TABLE IF NOT EXISTS public.retail_milk_sale_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    sale_id UUID NOT NULL REFERENCES public.retail_milk_sales(id) ON DELETE RESTRICT,
    line_number INT NOT NULL CHECK (line_number > 0),
    milk_category VARCHAR(20) NOT NULL CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED')),
    quantity_liters NUMERIC(10,3) NOT NULL CHECK (quantity_liters > 0.000),
    returned_quantity_liters NUMERIC(10,3) NOT NULL DEFAULT 0.000 CHECK (returned_quantity_liters >= 0.000),
    fat_percentage NUMERIC(5,2),
    snf_percentage NUMERIC(5,2),
    clr_density NUMERIC(6,2),
    rate_per_liter NUMERIC(10,2) NOT NULL CHECK (rate_per_liter > 0.00),
    line_gross_amount NUMERIC(12,2) NOT NULL CHECK (line_gross_amount > 0.00),
    line_discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00 CHECK (line_discount_amount >= 0.00),
    line_net_amount NUMERIC(12,2) NOT NULL CHECK (line_net_amount >= 0.00),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_retail_item_org_id UNIQUE (organization_id, id),
    CONSTRAINT uq_retail_item_sale_line UNIQUE (sale_id, line_number)
);

ALTER TABLE public.retail_milk_sale_items DROP CONSTRAINT IF EXISTS chk_retail_item_bounds;
ALTER TABLE public.retail_milk_sale_items ADD CONSTRAINT chk_retail_item_bounds CHECK (
    returned_quantity_liters <= quantity_liters
    AND line_discount_amount <= line_gross_amount
    AND line_net_amount <= line_gross_amount
);

ALTER TABLE public.retail_milk_sale_items DROP CONSTRAINT IF EXISTS fk_retail_item_org_sale;
ALTER TABLE public.retail_milk_sale_items ADD CONSTRAINT fk_retail_item_org_sale FOREIGN KEY (organization_id, sale_id) REFERENCES public.retail_milk_sales(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_retail_items_org_sale
    ON public.retail_milk_sale_items (organization_id, sale_id);

ALTER TABLE public.retail_milk_sale_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_retail_milk_sale_items ON public.retail_milk_sale_items;
CREATE POLICY tenant_session_retail_milk_sale_items ON public.retail_milk_sale_items
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_retail_milk_sale_items ON public.retail_milk_sale_items;
CREATE POLICY service_role_retail_milk_sale_items ON public.retail_milk_sale_items
    FOR ALL TO service_role USING (true) WITH CHECK (true);

INSERT INTO public.retail_milk_sale_items (
    organization_id, sale_id, line_number, milk_category, quantity_liters,
    returned_quantity_liters, fat_percentage, snf_percentage, clr_density,
    rate_per_liter, line_gross_amount, line_discount_amount, line_net_amount, notes
)
SELECT
    r.organization_id,
    r.id,
    1,
    r.milk_category,
    r.quantity_liters,
    r.returned_quantity_liters,
    r.fat_percentage,
    r.snf_percentage,
    r.clr_density,
    r.rate_per_liter,
    r.gross_amount,
    r.discount_amount,
    r.net_amount,
    r.notes
FROM public.retail_milk_sales r
WHERE NOT EXISTS (
    SELECT 1 FROM public.retail_milk_sale_items i WHERE i.sale_id = r.id
);

-- Retail Sale Payments (Upfront Multi-Mode Allocations & Subsequent Credit Collections)
CREATE TABLE IF NOT EXISTS public.retail_milk_sale_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    center_id UUID NOT NULL REFERENCES public.dairy_centers(id) ON DELETE RESTRICT,
    sale_id UUID NOT NULL REFERENCES public.retail_milk_sales(id) ON DELETE RESTRICT,
    customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT,
    receipt_number VARCHAR(64),
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    payment_mode VARCHAR(30) NOT NULL CHECK (payment_mode IN ('CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE')),
    amount NUMERIC(12,2) NOT NULL CHECK (amount > 0.00),
    payment_reference VARCHAR(120),
    status VARCHAR(20) NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'REVERSED')),
    reversed_payment_id UUID REFERENCES public.retail_milk_sale_payments(id) ON DELETE RESTRICT,
    reversal_reason TEXT,
    reversed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    reversed_at TIMESTAMPTZ,
    cash_ledger_entry_id UUID REFERENCES public.dairy_cash_bank_entries(id) ON DELETE RESTRICT,
    ledger_transaction_id UUID REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT,
    notes TEXT,
    idempotency_key VARCHAR(128) NOT NULL,
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_retail_pay_org_id UNIQUE (organization_id, id),
    CONSTRAINT uq_retail_pay_org_idem UNIQUE (organization_id, idempotency_key)
);

ALTER TABLE public.retail_milk_sale_payments DROP CONSTRAINT IF EXISTS fk_retail_pay_org_sale;
ALTER TABLE public.retail_milk_sale_payments ADD CONSTRAINT fk_retail_pay_org_sale FOREIGN KEY (organization_id, sale_id) REFERENCES public.retail_milk_sales(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_payments DROP CONSTRAINT IF EXISTS fk_retail_pay_org_center;
ALTER TABLE public.retail_milk_sale_payments ADD CONSTRAINT fk_retail_pay_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_payments DROP CONSTRAINT IF EXISTS fk_retail_pay_org_customer;
ALTER TABLE public.retail_milk_sale_payments ADD CONSTRAINT fk_retail_pay_org_customer FOREIGN KEY (organization_id, customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_payments DROP CONSTRAINT IF EXISTS fk_retail_pay_org_cash;
ALTER TABLE public.retail_milk_sale_payments ADD CONSTRAINT fk_retail_pay_org_cash FOREIGN KEY (organization_id, cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_payments DROP CONSTRAINT IF EXISTS fk_retail_pay_org_ledger;
ALTER TABLE public.retail_milk_sale_payments ADD CONSTRAINT fk_retail_pay_org_ledger FOREIGN KEY (organization_id, ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_retail_payments_org_sale
    ON public.retail_milk_sale_payments (organization_id, sale_id, payment_date DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_retail_payments_one_reversal
    ON public.retail_milk_sale_payments (reversed_payment_id)
    WHERE reversed_payment_id IS NOT NULL;

ALTER TABLE public.retail_milk_sale_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_retail_milk_sale_payments ON public.retail_milk_sale_payments;
CREATE POLICY tenant_session_retail_milk_sale_payments ON public.retail_milk_sale_payments
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_retail_milk_sale_payments ON public.retail_milk_sale_payments;
CREATE POLICY service_role_retail_milk_sale_payments ON public.retail_milk_sale_payments
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_retail_sale_payments_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'IMMUTABLE_RETAIL_PAYMENT: Deleting retail_milk_sale_payments is forbidden; use reversal or compensating entry.';
    END IF;

    IF OLD.status <> 'POSTED' OR NEW.status <> 'REVERSED' THEN
        RAISE EXCEPTION 'IMMUTABLE_RETAIL_PAYMENT: Posted retail_milk_sale_payments rows are immutable except POSTED -> REVERSED transitions.';
    END IF;

    IF NEW.id <> OLD.id
       OR NEW.organization_id <> OLD.organization_id
       OR NEW.sale_id <> OLD.sale_id
       OR NEW.center_id <> OLD.center_id
       OR NEW.amount <> OLD.amount
       OR NEW.payment_mode <> OLD.payment_mode
       OR NEW.idempotency_key <> OLD.idempotency_key
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'IMMUTABLE_RETAIL_PAYMENT: Core financial fields on retail_milk_sale_payments cannot be modified.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_retail_sale_payments_immutability ON public.retail_milk_sale_payments;
CREATE TRIGGER trg_guard_retail_sale_payments_immutability
    BEFORE UPDATE OR DELETE ON public.retail_milk_sale_payments
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_retail_sale_payments_immutability();

INSERT INTO public.retail_milk_sale_payments (
    organization_id, center_id, sale_id, customer_id, receipt_number,
    payment_date, payment_mode, amount, payment_reference, status,
    cash_ledger_entry_id, idempotency_key, created_by, created_at
)
SELECT
    r.organization_id,
    r.center_id,
    r.id,
    r.customer_id,
    r.receipt_number,
    r.business_date,
    r.payment_mode,
    r.paid_amount,
    r.payment_reference,
    'POSTED',
    r.cash_ledger_entry_id,
    'MIG068-BACKFILL-' || r.id::text,
    r.created_by,
    r.created_at
FROM public.retail_milk_sales r
WHERE r.paid_amount > 0.00
  AND r.payment_mode IN ('CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE')
  AND NOT EXISTS (
      SELECT 1 FROM public.retail_milk_sale_payments p WHERE p.sale_id = r.id
  );

-- Extend Retail Milk Sale Returns
ALTER TABLE public.retail_milk_sale_returns ADD COLUMN IF NOT EXISTS return_number VARCHAR(64);
ALTER TABLE public.retail_milk_sale_returns ADD COLUMN IF NOT EXISTS sale_item_id UUID REFERENCES public.retail_milk_sale_items(id) ON DELETE RESTRICT;
ALTER TABLE public.retail_milk_sale_returns ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'POSTED';

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS chk_retail_refund_mode;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT chk_retail_refund_mode CHECK (
    refund_mode IN ('CASH', 'ONLINE', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'LEDGER_CREDIT')
);

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS chk_retail_return_status;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT chk_retail_return_status CHECK (status IN ('POSTED', 'REVERSED'));

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS fk_retail_ret_org_sale;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT fk_retail_ret_org_sale FOREIGN KEY (organization_id, sale_id) REFERENCES public.retail_milk_sales(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS fk_retail_ret_org_center;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT fk_retail_ret_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS fk_retail_ret_org_item;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT fk_retail_ret_org_item FOREIGN KEY (organization_id, sale_item_id) REFERENCES public.retail_milk_sale_items(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS fk_retail_ret_org_ledger;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT fk_retail_ret_org_ledger FOREIGN KEY (organization_id, ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.retail_milk_sale_returns DROP CONSTRAINT IF EXISTS fk_retail_ret_org_cash;
ALTER TABLE public.retail_milk_sale_returns ADD CONSTRAINT fk_retail_ret_org_cash FOREIGN KEY (organization_id, cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

DROP POLICY IF EXISTS service_role_retail_milk_sale_returns ON public.retail_milk_sale_returns;
CREATE POLICY service_role_retail_milk_sale_returns ON public.retail_milk_sale_returns
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_retail_sale_returns_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'IMMUTABLE_RETAIL_RETURN: Deleting retail_milk_sale_returns is forbidden.';
    END IF;
    IF OLD.status <> 'POSTED' OR NEW.status <> 'REVERSED' THEN
        RAISE EXCEPTION 'IMMUTABLE_RETAIL_RETURN: Posted retail_milk_sale_returns rows cannot be modified.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_retail_sale_returns_immutability ON public.retail_milk_sale_returns;
CREATE TRIGGER trg_guard_retail_sale_returns_immutability
    BEFORE UPDATE OR DELETE ON public.retail_milk_sale_returns
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_retail_sale_returns_immutability();

-- ------------------------------------------------------------------------------
-- 7. BULK BUYERS & RATE AGREEMENTS
-- ------------------------------------------------------------------------------
ALTER TABLE public.bulk_milk_buyers ADD COLUMN IF NOT EXISTS default_mixed_rate NUMERIC(10,2);
ALTER TABLE public.bulk_milk_buyers ADD COLUMN IF NOT EXISTS credit_limit_amount NUMERIC(14,2);
ALTER TABLE public.bulk_milk_buyers ADD COLUMN IF NOT EXISTS payment_terms_days INT;
ALTER TABLE public.bulk_milk_buyers ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ;
ALTER TABLE public.bulk_milk_buyers ADD COLUMN IF NOT EXISTS deactivated_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.bulk_milk_buyers ADD COLUMN IF NOT EXISTS deactivation_reason TEXT;

ALTER TABLE public.bulk_milk_buyers DROP CONSTRAINT IF EXISTS chk_bulk_buyer_rates_pos;
ALTER TABLE public.bulk_milk_buyers ADD CONSTRAINT chk_bulk_buyer_rates_pos CHECK (
    (default_cow_rate IS NULL OR default_cow_rate > 0.00)
    AND (default_buffalo_rate IS NULL OR default_buffalo_rate > 0.00)
    AND (default_mixed_rate IS NULL OR default_mixed_rate > 0.00)
    AND (credit_limit_amount IS NULL OR credit_limit_amount >= 0.00)
    AND (payment_terms_days IS NULL OR payment_terms_days >= 0)
);

DROP POLICY IF EXISTS service_role_bulk_milk_buyers ON public.bulk_milk_buyers;
CREATE POLICY service_role_bulk_milk_buyers ON public.bulk_milk_buyers
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_bulk_milk_buyers ON public.bulk_milk_buyers;
CREATE TRIGGER set_timestamp_bulk_milk_buyers
    BEFORE UPDATE ON public.bulk_milk_buyers
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

CREATE TABLE IF NOT EXISTS public.bulk_milk_buyer_rate_agreements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    buyer_id UUID NOT NULL REFERENCES public.bulk_milk_buyers(id) ON DELETE RESTRICT,
    milk_category VARCHAR(20) NOT NULL CHECK (milk_category IN ('COW', 'BUFFALO', 'MIXED')),
    agreed_rate_per_liter NUMERIC(10,2) NOT NULL CHECK (agreed_rate_per_liter > 0.00),
    effective_from DATE NOT NULL,
    effective_to DATE,
    agreement_reference VARCHAR(120),
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_buyer_rate_agreement_org_id UNIQUE (organization_id, id)
);

ALTER TABLE public.bulk_milk_buyer_rate_agreements DROP CONSTRAINT IF EXISTS chk_buyer_rate_dates;
ALTER TABLE public.bulk_milk_buyer_rate_agreements ADD CONSTRAINT chk_buyer_rate_dates CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE public.bulk_milk_buyer_rate_agreements DROP CONSTRAINT IF EXISTS fk_buyer_rate_org_buyer;
ALTER TABLE public.bulk_milk_buyer_rate_agreements ADD CONSTRAINT fk_buyer_rate_org_buyer FOREIGN KEY (organization_id, buyer_id) REFERENCES public.bulk_milk_buyers(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_buyer_rate_lookup
    ON public.bulk_milk_buyer_rate_agreements (organization_id, buyer_id, milk_category, is_active, effective_from DESC);

ALTER TABLE public.bulk_milk_buyer_rate_agreements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_bulk_milk_buyer_rate_agreements ON public.bulk_milk_buyer_rate_agreements;
CREATE POLICY tenant_session_bulk_milk_buyer_rate_agreements ON public.bulk_milk_buyer_rate_agreements
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_bulk_milk_buyer_rate_agreements ON public.bulk_milk_buyer_rate_agreements;
CREATE POLICY service_role_bulk_milk_buyer_rate_agreements ON public.bulk_milk_buyer_rate_agreements
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_bulk_milk_buyer_rate_agreements ON public.bulk_milk_buyer_rate_agreements;
CREATE TRIGGER set_timestamp_bulk_milk_buyer_rate_agreements
    BEFORE UPDATE ON public.bulk_milk_buyer_rate_agreements
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ------------------------------------------------------------------------------
-- 8. BULK DISPATCH STATE MACHINE, CONSERVATION & SETTLEMENT LOCKDOWN (TIER C)
-- ------------------------------------------------------------------------------
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS accepted_clr_density NUMERIC(6,2);
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS dispatch_rate_mode VARCHAR(30) NOT NULL DEFAULT 'MANUAL';
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS agreement_id UUID REFERENCES public.bulk_milk_buyer_rate_agreements(id) ON DELETE RESTRICT;
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ;
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.bulk_milk_dispatches ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

UPDATE public.bulk_milk_dispatches
SET dispatched_at = COALESCE(dispatched_at, created_at)
WHERE status <> 'DRAFT' AND dispatched_at IS NULL;

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS chk_bulk_disp_status;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT chk_bulk_disp_status CHECK (
    status IN ('DRAFT', 'DISPATCHED', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'REJECTED', 'SETTLED', 'CANCELLED')
);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS chk_bulk_disp_rate_mode;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT chk_bulk_disp_rate_mode CHECK (
    dispatch_rate_mode IN ('BUYER_AGREEMENT', 'BUYER_DEFAULT', 'MANUAL')
);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS chk_bulk_disp_nonneg_quantities;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT chk_bulk_disp_nonneg_quantities CHECK (
    dispatched_quantity_liters > 0.000
    AND (accepted_quantity_liters IS NULL OR accepted_quantity_liters >= 0.000)
    AND rejected_quantity_liters >= 0.000
    AND shortage_liters >= 0.000
);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS chk_bulk_disp_qty_conservation;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT chk_bulk_disp_qty_conservation CHECK (
    status IN ('DRAFT', 'DISPATCHED', 'CANCELLED')
    OR (
        accepted_quantity_liters IS NOT NULL
        AND ABS(dispatched_quantity_liters - accepted_quantity_liters - rejected_quantity_liters - shortage_liters) <= 0.001
    )
);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS chk_bulk_disp_dispatched_no_settle;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT chk_bulk_disp_dispatched_no_settle CHECK (
    status NOT IN ('DRAFT', 'DISPATCHED')
    OR (
        accepted_quantity_liters IS NULL
        AND accepted_value = 0.00
        AND net_receivable_amount = 0.00
        AND settled_amount = 0.00
        AND payment_status = 'UNPAID'
    )
);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS chk_bulk_disp_receivable_coherent;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT chk_bulk_disp_receivable_coherent CHECK (
    gross_dispatch_value >= 0.00
    AND accepted_value >= 0.00
    AND deduction_adjustment_amount >= 0.00
    AND deduction_adjustment_amount <= accepted_value
    AND net_receivable_amount >= 0.00
    AND settled_amount >= 0.00
    AND settled_amount <= net_receivable_amount
);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS uq_bulk_disp_org_challan;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT uq_bulk_disp_org_challan UNIQUE (organization_id, challan_number);

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS fk_bulk_disp_org_center;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT fk_bulk_disp_org_center FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS fk_bulk_disp_org_buyer;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT fk_bulk_disp_org_buyer FOREIGN KEY (organization_id, buyer_id) REFERENCES public.bulk_milk_buyers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_milk_dispatches DROP CONSTRAINT IF EXISTS fk_bulk_disp_org_agreement;
ALTER TABLE public.bulk_milk_dispatches ADD CONSTRAINT fk_bulk_disp_org_agreement FOREIGN KEY (organization_id, agreement_id) REFERENCES public.bulk_milk_buyer_rate_agreements(organization_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_bulk_disp_org_invoice
    ON public.bulk_milk_dispatches (organization_id, invoice_number)
    WHERE invoice_number IS NOT NULL;

DROP POLICY IF EXISTS service_role_bulk_milk_dispatches ON public.bulk_milk_dispatches;
CREATE POLICY service_role_bulk_milk_dispatches ON public.bulk_milk_dispatches
    FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS set_timestamp_bulk_milk_dispatches ON public.bulk_milk_dispatches;
CREATE TRIGGER set_timestamp_bulk_milk_dispatches
    BEFORE UPDATE ON public.bulk_milk_dispatches
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- Bulk Dispatch Settlements Enhancements & DB-Level Over-Settlement / Status Guard
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS receipt_number VARCHAR(64);
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'POSTED';
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS reversed_settlement_id UUID REFERENCES public.bulk_dispatch_settlements(id) ON DELETE RESTRICT;
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS reversal_reason TEXT;
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ;
ALTER TABLE public.bulk_dispatch_settlements ADD COLUMN IF NOT EXISTS reversal_cash_ledger_entry_id UUID REFERENCES public.dairy_cash_bank_entries(id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS chk_bulk_settle_status;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT chk_bulk_settle_status CHECK (status IN ('POSTED', 'REVERSED'));

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS fk_bulk_settle_org_dispatch;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT fk_bulk_settle_org_dispatch FOREIGN KEY (organization_id, dispatch_id) REFERENCES public.bulk_milk_dispatches(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS fk_bulk_settle_org_buyer;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT fk_bulk_settle_org_buyer FOREIGN KEY (organization_id, buyer_id) REFERENCES public.bulk_milk_buyers(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS fk_bulk_settle_org_cash;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT fk_bulk_settle_org_cash FOREIGN KEY (organization_id, cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS fk_bulk_settle_org_rev_cash;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT fk_bulk_settle_org_rev_cash FOREIGN KEY (organization_id, reversal_cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.bulk_dispatch_settlements DROP CONSTRAINT IF EXISTS fk_bulk_settle_org_rev_self;
ALTER TABLE public.bulk_dispatch_settlements ADD CONSTRAINT fk_bulk_settle_org_rev_self FOREIGN KEY (organization_id, reversed_settlement_id) REFERENCES public.bulk_dispatch_settlements(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_bulk_settle_org_dispatch
    ON public.bulk_dispatch_settlements (organization_id, dispatch_id, settlement_date DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_bulk_settle_one_reversal
    ON public.bulk_dispatch_settlements (reversed_settlement_id)
    WHERE reversed_settlement_id IS NOT NULL;

DROP POLICY IF EXISTS service_role_bulk_dispatch_settlements ON public.bulk_dispatch_settlements;
CREATE POLICY service_role_bulk_dispatch_settlements ON public.bulk_dispatch_settlements
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_bulk_dispatch_settlement_insert()
RETURNS TRIGGER AS $$
DECLARE
    v_disp RECORD;
    v_remaining NUMERIC(14,2);
BEGIN
    SELECT id, organization_id, buyer_id, status, net_receivable_amount, settled_amount
    INTO v_disp
    FROM public.bulk_milk_dispatches
    WHERE id = NEW.dispatch_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_DISPATCH: Bulk dispatch % does not exist.', NEW.dispatch_id;
    END IF;

    IF v_disp.organization_id <> NEW.organization_id OR v_disp.buyer_id <> NEW.buyer_id THEN
        RAISE EXCEPTION 'CROSS_TENANT_ACCESS_DENIED: Bulk settlement organization or buyer mismatch.';
    END IF;

    IF v_disp.status NOT IN ('PARTIALLY_ACCEPTED', 'ACCEPTED') THEN
        IF v_disp.status = 'SETTLED' THEN
            RAISE EXCEPTION 'DISPATCH_ALREADY_SETTLED: Dispatch % is already fully settled.', NEW.dispatch_id;
        END IF;
        RAISE EXCEPTION 'DISPATCH_NOT_ACCEPTED: Settlement prohibited while dispatch % is in status %.', NEW.dispatch_id, v_disp.status;
    END IF;

    v_remaining := v_disp.net_receivable_amount - v_disp.settled_amount;
    IF NEW.amount <= 0.00 OR NEW.amount > v_remaining THEN
        RAISE EXCEPTION 'SETTLEMENT_EXCEEDS_RECEIVABLE: Settlement amount % exceeds remaining receivable % (zero tolerance).', NEW.amount, v_remaining;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_bulk_dispatch_settlement_insert ON public.bulk_dispatch_settlements;
CREATE TRIGGER trg_guard_bulk_dispatch_settlement_insert
    BEFORE INSERT ON public.bulk_dispatch_settlements
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bulk_dispatch_settlement_insert();

CREATE OR REPLACE FUNCTION public.fn_guard_bulk_dispatch_settlement_immutability()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'IMMUTABLE_BULK_SETTLEMENT: Deleting bulk_dispatch_settlements is forbidden; post a reversal instead.';
    END IF;

    IF OLD.status <> 'POSTED' OR NEW.status <> 'REVERSED' THEN
        RAISE EXCEPTION 'IMMUTABLE_BULK_SETTLEMENT: Posted bulk_dispatch_settlements are immutable except POSTED -> REVERSED.';
    END IF;

    IF NEW.id <> OLD.id
       OR NEW.dispatch_id <> OLD.dispatch_id
       OR NEW.organization_id <> OLD.organization_id
       OR NEW.buyer_id <> OLD.buyer_id
       OR NEW.amount <> OLD.amount
       OR NEW.payment_channel <> OLD.payment_channel
       OR NEW.payment_reference <> OLD.payment_reference
       OR NEW.settlement_date <> OLD.settlement_date
       OR NEW.idempotency_key <> OLD.idempotency_key
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'IMMUTABLE_BULK_SETTLEMENT: Core settlement fields cannot be modified.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_bulk_dispatch_settlement_immutability ON public.bulk_dispatch_settlements;
CREATE TRIGGER trg_guard_bulk_dispatch_settlement_immutability
    BEFORE UPDATE OR DELETE ON public.bulk_dispatch_settlements
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bulk_dispatch_settlement_immutability();

-- Bulk Dispatch Status Audit History
CREATE TABLE IF NOT EXISTS public.bulk_dispatch_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
    dispatch_id UUID NOT NULL REFERENCES public.bulk_milk_dispatches(id) ON DELETE RESTRICT,
    from_status VARCHAR(30),
    to_status VARCHAR(30) NOT NULL CHECK (to_status IN ('DRAFT', 'DISPATCHED', 'PARTIALLY_ACCEPTED', 'ACCEPTED', 'REJECTED', 'SETTLED', 'CANCELLED')),
    reason TEXT,
    changed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.bulk_dispatch_status_history DROP CONSTRAINT IF EXISTS fk_bulk_hist_org_dispatch;
ALTER TABLE public.bulk_dispatch_status_history ADD CONSTRAINT fk_bulk_hist_org_dispatch FOREIGN KEY (organization_id, dispatch_id) REFERENCES public.bulk_milk_dispatches(organization_id, id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_bulk_hist_org_disp
    ON public.bulk_dispatch_status_history (organization_id, dispatch_id, created_at ASC);

ALTER TABLE public.bulk_dispatch_status_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_bulk_dispatch_status_history ON public.bulk_dispatch_status_history;
CREATE POLICY tenant_session_bulk_dispatch_status_history ON public.bulk_dispatch_status_history
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());
DROP POLICY IF EXISTS service_role_bulk_dispatch_status_history ON public.bulk_dispatch_status_history;
CREATE POLICY service_role_bulk_dispatch_status_history ON public.bulk_dispatch_status_history
    FOR ALL TO service_role USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION public.fn_guard_bulk_dispatch_history_append_only()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'IMMUTABLE_DISPATCH_HISTORY: bulk_dispatch_status_history is append-only.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_guard_bulk_dispatch_history_append_only ON public.bulk_dispatch_status_history;
CREATE TRIGGER trg_guard_bulk_dispatch_history_append_only
    BEFORE UPDATE OR DELETE ON public.bulk_dispatch_status_history
    FOR EACH ROW EXECUTE FUNCTION public.fn_guard_bulk_dispatch_history_append_only();

-- ------------------------------------------------------------------------------
-- 9. SINGLE-SOURCE-OF-TRUTH OUTSTANDING VIEWS (REPORTING READY)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_retail_customer_outstanding AS
SELECT
    r.organization_id,
    r.customer_id,
    COALESCE(SUM(CASE WHEN r.status <> 'CANCELLED' THEN r.net_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_net_sales_amount,
    COALESCE(SUM(CASE WHEN r.status <> 'CANCELLED' THEN r.paid_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_paid_amount,
    COALESCE(SUM(CASE WHEN r.status <> 'CANCELLED' THEN (r.net_amount - r.paid_amount) ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS outstanding_receivable_amount,
    COALESCE(SUM(CASE WHEN r.status <> 'CANCELLED' AND r.net_amount > r.paid_amount THEN 1 ELSE 0 END), 0) AS open_credit_sales_count
FROM public.retail_milk_sales r
WHERE r.customer_id IS NOT NULL
GROUP BY r.organization_id, r.customer_id;

CREATE OR REPLACE VIEW public.v_bulk_buyer_receivable_balances AS
SELECT
    b.organization_id,
    b.id AS buyer_id,
    b.buyer_code,
    b.name AS buyer_name,
    b.buyer_type,
    b.is_active,
    COALESCE(SUM(CASE WHEN d.id IS NOT NULL AND d.status <> 'CANCELLED' THEN 1 ELSE 0 END), 0) AS total_dispatches_count,
    COALESCE(SUM(CASE WHEN d.status <> 'CANCELLED' THEN d.dispatched_quantity_liters ELSE 0.000 END), 0.000)::NUMERIC(14,3) AS total_dispatched_liters,
    COALESCE(SUM(CASE WHEN d.status <> 'CANCELLED' THEN COALESCE(d.accepted_quantity_liters, 0.000) ELSE 0.000 END), 0.000)::NUMERIC(14,3) AS total_accepted_liters,
    COALESCE(SUM(CASE WHEN d.status <> 'CANCELLED' THEN d.net_receivable_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_net_receivable_amount,
    COALESCE(SUM(CASE WHEN d.status <> 'CANCELLED' THEN d.settled_amount ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS total_settled_amount,
    COALESCE(SUM(CASE WHEN d.status <> 'CANCELLED' THEN (d.net_receivable_amount - d.settled_amount) ELSE 0.00 END), 0.00)::NUMERIC(14,2) AS outstanding_receivable_amount
FROM public.bulk_milk_buyers b
LEFT JOIN public.bulk_milk_dispatches d
    ON d.buyer_id = b.id AND d.organization_id = b.organization_id
GROUP BY b.organization_id, b.id, b.buyer_code, b.name, b.buyer_type, b.is_active;

DO $$
BEGIN
    IF current_setting('server_version_num')::INT >= 150000 THEN
        EXECUTE 'ALTER VIEW public.v_retail_customer_outstanding SET (security_invoker = true)';
        EXECUTE 'ALTER VIEW public.v_bulk_buyer_receivable_balances SET (security_invoker = true)';
    END IF;
END $$;
