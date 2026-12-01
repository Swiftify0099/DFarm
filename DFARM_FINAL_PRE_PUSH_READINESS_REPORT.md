# DFARM — Final Pre-Push Audit, Gitleaks & CI Readiness Report

**Final Status:** **`NOT READY — BLOCKERS REMAIN`**

- **Repository:** `Swiftify0099/DFarm` (`visibility=public`, `default_branch=main`)
- **Active Branch:** `fix/cloudflare-pages-production-deploy`
- **Tracking Remote:** `origin/fix/cloudflare-pages-production-deploy`
- **Current HEAD (Preserved Merge Commit):** `25025af033c51e3b76f1953c5ad5e47630c95a89`
  - **Merge Parents:** `bc3dcd835868d5765217433fd5686724f5ade183` (`backup/fix-before-main-sync-20261201`) and `d62ba16eb4f8a65f158c089d42e3e78a5d984d50` (`origin/main`)
  - **Ancestry vs `origin/main`:** `0` behind, `36` ahead (`76` commits on `HEAD`, `77` across `--all`)
- **Audit Date:** `2026-12-01`
- **Target PG17 Cluster:** `dfarm-pg17-verify` (`postgres:17-alpine`, `127.0.0.1:55432`, `PostgreSQL 17.12 on x86_64-pc-linux-musl`, `server_version_num = 170012`)
- **Prior Bootstrap Report Audited:** [DFARM_PG17_SUPABASE_BOOTSTRAP_REPAIR_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PG17_SUPABASE_BOOTSTRAP_REPAIR_REPORT.md)

> [!IMPORTANT]
> **Audit Constraints Honored:**
> - Zero branch switches, resets, merge aborts, `git commit`, `git push`, `--amend`, or force-pushes were performed.
> - Merge commit `25025af033c51e3b76f1953c5ad5e47630c95a89` remains completely intact.
> - Zero production databases were accessed and zero production migrations or `MigrationRunner` rules were modified.
> - Existing test databases on `dfarm-pg17-verify` (including the 6 pre-existing `dfarm_r09_*` databases) were preserved untouched.
> - Zero raw secret values were printed or stored in logs or this report.

---

## 1. Repository State & Uncommitted PG17 Bootstrap Files (Phases 1 & 5)

### Git State Verification
| Check | Command | Observed Output |
|---|---|---|
| Active Branch | `git branch --show-current` | `fix/cloudflare-pages-production-deploy` |
| Full HEAD SHA | `git rev-parse HEAD` | `25025af033c51e3b76f1953c5ad5e47630c95a89` |
| Branch Sync | `git status --short --branch` | `## fix/cloudflare-pages-production-deploy...origin/fix/cloudflare-pages-production-deploy` (`0` ahead/behind) |
| Diff Integrity | `git diff --check` | Exit `0` (empty output; no conflict markers or whitespace errors) |
| Unmerged Paths | `git ls-files -u` | Empty (`0` unmerged paths) |
| Diff Stat | `git diff --stat` | `7 files changed, 104 insertions(+), 82 deletions(-)` |

### Uncommitted Files Inventory
1. **Modified Tracked PG17 Bootstrap / Runner Files (`7` files — intended for next commit):**
   - [docker-compose.pg17-verify.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/docker-compose.pg17-verify.yml) (`4` lines changed): mounts `./scripts/pg17-init:/docker-entrypoint-initdb.d:ro` and updates healthcheck to `pg_isready -h 127.0.0.1 -U postgres -d dfarm_central`.
   - [scripts/ci-pg17-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-pg17-bootstrap.js) (`154` lines changed): reads [01-supabase-compat-roles.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/01-supabase-compat-roles.sql) directly as single source of truth and exports `ensureDisposablePg17Bootstrap({ connectionString, verifyProbeDb, log })` for both CLI and runner invocation.
   - [scripts/ci-run-pg17-suites.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-pg17-suites.js): replaces `assertDisposablePg17Cluster` with `ensureDisposablePg17Bootstrap`.
   - [scripts/ci-run-restart04-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart04-pg17.js): replaces `assertDisposablePg17Cluster` with `ensureDisposablePg17Bootstrap`.
   - [scripts/ci-run-restart05-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart05-pg17.js): replaces `assertDisposablePg17Cluster` with `ensureDisposablePg17Bootstrap`.
   - [scripts/ci-run-restart09-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart09-pg17.js): replaces `assertDisposablePg17Cluster` with `ensureDisposablePg17Bootstrap`.
   - [scripts/ci-run-restart10-pg17.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-run-restart10-pg17.js): replaces `assertDisposablePg17Cluster` with `ensureDisposablePg17Bootstrap`.
