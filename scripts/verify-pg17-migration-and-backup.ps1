<#
.SYNOPSIS
  DDFarm Phase 10.2 (G10.2.4) — Disposable PostgreSQL 17 Migration, Isolation & Backup/Restore Verification

.DESCRIPTION
  Executes the complete canonical DFarm migration tracks against isolated disposable PostgreSQL 17
  databases:
    - Control Plane track (`--track=control-plane`) -> validated `dfarm_qa_*` control-plane DB
    - Tenant Operational track (`--track=tenant --dairy-id=<uuid>`) -> validated `dfarm_qa_*` tenant DB

  Validates:
    1. Catalog & registry reconciliation (`node scripts/migrate.js --validate-only` + `schema_migrations`)
    2. Idempotent re-run of both tracks
    3. Extensions (`uuid-ossp`, `pgcrypto`), constraints, indexes, triggers, functions, RLS policies, grants, roles
    4. Live RLS tenant isolation (`dfarm_rls_verify NOBYPASSRLS`, `app.current_organization_id`) & center assignments
    5. Representative non-production test data across both DBs
    6. `pg_dump -Fc` -> empty DBs -> `pg_restore`
    7. Pre- vs post-restore comparison of `schema_migrations`, tables, constraints, indexes, triggers,
       functions, RLS policies, grants, and seeded business rows + post-restore RLS & idempotency checks
    8. Optional execution of real-PG suites (`test-migration-066-pg.mjs` .. `071`)
    9. Guaranteed `finally` cleanup of ONLY regex-validated `dfarm_qa_*` disposable databases & temp dump files.

  SAFETY GUARANTEES:
    - Rejects any URL containing production/cloud host markers (`supabase.co`, `pooler.supabase.com`,
      `onrender.com`, `neon.tech`, `rds.amazonaws.com`, `postgres.database.azure.com`, or known prod IDs),
      non-postgres schemes, or non-localhost hosts unless `-AllowIsolatedStagingHost` is passed.
    - Rejects any database name parameter not strictly matching `^dfarm_qa_[a-z0-9_]{2,40}$` or non-unique
      across the 4 disposable DB slots BEFORE any DDL executes.
    - Scrubs ambient DATABASE_URL / DIRECT_URL / CENTRAL_DATABASE_URL / TENANT_DATABASE_URL / PG* variables
      at the top of `try` (and restores them in `finally`) so ambient `.env`/shell creds cannot leak.
#>
param(
  [string]$AdminConnectionUrl = "postgresql://postgres:dfarm_test_pw@127.0.0.1:55432/postgres",
  [string]$ControlPlaneSourceDb = "dfarm_qa_cp_src",
  [string]$ControlPlaneRestoreDb = "dfarm_qa_cp_restore",
  [string]$TenantSourceDb = "dfarm_qa_ten_src",
  [string]$TenantRestoreDb = "dfarm_qa_ten_restore",
  [string]$BackupDir = $env:TEMP,
  [switch]$UseEphemeralDockerContainer,
  [switch]$AllowIsolatedStagingHost,
  [switch]$RunDeepPgSuites,
  [string]$DockerContainerName = "dfarm-pg17-qa-disposable"
)

$ErrorActionPreference = "Stop"

$DISPOSABLE_DB_PATTERN = "^dfarm_qa_[a-z0-9_]{2,40}$"
$RESERVED_SYSTEM_DBS = @("postgres", "template0", "template1", "dfarm_central", "dfarm_prod", "dfarm_production")

