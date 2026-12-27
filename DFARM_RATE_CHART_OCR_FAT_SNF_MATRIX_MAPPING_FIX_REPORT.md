# DFarm — Rate Chart OCR Matrix Extraction & Coordinate Mapping Root-Cause Fix Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/category-aware-milk-measurement-parity`  
**Base HEAD:** `02a337b8b01b074970ba6ca72e77eae6ddbfe0f5` (preserved; no commits, resets, pushes, or branch switches performed)  
**Target Source Document:** विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक (`BUFFALO`, `FAT_SNF`, effective `22/02/2026`, Fat `6.0–10.0` step `0.1` [41 rows], SNF `8.5–9.5` step `0.1` [11 columns], `451` cells)

---

## 1. Root Cause Summary

The failure (`451` entries, all `UNCERTAIN`, all showing `Duplicate axis coordinate`, showing Fat & Rate with no SNF coordinate) was **not** a provider timeout or HTTP 503 issue. It was caused by a compound schema-enforcement, coordinate-validation, and UI-rendering defect across four layers of the OCR pipeline:

1. **Missing `responseSchema` in native `GoogleGeminiVisionClient`:** Unlike `OpenAICompatibleVisionClient` (which sends strict `response_format: { type: 'json_schema', strict: true }`), `GoogleGeminiVisionClient` sent only `responseMimeType: 'application/json'` with no `responseSchema`, allowing the model to emit flattened row objects (`fat` + `ratePerLiter`, omitting `snf`) and/or `axesMode: "FAT_ONLY"`.
2. **Silent `FAT_ONLY` downgrade on 2D matrices in `VisionOcrProvider.ts`:** When all rows arrived with `snf: null` and `axesMode: "FAT_ONLY"`—even when multiple rows shared the same `fat` coordinate (41 unique Fat values × 11 entries = 451 rows)—`extractRateMatrix` accepted `detectedAxesMode = "FAT_ONLY"` and `validationAxesMode = "FAT_ONLY"`, stripping `snf` to `null` across all 451 rows instead of triggering a compact-matrix recovery retry or rejecting the 2D contradiction.
3. **Unconditional `AUTO -> FAT_SNF` coercion on `POST /api/v1/rate-charts/ocr-jobs`:** Unlike `/ocr-extract`, the primary async route `/ocr-jobs` collapsed omitted/`AUTO` `targetAxesMode` into `'FAT_SNF'`, obscuring genuine source vs. target axes detection.
4. **UI revalidation + hidden SNF column + flat table:** In `RateChartManagement.tsx`, `revalidateOcrRows()` dropped genuine OCR confidence warnings and keyed duplicate detection on `${fat}_NA_NA` when `axesMode === 'FAT_ONLY'`. With 11 rows per Fat value (`count = 11 > 1`), **every single one of the 451 entries** was marked `UNCERTAIN` with the exact literal reason `Duplicate axis coordinate` while `{ocrMeta.axesMode !== 'FAT_ONLY' && ...}` hid the `SNF %` column completely.

Additionally, evaluation of the seven independent investigation hypotheses:

