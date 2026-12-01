import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ensureDisposablePg17Bootstrap } from './ci-pg17-bootstrap.js';

const TEST_PG_URL = process.env['TEST_POSTGRES_URL'] || '';
const REPORT_DIR = path.resolve(
  process.env['CI_REPORT_DIR'] || '.temp/ci-reports/database-pg17'
);

const SUITE = {
  name: 'Database Package Real PostgreSQL 17 & RLS Verification Suite',
  path: 'packages/database/tests/real-postgres-verification.test.js',
};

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

function runSuite(suitePath) {
  return new Promise((resolve) => {
    const childEnv = { ...process.env };
    delete childEnv['DATABASE_URL'];
    childEnv['NODE_ENV'] = 'test';
    childEnv['REQUIRE_REAL_POSTGRES'] = '1';
    childEnv['TEST_REAL_POSTGRES'] = '1';
    childEnv['DATABASE_TLS_MODE'] = 'disable';
    childEnv['TEST_POSTGRES_URL'] = TEST_PG_URL;
    childEnv['DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS'] =
      process.env['DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS'] || '';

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
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });
  });
}

async function main() {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const {
    preflight: { serverVersion, serverVersionNum, activeDb, activeUser },
  } = await ensureDisposablePg17Bootstrap({ connectionString: TEST_PG_URL, verifyProbeDb: false });
  console.log(
    `Verified disposable PG17 target for @dfarm/database (version=${serverVersion}, num=${serverVersionNum}, db=${activeDb}, user=${activeUser}).`
  );

  const run = await runSuite(SUITE.path);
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

  fs.writeFileSync(
    path.join(REPORT_DIR, 'real-postgres-verification.tap.log'),
    `${run.stdout}\n${run.stderr ? `\n--- STDERR ---\n${run.stderr}` : ''}`,
    'utf8'
  );

  const markdown = [
    `## Database Package Real PostgreSQL 17 Gate Summary`,
    ``,
    `- **PostgreSQL Version:** \`${serverVersion}\` (\`server_version_num=${serverVersionNum}\`)`,
    ``,
    `| Suite | Tests | Pass | Fail | Skip | Exit | Status |`,
    `| :--- | ---: | ---: | ---: | ---: | ---: | :--- |`,
    `| \`${SUITE.path}\` | ${stats.tests} | ${stats.pass} | ${stats.fail} | ${stats.skipped} | ${run.exitCode} | ${passed ? 'PASS' : 'FAIL'} |`,
    ``,
  ].join('\n');

  fs.writeFileSync(path.join(REPORT_DIR, 'summary.md'), `${markdown}\n`, 'utf8');
  console.log(`\n${markdown}`);

  const summaryPath = process.env['GITHUB_STEP_SUMMARY'];
  if (summaryPath) {
    fs.appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  }

  if (!passed) {
    console.error('DATABASE PG17 GATE FAILED: Suite failed, skipped, or reported 0 tests.');
    process.exit(1);
  }
  console.log(
    `DATABASE PG17 GATE PASSED: ${stats.pass}/${stats.tests} tests executed against PostgreSQL ${serverVersion} with 0 skips.`
  );
}

main().catch((err) => {
  console.error(`Database PG17 gate runner error: ${err?.message || err}`);
  process.exit(1);
});
