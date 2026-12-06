# DFarm Vision OCR — Root Cause Fix Report (`VISION_OCR_SCHEMA_MISMATCH`)

## 1. Git Branch and Exact Base Commit

- **Repository**: `Swiftify0099/DFarm`
- **Active Fix Branch**: `fix/vision-ocr-schema-mismatch`
- **Previous Working Branch**: `fix/deep-audit-problems-1-to-4` (clean at inspection time)
- **Exact Base Commit (`HEAD` & `origin/main`)**: `9c2bdee0de30a6f90725c649df4f68f3d0acda6a` (`feat: migrate Vision OCR provider to BazaarLink free-tier Qwen3.7 Flash and add server-side PDF-to-image rendering`)

## 2. Root Cause Confirmed from Source

In `services/backend/src/integrations/vision/VisionOcrProvider.ts` (`VisionOcrService.extractRateMatrix`):

- `OpenAICompatibleVisionClient.extractStructuredTable` sends `response_format.type = "json_schema"` with `strict: true` and root `schema.type = "object"`.
- `VisionOcrService.extractRateMatrix` strips optional Markdown fences from `providerResp.rawContent` and calls `JSON.parse(cleanedJsonText)`.
- Previously, the parsed JSON value was passed directly to `RawOcrPayloadSchema.safeParse(parsedRaw)` without normalizing a singleton top-level array wrapper.
- Because `RawOcrPayloadSchema` is a `z.object(...)` schema, whenever the upstream model (`qwen/qwen3.7-flash` on BazaarLink) returned valid JSON wrapped in a top-level one-element array (`[{ ... }]`), Zod rejected the root array with `"Invalid input: expected object, received array"`, causing `VISION_OCR_SCHEMA_MISMATCH` (HTTP `502`).

## 3. Actual Request Flow Verification

Verified directly across frontend, API client, route, validation, and provider transport:

1. `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx` (`handleOcrFileUpload`) reads the uploaded file via `FileReader.readAsDataURL(file)` as a Base64 data URI and passes `fileBase64`, `mimeType`, `fileName`, `milkCategory: ocrMilkCategory`, and `targetAxesMode`.
2. `apps/dfarm-dairy-admin/src/api/index.ts` (`api.rateCharts.extractOcr`) submits `POST /rate-charts/ocr-extract`.
3. `services/backend/src/presentation/routes/rate-charts.routes.ts` (`POST /api/v1/rate-charts/ocr-extract`) maps `milkCategory === 'BUFFALO' ? 'BUFFALO' : 'COW'` to `milkCategoryHint`, accepts `'FAT_ONLY' | 'FAT_SNF' | 'FAT_SNF_DEGREE'` for `targetAxesMode`, and passes them to `visionOcrService.extractRateMatrix(...)`.
4. `VisionOcrService.validateDocumentInput()` strips the `data:<mime>;base64,` prefix, validates the Base64 payload and size bounds, normalizes `image/jpg` to `image/jpeg`, and constructs `documentDataUrl`.
5. `OpenAICompatibleVisionClient.extractStructuredTable()` sends non-PDF JPEG images to the provider using `{ type: 'image_url', image_url: { url: documentDataUrl, detail: 'high' } }`.
6. No request field contracts were modified; `COW` and `FAT_ONLY` remain unchanged end-to-end.

## 4. Exact Response Shape That Caused the Failure

Valid JSON wrapped in a one-element top-level array containing the rate-chart payload object:

```json
[
  {
    "milkCategory": "COW",
    "axesMode": "FAT_ONLY",
    "warnings": [],
    "rows": [
      {
        "fat": 3.5,
        "snf": null,
        "degree": null,
        "ratePerLiter": 41.5,
        "confidence": 0.95,
        "rawText": null
      }
    ]
  }
]
```

## 5. Files Changed

- `services/backend/src/integrations/vision/VisionOcrProvider.ts`
- `services/backend/dist/integrations/vision/VisionOcrProvider.js` (compiled output)
- `services/backend/dist/integrations/vision/VisionOcrProvider.js.map` (compiled sourcemap)
- `services/backend/dist/integrations/vision/VisionOcrProvider.d.ts` (compiled type declarations)
- `services/backend/dist/integrations/vision/VisionOcrProvider.d.ts.map` (compiled declaration map)
- `services/backend/tests/bazaarlink-free-ocr-migration.test.mjs`
- `DFARM_VISION_OCR_SCHEMA_MISMATCH_FIX_REPORT.md`

## 6. Normalization Behavior, Prompt Updates & Diagnostics Implemented

### Safe Normalization (`normalizeVisionOcrPayload`)
- **Case A — Canonical object**: Validated directly against `RawOcrPayloadSchema` (`singletonArrayUnwrapped: false`).
- **Case B — One-element array containing a payload object (`[obj]`)**: Unwraps `parsedRaw[0]` (`singletonArrayUnwrapped: true`, `actualRootType: 'array'`, `arrayLength: 1`) and validates the inner object against the complete `RawOcrPayloadSchema`. Invalid inner objects are still rejected by Zod.
- **Case C — Multiple payload objects (`[obj1, obj2, ...]`)**: Rejected with `VISION_OCR_SCHEMA_MISMATCH` (`arrayLength: N`, `singletonArrayUnwrapped: false`); never silently picks the first object.
- **Case D — Empty arrays (`[]`), nested arrays (`[[...]]`), or non-object roots**: Rejected with `VISION_OCR_SCHEMA_MISMATCH` and structured diagnostics; never invents values.

