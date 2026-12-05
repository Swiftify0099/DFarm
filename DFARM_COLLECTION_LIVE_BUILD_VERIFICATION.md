# DFarm Collection — Live Build & Production Verification Report

**Report Timestamp (UTC):** `2026-12-05T09:47Z`  
**Local Fix Branch:** `fix/cloudflare-collection-worker-build` (created from `origin/main` `776382e32f4aef7a322e12e6cc398dcc7ed9bc4f`)  
**Production Deployment Authorized/Executed From This Machine:** **No** (`npx wrangler whoami` -> unauthenticated; no push/merge/deploy run without owner authorization)

---

## 1. Current Live State (`https://dfarm-collection.pankajye5656.workers.dev`)

Direct `no-store` HTTP inspection shows live production is **NOT yet updated** to `main` (`776382e3`) or `fix/cloudflare-collection-worker-build`:

| Check Item | Current Live Response (`workers.dev`) | Expected After Merging & Deploying Fix Branch |
| :--- | :--- | :--- |
| **Root `/` HTML (`200 OK`)** | Loads legacy `/assets/index-2UtCzjn0.js`; no `<meta name="dfarm-build-version">` tags | Serves new responsive UI & `<meta name="dfarm-build-version" content="v1.0.0-<gitSha>-...">` |
| **`/version.json`** | `200 OK` with `content-type: text/html` (returns `index.html` via SPA fallback; file missing in deployed assets) | `200 OK` with `content-type: application/json; charset=utf-8` (`no-store`) and valid JSON manifest |
| **`/sw.js` `BUILD_VERSION`** | `'v1.0.mxa78tg2'` (deployed `2026-12-05T09:17:37.682Z` from `c8889099` / Build `1cd317fd-4e8d-4a3c-9c68-3f2039323c1e`) | Matches `/version.json` `buildVersion` and `index.html` meta tag |
| **Sister Workers (`dfarm` / `superadmin`)** | Live `200 OK` (`dfarm.pankajye5656.workers.dev` -> `index-CDVfdQFv.js`, `superadmin.pankajye5656.workers.dev` -> `index-CLVW7voe.js`), matching `776382e3` `Workers Builds` successes | Already live on `776382e3` |

---

## 2. Verified Local `dist/` Build Output (`npm run build:collection`)

Verified directly from `apps/dfarm-collection-app/dist` after all fixes:
- **`dist/version.json`**:
  - `appVersion`: `1.0.0`
  - `buildVersion`: `v1.0.0-776382e3-mxa8a5dm`
  - `gitSha`: `776382e3`
  - `assetHash`: `673b0bdcceb8`
  - `indexedDbSchemaVersion`: `4`
  - `assets`: `["/assets/index-B-w60bj_.css", "/assets/index-dSTso5Zm.js", "/assets/ort.wasm.bundle.min-Bm-2wh6C.js"]`
- **Metadata Parity**: `dist/index.html`, `dist/200.html`, and `dist/sw.js` all embed the exact matching `buildVersion`, `gitSha`, `assetHash`, and `indexedDbSchemaVersion`.
- **ONNX & WASM Assets**: Verified present in `dist/models/` (`face_detection_yunet_2023mar.onnx`, `face_recognition_sface_2021dec_int8.onnx`) and `dist/` (`ort-wasm-simd-threaded.wasm`, `ort-wasm-simd-threaded.mjs`, JSPI variants).
- **Localhost Audit**: Verified `hasLocalhostApi: false` in compiled `dist/assets/*.js`.

---

## 3. Remaining Owner Actions to Complete Production Cutover

1. **Inspect Cloudflare Build Log `002f613c-e1df-4ac0-8d56-d7b8bfa66c0f`** (optional confirmation) and verify **Workers & Pages -> `dfarm-collection` -> Settings -> Builds**:
   - Confirm **Production branch** = `main`.
   - Set **Root directory** = `/`, **Build command** = `npm run build:collection`, **Deploy command** = `npx wrangler deploy --config apps/dfarm-collection-app/wrangler.json`.
   - Confirm `NODE_VERSION` = `22` and `VITE_API_BASE_URL` = `https://dfarm-backend.onrender.com/api/v1`.
2. **Review & Merge `fix/cloudflare-collection-worker-build` into `main` via PR** (do not force-push).
3. **Verify Post-Deploy Live Output**:
   - Confirm `Workers Builds: dfarm-collection` check completes with **`success`**.
   - Check `https://dfarm-collection.pankajye5656.workers.dev/version.json` returns `200 OK` JSON (not `text/html`).
   - Confirm `/index.html`, `/sw.js`, and `/version.json` share the exact deployed `buildVersion` & `gitSha`, and verify an existing installed PWA detects and applies the update cleanly with IndexedDB preserved.