function Assert-SafeDisposableUrl([string]$url, [bool]$allowStaging) {
  if ([string]::IsNullOrWhiteSpace($url)) { throw "AdminConnectionUrl is required." }
  $lower = $url.ToLowerInvariant()
  if ($lower -match "fecxjzwookyirqbptsqg|dfarm-backend\.onrender\.com|\.onrender\.com|pooler\.supabase\.com|supabase\.co|supabase\.com|\.neon\.tech|\.rds\.amazonaws\.com|postgres\.database\.azure\.com") {
    throw "SAFETY ABORT: Refusing to run disposable migration/restore verification against production or hosted cloud database host."
  }
  $uri = $null
  try {
    $uri = [System.Uri]$url
  } catch {
    throw "SAFETY ABORT: Invalid AdminConnectionUrl format."
  }
  if ($uri.Scheme -notin @("postgresql", "postgres")) {
    throw "SAFETY ABORT: AdminConnectionUrl must use postgresql:// or postgres:// scheme."
  }
  if ([string]::IsNullOrWhiteSpace($uri.Host)) {
    throw "SAFETY ABORT: AdminConnectionUrl host is empty."
  }
  if (-not $allowStaging -and $uri.Host -notin @("127.0.0.1", "localhost", "::1")) {
    throw "SAFETY ABORT: Refusing non-localhost PostgreSQL host '$($uri.Host)' without -AllowIsolatedStagingHost."
  }
  if ($allowStaging -and ($lower -match "sslmode=disable")) {
    throw "SAFETY ABORT: Refusing sslmode=disable on remote staging host '$($uri.Host)'."
  }
}

function Assert-ValidDisposableDbNames([string[]]$dbNames) {
  $seen = @{}
  foreach ($dbName in $dbNames) {
    if ([string]::IsNullOrWhiteSpace($dbName)) {
      throw "SAFETY ABORT: Disposable database name cannot be empty."
    }
    $trimmed = $dbName.Trim()
    if ($trimmed -in $RESERVED_SYSTEM_DBS) {
      throw "SAFETY ABORT: Refusing reserved/non-test database name '$trimmed'."
    }
    if ($trimmed -notmatch $DISPOSABLE_DB_PATTERN) {
      throw "SAFETY ABORT: Database name '$trimmed' violates strict disposable pattern '$DISPOSABLE_DB_PATTERN'."
    }
    if ($seen.ContainsKey($trimmed)) {
      throw "SAFETY ABORT: Duplicate disposable database name '$trimmed' across source/restore parameters."
    }
    $seen[$trimmed] = $true
  }
}

Assert-SafeDisposableUrl $AdminConnectionUrl $AllowIsolatedStagingHost.IsPresent
$allDisposableDbs = @($ControlPlaneSourceDb, $ControlPlaneRestoreDb, $TenantSourceDb, $TenantRestoreDb)
Assert-ValidDisposableDbNames $allDisposableDbs

$startedContainer = $false
$createdDisposableDbs = @()
$runPsql = $null
$cpDumpFile = Join-Path $BackupDir "dfarm_qa_cp_src.dump"
$tenDumpFile = Join-Path $BackupDir "dfarm_qa_ten_src.dump"

$scrubEnvKeys = @(
  "CENTRAL_DATABASE_URL",
  "TENANT_DATABASE_URL",
  "DATABASE_URL",
  "DIRECT_URL",
  "DATABASE_TLS_MODE",
  "TEST_POSTGRES_URL",
  "POSTGRES_URL",
  "PGHOST",
  "PGPORT",
  "PGUSER",
  "PGPASSWORD",
  "PGDATABASE",
  "PGSSLMODE"
)
$savedEnv = @{}
foreach ($k in $scrubEnvKeys) {
  $savedEnv[$k] = [System.Environment]::GetEnvironmentVariable($k, "Process")
}

