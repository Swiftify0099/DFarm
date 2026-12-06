# DFarm — Vision OCR HTTP 402 Runtime & Deployment Verification Report

**Repository:** `Swiftify0099/DFarm`  
**Latest `origin/main` Commit:** `e2bca34b85121204443b421504fd9354801c7602` (`fix: resolve network request storms and critical bugs across collection app and backend services`)  
**Branch:** `fix/deep-audit-problems-1-to-4` (tracking `origin/main` at `e2bca34b85121204443b421504fd9354801c7602`)  
**Report Date:** 2026-12-06

---

## Overall Status

| Dimension | Status | Summary |
| --- | --- | --- |
| Code, Compiled `dist`, Local Backend & UI | `FIXED_AND_RUNTIME_VERIFIED` | `buildUpstream402InsufficientCreditsError()` is present in both TS source and compiled `dist`, local backend was rebuilt (`npm run build:backend`) and started via `npm run dev:backend` (PID `17272` on port `4000`), UI `Retry-After` display was added, and all mocked HTTP 402 / SSE 402 / UI tests pass. |
| Remote Render Deployment (`dfarm-backend`) | `FIXED_BUT_RENDER_UNVERIFIED` | Local Dairy Admin Vite (`:5174`) proxies `/api` to `https://dfarm-backend.onrender.com`. Render `/health/live` and `/health/ready` respond `200`, but Render API / GitHub auth is unavailable in this environment, so Render's deployed commit SHA cannot be verified automatically. |
| External Vision OCR Provider (OpenRouter) | `EXTERNAL_PROVIDER_BILLING_REQUIRED` | Code cannot create OpenRouter credits or raise key spend limits; owner must verify/top up OpenRouter credits or API key spending limit for the key stored in Render's `VISION_OCR_API_KEY` secret. |

---

## 1. Latest `main` Commit & Root Cause of Stale Error

- **Latest `origin/main` Commit:** `e2bca34b85121204443b421504fd9354801c7602` (committed `2026-12-06 22:31:00 +0530`).
- **Why the Old Error Was Still Returned:**
  - Commit `227367b1` (immediately prior to `e2bca34b`) mapped upstream HTTP `402` to `VISION_OCR_PROVIDER_ERROR` with `"Vision OCR provider rejected the request (HTTP 402). Verify the configured model ID and document format."`.
  - Commit `e2bca34b` introduced `buildUpstream402InsufficientCreditsError()` in `VisionOcrProvider.ts` and compiled `dist`.
  - In the local environment, **no local backend process was running** on port `4000`, and the running Dairy Admin Vite dev server (`localhost:5174`, PID `24132`) has `VITE_API_BASE_URL=/api/v1` in `apps/dfarm-dairy-admin/.env.local` without `VITE_API_PROXY_TARGET` set.
  - Because `apps/dfarm-dairy-admin/vite.config.ts` defaults `proxyTarget` to `'https://dfarm-backend.onrender.com'`, all OCR requests from `http://localhost:5174` were routed to **remote Render** (`https://dfarm-backend.onrender.com`), which had either not yet deployed/restarted `e2bca34b` or was still serving the pre-`e2bca34b` build when the reported `402` occurred.

---

## 2. Source Implementation Status

