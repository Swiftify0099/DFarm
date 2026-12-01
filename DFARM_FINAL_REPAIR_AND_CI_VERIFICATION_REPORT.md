# DFarm — Final Repair & CI Verification Report

> **Clean Working Clone:** `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-verify`
> **Clean Bare Mirror:** `C:\Users\panka\dfarm-history-cleanup-work\dfarm-clean-mirror.git`
> **Verified Code Candidate Commit (`main` & `fix/cloudflare-pages-production-deploy`):** `0bdfae7415427b3973e14993081baa1ede7d2315` (code fix commit `d3510b3`, manual test guide commit `0bdfae7`)

---

## 1. Root-Cause Findings & Implemented Repairs

### Fix 1 — Gitleaks Secret Scanning & Sanitized Post-Mirror Report Carryover

- **Previously Failing GitHub Run:** Run `46711887126` (Job `142873309365`) on old pre-rewrite `fix/cloudflare-pages-production-deploy` (`40ebf536652603fa935d3b88370c05a0ab8389b4`) reported **17 findings**:
  - `11` historical `.temp/chrome-cdp/**` findings (from unrewritten history)
  - `3` historical exposed `DF-SAN-2813` prototype token findings (from unrewritten history)
  - `2` owner-approved Google Maps API key findings (preserved intentionally)
  - `1` false positive (`RuleID: cloudflare-api-key`) on `DFARM_GITHUB_HISTORY_REWRITE_PUSH_VERIFICATION_REPORT.md` around line `145` caused by the example lease command token combining `feature/cloudflare-pages-deployment` directly with a 40-hex commit SHA via a colon.
- **Repairs Implemented:**
  - Carried both post-mirror audit documents (`DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md` and `DFARM_GITHUB_HISTORY_REWRITE_PUSH_VERIFICATION_REPORT.md`) into the clean working clone without importing old parent commits or `.temp/chrome-cdp/` artifacts.
  - Sanitized `DFARM_GITHUB_HISTORY_REWRITE_PUSH_VERIFICATION_REPORT.md` (lines `135–149` and `177`) to parameterize branch lease variables instead of embedding `cloudflare...:<40-hex>` syntax.
  - Preserved `.github/workflows/secret-scan.yml` (`.gitleaks.toml` + default `.gitleaksignore` at repo root) and kept `.gitleaksignore` restricted to the exact rewritten synthetic test-fixture ignores plus the exact `2` owner-approved Google Maps fingerprints:
    - `1251e2fe7254db1972e746d1991b36a73790bf86:apps/dfarm-super-admin/.env.example:gcp-api-key:23`
    - `b54b0c19907a2c3eee9126acc04e80d86c9ef0dc:docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:gcp-api-key:47`
  - **No broad Cloudflare allowlist, no file-wide ignore, and no weakening of secret scanning rules were added.**

### Fix 2 — Backend CI Supabase Environment Failure (`clean-architecture.test.js`)

- **Previously Failing GitHub Run:** Offline Backend job `142873305745` (`46711886802`), where `services/backend/tests/clean-architecture.test.js` failed (`219/220` passed, `1` failed) because `envSchema` in `services/backend/src/config/env.ts` requires `SUPABASE_URL`, `SUPABASE_ANON_KEY` (min length 10), and `SUPABASE_SERVICE_ROLE_KEY` (min length 10), and CI provided none when no `.env` file existed.
- **Root Cause:** `services/backend/src/config/env.ts` only applied test/unset-`NODE_ENV` Supabase defaults if `SUPABASE_URL` itself was empty, while `services/backend/tests/clean-architecture.test.js`, `scripts/ci-run-offline-regression-suites.js`, and `.github/workflows/dfarm-ci-monorepo-gates.yml` (`backend-offline-regressions`) omitted `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (and `.github/workflows/dfarm-ci-monorepo-gates.yml` omitted `SUPABASE_URL` too).
- **Repairs Implemented:**
  - `services/backend/src/config/env.ts` (rebuilt into `services/backend/dist/config/env.js`): independently assigns local-only test defaults for each missing `SUPABASE_URL`, `SUPABASE_ANON_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` ONLY when `NODE_ENV === 'test' || !NODE_ENV`. Production validation in `loadEnv()` remains completely strict.
  - `services/backend/tests/clean-architecture.test.js`: explicitly sets `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` test-only placeholder strings alongside `SUPABASE_URL`.
  - `scripts/ci-run-offline-regression-suites.js`: explicitly injects offline loopback `SUPABASE_URL` (`http://127.0.0.1:59998`) and test-only placeholder `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` into `childEnv`.
  - `.github/workflows/dfarm-ci-monorepo-gates.yml` (`backend-offline-regressions`): sets the same isolated non-production test env vars at job level.