try {
  # Immediately scrub inherited DB and libpq environment variables before executing any tool
  foreach ($k in $scrubEnvKeys) {
    Remove-Item "Env:$k" -ErrorAction SilentlyContinue
  }

  if ($UseEphemeralDockerContainer) {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
      throw "BLOCKED: docker CLI not found on PATH."
    }
    $dockerCheck = docker info 2>&1
    if ($LASTEXITCODE -ne 0) {
      throw "BLOCKED: Docker daemon is not running ($dockerCheck)."
    }
    docker rm -f $DockerContainerName 2>$null | Out-Null
    docker run -d --name $DockerContainerName -e POSTGRES_PASSWORD=dfarm_test_pw -p 55432:5432 postgres:17-alpine | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed to start ephemeral postgres:17-alpine container." }
    $startedContainer = $true
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
      docker exec $DockerContainerName pg_isready -U postgres | Out-Null
      if ($LASTEXITCODE -eq 0) { $ready = $true; break }
      Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw "Timed out waiting for ephemeral Postgres 17 container readiness." }
  } else {
    foreach ($cmd in @("psql", "pg_dump", "pg_restore")) {
      if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
        throw "NOT EXECUTED: '$cmd' is unavailable on PATH and -UseEphemeralDockerContainer was not specified."
      }
    }
  }

  $runPsql = {
    param([string]$url, [string]$sql)
    if ($UseEphemeralDockerContainer) {
      $uri = [System.Uri]$url
      $db = $uri.AbsolutePath.TrimStart('/')
      $out = $sql | docker exec -i $DockerContainerName psql -U postgres -d $db -v ON_ERROR_STOP=1 -At
    } else {
      $out = $sql | & psql $url -v ON_ERROR_STOP=1 -At
    }
    if ($LASTEXITCODE -ne 0) { throw "psql command failed against target database." }
    return ($out -join "`n").Trim()
  }

  $replaceDb = {
    param([string]$baseUrl, [string]$dbName)
    $builder = [System.UriBuilder]::new($baseUrl)
    $builder.Path = "/$dbName"
    return $builder.Uri.AbsoluteUri
  }

  $cpSrcUrl = & $replaceDb $AdminConnectionUrl $ControlPlaneSourceDb
  $cpRstUrl = & $replaceDb $AdminConnectionUrl $ControlPlaneRestoreDb
  $tenSrcUrl = & $replaceDb $AdminConnectionUrl $TenantSourceDb
  $tenRstUrl = & $replaceDb $AdminConnectionUrl $TenantRestoreDb

  $orgA = "11111111-1111-4111-8111-111111111111"
  $orgB = "22222222-2222-4222-8222-222222222222"
  $centerA1 = "33333333-3333-4333-8333-333333333331"
  $centerA2 = "33333333-3333-4333-8333-333333333332"
  $centerB1 = "33333333-3333-4333-8333-333333333333"
  $userSupA = "44444444-4444-4444-8444-444444444441"
  $custA = "55555555-5555-4555-8555-555555555551"
  $custB = "55555555-5555-4555-8555-555555555552"

  # 1. Create strictly validated disposable source & restore databases (registered immediately for finally cleanup)
  foreach ($dbName in $allDisposableDbs) {
    if ($dbName -notmatch $DISPOSABLE_DB_PATTERN) {
      throw "SAFETY ABORT: Refusing to create/drop non-QA database '$dbName'."
    }
    $createdDisposableDbs += $dbName
    & $runPsql $AdminConnectionUrl "DROP DATABASE IF EXISTS $dbName WITH (FORCE); CREATE DATABASE $dbName;" | Out-Null
  }

  # 2. Seed Supabase-compatible roles & auth.uid() stub matching production Postgres runtime
  $roleSeed = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN CREATE ROLE authenticator NOINHERIT LOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dfarm_rls_verify') THEN CREATE ROLE dfarm_rls_verify NOLOGIN NOBYPASSRLS; END IF;
