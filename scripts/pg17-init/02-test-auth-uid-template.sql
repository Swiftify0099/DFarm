-- ==============================================================================
-- DFARM TEST-ONLY DISPOSABLE PG17 INIT ENTRYPOINT: template1 & dfarm_central
-- ==============================================================================
-- Executed by postgres:17-alpine /docker-entrypoint-initdb.d on fresh startup.
-- Provisions test-only auth.uid() on template1 (inherited by fresh test DBs)
-- and dfarm_central, while leaving template0 untouched.

\connect template1
\i /docker-entrypoint-initdb.d/lib/test-auth-uid.sql

\connect dfarm_central
\i /docker-entrypoint-initdb.d/lib/test-auth-uid.sql