| # | Hypothesis | Finding |
|---|---|---|
| 1 | Vision model returns only Fat and Rate, omitting SNF | **Confirmed (Primary Trigger)** — enabled by missing Gemini `responseSchema` and non-strict prompt recovery |
| 2 | Model returns `snfValues`, but parser discards them | **Not the case for valid numbers**; however, `snfValues` numeric strings (e.g. `"8.5"`) previously failed strict `z.number()`, and multi-column `fatRows` without `snfValues` silently discarded columns 2..11 under `FAT_ONLY` |
| 3 | Compact matrix expansion assigns wrong SNF index | **Ruled out** — `snfValues[cIdx] -> entry[cIdx + 1]` indexing was correct; added duplicate/null SNF header guards |
| 4 | Backend extracts matrix data correctly, frontend drops `snfPercentage` | **Ruled out** for valid `FAT_SNF` payloads; however, when backend returned `axesMode: 'FAT_ONLY'`, UI hid the `SNF %` column and marked all 451 entries as duplicate |
| 5 | Category-specific target axes override detected source axes | **Partially confirmed** — `/ocr-jobs` coerced omitted/`AUTO` `targetAxesMode` to `'FAT_SNF'`; `VisionOcrProvider.ts` also trusted bogus `axesMode: 'FAT_ONLY'` on 2D payloads |
| 6 | Completeness validation receives incomplete cells | **Confirmed** — `analyzeRateMatrixCompleteness` yielded `expectedCellCount = 0` when all SNF values were `null`, and did not report `uniqueCoordinateCount`, `fatRowCount`, `snfColumnCount`, `unexpectedCoordinateCount`, or explicit expected headers |
| 7 | Duplicate coordinate validation uses missing/mismatched SNF precision | **Confirmed** — `VisionOcrProvider.ts` used `toFixed(2)` while `shared-types` and `RateChartManagement.tsx` used `round(v * 10) / 10` (`toFixed(1)`); missing SNF under `FAT_ONLY` collapsed all 11 rates per Fat into one duplicate key (`6.0_NA_NA` × 11) |

---

## 2. Exact Places Where SNF Mapping Was Lost / Suppressed

- `services/backend/src/integrations/vision/VisionOcrProvider.ts`
  - `GoogleGeminiVisionClient.extractStructuredTable`: omitted `generationConfig.responseSchema`.
  - `expandVisionOcrCandidate`: allowed compact `fatRows` with `entry.length > 2` and empty `snfValues` to fall into `FAT_ONLY` branch (discarding columns 2..11); lacked detection of repeated `fat` rows without `snf` (`hasRepeatedFatWithoutSnf`).
  - `VisionOcrService.extractRateMatrix`: `detectedAxesMode` / `validationAxesMode` accepted `FAT_ONLY` even when 451 rows repeated each Fat 11 times with missing SNF; duplicate keys used `toFixed(2)` instead of `roundHalfUp(..., 1).toFixed(1)`.
