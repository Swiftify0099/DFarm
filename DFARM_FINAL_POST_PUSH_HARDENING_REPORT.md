# DFarm Final Post-Push Hardening Report

- **Repository:** `Swiftify0099/DFarm`
- **Branch:** `fix/cloudflare-pages-production-deploy`
- **Reconciliation Baseline:** Remote `HEAD = 017a6aede68a55d887bd9e9dae2ea3e2606d3fd5` (`parent: bf9c19f15dedd5a9a5979829659948465c1b4726`) + Local Post-Push Hardening & Final Blocker Fixes
- **Date:** `2026-11-29`
- **Reconciled Companion Reports:**
- [DFARM_MASTER_33_ISSUES_CONSOLIDATED_REMEDIATION_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_MASTER_33_ISSUES_CONSOLIDATED_REMEDIATION_REPORT.md)
- [DFARM_RESTART_01_MASTER_ISSUE_REGISTER.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_RESTART_01_MASTER_ISSUE_REGISTER.md)

---

## 1. Actual Local & Remote Git State

| Check / Command | Observed Output |
| :--- | :--- |
| `git branch --show-current` | `fix/cloudflare-pages-production-deploy` |
| `git rev-parse HEAD` (Local `HEAD`) | `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5` |
| `git ls-remote origin refs/heads/fix/cloudflare-pages-production-deploy` | `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5` |
| Parent of `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5` | `bf9c19f15dedd5a9a5979829659948465c1b4726` |
| Local vs Remote Baseline Relationship | Remote already contains `MASTER-CONSOLIDATED-33` at `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5`. Local working tree holds only our uncommitted post-push hardening edits (`git commit`/`push`/history rewrite intentionally NOT executed). |
| Remote Branch Inventory (`git ls-remote origin`) | `4` remote branches: `main` (`d62ba16eb4f8a65f158c089d42e3e78a5d984d50`), `feature/cloudflare-pages-deployment` (`9cd42bc9a43d55e8772af9edd121d8dbb64b05e3`), `dfarm_customer_app_init` (`e638850f196b758736237b9119a40ee977586a39`), `fix/cloudflare-pages-production-deploy` (`017a6aede68a55d887bd9e9dae2ea3e2606d3fd5`). `0` tags. |
| Remote PR Ref Inventory (`git ls-remote origin`) | `8` PR head refs: `refs/pull/1..8/head` (`5cca96c4`, `cbeb426c`, `7fb85d49`, `66ee7d3b`, `b2cdd08f`, `9cd42bc9`, `3fff970b`, `53d23448`). |
| Tracked `.temp/` Artifact Check (`git ls-files .temp`) | `TRACKED_TEMP_COUNT=0` (`.gitignore` lines `140`–`166` explicitly ignore `.temp/`, `chrome-cdp/`, `chrome-profile/`, `Default/Network/Cookies*`, `Default/Preferences`, `Default/Secure Preferences`, etc.). |

---

## 2. Exact Commit SHA

- **Pushed Remote `HEAD` SHA:** `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5` (`feat: add hardware drivers, collection app workspace components, and backend build outputs`)
- **Parent Commit SHA:** `bf9c19f15dedd5a9a5979829659948465c1b4726`
- **Local Uncommitted Post-Push Hardening Overlay:** Applied directly atop `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5` (zero commits, pushes, resets, or history rewrites executed).

---

## 3. Changed Files & Modifications (Local Post-Push Hardening)

