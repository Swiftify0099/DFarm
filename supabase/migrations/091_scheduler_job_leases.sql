-- ==============================================================================
-- DFARM - SMART DAIRY MANAGEMENT SYSTEM
-- MIGRATION 091: DISTRIBUTED SCHEDULER JOB LEASES (ADDITIVE CONTROL PLANE)
-- TARGET: CONTROL_PLANE (dfarm_central)
-- ==============================================================================
-- Architectural Guarantees:
-- 1. Replaces connection-pinned session advisory locks (incompatible with
--    PgBouncer transaction pooling on port 6543 and pooled db.query() calls)
--    with atomic, fencing-token-protected database leases.
-- 2. Primary key on job_name prevents concurrent duplicate ownership.
-- 3. Monotonically increasing fencing_token protects against stale workers
--    after lease expiry and re-acquisition.
-- 4. Row is preserved on release (lease_expires_at reset to NOW()) so fencing
--    tokens never regress.
-- 5. Strict least-privilege RLS & service_role-only ACLs matching migration 089.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS scheduler_job_leases (
    job_name TEXT PRIMARY KEY,
    owner_token TEXT NOT NULL,
    fencing_token BIGINT NOT NULL DEFAULT 1,
    lease_expires_at TIMESTAMPTZ NOT NULL,
    heartbeat_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_sjl_job_name_non_empty CHECK (LENGTH(TRIM(job_name)) > 0),
    CONSTRAINT chk_sjl_owner_non_empty CHECK (LENGTH(TRIM(owner_token)) > 0),
    CONSTRAINT chk_sjl_fencing_pos CHECK (fencing_token >= 1)
);

CREATE INDEX IF NOT EXISTS idx_scheduler_job_leases_expires_at
    ON scheduler_job_leases (lease_expires_at);

-- Updated-at trigger when trigger_set_updated_at() helper exists
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'trigger_set_updated_at') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'set_sjl_updated_at') THEN
            CREATE TRIGGER set_sjl_updated_at
            BEFORE UPDATE ON scheduler_job_leases
            FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
        END IF;
    END IF;
END $$;

-- Strict Row-Level Security & Least-Privilege Grants (service_role only)
DO $$
DECLARE
    v_has_anon BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon');
    v_has_auth BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated');
    v_has_service BOOLEAN := EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role');
BEGIN
    ALTER TABLE scheduler_job_leases ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE scheduler_job_leases FROM PUBLIC;
    IF v_has_anon THEN
        REVOKE ALL ON TABLE scheduler_job_leases FROM anon;
    END IF;
    IF v_has_auth THEN
        REVOKE ALL ON TABLE scheduler_job_leases FROM authenticated;
    END IF;
    IF v_has_service THEN
        GRANT ALL ON TABLE scheduler_job_leases TO service_role;
        DROP POLICY IF EXISTS service_role_all_scheduler_job_leases ON scheduler_job_leases;
        CREATE POLICY service_role_all_scheduler_job_leases
            ON scheduler_job_leases FOR ALL TO service_role
            USING (true) WITH CHECK (true);
    END IF;
END $$;
