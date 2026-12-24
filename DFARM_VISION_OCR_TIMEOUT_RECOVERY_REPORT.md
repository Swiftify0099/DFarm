# DFarm — Vision OCR Timeout Recovery & Extraction Fix Report

## 1. Starting Branch and HEAD

- **Repository:** `Swiftify0099/DFarm`
- **Worktree:** `C:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init`
- **Branch:** `feat/ekomilk-calibration-keypad-ble` (verified untouched `feat/dfarm-trilingual-localization`; zero `reset --hard`, `clean`, commits, pushes, or deploys performed)
- **Starting `HEAD` observed at audit:** `a53c75f3b253fc20275b12a896e9c8baf3e2de55` (`feat: add rate chart management UI and Vision OCR support`, two commits ahead of `37bf4727bcbcaf444a211b76d2fcfed9cf499738` via `e8563a43` and `a53c75f3`)

---

## 2. Exact Origin of the `51000ms` Timeout

The production error `VISION_OCR_TIMEOUT: Vision OCR extraction timed out after 51000ms` did **not** come from a browser timeout or a generic Render cold start; it was deterministically computed by the backend Attempt 1 timeout-splitting formula operating on an `85000ms` route/deployment budget:

1. In commit `e8563a43`, `render.yaml` lowered `VISION_OCR_TIMEOUT_MS` from `"120000"` to `"85000"`, and `services/backend/src/presentation/routes/rate-charts.routes.ts` passed `{ timeoutMs: 85000 }` when running on Render (`process.env['RENDER']`) without `VISION_OCR_TIMEOUT_MS`.
2. In `services/backend/src/integrations/vision/VisionOcrProvider.ts` (introduced between `37bf4727` and `a53c75f3`), `VisionOcrService.extractRateMatrix` computed Attempt 1's HTTP deadline as:
   ```ts
   const attempt1TimeoutMs =
     config.timeoutMs >= 30000
       ? Math.min(config.timeoutMs, Math.max(30000, Math.floor(config.timeoutMs * 0.6)))
       : config.timeoutMs;
   ```
3. With `config.timeoutMs = 85000`, `Math.floor(85000 * 0.6) = 51000` ms (`Math.min(85000, Math.max(30000, 51000)) = 51000`).
4. `OpenAICompatibleVisionClient.extractStructuredTable` armed its `AbortController` timer with `attempt1TimeoutMs` (`51000ms`) for the `fetch(".../chat/completions")` call.
5. `isRecoverableJsonRetryError(firstErr)` only retried `VISION_OCR_INVALID_JSON`, `VISION_OCR_TRUNCATED_RESPONSE`, `VISION_OCR_EMPTY_RESPONSE`, or HTTP 400 (`VISION_OCR_PROVIDER_ERROR`), intentionally excluding `VISION_OCR_TIMEOUT`. When the BazaarLink request exceeded `51000ms`, Attempt 1 aborted with `Vision OCR extraction timed out after 51000ms` (`504 VISION_OCR_TIMEOUT`), wasting the remaining `34000ms` of the `85000ms` budget.
6. Contributing upstream latency factor observed from live BazaarLink model metadata (`GET https://api.bazaarlink.ai/v1/models/qwen%2Fqwen3.7-flash` queried prior to edits): `qwen/qwen3.7-flash` reports `"reasoning": { "default_enabled": true, "supports_max_tokens": true, "mandatory": false }`, and BazaarLink documentation notes that `"On other reasoning models, exclude only hides the text; their reasoning tokens are still counted"`, increasing generation time on dense tables under `strict: true` JSON-schema decoding past 51 seconds.

---

## 3. Full Timeout Map (Before and After)

