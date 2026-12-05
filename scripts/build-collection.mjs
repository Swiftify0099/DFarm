import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const collectionDir = path.resolve(repoRoot, 'apps/dfarm-collection-app');
const distDir = path.resolve(collectionDir, 'dist');

const buildEnv = {
  ...process.env,
  NODE_ENV: 'production',
};

function run(cmd) {
  console.info(`[build:collection] > ${cmd}`);
  execSync(cmd, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: buildEnv,
  });
}

function assertExists(relPath) {
  const full = path.resolve(distDir, relPath);
  if (!fs.existsSync(full)) {
    throw new Error(`[build:collection] Missing required dist artifact: ${relPath}`);
  }
  return full;
}

run('npm run build --workspace=packages/shared-types');
run('npm run build --workspace=apps/dfarm-collection-app');

// Verify dist output & build identity parity across HTML, version.json, and sw.js
const indexHtmlPath = assertExists('index.html');
assertExists('200.html');
const versionJsonPath = assertExists('version.json');
const swJsPath = assertExists('sw.js');
assertExists('_headers');
assertExists('manifest.webmanifest');
assertExists('models/face_detection_yunet_2023mar.onnx');
assertExists('models/face_recognition_sface_2021dec_int8.onnx');
assertExists('ort-wasm-simd-threaded.wasm');
assertExists('ort-wasm-simd-threaded.mjs');

const assetsDir = path.resolve(distDir, 'assets');
const assetFiles = fs.existsSync(assetsDir) ? fs.readdirSync(assetsDir) : [];
const jsAssets = assetFiles.filter((f) => f.endsWith('.js') && !f.endsWith('.map'));
const cssAssets = assetFiles.filter((f) => f.endsWith('.css'));

if (jsAssets.length === 0 || cssAssets.length === 0) {
  throw new Error(
    `[build:collection] Missing hashed bundle assets in dist/assets (js=${jsAssets.length}, css=${cssAssets.length})`
  );
}

const versionMeta = JSON.parse(fs.readFileSync(versionJsonPath, 'utf-8'));
const indexHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
const swJs = fs.readFileSync(swJsPath, 'utf-8');

if (!versionMeta.buildVersion || !versionMeta.gitSha || !versionMeta.assetHash) {
  throw new Error('[build:collection] dist/version.json is missing required build metadata fields');
}

if (!indexHtml.includes(`<meta name="dfarm-build-version" content="${versionMeta.buildVersion}" />`)) {
  throw new Error('[build:collection] dist/index.html dfarm-build-version meta does not match dist/version.json');
}

if (!swJs.includes(`const BUILD_VERSION = '${versionMeta.buildVersion}';`)) {
  throw new Error('[build:collection] dist/sw.js BUILD_VERSION does not match dist/version.json');
}

if (/_{2}DFARM_[A-Z_]+_{2}/.test(swJs)) {
  throw new Error('[build:collection] dist/sw.js contains unreplaced __DFARM_*__ placeholders');
}

console.info(
  `[build:collection] Verified dist output: buildVersion=${versionMeta.buildVersion}, gitSha=${versionMeta.gitSha}, schema=v${versionMeta.indexedDbSchemaVersion}, jsAssets=${jsAssets.length}, cssAssets=${cssAssets.length}`
);