Inspected:
- `services/backend/src/integrations/vision/VisionOcrProvider.ts`
- `services/backend/src/presentation/routes/rate-charts.routes.ts`
- `services/backend/src/presentation/middleware/error-handler.ts`
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`
- `apps/dfarm-dairy-admin/src/api/client.ts`
- `render.yaml` and root `package.json`

Verified behaviors in source:
1. `buildUpstream402InsufficientCreditsError(rawBody, retryAfterHeader)` exists in `VisionOcrProvider.ts` and returns `AppError` with HTTP `502`, code `VISION_OCR_INSUFFICIENT_CREDITS`, and sanitized `details`:
   - `upstreamStatus: 402`
   - optional `upstreamErrorCode` / `upstreamErrorType`
   - `metadata.reason`, `metadata.limit_source`, and optional `metadata.remedy_hint`
   - optional `retryAfter`
2. Standard non-OK HTTP `402` responses in `OpenAICompatibleVisionClient.extractStructuredTable()` call `buildUpstream402InsufficientCreditsError(rawErrBody, retryAfterHeader)`.
3. Mid-stream SSE events with `Number(parsed.error?.code) === 402` in `readSseCompletionStream()` call `buildUpstream402InsufficientCreditsError(JSON.stringify(parsed))`.
4. `sanitizeUpstreamErrorText()` and `sanitizeSafeDiagnosticField()` redact `Bearer` tokens, `sk-*`/`sk-or-*`/`pk-*`/`rk-*`/`or-*` keys, `api_key`/`token`/`secret`/`password` fields, URL credentials, and email addresses.
5. `RateChartManagement.tsx` catches `VISION_OCR_INSUFFICIENT_CREDITS` without retrying automatically, displays the billing/credits/spending-limit message and safe `details.metadata.remedy_hint` (when provided), and was updated to also display `details.retryAfter` wait guidance when present (without telling the operator to change the model and without exposing raw upstream payloads or secrets).

---

## 3. Compiled `dist` Implementation Status

- Verified `services/backend/dist/integrations/vision/VisionOcrProvider.js` contains `buildUpstream402InsufficientCreditsError()` and invokes it for both standard HTTP `402` (`resp.status === 402`) and SSE `Number(parsed.error?.code) === 402`.
- Re-ran `npm run build:backend` (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`); build succeeded with exit code `0` (`VisionOcrProvider.js` and `server.js` freshly generated).

---

## 4. Local Backend Process and Build Status

- **Initial State:**
  - `netstat -ano` and `Win32_Process` checks confirmed **no** local backend process was running on port `4000` or any other port (`server.js` not running; no duplicate backend processes).
  - Running Vite dev servers found: `apps/dfarm-dairy-admin` on `[::1]:5174` (PID `24132`) and `apps/dfarm-collection-app` on `[::1]:5175` (PID `18812`).
- **Rebuild & Start:**
  - Ran `npm run build:backend` -> exited `0`.
  - Started local backend via `npm run dev:backend` (`node services/backend/dist/server.js`) as PID `17272`.
  - Verified `0.0.0.0:4000` is listening (PID `17272`) and `GET http://localhost:4000/health/live` returns HTTP `200` (`{"success":true,"data":{"status":"UP","service":"DFarm Smart Dairy API",...}}`).
  - Both Vite dev server processes (PID `24132` and PID `18812`) were preserved untouched.
- **Note on Local OCR Env:** `services/backend/.env` and root `.env` currently define `PORT=4000` and database/auth/SMTP variables, with **no** `VISION_OCR_*` variables configured locally.

---

## 5. Actual Frontend API Destination

- `apps/dfarm-dairy-admin/.env.local` sets `VITE_API_BASE_URL=/api/v1`.
- `apps/dfarm-dairy-admin/vite.config.ts` resolves `proxyTarget` from `VITE_API_PROXY_TARGET`, defaulting to `https://dfarm-backend.onrender.com`.
- Because `VITE_API_PROXY_TARGET` is **not** set in `.env`, `.env.local`, `apps/dfarm-dairy-admin/.env`, or `apps/dfarm-dairy-admin/.env.local`, requests from `http://localhost:5174` to `/api/v1/rate-charts/ocr-extract` are proxied to **`https://dfarm-backend.onrender.com`**, not `http://localhost:4000`.
- Production `.env` (`apps/dfarm-dairy-admin/.env`) also points `VITE_API_BASE_URL` directly to `https://dfarm-backend.onrender.com/api/v1`.

---

## 6. Render Deployment Verification

