# DFarm Dairy Admin — Category-Aware Milk Measurement Parity Report

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **HEAD:** `4e442b222145177eef9f2469b0224e90670b41c0` (+ uncommitted local `DA-BUG-029` & `DA-BUG-030` fixes)

---

## Summary Verdict

Category-aware milk measurement parity (`COW` `FAT_SNF_DEGREE` coexisting independently with `BUFFALO` `FAT_SNF`), Vision OCR axis detection, legacy pre-059 tenant schema fallback (`DA-BUG-029`), and OCR HTTP 402/retry termination (`DA-BUG-030`) are **VERIFIED** across shared contracts, frontend Vitest UI tests, backend API routes, and isolated `pg-mem` database integration tests (including pre-059 schema fixtures).

---

## Verified Requirements Checklist (1–10)

| # | Requirement | Verification Evidence | Result |
|---|---|---|---|
| 1 | `COW` chart can use `FAT_SNF_DEGREE` while `BUFFALO` uses `FAT_SNF` simultaneously | `category-aware-measurement-parity-v2.test.mjs`, `category-measurement-rate-parity-e2e.test.mjs`, `category-aware-parity-ui.test.tsx` | **PASS** |
| 2 | Disabling Degree flags **only** incompatible `COW` chart | `category-aware-parity-ui.test.tsx` (2/2), `category-measurement-rate-parity-e2e.test.mjs` (2/2) | **PASS** |
| 3 | `BUFFALO` `FAT_SNF` chart remains compatible & unaffected | `category-aware-measurement-rate-ocr.test.mjs` (3/3), `category-aware-parity-ui.test.tsx` | **PASS** |
| 4 | Selecting milk category selects the corresponding active approved rate chart | `category-measurement-rate-parity-e2e.test.mjs` (Scenarios 1–19) | **PASS** |
| 5 | Preview uses correct category, axes, and offsets | `LiveCollectionCounter.tsx` + Playwright `05` (`offsetFixed: true`) + `audit-problems-1-to-4.test.mjs` | **PASS** |
| 6 | Collection submit matches preview logic & guards sub-frame double-click | Playwright `05` + Playwright `06` #1 (`DA-BUG-028` synchronous `useRef` guard) | **PASS** |
| 7 | Vision OCR detects category & axis structure independently from target hints | `category-aware-measurement-rate-ocr.test.mjs` (Marathi Buffalo 41×11), `master-measurement-ocr-shift-regression.test.mjs` (5/5), `ocr-jobs-recovery.test.mjs` (6/6) | **PASS** |
| 8 | Invalid/missing axes rejected cleanly (`RATE_CHART_REQUIRES_DISABLED_MEASUREMENT`, `RATE_CELL_NOT_FOUND`, Fat compulsory) | `category-aware-measurement-rate-ocr.test.mjs`, `rate-axes-mismatch-remediation.test.tsx` (2/2), `audit-problems-1-to-4.test.mjs` | **PASS** |
| 9 | Rate chart publication enforces measurement compatibility | `master-measurement-ocr-shift-regression.test.mjs` #2, `ocr-jobs-recovery.test.mjs` #5 (Draft → Submit → Approve → Publish) | **PASS** |
| 10 | Historical collections retain historical chart/version references (no repricing) | `category-aware-measurement-parity-v2.test.mjs` #2, `audit-problems-1-to-4.test.mjs` #3 | **PASS** |

---

## Legacy Tenant Schema Compatibility (`DA-BUG-029`)

- **Root Cause:** While `PostgresRateChartRepository.ts` already had pre-059 fallbacks, `RateService.getActiveRateVersion()` (`services/backend/src/modules/rates/rate.service.ts`) queried `rc.axes_mode` and `rcv.axes_mode` directly without handling PostgreSQL `42703` (`undefined_column`).
- **Fix:** Added a 2-tier `isMissingSchemaError` fallback inside `RateService.getActiveRateVersion()` (Tier 1 omits `axes_mode` for pre-059 schemas; Tier 2 provides minimal legacy compatibility omitting newer applicability/status/unit columns).
- **Test Proof:** `node --test --test-timeout=60000 services/backend/tests/rate-chart-schema-42703.test.mjs` → **4/4 PASS (`EXIT=0`)**.

---

## Vision OCR HTTP 402 & Retry Recovery (`DA-BUG-030`)

- **Root Cause:** `VisionOcrProvider.ts:821` `sleepWithAbort()` called `timer.unref?.()`. When a transient HTTP 5xx/retry awaited that timer in `node --test`, Node's event loop drained early and exited with `Promise resolution is still pending but the event loop has already resolved`. HTTP 402 itself already had `retryable: false`.
- **Fix:** Removed `timer.unref?.()` in `sleepWithAbort()`.
- **Test Proof:**
  - `three-critical-bugs-regression.test.mjs`: **8/8 PASS (`EXIT=0`)**
  - `ocr-jobs-recovery.test.mjs`: **6/6 PASS (`EXIT=0`)**
  - `ocr-402-error.test.tsx`: **5/5 PASS (Vitest)**
  - `ocr-network-and-upload.test.tsx`: **9/9 PASS (Vitest)**
  - `ocr-503-retry-recovery.test.tsx`: **4/4 PASS (Vitest)**

---

## Executed Parity Test Commands Summary

| Test File | Result | Duration | Exit |
|---|---|---:|---:|
| `services/backend/tests/rate-chart-schema-42703.test.mjs` | **4/4 PASS** | — | `0` |
| `services/backend/tests/three-critical-bugs-regression.test.mjs` | **8/8 PASS** | — | `0` |
| `services/backend/tests/master-measurement-ocr-shift-regression.test.mjs` | **5/5 PASS** | `14.0s` | `0` |
| `services/backend/tests/ocr-jobs-recovery.test.mjs` | **6/6 PASS** | `25.3s` | `0` |
| `services/backend/tests/category-aware-measurement-parity-v2.test.mjs` | **2/2 PASS** | `16.1s` | `0` |
| `services/backend/tests/category-aware-measurement-rate-ocr.test.mjs` | **3/3 PASS** | `15.6s` | `0` |
| `services/backend/tests/category-measurement-rate-parity-e2e.test.mjs` | **2/2 PASS** | `17.2s` | `0` |
| `services/backend/tests/shift-scheduler-and-golden-pricing.test.mjs` (`NODE_ENV=test`) | **3/3 PASS** | `4.7s` | `0` |
| `apps/dfarm-dairy-admin` Vitest (28/28 files incl. parity & OCR UI) | **102/102 PASS** | `40.9s` | `0` |

> **Remaining Limitation:** Live Postgres pre-059 tenant upgrade and live provider OCR billing-key execution were NOT run against production credentials; tests ran in isolated `pg-mem` and mocked HTTP transports.