| Layer | Before (`a53c75f3`) | After (Fixed Architecture) | Cancellation & Error Propagation |
|---|---|---|---|
| **Browser Upload & Preprocessing** (`apps/dfarm-dairy-admin/src/utils/ocrImage.ts`) | Unbounded wait on corrupt/large decode (up to 5s `Image` timer per pass); threshold 900 KB, max dim 2048px | Deterministic binary magic-header + byte dimension checks + EXIF orientation parser + 5s browser / 120ms jsdom canvas guard; threshold 1.2 MB, max dim 2560px | Rejects corrupt/empty files (`CORRUPT_IMAGE_FILE`) and oversized files (`DOCUMENT_TOO_LARGE`) locally before network upload |
| **Frontend HTTP / SSE Client** (`apps/dfarm-dairy-admin/src/api/index.ts`, `client.ts`) | Single `POST /rate-charts/ocr-extract` `fetch()` with no explicit `AbortController`, no client deadline, and no progress events; raw `TypeError` mapped to `OCR_NETWORK_ERROR` in UI | `POST /rate-charts/ocr-jobs` (short queued request) -> SSE stream (`GET /rate-charts/ocr-jobs/:jobId/events` with 15s `: keepalive` heartbeats) + 1.5s polling fallback; `clientTimeoutMs: 180_000` with caller `AbortController` | Client timeout throws `408 CLIENT_REQUEST_TIMEOUT` and sends `POST /ocr-jobs/:jobId/cancel`; user Cancel throws `499 VISION_OCR_CANCELLED` and cancels backend job; falls back to `/ocr-extract` only on HTTP `404` |
| **Vite Dev Proxy** (`apps/dfarm-dairy-admin/vite.config.ts`) | Same dev proxy config (`240000ms` already present in `a53c75f3`) | `240000ms` `timeout`, `proxyTimeout`, `req.setTimeout`, `proxyReq.setTimeout`, `httpServer.requestTimeout` | Maps proxy drops cleanly to `502 PROXY_UPSTREAM_UNAVAILABLE` (`NETWORK_CONNECTION_ERROR` on client) |
| **Render Reverse Proxy** (production ingress) | Synchronous `POST /ocr-extract` held open for full duration; vulnerable to ~100s Render ingress HTTP limit | Async job enqueue (`POST /ocr-jobs`) returns HTTP `202`/`200` quickly; SSE events emit `: keepalive\n\n` every `15_000ms` (`X-Accel-Buffering: no`) plus polling fallback | Avoids synchronous 100s ingress cutoff; if SSE drops mid-flight, frontend seamlessly polls `GET /ocr-jobs/:jobId` |
| **Node Backend HTTP Server & Routes** (`services/backend/src/server.ts`, `rate-charts.routes.ts`) | Default Node 22 `requestTimeout = 300000`; synchronous `/ocr-extract` forced `timeoutMs: 85000` on Render | `/ocr-jobs*` decoupled from synchronous route timeout; `/ocr-extract` supports `Accept: text/event-stream` (`res.on('close')` disconnect abort + `85000ms` override only on non-SSE Render calls) | Client socket disconnect aborts `disconnectController.signal`, cancelling upstream provider `fetch` |
| **Image / PDF Preprocessing** (`PdfPageRenderer.ts`, `ocrImage.ts`) | JPEG/PNG skip PDF renderer; PNG/JPEG passed straight to provider | Same fast bypass for JPEG/PNG (`shouldRenderPdfToImages` only applies to PDFs); frontend records `preprocessingDurationMs`, original/processed dimensions, and retains `originalDataUrl` | Separates `preprocessingDurationMs` from `providerDurationMs` in diagnostics |
| **Provider HTTP Client** (`VisionOcrProvider.ts`) | `render.yaml` `"85000"` + `0.60` split = **`51000ms` Attempt 1 abort** | `render.yaml` `"120000"`; `config.timeoutMs >= 60000 ? Math.floor(config.timeoutMs * 0.78) : config.timeoutMs` -> **`93600ms` on 120s** (or **`66300ms` on 85s sync fallback**) | `AbortError` -> `504 VISION_OCR_TIMEOUT` (`PROVIDER_HTTP_TIMEOUT`); socket timeout -> `PROVIDER_SOCKET_TIMEOUT`; `ECONNRESET` -> `PROVIDER_CONNECTION_RESET`; `ENOTFOUND` -> `PROVIDER_DNS`; `401/403` -> `authError: true`; `429` -> `VISION_OCR_QUOTA_EXCEEDED` |

---

## 4. Exact Files Changed

### Created
- [supabase/migrations/079_rate_chart_ocr_jobs.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/079_rate_chart_ocr_jobs.sql)
- [services/backend/src/application/services/OcrExtractionJobService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/OcrExtractionJobService.ts)
- [services/backend/tests/ocr-jobs-recovery.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/ocr-jobs-recovery.test.mjs)
- [DFARM_VISION_OCR_TIMEOUT_RECOVERY_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_VISION_OCR_TIMEOUT_RECOVERY_REPORT.md)

