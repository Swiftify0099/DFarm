# DFarm Vision OCR Explicit Environment Configuration Report

## Summary

- **Repository:** `Swiftify0099/DFarm`
- **Starting HEAD:** `9708567628b78768ca3175fa30ea081c427ba117`
- **Current branch (working tree preserved):** `fix/category-aware-milk-measurement-parity` (did not checkout, reset, clean, commit, push, merge, or deploy)
- **Objective:** Remove all hardcoded Vision OCR provider defaults that silently select `OPENAI`, `OPENAI_COMPATIBLE`, or BazaarLink, and require explicit configuration (with Google AI Studio Gemini native API as the explicitly configured production provider).
- **Pre-existing uncommitted changes preserved:** Existing working-tree edits in `apps/dfarm-customer-app/*`, `apps/dfarm-dairy-admin/*`, `services/backend/src/config/env.ts`, `services/backend/src/application/services/OcrExtractionJobService.ts`, and uncommitted Gemini fallback/thinking-level logic in `services/backend/src/integrations/vision/VisionOcrProvider.ts` and `services/backend/tests/vision-ocr-503-retry-and-gemini.test.mjs` were left intact.

---

## Changed Files

1. [`render.yaml`](render.yaml)
   - Replaced the entire `dfarm-backend` Vision OCR environment block with the exact 13 explicitly user-managed `sync: false` entries:
     - `VISION_OCR_PROVIDER`
     - `VISION_OCR_BASE_URL`
     - `VISION_OCR_API_KEY`
     - `VISION_OCR_MODEL_ID`
     - `VISION_OCR_TIMEOUT_MS`
     - `VISION_OCR_MAX_TOKENS`
     - `VISION_OCR_MAX_RETRIES`
     - `VISION_OCR_MAX_FILE_BYTES`
     - `VISION_OCR_PDF_MAX_PAGES`
     - `VISION_OCR_PDF_SCALE`
     - `VISION_OCR_PDF_MAX_DIMENSION_PX`
     - `VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES`
     - `VISION_OCR_PDF_TIMEOUT_MS`
   - Removed hardcoded `OPENAI_COMPATIBLE`, `https://api.bazaarlink.ai/v1`, `qwen/qwen3.7-flash`, `120000`, and `2`/`3` values and old override comments.
   - Left all other environment variables, health checks, build/start commands, plan, region, and deployment settings untouched.

2. [`services/backend/src/integrations/vision/VisionOcrProvider.ts`](services/backend/src/integrations/vision/VisionOcrProvider.ts)
   - **Removed silent `OPENAI` fallback in `resolveVisionOcrConfig()`:** Missing, empty, whitespace-only, or unsupported `VISION_OCR_PROVIDER` now throws HTTP `503` with code `VISION_OCR_CONFIGURATION_REQUIRED` (and sanitizes invalid provider text so secrets never leak).
   - **Removed credential cross-provider fallbacks:** `resolveVisionOcrConfig()` reads `VISION_OCR_API_KEY` exclusively (or explicit `overrides.apiKey`) and never falls back to `OPENAI_API_KEY` or `GEMINI_API_KEY`.
   - **Enforced explicit `GOOGLE_GEMINI` requirements:** When `VISION_OCR_PROVIDER=GOOGLE_GEMINI`, removed the implicit `https://generativelanguage.googleapis.com/v1beta` base URL default and required all three of `VISION_OCR_BASE_URL`, `VISION_OCR_API_KEY`, and `VISION_OCR_MODEL_ID` (rejecting empty/whitespace values and bare `'models/'`) with `503 VISION_OCR_CONFIGURATION_REQUIRED` in both `resolveVisionOcrConfig()` and `validateVisionOcrConfig()`.
   - **Strict native Google base URL validation:** Added `isExactGoogleGeminiNativeBaseUrl()` enforcing `https://generativelanguage.googleapis.com/v1beta` (optional trailing slash stripped), rejecting `http://`, custom ports, embedded userinfo, query strings, fragments, `/v1`, `/v1beta/openai`, and third-party hosts with `VISION_OCR_PROVIDER_MISMATCH`.
   - **Preserved Google native endpoint and auth:** `/models/{MODEL_ID}:generateContent` and `x-goog-api-key` header are unchanged; no automatic switching from `GOOGLE_GEMINI` to BazaarLink or any other provider occurs.
   - **Validated tuning env vars while retaining documented safety bounds:** Added `parseValidatedBoundedNumber()` for `VISION_OCR_TIMEOUT_MS` (`> 0`, default `120000`), `VISION_OCR_MAX_TOKENS` (`> 0`, integer, clamped to `[1024..65536]`, default `16384`), `VISION_OCR_MAX_FILE_BYTES` (`> 0`, integer, default `10485760`), and `VISION_OCR_MAX_RETRIES` (`>= 0`, integer, clamped to `[0..3]`, default `2`). Non-empty invalid values fail with `503 VISION_OCR_CONFIGURATION_REQUIRED`.
   - **Secret-safe error sanitization:** Added `sanitizeSafeBaseUrlForError()` and sanitized `provider` / `modelId` / `apiBaseUrl` fields inside configuration and mismatch errors.
   - **Removed dormant constructor default:** Updated `OpenAICompatibleVisionClient` constructor to require an explicit `provider` argument (removing `= 'OPENAI'`; all existing call sites already passed `provider`).

