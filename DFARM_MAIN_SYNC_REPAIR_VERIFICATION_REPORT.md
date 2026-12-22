# DFarm Main Sync Merge Repair, Migration Restoration & Verification Report

**Overall Status:** `PARTIAL — NOT READY TO MERGE`  
**Generated:** 2026-12-01  
**Target Workspace Repaired:** `C:\Users\panka\OneDrive\Desktop\DFarm`  
**Branch:** `stabilization/dfarm-two-app-stability` (at `bc3dcd835868d5765217433fd5686724f5ade183`, matching `origin/fix/cloudflare-pages-production-deploy`)  
**Merge In Progress (`MERGE_HEAD`):** `d62ba16eb4f8a65f158c089d42e3e78a5d984d50` (`origin/main`)  
**Merge Finalized / Committed / Pushed:** **No** (left staged and uncommitted intentionally for human review)

---

## 1. Executive Summary

The failed `origin/main` (`d62ba16`) -> feature branch (`bc3dcd8`) merge inside `C:\Users\panka\OneDrive\Desktop\DFarm` has been repaired without losing existing work, finalizing the Git commit, or weakening security controls:

- **All 12 Git merge conflicts resolved & staged** (4 source files + 8 rebuilt backend `dist/` artifacts), plus auto-merged regressions in `PostgresCustomerRepository.ts`, `CustomerDirectoryUseCases.ts`, `api-client.ts`, `face-enroll.tsx`, and `update-face.tsx` were detected and fixed.
- **Zero unresolved conflicts remain:** `git diff --name-only --diff-filter=U` = `0`, `git ls-files -u` = `0`, conflict marker grep across `apps/`, `services/`, `packages/`, `supabase/`, `scripts/` = `0`, and `git diff --check` = exit `0`.
- **Biometric security hardened (fail-closed):** Real YuNet/SFace SHA-256 checksum verification and real `onnxruntime-node` inference preserved; `detectFacesFallback` / `extractEmbeddingFallback` / `YuNet-Fallback` completely excluded; safe single-pass `Jimp` decoding and `>1024px` proportional downscaling retained.
- **Tenant isolation & actor authorization hardened:** Removed cross-organization `OR role IN (...)` queries, `'00000000-0000-0000-0000-000000000099'` hardcoded IDs, and fake `system_dairy_admin` inserts; removed transaction-breaking `.catch(() => {})` calls inside `withTransaction(...)`; enforced strict tenant/control-plane actor validation in `CustomerDirectoryUseCases.ts` and `PostgresCustomerRepository.ts`.
- **Customer face enrollment & idempotency hardened:** Preserved mandatory dairy UUID selection, 5-sample server-verified capture, moderate JPEG compression (`quality: 0.65`), and bounded `/identity/face/detect-and-embed` cold-start wake-up retries only (`502`/`504`/unstructured gateway `503`/`FACE_API_UNREACHABLE`), while keeping `401`/`403`/`500`/structured `503` (`TENANT_DATABASE_UNAVAILABLE`, `BIOMETRIC_MODEL_UNAVAILABLE`) non-retryable and adding `X-Idempotency-Key` + `REQUEST_TIMEOUT` read-only reconciliation so retries never duplicate registrations or face templates.
- **Missing migrations & worktree files restored:** All 734 missing tracked files (including all 21 missing SQL migrations) were verified identical in `HEAD`, `MERGE_HEAD`, and index Stage 0 and restored cleanly (`52/52` migrations present, `npm run db:validate` `26/26` PASS).
- **Dependencies & builds restored:** `npm ci` (`1385` packages), `npm run build:backend`, and `apps/dfarm-customer-app` `tsc --noEmit` all succeeded (`exit 0`).
- **Why status is `PARTIAL — NOT READY TO MERGE`:**
  1. **PostgreSQL 17 CI suites could not run locally** because the Docker Desktop daemon (`npipe:////./pipe/dockerDesktopLinuxEngine`) is stopped and no local PostgreSQL 17 service is listening on ports `5432` or `55432` (`ci-run-pg17-suites.js`, `ci-run-restart{04,05,09,10}-pg17.js`, `restart033-real-postgres-repositories.test.js`, and live-DB suites `customer-endpoints.test.js`, `customer-lifecycle-security.test.js`, `health-and-auth.test.js` were blocked/skipped).
  2. **Gitleaks binary CLI is not installed locally** to execute full-history `.gitleaks.toml` scanning (CI history still carries the 16 known upstream historical exposures recorded in `.gitleaksignore`, although working-tree secret pattern scans on modified files and tracked browser artifact checks returned `0` findings).
  3. **Two pre-existing/unrelated offline backend tests failed in offline worktree mode:** `clean-architecture.test.js` (missing `SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` when `SUPABASE_URL` is hardcoded without `.env`) and `restart-postpush-gaps.test.js` Subtest 3 (billing date-range fixture hardcoded `'2026-11-01'..'2026-11-30'` excluding today's `'2026-12-01'` settlement of `123.45`).

---

## 2. Git & Branch State Before and After Repair

### Workspace Reconciliation
- IDE default worktree `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init` is clean on `fix/cloudflare-pages-production-deploy` (`bc3dcd8`) with no active merge; left untouched.
- Actual user repo `C:\Users\panka\OneDrive\Desktop\DFarm` is on `stabilization/dfarm-two-app-stability` (`bc3dcd835868d5765217433fd5686724f5ade183`, fast-forwarded at `2026-12-01 09:53` from `fix/cloudflare-pages-production-deploy` while `origin/stabilization/dfarm-two-app-stability` remains `6a3b890`) with active `MERGE_HEAD = d62ba16eb4f8a65f158c089d42e3e78a5d984d50`. Per explicit user confirmation (Option A1), repair proceeded in place inside `C:\Users\panka\OneDrive\Desktop\DFarm`.

### Backup Created & Verified Before Edits
- **Backup path:** `C:\Users\panka\.gemini\antigravity\brain\9270f667-a4a4-4cb2-966d-9f29c4caf77c\scratch\backup-before-repair`
- **Verified contents:** `worktree/`, `.git/index` (`377,385` bytes), `MERGE_HEAD`, `MERGE_MODE`, `MERGE_MSG`, `ORIG_HEAD`, `git-status-porcelain.txt`, `git-ls-files-u.txt`, `git-diff-cached.patch`, `git-diff-unstaged.patch`.

### Before vs. After Repository State
| Metric | Before Repair | After Repair |
| :--- | :---: | :---: |
| Unmerged index entries (`git ls-files -u`) | 36 (12 conflicted paths × 3 stages) | **0** |
| Unmerged files (`git diff --diff-filter=U`) | 12 | **0** |
| Missing tracked worktree files (`git ls-files -d`) | 734 (incl. 21 migrations) | **0** |
| Conflict markers across codebase (`apps/`, `services/`, `packages/`, `supabase/`, `scripts/`) | Present in 4 source + 8 dist files | **0** |
| `git diff --check` | Not clean | **exit 0** |
| `.vscode/settings.json` | Untouched user entry (empty `git diff`) | Preserved untouched |
| `MERGE_HEAD` active (no commit/push) | `d62ba16` | `d62ba16` |

---

## 3. Conflict Resolution Matrix (All 12 Conflicted Files)

| # | File | Conflict Cause | Resolution Strategy | Final Status |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `apps/dfarm-customer-app/src/app/(onboarding)/face-enroll.tsx` | Feature required `selectedDairyId`, 5 samples, real API vs. `main` hardcoded `'00000000-...-0001'`, 2 samples, blind retry loop & auto-merged `0.35`/local fallback | Preserved required valid dairy UUID, 5-sample capture, `/health/live` pre-warm, `quality: 0.65`, extracted `faceEnrollmentService.ts` with idempotent timeout reconciliation | **Resolved & Staged** |
| 2 | `services/backend/src/infrastructure/services/BiometricInferenceService.ts` | Feature strict YuNet/SFace SHA-256 + fail-closed `503 BIOMETRIC_MODEL_UNAVAILABLE` vs. `main` synthetic geometric fallback + `Jimp` >1024px downscale optimization | Kept real ONNX + SHA-256 + fail-closed `ensureReady()` (`503`); retained safe single-pass `Jimp` + >1024px downscaling; excluded all fallback methods | **Resolved & Staged** |
| 3 | `services/backend/src/infrastructure/repositories/PostgresCustomerRepository.ts` | Feature tenant-scoped `users` lookup vs. `main` `authorizedBy` FK variable + auto-merged insecure `OR role IN (...)` + `'00000000-...-0099'` seed | Removed insecure cross-org query/fake admin seed and `.catch(() => {})` inside tx; added optional `options.authorizedBy` strict tenant staff validation + `updateFaceEnrollment` customer-org check | **Resolved & Staged** |
| 4 | `services/backend/src/application/use-cases/customers/CustomerDirectoryUseCases.ts` | Feature removed `db.query` category insert vs. `main` `COALESCE(..., '00000000-...-0099')` cross-org insert | Removed insecure `COALESCE`/`db.query` block; validated `organizationId` UUID and authorized actor across tenant & control-plane DBs before lifecycle mutations | **Resolved & Staged** |
| 5 | `services/backend/dist/application/use-cases/customers/CustomerDirectoryUseCases.js` | Generated TS output conflicted between branches | Rebuilt cleanly via `npm run build:backend` (`tsc 6.0.3`) | **Regenerated & Staged** |
| 6 | `services/backend/dist/infrastructure/repositories/PostgresCustomerRepository.d.ts.map` | Generated source map conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |
| 7 | `services/backend/dist/infrastructure/repositories/PostgresCustomerRepository.js` | Generated JS conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |
| 8 | `services/backend/dist/infrastructure/repositories/PostgresCustomerRepository.js.map` | Generated source map conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |
| 9 | `services/backend/dist/infrastructure/services/BiometricInferenceService.d.ts` | Generated declaration conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |
| 10 | `services/backend/dist/infrastructure/services/BiometricInferenceService.d.ts.map` | Generated source map conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |
| 11 | `services/backend/dist/infrastructure/services/BiometricInferenceService.js` | Generated JS conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |
| 12 | `services/backend/dist/infrastructure/services/BiometricInferenceService.js.map` | Generated source map conflicted | Rebuilt cleanly via `npm run build:backend` | **Regenerated & Staged** |

**Supporting repaired & newly added files (staged together for index consistency):**
- Modified backend: `services/backend/src/application/ports/index.ts`, `services/backend/src/presentation/routes/customers.routes.ts` (+ regenerated `dist/` companions)
- Modified frontend: `apps/dfarm-customer-app/src/services/api-client.ts`, `apps/dfarm-customer-app/src/app/(main)/profile/update-face.tsx`, `apps/dfarm-customer-app/src/features/registration/useRegistration.ts`, `apps/dfarm-customer-app/src/features/profile/useProfile.ts`, `apps/dfarm-customer-app/src/types/customer.ts`
- Added frontend helper & tests: `apps/dfarm-customer-app/src/features/registration/faceEnrollmentService.ts`, `apps/dfarm-customer-app/__tests__/unit/face-enrollment-repair.test.ts`
- Added backend regression suite: `services/backend/tests/main-sync-repair-regressions.test.js`

---

## 4. Security Audit: Biometrics, Tenant Isolation & FK Fixes

1. **`BiometricInferenceService.ts`:**
   - Preserves SHA-256 verification (`8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` for YuNet `2023mar`, `2b0e941e6f16cc048c20aee0c8e31f569118f65d702914540f7bfdc14048d78a` for SFace `2021dec_int8`).
   - Preserves `ensureReady()` failing closed with `DomainError(..., 'BIOMETRIC_MODEL_UNAVAILABLE', 503)` if either ONNX session or checksum is missing/invalid or if `yunetSession.run` / `sfaceSession.run` throws at runtime.
   - Completely excludes `detectFacesFallback`, `extractEmbeddingFallback`, and synthetic landmark/embedding generation; rejects corrupt images (`DomainValidationError`, `400`) and returns `faceCount: 0, faces: []` on non-face images.
   - Retains `main`'s safe single-pass `Jimp.read` + proportional `>1024px` downscale optimization and `preloadedImg` reuse inside `extractEmbedding`.

2. **`PostgresCustomerRepository.ts` & `application/ports/index.ts`:**
   - Eliminated auto-merged lines (`OR role IN ('DAIRY_ADMIN', 'SUPER_ADMIN')`, hardcoded `'00000000-0000-0000-0000-000000000099'`, and fake `system_dairy_admin` `INSERT INTO users`).
   - Added `resolveTenantStaffOperator(dbClient, organizationId, explicitActorId?)`:
     - When `explicitActorId` is passed (`save(customer, { authorizedBy })`), verifies UUID format, existence in tenant DB `users`, matching `organization_id` (`ForbiddenTenantError`), `status = 'ACTIVE'`, and authorized staff role (`AUTHORIZED_STAFF_ROLES`, excluding `FARMER_CUSTOMER`).
     - When omitted (farmer self-registration / cross-DB control-plane admin flow), queries strictly `WHERE organization_id = $1 AND status = 'ACTIVE' AND role IN (...)` and skips `customer_milk_categories` if no tenant staff exists yet rather than fabricating an ID.
     - Removed `.catch(() => {})` on `customer_milk_categories` inside `withTransaction(...)` so FK/SQL failures roll back atomically.
   - Preserves organization/center active validation, AES-256-GCM bank encryption & `XXXX-XXXX-NNNN` masking, and `updateFaceEnrollment` operator + in-transaction customer-membership checks (`CUSTOMER_NOT_FOUND_FOR_BIOMETRICS`).

3. **`CustomerDirectoryUseCases.ts` & `customers.routes.ts`:**
   - Added `validateAuthorizedActor(tenantDb, organizationId, actorId)` & `loadAuthorizedTargetCustomer(...)`: validates UUID + `tenantDb.users` (strictly matching `organization_id`, `ACTIVE`, staff role) with controlled fallback to `controlDb.users` ONLY for `ACTIVE` staff matching `organization_id` or platform `SUPER_ADMIN`. Unknown/inactive/non-staff/wrong-org actors fail closed (`403`) before mutating entity state.
   - Hardened `recordCustomerStatusHistory` to filter `WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' AND role IN (...)`.
   - Preserved `RegisterCustomerUseCase` concurrent-retry `23505` handling and added `RouteIdempotencyCache` (`X-Idempotency-Key` / `body.idempotencyKey`) on `POST /api/v1/customers/register` and `/biometrics/update` in `customers.routes.ts` so retries never create duplicate registrations or duplicate `face_enrollments`.

---

## 5. Customer App Face Enrollment & API Client Repair

1. **`apps/dfarm-customer-app/src/services/api-client.ts`:**
   - Preserved `45000ms` timeout and token refresh interceptor.
   - Replaced blanket `502`/`503`/`504` -> `SERVER_WARMING_UP` overwrite with `normalizeApiClientError` and `isRetryableWarmupError`:
     - Preserves backend JSON `code`/`error.code` and message on `401`, `403`, `404`, `413`, `500`, and structured `503` responses (e.g., `TENANT_DATABASE_UNAVAILABLE`, `BIOMETRIC_MODEL_UNAVAILABLE`).
     - Classifies only `502`/`504`/unstructured gateway `503` (without backend domain error payload) and non-timeout `FACE_API_UNREACHABLE` as `isRetryableWarmupError = true`.
     - Marks `401`, `403`, `4xx`, `500`, `REQUEST_TIMEOUT`, and structured `503` errors strictly non-retryable.

2. **`apps/dfarm-customer-app/src/features/registration/faceEnrollmentService.ts`, `face-enroll.tsx`, `update-face.tsx`, `useRegistration.ts`, `useProfile.ts`, `types/customer.ts`:**
   - Enforces non-empty valid UUID `selectedDairyId` (`validateSelectedDairyId`), zero hardcoded default UUIDs.
   - Enforces `REQUIRED_FACE_SAMPLES = 5` (no 2-sample downgrade or early break with `< 5` samples) at balanced `DEFAULT_CAMERA_QUALITY = 0.65`, with safe `/health/live` pre-warm on screen mount.
   - Removes broken/synthetic local fallback paths; requires live camera frame + server `/identity/face/detect-and-embed` verification (`faceCount === 1`, `isAligned === true`, finite normalized 128-D vector).
   - Enforces single-flight submission mutex (`DUPLICATE_SUBMISSION_IN_PROGRESS`), stable per-attempt `X-Idempotency-Key`, strict server confirmation (`!partialSuccess && biometricEnrolled !== false`), and read-only `GET /customers/memberships` + `GET /customers/:id` reconciliation after `REQUEST_TIMEOUT` before re-submitting.

---

## 6. Missing Migrations Root-Cause & Restoration Report

- **Root Cause:** On `2026-12-01 09:53:46`, `C:\Users\panka\OneDrive\Desktop\DFarm` fast-forwarded (`stabilization/dfarm-two-app-stability` from `6a3b890` to `bc3dcd8`) and left 734 tracked files that were unchanged between `6a3b890` and `bc3dcd8` absent on disk (`git ls-files -d = 734`), while their Git Stage 0 / `HEAD` / `MERGE_HEAD` index entries remained intact. That set included 21 files under `supabase/migrations/`, 444 files under `services/backend/`, 62 files under `packages/shared-types/`, `tsconfig.base.json`, and `packages/database/tests/` runtime/schema tests.
- **Verification Before Restore:** Confirmed 0 of the 734 deleted-on-disk files differed between `HEAD` (`bc3dcd8`) and `MERGE_HEAD` (`d62ba16`), 0 overlapped `git ls-files -u`, and all 21 missing migrations (`001`, `002`, `005`, `006`, `007`, `009`, `011`–`017`, `019`–`026`) had identical Git blob SHAs across `6a3b890`, `bc3dcd8`, `d62ba16`, merge base `0ec2bce`, and Stage 0.
- **Restoration & Validation:** Executed `git ls-files -d -z | git checkout-index -f -z --stdin` (`MISSING_TRACKED=0`, `52` SQL files on disk in `supabase/migrations/`, matching `packages/database/src/catalog.ts` 1-to-1 including quarantined `031_remove_dairy_admin_7507495615.sql`). Re-ran `npm run db:validate` (`26/26` PASS).

---

## 7. Dependency & Build Restoration Report

| Step | Command / Tool | Outcome | Evidence |
| :--- | :--- | :---: | :--- |
| Runtime versions | `node -v`, `npm -v` | **PASS** | `v22.20.0`, `10.9.3` (satisfies `package.json` `>=22`, `>=10`) |
| Clean lockfile install | `npm ci` | **PASS** | Exit `0`; added `1385` packages, audited `1404` packages |
| Native/DB sanity check | `npx tsc --version`, ONNX SHA-256, `pg` import | **PASS** | `tsc 6.0.3`, YuNet/SFace SHA-256 match, `pg` ESM client loads |
| Backend build | `npm run build:backend` | **PASS** | Exit `0` across `@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend` |
| Customer app typecheck | `npx --workspace=apps/dfarm-customer-app tsc --noEmit` | **PASS** | Exit `0` |

---

## 8. Test Execution Summary Table

> Exact observed counts only; nothing extrapolated or fabricated. Backend offline integration suites ran with `NODE_ENV=test` and offline PG fallback (`127.0.0.1:59999` -> `pg-mem`).

| Suite | Scope | Executed | Passed | Failed | Skipped | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `npm run db:validate` | Migration catalog (52 files) & static SQL validation | 26 | 26 | 0 | 0 | Exit `0`; incl. negative `validateMigrationTrackInputs` test |
| `apps/dfarm-customer-app` Jest (`npm test`) | All 9 unit/contract suites incl. `face-enrollment-repair.test.ts` (Phases 5–6) | 45 | 45 | 0 | 0 | Exit `0`; 9/9 suites passed |
| `services/backend/tests/main-sync-repair-regressions.test.js` | New Phases 2–4, real ONNX YuNet/SFace, repo RBAC/FK/rollback, directory use-cases & `/register` idempotency | 10 | 10 | 0 | 0 | Exit `0`; runs against `pg-mem` + real `onnxruntime-node` |
| `node scripts/ci-run-offline-lifecycle-suite.js` | RESTART-03.8 Pool & Shutdown Lifecycle (`restart037-pool-lifecycle.test.js`) | 22 | 22 | 0 | 0 | Exit `0` (`OFFLINE LIFECYCLE GATE PASSED`) |
| `biometric-engine.test.js` | Cryptographic template, quality, similarity & enrollment constraints | 21 | 21 | 0 | 0 | Exit `0` |
| `customer-app-production.test.js` | Customer App API & multi-tenant boundaries | 42 | 42 | 0 | 0 | Exit `0` |
| `customer-data-lifecycle-e2e.test.js` | Global identity & multi-dairy membership lifecycle | 9 | 9 | 0 | 0 | Exit `0` |
| `customer-face-api-404-network-fix.test.js` | Face API routing, registration & tenant boundaries | 38 | 38 | 0 | 0 | Exit `0` |
| `customer-face-biometrics-update-resolution.test.js` | Biometric update endpoint resolution | 8 | 8 | 0 | 0 | Exit `0` |
| `customer-tenant-approval-e2e.test.js` | Dairy-scoped approval workflow & tenant DB availability guard | 11 | 11 | 0 | 0 | Exit `0` |
| `dairy-admin-production.test.js` | Dairy Admin reject/approve & customer management | 36 | 36 | 0 | 0 | Exit `0` |
| `end-to-end-customer-to-collection.test.mjs` | Customer enrollment to milk collection E2E | 1 | 1 | 0 | 0 | Exit `0` |
| `face-1n-recognition-customer-ledger-e2e.test.js` | 1:N biometric identification & customer ledger isolation | 9 | 9 | 0 | 0 | Exit `0` |
| `face-biometric-and-search-e2e.test.js` | Face biometric search & approval | 7 | 7 | 0 | 0 | Exit `0` |
| `face-biometric-and-tenant-isolation-e2e.test.js` | Biometric tenant isolation E2E | 8 | 8 | 0 | 0 | Exit `0` |
| `final-remediation-regressions.test.js` | Security remediation regressions (fail-closed ONNX, etc.) | 9 | 9 | 0 | 0 | Exit `0` |
| `restart02-auth-security-remediation.test.js` | Auth & biometric route security | 9 | 9 | 0 | 0 | Exit `0` |
| `restart03-tenant-isolation-and-ownership.test.js` | Tenant DB ownership & `NO_ACTIVE_OPERATOR` ordering | 18 | 18 | 0 | 0 | Exit `0` |
| `restart032-operational-repository-isolation.test.js` | Operational repository tenant isolation | 17 | 17 | 0 | 0 | Exit `0` |
| `restart051-migration-safety.test.js` | Migration catalog & safety checks | 9 | 9 | 0 | 0 | Exit `0` |
| `roadmap-phase-06-dairy-admin.test.js` | Dairy Admin RBAC & lifecycle | 41 | 41 | 0 | 0 | Exit `0` |
| `tenant-database-isolation.test.js` | Physical tenant DB isolation | 7 | 7 | 0 | 0 | Exit `0` |
| `restart-postpush-gaps.test.js` | Post-push hardening (Biometrics, Adjustments, Billing, Reports) | 17 | 15 | 2 | 0 | Tests 1, 2, 4, 5 PASS; Subtest 3 failed `348.15 !== 224.7` due to hardcoded `'2026-11-01'..'2026-11-30'` bill period vs `NOW() = 2026-12-01` excluding today's `123.45` payout |
| `clean-architecture.test.js` | Clean architecture & config (`npm test --workspace=services/backend`) | 1 | 0 | 1 | 0 | Pre-existing offline worktree quirk: test sets `SUPABASE_URL` without `SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` and no `.env` is loaded |
| `customer-endpoints.test.js` | Legacy live-PG endpoint integration suite | 1 | 0 | 1 | 0 | Requires live PostgreSQL (`ECONNREFUSED 127.0.0.1:59999`) |
| `customer-lifecycle-security.test.js` | Live-PG lifecycle security suite | 1 | 0 | 1 | 0 | Requires live PostgreSQL (`ECONNREFUSED 127.0.0.1:59999`) |
| `health-and-auth.test.js` | Live-PG health & auth integration suite | 1 | 0 | 1 | 0 | Requires live PostgreSQL (`ECONNREFUSED 127.0.0.1:59999`) |
| `restart033-real-postgres-repositories.test.js` | Real PG17 repository isolation suite | 1 | 0 | 0 | 1 | Skipped (`REQUIRE_REAL_POSTGRES` unset / PG17 unavailable) |
| PG17 CI workflows (`ci-run-pg17-suites.js`, `ci-run-restart{04,05,09,10}-pg17.js`) | Full real PostgreSQL 17 suites | 0 | 0 | 0 | 0 | **BLOCKED (Not Run):** Docker Desktop Linux engine pipe unavailable and ports `5432`/`55432` closed |

---

## 9. Gitleaks / Secret Scan Findings

- **CI Configuration Inspected:** `.github/workflows/secret-scan.yml` runs Gitleaks `v8.21.2` (`--config .gitleaks.toml --verbose --redact`) plus a tracked browser-artifact guard on `.temp/|chrome-cdp|chrome-profile|Default/Network/Cookies|Default/Login Data`.
- **Gitleaks Binary Availability:** `gitleaks` CLI is **not installed** in this Windows environment (`Get-Command gitleaks` returned empty), so full-history Gitleaks execution could not run locally.
- **Tracked Working Tree & Repair Diff Checks:**
  - `git ls-files` browser/temp artifact guard: **`0` matches** (`TRACKED_PROFILE_ARTIFACTS=0`).
  - Regex secret scan across all 14 repaired/added source and test files (API keys, private keys, AWS keys, GitHub/Stripe/JWT live tokens): **`0` matches** (`MODIFIED_SECRET_PATTERN_HITS=0`).
  - `.env` / credentials were neither displayed nor committed.
- **Documented Repository Historical Baseline (from `.gitleaks.toml` and `.gitleaksignore`):**
  - `.gitleaksignore` explicitly baselines **27** remediated synthetic/placeholder historical false-positive/fixture findings (`HEAD` already replaced them with placeholders/runtime generation) while keeping **16** active historical exposures unignored (`2x` Google Maps API key in `110b8997`/`c3b1a249`, `11x` `.temp/chrome-cdp/` blobs in `e638850f`, `3x` `DF-SAN-2813` activation tokens in `74f2596c`) that require operator rotation & approved history cleanup in upstream CI.
  - `.gitleaks.toml` false-positive allowlists remain strictly scoped (file path + exact non-secret literal, `condition = "AND"`) and were left intact without widening.

---

## 10. Exact Remaining Safe Next Steps for Human Finalization

1. **Start Docker Desktop & Run PostgreSQL 17 Gates:**
   ```powershell
   docker compose -f docker-compose.pg17-verify.yml up -d --wait
   $env:NODE_ENV="test"
   $env:DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS="1"
   $env:REQUIRE_REAL_POSTGRES="1"
   $env:TEST_REAL_POSTGRES="1"
   $env:TEST_POSTGRES_URL="postgresql://postgres:placeholder_ci_pg17_test_password@127.0.0.1:55432/dfarm_central"
   node scripts/ci-pg17-bootstrap.js
   node scripts/ci-run-pg17-suites.js
   node scripts/ci-run-restart04-pg17.js
   node scripts/ci-run-restart05-pg17.js
   node scripts/ci-run-restart09-pg17.js
   node scripts/ci-run-restart10-pg17.js
   node --test services/backend/tests/main-sync-repair-regressions.test.js
   docker compose -f docker-compose.pg17-verify.yml down -v
   ```
2. **Run Gitleaks Locally or via CI:**
   - Execute `gitleaks detect --source . --config .gitleaks.toml --verbose --redact` (or trigger `.github/workflows/secret-scan.yml`) and coordinate the already-tracked upstream rotation/history rewrite for the 16 unignored historical items in `.gitleaksignore`.
3. **Address the Two Pre-Existing Unrelated Offline Test Quirks (Optional Separate Cleanup):**
   - `services/backend/tests/restart-postpush-gaps.test.js` Subtest 3 hardcoded `'2026-11-01'..'2026-11-30'` bill period fails on `2026-12-01` because `NOW()` falls in December.
   - `services/backend/tests/clean-architecture.test.js` hardcodes `SUPABASE_URL` without `SUPABASE_ANON_KEY`/`SUPABASE_SERVICE_ROLE_KEY` when no `.env` file exists.
4. **Final Review & Merge Commit (When Satisfied):**
   - Inspect `git diff --cached` and remove `DFARM_MAIN_SYNC_REPAIR_VERIFICATION_REPORT.md` (or keep if desired) before running `git commit` to conclude the merge commit on your chosen branch. Do **not** deploy or push until Step 1 PG17 checks pass.