- **Blueprint (`render.yaml`) Configuration (Safe Metadata):**
  - Service: `dfarm-backend` (`runtime: node`, `plan: free`, `region: singapore`, `autoDeploy: true`)
  - `buildCommand`: `npm install --include=dev && npm run build:backend`
  - `startCommand`: `npm run start:backend` (`node services/backend/dist/server.js`)
  - `healthCheckPath`: `/health/live`
  - Env vars: `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`, `VISION_OCR_BASE_URL=https://openrouter.ai/api/v1`, `VISION_OCR_MODEL_ID=openai/gpt-4.1-mini`, `VISION_OCR_TIMEOUT_MS=120000`, `VISION_OCR_API_KEY` (`sync: false`, secret).
- **Live Probes:**
  - `GET https://dfarm-backend.onrender.com/health/live` -> HTTP `200` (`status: "UP"`).
  - `GET https://dfarm-backend.onrender.com/health/ready` -> HTTP `200` (`status: "READY"`, `postgres: "OK"`, `supabase: "OK"`).
- **Render Deployment SHA Verification:**
  - `RENDER_API_KEY` is not set and `gh` CLI is not authenticated in this environment (`gh auth status` failed).
  - Public health endpoints do not expose the deployed Git commit SHA.
  - Therefore, Render's currently running commit SHA and latest deployment status **cannot be independently confirmed** from this session (`FIXED_BUT_RENDER_UNVERIFIED`). Owner verification in the Render dashboard is required.

---

## 7. Exact Runtime Error Response Verified After Rebuild (Mocked Upstream)

Verified through the compiled Express route `POST /api/v1/rate-charts/ocr-extract` in `services/backend/tests/three-critical-bugs-regression.test.mjs`:

1. **Standard HTTP 402 (Mocked Upstream):**
   - HTTP Status: `502`
   - `success`: `false`
   - `error.code`: `VISION_OCR_INSUFFICIENT_CREDITS` (never `VISION_OCR_PROVIDER_ERROR`)
   - `error.details`:
     - `upstreamStatus: 402`
     - `metadata.reason`: `ACCOUNT_CREDITS_EXHAUSTED`
     - `metadata.limit_source`: `ACCOUNT_CREDITS`
     - `metadata.remedy_hint`: `Add credits at openrouter.ai/settings/credits`
     - `retryAfter`: `'120'`
   - Secrets (`sk-or-v1-*`) and emails redacted.
2. **Mid-Stream SSE `error.code === 402` (Mocked `text/event-stream` Upstream):**
   - HTTP Status: `502`
   - `success`: `false`
   - `error.code`: `VISION_OCR_INSUFFICIENT_CREDITS` (never `VISION_OCR_PROVIDER_ERROR`)
   - `error.details`:
     - `upstreamStatus: 402`
     - `metadata.reason`: `API_KEY_SPENDING_LIMIT_REACHED`
     - `metadata.limit_source`: `API_KEY`
     - `metadata.remedy_hint`: `Increase the OpenRouter API key spending limit`
   - Secrets redacted.

---

## 8. Safe Provider Billing Diagnosis

`buildUpstream402InsufficientCreditsError()` classifies OpenRouter HTTP `402` responses without exposing secrets or assuming every `402` is an account balance error:

1. **Account Credits Exhausted** (`reason: ACCOUNT_CREDITS_EXHAUSTED`, `limit_source: ACCOUNT_CREDITS`): Triggered when upstream signals exhausted account credits.
2. **API Key Spending Limit Reached** (`reason: API_KEY_SPENDING_LIMIT_REACHED`, `limit_source: API_KEY`): Triggered when upstream signals key/spend limit reached.
3. **In-Flight Request Spending Budget Exhausted** (`reason: IN_FLIGHT_BUDGET_EXHAUSTED`, `limit_source: IN_FLIGHT_BUDGET`): Triggered when upstream signals `in_flight` / `request_budget` / `can only afford` / `fewer max_tokens`, preserving any `Retry-After` header in `details.retryAfter` and surfacing it in the UI without automatic retries.
4. **Generic Payment Required** (`reason: PAYMENT_REQUIRED`, `limit_source: PROVIDER_BILLING`): Fallback for non-JSON or unrecognized `402` bodies.