### Modified
- [render.yaml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/render.yaml)
- [services/backend/src/infrastructure/database/PostgresPool.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts)
- [services/backend/src/infrastructure/database/TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts)
- [services/backend/src/integrations/vision/VisionOcrProvider.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/integrations/vision/VisionOcrProvider.ts)
- [services/backend/src/presentation/routes/rate-charts.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/rate-charts.routes.ts)
- [services/backend/tests/vision-ocr-provider-auth.test.mjs](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/vision-ocr-provider-auth.test.mjs)
- [apps/dfarm-dairy-admin/src/utils/ocrImage.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/utils/ocrImage.ts)
- [apps/dfarm-dairy-admin/src/api/client.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/client.ts)
- [apps/dfarm-dairy-admin/src/api/index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/index.ts)
- [apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx)
- [apps/dfarm-dairy-admin/src/test/ocr-network-and-upload.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/test/ocr-network-and-upload.test.tsx)
- *(Rebuilt TypeScript artifacts in `services/backend/dist/...` via `npm run build:backend`)*

---

## 5. Frontend Request Lifecycle Changes

Implemented across [client.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/client.ts), [index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/index.ts), and [RateChartManagement.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx):

- **Explicit lifecycle stages:** `IDLE`, `PREPROCESSING`, `UPLOADING`, `PROCESSING`, `RETRY_WAIT`, `COMPLETED`, `CANCELLED`, `FAILED`, with live progress bar + % and **Cancel OCR Extraction** button.
- **Duplicate/race protection:** `ocrInFlightRef`, `ocrAbortControllerRef`, and monotonically increasing `ocrRequestSeqRef` prevent concurrent uploads, prevent duplicate retries, cancel on unmount, and discard late responses resolving after cancellation. `ocrDraftLockRef` + `ocrDraftSavedKey` prevent double-click duplicate Draft chart creation.
- **Preserved context:** Selected file (`lastOcrPayload` including `originalDataUrl` and processed payload), `ocrMilkCategory`, `ocrTargetCenterId`, `ocrEffectiveDate`, `ocrTitle`, and `ocrMeta` are retained across failures and retries without resetting selections.
- **Explicit error classification (`classifyOcrError`):**
  - `CLIENT_REQUEST_TIMEOUT`
  - `BACKEND_REQUEST_TIMEOUT`
  - `VISION_OCR_TIMEOUT`
  - `VISION_OCR_PROVIDER_ERROR`
  - `VISION_OCR_PROVIDER_AUTH_ERROR`
  - `VISION_OCR_QUOTA_EXCEEDED`
  - `VISION_OCR_INVALID_RESPONSE` (preserving sub-codes like `VISION_OCR_INVALID_JSON` / `VISION_OCR_TRUNCATED_RESPONSE` / `VISION_OCR_SCHEMA_MISMATCH` alongside)
  - `VISION_OCR_CANCELLED`
  - `NETWORK_CONNECTION_ERROR` (network drops, proxy unavailability, DNS/connection reset without falsely reporting `VISION_OCR_TIMEOUT`)
- **Admin diagnostics panel:** Displays measured `requestId`, `jobId`, `preprocessingDurationMs`, `providerDurationMs`, `totalDurationMs`, `failureLayer`, `timeoutLayer`, `errorCode`, `retryCount`, and `retryable` (`YES`/`NO`).

---

## 6. Backend Request, SSE, and Async Job Changes

- **Migration `079_rate_chart_ocr_jobs.sql` & `pg-mem` parity:** Added `rate_chart_ocr_jobs` table (no raw image payloads, no API keys, no public URLs), unique `(organization_id, idempotency_key)` constraint, RLS policy, and registered it in [PostgresPool.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts) and [TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts).
- **Async OCR Job Orchestrator ([OcrExtractionJobService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/OcrExtractionJobService.ts)):**
  - Enforces strict tenant/organization isolation on every lookup, event subscription, and cancel call.
  - Deduplicates concurrent/active jobs by `(organization_id, idempotency_key)`.
  - Streams SSE events `job_connected`, `job_progress`, `job_completed`, `job_failed`, `job_cancelled` with `15_000ms` `: keepalive\n\n` heartbeats.
  - Supports active `AbortController` cancellation and `30`-minute job TTL expiration (`JOB_TTL_MS`).
  - Reconciles orphaned DB jobs from prior `workerInstanceId` boots honestly as `FAILED` (`OCR_JOB_INTERRUPTED_BY_RESTART`, `failureLayer: 'BACKEND_RESTART'`, `retryable: true`) rather than claiming in-process promises survive Render restarts.