2. **New Untracked PG17 Init SQL Files (`3` files under `scripts/pg17-init/` — intended for next commit):**
   - [scripts/pg17-init/01-supabase-compat-roles.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/01-supabase-compat-roles.sql)
   - [scripts/pg17-init/02-test-auth-uid-template.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/02-test-auth-uid-template.sql)
   - [scripts/pg17-init/lib/test-auth-uid.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/lib/test-auth-uid.sql)
3. **Untracked Audit Reports (`2` markdown files):**
   - [DFARM_PG17_SUPABASE_BOOTSTRAP_REPAIR_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_PG17_SUPABASE_BOOTSTRAP_REPAIR_REPORT.md)
   - [DFARM_FINAL_PRE_PUSH_READINESS_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_FINAL_PRE_PUSH_READINESS_REPORT.md) *(this report)*
4. **Excluded Local / Gitignored Files (MUST NOT be staged or committed):**
   - `.env`, `services/backend/.env`, `apps/dfarm-collection-app/.env`, `apps/dfarm-customer-app/.env`, `apps/dfarm-dairy-admin/.env`, `apps/dfarm-super-admin/.env`
   - `.temp/chrome-cdp/`, `hs_err_pid*.log`, `replay_pid*.log`, `tsconfig.tsbuildinfo`, `storage/`, `services/backend/storage/`, Android build/keystore outputs.

### Reproducibility Justification
Before this repair, `25025af` only passed on GitHub Actions because each workflow explicitly ran `node scripts/ci-pg17-bootstrap.js` prior to the `ci-run-*.js` runner. Cold-starting [docker-compose.pg17-verify.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/docker-compose.pg17-verify.yml) locally or invoking any of the 5 `ci-run-*.js` runners directly against a fresh PG17 container failed on `001_extensions_and_common.sql` (`role "authenticated" does not exist`) because no `/docker-entrypoint-initdb.d` scripts were mounted and the runners only checked `assertDisposablePg17Cluster()`. Both changes are required for reproducible fresh PG17 initialization and standalone CI runner execution.

---

## 2. PG17 Bootstrap Security Audit (Phase 2)

