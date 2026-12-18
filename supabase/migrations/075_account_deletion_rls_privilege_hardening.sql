-- ==============================================================================
-- DFARM - SMART DAIRY MULTI-TENANT ARCHITECTURE
-- MIGRATION 075: ACCOUNT DELETION COMPLIANCE RLS & PRIVILEGE HARDENING
-- ==============================================================================
-- Target: CONTROL_PLANE
-- Execution Reference: DFARM-ACCOUNT-DELETION-RLS-HARDENING-075
--
-- Remediates over-broad privileges & combined FOR ALL policy in Migration 074:
-- 1. Revokes direct PUBLIC / anon / authenticated table privileges (which could
--    otherwise include DELETE from default privileges or earlier broad grants).
-- 2. Drops combined `rls_adr_service_or_platform` (`FOR ALL`) and
--    `rls_adae_service_or_platform` policies and replaces them with separate,
--    explicit per-command policies (`SELECT`, `INSERT`, `UPDATE`, `DELETE`).
-- 3. Denies `INSERT`, `UPDATE`, and `DELETE` to `authenticated` (`false`),
--    denies tenant `authenticated` reads of unmasked mobile numbers and
--    cross-org `linked_tenants` (since API routes use backend `service_role`),
--    and preserves immutable audit triggers on `account_deletion_audit_events`.
-- 4. Additive & idempotent; never edits previously recorded Migration 074.
-- ==============================================================================

ALTER TABLE IF EXISTS public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.account_deletion_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_adr_service_or_platform ON public.account_deletion_requests;
DROP POLICY IF EXISTS rls_adae_service_or_platform ON public.account_deletion_audit_events;

DO $$
DECLARE
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
    v_has_audit_fn BOOLEAN := EXISTS (
        SELECT 1
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname = 'prevent_account_deletion_audit_mutation'
    );