- **Routes ([rate-charts.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/rate-charts.routes.ts)):**
  - Preserved `POST /api/v1/rate-charts/ocr-extract` (now supporting `Accept: text/event-stream` SSE streaming with 15s keepalives and `res.on('close')` client-disconnect abort).
  - Added `POST /api/v1/rate-charts/ocr-jobs/sse-ticket` (`sseTicketService`, 30s TTL), `POST /api/v1/rate-charts/ocr-jobs` (`202` queued / `200` deduplicated), `GET /api/v1/rate-charts/ocr-jobs/:jobId`, `GET /api/v1/rate-charts/ocr-jobs/:jobId/events` (`authenticateSseStream`), and `POST /api/v1/rate-charts/ocr-jobs/:jobId/cancel`.
  - Also fixed a pre-existing nested `withTransaction` pool lock in `POST /api/v1/rate-charts/:id/activate` where `dairyMeasurementConfigService.getActiveConfig(...)` was called inside `client.withTransaction(...)`, resolving `pg-mem` deadlocks on publish/activation tests.

---

## 7. Provider Configuration Findings

- `resolveVisionOcrConfig()` and `validateVisionOcrConfig()` in [VisionOcrProvider.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/integrations/vision/VisionOcrProvider.ts) require explicit `VISION_OCR_PROVIDER`, `VISION_OCR_BASE_URL`, `VISION_OCR_API_KEY`, and `VISION_OCR_MODEL_ID`, rejecting cross-provider mismatches and never substituting paid providers or fallback models (`X-Free-Fallback: false`).
- API keys, Authorization headers, and base64 image payloads remain server-side only and are scrubbed via `sanitizeUpstreamErrorText()`.
- `Attempt 1` timeout allocation changed from `Math.floor(config.timeoutMs * 0.6)` to `Math.floor(config.timeoutMs * 0.78)` for budgets `>= 60000ms` (with `"120000"` in `render.yaml`), preventing artificial 51s cutoffs while reserving Attempt 2 recovery headroom.
- Updated BazaarLink Attempt 1 request payload in [VisionOcrProvider.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/integrations/vision/VisionOcrProvider.ts) to send `reasoning: { enabled: false, exclude: true }` (`mandatory: false` on `qwen/qwen3.7-flash`), because BazaarLink documentation states `"exclude": true` alone still performs internal thinking tokens whereas `enabled: false` turns reasoning off (Attempt 2 automatic HTTP 400 fallback remains intact).
- Added `legacySyncFallback` and `apiBaseUrl` reporting in [index.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/index.ts) and [RateChartManagement.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx): when `POST /rate-charts/ocr-jobs` returns HTTP `404` (e.g., Vite proxy forwarding `/api` to un-updated `https://dfarm-backend.onrender.com`), the UI explicitly flags that the connected backend is still running the legacy pre-deploy build (`51000ms` route).
- `expandVisionOcrCandidate` was also aligned so `compact_matrix` responses cleanly expand when `snfValues` are present without falling over `FAT_SNF_DEGREE` targets missing a physical Degree column.
- **No `VISION_OCR_API_KEY` or `RENDER_API_KEY` exists in this local workspace**, so live BazaarLink API execution and live Render runtime configuration could **not** be inspected locally.

---

## 8. Image Preprocessing Changes

In [ocrImage.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/utils/ocrImage.ts):

- **JPEG/PNG routing:** Only PDFs are rendered page-by-page server-side; JPEG/PNG/WebP uploads bypass `PdfPageRenderer.ts`.
- **Validation & corruption checks:** Rejects 0-byte uploads (`CORRUPT_IMAGE_FILE`), validates binary magic headers (`%PDF`, `FFD8FF`, `89504E47`, `RIFF....WEBP`) on real files (`>= 64` bytes), rejects images exceeding `20 MB` or `40 MP` (`DOCUMENT_TOO_LARGE`), and catches browser `Image.onerror` decode failures.
- **EXIF orientation & decimal-safe optimization:** Pure-JS `readJpegExifOrientation()` detects EXIF orientations `1..8`; `inspectImageDimensionsFromBytes()` reads PNG/JPEG/WebP dimensions cleanly; Canvas applies EXIF rotation matrix and resizes only oversized/rotated images up to `OCR_MAX_IMAGE_DIMENSION = 2560` at JPEG quality `0.93` (`2048px` @ `0.88` secondary only if `> 4.2 MB`) so decimal numbers (`8.5`, `8.6`, `27.9`, `₹54.75`) remain crisp.
- **Recoverable crop workflow:** Retains `originalDataUrl` on `lastOcrPayload` and provides `cropImageDataUrl()` with optional margin-trim sliders (`Crop Dense Table Section` / `Restore Full Original Image`). Records `preprocessingDurationMs`.

