import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const dairyAdminDir = path.resolve(repoRoot, 'apps/dfarm-dairy-admin');
const distDir = path.resolve(dairyAdminDir, 'dist');

const buildEnv = {
  ...process.env,
  NODE_ENV: 'production',
};

function run(cmd) {
  console.info(`[build:dairy-admin] > ${cmd}`);
  execSync(cmd, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: buildEnv,
  });
}

function assertExists(relPath) {
  const full = path.resolve(distDir, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`[build:dairy-admin] Missing required dist artifact: ${relPath}`);
  }
  return full;
}

run('npm run build --workspace=packages/shared-types');
run('npm run build --workspace=apps/dfarm-dairy-admin');

const indexHtmlPath = assertExists('index.html');
assertExists('200.html');
assertExists('_headers');

const assetsDir = path.resolve(distDir, 'assets');
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
const jsAssets = assetFiles.filter((f) => f.endsWith('.js') && !f.endsWith('.map'));

if (jsAssets.length === 0) {
  throw new Error('[build:dairy-admin] Missing hashed JS bundle assets in dist/assets');
}

const indexHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
if (indexHtml.includes('http://localhost:4000')) {
  throw new Error('[build:dairy-admin] dist/index.html leaked localhost:4000 API URL');
}

for (const jsFile of jsAssets) {
  const content = fs.readFileSync(path.resolve(assetsDir, jsFile), 'utf-8');
  if (content.includes('http://localhost:4000')) {
    throw new Error(`[build:dairy-admin] dist/assets/${jsFile} leaked localhost:4000 API URL`);
  }
}

console.info(
  `[build:dairy-admin] Verified dist output: index.html, 200.html, _headers, jsAssets=${jsAssets.length}`
);