END `$`$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS `$`$ SELECT NULL::uuid; `$`$ LANGUAGE sql STABLE;
"@
  foreach ($dbUrl in @($cpSrcUrl, $cpRstUrl, $tenSrcUrl, $tenRstUrl)) {
    & $runPsql $dbUrl $roleSeed | Out-Null
  }

  # 3. Validate migration catalog dynamically and derive expected active track counts
  $catalogJson = node -e "import('./packages/database/dist/catalog.js').then(m => { const summary = m.validateMigrationsDirectory(m.resolveMigrationsDir()); console.log(JSON.stringify(summary)); })"
  if ($LASTEXITCODE -ne 0) { throw "Migration catalog validation failed." }
  $catalogSummary = $catalogJson | ConvertFrom-Json
  $expectedCpCount = [int]$catalogSummary.controlPlaneCount
  $expectedTenCount = [int]$catalogSummary.tenantOperationalCount

  node scripts/migrate.js --validate-only
  if ($LASTEXITCODE -ne 0) { throw "Migration CLI validate-only check failed." }

  $env:CENTRAL_DATABASE_URL = $cpSrcUrl
  $env:TENANT_DATABASE_URL = $tenSrcUrl
  $env:DATABASE_TLS_MODE = if ($AllowIsolatedStagingHost) { "require" } else { "disable" }

  # 4. Apply complete Control Plane & Tenant Operational tracks + verify idempotent re-run
  node scripts/migrate.js --track=control-plane
  if ($LASTEXITCODE -ne 0) { throw "Control-plane migration failed." }
  node scripts/migrate.js --track=control-plane
  if ($LASTEXITCODE -ne 0) { throw "Control-plane idempotent re-run failed." }

  node scripts/migrate.js --track=tenant --dairy-id="$orgA"
  if ($LASTEXITCODE -ne 0) { throw "Tenant-operational migration failed." }
  node scripts/migrate.js --track=tenant --dairy-id="$orgA"
  if ($LASTEXITCODE -ne 0) { throw "Tenant-operational idempotent re-run failed." }

  # 5. Reconcile migration registry counts & verify quarantine exclusion
  $cpMigCount = [int](& $runPsql $cpSrcUrl "SELECT count(*) FROM schema_migrations WHERE name NOT LIKE '%031_remove_dairy_admin%';")
  $tenMigCount = [int](& $runPsql $tenSrcUrl "SELECT count(*) FROM schema_migrations WHERE name NOT LIKE '%031_remove_dairy_admin%';")
  $quarantinedApplied = [int](& $runPsql $cpSrcUrl "SELECT count(*) FROM schema_migrations WHERE name = '031_remove_dairy_admin_7507495615.sql';")
  $quarantinedTenApplied = [int](& $runPsql $tenSrcUrl "SELECT count(*) FROM schema_migrations WHERE name = '031_remove_dairy_admin_7507495615.sql';")
  if ($cpMigCount -ne $expectedCpCount) { throw "Expected $expectedCpCount applied control-plane migrations, got $cpMigCount." }
  if ($tenMigCount -ne $expectedTenCount) { throw "Expected $expectedTenCount applied tenant-operational migrations, got $tenMigCount." }
  if ($quarantinedApplied -ne 0 -or $quarantinedTenApplied -ne 0) { throw "Quarantined migration 031_remove_dairy_admin_7507495615.sql MUST NOT be applied." }

  # 6. Seed non-production multi-tenant & multi-center test rows in both DBs
  $cpSeedSql = @"
