# DFarm — Vision OCR HTTP 503 Root-Cause & Fix Report

## 1. Git Branch & HEAD
- **Branch:** `fix/category-aware-milk-measurement-parity` (tracking `origin/main`)
- **HEAD:** `02a337b8` (`feat: implement category-wise measurement rate parity and backend collection sync`)
- **Previous OCR commit:** `f715ce30` (`feat(ocr): add asynchronous Vision OCR timeout recovery and job processing pipeline`)
- **Note:** Pre-existing uncommitted user changes across 97 files (category-aware milk measurement parity work) were strictly preserved. No commit, push, merge, rebase, or deployment was performed.

## 2. Deployed Backend Version
- Live Render backend commit was **not queried or verified** in this offline workspace session.
- `render.yaml` currently defaults to `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`, `VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1`, `VISION_OCR_MODEL_ID=qwen/qwen3.7-flash`, `VISION_OCR_TIMEOUT_MS=120000`, and now includes `VISION_OCR_MAX_RETRIES=2`.

## 3. Root Cause of the HTTP 503 Failure
1. **Retry Gap in Backend (`VisionOcrService.extractRateMatrix()`):**
   - The provider transport mapped upstream HTTP `5xx` responses (including `503`) to `VISION_OCR_PROVIDER_ERROR` with `failureLayer: 'PROVIDER_UPSTREAM_5XX'` and `retryable: true`.
   - However, `isRecoverableJsonRetryError()` only retried `VISION_OCR_INVALID_JSON`, `VISION_OCR_TRUNCATED_RESPONSE`, `VISION_OCR_EMPTY_RESPONSE`, and HTTP `400` errors on compatible endpoints.
   - HTTP `408`, `500`, `502`, `503`, `504`, and transient connection resets (`ECONNRESET` / `PROVIDER_NETWORK`) were **never retried**, so any transient upstream `503` immediately failed the job after 1.5s.
2. **Protocol Mismatch Risk for Google AI Studio:**
   - The user's working PowerShell script targets Google's native Gemini REST endpoint (`POST https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent`) with `x-goog-api-key` and `inline_data` parts.
   - The backend previously only implemented `OpenAICompatibleVisionClient` (`{BASE_URL}/chat/completions` with `Authorization: Bearer`, `image_url`, and strict `json_schema`).
3. **Diagnostic Opacity:**
   - Upstream HTTP `5xx` errors discarded safe provider metadata (`provider`, `providerHost`, `modelId`, `upstreamErrorCode`, sanitized `upstreamErrorMessage`, `Retry-After`, `attemptNumber`, `maxAttempts`, `streamed`, `responseFormatUsed`).

## 4. Why Retries Previously Remained Zero
- `VisionOcrService.extractRateMatrix()` bypassed retry whenever `isRecoverableJsonRetryError(firstErr)` returned `false` and hardcoded `retryCount: 0` on the thrown `AppError`.
- `OcrExtractionJobService` faithfully persisted that `retryCount: 0` alongside `retryable: true`.
- In Dairy Admin, `classifyOcrError()` set `autoRetryAllowed: false` for `VISION_OCR_PROVIDER_ERROR`, so neither backend nor frontend attempted a retry.

