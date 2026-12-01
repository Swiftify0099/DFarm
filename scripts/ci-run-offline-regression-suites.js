import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const REPORT_DIR = path.resolve(
  process.env['CI_REPORT_DIR'] || '.temp/ci-reports/offline-backend'
);

const OFFLINE_REGRESSION_SUITES = [
  {
    category: 'Sync Repair & Fail-Closed',
    name: 'Main Sync Repair Regression Suite',
    path: 'services/backend/tests/main-sync-repair-regressions.test.js',
  },
  {
    category: 'Billing, Payments & Tenant Routing',
    name: 'Post-Push Gaps Regression Suite',
    path: 'services/backend/tests/restart-postpush-gaps.test.js',
  },
  {
    category: 'Pool & Shutdown Lifecycle',
    name: 'Offline Pool Lifecycle Suite',
    path: 'services/backend/tests/restart037-pool-lifecycle.test.js',
  },
  {
    category: 'Biometrics',
    name: 'Biometric Encryption & Engine Suite',
    path: 'services/backend/tests/biometric-engine.test.js',
  },
  {
    category: 'Biometrics & Tenant Isolation',
    name: 'Face Biometric & Tenant Isolation E2E Suite',
    path: 'services/backend/tests/face-biometric-and-tenant-isolation-e2e.test.js',
  },
  {
    category: 'Biometrics',
    name: 'Face Biometric & Search E2E Suite',
    path: 'services/backend/tests/face-biometric-and-search-e2e.test.js',
  },
  {
    category: 'Biometrics',
    name: 'Customer Face Biometrics Update Resolution Suite',
    path: 'services/backend/tests/customer-face-biometrics-update-resolution.test.js',
  },
  {
    category: 'Biometrics & Ledger',
    name: 'Face 1:N Recognition & Customer Ledger E2E Suite',
    path: 'services/backend/tests/face-1n-recognition-customer-ledger-e2e.test.js',
  },
  {
    category: 'Biometrics',
    name: 'Customer Face API 404 & Network Fix Suite',
    path: 'services/backend/tests/customer-face-api-404-network-fix.test.js',
  },
  {
    category: 'Tenant Isolation',
    name: 'RESTART-03 Tenant Isolation & Ownership Suite',
    path: 'services/backend/tests/restart03-tenant-isolation-and-ownership.test.js',
  },
  {
    category: 'Tenant Isolation',
    name: 'RESTART-03.2 Operational Repository Isolation Suite',
    path: 'services/backend/tests/restart032-operational-repository-isolation.test.js',
  },
  {
    category: 'Device Auth & Security',
    name: 'RESTART-04 Device Auth & Route Security Suite',
    path: 'services/backend/tests/restart04-device-auth-and-route-security.test.js',
  },
  {
    category: 'Realtime Outbox Isolation',
    name: 'RESTART-09 Outbox Isolation Unit Suite',
    path: 'services/backend/tests/restart09-outbox-isolation-unit.test.js',
  },
  {
    category: 'Financial Tenant Isolation',
    name: 'RESTART-10 Union Bank Tenant Isolation Unit Suite',
    path: 'services/backend/tests/restart10-union-bank-tenant-isolation-unit.test.js',
  },
  {
    category: 'Tenant Isolation',
    name: 'Tenant Database Isolation Suite',
    path: 'services/backend/tests/tenant-database-isolation.test.js',
  },
  {
    category: 'Tenant Isolation',
    name: 'Super Admin Tenant Database Control Suite',
    path: 'services/backend/tests/super-admin-tenant-database-control.test.js',
  },
  {
    category: 'Architecture',
    name: 'Clean Architecture Boundary Suite',
    path: 'services/backend/tests/clean-architecture.test.js',
  },
];

