# DFarm Collection Worker — Cloudflare Build Fix Report

**Fix Branch:** `fix/cloudflare-collection-worker-build` (branched cleanly from `origin/main` commit `776382e32f4aef7a322e12e6cc398dcc7ed9bc4f`)  
**Scope:** Collection Worker monorepo build pipeline, Wrangler custom build, stale lockfile cleanup, and Cloudflare deployment documentation consistency. Zero modifications to backend services, customer mobile app, dairy business rules, or PWA safe-update logic.

---

## 1. Implemented Changes

### A. Cross-Platform Monorepo Build Script & Verification (`scripts/build-collection.mjs`)
- Created [build-collection.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/build-collection.mjs):
  - Explicitly enforces `NODE_ENV: 'production'` in the child build environment so any outer shell or root `.env` setting `NODE_ENV=development` never causes Vite/Rolldown to retain `if (import.meta.env.DEV)` test harnesses or emit bloated bundles.
  - Builds `@dfarm/shared-types` (`npm run build --workspace=packages/shared-types`) **before** building `apps/dfarm-collection-app` (`npm run build --workspace=apps/dfarm-collection-app`).
  - Validates all mandatory `dist/` outputs after build (`index.html`, `200.html`, `version.json`, `sw.js`, `_headers`, `manifest.webmanifest`, ONNX face models, ORT `.wasm`/`.mjs` files, hashed `.js` and `.css` bundles in `dist/assets/`), verifies `version.json`, `<meta name="dfarm-build-version">`, and `sw.js` `BUILD_VERSION` match cleanly, and fails if any `__DFARM_*__` placeholder remains.

### B. Root & Collection App Workspace Scripts (`package.json`, `apps/dfarm-collection-app/package.json`)
- Updated [package.json](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/package.json) to add:
  - `"build:collection": "node scripts/build-collection.mjs"`
- Updated [apps/dfarm-collection-app/package.json](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/package.json) to add `"test": "vitest run"` and `"test:watch": "vitest"`, while preserving `"@dfarm/shared-types": "*"` and `"build": "tsc -b && vite build"`.

### C. CWD-Agnostic Wrangler Build Command (`apps/dfarm-collection-app/wrangler.json`)
- Updated [wrangler.json](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/wrangler.json):
  - Kept `"name": "dfarm-collection"`, `"compatibility_date": "2024-11-01"`, `"assets": { "directory": "./dist", "not_found_handling": "single-page-application" }`.
  - Updated `"build.command"` so whether `npx wrangler deploy` is invoked from **repository root `/`** (`--config apps/dfarm-collection-app/wrangler.json`) or from **`apps/dfarm-collection-app`**, it locates repository root cleanly and executes `node scripts/build-collection.mjs` (instead of accidentally running `npm run --workspaces build` across all 8 monorepo workspaces from `/`).

### D. Removed Obsolete Out-of-Sync Lockfile (`apps/dfarm-collection-app/package-lock.json`)
- Deleted the stale pre-workspace `apps/dfarm-collection-app/package-lock.json` (which was missing both `@dfarm/shared-types` and `onnxruntime-web`), leaving root `package-lock.json` as the single authoritative monorepo workspace lockfile. Verified cleanly with `npm ci` inside `apps/dfarm-collection-app` (`NOLOCK_SUBDIR_CI_EXIT: 0`) and at repository root (`ROOT_CI_EXIT: 0`).

### E. Reconciled Cloudflare Deployment Docs & `.env.example`
- Updated [DFARM_CLOUDFLARE_DEPLOYMENT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_CLOUDFLARE_DEPLOYMENT.md) and [apps/dfarm-collection-app/.env.example](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/.env.example) to document **Cloudflare Workers Static Assets** (`wrangler.json`, `dfarm-collection.pankajye5656.workers.dev`, `NODE_VERSION=22`, `VITE_API_BASE_URL=https://dfarm-backend.onrender.com/api/v1`) accurately.

---

## 2. Post-Fix Local & Browser Validation Results

| Check | Command | Result | Details |
| :--- | :--- | :---: | :--- |
| Clean Workspace Build + Parity | `npm run build:collection` | **PASS (exit 0)** | Built `@dfarm/shared-types` + `dfarm-collection-app` (`index-dSTso5Zm.js` 743.54 kB, `index-B-w60bj_.css` 73.21 kB, `version.json` / `index.html` / `sw.js` matched `v1.0.0-776382e3-mxa8a5dm`, zero `localhost:4000`). |
| Wrangler Dry-Run (from Repo Root `/`) | `npx wrangler deploy --config apps/dfarm-collection-app/wrangler.json --dry-run` | **PASS (exit 0)** | Executed `scripts/build-collection.mjs` cleanly (no 8-workspace build, no dev harness leak), read 25 assets. |
| Wrangler Dry-Run (from `apps/dfarm-collection-app`) | `npx wrangler deploy --dry-run` (in `apps/dfarm-collection-app`) | **PASS (exit 0)** | Built & verified 25 static assets cleanly. |
| Lint | `npm run lint --workspace=apps/dfarm-collection-app` | **PASS (0 errors)** | `oxlint`: 238 pre-existing warnings, 0 errors across 79 files. |
| Vitest Suite | `npm test --workspace=apps/dfarm-collection-app` | **PASS (15/15)** | 4 test files passed: `pwa-safe-auto-update.test.ts` (10), `pwa-sync-and-network.test.ts` (3), `biometrics-keystore.test.ts` (1), `ui-participation.test.tsx` (1). |
| Real Chrome Playwright E2E | `node apps/dfarm-collection-app/scripts/verify-pwa-auto-update-e2e.mjs` | **PASS (18/18)** | All 18 scenarios (`S1`–`S18`) passed against real headless Chromium, SW, Cache Storage & IndexedDB (`gitSha: 776382e3`). |
