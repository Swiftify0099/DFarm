# DFarm Collection Worker — Deployment Configuration Report

**Canonical Deployment Platform:** **Cloudflare Workers Static Assets** (`Workers Builds` + `wrangler.json`)  
**Worker Name:** `dfarm-collection`  
**Live Worker Origin:** `https://dfarm-collection.pankajye5656.workers.dev`  
**Backend API Origin:** `https://dfarm-backend.onrender.com/api/v1` (`GET /health/live` -> `200 OK`)

---

## 1. Platform Resolution: Cloudflare Workers vs. Cloudflare Pages

Observed production evidence confirms all three DFarm web applications deploy via **Cloudflare Workers Static Assets**:

| Evidence Source | Finding |
| :--- | :--- |
| Live Origins | `https://dfarm-collection.pankajye5656.workers.dev/`, `https://dfarm.pankajye5656.workers.dev/`, `https://superadmin.pankajye5656.workers.dev/` all serve `200 OK`. `https://collection.dfarm.in/` and `https://dfarm-collection.pages.dev/` fail DNS (`ENOTFOUND`). |
| GitHub Check Runs | `Workers Builds: dfarm-collection`, `Workers Builds: dfarm`, `Workers Builds: superadmin` (`cloudflare-workers-and-pages` GitHub App). |
| Worker Configs | `apps/dfarm-collection-app/wrangler.json`, `apps/dfarm-dairy-admin/wrangler.json`, `apps/dfarm-super-admin/wrangler.json`. |
| Backend CORS | `services/backend/src/config/cors.ts` & `render.yaml` explicitly allow `https://dfarm-collection.pankajye5656.workers.dev`. |

Production remains on **Cloudflare Workers Static Assets** (`wrangler.json`), and documentation has been aligned to stop instructing contradictory Cloudflare Pages `_redirects` / `pages_build_output_dir` settings.

---

## 2. Recommended Cloudflare Workers Builds Dashboard Configuration (`dfarm-collection`)

Configure under **Cloudflare Dashboard -> Workers & Pages -> `dfarm-collection` -> Settings -> Builds**:

| Setting | Recommended Value (Monorepo Root) | Alternative (Subdir Root) |
| :--- | :--- | :--- |
| **Production branch** | `main` (verify not pinned to a legacy feature branch) | `main` |
| **Root directory** | `/` (repository root) | `apps/dfarm-collection-app` |
| **Build command** | `npm run build:collection` | `npm run build` |
| **Deploy command** | `npx wrangler deploy --config apps/dfarm-collection-app/wrangler.json` | `npx wrangler deploy` |
| **Assets directory** | `./dist` (configured in `wrangler.json`) | `./dist` |
| **SPA handling** | `single-page-application` (configured in `wrangler.json`) | `single-page-application` |

---

## 3. Environment Variable Verification (Non-Secret)

| Variable | Recommended Cloudflare Value | Behavior Verified in `apps/dfarm-collection-app/src/api/client.ts` |
| :--- | :--- | :--- |
| `NODE_VERSION` | `22` | Matches root `package.json` `engines.node >= 22.0.0` (Vite 8 requires Node `^20.19.0 \|\| >= 22.12.0`). |
| `VITE_API_BASE_URL` | `https://dfarm-backend.onrender.com/api/v1` | Trims trailing slashes, ensures `/api/v1` suffix, uses `/api/v1` Vite proxy only when `import.meta.env.DEV === true`, and falls back safely to `https://dfarm-backend.onrender.com/api/v1` in production builds (zero localhost hardcoded in production JS bundles). |

---

## 4. Static Asset HTTP Caching Rules (`apps/dfarm-collection-app/public/_headers`)

Verified copied into `dist/_headers` (`45` lines, `8` route rules, max line length `364` chars):
- `/`, `/index.html`, `/200.html`: `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0`
- `/sw.js`: `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Content-Type: application/javascript; charset=utf-8`
- `/version.json`: `Cache-Control: no-cache, no-store, must-revalidate`, `Pragma: no-cache`, `Expires: 0`, `Content-Type: application/json; charset=utf-8`
- `/manifest.webmanifest`: `Cache-Control: public, max-age=3600`, `Content-Type: application/manifest+json; charset=utf-8`
- `/assets/*`: `Cache-Control: public, max-age=31536000, immutable`
- Security & WebAssembly headers preserved (`COOP: same-origin`, `COEP: require-corp`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, CSP).