Because no local `VISION_OCR_API_KEY` exists and repeated live paid OCR calls are avoided, exact live OpenRouter `limit_source` on Render depends on the owner checking OpenRouter billing/key limits or inspecting the updated Render `502 VISION_OCR_INSUFFICIENT_CREDITS` response after confirming `e2bca34b` is live on Render.

---

## 9. Regression Tests & Build Results

All checks ran **after** the final edits (`RateChartManagement.tsx`, `ocr-402-error.test.tsx`, `three-critical-bugs-regression.test.mjs`):

| Check / Command | Result | Counts |
| --- | --- | --- |
| `npm run build:backend` | Passed (exit `0`) | 4 workspaces built (`shared-types`, `shared-validation`, `database`, `backend`) |
| `node --test services/backend/tests/three-critical-bugs-regression.test.mjs` | Passed (exit `0`) | **8 passed, 0 failed** across 4 suites (includes Phase 1 AMC, Phase 2 Measurement Config, Phase 3 HTTP 402 account credits / API key limit / in-flight budget / non-JSON 402 / `Retry-After` / SSE 402 / 403 / 429 / 500-503 / mocked route HTTP 402 & SSE 402 / secret redaction / Draft-only) |
| `node --test services/backend/tests/vision-ocr-provider-auth.test.mjs` | Passed (exit `0`) | **9 passed, 0 failed** across 1 suite (includes provider/URL/key validation, HTTP 401 redaction, successful mocked JSON & SSE OCR, mid-stream SSE error sanitization, 504 timeout) |
| `npm exec --workspace=apps/dfarm-dairy-admin -- vitest run src/test/ocr-402-error.test.tsx` | Passed (exit `0`) | **3 passed, 0 failed** (billing message + `remedy_hint` + no model-change message, `Retry-After` wait display with no auto-retry, Draft-only preview) |
| `npm exec --workspace=apps/dfarm-dairy-admin -- vitest run` | Passed (exit `0`) | **8 test files passed, 22 tests passed, 0 failed** |
| `npm run build --workspace=apps/dfarm-dairy-admin` | Passed (exit `0`) | `tsc -b && vite build` succeeded |

---

## 10. Remaining Owner Actions

1. **Verify Render Deployment (`dfarm-backend`):**
   - In the Render dashboard for `dfarm-backend`, confirm the latest deploy is commit `e2bca34b85121204443b421504fd9354801c7602` (or later if our `RateChartManagement.tsx` `Retry-After` UI improvement and test updates are pushed), build succeeded (`npm install --include=dev && npm run build:backend`), and the service restarted on `npm run start:backend`.
   - Confirm Render environment variables match:
     - `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`
     - `VISION_OCR_BASE_URL=https://openrouter.ai/api/v1`
     - `VISION_OCR_MODEL_ID=openai/gpt-4.1-mini`
     - `VISION_OCR_API_KEY` present and active (secret).
2. **Resolve OpenRouter Billing / Key Limit (`EXTERNAL_PROVIDER_BILLING_REQUIRED`):**
   - Check OpenRouter account credits and the spending limit on the key configured in `VISION_OCR_API_KEY`; add credits or raise the key spending limit as needed.
3. **Optional Local Dev Proxy Override (Only If Testing Against Local Backend):**
   - Local Dairy Admin Vite (`:5174`) currently proxies `/api` to `https://dfarm-backend.onrender.com`. To test against the local backend (`http://localhost:4000`), set `VITE_API_PROXY_TARGET=http://localhost:4000` in `apps/dfarm-dairy-admin/.env.local` (and configure `VISION_OCR_*` in `services/backend/.env` if testing OCR locally).
4. **Review & Push Local Working-Tree Changes (If Desired):**
   - Review the 3 modified files (`RateChartManagement.tsx`, `ocr-402-error.test.tsx`, `three-critical-bugs-regression.test.mjs`) plus this report before committing/deploying.