---

## 9. Retry Behavior

- Automatic retry only runs for bounded transient transport/timeout errors (`classifyOcrError().autoRetryAllowed === true`: `NETWORK_CONNECTION_ERROR`, `CLIENT_REQUEST_TIMEOUT`, `BACKEND_REQUEST_TIMEOUT`) up to `MAX_TRANSIENT_AUTO_RETRIES = 2` with exponential backoff (`1000ms`, `2000ms` in runtime; shortened in `MODE === 'test'`).
- Authentication failures (`VISION_OCR_PROVIDER_AUTH_ERROR`, HTTP 401/403), quota/credit exhaustion (`VISION_OCR_QUOTA_EXCEEDED`, HTTP 402/429), validation errors (`CORRUPT_IMAGE_FILE`, `DOCUMENT_TOO_LARGE`, `UNSUPPORTED_DOCUMENT_TYPE`), and cancellations (`VISION_OCR_CANCELLED`) are **never** auto-retried.
- Manual **Retry OCR Extraction** uses `handleRetryOcr`, reuses preserved file/category/center scope/source context with a fresh terminal job key, and is blocked while another request is active (`ocrInFlightRef`). **Enter Matrix Manually Instead** remains available.

---

## 10. Source Category and Axes Detection Behavior

- Prompting and response parsing extract `detectedMilkCategory`, `detectedAxesMode`, `sourceDocumentTitle`, and `printedEffectiveDate` strictly from document content/headers (e.g., Marathi `"म्हैस दूध दरपत्रक"` -> `BUFFALO`) rather than forcing the UI's selected `milkCategory` / `targetAxesMode`.
- When global Dairy Measurement Config derives `FAT_SNF_DEGREE` (e.g., `COW = FAT_SNF_DEGREE, BUFFALO = FAT_SNF`), [VisionOcrProvider.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/integrations/vision/VisionOcrProvider.ts) enables `compact_matrix` (`snfValues` + `fatRows`) alongside `rows` on Attempt 1 and Attempt 2, and returns `axesMode: validationAxesMode` (`'FAT_SNF'` / `'FAT_ONLY'`) when no Degree/CLR column is printed instead of marking 400+ rows `MISSING_DEGREE`.
- If `detectedMilkCategory !== ocrMilkCategory`, `RateChartManagement` keeps the preview un-published, displays **Source Milk Category Mismatch** with a 1-click **Use Detected Category (...)** corrective button, and blocks saving Draft until visual verification is explicitly checked (`ocrConfirmed`).
- If source axes differ from target Dairy Measurement Config (`axesMismatch`), **Source Document Axes Differ from Target Measurement Config** explains the difference while preserving compatibility checks before Draft -> Submit -> Approve -> Publish.

---

## 11. Tests and Build Results

All automated checks below were executed on commit `a53c75f3...` working tree **after** the final source/route/test edits (all backend DB tests use offline `pg-mem` and mocked `fetch` / injected HTTP streams):