BEGIN
    -- 1. Least-privilege table ACLs
    REVOKE ALL ON TABLE public.account_deletion_requests FROM PUBLIC;
    REVOKE ALL ON TABLE public.account_deletion_audit_events FROM PUBLIC;

    IF v_has_anon THEN
        REVOKE ALL ON TABLE public.account_deletion_requests FROM anon;
        REVOKE ALL ON TABLE public.account_deletion_audit_events FROM anon;
    END IF;

    IF v_has_auth THEN
        REVOKE ALL ON TABLE public.account_deletion_requests FROM authenticated;
        REVOKE ALL ON TABLE public.account_deletion_audit_events FROM authenticated;
    END IF;

    IF v_has_service THEN
        REVOKE ALL ON TABLE public.account_deletion_requests FROM service_role;
        GRANT SELECT, INSERT, UPDATE ON TABLE public.account_deletion_requests TO service_role;

        REVOKE ALL ON TABLE public.account_deletion_audit_events FROM service_role;
        GRANT SELECT, INSERT ON TABLE public.account_deletion_audit_events TO service_role;
    END IF;

    -- Harden audit trigger function execute ACLs as well
    IF v_has_audit_fn THEN
        REVOKE ALL ON FUNCTION public.prevent_account_deletion_audit_mutation() FROM PUBLIC;
        IF v_has_anon THEN
            REVOKE ALL ON FUNCTION public.prevent_account_deletion_audit_mutation() FROM anon;
        END IF;
        IF v_has_auth THEN
            REVOKE ALL ON FUNCTION public.prevent_account_deletion_audit_mutation() FROM authenticated;
        END IF;
        IF v_has_service THEN
            GRANT EXECUTE ON FUNCTION public.prevent_account_deletion_audit_mutation() TO service_role;
        END IF;
    END IF;

    -- 2. Explicit per-command policies on account_deletion_requests
    IF v_has_anon THEN
        DROP POLICY IF EXISTS rls_adr_anon_select ON public.account_deletion_requests;
        CREATE POLICY rls_adr_anon_select ON public.account_deletion_requests
            FOR SELECT TO anon USING (false);

        DROP POLICY IF EXISTS rls_adr_anon_insert ON public.account_deletion_requests;
        CREATE POLICY rls_adr_anon_insert ON public.account_deletion_requests
            FOR INSERT TO anon WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adr_anon_update ON public.account_deletion_requests;
        CREATE POLICY rls_adr_anon_update ON public.account_deletion_requests
            FOR UPDATE TO anon USING (false) WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adr_anon_delete ON public.account_deletion_requests;
        CREATE POLICY rls_adr_anon_delete ON public.account_deletion_requests
            FOR DELETE TO anon USING (false);
    END IF;

    IF v_has_auth THEN
        DROP POLICY IF EXISTS rls_adr_authenticated_select ON public.account_deletion_requests;
        CREATE POLICY rls_adr_authenticated_select ON public.account_deletion_requests
            FOR SELECT TO authenticated
            USING (public.current_user_role() IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR'));

        DROP POLICY IF EXISTS rls_adr_authenticated_insert ON public.account_deletion_requests;
        CREATE POLICY rls_adr_authenticated_insert ON public.account_deletion_requests
            FOR INSERT TO authenticated
            WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adr_authenticated_update ON public.account_deletion_requests;
        CREATE POLICY rls_adr_authenticated_update ON public.account_deletion_requests
            FOR UPDATE TO authenticated
            USING (false)
            WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adr_authenticated_delete ON public.account_deletion_requests;
        CREATE POLICY rls_adr_authenticated_delete ON public.account_deletion_requests
            FOR DELETE TO authenticated
            USING (false);
    END IF;

    IF v_has_service THEN
        DROP POLICY IF EXISTS rls_adr_service_role_select ON public.account_deletion_requests;
        CREATE POLICY rls_adr_service_role_select ON public.account_deletion_requests
            FOR SELECT TO service_role USING (true);

        DROP POLICY IF EXISTS rls_adr_service_role_insert ON public.account_deletion_requests;
        CREATE POLICY rls_adr_service_role_insert ON public.account_deletion_requests
            FOR INSERT TO service_role WITH CHECK (true);

        DROP POLICY IF EXISTS rls_adr_service_role_update ON public.account_deletion_requests;
        CREATE POLICY rls_adr_service_role_update ON public.account_deletion_requests
            FOR UPDATE TO service_role USING (true) WITH CHECK (true);

        DROP POLICY IF EXISTS rls_adr_service_role_delete ON public.account_deletion_requests;
        CREATE POLICY rls_adr_service_role_delete ON public.account_deletion_requests
            FOR DELETE TO service_role USING (false);
    END IF;

    -- 3. Explicit per-command policies on account_deletion_audit_events (immutable append-only)
    IF v_has_anon THEN
        DROP POLICY IF EXISTS rls_adae_anon_select ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_anon_select ON public.account_deletion_audit_events
            FOR SELECT TO anon USING (false);

        DROP POLICY IF EXISTS rls_adae_anon_insert ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_anon_insert ON public.account_deletion_audit_events
            FOR INSERT TO anon WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adae_anon_update ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_anon_update ON public.account_deletion_audit_events
            FOR UPDATE TO anon USING (false) WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adae_anon_delete ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_anon_delete ON public.account_deletion_audit_events
            FOR DELETE TO anon USING (false);
    END IF;

    IF v_has_auth THEN
        DROP POLICY IF EXISTS rls_adae_authenticated_select ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_authenticated_select ON public.account_deletion_audit_events
            FOR SELECT TO authenticated
            USING (public.current_user_role() IN ('SUPER_ADMIN', 'PLATFORM_OPERATOR'));

        DROP POLICY IF EXISTS rls_adae_authenticated_insert ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_authenticated_insert ON public.account_deletion_audit_events
            FOR INSERT TO authenticated
            WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adae_authenticated_update ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_authenticated_update ON public.account_deletion_audit_events
            FOR UPDATE TO authenticated
            USING (false)
            WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adae_authenticated_delete ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_authenticated_delete ON public.account_deletion_audit_events
            FOR DELETE TO authenticated
            USING (false);
    END IF;

    IF v_has_service THEN
        DROP POLICY IF EXISTS rls_adae_service_role_select ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_service_role_select ON public.account_deletion_audit_events
            FOR SELECT TO service_role USING (true);

        DROP POLICY IF EXISTS rls_adae_service_role_insert ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_service_role_insert ON public.account_deletion_audit_events
            FOR INSERT TO service_role WITH CHECK (true);

        DROP POLICY IF EXISTS rls_adae_service_role_update ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_service_role_update ON public.account_deletion_audit_events
            FOR UPDATE TO service_role USING (false) WITH CHECK (false);

        DROP POLICY IF EXISTS rls_adae_service_role_delete ON public.account_deletion_audit_events;
        CREATE POLICY rls_adae_service_role_delete ON public.account_deletion_audit_events
            FOR DELETE TO service_role USING (false);
    END IF;
END $$;

-- Preserve and guarantee immutability trigger on account_deletion_audit_events
DROP TRIGGER IF EXISTS trg_immutable_account_deletion_audit ON public.account_deletion_audit_events;
CREATE TRIGGER trg_immutable_account_deletion_audit
    BEFORE UPDATE OR DELETE ON public.account_deletion_audit_events
    FOR EACH ROW EXECUTE FUNCTION public.prevent_account_deletion_audit_mutation();
