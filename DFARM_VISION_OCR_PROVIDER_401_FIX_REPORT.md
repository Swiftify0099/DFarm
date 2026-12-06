# DFARM — Vision OCR Provider HTTP 401 Root-Cause Fix & Verification Report

**Date:** 2026-12-06  
**Repository:** `Swiftify0099/DFarm` (`dfarm_customer_app_init`)  
**Scope:** Root-cause investigation and fix for `VISION_OCR_PROVIDER_ERROR` (HTTP 401) in Vision OCR rate chart extraction. No secrets hardcoded, no production secrets modified, no git push or deployment executed.

---

## 1. Root Cause Analysis

### Observed Failure
- `POST /api/v1/rate-charts/ocr-extract` failed with `VISION_OCR_PROVIDER_ERROR` after OpenAI's API rejected an API key beginning with `sk-or-v1` (an OpenRouter credential) with HTTP 401.

### Code & Environment Verification Findings
1. **Local & Blueprint Environment Check**:
   - Local `.env`, `services/backend/.env`, and the current shell environment contain no `VISION_OCR_*`, `OPENAI_API_KEY`, or `OPENROUTER_*` variables.
   - No local backend process is listening on ports `4000` or `10000`; `apps/dfarm-dairy-admin/vite.config.ts` proxies `/api` to `https://dfarm-backend.onrender.com/`.
   - `render.yaml` previously omitted all `VISION_OCR_*` variables, and `services/backend/src/config/env.ts` did not declare `VISION_OCR_*` variables.
   - Render Dashboard secret environment variables on the hosted backend are external to the local workspace; however, the observed upstream HTTP 401 response (`OpenAI API rejected a key beginning with sk-or-v1`) confirms the running Render backend resolved `provider = 'OPENAI'` and `apiBaseUrl = 'https://api.openai.com/v1'` while holding an OpenRouter `sk-or-v1-*` key.

2. **Four Contributing Defects in `services/backend/src/integrations/vision/VisionOcrProvider.ts`**:
   - **Silent Provider Fallback**: `resolveVisionOcrConfig()` defaulted `VISION_OCR_PROVIDER` to `'OPENAI'` (`https://api.openai.com/v1`) and silently coerced unrecognized `VISION_OCR_PROVIDER` values (such as `'OPENROUTER'`) to `'OPENAI'`.
   - **Silent Default Model for `OPENAI_COMPATIBLE`**: `resolveVisionOcrConfig()` defaulted `modelId` to `'gpt-4.1-mini'` for `OPENAI_COMPATIBLE` instead of requiring an explicit provider-qualified model ID (such as `openai/gpt-4.1-mini` for OpenRouter).
   - **Missing Provider / Base URL / Key Mismatch Validation**:
     - `OpenAICompatibleVisionClient.extractStructuredTable()` only required `config.apiKey` when `config.provider === 'OPENAI'`, allowing `OPENAI_COMPATIBLE` with a missing key to send unauthenticated requests upstream.
     - No check prevented an OpenRouter credential (`sk-or-*`) from being sent to `https://api.openai.com/v1` (or `OPENAI` provider), nor prevented an OpenAI key (`sk-*`) from being sent to `openrouter.ai`, nor detected provider vs base URL mismatches.
   - **Un-sanitized Upstream Error Propagation (Credential Leakage)**:
     - On `!resp.ok`, `OpenAICompatibleVisionClient` threw `AppError(..., 'VISION_OCR_PROVIDER_ERROR')` containing `errText.slice(0, 300)` from the upstream HTTP error body. Because `cleanErrorHandler` forwards `AppError.message` to HTTP clients, OpenAI's raw 401 error body (which echoes the rejected key prefix/fragment) was returned directly to the frontend.

---

## 2. Changes Implemented

### A. `services/backend/src/integrations/vision/VisionOcrProvider.ts`
- **Explicit Provider Validation (No Silent Switching)**:
  - `resolveVisionOcrConfig()` continues to default to `'OPENAI'` only when `VISION_OCR_PROVIDER` is unset/empty, and throws `503 VISION_OCR_INVALID_PROVIDER` if an unsupported non-empty provider value is configured instead of silently falling back to `'OPENAI'`.
  - `OPENAI_COMPATIBLE` no longer silently defaults `modelId` to `'gpt-4.1-mini'`, and `overrides` uses strict `!== undefined` checks so empty override strings cannot silently fall back to process env values.
