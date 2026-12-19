-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 076: EMPLOYEE / PAYROLL & IDENTIFICATION TENANT RLS HARDENING (D1.4)
-- ==============================================================================
-- Enables PostgreSQL Row-Level Security and tenant-session policies using
-- public.current_app_org_id() across all employee/HR/attendance/payroll tables
-- introduced in migration 016, plus tenant_session policies for identification
-- and RFID tables so direct connections without app.current_organization_id
-- fail closed under non-superuser PostgreSQL roles.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. ENABLE ROW LEVEL SECURITY ON ALL 016 EMPLOYEE / ATTENDANCE / PAYROLL TABLES
-- ------------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_center_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_attendance_audits ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_salary_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_advance_repayments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.employee_salary_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.payroll_audit_logs ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 2. TENANT SESSION ISOLATION POLICIES (DIRECT organization_id TABLES)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS tenant_session_employees ON public.employees;
CREATE POLICY tenant_session_employees ON public.employees
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_employee_shifts ON public.employee_shifts;
CREATE POLICY tenant_session_employee_shifts ON public.employee_shifts
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_employee_attendance ON public.employee_attendance;
CREATE POLICY tenant_session_employee_attendance ON public.employee_attendance
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_employee_leaves ON public.employee_leaves;
CREATE POLICY tenant_session_employee_leaves ON public.employee_leaves
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_employee_salary_structures ON public.employee_salary_structures;
CREATE POLICY tenant_session_employee_salary_structures ON public.employee_salary_structures
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_employee_advances ON public.employee_advances;
CREATE POLICY tenant_session_employee_advances ON public.employee_advances
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_payroll_runs ON public.payroll_runs;
CREATE POLICY tenant_session_payroll_runs ON public.payroll_runs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_employee_salary_payments ON public.employee_salary_payments;
CREATE POLICY tenant_session_employee_salary_payments ON public.employee_salary_payments
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_payroll_audit_logs ON public.payroll_audit_logs;
CREATE POLICY tenant_session_payroll_audit_logs ON public.payroll_audit_logs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

-- ------------------------------------------------------------------------------
-- 3. TENANT SESSION ISOLATION POLICIES (CHILD / JOIN-SCOPED 016 TABLES)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS tenant_session_employee_center_assignments ON public.employee_center_assignments;
CREATE POLICY tenant_session_employee_center_assignments ON public.employee_center_assignments
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.employees e
            WHERE e.id = employee_center_assignments.employee_id
              AND e.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.employees e
            WHERE e.id = employee_center_assignments.employee_id
              AND e.organization_id = public.current_app_org_id()
        )
    );

DROP POLICY IF EXISTS tenant_session_employee_attendance_audits ON public.employee_attendance_audits;
CREATE POLICY tenant_session_employee_attendance_audits ON public.employee_attendance_audits
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.employee_attendance ea
            WHERE ea.id = employee_attendance_audits.attendance_id
              AND ea.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.employee_attendance ea
            WHERE ea.id = employee_attendance_audits.attendance_id
              AND ea.organization_id = public.current_app_org_id()
        )
    );

DROP POLICY IF EXISTS tenant_session_employee_payslips ON public.employee_payslips;
CREATE POLICY tenant_session_employee_payslips ON public.employee_payslips
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.payroll_runs pr
            WHERE pr.id = employee_payslips.payroll_run_id
              AND pr.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.payroll_runs pr
            WHERE pr.id = employee_payslips.payroll_run_id
              AND pr.organization_id = public.current_app_org_id()
        )
    );

DROP POLICY IF EXISTS tenant_session_employee_advance_repayments ON public.employee_advance_repayments;
CREATE POLICY tenant_session_employee_advance_repayments ON public.employee_advance_repayments
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.employee_advances adv
            WHERE adv.id = employee_advance_repayments.advance_id
              AND adv.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.employee_advances adv
            WHERE adv.id = employee_advance_repayments.advance_id
              AND adv.organization_id = public.current_app_org_id()
        )
    );

-- ------------------------------------------------------------------------------
-- 4. TENANT SESSION POLICIES FOR IDENTIFICATION & RFID TABLES (005/006/010)
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS tenant_session_face_enrollments ON public.face_enrollments;
CREATE POLICY tenant_session_face_enrollments ON public.face_enrollments
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = face_enrollments.customer_id
              AND c.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.customers c
            WHERE c.id = face_enrollments.customer_id
              AND c.organization_id = public.current_app_org_id()
        )
    );

DROP POLICY IF EXISTS tenant_session_rfid_cards ON public.rfid_cards;
CREATE POLICY tenant_session_rfid_cards ON public.rfid_cards
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_rfid_card_assignments ON public.rfid_card_assignments;
CREATE POLICY tenant_session_rfid_card_assignments ON public.rfid_card_assignments
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.rfid_cards rc
            WHERE rc.id = rfid_card_assignments.rfid_card_id
              AND rc.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.rfid_cards rc
            WHERE rc.id = rfid_card_assignments.rfid_card_id
              AND rc.organization_id = public.current_app_org_id()
        )
    );

DROP POLICY IF EXISTS tenant_session_identification_audit_logs ON public.identification_audit_logs;
CREATE POLICY tenant_session_identification_audit_logs ON public.identification_audit_logs
    FOR ALL TO PUBLIC
    USING (organization_id = public.current_app_org_id())
    WITH CHECK (organization_id = public.current_app_org_id());

DROP POLICY IF EXISTS tenant_session_supervisor_verification_records ON public.supervisor_verification_records;
CREATE POLICY tenant_session_supervisor_verification_records ON public.supervisor_verification_records
    FOR ALL TO PUBLIC
    USING (
        EXISTS (
            SELECT 1 FROM public.identification_audit_logs ial
            WHERE ial.id = supervisor_verification_records.audit_log_id
              AND ial.organization_id = public.current_app_org_id()
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.identification_audit_logs ial
            WHERE ial.id = supervisor_verification_records.audit_log_id
              AND ial.organization_id = public.current_app_org_id()
        )
    );

-- ------------------------------------------------------------------------------
-- 5. SUPABASE SERVICE_ROLE PARITY (SKIPPED GRACEFULLY ON PLAIN POSTGRESQL 17)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_tbl TEXT;
    v_tables TEXT[] := ARRAY[
        'employees',
        'employee_center_assignments',
        'employee_shifts',
        'employee_attendance',
        'employee_attendance_audits',
        'employee_leaves',
        'employee_salary_structures',
        'employee_advances',
        'employee_advance_repayments',
        'payroll_runs',
        'employee_payslips',
        'employee_salary_payments',
        'payroll_audit_logs'
    ];
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        FOREACH v_tbl IN ARRAY v_tables LOOP
            EXECUTE format('DROP POLICY IF EXISTS service_role_%I ON public.%I;', v_tbl, v_tbl);
            EXECUTE format('CREATE POLICY service_role_%I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true);', v_tbl, v_tbl);
        END LOOP;
    END IF;
END $$;