### Fix 3 — Super Admin Google Maps Test Failure & Real Key Preservation

- **Previously Failing CI Condition:** `.github/workflows/dfarm-ci-monorepo-gates.yml` sets `VITE_GOOGLE_MAPS_API_KEY: ""` during CI, causing `apps/dfarm-super-admin/src/test/dairyLocationPicker.test.tsx` to render `Interactive Map Offline` instead of the initialized map picker (`1 failed | 1 passed`). Additionally, upgrading/running Vitest `5.1.0` flagged arrow-function `@googlemaps/js-api-loader` mocks when `new Map(...)` / `new Marker(...)` / `new Geocoder(...)` constructors were called (`() => (...) is not a constructor`).
- **Owner-Preserved Configuration:** Both existing Google Maps API key values, `.env` / `.env.example` / `docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md` references, and live `DairyLocationPicker.tsx` Maps integration were left **100% intact**.
- **Repairs Implemented:**
  - `apps/dfarm-super-admin/vite.config.ts`: in test mode (`mode === 'test' || process.env['VITEST'] === 'true'`), omits `'import.meta.env.VITE_GOOGLE_MAPS_API_KEY'` from static Vite `define` replacement so Vitest can cleanly toggle `vi.stubEnv` per test while production builds stay unchanged.
  - `apps/dfarm-super-admin/src/test/setup.ts`: stubs `VITE_GOOGLE_MAPS_API_KEY` to `'test-only-google-maps-placeholder'` by default and provides constructible ES class mocks (`MockMap`, `MockMarker`, `MockGeocoder`, `MockAutocompleteService`) for `@googlemaps/js-api-loader` without external network calls.
  - `apps/dfarm-super-admin/src/test/dairyLocationPicker.test.tsx`: validates configured interactive map (`setOptions`, `importLibrary`, zero live `maps.googleapis.com` `<script>` tags), confirmed coordinates display, and unconfigured empty-key offline fallback (`Interactive Map Offline`, `Detect GPS Coordinates`, manual coordinate edits).
  - `apps/dfarm-super-admin/src/test/platformSettingsAndLocations.test.tsx`: removed the duplicated arrow-function loader mock so it inherits the shared constructible mock in `setup.ts`.

### Fix 4 — Collection App CI Build-Before-Test Ordering (`dfarm-ci-monorepo-gates.yml`)

- **Confirmed Issue Found During CI Audit:** `apps/dfarm-collection-app/src/test/pwa-manifest-sw.test.ts` inspects built PWA assets in `dist/`, whereas `.github/workflows/dfarm-ci-monorepo-gates.yml` ran `npm test` before `npm run build`. On a clean checkout without prebuilt `dist/`, `pwa-manifest-sw.test.ts` would fail.
- **Repair Implemented:** Reordered `.github/workflows/dfarm-ci-monorepo-gates.yml` (`Collection App Lint, Build & Vitest`, lines `83–89`) to run `npm run lint` -> `npm run build` -> `npm test`. Verified after deleting `apps/dfarm-collection-app/dist`.

---

## 2. Modified & Added Files on Verified Candidate (`0bdfae7`)

| File | Change Type | Purpose |
|---|---|---|
| `DFARM_GITHUB_HISTORY_REWRITE_PUSH_VERIFICATION_REPORT.md` | Added & sanitized | Carried over post-mirror audit report with command lease syntax rewritten to eliminate Cloudflare false positive |
| `DFARM_PRODUCTION_TOKEN_ZERO_MATCH_INVESTIGATION.md` | Added | Carried over read-only production control-plane confirmation (`matchedCount=0`, `activeCount=0`) |
| `DFARM_MAIN_MANUAL_TEST_GUIDE.md` | Added | Practical end-to-end manual testing guide and sign-off checklist for `main` |
| `.github/workflows/dfarm-ci-monorepo-gates.yml` | Modified | Added isolated `SUPABASE_*` test env vars; ordered Collection App `build` before `test` |
| `scripts/ci-run-offline-regression-suites.js` | Modified | Explicit test-only `SUPABASE_*` env isolation in offline test runner |
| `services/backend/src/config/env.ts` | Modified | Independent test/unset-`NODE_ENV` defaults for missing `SUPABASE_*` fields |
| `services/backend/dist/config/env.{js,js.map,d.ts.map}` | Rebuilt | Compiled JS/sourcemap output matching `env.ts` (`npm run build:backend`) |
| `services/backend/tests/clean-architecture.test.js` | Modified | Explicit placeholder `SUPABASE_ANON_KEY` & `SUPABASE_SERVICE_ROLE_KEY` |
| `apps/dfarm-super-admin/vite.config.ts` | Modified | Allow `vi.stubEnv` in Vitest mode for `VITE_GOOGLE_MAPS_API_KEY` |
| `apps/dfarm-super-admin/src/test/setup.ts` | Modified | Vitest placeholder Maps key + constructible `@googlemaps/js-api-loader` class mocks |
| `apps/dfarm-super-admin/src/test/dairyLocationPicker.test.tsx` | Modified | Verify both configured Maps state and empty-key offline fallback state |
| `apps/dfarm-super-admin/src/test/platformSettingsAndLocations.test.tsx` | Modified | Inherit constructible loader mock from `setup.ts` |