function parseTapStats(output) {
  const lastMatch = (regex) => {
    const matches = [...output.matchAll(regex)];
    return matches.length > 0 ? matches[matches.length - 1] : null;
  };

  const testsMatch = lastMatch(/^# tests\s+(\d+)/gm);
  const passMatch = lastMatch(/^# pass\s+(\d+)/gm);
  const failMatch = lastMatch(/^# fail\s+(\d+)/gm);
  const skippedMatch = lastMatch(/^# skipped\s+(\d+)/gm);
  const cancelledMatch = lastMatch(/^# cancelled\s+(\d+)/gm);

  const hasTapSummary = Boolean(testsMatch && passMatch && failMatch && skippedMatch);
  const tests = testsMatch ? Number(testsMatch[1]) : 0;
  const pass = passMatch ? Number(passMatch[1]) : 0;
  const parsedFail = failMatch ? Number(failMatch[1]) : 0;
  const parsedSkipped = skippedMatch ? Number(skippedMatch[1]) : 0;
  const cancelled = cancelledMatch ? Number(cancelledMatch[1]) : 0;

  const topLevelNotOk = (output.match(/^not ok\s+\d+\b/gm) || []).length;
  const nestedNotOk = (output.match(/^\s+not ok\s+\d+\b/gm) || []).length;
  const tapSkipDirectives = (output.match(/^\s*ok\s+\d+\s+-\s+.*#\s*SKIP\b/gim) || []).length;

  const fail = parsedFail > 0 ? parsedFail : topLevelNotOk + nestedNotOk;
  const skipped = Math.max(parsedSkipped, tapSkipDirectives);
  const hasNotOk = topLevelNotOk > 0 || nestedNotOk > 0;

  return {
    hasTapSummary,
    tests,
    pass,
    fail,
    skipped,
    cancelled,
    hasNotOk,
  };
}

function runSuite(suitePath, sharedEphemeralKeys) {
  return new Promise((resolve) => {
    const childEnv = { ...process.env };
    delete childEnv['REQUIRE_REAL_POSTGRES'];
    delete childEnv['TEST_REAL_POSTGRES'];
    delete childEnv['TEST_POSTGRES_URL'];
    childEnv['NODE_ENV'] = 'test';
    childEnv['DATABASE_URL'] = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
    childEnv['CENTRAL_DATABASE_URL'] = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
    childEnv['DATABASE_PROVISIONER_URL'] = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
    childEnv['DIRECT_URL'] = 'postgresql://postgres:postgres@127.0.0.1:59999/offline_test';
    childEnv['SUPABASE_URL'] = 'http://127.0.0.1:59998';
    childEnv['SUPABASE_ANON_KEY'] = 'placeholder_supabase_anon_key_for_test';
    childEnv['SUPABASE_SERVICE_ROLE_KEY'] = 'placeholder_supabase_service_role_key_for_test';
    childEnv['TENANT_POOL_CONNECTION_TIMEOUT_MS'] = '500';
    childEnv['DATA_ENCRYPTION_KEY_HEX'] =
      childEnv['DATA_ENCRYPTION_KEY_HEX'] || sharedEphemeralKeys.dataKeyHex;
    childEnv['JWT_SECRET'] = childEnv['JWT_SECRET'] || sharedEphemeralKeys.jwtSecret;
    childEnv['TENANT_DB_ENCRYPTION_KEY'] =
      childEnv['TENANT_DB_ENCRYPTION_KEY'] || sharedEphemeralKeys.tenantKeyHex;
    childEnv['CREDENTIAL_ENCRYPTION_KEY'] =
      childEnv['CREDENTIAL_ENCRYPTION_KEY'] || sharedEphemeralKeys.credKeyHex;

    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', suitePath], {
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const s = chunk.toString();
      stdout += s;
      process.stdout.write(s);
    });
    child.stderr.on('data', (chunk) => {
      const s = chunk.toString();
      stderr += s;
      process.stderr.write(s);
    });
    child.on('close', (code) => {
      resolve({
        exitCode: code ?? 1,
        stdout,
        stderr,
      });
    });
  });
}

async function main() {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const sharedEphemeralKeys = {
    dataKeyHex: crypto.randomBytes(32).toString('hex'),
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    tenantKeyHex: crypto.randomBytes(32).toString('hex'),
    credKeyHex: crypto.randomBytes(32).toString('hex'),
  };

  const results = [];
  for (const suite of OFFLINE_REGRESSION_SUITES) {
    console.log(`\n========================================================================`);
    console.log(`Executing [${suite.category}] ${suite.name} (${suite.path}) [Offline Mode]`);
    console.log(`========================================================================`);

    const run = await runSuite(suite.path, sharedEphemeralKeys);
    const stats = parseTapStats(run.stdout);
    const passed =
      run.exitCode === 0 &&
      stats.hasTapSummary &&
      stats.tests > 0 &&
      stats.pass === stats.tests &&
      stats.fail === 0 &&
      stats.skipped === 0 &&
      stats.cancelled === 0 &&
      !stats.hasNotOk;

    const logFile = path.join(
      REPORT_DIR,
      `${path.basename(suite.path, path.extname(suite.path))}.tap.log`
    );
    fs.writeFileSync(
      logFile,
      `${run.stdout}\n${run.stderr ? `\n--- STDERR ---\n${run.stderr}` : ''}`,
      'utf8'
    );

    results.push({
      ...suite,
      ...stats,
      exitCode: run.exitCode,
      passed,
      logFile,
    });
  }

  const totalTests = results.reduce((sum, r) => sum + r.tests, 0);
  const totalPass = results.reduce((sum, r) => sum + r.pass, 0);
  const totalFail = results.reduce((sum, r) => sum + r.fail, 0);
  const totalSkipped = results.reduce((sum, r) => sum + r.skipped, 0);

  const markdown = [
    `## Offline Backend Regression Gate Summary (pg-mem / Unit Isolation)`,
    ``,
    `- **Scope Note:** Executed in strict offline isolation (\`127.0.0.1:59999/offline_test\`, \`pg-mem\`); does not represent live PostgreSQL 17 integration (see dedicated PG17 workflow gates).`,
    `- **Totals:** \`${totalPass}/${totalTests} passed\`, \`${totalFail} failed\`, \`${totalSkipped} skipped\``,
    ``,
    `| Category | Suite | Tests | Pass | Fail | Skip | Exit | Status |`,
    `| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :--- |`,
    ...results.map(
      (r) =>
        `| ${r.category} | \`${r.path}\` | ${r.tests} | ${r.pass} | ${r.fail} | ${r.skipped} | ${r.exitCode} | ${r.passed ? 'PASS' : 'FAIL'} |`
    ),
    ``,
  ].join('\n');

  fs.writeFileSync(path.join(REPORT_DIR, 'summary.md'), `${markdown}\n`, 'utf8');
  fs.writeFileSync(
    path.join(REPORT_DIR, 'summary.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        totals: { suites: results.length, tests: totalTests, pass: totalPass, fail: totalFail, skipped: totalSkipped },
        results: results.map(({ logFile: _logFile, ...rest }) => rest),
      },
      null,
      2
    ),
    'utf8'
  );

  console.log(`\n${markdown}`);

  const summaryPath = process.env['GITHUB_STEP_SUMMARY'];
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  }

  if (results.length !== OFFLINE_REGRESSION_SUITES.length || !results.every((r) => r.passed)) {
    console.error('OFFLINE REGRESSION GATE FAILED: One or more suites failed, skipped, or reported 0 tests.');
    process.exit(1);
  }

  console.log(
    `OFFLINE REGRESSION GATE PASSED: ${totalPass}/${totalTests} tests passed across ${results.length} suites with 0 skips and 0 failures.`
  );
}

main().catch((err) => {
  console.error(`Offline regression runner error: ${err?.message || err}`);
  process.exit(1);
});