- `services/backend/src/presentation/routes/rate-charts.routes.ts` & `services/backend/src/application/services/OcrExtractionJobService.ts`
  - `POST /ocr-jobs` coerced omitted/`AUTO` `targetAxesMode` into `'FAT_SNF'`.
  - `POST /draft` lacked server-side enforcement blocking unconfirmed `detectedMilkCategory !== milkCategory` overrides.
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`
  - `revalidateOcrRows` produced the exact literal `'Duplicate axis coordinate'` on all 451 rows whenever `axesMode === 'FAT_ONLY'` had 11 entries per Fat, and discarded genuine OCR confidence/orientation/row-length warnings.
  - Line hiding `SNF %` when `axesMode === 'FAT_ONLY'` suppressed visibility of missing SNF coordinates.
  - Draft save mutation allowed saving a mismatched category without an explicit mismatch-override decision.
  - Review panel rendered only a flat 451-row table with no side-by-side original image or 2D Fat × SNF editable grid.
- `apps/dfarm-dairy-admin/src/utils/ocrImage.ts`
  - Sent full phone screenshots (black viewer frame, toolbar icons, floating edit button) straight to the Vision model without automatic document-boundary detection or skew estimation.

---

## 3. Files Changed

### Modified Production Files
- `packages/shared-types/src/rateChartBuilder.ts`
  - Expanded `detectMilkCategoryFromDocumentText` for Marathi/Devanagari/Hindi/English variants (`म्हैस`, `म्हैंस`, `महैस`, `म्हशी`, `म्हशीचे`, `म्हशीच्या`, `भैंस`, `भैस`, `\bbuffalo\b`, `\bbuff\b`, `गाय`, `गायी`, `गायीचे`, `गायीच्या`, `गाई`, `गाईचे`, `गाईच्या`, `\bcow\b`, `\bcows\b`).
  - Enhanced `analyzeRateMatrixCompleteness` with optional `expectedAxes` and added `uniqueCoordinateCount`, `fatRowCount`, `snfColumnCount`, `unexpectedCoordinateCount`, `duplicateCoordinatesSample`, and `unexpectedCoordinatesSample` using `roundHalfUp(..., 1)`.
  - Updated `revalidateEditableRateRows` to normalize with `roundHalfUp(..., 1)` and include exact colliding coordinates in duplicate reasons.
- `services/backend/src/integrations/vision/VisionOcrProvider.ts`
  - Added strict decimal-string numeric coercion (`coerceStrictFiniteNumberOrNull`, preserving exact two-decimal values such as `53.55` and `69.75`).
  - Added `buildGeminiResponseSchema` and wired `generationConfig.responseSchema` into `GoogleGeminiVisionClient`.
  - Hardened `expandVisionOcrCandidate`: rejects multi-column `fatRows` without `snfValues`, detects duplicate/null SNF headers, detects flattened 2D rows missing SNF (`hasRepeatedFatWithoutSnf`), and outputs `expectedAxes` and `matrixDefect`.
  - Added one-shot automatic `compact_matrix` recovery retry on `MATRIX_SNF_HEADERS_MISSING`; refuses to silently downgrade unrecovered 2D tables to `FAT_ONLY` (`SNF_COORDINATES_MISSING_IN_2D_MATRIX`, marks cells `INVALID` with `'Missing SNF axis value'`).
  - Aligned duplicate key normalization to `roundHalfUp(..., 1).toFixed(1)` with exact coordinate labels (`Duplicate axis coordinate (Fat 6.0, SNF 8.5)`).
  - Enhanced prompts to explicitly require verbatim `snfValues`, exact two-decimal precision (`53.55`, `69.75`), and forbid `FAT_ONLY` on multi-column tables.
  - Passed `expectedAxes` into `analyzeRateMatrixCompleteness` and emitted warnings for unexpected coordinates.
- `services/backend/src/application/services/OcrExtractionJobService.ts`
  - Allowed `targetAxesMode?: PricingAxesMode` and `selectedAxesMode: PricingAxesMode | 'AUTO'`, preserving `null`/`'AUTO'` instead of coercing to `'FAT_SNF'`.
- `services/backend/src/presentation/routes/rate-charts.routes.ts`
  - Preserved `undefined` `targetAxesMode` on `POST /ocr-jobs` (matching `/ocr-extract`).
  - Added server-side guard on `POST /draft`: returns HTTP `400` (`OCR_CATEGORY_MISMATCH_CONFIRMATION_REQUIRED`) when `ocrSourceMetadata.detectedMilkCategory !== milkCategory` without `categoryMismatchConfirmed === true`.
- `apps/dfarm-dairy-admin/src/api/index.ts`
  - Updated `OcrExtractedData['matrixCompleteness']` type to match the expanded `RateMatrixCompletenessSummary` contract.
- `apps/dfarm-dairy-admin/src/utils/ocrImage.ts`
  - Added pure, deterministic, non-hardcoded `detectDocumentBoundsFromPixels` (adaptive dark-border detection + contiguous bright-paper projection ignoring toolbar/status icons & floating edit buttons, with safe 2% margin to preserve title & SNF headers).
  - Added `estimateTableSkewFromPixels` (horizontal dark-pixel projection variance across `-8°..+8°`, matching Canvas `ctx.rotate(rad)` sign convention).
  - Wired automatic document cropping and mild deskewing into `prepareOcrFilePayload` while keeping `originalDataUrl` untouched, maintaining `OCR_MAX_IMAGE_DIMENSION = 2560`, and preferring PNG for compact cropped tables (or JPEG quality `0.95`).
- `apps/dfarm-dairy-admin/src/pages/rate-charts/RateChartManagement.tsx`
  - Added responsive 2D Matrix Grid preview (Fat rows with `scope="row"`, SNF columns with `scope="col"`, sticky headers, editable cells, missing cells explicitly shown as blank editable inputs without inventing values, duplicate `×N` badge, color legend, CLR Degree slice selector).
  - Added `Flat / Flagged List` toggle with `All` / `Needs Review` / `Missing` / `Duplicate` / `Invalid` filter chips.
  - Added collapsible side-by-side Source Image panel (`Original` vs `Cropped` + `Fit` vs `Zoom`) and auto-crop/deskew status pills.
  - Added 8-metric completeness summary (`Fat Rows`, `SNF Cols`, `Expected`, `Actual`, `Unique`, `Duplicates`, `Missing`, `Unexpected`).
  - Updated `revalidateOcrRows` to preserve genuine OCR confidence/orientation/row-length warnings while clearing stale duplicate warnings once coordinates are unique.
  - Enforced explicit category-mismatch decision gate (`Use Detected Category` button OR explicit override checkbox) before Draft save, and recorded full source/target/mismatch/completeness metadata in `ocrSourceMetadata`.
  - Preserved `requiresAdminReview = true` and `autoPublished = false`.
  - Added completeness check blocking Draft save if missing, duplicate, or unexpected coordinates remain.
  - Guarded `explicitTargetAxesMode` against empty string values.

### Added Regression Test Files
- `services/backend/tests/viraj-buffalo-matrix-mapping.test.mjs`
- `apps/dfarm-dairy-admin/src/test/ocr-matrix-mapping.test.tsx`

---

## 4. Source Category & Axes Detection

- `म्हैस दूध दरपत्रक` → `detectedMilkCategory = "BUFFALO"`
- `म्हशीचे दूध` → `detectedMilkCategory = "BUFFALO"`
- `गाय दूध दरपत्रक` → `detectedMilkCategory = "COW"`
- `गायीचे दूध` → `detectedMilkCategory = "COW"`
- Ambiguous titles containing both cow and buffalo terms → `null` (requires manual choice).
- Source axes for the Viraj Dairy Buffalo chart are detected independently as `FAT_SNF` (`degreePercentage = null`), even if `targetAxesMode` is omitted (`AUTO`) or set to `FAT_SNF_DEGREE`.
- When operator selects `COW` and source is detected as `BUFFALO`:
  - `categoryMismatch = true`, preserving `detectedMilkCategory = "BUFFALO"` and `targetMilkCategory = "COW"` separately.
  - Explicit UI mismatch warning requires either switching to `BUFFALO` or explicitly checking the override confirmation checkbox.
  - Backend `POST /api/v1/rate-charts/draft` rejects unconfirmed mismatches with `OCR_CATEGORY_MISMATCH_CONFIRMATION_REQUIRED`.

---

## 5. Matrix Expansion Implementation

Using the compact matrix contract:

```json
{
  "milkCategory": "BUFFALO",
  "axesMode": "FAT_SNF",
  "documentTitle": "विराज डेअरी लिमिटेड, विटा — म्हैस दूध दरपत्रक",
  "effectiveDate": "2026-02-22",
  "snfValues": [8.5, 8.6, 8.7, 8.8, 8.9, 9.0, 9.1, 9.2, 9.3, 9.4, 9.5],
  "fatRows": [
    [6.0, 49.30, 50.30, 51.30, 52.30, 52.90, 53.50, 53.55, 53.60, 53.65, 53.70, 53.75],
    [6.1, 49.60, 50.60, 51.60, 52.60, 53.20, 53.80, 53.85, 53.90, 53.95, 54.00, 54.05]
  ]
}
```

Each `[fat, r0, ..., r10]` entry expands in ascending SNF column order to canonical cells with `degreePercentage: null` and exact two-decimal `roundHalfUp(rate, 2)` precision.

---

## 6. Before / After Extracted Cell Structure

**Before (production failure symptom):**
```json
{
  "axesMode": "FAT_ONLY",
  "cells": [
    { "fatPercentage": 6.0, "snfPercentage": null, "degreePercentage": null, "ratePerUnit": 49.3, "status": "UNCERTAIN", "reasons": ["Duplicate axis coordinate"] },
    { "fatPercentage": 6.0, "snfPercentage": null, "degreePercentage": null, "ratePerUnit": 50.3, "status": "UNCERTAIN", "reasons": ["Duplicate axis coordinate"] }
  ]
}
```

**After (fixed contract):**
```json
{
  "detectedMilkCategory": "BUFFALO",
  "detectedAxesMode": "FAT_SNF",
  "axesMode": "FAT_SNF",
  "cells": [
    { "fatPercentage": 6.0, "snfPercentage": 8.5, "degreePercentage": null, "ratePerUnit": 49.3, "status": "VALID", "reasons": [] },
    { "fatPercentage": 6.0, "snfPercentage": 8.6, "degreePercentage": null, "ratePerUnit": 50.3, "status": "VALID", "reasons": [] },
    { "fatPercentage": 6.0, "snfPercentage": 9.1, "degreePercentage": null, "ratePerUnit": 53.55, "status": "VALID", "reasons": [] },
    { "fatPercentage": 6.0, "snfPercentage": 9.5, "degreePercentage": null, "ratePerUnit": 53.75, "status": "VALID", "reasons": [] },
    { "fatPercentage": 10.0, "snfPercentage": 8.5, "degreePercentage": null, "ratePerUnit": 64.5, "status": "VALID", "reasons": [] },
    { "fatPercentage": 10.0, "snfPercentage": 9.5, "degreePercentage": null, "ratePerUnit": 69.75, "status": "VALID", "reasons": [] }
  ]
}
```

---

## 7. Duplicate & Missing Coordinate Verification

Verified on the deterministic 41 × 11 fixture:
- **Complete matrix:** `Fat row count = 41`, `SNF column count = 11`, `Expected = 451`, `Actual = 451`, `Unique = 451`, `Duplicate = 0`, `Missing = 0`, `Unexpected = 0`, `isComplete = true`, `validCount = 451`, false duplicate warnings = `0`.
- **Incomplete matrix (removed Fat 6.0, SNF 9.1):** `Actual = 450`, `Unique = 450`, `Expected = 451`, `Missing = 1` (`Fat=6.0%,SNF=9.1%`), `isComplete = false`, no fabricated rate, missing cell rendered editable in the 2D grid.
- **Duplicate matrix (duplicated Fat 10.0, SNF 9.5 / UI test Fat 6.0, SNF 8.5):** `Duplicate = 1`, exact duplicate coordinate listed, `×2` badge shown in 2D grid, `isComplete = false`.

---

## 8. Exact First and Last Cell Validation

| Coordinate | Expected | Verified Backend | Verified UI Grid |
|---|---:|---:|---:|
| Fat `6.0`, SNF `8.5` | `49.30` | `49.3` (exact `49.30`) | `49.3` (`title: ₹49.30`) |
| Fat `6.0`, SNF `9.1` | `53.55` | `53.55` (not rounded to `53.6`) | `53.55` |
| Fat `6.0`, SNF `9.5` | `53.75` | `53.75` | `53.75` |
| Fat `6.1`, SNF `8.5` | `49.60` | `49.6` (exact `49.60`) | verified via 451-cell fixture |
| Fat `6.1`, SNF `9.5` | `54.05` | `54.05` | verified via 451-cell fixture |
| Fat `10.0`, SNF `8.5` | `64.50` | `64.5` (exact `64.50`) | `64.5` |
| Fat `10.0`, SNF `9.5` | `69.75` | `69.75` (not rounded to `69.7`) | `69.75` |

---

## 9. Test Results

### Backend (`node --test`) — **45 / 45 Passed (Exit 0)**
```text
vision-ocr-provider-auth.test.mjs
bazaarlink-free-ocr-migration.test.mjs
ocr-jobs-recovery.test.mjs
viraj-buffalo-matrix-mapping.test.mjs
category-aware-measurement-rate-ocr.test.mjs
master-measurement-ocr-shift-regression.test.mjs
vision-ocr-503-retry-and-gemini.test.mjs
rate-axes-mismatch-remediation.test.mjs
Result: 8 suites, 45 tests, 45 pass, 0 fail
```

### Dairy Admin (`vitest run`)
- Initial parallel run (while `tsc` and `eslint` also ran): 20/24 passed, 4 failures:
  1. `ocr-matrix-mapping.test.tsx` G1: caught missing `scope="col"` / `scope="row"` on matrix headers (fixed) and jsdom 5s timeout across 451 inputs (set `15000ms` timeout & direct scoped header checks).
  2. `ocr-matrix-mapping.test.tsx` G4: caught real sign bug in `estimateTableSkewFromPixels` returning `-bestDeg` instead of `bestDeg` (fixed).
  3. `ocr-503-retry-recovery.test.tsx`: transient `waitFor` timeout under heavy parallel CPU contention.
  4. `ocr-network-and-upload.test.tsx` (line 269): **pre-existing selector mismatch** in the test file (not modified by us) — selects `selects[1]` expecting `center-a`, whereas `Chart Pricing Axes` was inserted at index 1 in the pre-existing uncommitted `RateChartManagement.tsx` changes (`master-measurement-ocr-admin.test.tsx` and `ocr-503-retry-recovery.test.tsx` already use `selects[2]`).
- Targeted re-run after fixes:
  - `ocr-503-retry-recovery.test.tsx`: **2 / 2 passed (Exit 0)**
  - `ocr-matrix-mapping.test.tsx`: **4 / 4 passed (Exit 0)** (G1 41×11 grid + precision + mismatch gate, G2 editable missing cell, G3 duplicate `×2` badge & warning, G4 phone-screenshot crop & skew estimation)

---

## 10. Build & Lint Results

| Check | Command | Exit Code | Result |
|---|---|---:|---|
| Backend & shared build | `npm run build:backend` | `0` | Passed (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend`) |
| Dairy Admin build | `npm run build --workspace=apps/dfarm-dairy-admin` | `0` | Passed (`tsc -b && vite build`, built in 2.84s after final edits) |
| Dairy Admin lint | `npm run lint --workspace=apps/dfarm-dairy-admin` | `0` | `0 errors`, 93 pre-existing warnings (`oxlint`) |
| Backend lint | `npm run lint --workspace=services/backend` | `1` | `0 errors` in all files modified by this fix; **4 pre-existing unrelated errors**: `MobileOfflineSyncService.ts:1152` (`no-extra-boolean-cast`), `ReportSpreadsheetExporter.ts:5,117` (`no-control-regex`), `DeviceCalibrationSecretVault.ts:100` (`no-control-regex`) |

