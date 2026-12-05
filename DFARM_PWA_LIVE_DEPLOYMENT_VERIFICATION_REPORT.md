# DFarm Collection PWA — Live Deployment & Cloudflare Caching Verification Report

**Inspection Date:** `2026-12-05`  
**Local Branch Prepared:** `feat/pwa-safe-auto-update-indexeddb-protection`  
**Deploy Target Config Files:** `apps/dfarm-collection-app/wrangler.json`, `apps/dfarm-collection-app/public/_headers`, `DFARM_CLOUDFLARE_DEPLOYMENT.md`

---

## 1. Honest Verification Status

> [!IMPORTANT]
> **Live Cloudflare Deployment Status: NOT DEPLOYED FROM THIS ENVIRONMENT (Blocked on Missing Cloudflare Auth).**  
> Running `npx wrangler whoami` in this environment returned:  
> `You are not authenticated. Please run wrangler login.`  
> Therefore, the new `feat/pwa-safe-auto-update-indexeddb-protection` build has **NOT** been pushed or deployed to Cloudflare yet. No fake deployment claim is made.

---

## 2. Live Environment & DNS Audit Findings

Direct HTTPS probes via Node `fetch` (`cache: 'no-store'`) produced the following observed results:

1. **Cloudflare Pages Documented Hostnames**:
   - `https://collection.dfarm.in/` -> **FAILED** (`ENOTFOUND getaddrinfo ENOTFOUND collection.dfarm.in`)
   - `https://dfarm-collection.pages.dev/` -> **FAILED** (`ENOTFOUND getaddrinfo ENOTFOUND dfarm-collection.pages.dev`)
2. **Active Live Endpoint (`https://dfarm-collection.pankajye5656.workers.dev`)**:
   - Referenced in `services/backend/src/config/cors.ts` and `render.yaml`, matching `apps/dfarm-collection-app/wrangler.json` (`"name": "dfarm-collection"`, `"directory": "./dist"`, `"not_found_handling": "single-page-application"`).
   - **Live `/` response (`200 OK`)**:
     - `cache-control: public, max-age=0, must-revalidate` (`cf-cache-status: HIT`)
     - Body (1,033 bytes) references `/assets/index-2UtCzjn0.js` & `/assets/index-CcLtwPFf.css`, with **zero** `<meta name="dfarm-*">` build metadata tags.
   - **Live `/sw.js` response (`200 OK`)**:
     - `content-type: application/javascript; charset=utf-8`
     - `cache-control: public, max-age=0, must-revalidate` (`cf-cache-status: HIT`)
     - Contains old `const BUILD_VERSION = 'v1.0.mxa1pgxz';` and old `INJECTED_ASSETS`.
   - **Live `/version.json` response (`200 OK` SPA fallback)**:
     - `content-type: text/html`, 1,033-byte body identical to `index.html` (`"not_found_handling": "single-page-application"` because `version.json` does not exist in the currently deployed Worker assets).
   - **Live `/assets/index-2UtCzjn0.js` response (`200 OK`)**:
     - `cache-control: public, max-age=31536000, immutable` (652,319 bytes)
     - Confirms old client UI (`"Update App"` manual text present; no `checkForUpdates`, no `version.json` check, no `registration.update()`).
   - **Live `/manifest.webmanifest` response (`200 OK`)**:
     - `cache-control: public, max-age=3600`, `content-type: application/manifest+json; charset=utf-8`.

---

## 3. Repository Deployment & HTTP Header Configuration Verification

### Verified Repository Configuration
- **`apps/dfarm-collection-app/wrangler.json`**:
  - Worker / Project name: `dfarm-collection`
  - Compatibility date: `2024-11-01`
  - Build command: `npm run build`
  - Assets directory: `./dist`
  - SPA handling: `"not_found_handling": "single-page-application"`
- **`DFARM_CLOUDFLARE_DEPLOYMENT.md` (Documented Pages Settings)**:
  - Project Name: `dfarm-collection`, Root Directory: `apps/dfarm-collection-app`, Build Command: `npm run build`, Build Output Directory: `dist`, Production Branch: `main`, `NODE_VERSION=22`.
- **`apps/dfarm-collection-app/public/_headers` (Copied to `dist/_headers` on build)**:
  - Global security headers preserved (`COOP: same-origin`, `COEP: require-corp`, `Permissions-Policy: camera=(self)...`, CSP, HSTS).
  - `/`, `/index.html`, `/200.html`: `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0`
  - `/sw.js`: `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Content-Type: application/javascript; charset=utf-8`
  - `/version.json`: `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Content-Type: application/json; charset=utf-8`
  - `/manifest.webmanifest`: `Cache-Control: public, max-age=3600`, `Content-Type: application/manifest+json; charset=utf-8`
  - `/assets/*`: `Cache-Control: public, max-age=31536000, immutable`

---

## 4. Settings & Actions Requiring Project Owner Verification

Because Wrangler/Cloudflare dashboard authentication is absent in this sandbox, the project owner must complete and verify the following:

1. **Authenticate & Deploy or Merge PR**:
   - Review/merge branch `feat/pwa-safe-auto-update-indexeddb-protection` via PR into the production branch (`main`), OR deploy `apps/dfarm-collection-app/dist` directly with authenticated `npx wrangler deploy` from `apps/dfarm-collection-app`.
2. **Resolve Cloudflare Workers Builds Failure (`DF-032` / `DFARM_RESTART_03_4_CLOUDFLARE_CHECK_STATUS.md`)**:
   - Verify in Cloudflare Dashboard -> **Workers & Pages -> `dfarm-collection` -> Settings -> Builds** why `Workers Builds: dfarm-collection` previously failed (confirm Root directory `apps/dfarm-collection-app`, Build command `npm run build`, Deploy command `npx wrangler deploy` or Pages output `dist`, and `NODE_VERSION=22`).
   - Confirm whether custom domain `collection.dfarm.in` should route to the active `dfarm-collection` Worker or a Cloudflare Pages project (`dfarm-collection.pages.dev`).
3. **Post-Deploy Cloudflare Cache Rules & Live Build Identity Check**:
   - Confirm in Cloudflare Caching Rules that `/version.json`, `/sw.js`, `/`, and `/index.html` bypass edge caching (`Cache-Control: no-cache, no-store, must-revalidate`).
   - After deploy, verify live:
     - `GET /version.json` returns `200 OK` with `content-type: application/json; charset=utf-8` and matching `buildVersion`, `gitSha`, `assetHash`, and `indexedDbSchemaVersion: 4`.
     - `GET /index.html` `<meta name="dfarm-build-version">` matches `version.json.buildVersion`.
     - `GET /sw.js` `BUILD_VERSION` matches `version.json.buildVersion`.
