# DFarm Collection Worker — Cloudflare Build Failure Root Cause Report

**Repository:** `Swiftify0099/DFarm`  
**Main Commit Inspected:** `776382e32f4aef7a322e12e6cc398dcc7ed9bc4f` (`Merge pull request #15`)  
**Failed Cloudflare Target:** `dfarm-collection` (`Workers Builds: dfarm-collection`)  
**Failed Check Run / Build ID:** Check Run `145615024978` / Build ID `002f613c-e1df-4ac0-8d56-d7b8bfa66c0f` (`2026-12-05T08:49:45Z`)  
**Fix Branch:** `fix/cloudflare-collection-worker-build`  

---

## 1. Honest Cloudflare Dashboard Log Access Limitation

> [!IMPORTANT]
> Running `npx wrangler whoami` in this environment reported:
> `You are not authenticated. Please run wrangler login.`
> Therefore, Cloudflare Dashboard access (`https://dash.cloudflare.com/3ae327877e750a093422ab0b6ebffc2f/workers/services/view/dfarm-collection/production/builds/002f613c-e1df-4ac0-8d56-d7b8bfa66c0f`) is **unavailable** here, and the raw server-side stdout/stderr log for build `002f613c-e1df-4ac0-8d56-d7b8bfa66c0f` could not be downloaded from Cloudflare.

- Public GitHub Check Runs API on `776382e32f4aef7a322e12e6cc398dcc7ed9bc4f` shows:
  - `Workers Builds: dfarm-collection` (`external_id: 002f613c-e1df-4ac0-8d56-d7b8bfa66c0f`): **`failure`** (`output.text: null`, no `Version ID`).
  - `Workers Builds: dfarm` (`external_id: 27a9cf36-19a3-4504-a9a0-fcf327d84d36`): **`success`** (`Version ID: 8bede79d-6857-4ac9-9bce-9c6aa586559c`).
  - `Workers Builds: superadmin` (`external_id: caf442d8-1e08-4b27-be09-733057becdf7`): **`success`** (`Version ID: dc612f0b-27bb-4d2d-a67b-e0bdd285ddf4`).
  - `Gitleaks Secret & Profile Scan` (GitHub Actions run `47500865599`): **`failure`**.
- **Exact Owner Action Needed to Read Raw Log**: Open `https://dash.cloudflare.com/3ae327877e750a093422ab0b6ebffc2f/workers/services/view/dfarm-collection/production/builds/002f613c-e1df-4ac0-8d56-d7b8bfa66c0f` and inspect **Build log -> Install / Build / Deploy step output** plus **Settings -> Builds** (`Root directory`, `Build command`, `Deploy command`, `Production branch`).

---

## 2. Exact Reproduced & Audited Root Causes in `776382e3`

Rather than guessing, every build and packaging difference between `dfarm-collection` (`apps/dfarm-collection-app`), the passing sister Workers (`dfarm` / `dfarm-dairy-admin` and `superadmin` / `dfarm-super-admin`), and passing commit `c8889099` (`Build ID: 1cd317fd-4e8d-4a3c-9c68-3f2039323c1e`, deployed live `v1.0.mxa78tg2`) was tested cleanly from `git archive 776382e3` on Node `v22.20.0` / npm `10.9.3`:

### Root Cause 1 — Exclusive Workspace Dependency (`@dfarm/shared-types: *`) + Stale Sub-App `package-lock.json`
- **Observed**: Among the three Worker frontends, `apps/dfarm-collection-app/package.json` is the **only** app declaring `"@dfarm/shared-types": "*"`. `apps/dfarm-dairy-admin/package.json` and `apps/dfarm-super-admin/package.json` have zero internal `@dfarm/*` workspace dependencies.
- **Reproduced Error (`task-407`)**: When `apps/dfarm-collection-app` is installed outside monorepo root resolution (`npm ci` or `npm install` in isolated `apps/dfarm-collection-app`), npm fails immediately:
  ```text
  npm error code E404
  npm error 404 Not Found - GET https://registry.npmjs.org/@dfarm%2fshared-types - Not found
  npm error 404  '@dfarm/shared-types@*' is not in this registry.
  ```
- Moreover, `apps/dfarm-collection-app/package-lock.json` (`3,795` lines from `bbf2b4c8`) was stale and out of sync with `apps/dfarm-collection-app/package.json`, omitting both `@dfarm/shared-types` and `onnxruntime-web`, whereas the real monorepo lockfile is root `package-lock.json`.

### Root Cause 2 — Broken `wrangler.json` Custom Build When Invoked From Monorepo Root `/`
- **Observed & Reproduced (`task-487`, `task-506`)**:
  - `apps/dfarm-collection-app/wrangler.json` specified `"build": { "command": "npm run build" }`.
  - When `npx wrangler deploy --config apps/dfarm-collection-app/wrangler.json --dry-run` was executed from repository root `/` (`cwd = repo root`), Wrangler executed `npm run build` in **repo root** instead of `apps/dfarm-collection-app`!
  - Root `npm run build` executes `"npm run --workspaces build"` across **all 8 monorepo workspaces** (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`, `dfarm-collection-app`, `dfarm-customer-app`, `dfarm-dairy-admin`, `dfarm-super-admin`).
  - Furthermore, Wrangler's `"build.cwd"` is resolved relative to the caller's working directory rather than `wrangler.json`'s folder (`task-506`: setting `"cwd": "../.."` failed with `ENOENT: open ...\worktrees\package.json` when called from `/`).

### Root Cause 3 — Root `.env` `NODE_ENV=development` Leak Into Root-Invoked Vite Production Build
- **Observed & Reproduced (`task-487`, `task-510`)**:
  - When `wrangler` invoked `vite build` from repository root `/` (or when `NODE_ENV=development` was present in `process.env` — tested explicitly in `task-510` even with `vite build --mode production`), Vite failed to strip `if (import.meta.env.DEV)` in `src/main.tsx`.
  - This leaked dev test harness chunks (`client-CZksVfLo.js`, `local-storage-B4Xw__aN.js`) into `dist/` and bloated `index-*.js` from `743.54 kB` (`203.30 kB` gzip) to `933.59 kB` (`246.51 kB` gzip).

### Root Cause 4 — Duplicate Workspace-vs-App Build & Docs Contradiction (Pages vs. Workers Static Assets)
- `DFARM_CLOUDFLARE_DEPLOYMENT.md` and `apps/dfarm-collection-app/.env.example` instructed configuring **Cloudflare Pages** (`collection.dfarm.in`, `dfarm-collection.pages.dev`, `public/_redirects`, blank deploy command, `"pages_build_output_dir"`), whereas actual production uses **Cloudflare Workers Static Assets** (`https://dfarm-collection.pankajye5656.workers.dev`, `Workers Builds: dfarm-collection`, `wrangler.json` `"assets": { "directory": "./dist" }`).
- Root `package.json` had `"build:backend"` but **no `"build:collection"`** script to cleanly build `@dfarm/shared-types` followed by `apps/dfarm-collection-app`.
- Meanwhile, `dfarm-collection` in production (`https://dfarm-collection.pankajye5656.workers.dev`) was rebuilt from `c8889099` (`Build ID: 1cd317fd-4e8d-4a3c-9c68-3f2039323c1e`, `Version ID: ca775ac1-1714-4678-a8c9-fc0ff36dfe65`, live SW `v1.0.mxa78tg2` at `2026-12-05T09:17:37.682Z`), leaving `main` (`61d282d3` PR #14 & `776382e3` PR #15) undeployed on Cloudflare.