| File / Path | Status | Summary of Verified Modification |
| :--- | :---: | :--- |
| [.github/workflows/dfarm-restart09-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart09-postgres17.yml) & [.github/workflows/dfarm-restart10-postgres17.yml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.github/workflows/dfarm-restart10-postgres17.yml) | Modified | Replaced static `TENANT_DB_ENCRYPTION_KEY` / `CREDENTIAL_ENCRYPTION_KEY` (and `RESTART-09` `JWT_SECRET`) in workflow `env:` with per-run `openssl rand -hex 32` masked with `::add-mask::` via `$GITHUB_ENV` without printing secret material (CI re-run pending push). |
| [.gitleaksignore](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.gitleaksignore) | Modified | Documented and synced header count across all `27` synthetic test/placeholder/superseded RESTART-10 CI key fingerprints (`25` prior synthetic entries + `2` `2a57b0de2225ea080eba005cc74fe7c8c8d40609:.github/workflows/dfarm-restart10-postgres17.yml:generic-api-key:55` and `56`); left all `16` real/sensitive historical findings unsuppressed. |
| [apps/dfarm-customer-app/.gitignore](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/.gitignore) | Modified | Added `dist/` and `.expo/` ignore entries. |
| `apps/dfarm-customer-app/dist/**` (`44` files) | Deleted | Removed `44` stale pre-`RESTART-02` Expo web export bundle files from Git tracking (`src/` and `__tests__/` have `0` imports; `scripts/dev-server.js` and `scripts/visual-qa-splash.js` DO reference `apps/dfarm-customer-app/dist`, so callers of those local helper scripts must run `npx expo export -p web` first). |
| `apps/dfarm-super-admin/src/services/mockBackend.ts` & `seedData.ts` | Deleted | Removed dead prototype mock backend (`SYNTHETIC_DF_SAN_2813_MOCK_TOKEN`) and seed data modules completely after verifying `0` production runtime imports. |
| [apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx) | Modified | Removed `'123456'` OTP fallback in `handleInstantQuickActivate` (now transitions to OTP entry + surfaces honest error when `!code`) and replaced hardcoded `'7507495615'` mobile fallback with `'—'`. |
| [apps/dfarm-super-admin/src/features/dairies/CreateDairyModal.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/features/dairies/CreateDairyModal.tsx) | Modified | Removed hardcoded `'warna'` / `'65190859-c8e2-4a06-b862-5ed7ad8628cb'` duplicate-dairy fallback and added `setDuplicateExistingId(null)` in `handleClose` so closing resets stale conflict navigation state. |
| [apps/dfarm-super-admin/src/test/fixtures/superAdminFixtures.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/test/fixtures/superAdminFixtures.ts) + `apps/dfarm-super-admin/src/test/*` | Added / Modified | Isolated Vitest-only test fixtures and restored full UI/client assertion coverage across all `8` legacy mock-using specs (`auth`, `adminTransfer`, `auditAndSecurity`, `dairyManagement`, `reportsAndMonitoring`, `hardwareAndAmc`, `platformSettingsAndLocations`, `policyManagement`) against real `apiClient` + `fetch` spies. |
| [apps/dfarm-super-admin/src/test/noMockFallback.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/test/noMockFallback.test.tsx) | Added | Direct regression tests proving `ActivationPage` fails closed on `DF-SAN-2813`, `DairyActivationModal` rejects static `'123456'` OTP / hardcoded mobile, `CreateDairyModal` navigates on `409 existingDairyId` & resets state on close, and `LoginPage` surfaces API errors & rejects `'555555'`. |
| [apps/dfarm-dairy-admin/src/test/api-fail-closed.test.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/test/api-fail-closed.test.ts) | Added | Direct regression test verifying `dfarm-dairy-admin` API surface fails closed on HTTP `503`/errors rather than substituting mock arrays or zeros. |
| [apps/dfarm-collection-app/src/test/hardware-drivers.test.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/test/hardware-drivers.test.ts) | Modified | Added disconnected hardware driver state regression tests (Scale/Analyzer/RFID idle/unconnected reporting honest disconnected status). |
| [biometric.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.routes.ts), [biometric.controller.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.controller.ts), [biometric.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.service.ts), [biometric.repository.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.repository.ts) | Modified | Added `UserRole.DAIRY_ADMIN` + `requireOrganizationAccess`, validated `X-Dairy-Tenant-Id`/`X-Dairy-Id`/`X-Organization-Id` forwarding with `SUPER_ADMIN` (`biometrics:manage`) + tenant mapping checks and `PLATFORM_OPERATOR` denial, normalized `organizationId` to close empty-string bypasses (`400 SUPER_ADMIN_TARGET_ORG_REQUIRED` when `SUPER_ADMIN` targets federation UUID without selection), enforced customer self-only checks, and eliminated central Supabase/admin DB fallbacks in favor of `getStrictTenantDb` + `isVerifiedTenantTransactionClient`. |
| [services/backend/src/modules/customers/customer.repository.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/customers/customer.repository.ts) | Modified | Removed central `query(...)` and Supabase fallbacks across `getCustomerById`, `findById`, `executeSql`, `findByMobile`, and `create`; enforced strict tenant DB resolution; propagated DB/connection errors from `customer_addresses` and `customer_milk_categories` queries in `findById` instead of swallowing them; split correlated `json_agg` subqueries for PG17 & `pg-mem` compatibility. |
| [services/backend/src/presentation/routes/bills.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/bills.routes.ts) & [services/backend/src/modules/billing/billing.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/billing/billing.service.ts) | Modified | Excluded `'COLLECTION_REVERSAL_DEBIT'` and `COALESCE(reference_entity, '') <> 'MILK_COLLECTION'` rows from `ledger_transactions` `other_debits`/`other_credits` sums in both `POST /bills/generate` and `BillingService` (`generateBills`, `adjustBill`, `calculateCustomerStatementPreview`); unified `BillingService` onto integer paise math, `'ADJUSTED'` collection inclusion, `CUSTOMER_INCENTIVE_CREDIT`/`CUSTOMER_ADVANCE_DEBIT`/`PAYOUT_SETTLEMENT_DEBIT` handling, deduction replay (`OR applied_bill_id = $5`), and `monthly_bill_items` inserts. |
| [services/backend/src/infrastructure/database/TenantDatabaseManager.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/TenantDatabaseManager.ts) | Modified | Added `verifiedTenantTxClients` (`WeakMap` + `isVerifiedTenantTransactionClient`) plus `pg-mem`-only test-double compatibility (`FOR UPDATE OF` stripping & `pgmem_hex_to_bytea` inside `createIsolatedMemoryDatabase`, zero effect on physical PostgreSQL). |
| `services/backend/dist/**` | Modified | Rebuilt backend TypeScript compilation artifacts (`npm run build`). |
| [services/backend/tests/restart-postpush-gaps.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart-postpush-gaps.test.js), [restart033-real-postgres-repositories.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart033-real-postgres-repositories.test.js), [customer-ledger-accounting.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/customer-ledger-accounting.test.js) | Added / Modified | Added `17` offline TAP checks in `restart-postpush-gaps.test.js` covering strict biometric/customer isolation (`4.1`–`4.11`), `BillingService` double-count/preview/replay/ledger parity (`Part 5`), `/collections/transactions/:id/adjust`, and `/bills`/`/payments`/`/reports`; appended Test 6 in `restart033-real-postgres-repositories.test.js` & Test 24 in `customer-ledger-accounting.test.js` for real PG17 verification upon CI push. |
| [services/backend/tests/restart10-union-bank-tenant-isolation.test.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/restart10-union-bank-tenant-isolation.test.js) | Modified | Replaced static `'0123456789abcdef...'` key fallback at line `255`–`257` with runtime `crypto.randomBytes(32).toString('hex')` (verified at source level; PG17 runtime run awaits push to CI). |
| [DFARM_MASTER_33_ISSUES_CONSOLIDATED_REMEDIATION_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_MASTER_33_ISSUES_CONSOLIDATED_REMEDIATION_REPORT.md), [DFARM_RESTART_01_MASTER_ISSUE_REGISTER.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_RESTART_01_MASTER_ISSUE_REGISTER.md), `DFARM_FINAL_POST_PUSH_HARDENING_REPORT.md` | Modified / Added | Reconciled both existing reports against remote `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5`, 5 PG17 workflows, Gitleaks Run `46212136265`, and local post-push changes. |