3. [`.env.example`](.env.example)
   - Removed active BazaarLink defaults (`VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`, `VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1`, `VISION_OCR_MODEL_ID=qwen/qwen3.7-flash`, and active numeric values).
   - Provided clearly labeled empty placeholders (zero real keys or fake active credentials) for all 13 Render-blueprint OCR variables plus the 2 pre-existing uncommitted optional Gemini tuning variables in `services/backend/src/config/env.ts` (`VISION_OCR_FALLBACK_MODELS` and `VISION_OCR_THINKING_LEVEL` — 15 total `VISION_OCR_*` env vars in the working tree).

4. [`services/backend/tests/vision-ocr-explicit-env-config.test.mjs`](services/backend/tests/vision-ocr-explicit-env-config.test.mjs) (new)
   - Covers all 9 required regression cases:
     1. Missing, empty, whitespace, or unsupported provider throws `503 VISION_OCR_CONFIGURATION_REQUIRED`.
     2. Missing Google API key fails before any network request (`fetch` calls = `0`).
     3. Missing Google base URL fails before any network request (`fetch` calls = `0`).
     4. Missing Google model ID (including whitespace and `'models/'`) fails before any network request (`fetch` calls = `0`).
     5. Valid `GOOGLE_GEMINI` config resolves, validates exact `https://generativelanguage.googleapis.com/v1beta`, uses `/models/{MODEL_ID}:generateContent` + `x-goog-api-key`, rejects non-exact URLs, validates invalid tuning values, and enforces safety bounds.
     6. Google credentials never fall back to `GEMINI_API_KEY`, `OPENAI_API_KEY`, BazaarLink, OpenAI, or OpenRouter (including persistent HTTP 503 staying strictly on `generativelanguage.googleapis.com`).
     7. Zero implicit `OPENAI`/`BazaarLink` selection in code, `render.yaml`, `.env.example`, or `POST /api/v1/rate-charts/ocr-jobs`.
     8. Existing explicit provider configs (`OPENAI`, `OPENAI_COMPATIBLE` for OpenRouter/BazaarLink, `QWEN_VL`) still resolve and validate only when explicitly selected (and `OPENAI` never falls back to `OPENAI_API_KEY`).
     9. Secrets never appear in configuration errors, URL mismatch errors (including `?key=` and `user:pass@`), or upstream 401/503 error payloads.

5. Existing tests updated for the new explicit-configuration contract:
   - [`services/backend/tests/vision-ocr-provider-auth.test.mjs`](services/backend/tests/vision-ocr-provider-auth.test.mjs) — updated missing-provider assertions (unit and route) to expect `VISION_OCR_CONFIGURATION_REQUIRED`, kept explicit `OPENAI` mismatch coverage, updated unsupported provider (`OPENROUTER`) assertion to `VISION_OCR_CONFIGURATION_REQUIRED`, updated default `timeoutMs` test to supply an explicit provider, and included `GEMINI_API_KEY` in `withEnv` cleanup.
   - [`services/backend/tests/vision-ocr-503-retry-and-gemini.test.mjs`](services/backend/tests/vision-ocr-503-retry-and-gemini.test.mjs) — asserted deleting `VISION_OCR_BASE_URL` for `GOOGLE_GEMINI` fails with `VISION_OCR_CONFIGURATION_REQUIRED`, then set it explicitly to `GEMINI_API_BASE`.
   - [`services/backend/tests/ocr-jobs-recovery.test.mjs`](services/backend/tests/ocr-jobs-recovery.test.mjs) — asserted empty-env `resolveVisionOcrConfig()` fails with `VISION_OCR_CONFIGURATION_REQUIRED`, then passed explicit `GOOGLE_GEMINI` config to test default `timeoutMs === 120000`.

6. Build outputs updated by `npm run build --workspace=services/backend`:
   - `services/backend/dist/integrations/vision/VisionOcrProvider.{js,d.ts,js.map,d.ts.map}` (alongside previously dirty `dist` files for `OcrExtractionJobService` and `env`).