INSERT INTO organizations (id, name, code, status)
VALUES
  ('$orgA', 'QA Staging Dairy A', 'QAD01', 'ACTIVE'),
  ('$orgB', 'QA Staging Dairy B', 'QAD02', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;
"@
  & $runPsql $cpSrcUrl $cpSeedSql | Out-Null

  $tenSeedSql = @"
INSERT INTO organizations (id, name, code, status)
VALUES
  ('$orgA', 'QA Staging Dairy A', 'QAD01', 'ACTIVE'),
  ('$orgB', 'QA Staging Dairy B', 'QAD02', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;

INSERT INTO dairy_centers (id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status)
VALUES
  ('$centerA1', '$orgA', 'CA1', 'Center A1', 'Road 1', 'Pune', 'Pune', 'MH', '411001', '+919000000101', 'ACTIVE'),
  ('$centerA2', '$orgA', 'CA2', 'Center A2', 'Road 2', 'Pune', 'Pune', 'MH', '411001', '+919000000102', 'ACTIVE'),
  ('$centerB1', '$orgB', 'CB1', 'Center B1', 'Road 3', 'Belagavi', 'Belagavi', 'KA', '590001', '+919000000103', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;

INSERT INTO users (id, organization_id, username, full_name, email, phone_number, role, user_role, status)
VALUES
  ('$userSupA', '$orgA', 'qa_sup_a1', 'QA Supervisor A1', 'qasup@local.test', '+919000000201', 'SUPERVISOR', 'SUPERVISOR', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;

INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
VALUES (gen_random_uuid(), '$userSupA', '$centerA1', TRUE)
ON CONFLICT (user_id, center_id) DO NOTHING;

INSERT INTO customers (id, organization_id, primary_center_id, farmer_code, full_name, normalized_mobile_number, registration_status, status)
VALUES
  ('$custA', '$orgA', '$centerA1', 'QA-A1', 'QA Farmer A', '9000000301', 'APPROVED', 'ACTIVE'),
  ('$custB', '$orgB', '$centerB1', 'QA-B1', 'QA Farmer B', '9000000302', 'APPROVED', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;
"@
  & $runPsql $tenSrcUrl $tenSeedSql | Out-Null

  # 7. Verify live RLS tenant isolation & center-level assignment under NOBYPASSRLS role
  $rlsVerifySql = @"
GRANT USAGE ON SCHEMA public TO dfarm_rls_verify;
GRANT SELECT ON customers, dairy_centers, user_center_assignments TO dfarm_rls_verify;
BEGIN;
SET LOCAL ROLE dfarm_rls_verify;
SELECT set_config('app.current_organization_id', '$orgA', true);
SELECT count(*) FROM customers;
SELECT set_config('app.current_organization_id', '$orgB', true);
SELECT count(*) FROM customers;
SELECT set_config('app.current_organization_id', '', true);
SELECT count(*) FROM customers;
ROLLBACK;
SELECT count(*) FROM user_center_assignments uca JOIN dairy_centers dc ON dc.id = uca.center_id WHERE uca.user_id = '$userSupA' AND dc.id = '$centerA1';
SELECT count(*) FROM user_center_assignments uca JOIN dairy_centers dc ON dc.id = uca.center_id WHERE uca.user_id = '$userSupA' AND dc.id = '$centerA2';
"@
  $rlsResult = & $runPsql $tenSrcUrl $rlsVerifySql
  $rlsLines = @($rlsResult -split "\r?\n" | Where-Object { $_ -match '^\d+$' })
  if ($rlsLines.Count -lt 5 -or $rlsLines[0] -ne '1' -or $rlsLines[1] -ne '1' -or $rlsLines[2] -ne '0' -or $rlsLines[3] -ne '1' -or $rlsLines[4] -ne '0') {
    throw "Tenant RLS or center-level isolation check failed! Observed counts: $($rlsLines -join ',')"
  }

  # 8. Capture comprehensive pre-restore schema + migration + RLS + invariant fingerprint
  $inspectSql = @"
SELECT
  (SELECT count(*) FROM pg_extension WHERE extname IN ('uuid-ossp', 'pgcrypto')) AS ext_count,
  (SELECT count(*) FROM schema_migrations) AS mig_count,
  (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public') AS tables_count,
  (SELECT count(*) FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public') AS constraints_count,
  (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public') AS indexes_count,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class cl ON cl.oid = t.tgrelid JOIN pg_namespace n ON n.oid = cl.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal) AS triggers_count,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public') AS functions_count,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relrowsecurity) AS rls_tables,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') AS rls_policies,
  (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon','authenticated','service_role')) AS role_grants,
  (SELECT count(*) FROM organizations) AS org_rows;
"@

  $preCpStats = & $runPsql $cpSrcUrl $inspectSql
  $preTenStats = & $runPsql $tenSrcUrl $inspectSql

  # 9. pg_dump -> empty DB -> pg_restore for BOTH Control Plane and Tenant Operational DBs
  if ($UseEphemeralDockerContainer) {
    docker exec $DockerContainerName pg_dump -U postgres -Fc -d $ControlPlaneSourceDb -f /tmp/dfarm_qa_cp.dump
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed on $ControlPlaneSourceDb." }
    docker exec $DockerContainerName pg_restore -U postgres -d $ControlPlaneRestoreDb --no-owner --exit-on-error /tmp/dfarm_qa_cp.dump
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed on $ControlPlaneRestoreDb." }

    docker exec $DockerContainerName pg_dump -U postgres -Fc -d $TenantSourceDb -f /tmp/dfarm_qa_ten.dump
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed on $TenantSourceDb." }
    docker exec $DockerContainerName pg_restore -U postgres -d $TenantRestoreDb --no-owner --exit-on-error /tmp/dfarm_qa_ten.dump
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed on $TenantRestoreDb." }
  } else {
    & pg_dump $cpSrcUrl -Fc -f $cpDumpFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed on $ControlPlaneSourceDb." }
    & pg_restore -d $cpRstUrl --no-owner --exit-on-error $cpDumpFile
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed on $ControlPlaneRestoreDb." }

    & pg_dump $tenSrcUrl -Fc -f $tenDumpFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed on $TenantSourceDb." }
    & pg_restore -d $tenRstUrl --no-owner --exit-on-error $tenDumpFile
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed on $TenantRestoreDb." }
  }

  $postCpStats = & $runPsql $cpRstUrl $inspectSql
  $postTenStats = & $runPsql $tenRstUrl $inspectSql
  Write-Output "CP_PRE_RESTORE=$preCpStats"
  Write-Output "CP_POST_RESTORE=$postCpStats"
  Write-Output "TEN_PRE_RESTORE=$preTenStats"
  Write-Output "TEN_POST_RESTORE=$postTenStats"

  if ($preCpStats -ne $postCpStats) {
    throw "Control-plane schema/RLS/row mismatch between source ($preCpStats) and restored ($postCpStats)!"
  }
  if ($preTenStats -ne $postTenStats) {
    throw "Tenant-operational schema/RLS/row mismatch between source ($preTenStats) and restored ($postTenStats)!"
  }

  # 10. Verify restored DB works operationally (full 5-assertion RLS/center parity + idempotent migration check)
  $postRestoreRls = & $runPsql $tenRstUrl $rlsVerifySql
  $postRlsLines = @($postRestoreRls -split "\r?\n" | Where-Object { $_ -match '^\d+$' })
  if ($postRlsLines.Count -lt 5 -or $postRlsLines[0] -ne '1' -or $postRlsLines[1] -ne '1' -or $postRlsLines[2] -ne '0' -or $postRlsLines[3] -ne '1' -or $postRlsLines[4] -ne '0') {
    throw "Post-restore RLS or center-level isolation check failed! Observed counts: $($postRlsLines -join ',')"
  }
  $env:CENTRAL_DATABASE_URL = $cpRstUrl
  $env:TENANT_DATABASE_URL = $tenRstUrl
  node scripts/migrate.js --track=control-plane
  if ($LASTEXITCODE -ne 0) { throw "Post-restore control-plane migration parity check failed." }
  node scripts/migrate.js --track=tenant --dairy-id="$orgA"
  if ($LASTEXITCODE -ne 0) { throw "Post-restore tenant migration parity check failed." }

  if ($RunDeepPgSuites) {
    $env:TEST_POSTGRES_URL = $AdminConnectionUrl
    foreach ($suite in @(
      "scripts/test-migration-066-pg.mjs",
      "scripts/test-migration-068-pg.mjs",
      "scripts/test-migration-069-pg.mjs",
      "scripts/test-migration-070-pg.mjs",
      "scripts/test-migration-071-pg.mjs"
    )) {
      node $suite
      if ($LASTEXITCODE -ne 0) { throw "Deep PostgreSQL verification suite '$suite' failed." }
    }
  }

  Write-Output "PG17_MIGRATION_AND_BACKUP_RESTORE=PASS"
}
finally {
  # Guaranteed cleanup on BOTH pass and failure paths, restricted strictly to regex-validated dfarm_qa_* names
  if ($null -ne $runPsql -and $createdDisposableDbs.Count -gt 0 -and -not $startedContainer) {
    foreach ($dbName in $createdDisposableDbs) {
      if ($dbName -match $DISPOSABLE_DB_PATTERN) {
        try {
          & $runPsql $AdminConnectionUrl "DROP DATABASE IF EXISTS $dbName WITH (FORCE);" | Out-Null
        } catch {
          Write-Warning "Cleanup warning: could not drop disposable database '$dbName'."
        }
      }
    }
  }
  if (Test-Path $cpDumpFile) { Remove-Item -Force $cpDumpFile -ErrorAction SilentlyContinue }
  if (Test-Path $tenDumpFile) { Remove-Item -Force $tenDumpFile -ErrorAction SilentlyContinue }

  foreach ($k in $savedEnv.Keys) {
    if ($null -eq $savedEnv[$k]) {
      Remove-Item "Env:$k" -ErrorAction SilentlyContinue
    } else {
      [System.Environment]::SetEnvironmentVariable($k, $savedEnv[$k], "Process")
    }
  }
  if ($startedContainer) {
    docker rm -f $DockerContainerName 2>$null | Out-Null
  }
}