- **Strict Provider, Base URL, Model & Key Validation (`validateVisionOcrConfig`)**:
  - Exported `validateVisionOcrConfig()` and invoked it in both `VisionOcrService.extractRateMatrix()` and `OpenAICompatibleVisionClient.extractStructuredTable()` before any network request.
  - Enforces valid `http:`/`https:` `VISION_OCR_BASE_URL`:
    - `OPENAI` must target `api.openai.com` (rejects non-OpenAI URLs such as `openrouter.ai` with `503 VISION_OCR_PROVIDER_MISMATCH`).
    - `OPENAI_COMPATIBLE` requires explicit `VISION_OCR_BASE_URL` and explicit `VISION_OCR_MODEL_ID` (rejects `api.openai.com` with `503 VISION_OCR_PROVIDER_MISMATCH`).
    - `QWEN_VL` requires explicit `VISION_OCR_BASE_URL` and cannot target `api.openai.com` or `openrouter.ai`.
    - OpenRouter URLs (`openrouter.ai`) require a provider-qualified `VISION_OCR_MODEL_ID` containing `/` (e.g. `openai/gpt-4.1-mini`).
  - Requires `VISION_OCR_API_KEY` for both `OPENAI` and `OPENAI_COMPATIBLE` (`503 VISION_OCR_CREDENTIALS_MISSING`).
  - **Blocks Credential/Endpoint Mismatches Without Key Leakage**:
    - Never sends `sk-or-*` OpenRouter credentials to `api.openai.com` or `OPENAI` / `QWEN_VL` providers (`503 VISION_OCR_PROVIDER_MISMATCH`, zero upstream HTTP calls, zero key fragments in errors).
    - Never sends `sk-(?!or-)*` OpenAI credentials to `openrouter.ai` (`503 VISION_OCR_PROVIDER_MISMATCH`).
- **OpenRouter Structured Output Routing**:
  - When targeting `openrouter.ai`, sets `X-Title: DFarm Smart Dairy` and `provider: { require_parameters: true }` in the `/chat/completions` request so OpenRouter only routes to providers supporting strict `json_schema` structured outputs and vision/file payloads.
- **Upstream HTTP Error Sanitization**:
  - Added `buildSafeUpstreamHttpErrorMessage(status)` and `sanitizeUpstreamErrorText(rawText)`.
  - Upstream HTTP errors (`!resp.ok`) consume the response body without forwarding any upstream error text, API key fragments, headers, or sensitive response details to `AppError.message` or the frontend.
  - Upstream `401`/`403`/`5xx` map to backend HTTP `502` (`VISION_OCR_PROVIDER_ERROR`) rather than `401` so Dairy Admin does not misinterpret upstream OCR auth failures as expired DFarm user sessions.
  - Network error messages also pass through `sanitizeUpstreamErrorText()` to redact `Bearer` tokens, `sk-`/`pk-`/`rk-`/`or-` keys, credential fields, and URL userinfo.
- **Timeout & SSE Streaming Hardening (`VISION_OCR_TIMEOUT` Fix)**:
  - Raised default `VISION_OCR_TIMEOUT_MS` from `45000` (45s) to `120000` (120s), giving dense multi-row rate chart images/PDFs adequate completion time.
  - Enabled `stream: true` on `/chat/completions` and added `readSseCompletionStream()` (handling `text/event-stream` SSE deltas, `: OPENROUTER PROCESSING` keepalive lines, mid-stream SSE error sanitization, and `AbortSignal` cancellation) while retaining full JSON fallback compatibility.
  - Added prompt guidance to keep `rawText: null` for clearly readable numeric cells (populating `rawText` only on ambiguous/smudged/unreadable cells), reducing output token volume and generation latency.

### B. Render Blueprint & Environment Configuration
- `render.yaml`: Added Vision OCR environment variables for `dfarm-backend`:
  - `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`
  - `VISION_OCR_BASE_URL=https://openrouter.ai/api/v1`
  - `VISION_OCR_API_KEY` (`sync: false` — sourced from Render secret environment)
  - `VISION_OCR_MODEL_ID=openai/gpt-4.1-mini`
  - `VISION_OCR_TIMEOUT_MS=120000`
- `.env.example`: Documented `VISION_OCR_PROVIDER`, `VISION_OCR_BASE_URL`, `VISION_OCR_API_KEY` (empty placeholder), `VISION_OCR_MODEL_ID`, and `VISION_OCR_TIMEOUT_MS`.
- `services/backend/src/config/env.ts`: Added optional typed schema entries for `VISION_OCR_PROVIDER`, `VISION_OCR_BASE_URL`, `VISION_OCR_API_KEY`, `VISION_OCR_MODEL_ID`, `VISION_OCR_TIMEOUT_MS`, and `VISION_OCR_MAX_FILE_BYTES`.

