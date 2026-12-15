-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 066: CUSTOMER ADVANCES HARDENING, SP SYNC & BILL REVERSAL ACCOUNTING
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Forward-only migration strengthening:
--   1. Backfill & orphan detection for customer_advances.organization_id
--   2. Tier B NUMERIC(12,2) monetary precision alignment (advances, ledger, deductions, adjustments)
--   3. Advance lifecycle, balance-conservation & maker-checker constraints
--   4. Composite organization-aware foreign keys & RLS parity (dropping legacy 010 rules)
--   5. Advance recovery reversal schema, append-only trigger & idempotent reversal SPs
--   6. Stored-procedure synchronization with Phase 1A role & portal isolation
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. ADDITIVE SCHEMA COLUMNS (PREREQUISITE FOR VALIDATION & BACKFILL)
-- ------------------------------------------------------------------------------
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES public.organizations(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS advance_number VARCHAR(60);
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS requested_amount NUMERIC(12,2);
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS approved_amount NUMERIC(12,2);
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS reason TEXT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS installment_count INT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS requested_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS requested_customer_id UUID REFERENCES public.customers(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS maker_checker_override_reason TEXT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS rejection_reason TEXT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS disbursement_channel VARCHAR(30) DEFAULT 'CASH';
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS disbursement_reference VARCHAR(120);
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS disbursement_receipt_number VARCHAR(64);
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS ledger_transaction_id UUID REFERENCES public.ledger_transactions(id) ON DELETE SET NULL;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS written_off_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS written_off_at TIMESTAMPTZ;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS write_off_reason TEXT;
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.customer_advances ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.customer_advances ALTER COLUMN disbursed_by DROP NOT NULL;
ALTER TABLE public.customer_advances ALTER COLUMN disbursed_at DROP NOT NULL;
ALTER TABLE public.customer_advances ALTER COLUMN disbursed_at DROP DEFAULT;

ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'POSTED';
ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ;
ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS reversal_reason TEXT;
ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS reversal_idempotency_key VARCHAR(128);
ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS reversal_ledger_transaction_id UUID REFERENCES public.ledger_transactions(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries ADD COLUMN IF NOT EXISTS reversal_cash_ledger_entry_id UUID REFERENCES public.dairy_cash_bank_entries(id) ON DELETE RESTRICT;

-- Backfill organization_id deterministically from verified dairy_centers relationship
UPDATE public.customer_advances ca
SET organization_id = dc.organization_id
FROM public.dairy_centers dc
WHERE ca.center_id = dc.id
  AND ca.organization_id IS NULL;

-- Backfill legacy ledger_transaction_id link on disbursed 019/047 advances without overwriting existing values
UPDATE public.customer_advances ca
SET ledger_transaction_id = lt.id
FROM public.ledger_transactions lt
WHERE ca.ledger_transaction_id IS NULL
  AND ca.status IN ('ACTIVE', 'FULLY_RECOVERED', 'WRITTEN_OFF')
  AND lt.reference_entity = 'CUSTOMER_ADVANCE'
  AND lt.reference_id = ca.id
  AND lt.organization_id = ca.organization_id;

-- ------------------------------------------------------------------------------
-- 2. PRE-FLIGHT DIAGNOSTICS: ORPHANS, CROSS-TENANT LINKS, VIEWS & INVARIANTS
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_count BIGINT;
    v_sample TEXT;
    v_views TEXT;
BEGIN
    -- A. Fail clearly if downstream manual views depend on columns being altered to NUMERIC(12,2)
    SELECT STRING_AGG(DISTINCT (v.relnamespace::regnamespace::text || '.' || v.relname), ', ')
    INTO v_views
    FROM pg_depend d
    JOIN pg_rewrite rw ON rw.oid = d.objid
    JOIN pg_class v ON v.oid = rw.ev_class
    JOIN pg_class t ON t.oid = d.refobjid
    WHERE v.relkind IN ('v', 'm')
      AND t.relnamespace = 'public'::regnamespace
      AND t.relname IN (
          'customer_advances',
          'customer_deductions',
          'customer_adjustments',
          'ledger_transactions',
          'ledger_entries'
      );

    IF v_views IS NOT NULL THEN
        RAISE EXCEPTION 'MIGRATION_066_DEPENDENT_VIEW: Cannot widen Tier B money columns while dependent views exist: %', v_views;
    END IF;

    -- B. Detect orphan customer_advances rows lacking organization_id
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT id FROM public.customer_advances WHERE organization_id IS NULL LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_066_ORPHAN_ADVANCES: % customer_advances row(s) lack verified organization_id (sample IDs: %)', v_count, v_sample;
    END IF;

    -- C. Detect cross-organization mismatches in customer_advances
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT ca.id
        FROM public.customer_advances ca
        LEFT JOIN public.dairy_centers dc ON dc.id = ca.center_id
        LEFT JOIN public.customers c ON c.id = ca.customer_id
        LEFT JOIN public.customers rc ON rc.id = ca.requested_customer_id
        LEFT JOIN public.ledger_transactions lt ON lt.id = ca.ledger_transaction_id
        WHERE dc.id IS NULL
           OR c.id IS NULL
           OR dc.organization_id <> ca.organization_id
           OR c.organization_id <> ca.organization_id
           OR (ca.requested_customer_id IS NOT NULL AND (rc.id IS NULL OR rc.organization_id <> ca.organization_id))
           OR (ca.ledger_transaction_id IS NOT NULL AND (lt.id IS NULL OR lt.organization_id <> ca.organization_id))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_066_CROSS_TENANT_ADVANCES: Detected % orphan or cross-organization reference(s) in customer_advances (sample IDs: %)', v_count, v_sample;
    END IF;

    -- D. Detect cross-organization / orphan references in customer_advance_recoveries
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT r.id
        FROM public.customer_advance_recoveries r
        LEFT JOIN public.customer_advances ca ON ca.id = r.advance_id
        LEFT JOIN public.dairy_centers dc ON dc.id = r.center_id
        LEFT JOIN public.customers c ON c.id = r.customer_id
        LEFT JOIN public.monthly_bills mb ON mb.id = r.reference_bill_id
        LEFT JOIN public.ledger_transactions lt ON lt.id = r.ledger_transaction_id
        LEFT JOIN public.dairy_cash_bank_entries cb ON cb.id = r.cash_ledger_entry_id
        WHERE ca.id IS NULL OR ca.organization_id <> r.organization_id
           OR dc.id IS NULL OR dc.organization_id <> r.organization_id
           OR c.id IS NULL OR c.organization_id <> r.organization_id
           OR (r.reference_bill_id IS NOT NULL AND (mb.id IS NULL OR mb.organization_id <> r.organization_id))
           OR (r.ledger_transaction_id IS NOT NULL AND (lt.id IS NULL OR lt.organization_id <> r.organization_id))
           OR (r.cash_ledger_entry_id IS NOT NULL AND (cb.id IS NULL OR cb.organization_id <> r.organization_id))
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_066_CROSS_TENANT_RECOVERIES: Detected % orphan or cross-organization reference(s) in customer_advance_recoveries (sample IDs: %)', v_count, v_sample;
    END IF;

    -- E. Detect unrecoverable financial invariant corruption in historical customer_advances
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT id
        FROM public.customer_advances
        WHERE principal_amount <= 0.00
           OR total_recovered_amount < 0.00
           OR outstanding_amount < 0.00
           OR total_recovered_amount > principal_amount
           OR (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED') AND total_recovered_amount > 0.00)
           OR (status IN ('ACTIVE', 'FULLY_RECOVERED') AND total_recovered_amount + outstanding_amount <> principal_amount)
           OR (status = 'FULLY_RECOVERED' AND outstanding_amount <> 0.00)
           OR (status IN ('ACTIVE', 'FULLY_RECOVERED') AND disbursed_by IS NULL)
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_066_INVALID_ADVANCE_BALANCES: % customer_advances row(s) violate fundamental recovery/disbursement math (sample IDs: %)', v_count, v_sample;
    END IF;

    -- F. Detect unaudited self-approvals (never auto-generate fake override reasons)
    SELECT COUNT(*), STRING_AGG(id::text, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT id
        FROM public.customer_advances
        WHERE approved_by IS NOT NULL
          AND requested_by IS NOT NULL
          AND approved_by = requested_by
          AND LENGTH(TRIM(COALESCE(maker_checker_override_reason, ''))) < 5
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_066_UNAUDITED_SELF_APPROVAL: % customer_advances row(s) have self-approval without explicit maker_checker_override_reason (sample IDs: %)', v_count, v_sample;
    END IF;

    -- G. Detect duplicate advance_number or idempotency_key within same organization
    SELECT COUNT(*), STRING_AGG(organization_id::text || ':' || advance_number, ', ')
    INTO v_count, v_sample
    FROM (
        SELECT organization_id, advance_number
        FROM public.customer_advances
        WHERE advance_number IS NOT NULL
        GROUP BY organization_id, advance_number
        HAVING COUNT(*) > 1
        LIMIT 10
    ) q;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'MIGRATION_066_DUPLICATE_ADVANCE_NUMBER: Duplicate advance_number detected (%): %', v_count, v_sample;
    END IF;
END $$;

-- Preserve valid ACTIVE/FULLY_RECOVERED data; normalize only undisbursed pending/approved/rejected/written-off balances & missing identifiers
UPDATE public.customer_advances
SET requested_amount = principal_amount
WHERE requested_amount IS NULL;

UPDATE public.customer_advances
SET approved_amount = principal_amount
WHERE approved_amount IS NULL
  AND status IN ('APPROVED', 'ACTIVE', 'FULLY_RECOVERED', 'WRITTEN_OFF');

UPDATE public.customer_advances
SET outstanding_amount = 0.00
WHERE status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')
  AND total_recovered_amount = 0.00
  AND outstanding_amount <> 0.00;

UPDATE public.customer_advances
SET outstanding_amount = 0.00
WHERE status = 'WRITTEN_OFF'
  AND outstanding_amount <> 0.00;

UPDATE public.customer_advances
SET disbursed_at = COALESCE(disbursed_at, updated_at, created_at, NOW())
WHERE status IN ('ACTIVE', 'FULLY_RECOVERED')
  AND disbursed_at IS NULL;

UPDATE public.customer_advances
SET disbursed_at = NULL,
    ledger_transaction_id = NULL
WHERE status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')
  AND (disbursed_at IS NOT NULL OR ledger_transaction_id IS NOT NULL);

UPDATE public.customer_advances
SET approved_at = COALESCE(approved_at, updated_at, created_at, NOW())
WHERE status = 'APPROVED'
  AND approved_at IS NULL;

UPDATE public.customer_advances
SET rejected_at = COALESCE(rejected_at, updated_at, created_at, NOW())
WHERE status = 'REJECTED'
  AND rejected_at IS NULL;

UPDATE public.customer_advances
SET advance_number = 'ADV-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 12))
WHERE advance_number IS NULL;

UPDATE public.customer_advances
SET disbursement_receipt_number = 'ADV-RCPT-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 1, 12))
WHERE disbursement_receipt_number IS NULL
  AND (status IN ('ACTIVE', 'FULLY_RECOVERED') OR disbursed_at IS NOT NULL);

ALTER TABLE public.customer_advances ALTER COLUMN organization_id SET NOT NULL;

-- ------------------------------------------------------------------------------
-- 3. TIER B MONETARY PRECISION ALIGNMENT: NUMERIC(10,2) -> NUMERIC(12,2)
-- ------------------------------------------------------------------------------
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_advance_principal;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_advance_recovery_bounds;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_advance_status;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_advance_recovery_type;

ALTER TABLE public.customer_advances
    ALTER COLUMN principal_amount TYPE NUMERIC(12,2),
    ALTER COLUMN total_recovered_amount TYPE NUMERIC(12,2),
    ALTER COLUMN outstanding_amount TYPE NUMERIC(12,2),
    ALTER COLUMN requested_amount TYPE NUMERIC(12,2),
    ALTER COLUMN approved_amount TYPE NUMERIC(12,2);

ALTER TABLE public.customer_deductions DROP CONSTRAINT IF EXISTS chk_deduction_positive;
ALTER TABLE public.customer_deductions
    ALTER COLUMN amount TYPE NUMERIC(12,2);
ALTER TABLE public.customer_deductions
    ADD CONSTRAINT chk_deduction_positive CHECK (amount > 0.00);

ALTER TABLE public.customer_adjustments DROP CONSTRAINT IF EXISTS chk_adjustment_positive;
ALTER TABLE public.customer_adjustments
    ALTER COLUMN amount TYPE NUMERIC(12,2);
ALTER TABLE public.customer_adjustments
    ADD CONSTRAINT chk_adjustment_positive CHECK (amount > 0.00);

ALTER TABLE public.ledger_transactions DROP CONSTRAINT IF EXISTS chk_ledger_positive_amount;
ALTER TABLE public.ledger_transactions
    ALTER COLUMN amount TYPE NUMERIC(12,2);
ALTER TABLE public.ledger_transactions
    ADD CONSTRAINT chk_ledger_positive_amount CHECK (amount > 0.00);

ALTER TABLE public.ledger_entries DROP CONSTRAINT IF EXISTS chk_entry_positive_amount;
ALTER TABLE public.ledger_entries
    ALTER COLUMN amount TYPE NUMERIC(12,2);
ALTER TABLE public.ledger_entries
    ADD CONSTRAINT chk_entry_positive_amount CHECK (amount > 0.00);

-- ------------------------------------------------------------------------------
-- 4. EXTEND LEDGER TRANSACTION CHECK CONSTRAINT FOR MANUAL RECOVERY REVERSAL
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
        'RETAIL_MILK_RETURN_CREDIT',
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

-- ------------------------------------------------------------------------------
-- 5. HARDENED CHECK CONSTRAINTS, INDEXES & TRIGGERS ON ADVANCES & RECOVERIES
-- ------------------------------------------------------------------------------
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_positive_requested;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_approved_amount;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_recovery_accounting;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_disbursement_state;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_rejected_reason;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_maker_checker;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_disbursement_channel;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS chk_adv_requester_exclusive;

ALTER TABLE public.customer_advances ADD CONSTRAINT chk_advance_status CHECK (
    status IN ('PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'REJECTED', 'FULLY_RECOVERED', 'WRITTEN_OFF')
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_advance_recovery_type CHECK (
    recovery_type IN ('MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS', 'MANUAL')
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_advance_principal CHECK (principal_amount > 0.00);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_positive_requested CHECK (requested_amount IS NULL OR requested_amount > 0.00);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_approved_amount CHECK (
    (status IN ('PENDING_APPROVAL', 'REJECTED') AND (approved_amount IS NULL OR approved_amount >= 0.00))
    OR (status NOT IN ('PENDING_APPROVAL', 'REJECTED') AND approved_amount IS NOT NULL AND approved_amount > 0.00)
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_advance_recovery_bounds CHECK (
    total_recovered_amount >= 0.00 AND total_recovered_amount <= principal_amount
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_recovery_accounting CHECK (
    (
        status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')
        AND total_recovered_amount = 0.00
        AND outstanding_amount = 0.00
    )
    OR (
        status = 'ACTIVE'
        AND principal_amount > 0.00
        AND total_recovered_amount >= 0.00
        AND outstanding_amount > 0.00
        AND total_recovered_amount + outstanding_amount = principal_amount
    )
    OR (
        status = 'FULLY_RECOVERED'
        AND principal_amount > 0.00
        AND total_recovered_amount = principal_amount
        AND outstanding_amount = 0.00
    )
    OR (
        status = 'WRITTEN_OFF'
        AND principal_amount > 0.00
        AND total_recovered_amount >= 0.00
        AND total_recovered_amount <= principal_amount
        AND outstanding_amount = 0.00
    )
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_disbursement_state CHECK (
    (status IN ('PENDING_APPROVAL', 'REJECTED') AND disbursed_at IS NULL AND ledger_transaction_id IS NULL)
    OR (status = 'APPROVED' AND approved_by IS NOT NULL AND approved_at IS NOT NULL AND disbursed_at IS NULL AND ledger_transaction_id IS NULL)
    OR (status IN ('ACTIVE', 'FULLY_RECOVERED') AND disbursed_by IS NOT NULL AND disbursed_at IS NOT NULL AND disbursement_receipt_number IS NOT NULL)
    OR (status = 'WRITTEN_OFF')
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_rejected_reason CHECK (
    status <> 'REJECTED'
    OR (rejected_by IS NOT NULL AND rejected_at IS NOT NULL AND LENGTH(TRIM(COALESCE(rejection_reason, ''))) >= 3)
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_maker_checker CHECK (
    approved_by IS NULL
    OR requested_by IS NULL
    OR approved_by <> requested_by
    OR LENGTH(TRIM(COALESCE(maker_checker_override_reason, ''))) >= 5
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_disbursement_channel CHECK (
    disbursement_channel IS NULL OR disbursement_channel IN ('CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE')
);
ALTER TABLE public.customer_advances ADD CONSTRAINT chk_adv_requester_exclusive CHECK (
    requested_by IS NULL OR requested_customer_id IS NULL
);

DROP INDEX IF EXISTS public.uidx_customer_advances_org_idem;
CREATE UNIQUE INDEX IF NOT EXISTS uidx_customer_advances_org_idem
    ON public.customer_advances (organization_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_customer_advances_org_number
    ON public.customer_advances (organization_id, advance_number)
    WHERE advance_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_customer_advances_org_receipt
    ON public.customer_advances (organization_id, disbursement_receipt_number)
    WHERE disbursement_receipt_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customer_advances_center_status
    ON public.customer_advances (organization_id, center_id, status, advance_date DESC);

CREATE INDEX IF NOT EXISTS idx_customer_advances_cust_status
    ON public.customer_advances (organization_id, customer_id, status);

DROP TRIGGER IF EXISTS trg_set_customer_advances_updated_at ON public.customer_advances;
CREATE TRIGGER trg_set_customer_advances_updated_at
    BEFORE UPDATE ON public.customer_advances
    FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- Hardening customer_advance_recoveries constraints, indexes & immutability
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS chk_adv_rec_status;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS chk_adv_rec_reversal_state;

ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT chk_adv_rec_status CHECK (status IN ('POSTED', 'REVERSED'));

ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT chk_adv_rec_reversal_state CHECK (
        (
            status = 'POSTED'
            AND reversed_at IS NULL
            AND reversed_by IS NULL
            AND reversal_reason IS NULL
            AND reversal_ledger_transaction_id IS NULL
            AND reversal_cash_ledger_entry_id IS NULL
        )
        OR (
            status = 'REVERSED'
            AND reversed_at IS NOT NULL
            AND reversed_by IS NOT NULL
            AND LENGTH(TRIM(COALESCE(reversal_reason, ''))) >= 3
        )
    );

CREATE UNIQUE INDEX IF NOT EXISTS uidx_adv_rec_org_rev_idem
    ON public.customer_advance_recoveries (organization_id, reversal_idempotency_key)
    WHERE reversal_idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_adv_rec_active_bill_adv
    ON public.customer_advance_recoveries (organization_id, reference_bill_id, advance_id)
    WHERE reference_bill_id IS NOT NULL AND recovery_mode = 'BILL_DEDUCTION' AND status = 'POSTED';

CREATE INDEX IF NOT EXISTS idx_adv_rec_bill_status
    ON public.customer_advance_recoveries (organization_id, reference_bill_id, status)
    WHERE reference_bill_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.trigger_enforce_advance_recovery_immutability()
RETURNS TRIGGER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: Deleting customer_advance_recoveries rows is strictly prohibited'
            USING ERRCODE = '22000';
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF OLD.status = 'REVERSED' THEN
            RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: Reversed recovery record % is immutable', OLD.id
                USING ERRCODE = '22000';
        END IF;
        IF NEW.status <> 'REVERSED' THEN
            RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: customer_advance_recoveries may only transition POSTED -> REVERSED'
                USING ERRCODE = '22000';
        END IF;
        IF NEW.id <> OLD.id
           OR NEW.advance_id <> OLD.advance_id
           OR NEW.organization_id <> OLD.organization_id
           OR NEW.center_id <> OLD.center_id
           OR NEW.customer_id <> OLD.customer_id
           OR NEW.amount <> OLD.amount
           OR NEW.recovery_mode <> OLD.recovery_mode
           OR NEW.reference_bill_id IS DISTINCT FROM OLD.reference_bill_id
           OR NEW.reference_number IS DISTINCT FROM OLD.reference_number
           OR NEW.ledger_transaction_id IS DISTINCT FROM OLD.ledger_transaction_id
           OR NEW.cash_ledger_entry_id IS DISTINCT FROM OLD.cash_ledger_entry_id
           OR NEW.idempotency_key <> OLD.idempotency_key
           OR NEW.recovered_by IS DISTINCT FROM OLD.recovered_by
           OR NEW.recovered_at <> OLD.recovered_at
           OR NEW.created_at <> OLD.created_at THEN
            RAISE EXCEPTION 'APPEND_ONLY_VIOLATION: Immutable financial recovery attributes cannot be altered during reversal'
                USING ERRCODE = '22000';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_adv_recovery_immutable ON public.customer_advance_recoveries;
CREATE TRIGGER trg_adv_recovery_immutable
    BEFORE UPDATE OR DELETE ON public.customer_advance_recoveries
    FOR EACH ROW EXECUTE FUNCTION public.trigger_enforce_advance_recovery_immutability();

-- ------------------------------------------------------------------------------
-- 6. ORGANIZATION-AWARE COMPOSITE FOREIGN KEYS (TENANT INTEGRITY BEYOND RLS)
-- ------------------------------------------------------------------------------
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
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_customer_advances_org_id') THEN
        ALTER TABLE public.customer_advances ADD CONSTRAINT uq_customer_advances_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_monthly_bills_org_id') THEN
        ALTER TABLE public.monthly_bills ADD CONSTRAINT uq_monthly_bills_org_id UNIQUE (organization_id, id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_dairy_cash_bank_entries_org_id') THEN
        ALTER TABLE public.dairy_cash_bank_entries ADD CONSTRAINT uq_dairy_cash_bank_entries_org_id UNIQUE (organization_id, id);
    END IF;
END $$;

ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS fk_advances_org_customer;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS fk_advances_org_center;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS fk_advances_org_req_customer;
ALTER TABLE public.customer_advances DROP CONSTRAINT IF EXISTS fk_advances_org_ledger_txn;

ALTER TABLE public.customer_advances
    ADD CONSTRAINT fk_advances_org_customer
        FOREIGN KEY (organization_id, customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances
    ADD CONSTRAINT fk_advances_org_center
        FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances
    ADD CONSTRAINT fk_advances_org_req_customer
        FOREIGN KEY (organization_id, requested_customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advances
    ADD CONSTRAINT fk_advances_org_ledger_txn
        FOREIGN KEY (organization_id, ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;

ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_advance;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_center;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_customer;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_bill;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_bill;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_ledger_txn;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_cash_entry;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_cash_entry;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_rev_ledger_txn;
ALTER TABLE public.customer_advance_recoveries DROP CONSTRAINT IF EXISTS fk_adv_rec_org_rev_cash_entry;

ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_advance
        FOREIGN KEY (organization_id, advance_id) REFERENCES public.customer_advances(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_center
        FOREIGN KEY (organization_id, center_id) REFERENCES public.dairy_centers(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_customer
        FOREIGN KEY (organization_id, customer_id) REFERENCES public.customers(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_bill
        FOREIGN KEY (reference_bill_id) REFERENCES public.monthly_bills(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_bill
        FOREIGN KEY (organization_id, reference_bill_id) REFERENCES public.monthly_bills(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_ledger_txn
        FOREIGN KEY (organization_id, ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_cash_entry
        FOREIGN KEY (cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_cash_entry
        FOREIGN KEY (organization_id, cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_rev_ledger_txn
        FOREIGN KEY (organization_id, reversal_ledger_transaction_id) REFERENCES public.ledger_transactions(organization_id, id) ON DELETE RESTRICT;
ALTER TABLE public.customer_advance_recoveries
    ADD CONSTRAINT fk_adv_rec_org_rev_cash_entry
        FOREIGN KEY (organization_id, reversal_cash_ledger_entry_id) REFERENCES public.dairy_cash_bank_entries(organization_id, id) ON DELETE RESTRICT;

-- ------------------------------------------------------------------------------
-- 7. RLS CLEANUP & POLICY PARITY (REMOVE CONFLICTING 010 POLICIES)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS rls_advances_select ON public.customer_advances;
DROP POLICY IF EXISTS rls_advances_modify ON public.customer_advances;

ALTER TABLE public.customer_advances ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_customer_advances ON public.customer_advances;
CREATE POLICY tenant_session_customer_advances ON public.customer_advances
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS service_role_customer_advances ON public.customer_advances;
CREATE POLICY service_role_customer_advances ON public.customer_advances
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

ALTER TABLE public.customer_advance_recoveries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_session_customer_advance_recoveries ON public.customer_advance_recoveries;
CREATE POLICY tenant_session_customer_advance_recoveries ON public.customer_advance_recoveries
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS service_role_customer_advance_recoveries ON public.customer_advance_recoveries;
CREATE POLICY service_role_customer_advance_recoveries ON public.customer_advance_recoveries
    FOR ALL TO service_role
    USING (true)
    WITH CHECK (true);

-- ------------------------------------------------------------------------------
-- 8. SYNCHRONIZED STORED PROCEDURES (ROLE & TENANT ISOLATION, TIER B PRECISION)
-- ------------------------------------------------------------------------------

-- Internal role & tenant validation helper (not exposed directly to PUBLIC)
DROP FUNCTION IF EXISTS public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT);
CREATE OR REPLACE FUNCTION public._resolve_dairy_advance_actor(
    p_actor_id UUID,
    p_target_org_id UUID,
    p_target_center_id UUID,
    p_allowed_roles TEXT[],
    p_action_label TEXT
)
RETURNS TABLE (
    actor_id UUID,
    effective_role TEXT,
    organization_id UUID
)
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_actor RECORD;
    v_org RECORD;
    v_role TEXT;
    v_session_org UUID;
BEGIN
    IF p_actor_id IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_ACTOR_REQUIRED: Actor ID is required for %', p_action_label
            USING ERRCODE = '42501';
    END IF;

    v_session_org := public.current_app_org_id();
    IF v_session_org IS NOT NULL AND v_session_org <> p_target_org_id THEN
        RAISE EXCEPTION 'FORBIDDEN_SESSION_TENANT_MISMATCH: Session org % cannot act on org %',
            v_session_org, p_target_org_id USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_org FROM public.organizations WHERE id = p_target_org_id;
    IF v_org.id IS NULL OR UPPER(COALESCE(v_org.status, '')) <> 'ACTIVE' THEN
        RAISE EXCEPTION 'FORBIDDEN_INACTIVE_ORGANIZATION: Organization % is not ACTIVE', p_target_org_id
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_actor FROM public.users WHERE id = p_actor_id;
    IF v_actor.id IS NULL THEN
        RAISE EXCEPTION 'Actor % does not exist', p_actor_id USING ERRCODE = 'P0002';
    END IF;

    IF UPPER(COALESCE(v_actor.status, '')) <> 'ACTIVE' THEN
        RAISE EXCEPTION 'FORBIDDEN_INACTIVE_ACTOR: Actor % status is %', p_actor_id, v_actor.status
            USING ERRCODE = '42501';
    END IF;

    v_role := COALESCE(NULLIF(UPPER(TRIM(COALESCE(v_actor.user_role, ''))), ''), UPPER(TRIM(COALESCE(v_actor.role, ''))));

    IF v_role IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR') THEN
        RAISE EXCEPTION 'FORBIDDEN_PLATFORM_ROLE: Role % is strictly prohibited from dairy operational %',
            v_role, p_action_label USING ERRCODE = '42501';
    END IF;

    IF v_actor.organization_id IS NULL OR v_actor.organization_id <> p_target_org_id THEN
        RAISE EXCEPTION 'FORBIDDEN_CROSS_TENANT_ACTOR: Actor % does not belong to organization %',
            p_actor_id, p_target_org_id USING ERRCODE = '42501';
    END IF;

    IF NOT (v_role = ANY(p_allowed_roles)) THEN
        RAISE EXCEPTION 'FORBIDDEN_ROLE: Role % is not authorized to %', v_role, p_action_label
            USING ERRCODE = '42501';
    END IF;

    IF p_target_center_id IS NOT NULL
       AND v_role NOT IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT') THEN
        IF EXISTS (SELECT 1 FROM public.user_center_assignments WHERE user_id = p_actor_id)
           AND NOT EXISTS (
               SELECT 1 FROM public.user_center_assignments
               WHERE user_id = p_actor_id AND center_id = p_target_center_id
           ) THEN
            RAISE EXCEPTION 'FORBIDDEN_CROSS_CENTER_ACTOR: Actor % is not assigned to center %',
                p_actor_id, p_target_center_id USING ERRCODE = '42501';
        END IF;
    END IF;

    actor_id := v_actor.id;
    effective_role := v_role;
    organization_id := v_actor.organization_id;
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT) FROM PUBLIC;

-- Drop old 019/047 overloads cleanly so signature updates do not leave stale overloads
DROP FUNCTION IF EXISTS public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE);
DROP FUNCTION IF EXISTS public.request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE);
DROP FUNCTION IF EXISTS public.approve_customer_advance(UUID, UUID, NUMERIC);
DROP FUNCTION IF EXISTS public.reject_customer_advance(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT);
DROP FUNCTION IF EXISTS public.disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR);
DROP FUNCTION IF EXISTS public.reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR);
DROP FUNCTION IF EXISTS public.reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR);

-- 8A. Request Customer Advance (Pending Approval; outstanding_amount = 0.00 until disbursed)
CREATE OR REPLACE FUNCTION public.request_customer_advance(
    p_customer_id UUID,
    p_center_id UUID,
    p_actor_id UUID,
    p_amount NUMERIC(12,2),
    p_reason TEXT,
    p_recovery_type VARCHAR(30) DEFAULT 'MONTHLY_BILL_DEDUCTION',
    p_advance_date DATE DEFAULT CURRENT_DATE,
    p_idempotency_key VARCHAR(128) DEFAULT NULL,
    p_installment_count INT DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_customer RECORD;
    v_center RECORD;
    v_org_row RECORD;
    v_existing RECORD;
    v_session_org UUID;
    v_advance_id UUID;
    v_advance_date DATE;
    v_advance_number VARCHAR(60);
    v_idempotency_key VARCHAR(128);
    v_req_user_id UUID := NULL;
    v_req_customer_id UUID := NULL;
    v_result JSONB;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0.00 THEN
        RAISE EXCEPTION 'Advance amount must be strictly greater than 0.00' USING ERRCODE = '22003';
    END IF;

    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
        RAISE EXCEPTION 'A valid advance reason is mandatory (minimum 3 characters)' USING ERRCODE = '22023';
    END IF;

    IF COALESCE(p_recovery_type, 'MONTHLY_BILL_DEDUCTION') NOT IN ('MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS', 'MANUAL') THEN
        RAISE EXCEPTION 'Invalid recovery_type %', p_recovery_type USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF v_customer.id IS NULL OR v_customer.is_deleted = TRUE OR v_customer.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Customer % is not active or has been deleted', p_customer_id USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_center FROM public.dairy_centers WHERE id = p_center_id;
    IF v_center.id IS NULL OR v_center.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Center % is not active', p_center_id USING ERRCODE = '22000';
    END IF;

    IF v_customer.organization_id <> v_center.organization_id THEN
        RAISE EXCEPTION 'Cross-organization advance request is strictly prohibited' USING ERRCODE = '42501';
    END IF;

    v_session_org := public.current_app_org_id();
    IF v_session_org IS NOT NULL AND v_session_org <> v_center.organization_id THEN
        RAISE EXCEPTION 'FORBIDDEN_SESSION_TENANT_MISMATCH' USING ERRCODE = '42501';
    END IF;

    -- Actor authorization: customer self-request OR active dairy staff with advance-request roles
    IF p_actor_id = p_customer_id THEN
        SELECT * INTO v_org_row FROM public.organizations WHERE id = v_center.organization_id;
        IF v_org_row.id IS NULL OR UPPER(COALESCE(v_org_row.status, '')) <> 'ACTIVE' THEN
            RAISE EXCEPTION 'FORBIDDEN_INACTIVE_ORGANIZATION' USING ERRCODE = '42501';
        END IF;
        v_req_customer_id := v_customer.id;
    ELSE
        PERFORM 1 FROM public._resolve_dairy_advance_actor(
            p_actor_id,
            v_center.organization_id,
            p_center_id,
            ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR', 'COLLECTION_OPERATOR', 'ACCOUNTANT'],
            'request customer advances'
        );
        v_req_user_id := p_actor_id;
    END IF;

    v_advance_date := COALESCE(p_advance_date, CURRENT_DATE);
    v_idempotency_key := COALESCE(
        NULLIF(TRIM(p_idempotency_key), ''),
        'ADV-REQ-' || v_center.organization_id::text || '-' || p_customer_id::text || '-' || pg_catalog.gen_random_uuid()::text
    );

    SELECT * INTO v_existing
    FROM public.customer_advances
    WHERE organization_id = v_center.organization_id
      AND idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing.id IS NOT NULL THEN
        SELECT jsonb_build_object(
            'advanceId', v_existing.id,
            'organizationId', v_existing.organization_id,
            'customerId', v_existing.customer_id,
            'centerId', v_existing.center_id,
            'advanceNumber', v_existing.advance_number,
            'requestedAmount', v_existing.requested_amount,
            'outstandingAmount', v_existing.outstanding_amount,
            'reason', v_existing.reason,
            'status', v_existing.status,
            'isIdempotentReplay', TRUE,
            'createdAt', v_existing.created_at
        ) INTO v_result;
        RETURN v_result;
    END IF;

    v_advance_id := pg_catalog.gen_random_uuid();
    v_advance_number := 'ADV-' || TO_CHAR(v_advance_date, 'YYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(v_advance_id::text, '-', ''), 1, 8));

    INSERT INTO public.customer_advances (
        id, organization_id, customer_id, center_id, advance_number, advance_date,
        principal_amount, requested_amount, approved_amount, reason,
        recovery_type, installment_count, total_recovered_amount, outstanding_amount,
        status, requested_by, requested_customer_id, requested_at,
        idempotency_key, created_at, updated_at
    ) VALUES (
        v_advance_id, v_center.organization_id, p_customer_id, p_center_id, v_advance_number, v_advance_date,
        p_amount, p_amount, NULL, TRIM(p_reason),
        COALESCE(p_recovery_type, 'MONTHLY_BILL_DEDUCTION'), p_installment_count, 0.00, 0.00,
        'PENDING_APPROVAL', v_req_user_id, v_req_customer_id, NOW(),
        v_idempotency_key, NOW(), NOW()
    );

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_center.organization_id, p_center_id, v_req_user_id, 'ADVANCE_REQUESTED',
        'CUSTOMER_ADVANCE', v_advance_id,
        jsonb_build_object(
            'advanceNumber', v_advance_number,
            'requestedAmount', p_amount,
            'requestedCustomerId', v_req_customer_id,
            'reason', TRIM(p_reason)
        )
    );

    SELECT jsonb_build_object(
        'advanceId', v_advance_id,
        'organizationId', v_center.organization_id,
        'customerId', p_customer_id,
        'centerId', p_center_id,
        'advanceNumber', v_advance_number,
        'requestedAmount', p_amount,
        'outstandingAmount', 0.00,
        'reason', TRIM(p_reason),
        'status', 'PENDING_APPROVAL',
        'isIdempotentReplay', FALSE,
        'createdAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE, VARCHAR, INT) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE, VARCHAR, INT) TO authenticated, service_role;

-- 8B. Approve Customer Advance (Approval ONLY -> status = APPROVED, outstanding_amount = 0.00 until disbursed)
CREATE OR REPLACE FUNCTION public.approve_customer_advance(
    p_advance_id UUID,
    p_actor_id UUID,
    p_approved_amount NUMERIC(12,2) DEFAULT NULL,
    p_maker_checker_override_reason TEXT DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_advance RECORD;
    v_actor_info RECORD;
    v_final_amount NUMERIC(12,2);
    v_override_reason TEXT;
    v_other_approvers INT := 0;
    v_result JSONB;
BEGIN
    SELECT * INTO v_advance FROM public.customer_advances WHERE id = p_advance_id FOR UPDATE;
    IF v_advance.id IS NULL THEN
        RAISE EXCEPTION 'Customer advance % does not exist', p_advance_id USING ERRCODE = 'P0002';
    END IF;

    IF v_advance.status <> 'PENDING_APPROVAL' THEN
        RAISE EXCEPTION 'Advance % is already in % status and cannot be approved',
            p_advance_id, v_advance.status USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_actor_info FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_advance.organization_id,
        v_advance.center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR'],
        'approve customer advances'
    );

    v_override_reason := NULLIF(TRIM(COALESCE(p_maker_checker_override_reason, '')), '');
    IF v_advance.requested_by IS NOT NULL AND v_advance.requested_by = p_actor_id THEN
        SELECT COUNT(*)::int INTO v_other_approvers
        FROM public.users u
        WHERE u.organization_id = v_advance.organization_id
          AND UPPER(COALESCE(u.status, '')) = 'ACTIVE'
          AND COALESCE(NULLIF(UPPER(TRIM(COALESCE(u.user_role, ''))), ''), UPPER(TRIM(COALESCE(u.role, ''))))
              IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR')
          AND u.id <> p_actor_id;

        IF v_actor_info.effective_role NOT IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER') AND v_other_approvers > 0 THEN
            RAISE EXCEPTION 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN: Requester % cannot self-approve when other approvers exist',
                p_actor_id USING ERRCODE = '42501';
        END IF;

        IF v_override_reason IS NULL OR LENGTH(v_override_reason) < 5 THEN
            RAISE EXCEPTION 'MAKER_CHECKER_OVERRIDE_REASON_REQUIRED: Self-approval exception requires explicit audit reason (min 5 chars)'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    v_final_amount := COALESCE(p_approved_amount, v_advance.requested_amount, v_advance.principal_amount);
    IF v_final_amount IS NULL OR v_final_amount <= 0.00 THEN
        RAISE EXCEPTION 'Approved amount must be strictly greater than 0.00' USING ERRCODE = '22003';
    END IF;
    IF v_advance.requested_amount IS NOT NULL AND v_final_amount > ROUND(v_advance.requested_amount * 1.05, 2) THEN
        RAISE EXCEPTION 'Approved amount % exceeds allowed tolerance above requested amount %',
            v_final_amount, v_advance.requested_amount USING ERRCODE = '22003';
    END IF;

    UPDATE public.customer_advances
    SET status = 'APPROVED',
        principal_amount = v_final_amount,
        approved_amount = v_final_amount,
        outstanding_amount = 0.00,
        approved_by = p_actor_id,
        approved_at = NOW(),
        maker_checker_override_reason = v_override_reason,
        updated_at = NOW()
    WHERE id = p_advance_id;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_advance.organization_id, v_advance.center_id, p_actor_id, 'ADVANCE_APPROVED',
        'CUSTOMER_ADVANCE', p_advance_id,
        jsonb_build_object(
            'approvedAmount', v_final_amount,
            'makerCheckerOverrideReason', v_override_reason
        )
    );

    SELECT jsonb_build_object(
        'advanceId', p_advance_id,
        'organizationId', v_advance.organization_id,
        'customerId', v_advance.customer_id,
        'status', 'APPROVED',
        'approvedAmount', v_final_amount,
        'outstandingAmount', 0.00,
        'approvedBy', p_actor_id,
        'approvedAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.approve_customer_advance(UUID, UUID, NUMERIC, TEXT) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.approve_customer_advance(UUID, UUID, NUMERIC, TEXT) TO authenticated, service_role;

-- 8C. Reject Customer Advance (Does NOT Mutate Ledger)
CREATE OR REPLACE FUNCTION public.reject_customer_advance(
    p_advance_id UUID,
    p_actor_id UUID,
    p_rejection_reason TEXT
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_advance RECORD;
    v_result JSONB;
BEGIN
    IF p_rejection_reason IS NULL OR LENGTH(TRIM(p_rejection_reason)) < 3 THEN
        RAISE EXCEPTION 'Rejection reason is mandatory (minimum 3 characters)' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_advance FROM public.customer_advances WHERE id = p_advance_id FOR UPDATE;
    IF v_advance.id IS NULL THEN
        RAISE EXCEPTION 'Customer advance % does not exist', p_advance_id USING ERRCODE = 'P0002';
    END IF;

    IF v_advance.status NOT IN ('PENDING_APPROVAL', 'APPROVED') THEN
        RAISE EXCEPTION 'Advance % is in % status and cannot be rejected',
            p_advance_id, v_advance.status USING ERRCODE = '22000';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_advance.organization_id,
        v_advance.center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR'],
        'reject customer advances'
    );

    UPDATE public.customer_advances
    SET status = 'REJECTED',
        rejection_reason = TRIM(p_rejection_reason),
        rejected_by = p_actor_id,
        rejected_at = NOW(),
        outstanding_amount = 0.00,
        updated_at = NOW()
    WHERE id = p_advance_id;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_advance.organization_id, v_advance.center_id, p_actor_id, 'CUSTOMER_ADVANCE_REJECTED',
        'CUSTOMER_ADVANCE', p_advance_id,
        jsonb_build_object('reason', TRIM(p_rejection_reason), 'status', 'REJECTED')
    );

    SELECT jsonb_build_object(
        'advanceId', p_advance_id,
        'organizationId', v_advance.organization_id,
        'status', 'REJECTED',
        'rejectionReason', TRIM(p_rejection_reason),
        'rejectedBy', p_actor_id,
        'rejectedAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.reject_customer_advance(UUID, UUID, TEXT) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.reject_customer_advance(UUID, UUID, TEXT) TO authenticated, service_role;

-- 8D. Disburse Approved Advance (APPROVED -> ACTIVE, atomic ledger debit + cashbook outflow + receipt)
CREATE OR REPLACE FUNCTION public.disburse_customer_advance(
    p_advance_id UUID,
    p_actor_id UUID,
    p_disbursement_channel VARCHAR(30) DEFAULT 'CASH',
    p_disbursement_reference VARCHAR(120) DEFAULT NULL,
    p_advance_date DATE DEFAULT NULL,
    p_idempotency_key VARCHAR(128) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_advance RECORD;
    v_customer RECORD;
    v_ledger_account RECORD;
    v_existing_txn RECORD;
    v_amount NUMERIC(12,2);
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_channel VARCHAR(30);
    v_advance_date DATE;
    v_idempotency_key VARCHAR(128);
    v_receipt_number VARCHAR(64);
    v_ledger_txn_id UUID;
    v_result JSONB;
BEGIN
    SELECT * INTO v_advance FROM public.customer_advances WHERE id = p_advance_id FOR UPDATE;
    IF v_advance.id IS NULL THEN
        RAISE EXCEPTION 'Customer advance % does not exist', p_advance_id USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_advance.organization_id,
        v_advance.center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT'],
        'disburse customer advances'
    );

    v_idempotency_key := COALESCE(NULLIF(TRIM(p_idempotency_key), ''), 'ADV-DISB-' || p_advance_id::text);

    IF v_advance.status = 'ACTIVE' AND v_advance.ledger_transaction_id IS NOT NULL THEN
        SELECT * INTO v_existing_txn
        FROM public.ledger_transactions
        WHERE id = v_advance.ledger_transaction_id
          AND organization_id = v_advance.organization_id;

        SELECT jsonb_build_object(
            'advanceId', v_advance.id,
            'ledgerTransactionId', v_advance.ledger_transaction_id,
            'customerId', v_advance.customer_id,
            'centerId', v_advance.center_id,
            'principalAmount', v_advance.principal_amount,
            'outstandingAmount', v_advance.outstanding_amount,
            'balanceAfter', COALESCE(v_existing_txn.balance_after, 0.00),
            'newBalance', COALESCE(v_existing_txn.balance_after, 0.00),
            'receiptNumber', v_advance.disbursement_receipt_number,
            'status', v_advance.status,
            'isIdempotentReplay', TRUE,
            'disbursedAt', v_advance.disbursed_at
        ) INTO v_result;
        RETURN v_result;
    END IF;

    IF v_advance.status <> 'APPROVED' THEN
        RAISE EXCEPTION 'Only APPROVED advances can be disbursed (current status: %)',
            v_advance.status USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_existing_txn
    FROM public.ledger_transactions
    WHERE organization_id = v_advance.organization_id
      AND idempotency_key = v_idempotency_key
    LIMIT 1;
    IF v_existing_txn.id IS NOT NULL THEN
        SELECT jsonb_build_object(
            'advanceId', v_advance.id,
            'ledgerTransactionId', v_existing_txn.id,
            'customerId', v_advance.customer_id,
            'centerId', v_advance.center_id,
            'principalAmount', v_existing_txn.amount,
            'outstandingAmount', v_advance.outstanding_amount,
            'balanceAfter', v_existing_txn.balance_after,
            'newBalance', v_existing_txn.balance_after,
            'receiptNumber', v_advance.disbursement_receipt_number,
            'status', v_advance.status,
            'isIdempotentReplay', TRUE,
            'disbursedAt', v_existing_txn.created_at
        ) INTO v_result;
        RETURN v_result;
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = v_advance.customer_id AND organization_id = v_advance.organization_id;
    IF v_customer.id IS NULL OR v_customer.is_deleted = TRUE OR v_customer.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Customer % is not active or has been soft-deleted', v_advance.customer_id USING ERRCODE = '22000';
    END IF;

    v_channel := UPPER(COALESCE(NULLIF(TRIM(p_disbursement_channel), ''), 'CASH'));
    IF v_channel NOT IN ('CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE') THEN
        RAISE EXCEPTION 'Invalid disbursement_channel %', v_channel USING ERRCODE = '22023';
    END IF;

    v_amount := COALESCE(v_advance.approved_amount, v_advance.principal_amount);
    IF v_amount IS NULL OR v_amount <= 0.00 THEN
        RAISE EXCEPTION 'Approved advance amount must be positive' USING ERRCODE = '22003';
    END IF;

    v_advance_date := COALESCE(p_advance_date, v_advance.advance_date, CURRENT_DATE);
    v_receipt_number := COALESCE(
        v_advance.disbursement_receipt_number,
        'ADV-RCPT-' || TO_CHAR(v_advance_date, 'YYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(p_advance_id::text, '-', ''), 1, 8))
    );

    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = v_advance.customer_id
      AND organization_id = v_advance.organization_id
    FOR UPDATE;

    IF v_ledger_account.id IS NULL THEN
        v_prev_balance := 0.00;
        v_new_balance := 0.00 - v_amount;
        INSERT INTO public.customer_ledger_accounts (
            customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
        ) VALUES (
            v_advance.customer_id, v_advance.organization_id, 'INR', v_new_balance, 'ACTIVE', NOW(), NOW()
        ) RETURNING * INTO v_ledger_account;
    ELSE
        v_prev_balance := v_ledger_account.current_balance;
        v_new_balance := v_prev_balance - v_amount;
        UPDATE public.customer_ledger_accounts
        SET current_balance = v_new_balance,
            last_transaction_at = NOW(),
            updated_at = NOW()
        WHERE id = v_ledger_account.id;
    END IF;

    v_ledger_txn_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.ledger_transactions (
        id, organization_id, center_id, customer_id, transaction_type,
        direction, amount, balance_after, reference_entity, reference_id,
        description, idempotency_key, created_by, created_at
    ) VALUES (
        v_ledger_txn_id, v_advance.organization_id, v_advance.center_id, v_advance.customer_id, 'CUSTOMER_ADVANCE_DEBIT',
        'DEBIT', v_amount, v_new_balance, 'CUSTOMER_ADVANCE', p_advance_id,
        TRIM('Advance Disbursement (' || COALESCE(v_advance.advance_number, SUBSTRING(p_advance_id::text, 1, 8)) || '): ' || COALESCE(v_advance.reason, '')),
        v_idempotency_key, p_actor_id, NOW()
    );

    INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
    VALUES
        (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'DEBIT', v_amount),
        (v_ledger_txn_id, v_advance.center_id, 'CASH_BANK', 'CREDIT', v_amount);

    INSERT INTO public.dairy_cash_bank_entries (
        organization_id, center_id, entry_date, entry_type, payment_channel, direction,
        amount, reference_entity, reference_id, payment_reference,
        description, idempotency_key, actor_id, occurred_at
    ) VALUES (
        v_advance.organization_id, v_advance.center_id, v_advance_date, 'ADVANCE_DISBURSEMENT', v_channel, 'OUTFLOW',
        v_amount, 'CUSTOMER_ADVANCE', p_advance_id, p_disbursement_reference,
        'Advance Disbursed (' || COALESCE(v_advance.advance_number, SUBSTRING(p_advance_id::text, 1, 8)) || ')',
        'CASH-OUT-ADV-' || v_idempotency_key, p_actor_id, NOW()
    );

    UPDATE public.customer_advances
    SET status = 'ACTIVE',
        advance_date = v_advance_date,
        principal_amount = v_amount,
        outstanding_amount = v_amount,
        disbursed_by = p_actor_id,
        disbursed_at = NOW(),
        disbursement_channel = v_channel,
        disbursement_reference = p_disbursement_reference,
        disbursement_receipt_number = v_receipt_number,
        ledger_transaction_id = v_ledger_txn_id,
        updated_at = NOW()
    WHERE id = p_advance_id;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_advance.organization_id, v_advance.center_id, p_actor_id, 'CUSTOMER_ADVANCE_DISBURSED',
        'CUSTOMER_ADVANCE', p_advance_id,
        jsonb_build_object(
            'amount', v_amount,
            'previousBalance', v_prev_balance,
            'newBalance', v_new_balance,
            'channel', v_channel,
            'receiptNumber', v_receipt_number,
            'ledgerTransactionId', v_ledger_txn_id
        )
    );

    SELECT jsonb_build_object(
        'advanceId', p_advance_id,
        'ledgerTransactionId', v_ledger_txn_id,
        'customerId', v_advance.customer_id,
        'centerId', v_advance.center_id,
        'principalAmount', v_amount,
        'outstandingAmount', v_amount,
        'previousBalance', v_prev_balance,
        'newBalance', v_new_balance,
        'balanceAfter', v_new_balance,
        'receiptNumber', v_receipt_number,
        'status', 'ACTIVE',
        'isIdempotentReplay', FALSE,
        'disbursedAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR) TO authenticated, service_role;

-- 8E. Post Customer Advance (Direct Atomic Disbursement with org/role/receipt parity & balanceAfter)
CREATE OR REPLACE FUNCTION public.post_customer_advance(
    p_customer_id UUID,
    p_center_id UUID,
    p_actor_id UUID,
    p_amount NUMERIC(12,2),
    p_reason TEXT,
    p_recovery_type VARCHAR(30) DEFAULT 'MONTHLY_BILL_DEDUCTION',
    p_idempotency_key VARCHAR(128) DEFAULT NULL,
    p_advance_date DATE DEFAULT CURRENT_DATE,
    p_disbursement_channel VARCHAR(30) DEFAULT 'CASH',
    p_disbursement_reference VARCHAR(120) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_customer RECORD;
    v_center RECORD;
    v_existing_txn RECORD;
    v_ledger_account RECORD;
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_advance_id UUID;
    v_advance_date DATE;
    v_advance_number VARCHAR(60);
    v_receipt_number VARCHAR(64);
    v_channel VARCHAR(30);
    v_ledger_txn_id UUID;
    v_idempotency_key VARCHAR(128);
    v_result JSONB;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0.00 THEN
        RAISE EXCEPTION 'Advance amount must be strictly greater than 0.00' USING ERRCODE = '22003';
    END IF;

    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
        RAISE EXCEPTION 'A valid advance reason is mandatory (minimum 3 characters)' USING ERRCODE = '22023';
    END IF;

    IF COALESCE(p_recovery_type, 'MONTHLY_BILL_DEDUCTION') NOT IN ('MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS', 'MANUAL') THEN
        RAISE EXCEPTION 'Invalid recovery_type %', p_recovery_type USING ERRCODE = '22023';
    END IF;

    v_channel := UPPER(COALESCE(NULLIF(TRIM(p_disbursement_channel), ''), 'CASH'));
    IF v_channel NOT IN ('CASH', 'BANK_TRANSFER', 'UPI', 'CHEQUE') THEN
        RAISE EXCEPTION 'Invalid disbursement_channel %', v_channel USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF v_customer.id IS NULL OR v_customer.is_deleted = TRUE OR v_customer.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Customer % is not active or has been soft-deleted', p_customer_id USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_center FROM public.dairy_centers WHERE id = p_center_id;
    IF v_center.id IS NULL OR v_center.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Center % is not active', p_center_id USING ERRCODE = '22000';
    END IF;

    IF v_customer.organization_id <> v_center.organization_id THEN
        RAISE EXCEPTION 'Cross-organization advance disbursement is strictly prohibited' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_center.organization_id,
        p_center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT'],
        'post/disburse customer advances'
    );

    v_advance_date := COALESCE(p_advance_date, CURRENT_DATE);
    v_idempotency_key := COALESCE(
        NULLIF(TRIM(p_idempotency_key), ''),
        'ADV-' || p_customer_id::text || '-' || v_advance_date::text || '-' || ROUND(p_amount, 2)::text
    );

    -- Lock ledger account FIRST to serialize concurrent identical requests
    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = p_customer_id
      AND organization_id = v_center.organization_id
    FOR UPDATE;

    -- Check idempotency inside locked critical section
    SELECT lt.*, ca.id AS advance_id, ca.status AS advance_status, ca.disbursement_receipt_number, ca.advance_number
    INTO v_existing_txn
    FROM public.ledger_transactions lt
    JOIN public.customer_advances ca ON ca.id = lt.reference_id
    WHERE lt.organization_id = v_center.organization_id
      AND lt.idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing_txn.id IS NOT NULL THEN
        SELECT jsonb_build_object(
            'advanceId', v_existing_txn.advance_id,
            'ledgerTransactionId', v_existing_txn.id,
            'organizationId', v_center.organization_id,
            'customerId', v_existing_txn.customer_id,
            'centerId', v_existing_txn.center_id,
            'advanceNumber', v_existing_txn.advance_number,
            'receiptNumber', v_existing_txn.disbursement_receipt_number,
            'principalAmount', v_existing_txn.amount,
            'balanceAfter', v_existing_txn.balance_after,
            'newBalance', v_existing_txn.balance_after,
            'status', v_existing_txn.advance_status,
            'isIdempotentReplay', TRUE,
            'createdAt', v_existing_txn.created_at
        ) INTO v_result;
        RETURN v_result;
    END IF;

    IF v_ledger_account.id IS NULL THEN
        v_prev_balance := 0.00;
        v_new_balance := 0.00 - p_amount;
        INSERT INTO public.customer_ledger_accounts (
            customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
        ) VALUES (
            p_customer_id, v_center.organization_id, 'INR', v_new_balance, 'ACTIVE', NOW(), NOW()
        ) RETURNING * INTO v_ledger_account;
    ELSE
        v_prev_balance := v_ledger_account.current_balance;
        v_new_balance := v_prev_balance - p_amount;
        UPDATE public.customer_ledger_accounts
        SET current_balance = v_new_balance,
            last_transaction_at = NOW(),
            updated_at = NOW()
        WHERE id = v_ledger_account.id;
    END IF;

    v_advance_id := pg_catalog.gen_random_uuid();
    v_ledger_txn_id := pg_catalog.gen_random_uuid();
    v_advance_number := 'ADV-' || TO_CHAR(v_advance_date, 'YYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(v_advance_id::text, '-', ''), 1, 8));
    v_receipt_number := 'ADV-RCPT-' || TO_CHAR(v_advance_date, 'YYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(v_advance_id::text, '-', ''), 1, 8));

    INSERT INTO public.customer_advances (
        id, organization_id, customer_id, center_id, advance_number, advance_date,
        principal_amount, requested_amount, approved_amount, reason,
        recovery_type, total_recovered_amount, outstanding_amount, status,
        approved_by, approved_at, disbursed_by, disbursed_at,
        disbursement_channel, disbursement_reference, disbursement_receipt_number,
        ledger_transaction_id, idempotency_key, created_at, updated_at
    ) VALUES (
        v_advance_id, v_center.organization_id, p_customer_id, p_center_id, v_advance_number, v_advance_date,
        p_amount, p_amount, p_amount, TRIM(p_reason),
        COALESCE(p_recovery_type, 'MONTHLY_BILL_DEDUCTION'), 0.00, p_amount, 'ACTIVE',
        p_actor_id, NOW(), p_actor_id, NOW(),
        v_channel, p_disbursement_reference, v_receipt_number,
        v_ledger_txn_id, v_idempotency_key, NOW(), NOW()
    );

    INSERT INTO public.ledger_transactions (
        id, organization_id, center_id, customer_id, transaction_type,
        direction, amount, balance_after, reference_entity, reference_id,
        description, idempotency_key, created_by, created_at
    ) VALUES (
        v_ledger_txn_id, v_center.organization_id, p_center_id, p_customer_id, 'CUSTOMER_ADVANCE_DEBIT',
        'DEBIT', p_amount, v_new_balance, 'CUSTOMER_ADVANCE', v_advance_id,
        'Customer Advance: ' || TRIM(p_reason), v_idempotency_key, p_actor_id, NOW()
    );

    INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
    VALUES
        (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'DEBIT', p_amount),
        (v_ledger_txn_id, p_center_id, 'CASH_BANK', 'CREDIT', p_amount);

    INSERT INTO public.dairy_cash_bank_entries (
        organization_id, center_id, entry_date, entry_type, payment_channel, direction,
        amount, reference_entity, reference_id, payment_reference,
        description, idempotency_key, actor_id, occurred_at
    ) VALUES (
        v_center.organization_id, p_center_id, v_advance_date, 'ADVANCE_DISBURSEMENT', v_channel, 'OUTFLOW',
        p_amount, 'CUSTOMER_ADVANCE', v_advance_id, p_disbursement_reference,
        'Advance Disbursed (' || v_advance_number || ')',
        'CASH-OUT-ADV-' || v_idempotency_key, p_actor_id, NOW()
    );

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_center.organization_id, p_center_id, p_actor_id, 'CUSTOMER_ADVANCE_DISBURSED',
        'CUSTOMER_ADVANCE', v_advance_id,
        jsonb_build_object(
            'amount', p_amount,
            'previousBalance', v_prev_balance,
            'newBalance', v_new_balance,
            'receiptNumber', v_receipt_number,
            'reason', TRIM(p_reason)
        )
    );

    SELECT jsonb_build_object(
        'advanceId', v_advance_id,
        'ledgerTransactionId', v_ledger_txn_id,
        'organizationId', v_center.organization_id,
        'customerId', p_customer_id,
        'customerName', v_customer.full_name,
        'farmerCode', v_customer.farmer_code,
        'centerId', p_center_id,
        'advanceNumber', v_advance_number,
        'principalAmount', p_amount,
        'outstandingAmount', p_amount,
        'recoveredAmount', 0.00,
        'previousBalance', v_prev_balance,
        'newBalance', v_new_balance,
        'balanceAfter', v_new_balance,
        'reason', TRIM(p_reason),
        'status', 'ACTIVE',
        'recoveryType', COALESCE(p_recovery_type, 'MONTHLY_BILL_DEDUCTION'),
        'disbursedBy', p_actor_id,
        'receiptNumber', v_receipt_number,
        'isIdempotentReplay', FALSE,
        'disbursedAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR) TO authenticated, service_role;

-- 8F. Recover Customer Advance (Creates recovery record, prevents over-recovery & double ledger debit on BILL_DEDUCTION)
CREATE OR REPLACE FUNCTION public.recover_customer_advance(
    p_advance_id UUID,
    p_actor_id UUID,
    p_recovery_amount NUMERIC(12,2),
    p_idempotency_key VARCHAR(128) DEFAULT NULL,
    p_notes TEXT DEFAULT NULL,
    p_recovery_mode VARCHAR(30) DEFAULT 'MANUAL_CASH',
    p_reference_bill_id UUID DEFAULT NULL,
    p_reference_number VARCHAR(120) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_advance RECORD;
    v_bill RECORD;
    v_ledger_account RECORD;
    v_existing_rec RECORD;
    v_prev_balance NUMERIC(12,2) := 0.00;
    v_new_balance NUMERIC(12,2) := 0.00;
    v_new_recovered NUMERIC(12,2);
    v_new_outstanding NUMERIC(12,2);
    v_new_status VARCHAR(20);
    v_mode VARCHAR(30);
    v_ledger_txn_id UUID := NULL;
    v_cash_entry_id UUID := NULL;
    v_recovery_id UUID;
    v_idempotency_key VARCHAR(128);
    v_result JSONB;
BEGIN
    IF p_recovery_amount IS NULL OR p_recovery_amount <= 0.00 THEN
        RAISE EXCEPTION 'Recovery amount must be strictly greater than 0.00' USING ERRCODE = '22003';
    END IF;

    v_mode := UPPER(COALESCE(NULLIF(TRIM(p_recovery_mode), ''), 'MANUAL_CASH'));
    IF v_mode NOT IN ('BILL_DEDUCTION', 'MANUAL_CASH', 'MANUAL_ONLINE', 'LEDGER_OFFSET') THEN
        RAISE EXCEPTION 'Invalid recovery_mode %', v_mode USING ERRCODE = '22023';
    END IF;

    -- Lock advance row FIRST to serialize concurrent recoveries & over-recovery checks
    SELECT * INTO v_advance FROM public.customer_advances WHERE id = p_advance_id FOR UPDATE;
    IF v_advance.id IS NULL THEN
        RAISE EXCEPTION 'Customer advance % does not exist', p_advance_id USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_advance.organization_id,
        v_advance.center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT'],
        'recover customer advances'
    );

    v_idempotency_key := COALESCE(
        NULLIF(TRIM(p_idempotency_key), ''),
        'REC-' || p_advance_id::text || '-' || ROUND(p_recovery_amount, 2)::text || '-' || CURRENT_DATE::text
    );

    -- Check idempotency INSIDE locked transaction section
    SELECT * INTO v_existing_rec
    FROM public.customer_advance_recoveries
    WHERE organization_id = v_advance.organization_id
      AND idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing_rec.id IS NOT NULL THEN
        SELECT jsonb_build_object(
            'recoveryId', v_existing_rec.id,
            'advanceId', v_existing_rec.advance_id,
            'ledgerTransactionId', v_existing_rec.ledger_transaction_id,
            'cashLedgerEntryId', v_existing_rec.cash_ledger_entry_id,
            'recoveredAmount', v_existing_rec.amount,
            'totalRecoveredAmount', v_advance.total_recovered_amount,
            'outstandingAmount', v_advance.outstanding_amount,
            'status', v_advance.status,
            'recoveryMode', v_existing_rec.recovery_mode,
            'isIdempotentReplay', TRUE,
            'recoveredAt', v_existing_rec.recovered_at
        ) INTO v_result;
        RETURN v_result;
    END IF;

    IF v_advance.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Only ACTIVE advances can be recovered (current status: %)',
            v_advance.status USING ERRCODE = '22000';
    END IF;

    IF p_recovery_amount > v_advance.outstanding_amount THEN
        RAISE EXCEPTION 'OVER_RECOVERY_PROHIBITED: Recovery amount % exceeds outstanding balance %',
            p_recovery_amount, v_advance.outstanding_amount USING ERRCODE = '22003';
    END IF;

    IF p_reference_bill_id IS NOT NULL THEN
        SELECT * INTO v_bill
        FROM public.monthly_bills
        WHERE id = p_reference_bill_id
          AND organization_id = v_advance.organization_id;
        IF v_bill.id IS NULL THEN
            RAISE EXCEPTION 'Referenced monthly bill % not found in organization %',
                p_reference_bill_id, v_advance.organization_id USING ERRCODE = 'P0002';
        END IF;
        IF v_bill.bill_status = 'CANCELLED' THEN
            RAISE EXCEPTION 'Cannot recover advance against a CANCELLED bill %', p_reference_bill_id USING ERRCODE = '22000';
        END IF;
    ELSIF v_mode = 'BILL_DEDUCTION' THEN
        RAISE EXCEPTION 'reference_bill_id is required when recovery_mode is BILL_DEDUCTION' USING ERRCODE = '22023';
    END IF;

    v_new_recovered := v_advance.total_recovered_amount + p_recovery_amount;
    v_new_outstanding := v_advance.outstanding_amount - p_recovery_amount;
    v_new_status := CASE WHEN v_new_outstanding = 0.00 THEN 'FULLY_RECOVERED' ELSE 'ACTIVE' END;

    IF v_mode IN ('MANUAL_CASH', 'MANUAL_ONLINE') THEN
        SELECT * INTO v_ledger_account
        FROM public.customer_ledger_accounts
        WHERE customer_id = v_advance.customer_id
          AND organization_id = v_advance.organization_id
        FOR UPDATE;

        IF v_ledger_account.id IS NULL THEN
            v_prev_balance := 0.00;
            v_new_balance := p_recovery_amount;
            INSERT INTO public.customer_ledger_accounts (
                customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES (
                v_advance.customer_id, v_advance.organization_id, 'INR', v_new_balance, 'ACTIVE', NOW(), NOW()
            ) RETURNING * INTO v_ledger_account;
        ELSE
            v_prev_balance := v_ledger_account.current_balance;
            v_new_balance := v_prev_balance + p_recovery_amount;
            UPDATE public.customer_ledger_accounts
            SET current_balance = v_new_balance,
                last_transaction_at = NOW(),
                updated_at = NOW()
            WHERE id = v_ledger_account.id;
        END IF;

        v_ledger_txn_id := pg_catalog.gen_random_uuid();
        INSERT INTO public.ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
        ) VALUES (
            v_ledger_txn_id, v_advance.organization_id, v_advance.center_id, v_advance.customer_id, 'ADVANCE_RECOVERY_CREDIT',
            'CREDIT', p_recovery_amount, v_new_balance, 'ADVANCE_RECOVERY', p_advance_id,
            'Advance Repayment (' || v_mode || ') for ' || COALESCE(v_advance.advance_number, SUBSTRING(p_advance_id::text, 1, 8)),
            'LEDGER-ADV-REC-' || v_idempotency_key, p_actor_id, NOW()
        );

        INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
        VALUES
            (v_ledger_txn_id, v_advance.center_id, 'CASH_BANK', 'DEBIT', p_recovery_amount),
            (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'CREDIT', p_recovery_amount);

        v_cash_entry_id := pg_catalog.gen_random_uuid();
        INSERT INTO public.dairy_cash_bank_entries (
            id, organization_id, center_id, entry_date, entry_type, payment_channel, direction,
            amount, reference_entity, reference_id, payment_reference,
            description, idempotency_key, actor_id, occurred_at
        ) VALUES (
            v_cash_entry_id, v_advance.organization_id, v_advance.center_id, CURRENT_DATE,
            'ADVANCE_RECOVERY_RECEIPT',
            CASE WHEN v_mode = 'MANUAL_CASH' THEN 'CASH' ELSE 'ONLINE' END,
            'INFLOW',
            p_recovery_amount, 'ADVANCE_RECOVERY', p_advance_id, p_reference_number,
            'Advance recovery receipt (' || COALESCE(v_advance.advance_number, SUBSTRING(p_advance_id::text, 1, 8)) || ')',
            'CASH-IN-ADV-REC-' || v_idempotency_key, p_actor_id, NOW()
        );
    END IF;

    v_recovery_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.customer_advance_recoveries (
        id, advance_id, organization_id, center_id, customer_id, amount,
        recovery_mode, reference_bill_id, reference_number,
        ledger_transaction_id, cash_ledger_entry_id, idempotency_key,
        recovered_by, recovered_at, notes, status, created_at
    ) VALUES (
        v_recovery_id, p_advance_id, v_advance.organization_id, v_advance.center_id, v_advance.customer_id, p_recovery_amount,
        v_mode, p_reference_bill_id, p_reference_number,
        v_ledger_txn_id, v_cash_entry_id, v_idempotency_key,
        p_actor_id, NOW(), p_notes, 'POSTED', NOW()
    );

    UPDATE public.customer_advances
    SET total_recovered_amount = v_new_recovered,
        outstanding_amount = v_new_outstanding,
        status = v_new_status,
        updated_at = NOW()
    WHERE id = p_advance_id;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_advance.organization_id, v_advance.center_id, p_actor_id, 'ADVANCE_RECOVERED',
        'CUSTOMER_ADVANCE', p_advance_id,
        jsonb_build_object(
            'recoveryId', v_recovery_id,
            'recoverAmount', p_recovery_amount,
            'recoveryMode', v_mode,
            'totalRecovered', v_new_recovered,
            'newOutstanding', v_new_outstanding,
            'newStatus', v_new_status,
            'referenceBillId', p_reference_bill_id
        )
    );

    SELECT jsonb_build_object(
        'recoveryId', v_recovery_id,
        'advanceId', p_advance_id,
        'ledgerTransactionId', v_ledger_txn_id,
        'cashLedgerEntryId', v_cash_entry_id,
        'customerId', v_advance.customer_id,
        'recoveryMode', v_mode,
        'recoveredAmount', p_recovery_amount,
        'totalRecoveredAmount', v_new_recovered,
        'remainingPrincipal', v_new_outstanding,
        'outstandingAmount', v_new_outstanding,
        'status', v_new_status,
        'previousBalance', v_prev_balance,
        'newBalance', v_new_balance,
        'receiptNumber', 'REC-' || UPPER(SUBSTRING(v_recovery_id::text, 1, 8)),
        'isIdempotentReplay', FALSE,
        'recoveredAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT, VARCHAR, UUID, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT, VARCHAR, UUID, VARCHAR) TO authenticated, service_role;

-- 8G. Reverse Bill-Linked Advance Recoveries (Strictly scoped to BILL_DEDUCTION upon bill cancellation; deterministic & idempotent)
CREATE OR REPLACE FUNCTION public.reverse_bill_advance_recoveries(
    p_bill_id UUID,
    p_actor_id UUID,
    p_reason TEXT,
    p_idempotency_key VARCHAR(128) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_bill RECORD;
    v_rec RECORD;
    v_adv RECORD;
    v_base_idem VARCHAR(128);
    v_row_idem VARCHAR(128);
    v_conflict_rec RECORD;
    v_reversed_count INT := 0;
    v_restored_amount NUMERIC(12,2) := 0.00;
    v_new_recovered NUMERIC(12,2);
    v_new_outstanding NUMERIC(12,2);
    v_new_status VARCHAR(20);
    v_adv_ids UUID[] := '{}'::UUID[];
BEGIN
    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
        RAISE EXCEPTION 'Reversal reason is mandatory (minimum 3 characters)' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_bill FROM public.monthly_bills WHERE id = p_bill_id FOR UPDATE;
    IF v_bill.id IS NULL THEN
        RAISE EXCEPTION 'Monthly bill % does not exist', p_bill_id USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_bill.organization_id,
        v_bill.center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT'],
        'reverse bill-linked advance recoveries'
    );

    IF v_bill.bill_status <> 'CANCELLED' THEN
        RAISE EXCEPTION 'BILL_NOT_CANCELLED: Bill % must have status CANCELLED before reversing bill deductions (current: %)',
            p_bill_id, v_bill.bill_status USING ERRCODE = '22000';
    END IF;

    v_base_idem := COALESCE(NULLIF(TRIM(p_idempotency_key), ''), 'BILL-CANCEL-REV-' || p_bill_id::text);

    SELECT id, reference_bill_id INTO v_conflict_rec
    FROM public.customer_advance_recoveries
    WHERE organization_id = v_bill.organization_id
      AND (reversal_idempotency_key = v_base_idem OR reversal_idempotency_key LIKE v_base_idem || ':%')
      AND reference_bill_id IS DISTINCT FROM p_bill_id
    LIMIT 1;
    IF v_conflict_rec.id IS NOT NULL THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Reversal key % is already bound to another bill', v_base_idem USING ERRCODE = '23505';
    END IF;

    -- Deterministic lock order on recoveries (ORDER BY id ASC FOR UPDATE)
    FOR v_rec IN
        SELECT *
        FROM public.customer_advance_recoveries
        WHERE reference_bill_id = p_bill_id
          AND organization_id = v_bill.organization_id
          AND recovery_mode = 'BILL_DEDUCTION'
          AND status = 'POSTED'
        ORDER BY id ASC
        FOR UPDATE
    LOOP
        v_adv_ids := array_append(v_adv_ids, v_rec.advance_id);
    END LOOP;

    IF COALESCE(array_length(v_adv_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object(
            'billId', p_bill_id,
            'reversedCount', 0,
            'restoredAmount', 0.00,
            'isIdempotentReplay', TRUE
        );
    END IF;

    -- Lock distinct advance rows in deterministic UUID order BEFORE mutating balances
    PERFORM id
    FROM public.customer_advances
    WHERE id = ANY(v_adv_ids)
      AND organization_id = v_bill.organization_id
    ORDER BY id ASC
    FOR UPDATE;

    FOR v_rec IN
        SELECT *
        FROM public.customer_advance_recoveries
        WHERE reference_bill_id = p_bill_id
          AND organization_id = v_bill.organization_id
          AND recovery_mode = 'BILL_DEDUCTION'
          AND status = 'POSTED'
        ORDER BY id ASC
    LOOP
        SELECT * INTO v_adv
        FROM public.customer_advances
        WHERE id = v_rec.advance_id
          AND organization_id = v_bill.organization_id;

        v_new_recovered := v_adv.total_recovered_amount - v_rec.amount;
        v_new_outstanding := v_adv.outstanding_amount + v_rec.amount;
        IF v_new_recovered < 0.00 OR v_new_outstanding > v_adv.principal_amount THEN
            RAISE EXCEPTION 'BILL_RECOVERY_REVERSAL_BOUNDS_ERROR on advance %', v_adv.id USING ERRCODE = '22003';
        END IF;

        v_new_status := CASE
            WHEN v_adv.status = 'FULLY_RECOVERED' AND v_new_outstanding > 0.00 THEN 'ACTIVE'
            ELSE v_adv.status
        END;

        v_row_idem := LEFT(v_base_idem || ':' || v_rec.id::text, 128);

        UPDATE public.customer_advance_recoveries
        SET status = 'REVERSED',
            reversed_at = NOW(),
            reversed_by = p_actor_id,
            reversal_reason = TRIM(p_reason),
            reversal_idempotency_key = v_row_idem
        WHERE id = v_rec.id;

        UPDATE public.customer_advances
        SET total_recovered_amount = v_new_recovered,
            outstanding_amount = v_new_outstanding,
            status = v_new_status,
            updated_at = NOW()
        WHERE id = v_adv.id;

        INSERT INTO public.audit_logs (
            organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES (
            v_bill.organization_id, v_adv.center_id, p_actor_id, 'ADVANCE_BILL_RECOVERY_REVERSED',
            'CUSTOMER_ADVANCE', v_adv.id,
            jsonb_build_object(
                'recoveryId', v_rec.id,
                'billId', p_bill_id,
                'restoredAmount', v_rec.amount,
                'newOutstanding', v_new_outstanding,
                'newStatus', v_new_status,
                'reason', TRIM(p_reason)
            )
        );

        v_reversed_count := v_reversed_count + 1;
        v_restored_amount := v_restored_amount + v_rec.amount;
    END LOOP;

    RETURN jsonb_build_object(
        'billId', p_bill_id,
        'reversedCount', v_reversed_count,
        'restoredAmount', v_restored_amount,
        'isIdempotentReplay', FALSE
    );
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR) TO authenticated, service_role;

-- 8H. Reverse Manual Cash/Online Advance Recovery (Compensating ledger debit + cash outflow; preserves immutable history)
CREATE OR REPLACE FUNCTION public.reverse_manual_advance_recovery(
    p_recovery_id UUID,
    p_actor_id UUID,
    p_reason TEXT,
    p_idempotency_key VARCHAR(128)
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_rec RECORD;
    v_adv RECORD;
    v_existing_idem RECORD;
    v_ledger_account RECORD;
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_new_recovered NUMERIC(12,2);
    v_new_outstanding NUMERIC(12,2);
    v_new_status VARCHAR(20);
    v_rev_ledger_id UUID;
    v_rev_cash_id UUID;
    v_idem VARCHAR(128);
BEGIN
    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 3 THEN
        RAISE EXCEPTION 'Reversal reason is mandatory (minimum 3 characters)' USING ERRCODE = '22023';
    END IF;

    v_idem := NULLIF(TRIM(COALESCE(p_idempotency_key, '')), '');
    IF v_idem IS NULL OR LENGTH(v_idem) < 4 THEN
        RAISE EXCEPTION 'reversal idempotency_key (min 4 characters) is mandatory' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_rec FROM public.customer_advance_recoveries WHERE id = p_recovery_id FOR UPDATE;
    IF v_rec.id IS NULL THEN
        RAISE EXCEPTION 'Advance recovery % does not exist', p_recovery_id USING ERRCODE = 'P0002';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_rec.organization_id,
        v_rec.center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT'],
        'reverse manual cash/online advance recoveries'
    );

    SELECT * INTO v_existing_idem
    FROM public.customer_advance_recoveries
    WHERE organization_id = v_rec.organization_id
      AND reversal_idempotency_key = v_idem
    LIMIT 1;
    IF v_existing_idem.id IS NOT NULL THEN
        IF v_existing_idem.id <> p_recovery_id THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Reversal key % already used for another recovery', v_idem USING ERRCODE = '23505';
        END IF;
        SELECT * INTO v_adv FROM public.customer_advances WHERE id = v_rec.advance_id;
        RETURN jsonb_build_object(
            'recoveryId', v_rec.id,
            'advanceId', v_rec.advance_id,
            'status', v_rec.status,
            'restoredAmount', v_rec.amount,
            'outstandingAmount', v_adv.outstanding_amount,
            'reversalLedgerTransactionId', v_rec.reversal_ledger_transaction_id,
            'reversalCashLedgerEntryId', v_rec.reversal_cash_ledger_entry_id,
            'isIdempotentReplay', TRUE
        );
    END IF;

    IF v_rec.recovery_mode NOT IN ('MANUAL_CASH', 'MANUAL_ONLINE') THEN
        RAISE EXCEPTION 'INVALID_RECOVERY_MODE: Recovery % has mode %; use bill cancellation for BILL_DEDUCTION reversals',
            p_recovery_id, v_rec.recovery_mode USING ERRCODE = '22023';
    END IF;

    IF v_rec.status = 'REVERSED' THEN
        RAISE EXCEPTION 'ALREADY_REVERSED: Recovery % was already reversed under another idempotency key',
            p_recovery_id USING ERRCODE = '23505';
    END IF;

    SELECT * INTO v_adv
    FROM public.customer_advances
    WHERE id = v_rec.advance_id
      AND organization_id = v_rec.organization_id
    FOR UPDATE;

    v_new_recovered := v_adv.total_recovered_amount - v_rec.amount;
    v_new_outstanding := v_adv.outstanding_amount + v_rec.amount;
    IF v_new_recovered < 0.00 OR v_new_outstanding > v_adv.principal_amount THEN
        RAISE EXCEPTION 'MANUAL_RECOVERY_REVERSAL_BOUNDS_ERROR on advance %', v_adv.id USING ERRCODE = '22003';
    END IF;
    v_new_status := CASE
        WHEN v_adv.status = 'FULLY_RECOVERED' AND v_new_outstanding > 0.00 THEN 'ACTIVE'
        ELSE v_adv.status
    END;

    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = v_rec.customer_id
      AND organization_id = v_rec.organization_id
    FOR UPDATE;

    IF v_ledger_account.id IS NULL THEN
        v_prev_balance := 0.00;
        v_new_balance := 0.00 - v_rec.amount;
        INSERT INTO public.customer_ledger_accounts (
            customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
        ) VALUES (
            v_rec.customer_id, v_rec.organization_id, 'INR', v_new_balance, 'ACTIVE', NOW(), NOW()
        ) RETURNING * INTO v_ledger_account;
    ELSE
        v_prev_balance := v_ledger_account.current_balance;
        v_new_balance := v_prev_balance - v_rec.amount;
        UPDATE public.customer_ledger_accounts
        SET current_balance = v_new_balance,
            last_transaction_at = NOW(),
            updated_at = NOW()
        WHERE id = v_ledger_account.id;
    END IF;

    v_rev_ledger_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.ledger_transactions (
        id, organization_id, center_id, customer_id, transaction_type,
        direction, amount, balance_after, reference_entity, reference_id,
        description, idempotency_key, created_by, created_at
    ) VALUES (
        v_rev_ledger_id, v_rec.organization_id, v_rec.center_id, v_rec.customer_id, 'ADVANCE_RECOVERY_REVERSAL_DEBIT',
        'DEBIT', v_rec.amount, v_new_balance, 'ADVANCE_RECOVERY', v_rec.id,
        'Advance Recovery Reversal (' || v_rec.recovery_mode || '): ' || TRIM(p_reason),
        'LEDGER-ADV-REV-' || v_idem, p_actor_id, NOW()
    );

    INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
    VALUES
        (v_rev_ledger_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'DEBIT', v_rec.amount),
        (v_rev_ledger_id, v_rec.center_id, 'CASH_BANK', 'CREDIT', v_rec.amount);

    v_rev_cash_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.dairy_cash_bank_entries (
        id, organization_id, center_id, entry_date, entry_type, payment_channel, direction,
        amount, reference_entity, reference_id, payment_reference,
        description, idempotency_key, actor_id, occurred_at
    ) VALUES (
        v_rev_cash_id, v_rec.organization_id, v_rec.center_id, CURRENT_DATE,
        'ADVANCE_RECOVERY_REVERSAL',
        CASE WHEN v_rec.recovery_mode = 'MANUAL_CASH' THEN 'CASH' ELSE 'ONLINE' END,
        'OUTFLOW',
        v_rec.amount, 'ADVANCE_RECOVERY', v_rec.id, v_rec.reference_number,
        'Advance recovery reversal (' || COALESCE(v_adv.advance_number, SUBSTRING(v_adv.id::text, 1, 8)) || '): ' || TRIM(p_reason),
        'CASH-OUT-ADV-REV-' || v_idem, p_actor_id, NOW()
    );

    UPDATE public.customer_advance_recoveries
    SET status = 'REVERSED',
        reversed_at = NOW(),
        reversed_by = p_actor_id,
        reversal_reason = TRIM(p_reason),
        reversal_idempotency_key = v_idem,
        reversal_ledger_transaction_id = v_rev_ledger_id,
        reversal_cash_ledger_entry_id = v_rev_cash_id
    WHERE id = v_rec.id;

    UPDATE public.customer_advances
    SET total_recovered_amount = v_new_recovered,
        outstanding_amount = v_new_outstanding,
        status = v_new_status,
        updated_at = NOW()
    WHERE id = v_adv.id;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_rec.organization_id, v_rec.center_id, p_actor_id, 'ADVANCE_MANUAL_RECOVERY_REVERSED',
        'CUSTOMER_ADVANCE', v_adv.id,
        jsonb_build_object(
            'recoveryId', v_rec.id,
            'restoredAmount', v_rec.amount,
            'newOutstanding', v_new_outstanding,
            'newStatus', v_new_status,
            'reversalLedgerTransactionId', v_rev_ledger_id,
            'reversalCashLedgerEntryId', v_rev_cash_id,
            'reason', TRIM(p_reason)
        )
    );

    RETURN jsonb_build_object(
        'recoveryId', v_rec.id,
        'advanceId', v_rec.advance_id,
        'status', 'REVERSED',
        'restoredAmount', v_rec.amount,
        'outstandingAmount', v_new_outstanding,
        'advanceStatus', v_new_status,
        'balanceAfter', v_new_balance,
        'reversalLedgerTransactionId', v_rev_ledger_id,
        'reversalCashLedgerEntryId', v_rev_cash_id,
        'isIdempotentReplay', FALSE
    );
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR) TO authenticated, service_role;

-- 8I. Sync Sibling 019 Tier B Stored Procedures (NUMERIC(12,2) + role/org isolation parity)
CREATE OR REPLACE FUNCTION public.post_customer_deduction(
    p_customer_id UUID,
    p_center_id UUID,
    p_actor_id UUID,
    p_category VARCHAR(50),
    p_amount NUMERIC(12,2),
    p_description TEXT,
    p_supporting_reference VARCHAR(100) DEFAULT NULL,
    p_idempotency_key VARCHAR(128) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_customer RECORD;
    v_center RECORD;
    v_ledger_account RECORD;
    v_existing_txn RECORD;
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_deduction_id UUID;
    v_ledger_txn_id UUID;
    v_idempotency_key VARCHAR(128);
    v_result JSONB;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0.00 THEN
        RAISE EXCEPTION 'Deduction amount must be strictly positive' USING ERRCODE = '22003';
    END IF;

    IF p_category NOT IN ('VETERINARY_MEDICINE', 'AI_BREEDING_CHARGE', 'CATTLE_INSURANCE', 'MEMBERSHIP_FEE', 'OTHER', 'EQUIPMENT_MAINTENANCE', 'SUPPLY_CHARGE') THEN
        RAISE EXCEPTION 'Invalid deduction category %', p_category USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF v_customer.id IS NULL OR v_customer.is_deleted = TRUE OR v_customer.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Customer % is not active or has been deleted', p_customer_id USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_center FROM public.dairy_centers WHERE id = p_center_id;
    IF v_center.id IS NULL OR v_center.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Center % is not active', p_center_id USING ERRCODE = '22000';
    END IF;

    IF v_customer.organization_id <> v_center.organization_id THEN
        RAISE EXCEPTION 'Cross-organization deduction is strictly prohibited' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_center.organization_id,
        p_center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR', 'ACCOUNTANT'],
        'post customer deductions'
    );

    v_idempotency_key := COALESCE(
        NULLIF(TRIM(p_idempotency_key), ''),
        'DED-' || p_customer_id::text || '-' || p_category || '-' || CURRENT_DATE::text || '-' || ROUND(p_amount, 2)::text
    );

    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = p_customer_id
      AND organization_id = v_center.organization_id
    FOR UPDATE;

    SELECT lt.*, cd.id AS deduction_id, cd.deduction_category
    INTO v_existing_txn
    FROM public.ledger_transactions lt
    JOIN public.customer_deductions cd ON cd.id = lt.reference_id
    WHERE lt.organization_id = v_center.organization_id
      AND lt.idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing_txn.id IS NOT NULL THEN
        SELECT jsonb_build_object(
            'deductionId', v_existing_txn.deduction_id,
            'ledgerTransactionId', v_existing_txn.id,
            'customerId', v_existing_txn.customer_id,
            'category', v_existing_txn.deduction_category,
            'amount', v_existing_txn.amount,
            'balanceAfter', v_existing_txn.balance_after,
            'isIdempotentReplay', TRUE,
            'createdAt', v_existing_txn.created_at
        ) INTO v_result;
        RETURN v_result;
    END IF;

    IF v_ledger_account.id IS NULL THEN
        v_prev_balance := 0.00;
        v_new_balance := 0.00 - p_amount;
        INSERT INTO public.customer_ledger_accounts (
            customer_id, organization_id, currency, current_balance, last_transaction_at, updated_at
        ) VALUES (
            p_customer_id, v_center.organization_id, 'INR', v_new_balance, NOW(), NOW()
        ) RETURNING * INTO v_ledger_account;
    ELSE
        v_prev_balance := v_ledger_account.current_balance;
        v_new_balance := v_prev_balance - p_amount;
        UPDATE public.customer_ledger_accounts
        SET current_balance = v_new_balance,
            last_transaction_at = NOW(),
            updated_at = NOW()
        WHERE id = v_ledger_account.id;
    END IF;

    v_deduction_id := pg_catalog.gen_random_uuid();
    v_ledger_txn_id := pg_catalog.gen_random_uuid();

    INSERT INTO public.ledger_transactions (
        id, organization_id, center_id, customer_id, transaction_type,
        direction, amount, balance_after, reference_entity, reference_id,
        description, idempotency_key, created_by, created_at
    ) VALUES (
        v_ledger_txn_id, v_center.organization_id, p_center_id, p_customer_id, 'AUTHORIZED_DEDUCTION_DEBIT',
        'DEBIT', p_amount, v_new_balance, 'CUSTOMER_DEDUCTION', v_deduction_id,
        'Authorized Deduction [' || p_category || ']: ' || COALESCE(p_description, ''),
        v_idempotency_key, p_actor_id, NOW()
    );

    INSERT INTO public.customer_deductions (
        id, customer_id, center_id, deduction_category, amount,
        description, supporting_reference, status, approved_by,
        ledger_transaction_id, created_at
    ) VALUES (
        v_deduction_id, p_customer_id, p_center_id, p_category, p_amount,
        p_description, p_supporting_reference, 'POSTED', p_actor_id,
        v_ledger_txn_id, NOW()
    );

    INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
    VALUES
        (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'DEBIT', p_amount),
        (v_ledger_txn_id, p_center_id, 'DEDUCTION_INCOME', 'CREDIT', p_amount);

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_center.organization_id, p_center_id, p_actor_id, 'CUSTOMER_DEDUCTION_POSTED',
        'CUSTOMER_DEDUCTION', v_deduction_id,
        jsonb_build_object(
            'category', p_category,
            'amount', p_amount,
            'previousBalance', v_prev_balance,
            'newBalance', v_new_balance,
            'description', p_description
        )
    );

    SELECT jsonb_build_object(
        'deductionId', v_deduction_id,
        'ledgerTransactionId', v_ledger_txn_id,
        'customerId', p_customer_id,
        'category', p_category,
        'amount', p_amount,
        'previousBalance', v_prev_balance,
        'newBalance', v_new_balance,
        'description', p_description,
        'supportingReference', p_supporting_reference,
        'receiptNumber', 'DED-' || UPPER(SUBSTRING(v_deduction_id::text, 1, 8)),
        'isIdempotentReplay', FALSE,
        'createdAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.post_customer_opening_balance(
    p_customer_id UUID,
    p_center_id UUID,
    p_actor_id UUID,
    p_amount NUMERIC(12,2),
    p_direction VARCHAR(10),
    p_opening_date DATE DEFAULT CURRENT_DATE,
    p_supporting_reference VARCHAR(100) DEFAULT NULL,
    p_idempotency_key VARCHAR(128) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_customer RECORD;
    v_center RECORD;
    v_existing_ob RECORD;
    v_ledger_account RECORD;
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_txn_type VARCHAR(40);
    v_ledger_txn_id UUID;
    v_idempotency_key VARCHAR(128);
    v_result JSONB;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0.00 THEN
        RAISE EXCEPTION 'Opening balance amount must be strictly greater than 0.00' USING ERRCODE = '22003';
    END IF;

    IF p_direction NOT IN ('CREDIT', 'DEBIT') THEN
        RAISE EXCEPTION 'Opening balance direction must be CREDIT or DEBIT' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF v_customer.id IS NULL OR v_customer.is_deleted = TRUE OR v_customer.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Customer % is not active or has been deleted', p_customer_id USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_center FROM public.dairy_centers WHERE id = p_center_id;
    IF v_center.id IS NULL OR v_center.organization_id <> v_customer.organization_id THEN
        RAISE EXCEPTION 'Cross-organization or invalid center for opening balance' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_center.organization_id,
        p_center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'ACCOUNTANT'],
        'initialize customer opening balances'
    );

    v_idempotency_key := COALESCE(NULLIF(TRIM(p_idempotency_key), ''), 'OB-' || p_customer_id::text || '-' || p_direction);

    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = p_customer_id
      AND organization_id = v_center.organization_id
    FOR UPDATE;

    SELECT * INTO v_existing_ob
    FROM public.ledger_transactions
    WHERE customer_id = p_customer_id
      AND organization_id = v_center.organization_id
      AND transaction_type IN ('OPENING_BALANCE_CREDIT', 'OPENING_BALANCE_DEBIT')
    LIMIT 1;

    IF v_existing_ob.id IS NOT NULL THEN
        RAISE EXCEPTION 'OPENING_BALANCE_EXISTS: Customer % already has a finalized opening balance (Txn %)',
            p_customer_id, v_existing_ob.id USING ERRCODE = '23505';
    END IF;

    IF p_direction = 'CREDIT' THEN
        v_txn_type := 'OPENING_BALANCE_CREDIT';
        v_prev_balance := COALESCE(v_ledger_account.current_balance, 0.00);
        v_new_balance := v_prev_balance + p_amount;
    ELSE
        v_txn_type := 'OPENING_BALANCE_DEBIT';
        v_prev_balance := COALESCE(v_ledger_account.current_balance, 0.00);
        v_new_balance := v_prev_balance - p_amount;
    END IF;

    IF v_ledger_account.id IS NULL THEN
        INSERT INTO public.customer_ledger_accounts (
            customer_id, organization_id, currency, current_balance, last_transaction_at, updated_at
        ) VALUES (
            p_customer_id, v_center.organization_id, 'INR', v_new_balance, NOW(), NOW()
        ) RETURNING * INTO v_ledger_account;
    ELSE
        UPDATE public.customer_ledger_accounts
        SET current_balance = v_new_balance,
            last_transaction_at = NOW(),
            updated_at = NOW()
        WHERE id = v_ledger_account.id;
    END IF;

    v_ledger_txn_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.ledger_transactions (
        id, organization_id, center_id, customer_id, transaction_type,
        direction, amount, balance_after, reference_entity, reference_id,
        description, idempotency_key, created_by, created_at
    ) VALUES (
        v_ledger_txn_id, v_center.organization_id, p_center_id, p_customer_id, v_txn_type,
        p_direction, p_amount, v_new_balance, 'OPENING_BALANCE', v_ledger_txn_id,
        'Initial Customer Opening Balance (' || p_direction || ') as of ' || COALESCE(p_opening_date, CURRENT_DATE)::text || COALESCE(' Ref: ' || p_supporting_reference, ''),
        v_idempotency_key, p_actor_id, NOW()
    );

    IF p_direction = 'CREDIT' THEN
        INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
        VALUES
            (v_ledger_txn_id, p_center_id, 'OPENING_BALANCE_EQUITY', 'DEBIT', p_amount),
            (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'CREDIT', p_amount);
    ELSE
        INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
        VALUES
            (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'DEBIT', p_amount),
            (v_ledger_txn_id, p_center_id, 'OPENING_BALANCE_EQUITY', 'CREDIT', p_amount);
    END IF;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_center.organization_id, p_center_id, p_actor_id, 'CUSTOMER_OPENING_BALANCE_SET',
        'CUSTOMER_LEDGER_ACCOUNT', v_ledger_account.id,
        jsonb_build_object(
            'amount', p_amount,
            'direction', p_direction,
            'date', COALESCE(p_opening_date, CURRENT_DATE),
            'reference', p_supporting_reference,
            'newBalance', v_new_balance
        )
    );

    SELECT jsonb_build_object(
        'ledgerTransactionId', v_ledger_txn_id,
        'customerId', p_customer_id,
        'amount', p_amount,
        'direction', p_direction,
        'previousBalance', v_prev_balance,
        'newBalance', v_new_balance,
        'openingDate', COALESCE(p_opening_date, CURRENT_DATE),
        'supportingReference', p_supporting_reference,
        'status', 'POSTED',
        'createdAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.post_customer_adjustment(
    p_customer_id UUID,
    p_center_id UUID,
    p_actor_id UUID,
    p_direction VARCHAR(10),
    p_amount NUMERIC(12,2),
    p_reason TEXT,
    p_original_txn_id UUID DEFAULT NULL,
    p_idempotency_key VARCHAR(128) DEFAULT NULL
)
RETURNS JSONB
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
    v_customer RECORD;
    v_center RECORD;
    v_ledger_account RECORD;
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_txn_type VARCHAR(40);
    v_adj_id UUID;
    v_ledger_txn_id UUID;
    v_idempotency_key VARCHAR(128);
    v_result JSONB;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0.00 THEN
        RAISE EXCEPTION 'Adjustment amount must be strictly greater than 0.00' USING ERRCODE = '22003';
    END IF;

    IF p_direction NOT IN ('CREDIT', 'DEBIT') THEN
        RAISE EXCEPTION 'Adjustment direction must be CREDIT or DEBIT' USING ERRCODE = '22023';
    END IF;

    IF p_reason IS NULL OR LENGTH(TRIM(p_reason)) < 5 THEN
        RAISE EXCEPTION 'Mandatory adjustment reason (minimum 5 characters) is required' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE id = p_customer_id FOR UPDATE;
    IF v_customer.id IS NULL OR v_customer.is_deleted = TRUE OR v_customer.status <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Customer % is not active or has been deleted', p_customer_id USING ERRCODE = '22000';
    END IF;

    SELECT * INTO v_center FROM public.dairy_centers WHERE id = p_center_id;
    IF v_center.id IS NULL OR v_center.organization_id <> v_customer.organization_id THEN
        RAISE EXCEPTION 'Cross-organization or invalid center for ledger adjustment' USING ERRCODE = '42501';
    END IF;

    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_center.organization_id,
        p_center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR', 'ACCOUNTANT'],
        'post customer ledger adjustments'
    );

    v_idempotency_key := COALESCE(
        NULLIF(TRIM(p_idempotency_key), ''),
        'ADJ-' || p_customer_id::text || '-' || p_direction || '-' || ROUND(p_amount, 2)::text || '-' || pg_catalog.gen_random_uuid()::text
    );

    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = p_customer_id
      AND organization_id = v_center.organization_id
    FOR UPDATE;

    IF p_direction = 'CREDIT' THEN
        v_txn_type := 'APPROVED_ADJUSTMENT_CREDIT';
        v_prev_balance := COALESCE(v_ledger_account.current_balance, 0.00);
        v_new_balance := v_prev_balance + p_amount;
    ELSE
        v_txn_type := 'APPROVED_ADJUSTMENT_DEBIT';
        v_prev_balance := COALESCE(v_ledger_account.current_balance, 0.00);
        v_new_balance := v_prev_balance - p_amount;
    END IF;

    IF v_ledger_account.id IS NULL THEN
        INSERT INTO public.customer_ledger_accounts (
            customer_id, organization_id, currency, current_balance, last_transaction_at, updated_at
        ) VALUES (
            p_customer_id, v_center.organization_id, 'INR', v_new_balance, NOW(), NOW()
        ) RETURNING * INTO v_ledger_account;
    ELSE
        UPDATE public.customer_ledger_accounts
        SET current_balance = v_new_balance,
            last_transaction_at = NOW(),
            updated_at = NOW()
        WHERE id = v_ledger_account.id;
    END IF;

    v_adj_id := pg_catalog.gen_random_uuid();
    v_ledger_txn_id := pg_catalog.gen_random_uuid();

    INSERT INTO public.ledger_transactions (
        id, organization_id, center_id, customer_id, transaction_type,
        direction, amount, balance_after, reference_entity, reference_id,
        description, idempotency_key, created_by, created_at
    ) VALUES (
        v_ledger_txn_id, v_center.organization_id, p_center_id, p_customer_id, v_txn_type,
        p_direction, p_amount, v_new_balance, 'MANUAL_ADJUSTMENT', v_adj_id,
        'Approved Adjustment [' || p_direction || ']: ' || TRIM(p_reason),
        v_idempotency_key, p_actor_id, NOW()
    );

    INSERT INTO public.customer_adjustments (
        id, customer_id, adjustment_type, amount, reason,
        approved_by, organization_id, center_id, original_transaction_id,
        ledger_transaction_id, idempotency_key, status, created_at
    ) VALUES (
        v_adj_id, p_customer_id, p_direction, p_amount, TRIM(p_reason),
        p_actor_id, v_center.organization_id, p_center_id, p_original_txn_id,
        v_ledger_txn_id, v_idempotency_key, 'POSTED', NOW()
    );

    IF p_direction = 'CREDIT' THEN
        INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
        VALUES
            (v_ledger_txn_id, p_center_id, 'INCENTIVE_EXPENSE', 'DEBIT', p_amount),
            (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'CREDIT', p_amount);
    ELSE
        INSERT INTO public.ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
        VALUES
            (v_ledger_txn_id, v_ledger_account.id, 'CUSTOMER_PAYABLE', 'DEBIT', p_amount),
            (v_ledger_txn_id, p_center_id, 'DEDUCTION_INCOME', 'CREDIT', p_amount);
    END IF;

    INSERT INTO public.audit_logs (
        organization_id, center_id, user_id, action, entity_type, entity_id, new_values
    ) VALUES (
        v_center.organization_id, p_center_id, p_actor_id, 'CUSTOMER_LEDGER_ADJUSTMENT_POSTED',
        'CUSTOMER_ADJUSTMENT', v_adj_id,
        jsonb_build_object(
            'amount', p_amount,
            'direction', p_direction,
            'reason', TRIM(p_reason),
            'previousBalance', v_prev_balance,
            'newBalance', v_new_balance,
            'originalTxnId', p_original_txn_id
        )
    );

    SELECT jsonb_build_object(
        'adjustmentId', v_adj_id,
        'ledgerTransactionId', v_ledger_txn_id,
        'customerId', p_customer_id,
        'direction', p_direction,
        'amount', p_amount,
        'reason', TRIM(p_reason),
        'previousBalance', v_prev_balance,
        'newBalance', v_new_balance,
        'status', 'POSTED',
        'createdAt', NOW()
    ) INTO v_result;

    RETURN v_result;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public.post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR) OWNER TO postgres;
GRANT EXECUTE ON FUNCTION public.post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR) TO authenticated, service_role;
