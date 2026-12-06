# DFarm — BazaarLink Free-Tier Vision OCR Migration Report

**Target Base Commit:** `e2bca34b85121204443b421504fd9354801c7602`  
**Overall Migration Status:** `PARTIALLY_FIXED` (`FIXED_AND_TESTED` for code, PDF rendering, and mocked/integration suites; `FREE_TIER_RUNTIME_UNVERIFIED` pending owner-supplied `sk-bl-...` key and quota confirmation for the single live smoke test).

| Area | Status | Notes |
|---|---|---|
| BazaarLink Provider Config & Cost-Safety Guards | `FIXED_AND_TESTED` | `OPENAI_COMPATIBLE`, `https://api.bazaarlink.ai/v1`, `qwen/qwen3.7-flash`, mandatory `X-Free-Fallback: false`, HTTP 429/402/401 separation, zero retries, key redaction |
| Image OCR (`image/jpeg`, `image/png`, `image/webp`) | `FIXED_AND_TESTED` | Base64 data URI, `image_url`, SSE streaming, strict `response_format: json_schema` |
| Server-Side PDF-to-Image Conversion | `FIXED_AND_TESTED` | Implemented via `pdfjs-dist` + `@napi-rs/canvas`; real multi-page `pdfkit` PDF rendered and tested on Node `v22.20.0` (Render Linux runtime remains to be verified on deploy) |
| Live BazaarLink Free-Tier API Smoke Test | `FREE_TIER_RUNTIME_UNVERIFIED` | Not executed — awaiting owner `VISION_OCR_API_KEY` (`sk-bl-...`) and confirmation of free-tier quota |
| PDF Support Blocked? | Not triggered (`FIXED_AND_TESTED` locally) | `PDF_SUPPORT_BLOCKED` fallback is built-in via `PDF_OCR_NOT_SUPPORTED` (HTTP `501`) if runtime dependencies ever fail to load |

---

## 1. Files Changed

### Created
- `services/backend/src/integrations/vision/PdfPageRenderer.ts` — Safe server-side PDF-to-image renderer (`PdfJsCanvasPageRenderer`, `defaultPdfPageRenderer`, `resolvePdfRenderOptions`).
- `services/backend/tests/bazaarlink-free-ocr-migration.test.mjs` — Regression suite covering all 15 BazaarLink migration and PDF conversion scenarios.
- `DFARM_BAZAARLINK_FREE_OCR_MIGRATION_REPORT.md` — This migration report.

