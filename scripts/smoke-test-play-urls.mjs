/**
 * DDFarm Play Store Public Compliance URL Smoke Test
 *
 * Verifies unauthenticated availability, HTTP 200 status, HTML content-type,
 * required disclosure markers, and absence of PII/secret leakage on hosted
 * `/privacy`, `/privacy-policy`, `/account-deletion`, `/delete-account`, and `/health/live`.
 *
 * Usage:
 *   node scripts/smoke-test-play-urls.mjs --base-url=https://your-staging-backend.example.com
 */

import assert from 'node:assert/strict';

function parseArgs(argv) {
  let baseUrl = '';
  for (const arg of argv) {
    if (arg.startsWith('--base-url=')) {
      baseUrl = arg.slice('--base-url='.length).trim().replace(/\/+$/, '');
    }
  }
  return { baseUrl };
}

async function fetchChecked(url) {
  const res = await fetch(url, {
    method: 'GET',
    redirect: 'manual',
    headers: { Accept: 'text/html,application/json;q=0.9' },
  });
  const body = await res.text();
  return { status: res.status, headers: res.headers, body };
}

export async function runPlayUrlSmokeChecks(baseUrl) {
  assert.ok(baseUrl && /^https?:\/\//i.test(baseUrl), '--base-url=http(s)://... is required');

  const health = await fetchChecked(`${baseUrl}/health/live`);
  assert.equal(health.status, 200, `Expected 200 from /health/live, got ${health.status}`);

  for (const route of ['/privacy', '/privacy-policy']) {
    const res = await fetchChecked(`${baseUrl}${route}`);
    assert.equal(res.status, 200, `Expected 200 from ${route}, got ${res.status}`);
    assert.match(res.headers.get('content-type') || '', /text\/html/i);
    assert.match(res.body, /Privacy Policy/i);
    assert.match(res.body, /facial recognition templates/i);
    assert.match(res.body, /\/account-deletion/i);
    assert.match(res.body, /d\.farm\.expart@gmail\.com/i);
    assert.equal(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(res.body), false, `Unexpected JWT leak on ${route}`);
  }

  for (const route of ['/account-deletion', '/delete-account']) {
    const res = await fetchChecked(`${baseUrl}${route}`);
    assert.equal(res.status, 200, `Expected 200 from ${route}, got ${res.status}`);
    assert.match(res.headers.get('content-type') || '', /text\/html/i);
    assert.match(res.body, /Account &amp; Data Deletion/i);
    assert.match(res.body, /Request Account &amp; Biometric Deletion/i);
    assert.match(res.body, /d\.farm\.expart@gmail\.com/i);
    assert.equal(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(res.body), false, `Unexpected JWT leak on ${route}`);
  }

  return { ok: true, checkedRoutes: ['/health/live', '/privacy', '/privacy-policy', '/account-deletion', '/delete-account'] };
}

const isCli = Boolean(process.argv[1]) && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isCli) {
  const { baseUrl } = parseArgs(process.argv.slice(2));
  if (!baseUrl) {
    console.error('Usage: node scripts/smoke-test-play-urls.mjs --base-url=https://<host>');
    process.exit(2);
  }
  const summary = await runPlayUrlSmokeChecks(baseUrl);
  console.log('PLAY_URL_SMOKE_PASS:', JSON.stringify(summary));
}