---

## 4. Current-Tree Gitleaks Status

- **Current Environment Availability (`NOT RUN LOCALLY AFTER FINAL EDITS`):** `Get-Command gitleaks` confirmed `gitleaks` is **not installed** on this workstation PATH, so Gitleaks could not be re-executed locally after the latest uncommitted `.github/workflows/dfarm-restart09-postgres17.yml` and `.gitleaksignore` edits. Full secret rescanning of the updated tree will execute in GitHub Actions `Secret Scanning (Gitleaks)` (`secret-scan.yml`) upon push.
- **Latest Prior Local `gitleaks v8.21.2` Scan (Historical Pre-Final-Blocker Check on Post-`017a6ae` Tree, `--config .gitleaks.toml --redact=100`):**
  - Tracked & non-ignored working tree snapshot (`2,834` files excluding `.git`, `.env`, `node_modules/`): **`0` findings (`EXIT 0`)**.
  - Raw unfiltered `--no-git --source .` local directory scan: matched `125` local untracked/gitignored items inside `node_modules/` test fixtures and local untracked `services/backend/.env` (`EXIT 1`), reinforcing that `.env` files MUST remain gitignored and never staged; all `5` tracked `.env.example` files and [docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md) contain placeholders/redactions only.
  - Prior full Git history (`60` commits on `017a6ae`): **`16` findings (`EXIT 1`)** remaining until external credential rotation and approved history rewrite.
- **CI Workflow & Allowlist Review ([.gitleaks.toml](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.gitleaks.toml), [.gitleaksignore](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/.gitleaksignore), & `.github/workflows/dfarm-restart{09,10}-postgres17.yml`):**
  - `.gitleaks.toml` has `9` narrow `[[rules.allowlists]]` blocks with `condition = "AND"` requiring both exact file path and exact literal match (no broad allowlists or real-key suppressions).
  - `.gitleaksignore` header count and fingerprint entries match identically at **`27`** suppressed synthetic/placeholder/superseded RESTART-10 CI entries (`25` prior synthetic entries + `2` `2a57b0de` RESTART-10 CI lines). All `16` sensitive historical findings remain unsuppressed (`fail closed`).
  - Both `.github/workflows/dfarm-restart09-postgres17.yml` and `.github/workflows/dfarm-restart10-postgres17.yml` now generate `TENANT_DB_ENCRYPTION_KEY` and `CREDENTIAL_ENCRYPTION_KEY` (plus `JWT_SECRET` in `RESTART-09`) dynamically per CI run via `openssl rand -hex 32` masked with `::add-mask::` -> `$GITHUB_ENV` (all `5` `.github/workflows/*.yml` workflows verified free of static encryption keys).

---

## 5. Redacted Classification of All 18 Historical Gitleaks Findings (Run `46212136265`)

