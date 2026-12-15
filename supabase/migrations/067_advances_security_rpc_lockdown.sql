-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 067: ADVANCES RPC SECURITY LOCKDOWN & IDEMPOTENCY HARDENING
-- ==============================================================================
-- Target: TENANT_OPERATIONAL
-- Forward-only remediation of confirmed Migration 066 security audit defects:
--   1. Revoke default PUBLIC and explicit anon/authenticated/service_role EXECUTE
--      privileges across all 11 operational advances/ledger SECURITY DEFINER RPCs
--      plus internal helper _resolve_dairy_advance_actor.
--   2. Reject PostgREST/JWT caller contexts (request.jwt.*, authenticator session)
--      and fail closed whenever app.current_organization_id session context is absent
--      or mismatches the target tenant, without relying on CURRENT_USER inside
--      SECURITY DEFINER.
--   3. Fail closed for center-scoped staff roles lacking an active assignment in
--      user_center_assignments for the target active center & organization; remove
--      ACCOUNTANT from request_customer_advance to match AdvanceService & permissions.ts.
--   4. Lock down direct-post post_customer_advance to owner-only exceptional use
--      requiring an explicit meaningful maker_checker_override_reason (>= 5 chars).
--   5. Enforce strict IDEMPOTENCY_CONFLICT checks across disburse_customer_advance,
--      post_customer_advance, and recover_customer_advance.
--
-- Does NOT alter migration 066 or earlier migrations in place.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. FAIL-CLOSED INTERNAL ACTOR, SESSION & CENTER VALIDATION HELPER
-- ------------------------------------------------------------------------------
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
    v_jwt_claims TEXT;
    v_jwt_sub TEXT;
    v_jwt_role TEXT;
    v_session_actor_txt TEXT;
    v_session_actor_id UUID;
BEGIN
    IF pg_catalog.LOWER(COALESCE(pg_catalog.session_user, '')) = 'authenticator' THEN
        RAISE EXCEPTION 'FORBIDDEN_POSTGREST_SESSION: Direct authenticator session cannot invoke advances RPC for %',
            p_action_label USING ERRCODE = '42501';
    END IF;

    v_jwt_claims := NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('request.jwt.claims', true), '')), '');
    v_jwt_sub := NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('request.jwt.claim.sub', true), '')), '');
    v_jwt_role := pg_catalog.LOWER(NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '')), ''));
    IF v_jwt_claims IS NOT NULL OR v_jwt_sub IS NOT NULL OR v_jwt_role IS NOT NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_POSTGREST_RPC_DISABLED: Operational advance SQL procedures reject direct JWT/PostgREST caller context (%) for %',
            COALESCE(v_jwt_role, 'jwt_caller'), p_action_label USING ERRCODE = '42501';
    END IF;

    IF p_actor_id IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_ACTOR_REQUIRED: Actor ID is required for %', p_action_label
            USING ERRCODE = '42501';
    END IF;

    v_session_actor_txt := NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('app.current_actor_id', true), '')), '');
    IF v_session_actor_txt IS NOT NULL THEN
        BEGIN
            v_session_actor_id := v_session_actor_txt::UUID;
        EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION 'FORBIDDEN_INVALID_ACTOR_CONTEXT: Invalid app.current_actor_id session setting'
                USING ERRCODE = '42501';
        END;
        IF v_session_actor_id <> p_actor_id THEN
            RAISE EXCEPTION 'FORBIDDEN_ACTOR_IDENTITY_MISMATCH: Session actor % does not match p_actor_id %',
                v_session_actor_id, p_actor_id USING ERRCODE = '42501';
        END IF;
    END IF;

    v_session_org := public.current_app_org_id();
    IF v_session_org IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_MISSING_TENANT_CONTEXT: app.current_organization_id session context is required for %',
            p_action_label USING ERRCODE = '42501';
    END IF;
    IF v_session_org <> p_target_org_id THEN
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

    IF v_role NOT IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT') THEN
        IF p_target_center_id IS NULL THEN
            RAISE EXCEPTION 'FORBIDDEN_CENTER_REQUIRED: Target center_id is required for center-scoped role %',
                v_role USING ERRCODE = '42501';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.user_center_assignments uca
            JOIN public.dairy_centers dc ON dc.id = uca.center_id
            WHERE uca.user_id = p_actor_id
              AND uca.center_id = p_target_center_id
              AND dc.organization_id = p_target_org_id
              AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE'
        ) THEN
            RAISE EXCEPTION 'FORBIDDEN_CROSS_CENTER_ACTOR: Actor % does not hold an active assignment for center % in organization %',
                p_actor_id, p_target_center_id, p_target_org_id USING ERRCODE = '42501';
        END IF;
    END IF;

    actor_id := v_actor.id;
    effective_role := v_role;
    organization_id := v_actor.organization_id;
    RETURN NEXT;