| Security Check | Verdict | Verified Evidence |
|---|---|---|
| Restricted to disposable test PostgreSQL | **PASS** | [pg17-safety-guard.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-safety-guard.js) & [pg17-test-auth-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-test-auth-bootstrap.js) enforce `NODE_ENV === 'test'`, `DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS === '1'`, permitted hosts (`127.0.0.1`, `localhost`, `postgres`, `postgres17`), non-TLS/non-cloud URLs, `server_version_num` in `170000..179999`, user `postgres`, and DB `dfarm_central`. Directly verified rejections for `NODE_ENV=production`, missing opt-in, `db.example.supabase.co`, and `sslmode=require`. SQL scripts also enforce `server_version_num` `170000..179999` and `current_database() IN ('dfarm_central', 'template1', ['postgres'])`. |
| No production migration files altered | **PASS** | `git status --short supabase/migrations` is empty; all active migrations remain unmodified. |
| No production `MigrationRunner` behavior weakened | **PASS** | `git status --short packages/database scripts/migrate.js` is empty; [packages/database/src/runner.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/runner.ts#L142-L150) enforces full PostgreSQL transactions, advisory locks, savepoints, and tracking sync whenever `NODE_ENV !== 'test'`, and never creates `auth` or `auth.uid()`. |
| Test-only `auth.uid()` cannot overwrite an existing function | **PASS** | [test-auth-uid.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-init/lib/test-auth-uid.sql) and [pg17-test-auth-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/pg17-test-auth-bootstrap.js) check `pg_proc` + `pg_namespace` (`auth.uid`) and use `CREATE FUNCTION` (never `CREATE OR REPLACE`). Verified on ephemeral DB `audit_native_auth` (`TEMPLATE template0` with pre-existing `auth.uid()` returning `11111111-1111-1111-1111-111111111111`): `bootstrapDisposableTestAuthOnUrl` returned `{"created":false,"preservedExisting":true}` and preserved the original return value. |
| Platform roles have only required privileges | **PASS** | Audit of `supabase/migrations/*.sql` confirmed role targets are strictly `PUBLIC, anon, authenticated, postgres, service_role`. Verified via `pg_roles` on both `dfarm-pg17-verify` and fresh container `dfarm-pg17-audit-repro`: `anon` (`NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS`), `authenticated` (`NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER NOBYPASSRLS`), `service_role` (`NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOSUPERUSER BYPASSRLS`), `postgres` (`SUPERUSER CREATEDB CANLOGIN`). |
| `service_role` `BYPASSRLS` isolated to test cluster | **PASS** | PostgreSQL roles are cluster-scoped; creation/alteration of `service_role` (`NOLOGIN`, `NOSUPERUSER`, `BYPASSRLS`) is gated to the disposable local/CI PG17 test cluster via both JS host/env/TLS/DB guards and SQL version/DB guards. |
| No passwords or credentials added to tracked files | **PASS** | Inspected full `git diff` and all `scripts/pg17-init/` SQL files; only `placeholder_ci_pg17_test_password` (already in `docker-compose.pg17-verify.yml` & CI workflows) appears in test docs/compose. Gitleaks `--no-git` scan of all PG17 modified/new files returned `0` findings (`EXIT=0`). |
| Initialization works on a fresh PG17 container | **PASS** | Tested cold startup on ephemeral `postgres:17-alpine` container (`dfarm-pg17-audit-repro`, `127.0.0.1:55433`, removed afterward) with `./scripts/pg17-init:/docker-entrypoint-initdb.d:ro`: all 4 roles created with exact attributes, `auth.uid()` created on `dfarm_central` and `template1`, `template0` left untouched, and `001_extensions_and_common.sql` applied cleanly to a freshly created database (`audit_fresh_db`). |
| Existing test database state not silently deleted | **PASS** | Verified on `dfarm-pg17-verify` before and after all PG17 runs: all 6 pre-existing `dfarm_r09_*` databases (`dfarm_r09_a_d9928c2f`, `dfarm_r09_a_e07f11aa`, `dfarm_r09_b_d9928c2f`, `dfarm_r09_b_e07f11aa`, `dfarm_r09_ctrl_d9928c2f`, `dfarm_r09_ctrl_e07f11aa`) remain intact and no stray test databases or roles were left behind. |

---

## 3. PostgreSQL 17.12 Verification Evidence (Re-Executed Live)

All five CI PG17 gate runners and [ci-pg17-bootstrap.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/ci-pg17-bootstrap.js) were re-executed sequentially against `dfarm-pg17-verify` (`127.0.0.1:55432`, PostgreSQL `17.12` / `server_version_num = 170012`) with `NODE_ENV=test`, `DFARM_ALLOW_DISPOSABLE_PG17_MUTATIONS=1`, `REQUIRE_REAL_POSTGRES=1`, `TEST_REAL_POSTGRES=1`, `DATABASE_TLS_MODE=disable`.

| Gate / Command | Suite(s) Verified | Executed | Pass | Fail | Skip | Cancelled | Exit | Status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `node scripts/ci-pg17-bootstrap.js` | Preflight, roles, `auth.uid()` (`created=false`), probe DB (`dfarm_bootstrap_probe_a51cd05c`) | — | — | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart04-pg17.js` | `restart04-real-postgres-device-sync.test.js` *(final RESTART-04 verification)* | **8** | **8** | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | `restart03-real-postgres.test.js` | 5 | 5 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | `restart032-real-postgres.test.js` | 4 | 4 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | `restart033-real-postgres-repositories.test.js` | 7 | 7 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | `customer-ledger-accounting.test.js` | 26 | 26 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-pg17-suites.js` | `concurrent-idempotency-financial.test.js` | 11 | 11 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart05-pg17.js` | `restart05-migration-reconciliation.test.js` | 10 | 10 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart05-pg17.js` | `restart051-migration-safety.test.js` | 9 | 9 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart05-pg17.js` | `restart05-real-postgres-migrations.test.js` | 10 | 10 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart09-pg17.js` | `restart09-tenant-realtime-outbox.test.js` | 5 | 5 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart10-pg17.js` | `restart10-union-bank-tenant-isolation-unit.test.js` | 16 | 16 | 0 | 0 | 0 | `0` | **PASS** |
| `node scripts/ci-run-restart10-pg17.js` | `restart10-union-bank-tenant-isolation.test.js` | 13 | 13 | 0 | 0 | 0 | `0` | **PASS** |
| **Total Across All 5 PG17 CI Runners** | **12 suite executions** | **124** | **124** | **0** | **0** | **0** | **0** | **PASS** |

- **Post-test cluster verification (`dfarm-pg17-verify`):** Confirmed zero stray per-test roles (`anon`, `authenticated`, `postgres`, `service_role` only) and zero leftover test databases beyond `dfarm_central`, `postgres`, `template0`, `template1`, and the 6 pre-existing `dfarm_r09_*` databases.

---

## 4. Gitleaks Full-History & Working-Tree Scan (Phase 3)

Executed using exact CI scanner version **`gitleaks v8.21.2`** (via isolated Docker container `zricethezav/gitleaks:v8.21.2` mounting the repository read-only) with [`.gitleaks.toml`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.gitleaks.toml), [`.gitleaksignore`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.gitleaksignore), and `--redact=100`, matching [`.github/workflows/secret-scan.yml`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/secret-scan.yml).

### 4.1 Summary by Required Scan Category

| Category | Scan Target & Flags | Findings | Exit | Status |
|---|---|---:|---:|---|
| **1a. Current Working Tree (Tracked + Uncommitted PG17 files)** | `--no-git` across `HEAD` archive overlaid with all 7 modified files + `scripts/pg17-init/` + `DFARM_PG17_SUPABASE_BOOTSTRAP_REPAIR_REPORT.md` | **0** | `0` | **CLEAN** |
| **1b. PG17 Bootstrap Repair Files Only** | `--no-git` across the 7 modified files + `scripts/pg17-init/` + PG17 report | **0** | `0` | **CLEAN** |
| **1c. Gitignored Local-Only Workspace Files** *(never tracked)* | `--no-git` across `.env*` & `.temp/` on disk | **79** | `1` | **LOCAL ONLY (GITIGNORED)** |
| **1d. CI Tracked `.temp`/Profile Guard** | `git ls-files \| grep -E '(^\.temp/\|chrome-cdp\|chrome-profile\|Default/Network/Cookies\|Default/Login Data)'` | **0** | `0` | **PASS** |
| **2. Current `HEAD` (`25025af`)** | `git archive HEAD` + `--no-git --config .gitleaks.toml` | **0** | `0` | **CLEAN** |
| **3a. Historical Git History (CI Parity w/ `.gitleaksignore`)** | `gitleaks detect --source . --config .gitleaks.toml --redact=100` (`76` commits on `HEAD`) | **16** | `1` | **FAILS CI (UNSUPPRESSED HISTORY)** |
| **3b. Historical Git History (Without `.gitleaksignore`)** | Same scan with `.gitleaksignore` temporarily absent (`64` commits with diffs scanned) | **43** | `1` | `27` suppressed + `16` active |

#### Details of Gitignored Local-Only Files (`79` findings in 1c)
All `79` findings in the untracked working-tree check live strictly in local gitignored files excluded from Git tracking:
- `.env` (`4` hits: `generic-api-key` lines `25`, `32`, `33`; `gcp-api-key` line `60`)
- `services/backend/.env` (`3` hits: `generic-api-key` lines `26`, `36`, `37`)
- `apps/dfarm-super-admin/.env` (`1` hit: `gcp-api-key` line `8`)
- `.temp/chrome-cdp/**` (`71` hits: `61` `gcp-api-key` hits in `Default/shared_proto_db/000003.log`, `1` in `Cache_Data/f_000003`, `4` in Adobe Acrobat extension files, `1` in `Default/Preferences`, `2` in `Default/Secure Preferences`, `2`+`1`=`3` in McAfee WebAdvisor `background.js`).

### 4.2 Verified False Positives & Temporary Placeholder Ignores
- **Permanent Narrow Allowlists in `.gitleaks.toml` (`9` `[[rules.allowlists]]` blocks with `condition = "AND"`):** Cover `13` historical false positives (public `keyReference = 'key-sface128-v1'` in `Aes256GcmBiometricEncryptor.{ts,js}`, public Git SHA/branch strings in `DFARM_FIX02_*` docs, org UUID `65190859-c8e2-4a06-b862-5ed7ad8628cb` in `06_DAIRY_ADMIN_PENDING_QUEUE_ROOT_CAUSE.md`, and 5 sample `idempotencyKey` doc examples), plus 5 explicit placeholder regexes (`eyJ...supabase-demo...`, `ba9dcdcdfcXX`, `AIzaSyYourActual...`, `placeholder_...`, `your-...`).
- **Temporary Historical Synthetic/Placeholder Ignores in `.gitleaksignore` (`27` exact fingerprints, verified by `43 - 16 = 27`):** Cover already-remediated synthetic hex/JWT test fixtures and truncated doc stubs (`1` in `c67dbb94`, `9` in `e0428359`, `4` in `e638850f`, `1` in `6a3b890c`, `10` in `57777593`, `2` in `2a57b0de` superseded `dfarm-restart10-postgres17.yml:55-56`).

### 4.3 Real Historical Exposed Credentials / Tokens Requiring Revocation & Purge (`16` Active Findings)

| Count | Rule ID | Commit SHA | Historical File(s) & Line(s) | Exposure & Required Operator Action |
|---:|---|---|---|---|
| **2** | `gcp-api-key` | `110b899711ca68ca94cc75a256fc5f410f412431` / `c3b1a2491666082569d1bf806aec060d0cd626fc` | `apps/dfarm-super-admin/.env.example:23`, `docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47` | **Real Google Maps API Key** (redacted in `HEAD`). **Revoke/rotate in GCP Console**, restrict replacement key by HTTP referrer & Maps APIs, update Cloudflare Pages & local `.env`, and purge from Git history. |
| **3** | `generic-api-key` | `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` | `apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx:85`, `mockBackend.ts:1088,1100` | **`DF-SAN-2813` Dairy Admin Activation Token** (removed from `HEAD`). **Audit/revoke in live `dairy_admin_invitations`** and purge from Git history. |
| **11** | `generic-api-key` | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Cache/Cache_Data/f_000003:943`, `Preferences:1`, `Secure Preferences:1` (x2), Adobe Acrobat extension (4), McAfee WebAdvisor `background.js:23` (x3) | **Tracked Chrome CDP Profile/Cache/Extension Blobs** (`1,805` files historically in `e638850f`; `0` tracked in `HEAD`). **Audit Google/OAuth/dashboard sessions & rotate any exposed tokens**, purge `--path .temp/` via `git-filter-repo`, and request GitHub Support purge of read-only PR refs (`refs/pull/1..8/head`). |

---

## 5. Complete Local CI Readiness Results (Phase 4)

### 5.1 Builds, Typecheck, Database & Offline Core Suites

| Check / Command | Scope | Pass / Total | Fail | Skip | Exit | Result |
|---|---|---:|---:|---:|---:|---|
| `npm run build:backend` | `@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`, `@dfarm/backend` (`tsc`) | — | 0 | 0 | `0` | **PASS** |
| `npm run typecheck --workspace=apps/dfarm-customer-app` | `apps/dfarm-customer-app` (`tsc --noEmit`) | — | 0 | 0 | `0` | **PASS** |
| `npm run db:validate` | `migration-catalog.test.js` (13) + `schema-validation.test.js` (13) | **26/26** | 0 | 0 | `0` | **PASS** |
| `npm run db:test` *(offline default)* | 3 active suites (`35/35`) + 1 skipped (`real-postgres-verification.test.js` `# SKIP`) | **35/35** *(active)* | 0 | **1 suite skipped** | `0` | **PASS (with 1 conditional `# SKIP` not counted as pass)** |
| `real-postgres-verification.test.js` *(manual PG17 probe)* | Probed against isolated migrated PG17 DB (`dfarm_dbpkg_audit_probe`, dropped) | **17/20** | **3** | 0 | `1` | **FAIL** *(legacy pre-`039` `milk_collections.organization_id` NOT NULL & pre-`037` query schema mismatch)* |
| `node scripts/ci-run-offline-lifecycle-suite.js` | `restart037-pool-lifecycle.test.js` | **22/22** | 0 | 0 | `0` | **PASS** |
| `services/backend/tests/main-sync-repair-regressions.test.js` | Biometric ONNX fail-closed, repo isolation, directory & idempotency (`pg-mem`) | **10/10** | 0 | 0 | `0` | **PASS** |
| `npm test --workspace=apps/dfarm-customer-app` | Customer app Jest (`9` suites, includes `face-enrollment-repair.test.ts` & `face-models.test.ts`) | **45/45** | 0 | 0 | `0` | **PASS** |
| `npm test --workspace=apps/dfarm-super-admin` | Super Admin Vitest (`11` files) | **50/50** | 0 | 0 | `0` | **PASS** |
| `npm test --workspace=apps/dfarm-dairy-admin` | Dairy Admin Vitest (`6` files) | **16/16** | 0 | 0 | `0` | **PASS** |
| `npm test --workspace=apps/dfarm-collection-app` | Collection App Vitest (`17` files) | **163/163** | 0 | 0 | `0` | **PASS** |

### 5.2 Biometric & Tenant Isolation Backend Suites (Offline `NODE_ENV=test`)

| Suite (`node --test --test-reporter=tap`) | Pass / Total | Fail | Skip | Exit | Result |
|---|---:|---:|---:|---:|---|
| [biometric-engine.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/biometric-engine.test.js) | **21/21** | 0 | 0 | `0` | **PASS** |
| [face-biometric-and-tenant-isolation-e2e.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/face-biometric-and-tenant-isolation-e2e.test.js) | **8/8** | 0 | 0 | `0` | **PASS** |
| [face-biometric-and-search-e2e.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/face-biometric-and-search-e2e.test.js) | **7/7** | 0 | 0 | `0` | **PASS** |
| [customer-face-biometrics-update-resolution.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/customer-face-biometrics-update-resolution.test.js) | **8/8** | 0 | 0 | `0` | **PASS** |
| [face-1n-recognition-customer-ledger-e2e.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/face-1n-recognition-customer-ledger-e2e.test.js) | **9/9** | 0 | 0 | `0` | **PASS** |
| [customer-face-api-404-network-fix.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/customer-face-api-404-network-fix.test.js) | **38/38** | 0 | 0 | `0` | **PASS** |
| [restart03-tenant-isolation-and-ownership.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart03-tenant-isolation-and-ownership.test.js) | **18/18** | 0 | 0 | `0` | **PASS** |
| [restart032-operational-repository-isolation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart032-operational-repository-isolation.test.js) | **17/17** | 0 | 0 | `0` | **PASS** |
| [restart04-device-auth-and-route-security.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart04-device-auth-and-route-security.test.js) | **5/5** | 0 | 0 | `0` | **PASS** |
| [restart09-outbox-isolation-unit.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart09-outbox-isolation-unit.test.js) | **8/8** | 0 | 0 | `0` | **PASS** |
| [restart10-union-bank-tenant-isolation-unit.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation-unit.test.js) | **16/16** | 0 | 0 | `0` | **PASS** |
| [tenant-database-isolation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/tenant-database-isolation.test.js) | **7/7** | 0 | 0 | `0` | **PASS** |
| [super-admin-tenant-database-control.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/super-admin-tenant-database-control.test.js) | **8/8** | 0 | 0 | `0` | **PASS** |
| [clean-architecture.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/clean-architecture.test.js) | **9/9** | 0 | 0 | `0` | **PASS** |
| [restart-postpush-gaps.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart-postpush-gaps.test.js) | **15/17** | **2** | 0 | `1` | **FAIL** *(Subtest 3 + parent; biometric/tenant isolation subtests `1`, `2`, `4.1`–`4.11`, `5` all passed)* |

#### Exact Root Cause of `restart-postpush-gaps.test.js` Failure
In [restart-postpush-gaps.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart-postpush-gaps.test.js#L585-L689), Subtest 3 seeds November 2026 milk collections (`2026-11-10`) and debits (`2026-11-12T10:00:00Z`), calls `POST /api/v1/payments` (`123.45`, which inserts `PAYOUT_SETTLEMENT_DEBIT` with `created_at = NOW()` = **`2026-12-01`**), and then calls `POST /api/v1/bills/generate` for hardcoded `periodStart: '2026-11-01', periodEnd: '2026-11-30'`. Because the wall clock rolled over to December 1, 2026, the payment falls outside the November 2026 query window, yielding `netPayableAmount = 348.15` instead of `224.7`.

---

## 6. GitHub Actions CI Readiness (Phase 6)

### 6.1 Configured Workflows & Observed Status on Remote `25025af`
Queried via GitHub REST API for `Swiftify0099/DFarm` (`25025af033c51e3b76f1953c5ad5e47630c95a89`, `2026-12-01T09:42:42Z`):

| Workflow File | Name | Category | Run ID (`25025af`) | Conclusion | Triggers |
|---|---|---|---|---|---|
| [.github/workflows/secret-scan.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/secret-scan.yml) | Secret Scanning (Gitleaks) | Secret Scan | [`46619221298`](https://github.com/Swiftify0099/DFarm/actions/runs/46619221298/job/142544234922) | **`failure`** *(Step 3: Gitleaks)* | `push` (`main`, `fix/cloudflare-pages-production-deploy`, `feature/**`), `pull_request` (`main`, `fix/cloudflare-pages-production-deploy`) |
| [.github/workflows/dfarm-restart03-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart03-postgres17.yml) | RESTART-03 PostgreSQL 17 Repository Verification | Build/Validate/Offline/PG17 | [`46619221576`](https://github.com/Swiftify0099/DFarm/actions/runs/46619221576/job/142544236126) | **`success`** | `pull_request` (`main`, `fix/...`), `push` (`fix/...`), `workflow_dispatch` |
| [.github/workflows/dfarm-restart04-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart04-postgres17.yml) | RESTART-04 PostgreSQL 17 Device Sync & Security Gate | Build/Validate/PG17 | [`46619221269`](https://github.com/Swiftify0099/DFarm/actions/runs/46619221269/job/142544235031) | **`success`** | `pull_request` (`main`, `fix/...`), `push` (`fix/...`), `workflow_dispatch` |
| [.github/workflows/dfarm-restart05-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart05-postgres17.yml) | RESTART-05 PostgreSQL 17 Migration Reconciliation Gate | Build/Validate/PG17 | [`46619221762`](https://github.com/Swiftify0099/DFarm/actions/runs/46619221762/job/142544236820) | **`success`** | `pull_request` (`main`, `fix/...`), `push` (`fix/...`), `workflow_dispatch` |
| [.github/workflows/dfarm-restart09-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart09-postgres17.yml) | DFarm RESTART-09 PostgreSQL 17 Realtime Outbox Verification | Build/Validate/Unit/PG17 | [`46619221382`](https://github.com/Swiftify0099/DFarm/actions/runs/46619221382/job/142544235802) | **`success`** | `push` / `pull_request` (`fix/...`, `main`), `workflow_dispatch` |
| [.github/workflows/dfarm-restart10-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart10-postgres17.yml) | DFarm RESTART-10 PostgreSQL 17 Union Bank & Payment Isolation Gate | Build/Validate/Unit/PG17 | [`46619221307`](https://github.com/Swiftify0099/DFarm/actions/runs/46619221307/job/142544235970) | **`success`** | `push` / `pull_request` (`fix/...`, `main`), `workflow_dispatch` |

- **Uncommitted PG17 Bootstrap Status on GitHub Actions:** **NOT YET RUN** (the uncommitted PG17 bootstrap edits exist locally atop `25025af` and have not been committed/pushed).
- **Branch Protection / Rulesets:** GitHub REST API reports `protected=False` and `0` branch rulesets on both `main` and `fix/cloudflare-pages-production-deploy` (note: unauthenticated API cannot view private admin settings if any, though status checks still execute automatically on `push`/`pull_request`).
- **Missing Workflows / CI Coverage Gaps:**
  1. **No general monorepo / frontend / offline regression CI workflow:** None of the 6 workflows execute `apps/dfarm-customer-app` (`tsc --noEmit` or Jest), `apps/dfarm-super-admin` / `apps/dfarm-dairy-admin` / `apps/dfarm-collection-app` builds or Vitest suites, `npm run lint`, or offline backend security suites (`main-sync-repair-regressions.test.js`, `restart-postpush-gaps.test.js`, `biometric-engine.test.js`, etc.).
  2. **Node version mismatch:** `dfarm-restart03/04/05-postgres17.yml` still run `node-version: "20"`, whereas [package.json](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/package.json) declares `"engines": { "node": ">=22.0.0", "npm": ">=10.0.0" }` (`09`/`10` use Node `22`).

---

## 7. Remaining Blockers

1. **[P0 — Blocker] Active GitHub `Secret Scanning (Gitleaks)` CI Failure (`16` Unsuppressed Historical Exposures):**
   `secret-scan.yml` fails on `25025af` (Run `46619221298`) and will fail on any push to `fix/cloudflare-pages-production-deploy` until the repository owner completes:
   - GCP Console revocation/rotation and HTTP-referrer/API restriction for the exposed Google Maps API key (`110b8997`, `c3b1a249`),
   - Google/OAuth/dashboard session review & token rotation for `.temp/chrome-cdp/` (`e638850f`),
   - Live `dairy_admin_invitations` verification/revocation for `DF-SAN-2813` (`74f2596c`), and
   - Approved `git-filter-repo` history cleanup across all 4 branches + GitHub Support cache/PR-ref purge (`refs/pull/1..8/head`).
2. **[Blocker] Failing Backend Test on Wall-Clock Month Rollover (`2026-12-01`):**
   `services/backend/tests/restart-postpush-gaps.test.js` Subtest 3 fails (`348.15 !== 224.7`, exit `1`) because `POST /api/v1/payments` records `created_at = NOW()` (`2026-12-01`) while `POST /api/v1/bills/generate` queries `2026-11-01..2026-11-30`. *(Additionally, `packages/database/tests/real-postgres-verification.test.js` fails 3/20 tests when `TEST_REAL_POSTGRES=1` is forced against migrated PG17 due to legacy pre-`039` schema expectations.)*
3. **[CI Coverage Gap] Missing Frontend & Offline Backend Regression Workflow:**
   Customer app typecheck/Jest, web app builds/Vitest, and offline backend regression suites are verified locally only and lack a `.github/workflows/*.yml` gate.

---

## 8. Exact Safe Commands for Next Commit & Push

> [!WARNING]
> **Do NOT push before reviewing the blockers above.** Pushing before resolving `DF-003` will keep `Secret Scanning (Gitleaks)` failing on GitHub Actions, and `restart-postpush-gaps.test.js` should be fixed in its own separate repair commit before merging to `main`.
> Never run `git add -A` or `git add .`, never amend `25025af`, and never commit `.env*` or `.temp/`.

### Step A — Stage & Commit ONLY the Verified PG17 Bootstrap Repair (Preserving `25025af`)
```powershell
# 1. Confirm branch and preserved merge commit 25025af
git branch --show-current
git rev-parse HEAD

# 2. Stage ONLY the verified PG17 bootstrap repair files (plus PG17 report if tracking docs)
git add `
  docker-compose.pg17-verify.yml `
  scripts/ci-pg17-bootstrap.js `
  scripts/ci-run-pg17-suites.js `
  scripts/ci-run-restart04-pg17.js `
  scripts/ci-run-restart05-pg17.js `
  scripts/ci-run-restart09-pg17.js `
  scripts/ci-run-restart10-pg17.js `
  scripts/pg17-init/01-supabase-compat-roles.sql `
  scripts/pg17-init/02-test-auth-uid-template.sql `
  scripts/pg17-init/lib/test-auth-uid.sql `
  DFARM_PG17_SUPABASE_BOOTSTRAP_REPAIR_REPORT.md

# 3. Verify staged files contain ZERO .env or .temp entries and clean diff
git diff --cached --stat
git diff --cached --check
git status --short --branch

# 4. Create a NEW commit on top of 25025af (NEVER --amend)
git commit -m "fix(ci): automate reproducible PG17 test role and auth.uid() bootstrap"

# 5. Verify merge commit 25025af is preserved as parent
git log --oneline --decorate -3
```

### Step B — Safe Push (After Blocker Disposition / Approval)
```powershell
# Fast-forward / normal push only (NEVER --force or --force-with-lease before history rewrite)
git push origin fix/cloudflare-pages-production-deploy
```