---

## 11. Actual Image-Based Verification Status

**Not executed — source image absent locally.**  
A search across the repository workspace found no Viraj Dairy phone screenshot image file. In accordance with strict verification requirements, image-level OCR accuracy is **not** claimed from synthetic fixtures alone. Once the actual phone screenshot is supplied (or tested live in staging against the configured Vision OCR provider), upload it via `Dairy Admin → Rate Charts → C. Vision OCR Import` and confirm:
1. Auto-crop preserves both the Marathi header (`म्हैस दूध दरपत्रक`) and the SNF header row (`8.5`–`9.5`).
2. `detectedMilkCategory = BUFFALO`, `detectedAxesMode = FAT_SNF`.
3. `41` Fat rows × `11` SNF columns = `451` unique coordinates, `0` duplicates, and exact printed values (`49.30`, `53.55`, `53.75`, `64.50`, `69.75`).

---

## 12. Remaining Blockers & Follow-Ups

1. **Live image test:** Requires the actual Viraj Dairy phone screenshot file and active staging Vision OCR credentials to validate real-world Devanagari title reading, watermark handling, and deskew quality.
2. **Pre-existing unrelated test selector:** `apps/dfarm-dairy-admin/src/test/ocr-network-and-upload.test.tsx:269` uses `selects[1]` instead of `selects[2]` after `Chart Pricing Axes` was added in earlier worktree changes (left untouched to avoid modifying unrelated existing work).
3. **Pre-existing backend lint errors:** 4 ESLint errors exist in `MobileOfflineSyncService.ts`, `ReportSpreadsheetExporter.ts`, and `DeviceCalibrationSecretVault.ts` (outside OCR scope; left untouched).
4. **Deployment:** Remember that the updated backend build (`services/backend/dist` + `packages/shared-types/dist`) and Dairy Admin build (`apps/dfarm-dairy-admin/dist`) must be deployed together for production verification. No commits, pushes, or deploys were performed.