## 5. Complete Files Changed
### Modified
- `services/backend/src/integrations/vision/VisionOcrProvider.ts` (and compiled `services/backend/dist/...`)
- `services/backend/src/application/services/OcrExtractionJobService.ts` (and compiled `services/backend/dist/...`)
- `apps/dfarm-dairy-admin/src/api/client.ts`
- `apps/dfarm-dairy-admin/src/api/index.ts`
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`
- `.env.example`
- `render.yaml`

### Added Tests
- `services/backend/tests/vision-ocr-503-retry-and-gemini.test.mjs`
- `apps/dfarm-dairy-admin/src/test/ocr-503-retry-recovery.test.tsx`

## 6. Google Gemini Native vs OpenAI-Compatible Decision
- **Both protocols are verified and supported explicitly** without silent switching or hardcoded credentials:
  - Per Google Gemini API documentation, both `v1beta/openai/chat/completions` (Bearer + `image_url` + `response_format`) and native `v1beta/models/{model}:generateContent` (`x-goog-api-key` + `inline_data` + `generationConfig.responseMimeType: 'application/json'`) are valid, with OpenAI compatibility supporting only a subset of strict JSON Schema features.
  - Added dedicated **`GoogleGeminiVisionClient`** for `VISION_OCR_PROVIDER=GOOGLE_GEMINI` to match the user's proven native PowerShell request format cleanly while preserving `OpenAICompatibleVisionClient` for BazaarLink/OpenRouter/Gemini-OpenAI-compat.
  - Added explicit config guards preventing Google AI Studio keys (`AIza...`) from being sent to non-Google hosts, preventing `GOOGLE_GEMINI` from targeting `/openai`, and preventing `OPENAI_COMPATIBLE` from targeting native `v1beta` without `/openai`.
  - `GoogleGeminiVisionClient` handles `candidates[].content.parts[].text`, filters `thought` parts, checks `promptFeedback.blockReason`, maps blocked `finishReason` values (`SAFETY`, `RECITATION`, `PROHIBITED_CONTENT`, `BLOCKLIST`, `SPII`, etc.) to non-retryable `PROVIDER_CONTENT_BLOCKED`, maps `MAX_TOKENS` to truncation recovery, redacts secrets/base64, and reuses the shared Zod schema/category/axes validation and server-side PDF rendering.

## 7. Final Provider Environment Configuration
No secrets were written to source files, `.env.example`, or logs.

For **Google AI Studio native Gemini API (recommended for `gemini-helium`):**
```env
VISION_OCR_PROVIDER=GOOGLE_GEMINI
VISION_OCR_BASE_URL=https://generativelanguage.googleapis.com/v1beta
VISION_OCR_API_KEY=<GOOGLE_AI_STUDIO_API_KEY>
VISION_OCR_MODEL_ID=gemini-helium
VISION_OCR_TIMEOUT_MS=120000
VISION_OCR_MAX_TOKENS=32768
VISION_OCR_MAX_RETRIES=2
```

For **BazaarLink free-tier OpenAI-compatible (existing default):**
```env
VISION_OCR_PROVIDER=OPENAI_COMPATIBLE
VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1
VISION_OCR_API_KEY=<BAZAARLINK_API_KEY>
VISION_OCR_MODEL_ID=qwen/qwen3.7-flash
VISION_OCR_TIMEOUT_MS=120000
VISION_OCR_MAX_RETRIES=2
```

## 8. Backend Retry Implementation & Attempt Limits
- Configurable via `VISION_OCR_MAX_RETRIES` (default `2` → **3 total attempts**, capped at `3` retries max).
- Automatically retries:
  - HTTP `408`, `500`, `502`, `503`, `504` (`PROVIDER_UPSTREAM_5XX` / `PROVIDER_TIMEOUT`)
  - Transient `PROVIDER_CONNECTION_RESET` and `PROVIDER_NETWORK` errors
- Does **not** automatically retry:
  - HTTP `401` / `403` (`PROVIDER_AUTH`)
  - HTTP `402` (`PROVIDER_CREDITS`)
  - HTTP `429` (`PROVIDER_QUOTA`, free-tier protection preserved)
  - Blocked content (`PROVIDER_CONTENT_BLOCKED`)
  - Local invalid/unsupported documents
  - HTTP `400` on `GOOGLE_GEMINI` (existing single fallback preserved for `OPENAI_COMPATIBLE` reasoning override stripping)
- Honors upstream `Retry-After` (both numeric seconds and HTTP-date values, capped safely at 30s).
- Uses exponential backoff (`retryBaseDelayMs * 2^(n-1)`) with bounded jitter, respecting the remaining overall timeout deadline.
- Uses `sleepWithAbort()` so user cancellation aborts retry delays immediately without firing another provider call or inflating `retryCount`.
- Emits structured progress progression: `PROVIDER_REQUEST` → `RETRYING` → `PROVIDER_REQUEST` → `RETRYING` → `PROVIDER_REQUEST` → `VALIDATING_MATRIX` → `COMPLETED`.

## 9. Job Lifecycle Changes
- `OcrExtractionJobService` preserves the exact same `jobId` and `requestId` across all retries inside a single job.
- `onProgress` updates `retryCount`, `attemptNumber`, `maxAttempts`, `provider`, `modelId`, `providerHttpStatus`, `failureLayer`, and `nextRetryDelayMs`, persisting retry transitions (`RETRYING` / `RETRYING_FALLBACK`) and broadcasting immediately to SSE listeners so SSE and polling return matching state.
- Exhausted failures persist final safe diagnostics (`provider`, `providerHost`, `modelId`, `upstreamErrorCode`, sanitized `upstreamErrorMessage`, `retryAfter`, `retryAfterSeconds`, `attemptNumber`, `maxAttempts`, `retryCount`, `retryable`, `streamed`, `responseFormatUsed`) inside the existing `diagnostics` JSONB column. **No database migration was needed** and no base64 images or API keys are stored.
- Existing tenant isolation, cancellation, and restart recovery (`OCR_JOB_INTERRUPTED_BY_RESTART`) are intact.

## 10. Dairy Admin UI Recovery Changes
- **Retry Ownership (No Retry Multiplication):**
  - `classifyOcrError()` keeps `autoRetryAllowed: false` for backend `VISION_OCR_PROVIDER_ERROR` (including retryable `503`) and for backend-owned `VISION_OCR_REQUEST_FAILED` network failures when retries have already run or a `jobId` exists.
  - Client-side browser network drops (`TypeError("Failed to fetch")`) still allow bounded client auto-retry.
- **Live Retry & Failure Diagnostics UI:**
  - During `RETRYING`, displays provider name, `Attempt X / Y`, last HTTP status, next retry countdown, and `Failure Layer`.
  - After exhausted retries, displays provider/host/model/HTTP status, `Attempts: X/Y`, `Retries: N`, `Retryable: YES/NO`, sanitized `Upstream code` / `Detail` / `Retry-After`, and clear guidance to click `Retry OCR Extraction` without re-uploading.
  - Original image, `COW`/`BUFFALO` category, center selection, crop state, and effective date remain preserved.

## 11. Image / PDF Processing Findings
- Audited `apps/dfarm-dairy-admin/src/utils/ocrImage.ts` and `services/backend/src/integrations/vision/PdfPageRenderer.ts`.
- The reported failure completed preprocessing in `0.15s` and failed upstream with HTTP `503` after `1.5s`; it was **not** caused by preprocessing or PDF rendering.
- No unnecessary compression or quality changes were made; PDF page/memory limits and `GOOGLE_GEMINI` server-side PDF-to-image rendering (`shouldRenderPdfToImages`) remain intact.

## 12. Test Cases & Exact Pass/Fail Counts
### Backend (`node --test`)
- `vision-ocr-503-retry-and-gemini.test.mjs`: **9/9 passed**
- `vision-ocr-provider-auth.test.mjs`: **10/10 passed**
- `ocr-jobs-recovery.test.mjs`: **6/6 passed**
- `bazaarlink-free-ocr-migration.test.mjs`: **7/7 passed**
- `category-aware-measurement-rate-ocr.test.mjs`: **3/3 passed**
- **Total backend OCR suites:** **35 passed, 0 failed** (duration 43.6s)

### Dairy Admin (`vitest run`)
- `ocr-503-retry-recovery.test.tsx`: **2/2 passed**
- `ocr-402-error.test.tsx`: **5/5 passed**
- `master-measurement-ocr-admin.test.tsx`: **2/2 passed**
- `ocr-network-and-upload.test.tsx`: **8/9 passed, 1 pre-existing failure**
  - Failed test: `does not auto-retry HTTP 401 auth errors and preserves file/category/scope for manual Retry after transient recovery`
  - Cause (unrelated to this fix): Pre-existing uncommitted diff in `RateChartManagement.tsx` inserted the `Target Axes` `<select>` (`ocrTargetAxesMode`) at `selects[1]`, shifting the `Scope` `<select>` to `selects[2]`, while the existing test still changes `selects[1]`. Not modified here to preserve the user's uncommitted work.

## 13. Build & Lint Results
- `npm run build:backend`: **PASSED** (0 errors across `shared-types`, `shared-validation`, `database`, `services/backend`; compiled `dist/` updated)
- `npm run build --workspace=apps/dfarm-dairy-admin`: **PASSED** (0 errors; built in 3.06s)
- `npm run lint --workspace=apps/dfarm-dairy-admin`: **PASSED** (0 errors, 93 pre-existing warnings)
- `npm run lint --workspace=services/backend`: **FAILED due to 4 pre-existing errors in unrelated files** (`MobileOfflineSyncService.ts`, `ReportSpreadsheetExporter.ts`, `DeviceCalibrationSecretVault.ts`). **0 errors and 0 warnings** in `VisionOcrProvider.ts` and `OcrExtractionJobService.ts`.

## 14. Remaining Blockers
1. `Test-DFarm-Gemini-ImageAPI(1).ps1` was not present in the workspace checkout, so live side-by-side testing against the exact script and user API key could not be executed automatically.
2. One pre-existing uncommitted-diff selector mismatch remains in `apps/dfarm-dairy-admin/src/test/ocr-network-and-upload.test.tsx` (`selects[1]` vs `selects[2]`).
3. Three unrelated backend files have pre-existing ESLint errors.

## 15. Live Render Verification Status & Manual Procedure
- **Status:** **NOT YET VERIFIED LIVE** (awaiting deployment authorization and server-side secret configuration).
- **Safe manual verification steps after deploying this commit to Render:**
  1. In Render Dashboard → `dfarm-backend` → Environment, configure the chosen provider (`GOOGLE_GEMINI` recommended for Google AI Studio, using `VISION_OCR_BASE_URL=https://generativelanguage.googleapis.com/v1beta`, `VISION_OCR_MODEL_ID=gemini-helium`, `VISION_OCR_MAX_TOKENS=32768`, `VISION_OCR_MAX_RETRIES=2`, and your secret `VISION_OCR_API_KEY` stored only in Render secrets).
  2. Redeploy `dfarm-backend` and verify `/health/live` is healthy and running the intended commit.
  3. Open Dairy Admin → Rate Chart Management → `C. Vision OCR Import`, select `COW`, center `Shivshakti Milk's Main Center`, and upload `WhatsApp Image 2026-12-04 at 8.47.08 PM.jpeg`.
  4. Confirm progress shows `PROVIDER_REQUEST` (and `RETRYING` with `Attempt 2 / 3` if the provider returns a transient `503`), extracted rows remain `COW` with accurate axes/rates, preview requires manual admin review (`requiresAdminReview = true`, `autoPublished = false`), and retry/duration diagnostics are accurate.
  5. Run a second OCR request (or click `Retry OCR Extraction` if retries exhaust) and confirm original file/category/center remain preserved.
  6. If Google still returns HTTP `503` across all 3 attempts, inspect the sanitized `Upstream code`, `Detail`, and `Retry-After` shown in the UI diagnostic panel and Render backend logs.