### Prompt Hardening (with `response_format: json_schema` kept strict)
- Updated both the `system` prompt and `VisionOcrService.extractRateMatrix` user prompt to explicitly require:
  - Exactly one JSON object.
  - Never a top-level JSON array.
  - Never wrapped in Markdown code fences.
  - Exact root fields: `milkCategory`, `axesMode`, `warnings`, `rows`.
  - Exact row fields: `fat`, `snf`, `degree`, `ratePerLiter`, `confidence`, `rawText`.
  - Never invent/interpolate missing values; use `null` for unreadable values.
  - Preserve the requested `milkCategory` and `axesMode`, with an inline canonical JSON example matching the target axes mode.

### Safe Diagnostics (`VISION_OCR_SCHEMA_MISMATCH`)
- Preserves error code `VISION_OCR_SCHEMA_MISMATCH` (HTTP `502`).
- Populates `err.details` with `expectedRootType`, `actualRootType`, `arrayLength` (when array), `singletonArrayUnwrapped`, sanitized `modelId`, and sanitized Zod `issues` paths/messages.
- Never includes full provider responses, API keys, or uploaded Base64 image data in errors or logs.

### Preserved BazaarLink Safeguards
- `VISION_OCR_PROVIDER=OPENAI_COMPATIBLE`, `VISION_OCR_BASE_URL=https://api.bazaarlink.ai/v1`, `VISION_OCR_MODEL_ID=qwen/qwen3.7-flash`, `X-Free-Fallback: false`, no paid fallback, HTTP `401`/`402`/`429` handling, PDF-to-image rendering and limits, and API-key redaction remain intact.

## 7. `FAT_ONLY` Correctness Verification

- Requested `milkCategoryHint` (`COW`) and `targetAxesMode` (`FAT_ONLY`) are preserved in `VisionOcrExtractionResult` even if the model response drifts (`milkCategory`/`axesMode` drift records a warning without overwriting requested values).
- For `FAT_ONLY`, `snfPercentage` and `degreePercentage` are strictly `null` on every cell.
- Missing/unreadable `fat` or `ratePerUnit` remain `null` and are flagged `INVALID` or `MISSING` with explicit reasons; `confidence` is never artificially increased.
- `POST /api/v1/rate-charts/ocr-extract` remains preview-only (`requiresAdminReview: true`, `autoPublished: false`) and performs zero database writes to `rate_charts` or `rate_chart_versions`.

## 8. Regression Tests and Results

Command run after final code edits and `npm run build:backend`:

```bash
node --test services/backend/tests/bazaarlink-free-ocr-migration.test.mjs services/backend/tests/vision-ocr-provider-auth.test.mjs
```

Result: **16/16 passed, 0 failed, 0 skipped** across 2 test suites (using mocked HTTP/SSE transports for upstream provider responses and real Express + isolated PostgreSQL test-harness route verification):
- Suite 1 (`bazaarlink-free-ocr-migration.test.mjs`): 7/7 passed, including new Test 16 covering canonical object (non-streaming), singleton array wrapper over SSE streaming (with Markdown fences and model-drift guard), multi-object array rejection, empty array rejection, nested array rejection, invalid inner object Zod rejection, JPEG Base64 data URI forwarding, `COW` + `FAT_ONLY` preservation, `snf=null`/`degree=null`, zero secret/Base64/raw-response leakage, and preview-only DB invariance on `POST /api/v1/rate-charts/ocr-extract`.
- Suite 2 (`vision-ocr-provider-auth.test.mjs`): 9/9 passed.

## 9. Backend / Frontend Build & Lint Results

- **Backend build** (`npm run build:backend`): **Passed** (exit code `0`; built `@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, and `@dfarm/backend`).
- **Compiled `dist` verification**: Confirmed `services/backend/dist/integrations/vision/VisionOcrProvider.js` exports `normalizeVisionOcrPayload` and contains `singletonArrayUnwrapped` and the updated prompt rules.
- **Dairy Admin build** (`npm run build --workspace=apps/dfarm-dairy-admin`): **Passed** (`tsc -b && vite build`, exit code `0`).
- **Lint checks**:
  - `npm run lint --workspace=services/backend`: **0 errors** (5 pre-existing unused-var warnings in unrelated files).
  - `npm run lint --workspace=apps/dfarm-dairy-admin`: **0 errors** (59 pre-existing warnings).

## 10. Real BazaarLink API Smoke Test

- **NOT TESTED**: `VISION_OCR_API_KEY` is not set in the local environment, so no live BazaarLink API request was executed. Live provider behavior is not claimed from mocked tests.

## 11. Local / Render Deployment Verification

- **NOT VERIFIED**: Changes were verified locally on branch `fix/vision-ocr-schema-mismatch` via builds, lint, and mocked/local test-harness suites only; no local running app deployment or Render production deployment verification was performed.

## 12. Remaining Blockers

- Live end-to-end verification against BazaarLink (`https://api.bazaarlink.ai/v1`, `qwen/qwen3.7-flash`) with an actual `VISION_OCR_API_KEY` and real rate-chart JPEG upload in the target environment (or Render after deploying this branch/commit) remains pending.