END;
$$ LANGUAGE plpgsql;

ALTER FUNCTION public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT) OWNER TO postgres;

-- ------------------------------------------------------------------------------
-- 2. SYNCHRONIZE request_customer_advance (FAIL-CLOSED TENANT/JWT & NO ACCOUNTANT)
-- ------------------------------------------------------------------------------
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
    v_jwt_claims TEXT;
    v_jwt_sub TEXT;
    v_jwt_role TEXT;
    v_session_actor_txt TEXT;
    v_session_actor_id UUID;
    v_advance_id UUID;
    v_advance_date DATE;
    v_advance_number VARCHAR(60);
    v_idempotency_key VARCHAR(128);
    v_req_user_id UUID := NULL;
    v_req_customer_id UUID := NULL;
    v_result JSONB;
BEGIN
    IF pg_catalog.LOWER(COALESCE(pg_catalog.session_user, '')) = 'authenticator' THEN
        RAISE EXCEPTION 'FORBIDDEN_POSTGREST_SESSION: Direct authenticator session cannot request advances'
            USING ERRCODE = '42501';
    END IF;

    v_jwt_claims := NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('request.jwt.claims', true), '')), '');
    v_jwt_sub := NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('request.jwt.claim.sub', true), '')), '');
    v_jwt_role := pg_catalog.LOWER(NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '')), ''));
    IF v_jwt_claims IS NOT NULL OR v_jwt_sub IS NOT NULL OR v_jwt_role IS NOT NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_POSTGREST_RPC_DISABLED: request_customer_advance rejects direct JWT/PostgREST caller context (%).',
            COALESCE(v_jwt_role, 'jwt_caller') USING ERRCODE = '42501';
    END IF;

    IF p_actor_id IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_ACTOR_REQUIRED: Actor ID is required for request customer advances'
            USING ERRCODE = '42501';
    END IF;

    v_session_actor_txt := NULLIF(pg_catalog.BTRIM(COALESCE(pg_catalog.current_setting('app.current_actor_id', true), '')), '');
    IF v_session_actor_txt IS NOT NULL THEN
        BEGIN
            v_session_actor_id := v_session_actor_txt::UUID;
        EXCEPTION WHEN OTHERS THEN
            RAISE EXCEPTION 'FORBIDDEN_INVALID_ACTOR_CONTEXT: Invalid app.current_actor_id session setting'
                USING ERRCODE = '42501';
        END;
        IF v_session_actor_id <> p_actor_id THEN
            RAISE EXCEPTION 'FORBIDDEN_ACTOR_IDENTITY_MISMATCH: Session actor % does not match p_actor_id %',
                v_session_actor_id, p_actor_id USING ERRCODE = '42501';
        END IF;
    END IF;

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
    IF v_session_org IS NULL THEN
        RAISE EXCEPTION 'FORBIDDEN_MISSING_TENANT_CONTEXT: app.current_organization_id session context is required'
            USING ERRCODE = '42501';
    END IF;
    IF v_session_org <> v_center.organization_id THEN
        RAISE EXCEPTION 'FORBIDDEN_SESSION_TENANT_MISMATCH: Session org % cannot act on org %',
            v_session_org, v_center.organization_id USING ERRCODE = '42501';
    END IF;

    IF p_actor_id = p_customer_id THEN
        SELECT * INTO v_org_row FROM public.organizations WHERE id = v_center.organization_id;
        IF v_org_row.id IS NULL OR UPPER(COALESCE(v_org_row.status, '')) <> 'ACTIVE' THEN
            RAISE EXCEPTION 'FORBIDDEN_INACTIVE_ORGANIZATION: Organization % is not ACTIVE', v_center.organization_id
                USING ERRCODE = '42501';
        END IF;
        v_req_customer_id := v_customer.id;
    ELSE
        PERFORM 1 FROM public._resolve_dairy_advance_actor(
            p_actor_id,
            v_center.organization_id,
            p_center_id,
            ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'CENTER_MANAGER', 'SUPERVISOR', 'COLLECTION_OPERATOR'],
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
        IF v_existing.customer_id IS DISTINCT FROM p_customer_id
           OR v_existing.center_id IS DISTINCT FROM p_center_id
           OR COALESCE(v_existing.requested_amount, v_existing.principal_amount) <> p_amount THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Request idempotency key % is bound to another advance request',
                v_idempotency_key USING ERRCODE = '23505';
        END IF;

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

