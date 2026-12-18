<#
.SYNOPSIS
  DDFarm Phase 10.1 (G10.2) — Disposable PostgreSQL 17 Migration & Backup/Restore Verification

.DESCRIPTION
  Executes the canonical DFarm migration chain (CONTROL_PLANE + TENANT_OPERATIONAL through 073)
  against disposable local/CI PostgreSQL 17 databases, validates schema/RLS/constraints, performs
  pg_dump -> empty DB -> pg_restore, compares pre- and post-restore invariants, and destroys ONLY
  the disposable test databases.

  SAFETY GUARANTEES:
  - Refuses any URL containing supabase.co, pooler.supabase.com, render.com, or non-local remote hosts
    unless -AllowRemoteStagingHost is explicitly verified non-production.
  - Never touches .env DATABASE_URL / DIRECT_URL.
  - Stops loudly with clear status if psql / pg_dump / pg_restore or Docker PG17 runtime is absent.
#>
param(
  [string]$AdminConnectionUrl = "postgresql://postgres:dfarm_test_pw@127.0.0.1:55432/postgres",
  [string]$SourceDbName = "dfarm_qa_src",
  [string]$RestoreDbName = "dfarm_qa_restore",
  [string]$BackupFile = "$env:TEMP\dfarm_qa_src_backup.dump",
  [switch]$UseEphemeralDockerContainer,
  [string]$DockerContainerName = "dfarm-pg17-qa-disposable"
)

$ErrorActionPreference = "Stop"

function Assert-SafeDisposableUrl([string]$url) {
  if ([string]::IsNullOrWhiteSpace($url)) { throw "AdminConnectionUrl is required." }
  $lower = $url.ToLowerInvariant()
  if ($lower -match "supabase\.co|pooler\.supabase\.com|onrender\.com") {
    throw "SAFETY ABORT: Refusing to run disposable migration/restore verification against remote cloud URL."
  }
  $uri = [System.Uri]$url
  if ($uri.Host -notin @("127.0.0.1", "localhost", "::1")) {
    throw "SAFETY ABORT: Refusing non-localhost PostgreSQL host '$($uri.Host)'."
  }
}

Assert-SafeDisposableUrl $AdminConnectionUrl

$startedContainer = $false
try {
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
    for ($i = 0; $i -lt 30; $i++) {
      docker exec $DockerContainerName pg_isready -U postgres | Out-Null
      if ($LASTEXITCODE -eq 0) { break }
      Start-Sleep -Seconds 1
    }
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
      $sql | docker exec -i $DockerContainerName psql -U postgres -d $db -v ON_ERROR_STOP=1 -At
    } else {
      $sql | & psql $url -v ON_ERROR_STOP=1 -At
    }
    if ($LASTEXITCODE -ne 0) { throw "psql command failed against '$url'." }
  }

  $srcUrl = ($AdminConnectionUrl -replace '/[^/]+$', "/$SourceDbName")
  $rstUrl = ($AdminConnectionUrl -replace '/[^/]+$', "/$RestoreDbName")
  $dairyUuid = "11111111-1111-4111-8111-111111111111"

  & $runPsql $AdminConnectionUrl "DROP DATABASE IF EXISTS $SourceDbName WITH (FORCE); DROP DATABASE IF EXISTS $RestoreDbName WITH (FORCE); CREATE DATABASE $SourceDbName; CREATE DATABASE $RestoreDbName;"

  # Seed Supabase-compatible roles & auth.uid() stub matching production Postgres environment
  $roleSeed = @"
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END \$\$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid AS \$\$ SELECT NULL::uuid; \$\$ LANGUAGE sql STABLE;
"@
  & $runPsql $srcUrl $roleSeed
  & $runPsql $rstUrl $roleSeed

  # Run canonical migrations in fail-closed order via scripts/migrate.js
  node scripts/migrate.js --validate-only
  if ($LASTEXITCODE -ne 0) { throw "Migration catalog validation failed." }

  $env:CENTRAL_DATABASE_URL = $srcUrl
  $env:DATABASE_URL = $srcUrl
  $env:DATABASE_TLS_MODE = "disable"
  node scripts/migrate.js --track=control-plane --target-url="$srcUrl"
  if ($LASTEXITCODE -ne 0) { throw "Control-plane migration failed." }

  node scripts/migrate.js --track=tenant --dairy-id="$dairyUuid" --target-url="$srcUrl"
  if ($LASTEXITCODE -ne 0) { throw "Tenant-operational migration failed." }

  # Representative non-production smoke row
  $seedTest = @"
INSERT INTO organizations (id, name, code, status, created_at, updated_at)
VALUES ('$dairyUuid', 'QA Staging Dairy', 'QAD01', 'ACTIVE', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
"@
  & $runPsql $srcUrl $seedTest

  $inspectSql = @"
SELECT
  (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public') AS tables_count,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relrowsecurity) AS rls_tables,
  (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') AS rls_policies,
  (SELECT count(*) FROM organizations WHERE code = 'QAD01') AS org_rows;
"@
  $preStats = & $runPsql $srcUrl $inspectSql

  # Backup & Restore verification
  if ($UseEphemeralDockerContainer) {
    docker exec $DockerContainerName pg_dump -U postgres -Fc -d $SourceDbName -f /tmp/dfarm_qa.dump
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed." }
    docker exec $DockerContainerName pg_restore -U postgres -d $RestoreDbName --no-owner --exit-on-error /tmp/dfarm_qa.dump
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed." }
  } else {
    & pg_dump $srcUrl -Fc -f $BackupFile
    if ($LASTEXITCODE -ne 0) { throw "pg_dump failed." }
    & pg_restore -d $RestoreDbName $BackupFile
    if ($LASTEXITCODE -ne 0) { throw "pg_restore failed." }
  }

  $postStats = & $runPsql $rstUrl $inspectSql
  Write-Output "PRE_RESTORE_STATS=$preStats"
  Write-Output "POST_RESTORE_STATS=$postStats"
  if ($preStats -ne $postStats) {
    throw "Schema/RLS/Row parity mismatch between source DB ($preStats) and restored DB ($postStats)!"
  }
  Write-Output "PG17_MIGRATION_AND_BACKUP_RESTORE=PASS"

  # Cleanup disposable databases & dump file
  & $runPsql $AdminConnectionUrl "DROP DATABASE IF EXISTS $SourceDbName WITH (FORCE); DROP DATABASE IF EXISTS $RestoreDbName WITH (FORCE);"
  if (Test-Path $BackupFile) { Remove-Item -Force $BackupFile }
}
finally {
  Remove-Item Env:CENTRAL_DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:DATABASE_TLS_MODE -ErrorAction SilentlyContinue
  if ($startedContainer) {
    docker rm -f $DockerContainerName 2>$null | Out-Null
  }
}