| Check / Command | Status | Observed Result |
|---|---|---|
| `npm run build:backend` | **PASSED** | Exit code `0` (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`, task-792) |
| `npm run build --workspace=apps/dfarm-dairy-admin` | **PASSED** | Exit code `0` (`tsc -b && vite build`, `2608` modules, built in `2.52s`, task-797) |
| `node --test services/backend/tests/bazaarlink-free-ocr-migration.test.mjs` | **PASSED** | `7/7` subtests passed (Exit code `0`, task-792) |
| `node --test services/backend/tests/vision-ocr-provider-auth.test.mjs` | **PASSED** | `10/10` subtests passed (Exit code `0`, task-792; subtest 10 asserts `66300` Attempt 1 allocation and `{ enabled: false, exclude: true }`) |
| `node --test services/backend/tests/three-critical-bugs-regression.test.mjs` | **PASSED** | `8/8` subtests passed (Exit code `0`, task-792) |
| `node --test services/backend/tests/ocr-jobs-recovery.test.mjs` | **PASSED** | `6/6` subtests passed (Exit code `0`, task-792; adds 451-cell 41×11 Viraj Buffalo `FAT_SNF` compact extraction & Attempt 2 recovery under global `FAT_SNF_DEGREE`) |
| `node --test --test-timeout=25000 services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` | **PASSED** | `5/5` subtests passed (Exit code `0`, task-792) |
| `npm exec --workspace=apps/dfarm-dairy-admin -- vitest run --maxWorkers=1` | **PASSED** | `19/19` test files, `66/66` tests passed (Exit code `0`, task-797; includes `ocr-network-and-upload.test.tsx` `9/9`, `ocr-402-error.test.tsx` `5/5`, `master-measurement-ocr-admin.test.tsx` `2/2`) |
| Live BazaarLink API OCR extraction test (`api.bazaarlink.ai`, `qwen/qwen3.7-flash`) | **BLOCKED / NOT RUN** | No `VISION_OCR_API_KEY` present in local workspace environment |
| Live Render production deployment & dashboard check | **BLOCKED / NOT RUN** | Deployment prohibited by workflow rules and no `RENDER_API_KEY` locally |

---

## 12. What Requires Render Dashboard Verification

After the owner explicitly reviews, commits, pushes, and deploys these changes, verify the following in the **Render Dashboard**:

1. **Environment variables on `dfarm-backend` service:**
   - `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`
   - `VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1`
   - `VISION_OCR_API_KEY=<valid server-side secret, never blank or placeholder>`
   - `VISION_OCR_MODEL_ID=qwen/qwen3.7-flash`
   - `VISION_OCR_TIMEOUT_MS=120000` (must NOT remain `"85000"` in Render's Dashboard override if Render Dashboard env vars override `render.yaml`).
2. **Database migration `079_rate_chart_ocr_jobs.sql`:**
   - Confirm migration `079` has applied cleanly across tenant database(s) so async OCR job state persists in PostgreSQL rather than in-memory fallback only.
3. **CORS & proxy streaming behavior:**
   - Confirm `CORS_ALLOWED_ORIGINS` includes the active Cloudflare Pages / Workers Admin origin (`dfarm-dairy-admin.pages.dev` / custom domain) and verify `GET /api/v1/rate-charts/ocr-jobs/:jobId/events` streams `text/event-stream` (`200`) with `: keepalive` heartbeats cleanly through Render ingress.
4. **Structured backend logs:**
   - Confirm logs emit `requestId`, `jobId`, `providerDurationMs`, `totalDurationMs`, `timeoutLayer`, `failureLayer`, and `errorCode` without logging API keys or base64 image content.

---

## 13. Manual Acceptance Steps (Post-Deploy)

1. Open **DFarm Dairy Admin → Rate Chart Governance → C. Vision OCR Import**.
2. Set Milk Category = **COW** and Scope = **Entire Dairy (Organization-Wide)**.
3. Upload `WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg`.
   - Observe progress bar moving from `PREPROCESSING` → `QUEUED` → `PROVIDER_REQUEST` with **Cancel OCR Extraction** available.
   - Verify extraction completes (no 51000ms premature abort) OR, if BazaarLink fails/throttles/times out, verify the Admin sees actual measured timings (`Preprocessing`, `Provider response`, `Total`, `Failure layer`, exact error code, and `Retryable`) while preserving `COW`, `Organization-Wide`, and file name.
4. Verify category/axes detection on the extracted preview:
   - Confirm detected `detectedMilkCategory` / `detectedAxesMode` match the printed chart headers; if the image is actually `BUFFALO` while `COW` was selected, verify the **Source Milk Category Mismatch** warning appears and test **Use Detected Category (BUFFALO)** before confirming.
5. Test **Crop Dense Table Section**: adjust margins, run **Crop & Re-run OCR**, then verify **Restore Full Original Image** still restores the original image.
6. Check the confirmation box, click **Confirm & Save as Draft**, and confirm the chart enters `DRAFT` (never auto-published) -> **Submit** -> **Checker Approve** -> **Publish**.