-- ------------------------------------------------------------------------------
-- 3. HARDEN disburse_customer_advance IDEMPOTENCY CONFLICT DETECTION
-- ------------------------------------------------------------------------------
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
    v_existing_txn RECORD;
    v_orig_txn RECORD;
    v_ledger_account RECORD;
    v_prev_balance NUMERIC(12,2);
    v_new_balance NUMERIC(12,2);
    v_amount NUMERIC(12,2);
    v_channel VARCHAR(30);
    v_advance_date DATE;
    v_receipt_number VARCHAR(64);
    v_ledger_txn_id UUID;
    v_idempotency_key VARCHAR(128);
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

    -- Check idempotency key conflicts FIRST before returning already-disbursed replay
    SELECT * INTO v_existing_txn
    FROM public.ledger_transactions
    WHERE organization_id = v_advance.organization_id
      AND idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing_txn.id IS NOT NULL THEN
        IF v_existing_txn.transaction_type <> 'CUSTOMER_ADVANCE_DEBIT'
           OR v_existing_txn.reference_entity <> 'CUSTOMER_ADVANCE'
           OR v_existing_txn.reference_id IS DISTINCT FROM p_advance_id THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Disbursement key % belongs to another advance or financial transaction (%)',
                v_idempotency_key, v_existing_txn.id USING ERRCODE = '23505';
        END IF;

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

    IF v_advance.status IN ('ACTIVE', 'FULLY_RECOVERED') AND v_advance.ledger_transaction_id IS NOT NULL THEN
        SELECT * INTO v_orig_txn
        FROM public.ledger_transactions
        WHERE id = v_advance.ledger_transaction_id
          AND organization_id = v_advance.organization_id;

        IF NULLIF(TRIM(p_idempotency_key), '') IS NOT NULL
           AND v_orig_txn.idempotency_key IS DISTINCT FROM v_idempotency_key THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Advance % was already disbursed under a different idempotency key',
                p_advance_id USING ERRCODE = '23505';
        END IF;

        SELECT jsonb_build_object(
            'advanceId', v_advance.id,
            'ledgerTransactionId', v_advance.ledger_transaction_id,
            'customerId', v_advance.customer_id,
            'centerId', v_advance.center_id,
            'principalAmount', v_advance.principal_amount,
            'outstandingAmount', v_advance.outstanding_amount,
            'balanceAfter', v_orig_txn.balance_after,
            'newBalance', v_orig_txn.balance_after,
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

    IF EXISTS (
        SELECT 1
        FROM public.dairy_cash_bank_entries dcbe
        WHERE dcbe.organization_id = v_advance.organization_id
          AND dcbe.idempotency_key = 'CASH-OUT-ADV-' || v_idempotency_key
          AND (dcbe.reference_entity IS DISTINCT FROM 'CUSTOMER_ADVANCE' OR dcbe.reference_id IS DISTINCT FROM p_advance_id)
    ) THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Cashbook idempotency key % already belongs to another financial record',
            'CASH-OUT-ADV-' || v_idempotency_key USING ERRCODE = '23505';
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

-- ------------------------------------------------------------------------------
-- 4. LOCK DOWN LEGACY post_customer_advance (OWNER-ONLY EXCEPTIONAL DIRECT POST)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR);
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
    p_disbursement_reference VARCHAR(120) DEFAULT NULL,
    p_maker_checker_override_reason TEXT DEFAULT NULL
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
    v_override_reason TEXT;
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

    -- Restrict exceptional direct disbursement strictly to owner roles (blocks ACCOUNTANT, CENTER_MANAGER, DAIRY_ADMIN)
    PERFORM 1 FROM public._resolve_dairy_advance_actor(
        p_actor_id,
        v_center.organization_id,
        p_center_id,
        ARRAY['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'],
        'perform exceptional direct owner advance disbursement'
    );

    -- Never synthesize a default override reason; require explicit auditable exception reason >= 5 chars
    v_override_reason := NULLIF(TRIM(COALESCE(p_maker_checker_override_reason, '')), '');
    IF v_override_reason IS NULL OR LENGTH(v_override_reason) < 5 THEN
        RAISE EXCEPTION 'MAKER_CHECKER_OVERRIDE_REASON_REQUIRED: Direct advance disbursement bypassing approval requires an explicit maker_checker_override_reason (min 5 characters)'
            USING ERRCODE = '22023';
    END IF;

    v_advance_date := COALESCE(p_advance_date, CURRENT_DATE);
    v_idempotency_key := COALESCE(
        NULLIF(TRIM(p_idempotency_key), ''),
        'ADV-' || p_customer_id::text || '-' || v_advance_date::text || '-' || ROUND(p_amount, 2)::text
    );

    SELECT * INTO v_ledger_account
    FROM public.customer_ledger_accounts
    WHERE customer_id = p_customer_id
      AND organization_id = v_center.organization_id
    FOR UPDATE;

    -- Check idempotency across ALL ledger_transactions (never skip non-advance transactions with INNER JOIN)
    SELECT lt.*, ca.id AS advance_id, ca.status AS advance_status, ca.disbursement_receipt_number, ca.advance_number
    INTO v_existing_txn
    FROM public.ledger_transactions lt
    LEFT JOIN public.customer_advances ca
      ON lt.reference_entity = 'CUSTOMER_ADVANCE'
     AND ca.id = lt.reference_id
     AND ca.organization_id = lt.organization_id
    WHERE lt.organization_id = v_center.organization_id
      AND lt.idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing_txn.id IS NOT NULL THEN
        IF v_existing_txn.transaction_type <> 'CUSTOMER_ADVANCE_DEBIT'
           OR v_existing_txn.reference_entity <> 'CUSTOMER_ADVANCE'
           OR v_existing_txn.advance_id IS NULL
           OR v_existing_txn.customer_id IS DISTINCT FROM p_customer_id
           OR v_existing_txn.center_id IS DISTINCT FROM p_center_id
           OR v_existing_txn.amount <> p_amount THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Idempotency key % belongs to another transaction or mismatched advance parameters (%)',
                v_idempotency_key, v_existing_txn.id USING ERRCODE = '23505';
        END IF;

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

    IF EXISTS (
        SELECT 1
        FROM public.dairy_cash_bank_entries dcbe
        WHERE dcbe.organization_id = v_center.organization_id
          AND dcbe.idempotency_key = 'CASH-OUT-ADV-' || v_idempotency_key
    ) THEN
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Cashbook idempotency key % already exists in organization',
            'CASH-OUT-ADV-' || v_idempotency_key USING ERRCODE = '23505';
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
        approved_by, approved_at, maker_checker_override_reason,
        disbursed_by, disbursed_at,
        disbursement_channel, disbursement_reference, disbursement_receipt_number,
        ledger_transaction_id, idempotency_key, created_at, updated_at
    ) VALUES (
        v_advance_id, v_center.organization_id, p_customer_id, p_center_id, v_advance_number, v_advance_date,
        p_amount, p_amount, p_amount, TRIM(p_reason),
        COALESCE(p_recovery_type, 'MONTHLY_BILL_DEDUCTION'), 0.00, p_amount, 'ACTIVE',
        p_actor_id, NOW(), v_override_reason,
        p_actor_id, NOW(),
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
        'Customer Advance (Owner Direct): ' || TRIM(p_reason), v_idempotency_key, p_actor_id, NOW()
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
        v_center.organization_id, p_center_id, p_actor_id, 'CUSTOMER_ADVANCE_DIRECT_OWNER_DISBURSED',
        'CUSTOMER_ADVANCE', v_advance_id,
        jsonb_build_object(
            'amount', p_amount,
            'previousBalance', v_prev_balance,
            'newBalance', v_new_balance,
            'receiptNumber', v_receipt_number,
            'reason', TRIM(p_reason),
            'makerCheckerOverrideReason', v_override_reason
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
        'makerCheckerOverrideReason', v_override_reason,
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

ALTER FUNCTION public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR, TEXT) OWNER TO postgres;

-- ------------------------------------------------------------------------------
-- 5. HARDEN recover_customer_advance IDEMPOTENCY CONFLICT DETECTION
-- ------------------------------------------------------------------------------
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

    SELECT * INTO v_existing_rec
    FROM public.customer_advance_recoveries
    WHERE organization_id = v_advance.organization_id
      AND idempotency_key = v_idempotency_key
    LIMIT 1;

    IF v_existing_rec.id IS NOT NULL THEN
        IF v_existing_rec.advance_id IS DISTINCT FROM p_advance_id
           OR v_existing_rec.amount <> p_recovery_amount
           OR v_existing_rec.recovery_mode <> v_mode
           OR v_existing_rec.reference_bill_id IS DISTINCT FROM p_reference_bill_id THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Recovery key % already belongs to another advance or mismatched payload (%)',
                v_idempotency_key, v_existing_rec.id USING ERRCODE = '23505';
        END IF;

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

    IF v_mode IN ('MANUAL_CASH', 'MANUAL_ONLINE') THEN
        IF EXISTS (
            SELECT 1 FROM public.ledger_transactions lt
            WHERE lt.organization_id = v_advance.organization_id
              AND lt.idempotency_key = 'LEDGER-ADV-REC-' || v_idempotency_key
        ) OR EXISTS (
            SELECT 1 FROM public.dairy_cash_bank_entries dcbe
            WHERE dcbe.organization_id = v_advance.organization_id
              AND dcbe.idempotency_key = 'CASH-IN-ADV-REC-' || v_idempotency_key
        ) THEN
            RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Associated ledger/cashbook recovery key for % already exists',
                v_idempotency_key USING ERRCODE = '23505';
        END IF;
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

-- ------------------------------------------------------------------------------
-- 6. REVOKE PUBLIC & EXTERNAL ROLE EXECUTE ACLS ON ALL 12 SECURITY DEFINER PROCS
-- ------------------------------------------------------------------------------
-- No active backend or frontend caller invokes these 11 operational procedures via
-- PostgREST/Supabase RPC. Active backend code executes direct parameterized queries
-- inside strict tenant transactions (app.current_organization_id).
REVOKE ALL ON FUNCTION public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE, VARCHAR, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_customer_advance(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_customer_advance(UUID, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT, VARCHAR, UUID, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR) FROM PUBLIC;

-- Explicitly revoke from anon, authenticated, and service_role when present in cluster
DO $$
DECLARE
    v_role TEXT;
    v_fn TEXT;
    v_roles TEXT[] := ARRAY['anon', 'authenticated', 'service_role'];
    v_fns TEXT[] := ARRAY[
        'public._resolve_dairy_advance_actor(UUID, UUID, UUID, TEXT[], TEXT)',
        'public.request_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, DATE, VARCHAR, INT)',
        'public.approve_customer_advance(UUID, UUID, NUMERIC, TEXT)',
        'public.reject_customer_advance(UUID, UUID, TEXT)',
        'public.disburse_customer_advance(UUID, UUID, VARCHAR, VARCHAR, DATE, VARCHAR)',
        'public.post_customer_advance(UUID, UUID, UUID, NUMERIC, TEXT, VARCHAR, VARCHAR, DATE, VARCHAR, VARCHAR, TEXT)',
        'public.recover_customer_advance(UUID, UUID, NUMERIC, VARCHAR, TEXT, VARCHAR, UUID, VARCHAR)',
        'public.reverse_bill_advance_recoveries(UUID, UUID, TEXT, VARCHAR)',
        'public.reverse_manual_advance_recovery(UUID, UUID, TEXT, VARCHAR)',
        'public.post_customer_deduction(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, VARCHAR, VARCHAR)',
        'public.post_customer_opening_balance(UUID, UUID, UUID, NUMERIC, VARCHAR, DATE, VARCHAR, VARCHAR)',
        'public.post_customer_adjustment(UUID, UUID, UUID, VARCHAR, NUMERIC, TEXT, UUID, VARCHAR)'
    ];
BEGIN
    FOREACH v_role IN ARRAY v_roles LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
            FOREACH v_fn IN ARRAY v_fns LOOP
                EXECUTE pg_catalog.format('REVOKE ALL ON FUNCTION %s FROM %I', v_fn, v_role);
            END LOOP;
        END IF;
    END LOOP;
END $$;