| # | RuleID | Classification | Historical Commit SHA | Historical File & Line | Redacted Disposition & Status |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 1 | `generic-api-key` | **Synthetic Test Value** | `2a57b0de2225ea080eba005cc74fe7c8c8d40609` | `.github/workflows/dfarm-restart10-postgres17.yml:55` | Sequential hex test `TENANT_DB_ENCRYPTION_KEY`; **fixed locally** with runtime `openssl rand -hex 32` + documented in `.gitleaksignore`. |
| 2 | `generic-api-key` | **Synthetic Test Value** | `2a57b0de2225ea080eba005cc74fe7c8c8d40609` | `.github/workflows/dfarm-restart10-postgres17.yml:56` | Sequential hex test `CREDENTIAL_ENCRYPTION_KEY`; **fixed locally** with runtime `openssl rand -hex 32` + documented in `.gitleaksignore`. |
| 3 | `gcp-api-key` | **Real Credential** | `110b899711ca68ca94cc75a256fc5f410f412431` | `apps/dfarm-super-admin/.env.example:23` | Google Maps API key (`Entropy=4.77`); `.env.example` cleaned on HEAD, **UNSUPPRESSED in history — operator rotation & purge required**. |
| 4 | `gcp-api-key` | **Real Credential** | `c3b1a2491666082569d1bf806aec060d0cd626fc` | `docs/cleanup/EXTERNAL_INTEGRATION_VERIFICATION.md:47` | Google Maps API key (`Entropy=4.77`, same 39-char key); doc redacted on HEAD, **UNSUPPRESSED in history — operator rotation & purge required**. |
| 5 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Cache/Cache_Data/f_000003:943` | Chrome CDP cache blob (`Entropy=3.58`); removed from tracked tree (`0` `.temp` tracked), **UNSUPPRESSED in history — purge required**. |
| 6 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/efaidnbmnnnibpcajpcglclefindmkaj/26.11.1.0_0/dist/chrome_content_scripts_utils_fte-utils_js.js:257` | Adobe Acrobat Chrome extension bundle (`Entropy=3.55`); removed from tracked tree, **UNSUPPRESSED in history — purge required**. |
| 7 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/efaidnbmnnnibpcajpcglclefindmkaj/26.11.1.0_0/dist/preferences-config.json:1483` | Adobe Acrobat extension config (`Entropy=3.82`); **UNSUPPRESSED in history — purge required**. |
| 8 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/efaidnbmnnnibpcajpcglclefindmkaj/26.11.1.0_0/sw_modules/branch-module.js:18` | Adobe Acrobat extension SW bundle (`Entropy=4.66`); **UNSUPPRESSED in history — purge required**. |
| 9 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/efaidnbmnnnibpcajpcglclefindmkaj/26.11.1.0_0/dist/PreferencePage.js:2` | Adobe Acrobat extension UI bundle (`Entropy=3.55`); **UNSUPPRESSED in history — purge required**. |
| 10 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Preferences:1` | Chrome profile preferences (`Entropy=4.81`, may hold signed-in account metadata); **UNSUPPRESSED in history — session review & purge required**. |
| 11 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Secure Preferences:1` | Chrome Secure Preferences (`Entropy=3.85`, HMAC/session metadata); **UNSUPPRESSED in history — session review & purge required**. |
| 12 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Secure Preferences:1` | Chrome Secure Preferences second match (`Entropy=3.85`); **UNSUPPRESSED in history — session review & purge required**. |
| 13 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/fheoggkfdfchfphceeifdbepaooicaho/8.2.0.1650_0/background.js:23` | McAfee WebAdvisor extension match 1 (`Entropy=3.71`); **UNSUPPRESSED in history — purge required**. |
| 14 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/fheoggkfdfchfphceeifdbepaooicaho/8.2.0.1650_0/background.js:23` | McAfee WebAdvisor extension match 2 (`Entropy=4.85`); **UNSUPPRESSED in history — purge required**. |
| 15 | `generic-api-key` | **Third-Party Browser Profile Data** | `e638850f196b758736237b9119a40ee977586a39` | `.temp/chrome-cdp/Default/Extensions/fheoggkfdfchfphceeifdbepaooicaho/8.2.0.1650_0/background.js:23` | McAfee WebAdvisor extension match 3 (`Entropy=4.82`); **UNSUPPRESSED in history — purge required**. |
| 16 | `generic-api-key` | **Prototype/Sensitive Activation Token (Uncertain DB Status)** | `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` | `apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx:85` | Historical `DF-SAN-2813` 64-hex activation token (`Entropy=3.90`); removed from HEAD, **UNSUPPRESSED in history — DB verification & purge required**. |
| 17 | `generic-api-key` | **Prototype/Sensitive Activation Token (Uncertain DB Status)** | `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` | `apps/dfarm-super-admin/src/services/mockBackend.ts:1088` | Historical `DF-SAN-2813` 64-hex activation token (`Entropy=3.90`); `mockBackend.ts` deleted locally, **UNSUPPRESSED in history — purge required**. |
| 18 | `generic-api-key` | **Prototype/Sensitive Activation Token (Uncertain DB Status)** | `74f2596c3ec1dc9479c7de53280f5cbd9d941d94` | `apps/dfarm-super-admin/src/services/mockBackend.ts:1100` | Historical `DF-SAN-2813` 64-hex activation token (`Entropy=3.90`); `mockBackend.ts` deleted locally, **UNSUPPRESSED in history — purge required**. |