### Modified
- `services/backend/src/integrations/vision/VisionOcrProvider.ts` — Added `isBazaarLinkBaseUrl`, `isBazaarLinkApiKey`, `shouldRenderPdfToImages`, `parseRetryAfterSecondsValue`, `buildUpstream429QuotaExceededError`; fixed `isDirectOpenAiApiKey` to exclude `sk-bl-`; updated `validateVisionOcrConfig` to block `auto` / `auto:free` on BazaarLink and cross-provider key/URL mismatches; updated `OpenAICompatibleVisionClient.extractStructuredTable` to enforce `X-Free-Fallback: false`, support ordered multi-page `imageDataUrls`, block raw PDF `type: 'file'` on BazaarLink, detect `x-bl-free-fallback`, map HTTP/SSE `429` to `VISION_OCR_QUOTA_EXCEEDED` (429) vs `402` to `VISION_OCR_INSUFFICIENT_CREDITS` (502); integrated server-side PDF-to-image conversion with page-aware prompt instructions into `VisionOcrService.extractRateMatrix`.
- `services/backend/src/config/env.ts` — Added optional `VISION_OCR_PDF_MAX_PAGES`, `VISION_OCR_PDF_SCALE`, `VISION_OCR_PDF_MAX_DIMENSION_PX`, `VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES`, `VISION_OCR_PDF_TIMEOUT_MS` to `envSchema`.
- `services/backend/package.json` & `package-lock.json` — Added `pdfjs-dist` (`^6.5.438`) and `@napi-rs/canvas` (`^1.2.1`, including Linux `x64-gnu` and Windows `x64-msvc` optional binaries in `package-lock.json`).
- `.env.example` & `render.yaml` — Updated default Vision OCR config to BazaarLink (`OPENAI_COMPATIBLE`, `https://api.bazaarlink.ai/v1`, `qwen/qwen3.7-flash`).
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx` — Added `VISION_OCR_QUOTA_EXCEEDED` handling alongside `VISION_OCR_INSUFFICIENT_CREDITS` to display `remedy_hint` and `Retry-After` wait guidance without auto-retrying.
- `services/backend/tests/three-critical-bugs-regression.test.mjs` — Updated HTTP 429 assertion to match the dedicated `429` / `VISION_OCR_QUOTA_EXCEEDED` mapping.
- `apps/dfarm-dairy-admin/src/test/ocr-402-error.test.tsx` — Added UI regression test for `VISION_OCR_QUOTA_EXCEEDED` (HTTP 429) display with `Retry-After` and zero retry calls.
- `services/backend/dist/**` — Rebuilt compiled JavaScript and declaration artifacts via `npm run build:backend`.

*(Note: Pre-existing working tree edits from the prior 402 fix in `RateChartManagement.tsx`, `ocr-402-error.test.tsx`, `three-critical-bugs-regression.test.mjs`, and `DFARM_VISION_OCR_402_RUNTIME_DEPLOYMENT_FIX_REPORT.md` were preserved.)*

---

## 2. New Provider Configuration

Server-only environment configuration (`.env.example` and `render.yaml`):

```env
VISION_OCR_PROVIDER=OPENAI_COMPATIBLE
VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1
VISION_OCR_API_KEY=<BazaarLink standard API key, e.g. sk-bl-...>
VISION_OCR_MODEL_ID=qwen/qwen3.7-flash
VISION_OCR_TIMEOUT_MS=120000
```

Optional PDF rendering limits (with built-in safe defaults):
- `VISION_OCR_PDF_MAX_PAGES` (default `8`, clamped `1..20`)
- `VISION_OCR_PDF_SCALE` (default `2.0`, clamped `1.0..3.0`)
- `VISION_OCR_PDF_MAX_DIMENSION_PX` (default `2048`, clamped `512..4096`)
- `VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES` (default `6291456` / 6 MB, clamped `256 KB..12 MB`)
- `VISION_OCR_PDF_TIMEOUT_MS` (default `30000` ms, clamped `1000..120000`)

Credentials are read strictly server-side from `process.env.VISION_OCR_API_KEY`, redacted by `sanitizeUpstreamErrorText`, and never logged or sent to the frontend.

---

## 3. Actual Model Capability Verification

Verified directly against live BazaarLink public catalog and documentation (`GET https://api.bazaarlink.ai/v1/models`, `GET https://api.bazaarlink.ai/v1/models/qwen%2Fqwen3.7-flash`, `https://bazaarlink.ai/en/free`, `https://bazaarlink.ai/en/docs`):

- **Catalog IDs & Free Listing:**
  - `https://bazaarlink.ai/en/free` lists **Qwen3.7 Flash** with canonical model ID `qwen/qwen3.7-flash`, `1,000,000` token context window, and `text, image, video` input modalities.
  - `GET https://api.bazaarlink.ai/v1/models` returns `id: "qwen3.7-flash"` (with alias `"qwen/qwen3.7-flash"`) and `id: "qwen/qwen3.7-flash:free"` (pricing `prompt: "0"`, `completion: "0"`). Per BazaarLink docs, calling the regular ID `qwen/qwen3.7-flash` automatically uses the free quota when within limits; `:free` is an optional alias.
- **Input Modalities:**
  - `architecture.modality`: `"text+image+video->text"`, `input_modalities`: `["text", "image", "video"]`.
  - **Does NOT accept `"file"` / native PDF input**, confirming server-side PDF-to-image rendering is mandatory.
- **Structured Output (`response_format: json_schema`):**
  - BazaarLink `/v1/chat/completions` documentation explicitly documents `response_format: { type: "json_schema", json_schema: { name, strict: true, schema } }`.
  - Note: BazaarLink's public `/v1/models` JSON does not include a `supported_parameters` field. The DFarm rate-chart schema uses only standard JSON Schema keywords (`type`, `additionalProperties: false`, `properties`, `enum`, `items`, `required`), and `VisionOcrService` also strips markdown code fences and enforces strict Zod (`RawOcrPayloadSchema`) validation.
  - Live `qwen/qwen3.7-flash` compliance with `response_format: json_schema` on BazaarLink remains **`FREE_TIER_RUNTIME_UNVERIFIED`** until an owner key is provided.
- **Thinking/Reasoning Behavior:**
  - BazaarLink docs state Qwen3 models default to `enable_thinking: false` on BazaarLink to avoid extra thinking token usage.

---

## 4. Free-Tier & No-Paid-Fallback Verification

- **Mandatory Header:** Every request targeting `*.bazaarlink.ai` sets `X-Free-Fallback: false` in `OpenAICompatibleVisionClient.extractStructuredTable`.
- **No Auto/Paid Fallback Routing:**
  - `validateVisionOcrConfig` rejects `VISION_OCR_MODEL_ID=auto` and `auto:free` on BazaarLink with `503 VISION_OCR_PAID_FALLBACK_BLOCKED`.
  - Requests never include a `models` fallback array and never send OpenRouter-only `provider` / `X-Title` fields to BazaarLink.
  - `resolveVisionOcrConfig` never substitutes or falls back to OpenAI models or `OPENAI_API_KEY` for `OPENAI_COMPATIBLE`.
- **Degraded Header Defense:** If a BazaarLink response unexpectedly carries `x-bl-free-fallback`, `OpenAICompatibleVisionClient` rejects it as `429 VISION_OCR_QUOTA_EXCEEDED` instead of accepting a silently degraded paid call.
- **Error Separation & Zero Retry:**
  - **HTTP 429 (or SSE 429 / `tier_rpm_limit_exceeded`):** Mapped to `429 VISION_OCR_QUOTA_EXCEEDED` with `quotaExhausted: true`, `paidFallbackDisabled: true`, and `retryAfter` / `retryAfterSeconds`. Zero automatic retries on backend or frontend.
  - **HTTP 402 (or SSE 402 / `insufficient_credits` / `spend_limit_exceeded`):** Mapped to `502 VISION_OCR_INSUFFICIENT_CREDITS` with safe billing metadata (`reason`, `limit_source`, `remedy_hint`).
  - **HTTP 401/403:** Mapped to `502 VISION_OCR_PROVIDER_ERROR` with sanitized message and full `sk-bl-...` / Bearer redaction.

---

## 5. PDF Conversion Implementation

Implemented in `services/backend/src/integrations/vision/PdfPageRenderer.ts` (`PdfJsCanvasPageRenderer`):
- **Libraries:** `pdfjs-dist` (`pdfjs-dist/legacy/build/pdf.mjs`, Apache-2.0) + `@napi-rs/canvas` (MIT, prebuilt Skia N-API binaries for `win32-x64-msvc` and `linux-x64-gnu` — zero `node-gyp` compilation or OS `poppler`/`cairo` packages required on Render Node `22.14.0`).
- **Trigger:** Activated whenever `shouldRenderPdfToImages(config)` is true (all `bazaarlink.ai` endpoints, or `OPENAI_COMPATIBLE` with Qwen models). Direct `type: 'file'` PDF submission to BazaarLink is also blocked inside `OpenAICompatibleVisionClient` as defense in depth.
- **Safety & Validation:**
  - Validates non-empty buffer and `%PDF` header (`EMPTY_DOCUMENT`, `INVALID_PDF_HEADER`).
  - Rejects encrypted/password-protected PDFs with `400 PDF_ENCRYPTED_NOT_SUPPORTED`.
  - Rejects corrupted/unreadable/0-page PDFs with `400 INVALID_PDF_DOCUMENT`.
  - Enforces `maxPages` (default `8`) **before** rendering — rejects oversized page counts with `413 PDF_PAGE_LIMIT_EXCEEDED` without silently dropping pages.
  - Enforces bounded resolution (`maxDimensionPx = 2048`, area-clamped), opaque `#ffffff` canvas background (preventing transparent-to-black text inversion), per-page canvas/page cleanup, `timeoutMs = 30000`, and a `6 MB` total rendered image budget (auto-compacting PNG to JPEG q85 if needed, or rejecting with `413 PDF_RENDER_PAYLOAD_TOO_LARGE`).
  - If PDF runtime deps fail to initialize, returns explicit `501 PDF_OCR_NOT_SUPPORTED` without faking success.
- **Page Ordering:** Pages `1..N` are rendered sequentially and attached in exact page order as separate `image_url` parts after a page-aware text prompt (`Page 1 through Page N`, instructing sequential extraction without mixing rows across pages).

---

## 6. Build and Test Results

All builds, linters, and automated test suites ran **after final edits**:

| Check / Suite | Command | Result | Scope / Notes |
|---|---|---|---|
| Backend & Shared Packages Build | `npm run build:backend` | **PASSED** (`tsc` exit 0) | `shared-types`, `shared-validation`, `database`, `services/backend` |
| Dairy Admin Frontend Build | `npm run build --workspace=apps/dfarm-dairy-admin` | **PASSED** (`tsc -b && vite build`, 2559 modules) | Production bundle built cleanly |
| Backend OCR & Regression Tests | `node --test services/backend/tests/bazaarlink-free-ocr-migration.test.mjs services/backend/tests/vision-ocr-provider-auth.test.mjs services/backend/tests/three-critical-bugs-regression.test.mjs services/backend/tests/audit-problems-1-to-4.test.mjs` | **PASSED** (`28/28` tests, `7` suites, `0` failures) | Mocked `fetch` / Express `supertest` + real `pdfkit` multi-page, encrypted, and invalid PDF rendering via `PdfJsCanvasPageRenderer` |
| Frontend Vitest Suites | `npx --workspace=apps/dfarm-dairy-admin vitest run src/test/ocr-402-error.test.tsx src/test/audit-problems-1-to-4-ui.test.tsx` | **PASSED** (`8/8` tests, `2` files) | HTTP 402, HTTP 429 quota display, Draft-only guarantee, Manual & Auto chart builder UI |
| Backend ESLint | `npx --workspace=services/backend eslint src/integrations/vision/VisionOcrProvider.ts src/integrations/vision/PdfPageRenderer.ts src/config/env.ts` | **PASSED** (0 errors) | Modified backend source files |
| Frontend oxlint | `npx --workspace=apps/dfarm-dairy-admin oxlint src/pages/rate-charts/RateChartManagement.tsx src/test/ocr-402-error.test.tsx` | **PASSED** (0 errors, 3 pre-existing warnings) | Modified frontend files |

---

## 7. Real API Test Status

- **Status:** `FREE_TIER_RUNTIME_UNVERIFIED`
- **Reason:** No BazaarLink `VISION_OCR_API_KEY` (`sk-bl-...`) was present in the environment, and per instructions a single real OCR smoke test is deferred until the owner supplies a valid BazaarLink API key and confirms the current free-tier quota on `qwen/qwen3.7-flash`. No paid calls or external deployments were executed.

---

## 8. Remaining Limitations

1. **Live BazaarLink Runtime Unverified (`FREE_TIER_RUNTIME_UNVERIFIED`):** End-to-end execution of `POST https://api.bazaarlink.ai/v1/chat/completions` with `model: "qwen/qwen3.7-flash"`, `X-Free-Fallback: false`, `stream: true`, `response_format: json_schema`, and multi-page `image_url` payloads needs one owner-approved smoke test with a valid `sk-bl-...` key.
2. **BazaarLink Free-Tier Daily Weighted Units:** BazaarLink enforces shared free limits (`10 RPM` / `60 weighted units/day` without credit; `20 RPM` / `120 weighted units/day` with credit; max `2` concurrent free requests; weighted unit deduction scales with prompt context length, including image tokens). Multi-page high-resolution PDFs consume more units than single cropped images.
3. **PDF Page & Payload Caps:** PDFs are capped at `8` pages (`VISION_OCR_PDF_MAX_PAGES`) and `6 MB` total rendered image bytes (`VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES`) so requests stay under BazaarLink's `10 MB` payload limit and Render Free's memory bounds. Larger PDFs must be split or uploaded as individual images.
4. **Render Linux Runtime Verification:** `@napi-rs/canvas-linux-x64-gnu` (`1.2.1`) and `pdfjs-dist` (`6.5.438`, Node `>=22.13.0`) are locked in `package-lock.json` and compatible with Render's `NODE_VERSION: 22.14.0`, but native Skia loading on Render's container will be confirmed on first Render deploy.
5. **DFarm Workflow Preserved:** Manual rate chart entry, existing chart selection, FAT/SNF/Degree schema, confidence scoring, missing-cell warnings, editable extracted cells, Draft creation, Checker approval, and explicit Publish remain unchanged; OCR never auto-publishes.