### C. Automated Tests Added
- `services/backend/tests/vision-ocr-provider-auth.test.mjs` (9 tests) covering:
  1. `OPENAI` provider configuration resolution and validation.
  2. `OPENAI_COMPATIBLE` configuration with OpenRouter base URL (`https://openrouter.ai/api/v1`) and isolation from `OPENAI_API_KEY` / `gpt-4.1-mini` fallbacks.
  3. Missing API key, missing base URL, and missing model ID rejection (`503`) with zero `fetch` calls.
  4. Provider/base URL/key/model mismatch rejection (`503`) — verifying OpenRouter keys are never sent to `api.openai.com`, OpenAI keys are never sent to `openrouter.ai`, unsupported providers (`OPENROUTER`) are not silently switched, and unqualified OpenRouter model IDs are not silently rewritten.
  5. HTTP 401 upstream error body sanitization and `sanitizeUpstreamErrorText()` credential redaction.
  6. Successful structured OCR JSON parsing over OpenRouter `OPENAI_COMPATIBLE` transport (including `provider: { require_parameters: true }` and markdown-fenced JSON).
  7. End-to-end Express route `POST /api/v1/rate-charts/ocr-extract` verification (mismatch blocking, sanitized HTTP 401 handling -> HTTP 502 `VISION_OCR_PROVIDER_ERROR` with no secret leakage, and successful preview extraction with `requiresAdminReview: true` and `autoPublished: false`).
  8. Default `120000ms` timeout, `stream: true` request payload, and OpenRouter SSE `text/event-stream` (`: OPENROUTER PROCESSING` keepalives + split delta chunks) parsing.
  9. Mid-stream SSE error sanitization and `AbortError` -> `504 VISION_OCR_TIMEOUT` mapping.

---

## 3. Files Changed

- `services/backend/src/integrations/vision/VisionOcrProvider.ts`
- `services/backend/src/config/env.ts` (and compiled `services/backend/dist/*` outputs)
- `render.yaml`
- `.env.example`
- `services/backend/tests/vision-ocr-provider-auth.test.mjs` *(new)*
- `DFARM_VISION_OCR_PROVIDER_401_FIX_REPORT.md` *(new)*

*(Pre-existing working-tree changes in `dairies.routes.ts`, `postgres-error.ts`, `DairyLocationsPage.tsx`, `DatabaseErrorBanner.tsx`, `dairy-directory-schema-42703.test.mjs`, and `DFARM_CENTRAL_DATABASE_SCHEMA_42703_FIX_REPORT.md` were left untouched. Unrelated authentication, database, and financial workflows were not modified.)*

---

## 4. Build & Test Verification Results

Executed after final code edits:

1. **Backend Build**:
   - Command: `npm run build:backend`
   - Result: Exit code `0` (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`).

2. **Backend Automated Test Suites**:
   - Command: `node --test --test-concurrency=1 services/backend/tests/vision-ocr-provider-auth.test.mjs services/backend/tests/audit-problems-1-to-4.test.mjs services/backend/tests/root-cause-fixes-regression.test.mjs`
   - Result: **3/3 suites passed, 20/20 tests passed, 0 failed, 0 skipped**:
     - `DFarm Deep Audit Problem Areas 1-4`: `5/5` passed (includes existing rate chart manual entry, draft/publish governance, and `OPENAI` / `QWEN_VL` OCR tests)
     - `Root-Cause Regression Suite: Problems 1-4 & Metrics HTTP 429`: `6/6` passed
     - `DFarm Vision OCR Provider Authentication, Config Validation & Error Sanitization`: `9/9` passed
   - Note: HTTP transport to OpenRouter/OpenAI in tests uses mocked `fetch`; live end-to-end extraction against `openrouter.ai` requires deploying with the Render environment settings below.

---

## 5. Required Render Environment Changes

In **Render Dashboard -> `dfarm-backend` -> Environment**, set / verify:

| Variable | Required Value | Notes |
|---|---|---|
| `VISION_OCR_PROVIDER` | `OPENAI_COMPATIBLE` | Must be explicitly `OPENAI_COMPATIBLE` (do not leave unset or set to `OPENAI`). |
| `VISION_OCR_BASE_URL` | `https://openrouter.ai/api/v1` | OpenRouter OpenAI-compatible API base URL. |
| `VISION_OCR_API_KEY` | `<OpenRouter secret key from Render Secret Environment>` | Set in Render secrets only (starts with `sk-or-v1-...`). Never commit to Git. |
| `VISION_OCR_MODEL_ID` | `openai/gpt-4.1-mini` | Verified OpenRouter vision model supporting `image_url`, `file` (PDF), and strict `json_schema` structured outputs (alternative verified option: `google/gemini-2.5-flash`). |
| `VISION_OCR_TIMEOUT_MS` | `120000` | Gives dense rate chart images/PDFs 120s instead of aborting at 45s (ensure no manual `45000` override remains in Render Dashboard). |

*(If `OPENAI_API_KEY` was previously set in Render solely for Vision OCR with an OpenRouter key, remove it or replace `VISION_OCR_API_KEY` cleanly to avoid confusion.)*