### Operator-Only Credential Rotation Checklist (`DO NOT SKIP`)
- [ ] **Google Maps API Key:** Revoke/delete historical key exposed in `110b8997` & `c3b1a249` inside Google Cloud Console, issue restricted key (HTTP referrer + Maps JS API scope), update Cloudflare Pages / Render / local `.env`.
- [ ] **Dove SMS (`DOVE_SMS_AUTHKEY`) & WhatsApp Secrets (`WHATSAPP_APP_SECRET`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`):** Rotate credentials in provider dashboards and update Render server env vars (historically exposed pre-`RESTART-02` on client side).
- [ ] **Backend Signing / Encryption / Supabase Credentials:** Rotate `JWT_SECRET`, `DATA_ENCRYPTION_KEY_HEX` (stage prior key in `DATA_ENCRYPTION_PREVIOUS_KEYS_HEX` during re-encryption), `TENANT_DB_ENCRYPTION_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, SMTP app password, and PostgreSQL passwords if ever committed or shared outside vault.
- [ ] **Chrome Profile / Google Accounts (`.temp/chrome-cdp/`):** Sign out all active Chrome sessions from any Google/Cloud accounts logged in inside `.temp/chrome-cdp/` at commit `e638850f`, revoke third-party OAuth tokens, and check access logs.
- [ ] **Dairy `DF-SAN-2813` Invitation Token:** Verify in production database `dairy_invitations` whether `DF-SAN-2813` ever existed in prod and expire/rotate any matching token hash (`DFARM_GITLEAKS_02_OPERATOR_REMEDIATION_AND_HISTORY_CLEANUP_PLAN.md`).

### Operator-Only Git History Cleanup Plan (`DO NOT AUTO-EXECUTE`)
1. **Fresh Mirror & Backup Verification:** Create a fresh bare clone from current `Swiftify0099/DFarm` (`git clone --mirror ... dfarm-backup-<date>.git`), record bundle checksum (`git bundle create dfarm-prepurge-<date>.bundle --all`), and verify clone integrity (`git fsck --full`). (Note existing `dfarm-audit-mirror.git` dates back to `c84ab21` and is stale).
2. **Push Current Post-Push Hardening Commit First** (so purged `HEAD` retains current clean tree).
3. **Run `git-filter-repo` on Fresh Mirror (Operator Approved):**
   - `--invert-paths --path .temp/chrome-cdp/`
   - `--replace-text <expressions.txt>` scrubbing the historical Google Maps API key (`110b8997`/`c3b1a249`), `DF-SAN-2813` token (`74f2596c`), any pre-`RESTART-02` SMS literal, and any additional confirmed exposed secrets.
4. **Ref Inventory & Force-Push Plan (All Refs):**
   - Branches (`4`): `main`, `fix/cloudflare-pages-production-deploy`, `feature/cloudflare-pages-deployment`, `dfarm_customer_app_init` (archive or overwrite).
   - Tags: `0`.
   - PR Refs (`8`): `refs/pull/1/head` through `refs/pull/8/head` (must request GitHub Support ref-cleanup / PR cache purge because regular `git push --force` cannot overwrite GitHub read-only `refs/pull/*` refs!).
5. **Post-Purge Verification:** Re-generate `.gitleaksignore` if synthetic commit SHAs change, re-run `gitleaks detect --source . --config .gitleaks.toml --verbose --redact`, and verify CI `Secret Scanning (Gitleaks)` passes `0` findings before declaring historical secrets remediated.

---

## 6. Mock Backend Reachability Decision

- **Initial State Audited on `017a6ae`:** `apps/dfarm-super-admin/src/services/mockBackend.ts` (containing `MockBackendEngine` & `SYNTHETIC_DF_SAN_2813_MOCK_TOKEN`) and `seedData.ts` existed on disk and were imported by `8` Vitest files, though excluded from production imports in `src/api/client.ts`. Meanwhile:
  - `apps/dfarm-super-admin/src/features/dairies/DairyActivationModal.tsx` still contained a fallback to `'123456'` in `handleInstantQuickActivate` when no OTP code was entered and defaulted display mobile to `'7507495615'`.
  - `apps/dfarm-super-admin/src/features/dairies/CreateDairyModal.tsx` still had a hardcoded `'warna'` / `'65190859-c8e2-4a06-b862-5ed7ad8628cb'` fallback and retained stale `duplicateExistingId` state across modal close/reopen.
- **Decision & Action Taken:** Removed dead production mock code completely (`mockBackend.ts`, `seedData.ts`), removed UI fallback paths in `DairyActivationModal.tsx` & `CreateDairyModal.tsx` (and cleared `duplicateExistingId` in `handleClose`), isolated test fixtures cleanly inside `apps/dfarm-super-admin/src/test/fixtures/superAdminFixtures.ts`, restored full assertion coverage across all `8` `dfarm-super-admin` specs onto real `apiClient` + `fetch` spies, and expanded fail-closed UI/API tests (`noMockFallback.test.tsx`, `dairy-admin/src/test/api-fail-closed.test.ts`, `collection-app/src/test/hardware-drivers.test.ts`).
- **Verification:** `npm run build` (`EXIT 0` across all `8` workspaces including `dfarm-super-admin`), `SUPER_ADMIN_DIST_MOCK_HITS=0` (`0` matches in `apps/dfarm-super-admin/dist/assets/*.js`), and `dfarm-super-admin` Vitest `11/11` files (`50/50` tests PASS, `0` skips).

---

## 7. Per-Issue Verification Matrix (`DF-001` .. `DF-033`)

Summary (mutually exclusive across `33` registered issues, `0 OPEN CODE BUG — UNFIXED`):
- **6** `FIXED — VERIFIED ON 017a6ae PG17 CI` (`DF-007`, `DF-020`, `DF-021`, `DF-022`, `DF-025`, `DF-030` — note `RESTART-09`/`10` workflows & `TenantDatabaseManager.ts` were updated locally post-push and await CI re-run)
- **5** `FIXED — PARTIAL PG17 + OFFLINE DIRECT REGRESSION VERIFIED` (`DF-001`, `DF-006`, `DF-009`, `DF-015`, `DF-017`)
- **8** `FIXED — OFFLINE VERIFIED ONLY` (`DF-002`, `DF-008`, `DF-011`, `DF-012`, `DF-014`, `DF-019`, `DF-027`, `DF-028`)
- **9** `FIXED LOCALLY POST-PUSH — OFFLINE VERIFIED, AWAITING COMMIT/PUSH + CI` (`DF-004`, `DF-005`, `DF-010`, `DF-016`, `DF-018`, `DF-023`, `DF-026`, `DF-029`, `DF-033`)
- **4** `EXTERNAL OPERATOR ACTION REQUIRED` (`DF-003`, `DF-013`, `DF-031`, `DF-032`)
- **1** `EXTERNAL BANK / PROVIDER APPROVAL REQUIRED` (`DF-024`)

*(Complete row-by-row evidence table with Code status, Direct regression test evidence, Offline test evidence, Real PG17 evidence, External operator/provider dependency, and Remaining action is maintained identically in [DFARM_MASTER_33_ISSUES_CONSOLIDATED_REMEDIATION_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_MASTER_33_ISSUES_CONSOLIDATED_REMEDIATION_REPORT.md) §3 and [DFARM_RESTART_01_MASTER_ISSUE_REGISTER.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DFARM_RESTART_01_MASTER_ISSUE_REGISTER.md).)*

---

## 8. Exact Build & Test Results (Executed Locally After Final Code & Test Edits)

| Check / Suite | Result | Pass / Fail / Skip | Notes |
| :--- | :---: | :---: | :--- |
| `npm run build` (`8` workspaces) | `EXIT 0` | `8/8` builds | `shared-types`, `shared-validation`, `database`, `backend`, `collection-app`, `customer-app` (`tsc --noEmit`), `dairy-admin`, `super-admin` |
| `npm run db:validate` | `EXIT 0` | `26/26 PASS` (`0` fail, `0` skip) | `migration-catalog` (`13/13`) + `schema-validation` (`13/13`) |
| `npm run db:test` | `EXIT 0` | `35/35` subtests PASS; Suite 3 `# SKIP` | `DFarm Real PostgreSQL Database & RLS Security Verification Suite` (`ok 3`) skipped cleanly offline without physical `DATABASE_URL` |
| `node scripts/migrate.js --validate-only` | `EXIT 0` | `50` validated | `49` active, `1` quarantined (`031_quarantine`), `16` control-plane, `38` tenant-operational, `50` SQL files |
| Focused Post-Push & Security/Isolation Backend Suites (`10` offline files) | `EXIT 0` | `144/144 PASS` (`0` fail, `0` skip) | `clean-architecture` (`9`), `restart-postpush-gaps` (`17`), `biometric-engine` (`21`), `restart02` (`9`), `restart021` (`7`), `restart03` (`18`), `restart032` (`17`), `restart037` (`22`), `restart09-outbox-isolation-unit` (`8`), `restart10-union-bank-tenant-isolation-unit` (`16`) |
| Additional Active Offline Backend Suites (`20` non-live-PG files, dummy `127.0.0.1:59999/offline_test` + `NODE_ENV=test` + `pg-mem`) | `EXIT 0` | `313/313 PASS` (`0` fail, `0` skip) | Combined across all `30` active offline backend suites: **`457/457` TAP PASS (`0` fail, `0` skip)** (`collection-kiosk-production` `24`, `collection-operator-authorization-fix` `9`, `customer-app-production` `42`, `customer-data-lifecycle-e2e` `9`, `customer-tenant-approval-e2e` `11`, `dairy-activation-workflow` `13`, `dairy-admin-production` `36`, `dairy-location` `8`, `face-biometric-and-search-e2e` `7`, `face-biometric-and-tenant-isolation-e2e` `8`, `multi-dairy-membership` `9`, `offline-sync-22-scenarios` `23`, `restart04-device-auth-and-route-security` `5`, `restart05-migration-reconciliation` `10`, `restart051-migration-safety` `9`, `roadmap-phase-07-dairy-admin` `41`, `sample-p08` `1`, `super-admin-production` `33`, `super-admin-tenant-database-control` `8`, `tenant-database-isolation` `7`). **NOT real PG17 evidence** |
| Real-PG / Browser / Live-DB Backend Suites Offline | Expected Skip / Fail Closed / Deferred | Offline host checks | `restart033-real-postgres-repositories.test.js`, `customer-ledger-accounting.test.js`, `restart09-tenant-realtime-outbox.test.js`, and all `7` `prompt4*` non-browser suites cleanly `# SKIP` (`1/1` skipped, `EXIT 0`) offline; `restart10-union-bank-tenant-isolation.test.js` fails closed (`EXIT 1`, `TEST_POSTGRES_URL is unset`); `billing-engine.test.js` blocks on `127.0.0.1:54322` (`NOT RUN` to completion offline); `prompt425` (Playwright/Chromium) & `prompt223` (`pg.Client`) not run offline |
| Fail-Closed Negative PG17 Guard Check (`REQUIRE_REAL_POSTGRES=1`) | `EXIT 1` (expected) | Rejected without PG17 | `REQUIRE_REAL_POSTGRES=1 node --test services/backend/tests/restart033-real-postgres-repositories.test.js` exited `1` (`gate failed: Real PostgreSQL 17 server unavailable`) |
| `apps/dfarm-collection-app` (`npm test`) | `EXIT 0` | `17/17` files, `163/163` tests (`0` skip) | Includes disconnected hardware driver checks |
| `apps/dfarm-customer-app` (`npm test`) | `EXIT 0` | `8/8` suites, `31/31` tests (`0` skip) | Executed after `44` stale `dist/` file deletions |
| `apps/dfarm-dairy-admin` (`npm test`) | `EXIT 0` | `6/6` files, `16/16` tests (`0` skip) | Includes `api-fail-closed.test.ts` |
| `apps/dfarm-super-admin` (`npm test`) | `EXIT 0` | `11/11` files, `50/50` tests (`0` skip) | Restored assertion coverage + `CreateDairyModal` close reset; `SUPER_ADMIN_DIST_MOCK_HITS=0` (`Total` frontend: `42` files/suites, **`260/260` tests PASS**) |
| Local `gitleaks` CLI Binary (`Get-Command gitleaks`) | **NOT RUN LOCALLY** | Binary absent on host | Must run `Secret Scanning (Gitleaks)` in GitHub Actions after push (prior `v8.21.2` scan pre-dated latest workflow/ignore edits) |
| Local Physical PG `17.12` Execution (`psql` / `docker`) | **NOT RUN LOCALLY** | Unavailable on host | `psql` absent from PATH; newly added `restart033` Test 6 & `customer-ledger-accounting` Test 24 + `dfarm-restart{09,10}-postgres17.yml` await push & CI verification |

---

## 9. Latest PG17 Workflow Results (Remote `017a6aede68a55d887bd9e9dae2ea3e2606d3fd5`)

| Workflow | Run ID | Exact Result | Verified Coverage vs Explicit Non-PG17 Gaps |
| :--- | :---: | :---: | :--- |
| `RESTART-03` (`dfarm-restart03-postgres17.yml`) | `46212136152` | `51/51 PASS`, `0` skips | Real PG17 `restart03`, `restart032`, `restart033` (4 core repos), `customer-ledger-accounting` (`0..23` + customer auth), `concurrent-idempotency-financial` (`10`), offline `restart037`. Newly added `restart033` Test 6 & `customer-ledger-accounting` Test 24 await push & CI re-run. |
| `RESTART-04` (`dfarm-restart04-postgres17.yml`) | `46212136195` | `8/8 PASS`, `0` skips | Real PG17 `restart04-real-postgres-device-sync`. Does **not** exercise biometric routes or physical serial hardware. |
| `RESTART-05` (`dfarm-restart05-postgres17.yml`) | `46212136202` | `29/29 PASS`, `0` skips | Real PG17 `restart05`, `restart051`, `restart05-real-postgres-migrations` (note `044` migrated, no runtime revocation replay test). |
| `RESTART-09` (`dfarm-restart09-postgres17.yml`) | `46212136190` | `5/5 PASS`, `0` skips | Real PG17 `restart09-tenant-realtime-outbox`. Workflow updated locally post-push to generate ephemeral runtime encryption & JWT keys (`openssl rand -hex 32`) — CI re-run needed after push. |
| `RESTART-10` (`dfarm-restart10-postgres17.yml`) | `46212136173` | `29/29 PASS`, `0` skips | `restart10-union-bank-tenant-isolation-unit` (`16`) + `restart10-union-bank-tenant-isolation` (`Groups A–M`). Workflow updated locally post-push to use ephemeral runtime encryption keys — CI re-run needed after push. |
| `Secret Scanning (Gitleaks)` (`secret-scan.yml`) | `46212136265` | `FAIL` (`18` findings, `60` commits) | `2` RESTART-10 CI key lines ignored + workflows hardened locally (`16` historical findings remain). |

---

## 10. Genuine Code Bugs Found & Remediated Post-Push

`0` known unfixed code bugs remain in local working files; during post-push verification & Final Blocker Remediation, the following genuine code/hygiene defects were uncovered and fixed locally (**not yet committed or pushed**):
1. **[bills.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/presentation/routes/bills.routes.ts#L221-L222) & [billing.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/billing/billing.service.ts) (`DF-010`/`DF-023`):** `POST /api/v1/bills/generate` and `BillingService` (`generateBills`, `adjustBill`, `calculateCustomerStatementPreview`) previously summed `LEDGER_ADJUSTMENT_DEBIT`/`CREDIT` and `COLLECTION_REVERSAL_DEBIT` without excluding `reference_entity = 'MILK_COLLECTION'`, double-counting collection weight adjustments and reversals on top of `milk_collections.total_amount`. Both routes and `BillingService` are now aligned on integer paise math, `'ADJUSTED'` inclusion, deduction replay, `monthly_bill_items` inserts, and exclusion of collection-linked ledger entries; proven via `restart-postpush-gaps.test.js` Subtest 3 & Part 5 (+ PG17 Test 24 added in `customer-ledger-accounting.test.js`).
2. **[biometric.routes.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.routes.ts), [biometric.controller.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.controller.ts), [biometric.service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.service.ts), [biometric.repository.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/biometrics/biometric.repository.ts), and [customer.repository.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/modules/customers/customer.repository.ts) (`DF-004`/`DF-005`/`DF-016`/`DF-018`):** Eliminated central DB/Supabase fallbacks across all biometric & customer repository operations (`getStrictTenantDb` + `isVerifiedTenantTransactionClient`), stopped swallowing DB errors from `customer_addresses` & `customer_milk_categories` in `findById`, added validated selected-tenant forwarding (`X-Dairy-Tenant-Id`/`X-Dairy-Id`/`X-Organization-Id`) with `SUPER_ADMIN` (`biometrics:manage`) + tenant mapping checks and `PLATFORM_OPERATOR` denial, and closed empty-string `organizationId` & `PLATFORM_FEDERATION_DAIRY_ID` bypasses (`400 SUPER_ADMIN_TARGET_ORG_REQUIRED`, customer self-only & staff org checks). Proven via `restart-postpush-gaps.test.js` Subtest 1 & Part 4 (`4.1`–`4.11`) (+ PG17 Test 6 added in `restart033-real-postgres-repositories.test.js`).
3. **`mockBackend.ts`, Modal Reset & Super Admin Test Restoration (`DF-026`/`DF-029`/`DF-033`):** Deleted dead `mockBackend.ts` & `seedData.ts`, removed `'123456'` OTP / `'7507495615'` mobile / `'warna'` fallbacks in `DairyActivationModal.tsx` & `CreateDairyModal.tsx`, reset `duplicateExistingId` on modal close, restored assertion coverage across all `8` Super Admin specs (`50/50` tests PASS), verified `SUPER_ADMIN_DIST_MOCK_HITS=0`, and added `noMockFallback.test.tsx` + `api-fail-closed.test.ts`.
4. **RESTART-09 & RESTART-10 CI Workflow Static Keys & `.gitleaksignore` Hygiene (`DF-003`/`DF-030`):** Replaced static encryption/JWT key literals in `.github/workflows/dfarm-restart09-postgres17.yml` and static encryption hex keys in `.github/workflows/dfarm-restart10-postgres17.yml` with masked per-run `openssl rand -hex 32` keys, and synced `.gitleaksignore` header count to `27`.
5. **Stale Pre-`RESTART-02` Expo Web Bundle (`DF-031`/`DF-033`):** Removed `44` tracked files from `apps/dfarm-customer-app/dist/` and ignored `dist/` + `.expo/` (noting `scripts/dev-server.js` and `scripts/visual-qa-splash.js` require running `npx expo export -p web` first).
6. **`pg-mem`-Only Test-Double Parity Fixes (`DF-025`):** Stripped `FOR UPDATE OF <alias>` and handled binary `Buffer` params safely via `pgmem_hex_to_bytea` inside `TenantDatabaseManager.ts` `pg-mem` mode only (with `verifiedTenantTxClients` tracking on physical tenant transactions).

---

## 11. External Operator & Provider Blockers (Phase 6 Checklist)

No production mutation, external deployment, API payout, or destructive cleanup was executed from this workspace. Complete all `7` blockers before declaring the platform pilot-ready:

1. **Genuine Credential Rotation & Historical Git Purge (`DF-003`, `DF-013`):**
   - Rotate Google Maps API key, Dove SMS key, exposed Chrome Google/session accounts (`.temp/chrome-cdp/`), any shared encryption/JWT/DB/SMTP secrets, and confirm `DF-SAN-2813` state; then execute operator-approved `git-filter-repo` purge across all `4` branches & request GitHub ref cleanup for `8` PR refs (`refs/pull/1..8/head`) using a fresh verified backup bundle.
2. **Production Migration Rollout Through `049` (`DF-020`):**
   - Preflight `control-plane` (`16` migrations incl. `040`) and every `tenant-operational` DB (`38` migrations incl. `049` with `031_quarantine` excluded) and apply cleanly with database backups taken beforehand.
3. **Per-Tenant Legacy Beneficiary Bank Encryption & Masking Backfill (`DF-022`):**
   - Run operator backfill encrypting any plaintext legacy `customers.bank_account_number` rows via active `DATA_ENCRYPTION_KEY_HEX` and populating `bank_account_mask` before enabling batch bank-file payouts.
4. **Union Bank Corporate Credentials, mTLS & UAT Certification (`DF-024`):**
   - Obtain dairy corporate debit account onboarding, client API credentials, mTLS/signing certificates, complete UAT & Reverse MIS checksum sign-off, and remove the certification block only once approved.
5. **Render, Cloudflare Pages & Supabase Live Configuration Verification (`DF-008`, `DF-027`, `DF-028`, `DF-032`):**
   - Confirm Render env vars (`NODE_ENV=production`, high-entropy 64-hex `DATA_ENCRYPTION_KEY_HEX`, `JWT_SECRET`, `DOVE_SMS_AUTHKEY`, WhatsApp tokens, `CORS_ORIGIN`, `PUBLIC_WEB_URL`, DB SSL URLs), Supabase RLS/network rules, and Cloudflare Pages deployments (`dfarm-super-admin` matching `wrangler.json`, `dfarm-dairy-admin`, `dfarm-collection-app`) serving hardened `_headers` CSP/HSTS over HTTPS.
6. **External Worktree Archival (`DF-031`):**
   - Review and archive external `C:/Users/panka/OneDrive/Desktop/DFarm` (`stabilization/dfarm-two-app-stability`) and pre-cleanup mirror `dfarm-audit-mirror.git` after pilot branch sign-off.
7. **Real Physical Collection Hardware Bench Test (`DF-019`):**
   - Perform live end-to-end kiosk bench/pilot test with real connected serial weighing scale, milk analyzer, and USB/PC-SC RFID reader (`apps/dfarm-collection-app` telemetry verified offline only).

---

## 12. Exact Safe Next Action

1. Inspect `git status --short` and `git diff` locally to review all post-push hardening & Final Blocker changes (especially `bills.routes.ts`, `billing.service.ts`, `biometrics/*`, `CustomerRepository`, `mockBackend.ts` removal, `CreateDairyModal.tsx`, restored Super Admin tests, `dfarm-restart{09,10}-postgres17.yml`, `.gitleaksignore`, and `apps/dfarm-customer-app/dist/` removal).
2. Commit and push the reviewed changes to `origin/fix/cloudflare-pages-production-deploy` and confirm all `5` GitHub Actions PG `17.12` workflows (`RESTART-03` incl. new Test 6 & Test 24, `04`, `05`, `09`, `10`) re-run green (`0` skips, `0` failures).
3. Execute the external Phase 6 checklist above (credential rotation + fresh-backup `git-filter-repo` purge + PR-ref cleanup -> confirm `secret-scan.yml` passes `0` findings -> DB `049` rollout + legacy bank backfill -> live cloud config check -> physical hardware bench test -> Union Bank UAT/certification when enabling direct API transfers).
