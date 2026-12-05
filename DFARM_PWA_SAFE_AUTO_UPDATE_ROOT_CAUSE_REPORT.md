# DFarm Collection PWA — Safe Auto-Update Root Cause Audit Report

**Branch:** `feat/pwa-safe-auto-update-indexeddb-protection`  
**Audit Baseline Commit (`HEAD` before edits):** `a1c5a4a1` (`fix/dfarm-offline-sync-registration-rfid-feed-accounting`)  
**Production Branch Inspected (`main`):** `cdcb3878`  
**Live Deployment Inspected:** `https://dfarm-collection.pankajye5656.workers.dev`  

---

## 1. Executive Summary

Prior to this remediation, installed DFarm Dairy Collection PWAs remained stuck on stale UI/JavaScript/CSS bundles after deployments and could NOT safely auto-update during active kiosk operations. Auditing both the live deployed site (`https://dfarm-collection.pankajye5656.workers.dev`) and the local repository revealed that **the live production origin is still running an older `main` (`cdcb3878`-era) build (`BUILD_VERSION = 'v1.0.mxa1pgxz'`)**, while even the intermediate branch commit `a1c5a4a1` still required operators to manually click an `"Update App"` button and left several build-identity, caching, multi-tab coordination, and printer-timer defects unresolved.

---

## 2. Live Deployment vs. Repository Audit

Live HTTP probes executed with `cache: 'no-store'` against `https://dfarm-collection.pankajye5656.workers.dev` established the exact state of production:

| Probe Endpoint | Live Response Observed | Root Finding |
| :--- | :--- | :--- |
| `https://dfarm-collection.pankajye5656.workers.dev/` | `200 OK`, `content-type: text/html`, `cache-control: public, max-age=0, must-revalidate`, `cf-cache-status: HIT` (1,033 bytes) | Loads `/assets/index-2UtCzjn0.js` & `/assets/index-CcLtwPFf.css`. Zero `<meta name="dfarm-*">` build tags present in `<head>`. |
| `https://dfarm-collection.pankajye5656.workers.dev/sw.js` | `200 OK`, `content-type: application/javascript; charset=utf-8`, `cache-control: public, max-age=0, must-revalidate` (9,055 bytes) | Contains legacy `const BUILD_VERSION = 'v1.0.mxa1pgxz';` and `INJECTED_ASSETS` for `index-2UtCzjn0.js` / `index-CcLtwPFf.css`. No `VERIFY_SHELL_ASSETS`, no `APP_VERSION`/`ASSET_HASH`/`SCHEMA_VERSION`. |
| `https://dfarm-collection.pankajye5656.workers.dev/version.json` | `200 OK`, `content-type: text/html` (1,033 bytes — identical to `index.html`) | `/version.json` does not exist on live Workers Static Assets; `"not_found_handling": "single-page-application"` returns `index.html` fallback. |
| `https://dfarm-collection.pankajye5656.workers.dev/assets/index-2UtCzjn0.js` | `200 OK`, `cache-control: public, max-age=31536000, immutable` (652,319 bytes) | Contains `"Update App"` string (`hasUpdateAppText: true`), while `hasVersionJson: false`, `hasMetaTag: false`, `hasCheckForUpdates: false`, `hasRegistrationUpdate: false`. |
| `https://collection.dfarm.in/` & `https://dfarm-collection.pages.dev/` | `ENOTFOUND getaddrinfo` | Documented custom domain / `.pages.dev` endpoints in `DFARM_CLOUDFLARE_DEPLOYMENT.md` are not resolving via DNS; live origin in `wrangler.json` / backend CORS is Workers Static Assets (`workers.dev`). |

---

## 3. Exact Root Causes Keeping the UI Stale & Unsafe on Updates

### Root Cause 1 — Live Deployment Lacks Version Detection & Auto-Update Logic Entirely
- The live build (`v1.0.mxa1pgxz`) has **no `/version.json` manifest**, **no HTML `<meta name="dfarm-build-version">` tags**, and **no `checkForUpdates()` / `registration.update()` polling** in `index-2UtCzjn0.js`.
- Without an operator closing all tabs or hard-refreshing, an installed PWA only triggers a browser SW byte-check under limited browser heuristics and shows a passive manual update prompt instead of updating automatically.

### Root Cause 2 — Manual `"Update App"` Gate Remaining in `a1c5a4a1`
- Even in baseline branch commit `a1c5a4a1`, `pwa-service.ts` only set `isUpdateAvailable = true` and relied on `CollectionAppShell.tsx` showing an `"Update App"` button. It did NOT automatically call `applyUpdate()` when idle.

