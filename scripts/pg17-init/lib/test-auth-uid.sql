-- ==============================================================================
-- DFARM TEST-ONLY DISPOSABLE PG17 BOOTSTRAP: NON-OVERWRITING auth.uid() FIXTURE
-- ==============================================================================
-- Creates schema `auth` and `auth.uid()` ONLY when absent in the active DB.
-- Uses CREATE FUNCTION (never CREATE OR REPLACE) so any pre-existing/native
-- `auth.uid()` is preserved untouched.

DO $$
DECLARE
  v_ver_num integer;
  v_db text;
BEGIN
  v_ver_num := pg_catalog.current_setting('server_version_num')::integer;
  IF v_ver_num < 170000 OR v_ver_num >= 180000 THEN
    RAISE EXCEPTION 'Refusing disposable PG17 auth.uid() bootstrap on non-PG17 server version %', v_ver_num;
  END IF;

  v_db := pg_catalog.current_database();
  IF v_db NOT IN ('dfarm_central', 'template1') THEN
    RAISE EXCEPTION 'Refusing disposable PG17 auth.uid() bootstrap on unexpected database %', v_db;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'auth' AND p.proname = 'uid'
  ) THEN
    CREATE SCHEMA IF NOT EXISTS auth;
    EXECUTE $fn$
      CREATE FUNCTION auth.uid()
      RETURNS uuid AS $body$
      DECLARE
        claims_text text;
      BEGIN
        claims_text := NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '');
        IF claims_text IS NULL THEN
          RETURN NULL;
        END IF;
        RETURN NULLIF(claims_text::jsonb ->> 'sub', '')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
      END;
      $body$ LANGUAGE plpgsql STABLE;
    $fn$;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    GRANT USAGE ON SCHEMA auth TO anon;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    GRANT USAGE ON SCHEMA auth TO authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    GRANT USAGE ON SCHEMA auth TO service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO service_role;
  END IF;
END
$$;
