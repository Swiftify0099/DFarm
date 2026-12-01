-- ==============================================================================
-- DFARM TEST-ONLY DISPOSABLE PG17 BOOTSTRAP: SUPABASE COMPATIBILITY ROLES
-- ==============================================================================
-- Strictly for isolated disposable PostgreSQL 17 test/verification containers.
-- Never run against production or Supabase-managed databases.
--
-- Audited required cluster roles across supabase/migrations/001..051 and PG17
-- integration/RLS test suites:
--   - postgres     (existing superuser owner & disposable DB creator)
--   - anon         (NOLOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS)
--   - authenticated (NOLOGIN, NOINHERIT, NOSUPERUSER, NOBYPASSRLS)
--   - service_role (NOLOGIN, NOINHERIT, NOSUPERUSER, BYPASSRLS)

DO $$
DECLARE
  v_ver_num integer;
  v_db text;
BEGIN
  v_ver_num := pg_catalog.current_setting('server_version_num')::integer;
  IF v_ver_num < 170000 OR v_ver_num >= 180000 THEN
    RAISE EXCEPTION 'Refusing disposable PG17 bootstrap on non-PG17 server version %', v_ver_num;
  END IF;

  v_db := pg_catalog.current_database();
  IF v_db NOT IN ('dfarm_central', 'template1', 'postgres') THEN
    RAISE EXCEPTION 'Refusing disposable PG17 bootstrap on unexpected database %', v_db;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS;
  ELSE
    ALTER ROLE anon WITH NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS;
  ELSE
    ALTER ROLE authenticated WITH NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER BYPASSRLS;
  ELSE
    ALTER ROLE service_role WITH NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER BYPASSRLS;
  END IF;
END
$$;