### Root Cause 3 — Build Identity Desynchronization in `vite.config.ts`
- `dfarmPwaPlugin()` did not restrict `closeBundle()` to production Vite builds (`config.command === 'build' && !process.env.VITEST`), causing Vitest runs to overwrite `dist/version.json` independently of `dist/index.html` and `dist/sw.js`.
- `vite.config.ts` mutated `dist/sw.js` in-place rather than reading cleanly from `public/sw.js`, risked stale placeholders if `dist/sw.js` was rewritten, and lacked deterministic `assetHash` and `indexedDbSchemaVersion` parity across HTML `<meta>`, `/version.json`, and `sw.js`.

### Root Cause 4 — Incomplete Service Worker Registration, Fetch, & Precache Integrity
- `navigator.serviceWorker.register('/sw.js', { scope: '/' })` omitted `updateViaCache: 'none'`.
- `public/sw.js` treated precache failures in `install` as warnings rather than aborting installation, allowing a broken or partial new shell cache to become `installed`/`waiting`.
- `isResponseValidForAsset` / content-type checks were missing, so an SPA `text/html` fallback (status `200 OK`) for a missing `.js` or `.css` chunk could be cached as a script/stylesheet.
- Fetch handlers fell back to global `caches.match()` across all caches instead of strictly scoping shell/runtime lookups to the active SW's `SHELL_CACHE` and `RUNTIME_CACHE`.

### Root Cause 5 — Missing Anti-Cache HTTP Headers on HTML Shell & `/version.json`
- `public/_headers` (from `cdcb3878` and baseline) set caching headers on `/sw.js`, `/manifest.webmanifest`, and `/assets/*`, but had **no explicit `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0` rules on `/`, `/index.html`, and `/200.html`** (nor `no-store` hardening on `/version.json`), relying on default edge revalidation.

### Root Cause 6 — Unprotected Active Milk Collection, Multi-Tab Races & Reload Loop Exposure
- Baseline `pwa-service.ts` unconditionally executed `window.location.reload()` in `onControllerChange` even if:
  1. It was the **first-ever** SW installation (`!hadControllerAtInit`).
  2. This tab had an active IndexedDB write transaction or active farmer/weight/fat/SNF session triggered just before `controllerchange` arrived from another tab.
  3. Multiple open tabs attempted `SKIP_WAITING` or reload simultaneously without cross-tab busy state coordination or an apply lease.
  4. CDN edge cache served a mismatched stale `index.html` while `/version.json` already reported a newer version (risking infinite reload loops without a `sessionStorage` loop guard + fresh HTML verification).

### Root Cause 7 — `TransactionSummaryPanel` Blocking Receipt Timer on Serial Printer Picker
- After atomic IndexedDB save, `await printReceipt(localTxn)` awaited `thermalPrinterDriver.printToSerial()`, which calls `navigator.serial.requestPort()`. In kiosks without a granted serial printer (and headless Chrome), awaiting `printReceipt()` stalled before scheduling `resetIntakeCycle()`, keeping the intake flow open and leaving `milk-receipt-hold` unprotected.

### Root Cause 8 — IndexedDB Upgrade Blocking & Uncoordinated Migration Handling
- `localDB.init()` lacked a structured additive migration registry with an on-disk `schema_migrations` ledger, `readwrite` transaction protection in `pwaService`, `BroadcastChannel` close-request signaling across tabs on `onblocked`, bounded timeout/state reporting (`BLOCKED`, `FAILED`, `VERSION_MISMATCH`), and explicit atomic `tx.abort()` error handling without ever touching `deleteDatabase`.
- `biometric-keystore.ts` lacked `onblocked`, `onversionchange` connection release, and critical operation guards around `device_keys` writes.

---

## 4. Separation of Cloudflare Pages vs. Workers Findings

- `DFARM_CLOUDFLARE_DEPLOYMENT.md` documents a Cloudflare Pages project (`dfarm-collection`, `collection.dfarm.in`, `main` branch, `NODE_VERSION=22`), while `apps/dfarm-collection-app/wrangler.json` configures **Cloudflare Workers Static Assets** (`"name": "dfarm-collection"`, `"directory": "./dist"`, `"not_found_handling": "single-page-application"`).
- Furthermore, `DFARM_RESTART_03_4_CLOUDFLARE_CHECK_STATUS.md` records that `Workers Builds: dfarm-collection` previously concluded in `failure` on commit `6c0bfc75`, explaining why live `https://dfarm-collection.pankajye5656.workers.dev` remained stuck serving the older `v1.0.mxa1pgxz` build even though newer PWA fixes were committed on side branches.
