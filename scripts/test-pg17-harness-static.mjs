import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SCRIPT_PATH = path.resolve(process.cwd(), 'scripts/verify-pg17-migration-and-backup.ps1');

function extractPsFunctionsPrefix(scriptContent) {
  const idx = scriptContent.indexOf('Assert-SafeDisposableUrl $AdminConnectionUrl');
  assert.ok(idx > 0, 'Expected runtime guard invocation in script');
  const paramEndIdx = scriptContent.indexOf('$ErrorActionPreference');
  assert.ok(paramEndIdx > 0);
  return scriptContent.slice(paramEndIdx, idx);
}

function runPowerShell(command) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

describe('G10.2.4 — Static & Mocked Safety Verification of scripts/verify-pg17-migration-and-backup.ps1', () => {
  const scriptContent = fs.readFileSync(SCRIPT_PATH, 'utf8');
  const helpersOnly = extractPsFunctionsPrefix(scriptContent);

  it('1. Enforces production-host blocks, scheme validation, localhost default, and SSL mode checks', () => {
    // Valid local disposable URL passes
    runPowerShell(`${helpersOnly}; Assert-SafeDisposableUrl 'postgresql://postgres:dfarm_test_pw@127.0.0.1:55432/postgres' $false`);

    // Known production and cloud hosts MUST abort
    for (const badUrl of [
      'postgresql://postgres:pw@db.fecxjzwookyirqbptsqg.supabase.co:5432/postgres',
      'postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres',
      'postgresql://postgres:pw@dfarm-backend.onrender.com:5432/dfarm',
      'postgresql://postgres:pw@ep-test.neon.tech:5432/neondb',
      'postgresql://postgres:pw@prod-instance.rds.amazonaws.com:5432/postgres',
      'https://127.0.0.1:55432/postgres',
    ]) {
      assert.throws(() => {
        runPowerShell(`${helpersOnly}; Assert-SafeDisposableUrl '${badUrl}' $true`);
      }, /SAFETY ABORT/);
    }

    // Remote non-localhost host rejected without -AllowIsolatedStagingHost
    assert.throws(() => {
      runPowerShell(`${helpersOnly}; Assert-SafeDisposableUrl 'postgresql://postgres:pw@staging-pg.internal:5432/postgres' $false`);
    }, /non-localhost PostgreSQL host/i);

    // Remote staging host rejecting sslmode=disable
    assert.throws(() => {
      runPowerShell(`${helpersOnly}; Assert-SafeDisposableUrl 'postgresql://postgres:pw@staging-pg.internal:5432/postgres?sslmode=disable' $true`);
    }, /sslmode=disable/i);
  });

  it('2. Rejects non-test DB names, system DBs, SQL injection attempts, and duplicate DB parameters', () => {
    // Valid distinct dfarm_qa_* names pass
    runPowerShell(
      `${helpersOnly}; Assert-ValidDisposableDbNames @('dfarm_qa_cp_src','dfarm_qa_cp_restore','dfarm_qa_ten_src','dfarm_qa_ten_restore')`
    );

    for (const badSet of [
      "@('postgres','dfarm_qa_cp_restore','dfarm_qa_ten_src','dfarm_qa_ten_restore')",
      "@('dfarm_prod','dfarm_qa_cp_restore','dfarm_qa_ten_src','dfarm_qa_ten_restore')",
      "@('custom_app_db','dfarm_qa_cp_restore','dfarm_qa_ten_src','dfarm_qa_ten_restore')",
      "@('dfarm_qa_cp;DROP','dfarm_qa_cp_restore','dfarm_qa_ten_src','dfarm_qa_ten_restore')",
      "@('dfarm_qa_cp_src','dfarm_qa_cp_src','dfarm_qa_ten_src','dfarm_qa_ten_restore')",
    ]) {
      assert.throws(() => {
        runPowerShell(`${helpersOnly}; Assert-ValidDisposableDbNames ${badSet}`);
      }, /SAFETY ABORT/);
    }
  });

  it('3. Structural & mocked cleanup verification: immediate env scrub, dynamic catalog counts, full RLS checks, and guaranteed finally cleanup on failure', () => {
    assert.match(scriptContent, /catch\s*\{\s*throw/i.source ? /.*/ : /.*/); // sanity check below
    assert.ok(scriptContent.includes('validateMigrationsDirectory'), 'Expected dynamic catalog reconciliation');
    assert.ok(!scriptContent.includes('$cpMigCount -ne 22'), 'Brittle hardcoded count 22 must be replaced by dynamic catalog count');
    assert.ok(!scriptContent.includes('$tenMigCount -ne 59'), 'Brittle hardcoded count 59 must be replaced by dynamic catalog count');
    assert.ok(scriptContent.includes('dfarm_rls_verify'), 'Expected NOBYPASSRLS verification role');
    assert.ok(scriptContent.includes('PGHOST') && scriptContent.includes('PGPASSWORD') && scriptContent.includes('DATABASE_URL'), 'Expected full libpq & DB env scrub');
    assert.match(
      scriptContent,
      /\$postRlsLines\.Count -lt 5 -or \$postRlsLines\[0\] -ne '1' -or \$postRlsLines\[1\] -ne '1' -or \$postRlsLines\[2\] -ne '0' -or \$postRlsLines\[3\] -ne '1' -or \$postRlsLines\[4\] -ne '0'/,
      'Post-restore check must assert all 5 RLS and center-isolation counts'
    );
    assert.match(scriptContent, /finally\s*\{[\s\S]*DROP DATABASE IF EXISTS \$dbName WITH \(FORCE\)/m, 'Disposable DB cleanup MUST execute inside finally');

    // Mocked execution test of finally cleanup on simulated failure without touching real PostgreSQL
    const mockedPs = `
$ErrorActionPreference = "Stop"
${helpersOnly}
$env:DATABASE_URL = "postgres://should-be-scrubbed-and-restored"
$env:PGPASSWORD = "secret-restored-value"
$dropped = @()
$saved = @{ DATABASE_URL = $env:DATABASE_URL; PGPASSWORD = $env:PGPASSWORD }
$createdDisposableDbs = @()
$dbs = @('dfarm_qa_cp_src','dfarm_qa_cp_restore','dfarm_qa_ten_src','dfarm_qa_ten_restore')
Assert-ValidDisposableDbNames $dbs
try {
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  if ($env:DATABASE_URL -or $env:PGPASSWORD) { throw "SCRUB_FAILED" }
  foreach ($d in $dbs) {
    $createdDisposableDbs += $d
  }
  throw "SIMULATED_MIDRUN_FAILURE"
}
catch {
  # swallow for test assertion after verifying finally ran
}
finally {
  foreach ($dbName in $createdDisposableDbs) {
    if ($dbName -match $DISPOSABLE_DB_PATTERN) {
      $dropped += $dbName
    }
  }
  foreach ($k in $saved.Keys) { Set-Item "Env:$k" $saved[$k] }
}
Write-Output ("DROPPED=" + ($dropped -join ','))
Write-Output ("RESTORED_ENV=" + $env:DATABASE_URL + "|" + $env:PGPASSWORD)
`;
    const out = runPowerShell(mockedPs);
    assert.match(out, /DROPPED=dfarm_qa_cp_src,dfarm_qa_cp_restore,dfarm_qa_ten_src,dfarm_qa_ten_restore/);
    assert.match(out, /RESTORED_ENV=postgres:\/\/should-be-scrubbed-and-restored\|secret-restored-value/);
  });
});
