/**
 * DDFarm Staging Build & Environment Isolation Verifier (G10.5)
 *
 * Scans a staging directory or built `dist/` bundle to prove that zero
 * production API hosts, Supabase project refs, or production worker origins
 * leaked into staging artifacts.
 *
 * Usage:
 *   node scripts/verify-staging-isolation.mjs --target=apps/dfarm-customer-app/dist
 */

import fs from 'node:fs';
import path from 'node:path';

export const FORBIDDEN_PRODUCTION_MARKERS = [
  'dfarm-backend.onrender.com',
  'fecxjzwookyirqbptsqg.supabase.co',
  'dfarm.pankajye5656.workers.dev',
  'superadmin.pankajye5656.workers.dev',
  'dfarm-collection.pankajye5656.workers.dev',
  'dfarm-dairy-admin.pankajye5656.workers.dev',
  'dfarm-super-admin.pankajye5656.workers.dev',
  'dfarm-customer.pankajye5656.workers.dev',
];

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (/\.(js|mjs|cjs|html|json|env|yaml|yml|txt|hbc)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

export function scanTargetForProductionMarkers(targetPath) {
  const abs = path.resolve(targetPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Target path does not exist: ${abs}`);
  }
  const files = fs.statSync(abs).isDirectory() ? walkFiles(abs) : [abs];
  const findings = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const marker of FORBIDDEN_PRODUCTION_MARKERS) {
      if (text.includes(marker)) {
        findings.push({ file: path.relative(process.cwd(), file), marker });
      }
    }
  }
  return { filesScanned: files.length, findings };
}

const isCli = Boolean(process.argv[1]) && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isCli) {
  const targets = process.argv
    .slice(2)
    .filter((a) => a.startsWith('--target='))
    .map((a) => a.slice('--target='.length).trim())
    .filter(Boolean);

  if (targets.length === 0) {
    console.error('Usage: node scripts/verify-staging-isolation.mjs --target=<dir-or-file>');
    process.exit(2);
  }

  let totalFindings = 0;
  for (const target of targets) {
    const res = scanTargetForProductionMarkers(target);
    console.log(`Scanned ${res.filesScanned} file(s) in ${target}: ${res.findings.length} production marker(s)`);
    if (res.findings.length > 0) {
      totalFindings += res.findings.length;
      for (const f of res.findings) {
        console.error(`  [LEAK] ${f.file} contains '${f.marker}'`);
      }
    }
  }

  if (totalFindings > 0) {
    process.exit(1);
  }
  console.log('STAGING_ISOLATION_VERIFIED=PASS');
}