---

## Verification Results

### Build

- Command: `npm run build --workspace=services/backend` (`tsc`)
- Result: **PASS** (exit code `0`)

### Backend OCR Tests

1. Combined run (`vision-ocr-explicit-env-config`, `vision-ocr-provider-auth`, `vision-ocr-503-retry-and-gemini`, `bazaarlink-free-ocr-migration`, `ocr-jobs-recovery`, `master-measurement-ocr-shift-regression`, `three-critical-bugs-regression`):
   - `bazaarlink-free-ocr-migration.test.mjs`: **7/7 PASS**
   - `master-measurement-ocr-shift-regression.test.mjs`: **5/5 PASS**
   - `ocr-jobs-recovery.test.mjs`: **6/6 PASS**
   - `vision-ocr-503-retry-and-gemini.test.mjs`: **11/11 PASS**
   - `vision-ocr-provider-auth.test.mjs`: **10/10 PASS**
   - `three-critical-bugs-regression.test.mjs`: **7/8 PASS, 0 failed, 1 cancelled** — `Phase 3` test 2 (`enforces file/MIME/PDF/size/status validations`) hit `ERR_TEST_FAILURE: Promise resolution is still pending but the event loop has already resolved` when retrying HTTP `500` because of a **pre-existing** `timer.unref?.()` call inside `sleepWithAbort()` (present at HEAD `97085676`). Suites that keep an HTTP server open (`ocr-jobs-recovery`, `vision-ocr-503-retry-and-gemini`) are unaffected.
   - `vision-ocr-explicit-env-config.test.mjs` (first run): **5/5 executed passed**, test 6 cancelled by the same pre-existing `timer.unref?.()` when `retryBaseDelayMs: 5` ran with no active HTTP server.
2. Targeted re-run after changing `retryBaseDelayMs: 5` → `0` in `vision-ocr-explicit-env-config.test.mjs` test 6 (`node --test services/backend/tests/vision-ocr-explicit-env-config.test.mjs`):
   - **9/9 PASS, 0 failed, 0 cancelled** (exit code `0`, `duration_ms: 12491.2743`).

---

## Preserved Application Functionality

No changes were made to:

- `/rate-charts/ocr-jobs` API shape or handlers
- SSE and polling routes
- OCR job idempotency
- PDF/image preprocessing (`PdfPageRenderer.ts` untouched)
- Matrix extraction, FAT/SNF/DEGREE mapping, COW/BUFFALO detection
- Manual review workflow (Draft-only)
- OCR cancellation
- Category-aware pricing logic

---

## Notes & Follow-Ups

1. **Out-of-scope file left untouched:** `render.staging.yaml.example` (lines 85–92) still contains BazaarLink example values (`OPENAI_COMPATIBLE`, `https://api.bazaarlink.ai/v1`, `qwen/qwen3.7-flash`). It was not modified because only `render.yaml` (`dfarm-backend`) was requested.
2. **Pre-existing `VISION_OCR_*` variable count note:** The `render.yaml` block contains the exact 13 keys specified in section 1 (`VISION_OCR_PROVIDER`, `VISION_OCR_BASE_URL`, `VISION_OCR_API_KEY`, `VISION_OCR_MODEL_ID`, `VISION_OCR_TIMEOUT_MS`, `VISION_OCR_MAX_TOKENS`, `VISION_OCR_MAX_RETRIES`, `VISION_OCR_MAX_FILE_BYTES`, `VISION_OCR_PDF_MAX_PAGES`, `VISION_OCR_PDF_SCALE`, `VISION_OCR_PDF_MAX_DIMENSION_PX`, `VISION_OCR_PDF_MAX_TOTAL_IMAGE_BYTES`, `VISION_OCR_PDF_TIMEOUT_MS`). `.env.example` includes empty placeholders for all 13 of those plus the 2 pre-existing uncommitted optional Gemini variables present in `services/backend/src/config/env.ts` (`VISION_OCR_FALLBACK_MODELS`, `VISION_OCR_THINKING_LEVEL`). If you intend to manage those 2 variables via Render Blueprint as well, add them with `sync: false`.
3. **Pre-existing `sleepWithAbort` `timer.unref?.()`:** At HEAD `97085676`, `sleepWithAbort()` in `VisionOcrProvider.ts` calls `timer.unref?.()`, which allows Node to terminate the event loop prematurely during retry backoff if no other ref'd handle exists (seen in `three-critical-bugs-regression.test.mjs` Phase 3 test 2 on HTTP 500 retry). It was left unchanged to keep retry/cancellation behavior untouched.