---

## 3. Complete Verification Matrix (Executed on `main` at `0bdfae7415427b3973e14993081baa1ede7d2315`)

### A. Local Clean-Environment Verification (Zero `.env` Secrets, Stripped `SUPABASE_*`, `VITE_GOOGLE_MAPS_API_KEY=""`, Clean `collection-app/dist`)

| Area / Command | Result | Details |
|---|---|---|
| `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS (`exit 0`)** | 0 TypeScript errors |
| `npm test --workspace=apps/dfarm-customer-app -- --ci` | **PASS** | `9/9` suites, `45/45` tests passed |
| `npm run lint --workspace=apps/dfarm-super-admin` | **PASS (`exit 0`)** | `0` errors (`137` pre-existing unused-var warnings across 77 files) |
| `npm test --workspace=apps/dfarm-super-admin` | **PASS** | `11/11` files, `51/51` tests passed (with `VITE_GOOGLE_MAPS_API_KEY=""`) |
| `npm run build --workspace=apps/dfarm-super-admin` | **PASS (`exit 0`)** | Production `tsc -b && vite build` clean |
| `npm run lint --workspace=apps/dfarm-dairy-admin` | **PASS (`exit 0`)** | `0` errors (`101` pre-existing warnings across 53 files) |
| `npm test --workspace=apps/dfarm-dairy-admin` | **PASS** | `6/6` files, `16/16` tests passed |
| `npm run build --workspace=apps/dfarm-dairy-admin` | **PASS (`exit 0`)** | `tsc -b && vite build` clean |
| `npm run lint --workspace=apps/dfarm-collection-app` | **PASS (`exit 0`)** | `0` errors (`266` pre-existing warnings across 89 files) |
| `npm run build --workspace=apps/dfarm-collection-app` | **PASS (`exit 0`)** | Clean rebuild after deleting `dist/` |
| `npm test --workspace=apps/dfarm-collection-app` | **PASS** | `17/17` files, `163/163` tests passed |
| `npm run build:backend` | **PASS (`exit 0`)** | Built `@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend` |
| `npm test` (`shared-types`, `shared-validation`) | **PASS (`exit 0`)** | `0` test files (`exit 0`); package `lint` clean (`0` errors) |
| `npm run lint --workspace=services/backend` | **PASS (`exit 0`)** | `0` errors (`5` warnings) |
| `npm run db:validate` | **PASS** | `26/26` passed, `0` failed, `0` skipped |
| `npm run --workspace=@dfarm/database test:emulation` | **PASS** | `9/9` passed, `0` failed, `0` skipped |
| `node scripts/ci-run-offline-lifecycle-suite.js` | **PASS** | `22/22` passed, `0` failed, `0` skipped |
| `node scripts/ci-run-offline-regression-suites.js` | **PASS** | `228/228` passed across `17/17` suites, `0` failed, `0` skipped (`clean-architecture.test.js` `9/9`) |

### B. Live PostgreSQL `17.12` (`server_version_num=170012`) CI Gate Verification (`postgres:17-alpine`)

| Gate Script | Suites | Tests | Pass | Fail | Skip | Notes |
|---|---|---:|---:|---:|---:|---|
| `node scripts/ci-pg17-bootstrap.js` | Bootstrap | — | **PASS** | 0 | 0 | Verified roles (`anon`, `authenticated`, `postgres`, `service_role`) & probe lifecycle |
| `node scripts/ci-run-db-pg17-gate.js` | 1 (`real-postgres-verification.test.js`) | 20 | **20** | 0 | 0 | Schema + RLS + numeric precision verified |
| `node scripts/ci-run-pg17-suites.js` (`RESTART-03`) | 5 | 53 | **53** | 0 | 0 | `5 + 4 + 7 + 26 + 11` subtests passed |
| `node scripts/ci-run-restart04-pg17.js` (`RESTART-04`) | 1 | 8 | **8** | 0 | 0 | Device auth & sync on PG17 |
| `node scripts/ci-run-restart05-pg17.js` (`RESTART-05`) | 3 | 29 | **29** | 0 | 0 | `10 + 9 + 10` passed; `0` leftover ephemeral DBs |
| `node scripts/ci-run-restart09-pg17.js` (`RESTART-09`) | 1 | 5 | **5** | 0 | 0 | Multi-tenant realtime outbox & SSE |
| `node scripts/ci-run-restart10-pg17.js` (`RESTART-10`) | 2 | 29 | **29** | 0 | 0 | `16 + 13` Union Bank two-tenant isolation |

*(Operational observation: during an earlier combined sequential stress run under Windows Docker Desktop checkpoint load where `CENTRAL_DATABASE_URL` was pre-exported before `RESTART-05`, `DeviceChallengeService` encountered one transient 5000ms query timeout in subtest 5; standalone `ci-run-restart05-pg17.js`, clean integrated `main` PG17 verification, and live GitHub Actions `RESTART-05` all passed `29/29` / `success` with 0 failures.)*

### C. Full-History Gitleaks Verification (`zricethezav/gitleaks:v8.21.2`)

- **Complete Mirror Scan (`--config .gitleaks.toml --gitleaks-ignore-path .gitleaksignore --log-opts="--all" --verbose --redact`):**
  - **`70` commits scanned -> `no leaks found` -> `exit 0`.**
- **Exact Rule-Only Audit (`.gitleaks.toml` WITHOUT `.gitleaksignore` across `70` commits):**
  - Reported exactly **`29`** matches corresponding 1-to-1 to the `29` entries in `.gitleaksignore`:
    - `2` owner-approved Google Maps findings (explicitly retained)
    - `27` synthetic/placeholder test-fixture ignores inside the rewritten history
  - **`0`** `.temp/` or `chrome-cdp` paths in any commit across `--all` (`bad_history_paths=0`).
  - **`0`** exposed `DF-SAN-2813` 64-hex token occurrences across `--all`.

### D. Live GitHub Actions CI Verification for `0bdfae7415427b3973e14993081baa1ede7d2315`

| Branch | Run ID | Workflow Name | Conclusion |
|---|---|---|---:|
| `main` | `46724439653` | `Secret Scanning (Gitleaks)` | **success** |
| `main` | `46724439670` | `DFarm Monorepo Frontend, Offline & Database CI Gates` (Frontend `142918387613`, Offline Backend `142918387553`, DB PG17 `142918387120`) | **success** |
| `main` | `46724439619` | `DFarm RESTART-09 PostgreSQL 17 Realtime Outbox Verification` | **success** |
| `main` | `46724439687` | `DFarm RESTART-10 PostgreSQL 17 Union Bank & Payment Isolation Gate` | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419163` | `Secret Scanning (Gitleaks)` | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419189` | `DFarm Monorepo Frontend, Offline & Database CI Gates` (Frontend `142918308577`, Backend `142918307944`, DB PG17 `142918308710`) | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419282` | `RESTART-03 PostgreSQL 17 Repository Verification` | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419270` | `RESTART-04 PostgreSQL 17 Device Sync & Security Gate` | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419067` | `RESTART-05 PostgreSQL 17 Migration Reconciliation Gate` | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419603` | `DFarm RESTART-09 PostgreSQL 17 Realtime Outbox Verification` | **success** |
| `fix/cloudflare-pages-production-deploy` | `46724419181` | `DFarm RESTART-10 PostgreSQL 17 Union Bank & Payment Isolation Gate` | **success** |

---

## 4. Non-CI Pre-Existing Observations Left Intentionally Untouched

1. **`REQ-14` (`services/backend/src/modules/employees/*` / `services/backend/tests/employee-payroll-phase16.test.js`):** Legacy module unreferenced by `apps/dfarm-dairy-admin`; not included in CI offline regression gates (`ECONNREFUSED` offline).
2. **`npm run lint --workspace=packages/database`:** Reports `1` pre-existing `no-unsafe-finally` ESLint finding in `packages/database/src/runner.ts:696` inside advisory-lock unlock error handling; intentionally preserved unchanged because CI validates `@dfarm/database` via `build`, `db:validate`, `test:emulation`, and PG17 suites (`20/20`), and modifying lock release behavior without requirement is unsafe.
3. **Oxlint & Backend ESLint Warnings:** Non-failing unused-variable/hook warnings (`137` in super-admin, `101` in dairy-admin, `266` in collection-app, `5` in backend; `0` errors across all apps).
