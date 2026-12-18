# DDFarm — Phase 10.1 Production Release Blocker Closure Report

- **Date:** 2026-12-18 (IST)
- **Repository:** `c:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init`
- **Branch:** `feat/unified-dairy-operations-platform`
- **Base HEAD inspected:** `3e294c4586b2fb6bdf296fbbef8bf82b2d451b20` (2 commits ahead of expected Phase 10 base `f4fa0697c7d80863217a500969c447015007f952`: `efc0ff27` and `3e294c45`)
- **Commit / Push / Deploy actions taken:** **NONE** (`0` commits, `0` pushes, `0` deployments, `0` uploads, `0` production DB connections, `0` keystores generated)
- **Collection PWA (`apps/dfarm-collection-app`) modification check:** `0` modified/untracked files (`git diff -- apps/dfarm-collection-app` empty)

---

## Final Verdict

> **BLOCKED — One or more production-critical requirements remain unresolved**

Repository-owned code blockers across Android release signing gates (`G10.1`), PostgreSQL 17 verification scripting (`G10.2`), Play Store privacy and account deletion routes/localization (`G10.3`), and staging isolation fail-closed guards (`G10.5`) have been implemented and verified locally. However, production release remains **BLOCKED** by external prerequisites:

1. **P0 — `BLOCKED — OPERATOR UPLOAD KEY REQUIRED` (`G10.1`):** No production Android upload keystore exists on this workstation, so a release-signed `.apk` and `.aab` have not been generated or verified with an upload certificate.
2. **P0 — `NOT EXECUTED` Live PostgreSQL 17 Migration & Backup/Restore (`G10.2`):** `psql`, `pg_dump`, and `pg_restore` are missing from `PATH`, and the Docker daemon (`npipe:////./pipe/dockerDesktopLinuxEngine`) is stopped.
3. **P0 — `BLOCKED` Public Policy URLs, Play Console Declarations & Testing Tracks (`G10.3`, `G10.4`):** Privacy and account-deletion routes are not yet deployed to public production HTTPS URLs; Play Console Data Safety, IARC, Target Audience, Store Graphics (`1024x500` feature graphic, screenshots, `512x512` icon), Play App Signing upload-key registration, and internal/closed testing tracks are uncompleted.
4. **P1 — `BLOCKED` Dedicated Isolated Cloud Staging (`G10.5`):** Staging database, authentication secrets, storage, SMS sandbox credentials, and Render/Workers services are not provisioned yet.
5. **P1 — `NOT EXECUTED` Physical Android Handset & Dairy Peripherals (`G10.6`):** No physical Android phone or physical dairy peripherals were connected for hardware acceptance testing.

---

## 1. Original Phase 10 Blockers & Status Summary

| Gate | Blocker Summary | Repo-Owned Closure Status | Overall Gate Status |
|---|---|---|---|
| **G10.1** | Release build bound to `signingConfigs.debug`; no operator upload key | **PASS** (fail-closed gate rejects missing/placeholder/debug keys) | **BLOCKED — OPERATOR UPLOAD KEY REQUIRED** |
| **G10.2** | Live PG17 migrations and `pg_dump`/`pg_restore` unexecuted (Docker stopped, no `psql`) | **PASS** (`--validate-only` `72/71/1` passed; `.ps1` & `.mjs` suites hardened) | **NOT EXECUTED** (live PG17 runtime absent) |
| **G10.3** | Privacy/deletion routes, unauthenticated legal flows, EN/MR/KN parity, public hosting | **PASS** (all routes, EN/MR/KN parity, smoke tests, Playwright checks pass) | **BLOCKED** (requires public HTTPS deployment & SLA verification) |
| **G10.4** | Play Console listings, Data Safety, graphics, Play App Signing, closed/internal tracks | **PASS** (official Google Play requirements & checklist prepared) | **BLOCKED** (external Play Console operator tasks) |
| **G10.5** | Dedicated isolated cloud staging environment & fail-closed build guards | **PASS** (staging guards & `render.staging.yaml.example` verified) | **BLOCKED** (external cloud/DB/SMS provisioning) |
| **G10.6** | Physical Android phone verification & peripheral hardware unverified | **PASS** (acceptance checklist & unverified-hardware exclusion documented) | **NOT EXECUTED** (no physical handset or peripherals attached) |
| **G10.7** | Regression & build verification after repo-owned changes | Verified across backend, 4 web apps, Jest, Vitest, Expo Web/Android, Chromium, Gradle | **PASS with Pre-Existing Off-Shift Timing Caveat** (`0` new failures; `5` backend suites failed on IST `14:24` off-shift window) |

---

## 2. Verified Root Cause for Each Blocker

1. **G10.1 — Production Android Signing:**
   - Historically, `buildTypes.release` in `apps/dfarm-customer-app/android/app/build.gradle` bound release builds to `signingConfigs.debug`.
   - Phase 10 pre-fix artifacts generated on `2026-12-18 12:01` (`apk/release/app-release.apk` and `bundle/release/app-release.aab` in gitignored `build/outputs/`) were signed with `CN=Android Debug` (`SHA1withRSA`, SHA-256 `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`). Those stale artifacts remain on disk in `build/outputs/` and must never be distributed.
   - Placeholder strings (such as `CHANGE_ME`, `CHANGEME`, `EXAMPLE`, `<...>`) or explicit pointers to `debug.keystore` / `androiddebugkey` needed strict canonical-path rejection inside `validateReleaseSigning` alongside release task coverage for `Release(Bundle|Apk|UniversalApk)?$`.
2. **G10.2 — PostgreSQL 17 Live Migration & Backup/Restore:**
   - Host workstation has `psql`, `pg_dump`, and `pg_restore` absent from `PATH`, and Docker Desktop Linux Engine pipe (`npipe:////./pipe/dockerDesktopLinuxEngine`) is stopped.
   - Local uncommitted `.env` files define `DATABASE_URL` and `DIRECT_URL` targeting production Supabase (`aws-1-ap-northeast-2.pooler.supabase.com` / `fecxjzwookyirqbptsqg.supabase.co`), meaning any verification script that does not explicitly strip/reject production connection strings poses an accidental-connection risk.
   - Only static catalog validation (`node scripts/migrate.js --validate-only`) and `pg-mem` tests ran previously; live PostgreSQL extension, trigger, constraint, grant, `NOBYPASSRLS` row-level security (`user_center_assignments`), and dump/restore parity could not execute without a PG17 daemon.
3. **G10.3 — Play Store Privacy & Account Deletion Compliance:**
   - Public privacy (`/privacy`, `/privacy-policy`) and account deletion (`/account-deletion`, `/delete-account`) paths were partially exposed on the backend (`publicPages.ts`), while Customer App unauthenticated `(legal)` routes, login/pending-approval access links, Staff `More` deletion access, Dairy Admin `/account-deletion`, and complete EN/MR/KN localization parity required completion.
   - Compliance alignment inspection revealed that in-app `Request Account & Biometric Deletion` submits a tenant-scoped `ACCOUNT_ACCESS` support ticket (`POST /api/v1/support/tickets`, covered by `global-401-auth-regression.test.mjs`), while actual revocation/soft-deletion occurs via `POST /api/v1/identity/face/enrollments/:id/revoke`, `DELETE /api/v1/customers/:id` (`is_deleted=TRUE`), and device revocation (`unified-auth.routes.ts`). Therefore, an in-app ticket alone initiates a dairy-verified workflow rather than instant autonomous purge; documentation, UI wording, and Play Console Data Safety must accurately state verification/retention behavior and enforce an operator fulfillment SLA.
4. **G10.4 — Play Console External Requirements:**
   - Play Store submission fields, declarations, store listing graphics (`1024x500` feature graphic, phone screenshots, `512x512` 32-bit PNG sRGB icon vs existing `1024x1024` branding assets), Play App Signing upload key registration, and closed/internal testing tracks exist exclusively in Google Play Console outside this repo.
5. **G10.5 — Dedicated Isolated Cloud Staging:**
   - Client API layers risked defaulting to production hosts (`https://dfarm-backend.onrender.com/api/v1` and `https://dfarm.pankajye5656.workers.dev`), while local `.env*` files on disk reference production Supabase/Render/Dove SMS/Bazaarlink OCR URLs and lack an isolated staging Blueprint and automated production-marker scanner.
6. **G10.6 — Physical Android & Peripheral Hardware Readiness:**
   - Only an Android 15 emulator ran in Phase 10. No physical Android phone and no physical EKOMILK analyzer, ESP32 bridge, weighing scale, RFID reader, camera/biometric peripheral workflow, or ESC/POS printer were connected.
7. **G10.7 — Wall-Clock Shift Dependency in 5 Pre-Existing Backend Tests:**
   - Phase 10 ran at `11:40 IST` (inside Morning shift `[05:00..12:00)` IST). Phase 10.1's backend run executed at `~14:24 IST`, during the scheduled mid-day gap before Evening shift opens at `16:00 IST`. Five pre-existing suites failed due to `resolveShiftInTimeZone(new Date(), 'Asia/Kolkata')` returning `null` or endpoints returning `409 SHIFT_CLOSED` (`"Evening shift opens at 16:00."`). Zero newly introduced test failures occurred.

---

## 3. Repository-Owned Fixes & Exact Changed Files

### Summary of Changes
- **G10.1 (`build.gradle`, `signing.properties.example`, `unified-auth-and-devices.test.ts`):**
  - Expanded placeholder rejection (`CHANGE_ME`, `CHANGEME`, `EXAMPLE`, `<...>`), added canonical path and alias check rejecting `debug.keystore` and `androiddebugkey` (`BLOCKED — DEBUG KEYSTORE PROHIBITED FOR RELEASE`), expanded release Gradle task hook matching to `Release(Bundle|Apk|UniversalApk)?$`, documented Windows `keytool` + PEM certificate export + vault backup procedures in `signing.properties.example`, and added regression unit coverage in `unified-auth-and-devices.test.ts`.
- **G10.2 (`scripts/verify-pg17-migration-and-backup.ps1`):**
  - Hardened harness to spin up four disposable isolated databases (`dfarm_qa_cp_src`, `dfarm_qa_cp_restore`, `dfarm_qa_ten_src`, `dfarm_qa_ten_restore`), scrub inherited `DATABASE_URL`/`DIRECT_URL` from process environment, refuse production host markers (`fecxjzwookyirqbptsqg`, `supabase.co`, `pooler.supabase.com`, `dfarm-backend.onrender.com`), apply both `--track=control-plane` (`22`) and `--track=tenant` (`59`) + idempotent re-runs, verify quarantine exclusion of `031_remove_dairy_admin_7507495615.sql`, verify live RLS under `dfarm_rls_verify NOBYPASSRLS` + `user_center_assignments`, verify extensions/tables/constraints/indexes/triggers/functions/RLS/grants before and after `pg_dump` / `pg_restore`, and optionally run `test-migration-066..071-pg.mjs` via `-RunDeepPgSuites`.
- **G10.3 (`publicPages.ts`, Customer App routes/modals/localization, Dairy Admin legal pages, `smoke-test-play-urls.mjs`):**
  - Added unauthenticated Expo Router public legal routes (`/privacy`, `/privacy-policy`, `/account-deletion`, `/delete-account`) using shared `LegalPrivacyDeletionViews.tsx` and `PrivacyDeletionModal`.
  - Updated `_layout.tsx` and `routeGuard.ts` to permit public legal access without auth redirects.
  - Added unauthenticated privacy/deletion triggers on `(auth)/unified-login.tsx` and `(onboarding)/pending-approval.tsx`, aligned `(main)/profile/index.tsx`, and enabled Staff `More` (`(staff)/more.tsx`) in-app `ACCOUNT_ACCESS` deletion request support.
  - Added 10 trilingual EN/MR/KN dictionary entries in `useCustomerLanguage.ts` (all parity checks pass).
  - Added `/account-deletion` (`AccountDeletionPage.tsx`) and aligned `PrivacyPolicyPage.tsx` and `App.tsx` in `apps/dfarm-dairy-admin`.
  - Aligned HTML copy in `services/backend/src/presentation/pages/publicPages.ts` and rebuilt `services/backend/dist/presentation/pages/publicPages.js`.
  - Extended `scripts/smoke-test-play-urls.mjs` (`--web-url`, `runPlayUrlSmokeChecks`, secret-leak assertions).
- **G10.5 (Staging isolation guards & Blueprint):**
  - Added fail-closed `EXPO_PUBLIC_APP_ENV=staging` / `VITE_APP_ENV=staging` guards preventing fallback to `dfarm-backend.onrender.com` or `dfarm.pankajye5656.workers.dev` across `apps/dfarm-customer-app/src/services/api-client.ts`, `apps/dfarm-dairy-admin/src/api/client.ts`, `apps/dfarm-super-admin/src/api/client.ts`, `apps/dfarm-super-admin/src/features/auth/ActivationPage.tsx`, and `apps/dfarm-super-admin/vite.config.ts`.
  - Created placeholder-only `render.staging.yaml.example` and `scripts/verify-staging-isolation.mjs`.

### Exact Changed Files (`21` Modified Tracked + `9` Untracked including this Report)

**Modified Tracked Files (`M`, 21):**
1. `apps/dfarm-customer-app/android/app/build.gradle`
2. `apps/dfarm-customer-app/android/signing.properties.example`
3. `apps/dfarm-customer-app/src/app/(auth)/unified-login.tsx`
4. `apps/dfarm-customer-app/src/app/(main)/profile/index.tsx`
5. `apps/dfarm-customer-app/src/app/(onboarding)/pending-approval.tsx`
6. `apps/dfarm-customer-app/src/app/(staff)/more.tsx`
7. `apps/dfarm-customer-app/src/app/_layout.tsx`
8. `apps/dfarm-customer-app/src/features/auth/unified/routeGuard.ts`
9. `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
10. `apps/dfarm-customer-app/src/services/api-client.ts`
11. `apps/dfarm-customer-app/src/test/unified-auth-and-devices.test.ts`
12. `apps/dfarm-dairy-admin/src/App.tsx`
13. `apps/dfarm-dairy-admin/src/api/client.ts`
14. `apps/dfarm-dairy-admin/src/pages/legal/PrivacyPolicyPage.tsx`
15. `apps/dfarm-super-admin/src/api/client.ts`
16. `apps/dfarm-super-admin/src/features/auth/ActivationPage.tsx`
17. `apps/dfarm-super-admin/vite.config.ts`
18. `scripts/smoke-test-play-urls.mjs`
19. `scripts/verify-pg17-migration-and-backup.ps1`
20. `services/backend/dist/presentation/pages/publicPages.js`
21. `services/backend/src/presentation/pages/publicPages.ts`

**Untracked Files (`??`, 9):**
1. `apps/dfarm-customer-app/src/app/account-deletion.tsx`
2. `apps/dfarm-customer-app/src/app/delete-account.tsx`
3. `apps/dfarm-customer-app/src/app/privacy-policy.tsx`
4. `apps/dfarm-customer-app/src/app/privacy.tsx`
5. `apps/dfarm-customer-app/src/components/LegalPrivacyDeletionViews.tsx`
6. `apps/dfarm-dairy-admin/src/pages/legal/AccountDeletionPage.tsx`
7. `render.staging.yaml.example`
8. `scripts/verify-staging-isolation.mjs`
9. `DDFARM_PHASE_10_1_RELEASE_BLOCKER_CLOSURE_REPORT.md`

---

## 4. G10.1 — Signing Configuration & Certificate Verification Status

- **Gate Status:** `BLOCKED — OPERATOR UPLOAD KEY REQUIRED`
- **Gitignore Verification (`PASS`):** `git check-ignore -v apps/dfarm-customer-app/android/signing.properties ...` confirmed `signing.properties` and keystore files are ignored by `.gitignore` and `apps/dfarm-customer-app/android/.gitignore`.
- **Fail-Closed Release Gate Verification (`PASS`):**
  1. Unconfigured release build (`.\gradlew.bat assembleRelease bundleRelease --no-daemon` in `apps/dfarm-customer-app/android`): exited **`1`** (`RELEASE_GATE_EXIT=1`), halted at `:app:validateReleaseSigning` (`line 235`) with:
     `BLOCKED — OPERATOR UPLOAD KEY REQUIRED...`
  2. Explicit debug-keystore spoofing attempt (`.\gradlew.bat validateReleaseSigning --no-daemon` with `DFARM_UPLOAD_STORE_FILE=app/debug.keystore`, `DFARM_UPLOAD_KEY_ALIAS=androiddebugkey`, `DFARM_UPLOAD_STORE_PASSWORD=android`, `DFARM_UPLOAD_KEY_PASSWORD=android`): exited **`1`** (`DEBUG_KEYSTORE_REJECT_EXIT=1`), halted at `:app:validateReleaseSigning` (`line 250`) with:
     `BLOCKED — DEBUG KEYSTORE PROHIBITED FOR RELEASE: Refusing to sign release build with debug.keystore / androiddebugkey.`
- **Debug Build Verification (`PASS`):**
  - `.\gradlew.bat assembleDebug --no-daemon`: exited **`0`** (`DEBUG_EXIT=0`, `BUILD SUCCESSFUL in 1m 57s`, `560 actionable tasks: 70 executed, 490 up-to-date`).
  - Artifact: `apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk` (`308,374,572` bytes, `2026-12-18 14:37:32`).
  - `apksigner verify --print-certs` on `app-debug.apk`:
    - Signer DN: `CN=Android Debug, OU=Android, O=Unknown, L=Unknown, ST=Unknown, C=US`
    - SHA-256: `fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c`
    - SHA-1: `5e8f16062ea3cd2c4a0d547876baa6f38cabf625`
    - MD5: `20f46148b72d8e5e5ca23d37a41490`
  - `aapt2 dump badging` on `app-debug.apk`:
    - `package: name='com.dfarm.customer' versionCode='1' versionName='1.0.0'`
    - `compileSdkVersion='37'`, `minSdkVersion:'24'`, `targetSdkVersion:'36'`
    - `native-code: 'arm64-v8a' 'armeabi-v7a' 'x86' 'x86_64'`
    - Declared runtime/manifest permissions: `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `CAMERA`, `INTERNET`, `READ_EXTERNAL_STORAGE (maxSdkVersion='32')`, `WRITE_EXTERNAL_STORAGE (maxSdkVersion='32')`, `USE_BIOMETRIC`, `USE_FINGERPRINT`, `VIBRATE`, `ACCESS_NETWORK_STATE`, `ACCESS_LOCAL_NETWORK`, `com.dfarm.customer.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` (`SYSTEM_ALERT_WINDOW` is debug-only via `src/debug/AndroidManifest.xml`).
- **Stale Pre-Fix Release Artifacts Notice:**
  - `apps/dfarm-customer-app/android/app/build/outputs/apk/release/app-release.apk` (`153,063,208` bytes, `2026-12-18 12:01:14`) and `apps/dfarm-customer-app/android/app/build/outputs/bundle/release/app-release.aab` (`106,931,159` bytes, `2026-12-18 12:01:39`) are pre-fix Phase 10 files signed with `CN=Android Debug` (`SHA1withRSA`, SHA-256 `FA:C6:17:45:DC:09:03:78:6F:B9:ED:E6:2A:96:2B:39:9F:73:48:F0:BB:6F:89:9B:83:32:66:75:91:03:3B:9C`). They are **NOT release-valid** and will be overwritten only after operator upload signing is configured.
- **Release APK/AAB Signing Verification:** `NOT EXECUTED` (blocked pending operator upload keystore).

### Operator Command Sequence — Generate Upload Keystore & Verify Signed Release Artifacts (Windows PowerShell)

Detected local JDK/Android SDK signing tools:
- `keytool.exe` & `jarsigner.exe`: `C:\Program Files (x86)\Java\jdk-22.0.2\bin\`
- `apksigner.bat` & `aapt2.exe`: `%LOCALAPPDATA%\Android\Sdk\build-tools\37.0.0\`

```powershell
# 1. Create a secure outside-repo vault folder (never store the keystore inside the Git tree)
$VaultDir = "$HOME\dfarm-secrets\android-upload-key"
New-Item -ItemType Directory -Force -Path $VaultDir | Out-Null

# 2. Generate RSA 4096-bit upload keystore (25-year validity). keytool prompts interactively for passwords; never store passwords in shell history.
& "C:\Program Files (x86)\Java\jdk-22.0.2\bin\keytool.exe" -genkeypair -v `
  -keystore "$VaultDir\dfarm-customer-upload.jks" `
  -alias dfarm_upload `
  -keyalg RSA -keysize 4096 -validity 9125 -storetype PKCS12

# 3. Export the public upload certificate PEM for Google Play App Signing registration (safe to upload to Play Console; keep .jks private)
& "C:\Program Files (x86)\Java\jdk-22.0.2\bin\keytool.exe" -export -rfc `
  -keystore "$VaultDir\dfarm-customer-upload.jks" `
  -alias dfarm_upload `
  -file "$VaultDir\dfarm-upload-certificate.pem"

# 4. Print public SHA-256 fingerprint for audit evidence (does NOT expose private key)
& "C:\Program Files (x86)\Java\jdk-22.0.2\bin\keytool.exe" -list -v `
  -keystore "$VaultDir\dfarm-customer-upload.jks" -alias dfarm_upload

# 5. BACKUP IMMEDIATELY BEFORE BUILDING:
#    Store dfarm-customer-upload.jks + alias + passwords in two independent encrypted offline backups
#    (e.g. hardware-encrypted USB + company password manager). Loss requires Play App Signing upload-key reset.

# 6. Copy signing.properties.example -> apps/dfarm-customer-app/android/signing.properties (gitignored)
#    OR export DFARM_UPLOAD_STORE_FILE, DFARM_UPLOAD_KEY_ALIAS, DFARM_UPLOAD_STORE_PASSWORD, DFARM_UPLOAD_KEY_PASSWORD in session env.

# 7. Build signed release APK + AAB
Push-Location "apps\dfarm-customer-app\android"
.\gradlew.bat clean assembleRelease bundleRelease --no-daemon
Pop-Location

# 8. Verify APK & AAB certificates (confirm SHA-256 != Android Debug fac61745...33b9c)
& "$env:LOCALAPPDATA\Android\Sdk\build-tools\37.0.0\apksigner.bat" verify --verbose --print-certs `
  "apps\dfarm-customer-app\android\app\build\outputs\apk\release\app-release.apk"

& "C:\Program Files (x86)\Java\jdk-22.0.2\bin\jarsigner.exe" -verify -verbose -certs `
  "apps\dfarm-customer-app\android\app\build\outputs\bundle\release\app-release.aab"
```

---

## 5. G10.2 — PostgreSQL 17 Migration & Backup/Restore Evidence

- **Local PG17 Infrastructure Check:**
  - `psql`: `MISSING`
  - `pg_dump`: `MISSING`
  - `pg_restore`: `MISSING`
  - Docker Engine (`npipe:////./pipe/dockerDesktopLinuxEngine`): Stopped
- **Offline Catalog Validation (`PASS`):**
  - Command: `node scripts/migrate.js --validate-only`
  - Output: `{ totalEntries: 72, activeEntries: 71, quarantinedEntries: 1, controlPlaneCount: 22, tenantOperationalCount: 59, diskSqlFilesChecked: 72 }`
- **Verification Script & Syntax Validation (`PASS`):**
  - `scripts/verify-pg17-migration-and-backup.ps1`: `PS1_PARSE_OK`, `SAFETY_GUARD_OK` (refuses prod markers `fecxjzwookyirqbptsqg`, `supabase.co`, `pooler.supabase.com`, `dfarm-backend.onrender.com`), `NO_PG_FAIL_CLOSED_OK`, `DOCKER_STOPPED_OK`.
  - `node --check` passed (`exit 0`) on `test-migration-066-pg.mjs`, `test-migration-068-pg.mjs`, `test-migration-069-pg.mjs`, `test-migration-070-pg.mjs`, `test-migration-071-pg.mjs`.
- **Live PG17 Migration, RLS, & `pg_dump` / `pg_restore` Execution:** **`NOT EXECUTED`** (no running local PostgreSQL 17 daemon or client tools).

### Reproducible Operator PowerShell Procedure (Run Once Docker Desktop or PG17 Is Running)

```powershell
# Prerequisite: Start Docker Desktop (Linux containers) OR ensure PostgreSQL 17 psql/pg_dump/pg_restore are in PATH.
# Script automatically scrubs DATABASE_URL / DIRECT_URL in process scope and uses ephemeral local test DBs only.

# 1. Run full disposable PG17 control-plane (22) + tenant (59) migrations, idempotency check,
#    quarantine exclusion check (031_remove_dairy_admin_7507495615.sql), dfarm_rls_verify NOBYPASSRLS RLS tests,
#    pg_dump custom backup, pg_restore into clean DBs, parity diff, and cleanup:
pwsh -File .\scripts\verify-pg17-migration-and-backup.ps1

# 2. Run again including deep PostgreSQL migration verification suites (066, 068, 069, 070, 071):
pwsh -File .\scripts\verify-pg17-migration-and-backup.ps1 -RunDeepPgSuites
```

---

## 6. G10.3 & G10.4 — Privacy, Account Deletion & Official Google Play Requirements

### Public Routes & Code Alignment Verification (`G10.3` Repo-Owned Checks = `PASS`; Live Hosting = `BLOCKED`)
- **Unauthenticated Routes Verified (`401/redirect` absent):**
  - Backend Express (`services/backend/src/presentation/pages/publicPages.ts` + `app.ts`): `/privacy`, `/privacy-policy`, `/account-deletion`, `/delete-account`.
  - Customer App Expo Web (`apps/dfarm-customer-app/src/app/{privacy,privacy-policy,account-deletion,delete-account}.tsx` + `_layout.tsx` + `routeGuard.ts`): `/privacy`, `/privacy-policy`, `/account-deletion`, `/delete-account`.
  - Dairy Admin Web (`apps/dfarm-dairy-admin/src/App.tsx`): `/privacy` (`PrivacyPolicyPage.tsx`), `/account-deletion` (`AccountDeletionPage.tsx`).
  - Super Admin Web (`apps/dfarm-super-admin`): `/privacy` (`PrivacyPolicyPage.tsx`).
- **Consistency & Localization Verified:**
  - 10 new EN/MR/KN dictionary keys added to `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`; `phase4-6-localization-parity.test.ts` passed inside the 111/111 Jest run.
  - Unauthenticated access triggers exposed on `(auth)/unified-login.tsx` and `(onboarding)/pending-approval.tsx`; authenticated triggers verified in `(main)/profile/index.tsx` and `(staff)/more.tsx`.
  - **Accurate Deletion Mechanics Note:** In-app `Request Account & Biometric Deletion` submits a tenant-scoped `ACCOUNT_ACCESS` helpdesk ticket (`POST /api/v1/support/tickets`), while administrative revocation and soft deletion use `POST /api/v1/identity/face/enrollments/:id/revoke`, `DELETE /api/v1/customers/:id` (`is_deleted=TRUE`), and device revocation (`unified-auth.routes.ts`). Compliance requires honoring deletion requests within the disclosed SLA (typically <= 30 days) and accurately disclosing statutory dairy financial/ledger audit retention in Play Console Data Safety.
- **Public URL Hosting Plan & Operator Smoke Test:**
  - **Routes requiring public HTTPS hosting:** `/privacy` (canonical), `/privacy-policy`, `/account-deletion` (canonical), `/delete-account`.
  - **Expected Production URLs (once hosted):**
    - API origin: `https://<production-api-domain>/privacy` and `https://<production-api-domain>/account-deletion`
    - Web origin: `https://<production-customer-web-domain>/privacy` and `https://<production-customer-web-domain>/account-deletion`
  - **Prerequisites:** Valid HTTPS TLS certificates, CDN/Workers `_headers` active (confirmed `apps/dfarm-customer-app/dist/_headers` = `True`), Cloudflare SPA fallback / Render public routing returning `HTTP 200` without auth challenges or CAPTCHAs.
  - **Operator Smoke-Test Command After Hosting Deployment:**
    ```powershell
    node .\scripts\smoke-test-play-urls.mjs --api-url=https://<production-api-domain> --web-url=https://<production-customer-web-domain>
    ```

### Official Google Play Documentation Sources (Accessed `2026-12-18`)
1. Account deletion requirements: `https://support.google.com/googleplay/android-developer/answer/13327111`
2. Data safety declarations: `https://support.google.com/googleplay/android-developer/answer/10787469`
3. Use Play App Signing: `https://support.google.com/googleplay/android-developer/answer/9842756`
4. Preview assets & graphic specifications: `https://support.google.com/googleplay/android-developer/answer/9845334`
5. Content ratings (IARC): `https://support.google.com/googleplay/android-developer/answer/9859655`
6. Target audience and content (Families Policy): `https://support.google.com/googleplay/android-developer/answer/9867159`
7. Internal, closed, and open testing tracks: `https://support.google.com/googleplay/android-developer/answer/9861580`
8. Personal Play Console closed testing rule (>= 12 opted-in testers for >= 14 continuous days, accounts created >= Nov 13, 2023): `https://support.google.com/googleplay/android-developer/answer/14151465`
9. Target API level requirements (Android 16 / API 36 for new apps & updates starting Aug 31, 2026): `https://developer.android.com/google/play/requirements/target-sdk`

### G10.4 — Play Console Operator Checklist (All External Tasks = `BLOCKED` / `NOT EXECUTED`)
- [ ] **Privacy Policy URL:** Register live HTTPS `/privacy` URL in Play Console -> App content -> Privacy policy.
- [ ] **Account Deletion URL:** Register live HTTPS `/account-deletion` URL in Play Console Data Safety -> Delete account URL (must match `/privacy` disclosure and allow users to request deletion outside the app via web without requiring re-install).
- [ ] **Data Safety Declarations:** Disclose phone number/account credentials, location (collection/device binding where used), camera photos/facial recognition descriptors (`face_embedding_enc` where enrolled), financial/dairy ledger transactions (with mandatory statutory retention note), crash/diagnostics data, encryption in transit (HTTPS) & local SQLCipher storage, and user deletion mechanism (`ACCOUNT_ACCESS` + revocation).
- [ ] **Content Rating (IARC):** Complete IARC questionnaire in Play Console -> App content -> Content ratings; obtain rating certificates for all regions.
- [ ] **Target Audience Declarations:** Declare target age group (`18+` / adult business & farmer operations; confirm **Not designed for children** so Families Policy restrictions do not apply, while avoiding child-appealing store creative).
- [ ] **App Access Instructions:** Provide Google Play reviewers non-production demo credentials + step-by-step login instructions for role flows (`Customer`, `Staff`, `Dairy Admin`) in App content -> App access.
- [ ] **Permissions Declarations:** Review manifest permissions verified by `aapt2` (`CAMERA`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `USE_BIOMETRIC`, `INTERNET`, storage `maxSdkVersion='32'`); confirm Play Console justifies `CAMERA` (QR/OCR/biometric where enabled) and `LOCATION` (collection center & field attendance geofencing where enabled).
- [ ] **Store Listing Text:** Prepare final App Name, Short Description (<= 80 chars), Full Description (<= 4000 chars) ensuring **no claims of unverified hardware peripherals** unless physically tested first.
- [ ] **Feature Graphic (`1024x500`):** Create PNG or JPEG `1024 x 500 px` feature graphic (currently **missing** from repo).
- [ ] **Phone Screenshots:** Capture >= 2 phone screenshots (min dimension 320 px, max 3840 px, aspect ratio <= 2:1, JPEG or 24-bit PNG with no alpha) from real or verified builds (currently **missing** from repo).
- [ ] **App Icon (`512x512`):** Export `512 x 512 px` 32-bit PNG (with alpha), <= 1024 KB for Play Console (`apps/dfarm-customer-app/assets/branding/icon.png` is currently `1024x1024`, `551,583` bytes; `adaptive-icon.png` `1024x1024`, `535,038` bytes; `splash.png` `1284x2778`, `318,493` bytes; `dfarm_logo_header.png` `113,318` bytes).
- [ ] **Play App Signing & Upload Key Registration:** Enroll app in Play App Signing; upload `dfarm-upload-certificate.pem` exported from the operator's RSA 4096 upload keystore.
- [ ] **Internal Testing Track & Closed Testing / Staged Rollout:** Upload signed `app-release.aab` to **Internal testing** first; verify Play Pre-launch report and physical-device testers; if publishing under a personal developer account created on or after Nov 13, 2023, satisfy **>= 12 opted-in testers continuously for >= 14 days** in Closed testing before Production access, then use staged rollout (`5% -> 20% -> 50% -> 100%`). Target SDK is already `targetSdkVersion=36` (Android 16), meeting the Aug 31, 2026 Play requirement.

---

## 7. G10.5 — Dedicated Isolated Cloud Staging Readiness

- **Repo-Owned Hardening (`PASS`):**
  - Client API config modules (`apps/dfarm-customer-app/src/services/api-client.ts`, `apps/dfarm-dairy-admin/src/api/client.ts`, `apps/dfarm-super-admin/src/api/client.ts`, `apps/dfarm-super-admin/src/features/auth/ActivationPage.tsx`, `apps/dfarm-super-admin/vite.config.ts`) fail closed when `EXPO_PUBLIC_APP_ENV=staging` or `VITE_APP_ENV=staging`, prohibiting fallback to production origins (`dfarm-backend.onrender.com`, `dfarm.pankajye5656.workers.dev`).
  - `render.staging.yaml.example` Blueprint created with placeholders only (`0` real credentials).
  - Isolation scanner check (`node scripts/verify-staging-isolation.mjs --target=render.staging.yaml.example`): `Scanned 1 file(s) in render.staging.yaml.example: 0 production marker(s)`, `STAGING_ISOLATION_VERIFIED=PASS`.
- **Cloud Provisioning Status (`BLOCKED` — external infrastructure required):**
  - Local developer `.env*` files on disk reference production Supabase (`fecxjzwookyirqbptsqg.supabase.co`), Render (`dfarm-backend.onrender.com`), Cloudflare Workers (`dfarm.pankajye5656.workers.dev`), Dove SMS (`mobicomm.dove-sms.com`), and Bazaarlink OCR (`api.bazaarlink.ai`).
  - **Mandatory Staging Isolation Requirements Before Deployment:**
    1. Separate Supabase/PG17 staging database project (zero shared tables/credentials with `fecxjzwookyirqbptsqg`).
    2. Separate JWT, HMAC, refresh-token, and field-level biometric encryption secrets.
    3. Separate object storage bucket (`SUPABASE_URL` / bucket keys).
    4. Separate sandbox SMS configuration or `ALLOW_TEST_PREVIEW_OTP` scoped strictly to non-prod staging with synthetic test phone numbers (never production `mobicomm.dove-sms.com` live balance).
    5. Separate OCR endpoint/key (`VISION_OCR_BASE_URL` sandbox or disabled).
    6. Restricted team/VPN/IP access; zero production data copied without approved anonymization/sanitization.
    7. Build staging bundles with explicit `EXPO_PUBLIC_APP_ENV=staging` / `VITE_APP_ENV=staging` and verify bundles contain zero production URLs using `scripts/verify-staging-isolation.mjs`.

---

## 8. G10.6 — Physical Android & Hardware Readiness

- **Physical Android Handset Verification:** **`NOT EXECUTED`** (Phase 10 tested on Android 15 emulator only; no physical phone attached in Phase 10 or Phase 10.1).
- **Physical Dairy Peripherals Verification:** **`NOT EXECUTED`** — The following capabilities remain **UNVERIFIED** and MUST be omitted from verified release/marketing claims until tested against real connected devices:
  - EKOMILK ultrasonic milk analyzer
  - ESP32 bridge hardware
  - Weighing scale
  - RFID reader
  - Physical camera / biometric hardware workflow on target Android phones
  - ESC/POS thermal receipt printer

### Physical Android Handset Acceptance Checklist (Must Execute Before Staged Rollout)
- [ ] **Installation & Upgrade:** Fresh install of upload-signed release APK/AAB from Internal Testing track on >= 2 physical Android devices (e.g., Android 13–15 low/mid-tier + flagship).
- [ ] **First Launch & Cold Start:** Verify splash, locale selection (EN/MR/KN), no immediate crashes or missing font/asset errors.
- [ ] **Login & Logout:** OTP/credential sign-in across Customer and Staff roles, token refresh, full session revocation on logout (`routeGuard` redirects cleanly).
- [ ] **Background / Resume:** Background app for 5+ min and switch apps; resume without frozen UI or orphaned API calls.
- [ ] **Offline Operation:** Toggle Airplane Mode -> perform supported offline queue operations -> confirm UI clarity -> restore network and verify sync reconciliation.
- [ ] **Force-Stop Recovery:** Force-stop via Android App Info mid-session; relaunch and verify intact state without corrupt partial writes.
- [ ] **SQLite / SQLCipher Persistence:** Confirm encrypted local DB (`expo.sqlite.useSQLCipher=true`) initializes cleanly, persists across restarts/force-stops, and clears/isolates sensitive records on user switch/logout.
- [ ] **Camera Permission & Runtime:** Test Allow, Deny-once, and Deny-permanently -> Settings deep-link recovery.
- [ ] **Location Permission & Runtime:** Test precise/approximate prompts and graceful fallback when location services are disabled.
- [ ] **Push Notifications (if enabled):** Verify permission prompt, foreground banner, background delivery, and tap deep-link routing.
- [ ] **Thermal & Memory Profiling:** 15–20 min sustained navigation/sync inspection via Android Studio Profiler (`dumpsys meminfo com.dfarm.customer`); confirm no OOM or thermal runaway.
- [ ] **Network Transition & Session Expiry:** Switch Wi-Fi <-> cellular 4G/5G mid-request; verify `401`/expired token triggers orderly re-auth rather than silent spinner lock.

---

## 9. G10.7 — Full Test & Build Verification Results

| Check / Suite | Baseline (Phase 10) | Phase 10.1 Command / Scope | Observed Phase 10.1 Result | Status | Newly Introduced Failures |
|---|---:|---|---|---|---:|
| **Migration Catalog Validation** | 72 total / 71 active | `node scripts/migrate.js --validate-only` | `totalEntries: 72`, `activeEntries: 71`, `quarantinedEntries: 1`, `controlPlaneCount: 22`, `tenantOperationalCount: 59`, `diskSqlFilesChecked: 72` | **PASS** | 0 |
| **Backend TypeScript Build** | Pass | `npm run build:backend` | Exited `0`; generated `services/backend/dist/presentation/pages/publicPages.js` | **PASS** | 0 |
| **Backend Test Suite** | 191 pass | `node --test` across all 29 `services/backend/tests/*.test.mjs` at `~14:24 IST` | Exited `1`: `169` pass / `3` direct fail / `19` cancelled across `37` suites (`28/33` top-level `ok`, `5` `not ok`, `0` skipped, `139422.8047 ms`). `global-401-auth-regression`, `phase7-web-integration-contracts`, `support-071-helpdesk`, `unified-auth-and-device-security` + 24 others passed; 5 pre-existing suites hit off-shift mid-day IST gap (`[12:00..16:00)`) — see note below | **FAIL (Pre-existing wall-clock dependence)** | **0** |
| **Expo Customer App Jest** | 110 pass | `npx --workspace=apps/dfarm-customer-app jest --runInBand` | `23/23` suites passed, `111/111` tests passed (includes new signing + localization parity checks) | **PASS** | 0 |
| **Expo Customer App TypeScript** | Pass | `npm --workspace=apps/dfarm-customer-app run typecheck` | Exited `0` | **PASS** | 0 |
| **Dairy Admin Tests** | 45 pass | `npx --workspace=apps/dfarm-dairy-admin vitest run --fileParallelism=false` | `14/14` files passed, `45/45` tests passed | **PASS** | 0 |
| **Dairy Admin Build** | Pass | `npm run build --workspace=apps/dfarm-dairy-admin` | Exited `0` | **PASS** | 0 |
| **Collection PWA Tests** *(untouched)* | 41 pass | `npx --workspace=apps/dfarm-collection-app vitest run --fileParallelism=false` | `11/11` files passed, `41/41` tests passed | **PASS** | 0 |
| **Super Admin Tests** | 4 pass | `npx --workspace=apps/dfarm-super-admin vitest run --fileParallelism=false` | `2/2` files passed, `4/4` tests passed | **PASS** | 0 |
| **Super Admin Build** | Pass | `npm run build --workspace=apps/dfarm-super-admin` | Exited `0` | **PASS** | 0 |
| **Expo Web Production Export** | Pass | `npx --workspace=apps/dfarm-customer-app expo export --platform web --clear` | `1155` modules, `43` web bundles, `20` assets, `dist/_headers` = `True` | **PASS** | 0 |
| **Expo Android JS/Hermes Export** | Pass | `npx --workspace=apps/dfarm-customer-app expo export --platform android --clear` | `1530` modules, `28` assets, `4.8MB` `.hbc` | **PASS** | 0 |
| **Headless Chromium & Secret Hygiene (4 Web Bundles)** | Pass | Playwright Chromium (`chromium-1181\chrome-win\chrome.exe`) + `runPlayUrlSmokeChecks` + 43-chunk JS scan | Exited `0`: `pageErrors=0`, `consoleErrors=0`, `LS_TOKENS=0`, `WEB_BUNDLE_SECRET_HYGIENE=PASS` across all 4 web apps + `/privacy` + `/account-deletion` | **PASS** | 0 |
| **Staging Blueprint Isolation Scan** | N/A (new) | `node scripts/verify-staging-isolation.mjs --target=render.staging.yaml.example` | `Scanned 1 file(s) in render.staging.yaml.example: 0 production marker(s)`, `STAGING_ISOLATION_VERIFIED=PASS` | **PASS** | 0 |
| **PG17 Verification Script Dry-Run + Node Syntax** | N/A (new) | PowerShell AST + guard tests; `node --check` on 7 `.mjs` scripts | `PS1_PARSE_OK`, `SAFETY_GUARD_OK`, `NO_PG_FAIL_CLOSED_OK`, `DOCKER_STOPPED_OK`, `exit=0` on all 7 `.mjs` files | **PASS** | 0 |
| **Android Debug Gradle Build** | Pass | `.\gradlew.bat assembleDebug --no-daemon` | `DEBUG_EXIT=0` (`BUILD SUCCESSFUL in 1m 57s`, `app-debug.apk` `308,374,572` bytes) | **PASS** | 0 |
| **Android Release Signing Gate** | Fail (was debug-signed) | `.\gradlew.bat assembleRelease bundleRelease --no-daemon` + `debug.keystore` override test | Both failed closed (`RELEASE_GATE_EXIT=1`, `DEBUG_KEYSTORE_REJECT_EXIT=1`) | **PASS (gate) / BLOCKED (artifact)** | 0 |
| **Android Signed Release APK/AAB** | Invalid debug-signed | N/A (operator upload key missing) | Refused build without upload key | **NOT EXECUTED** (`BLOCKED`) | — |
| **Live PG17 Migration & `pg_dump`/`pg_restore`** | Not Executed | N/A (`psql`/`pg_dump`/`pg_restore` missing; Docker stopped) | Not run | **NOT EXECUTED** | — |

### Detailed Note on the 5 Pre-Existing Backend Wall-Clock Failures (`14:24 IST`)
Every failure in the `14:24 IST` `node --test` run stemmed from `resolveShiftInTimeZone(new Date(), 'Asia/Kolkata')` falling outside active scheduled windows (`[05:00..12:00)` and `[16:00..23:00)` IST):
1. `audit-problems-1-to-4.test.mjs:57` — `before()` failed (`resolveShiftInTimeZone` returned `null` -> `kiosk_shift_sessions_constraint_1`; 4 subtests cancelled).
2. `offline-sync-provisional-rfid-ledger.test.mjs:466` — subtest `11.3 & 11.5` failed (`POST /api/v1/sales` -> `409 SHIFT_CLOSED`, `"Evening shift opens at 16:00."`).
3. `phase4-4-2-center-isolation.test.mjs:400` — `before()` failed (`resolveShiftInTimeZone` returned `null` -> `chk_shift_type` on `collection_shifts`; 13 subtests cancelled).
4. `phase4-7-reports-center-isolation.test.mjs:453` — `before()` failed (`POST /api/v1/sales` -> `409 SHIFT_CLOSED`, `"Evening shift opens at 16:00."`; 2 subtests cancelled).
5. `root-cause-fixes-regression.test.mjs:62,105,593` — `P3` crashed on `shift[0]` (`activeShift` was `null`); `P4G` failed (`isCollectionOpen: false`, `"Evening shift opens at 16:00"`).

*(Per safety rules, tests were NOT edited, skipped, or altered to pass. Rerun backend tests during active IST shift windows `[05:00..12:00)` or `[16:00..23:00)` IST to observe all 191/191 subtests against scheduled shift hours.)*

---

## 10. Artifact Signing Status Summary

| Artifact | Path | Size / Timestamp | Signing Status | Release Eligibility |
|---|---|---|---|---|
| **Debug APK (Phase 10.1)** | `apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk` | `308,374,572` B (`2026-12-18 14:37:32`) | Signed with `CN=Android Debug` (`SHA-256: fac61745...33b9c`) | QA/Emulator Debug Only (**Not Play-eligible**) |
| **Stale Release APK (Phase 10 pre-fix)** | `apps/dfarm-customer-app/android/app/build/outputs/apk/release/app-release.apk` | `153,063,208` B (`2026-12-18 12:01:14`) | Signed with `CN=Android Debug` (`SHA1withRSA`, stale artifact) | **INVALID / PROHIBITED FOR RELEASE** |
| **Stale Release AAB (Phase 10 pre-fix)** | `apps/dfarm-customer-app/android/app/build/outputs/bundle/release/app-release.aab` | `106,931,159` B (`2026-12-18 12:01:39`) | Signed with `CN=Android Debug` (`SHA1withRSA`, stale artifact) | **INVALID / PROHIBITED FOR RELEASE** |
| **Production Upload-Signed Release APK/AAB** | `NOT GENERATED` | — | **BLOCKED — OPERATOR UPLOAD KEY REQUIRED** | Pending operator upload keystore |

---

## 11. Remaining Operator Actions (In Order)

1. **P0 — Provision Production Android Upload Keystore & Verify Release APK/AAB (`G10.1`):**
   Run the `keytool` + backup + `gradlew clean assembleRelease bundleRelease` + `apksigner` / `jarsigner` commands in Section 4; capture SHA-256 fingerprint evidence (never commit keystore or passwords).
2. **P0 — Execute Live PostgreSQL 17 Migration & `pg_dump`/`pg_restore` Verification (`G10.2`):**
   Start Docker Desktop (or install PG17 client tools) and run `pwsh -File .\scripts\verify-pg17-migration-and-backup.ps1` and `-RunDeepPgSuites`.
3. **P1 — Provision & Verify Isolated Cloud Staging (`G10.5`):**
   Create isolated Supabase/PG17 staging DB, separate auth/JWT/HMAC/storage/SMS sandbox credentials, build staging bundles with `EXPO_PUBLIC_APP_ENV=staging` / `VITE_APP_ENV=staging`, and run `node .\scripts\verify-staging-isolation.mjs` on staging outputs.
4. **P0 — Deploy Public Legal Pages & Complete Play Console Setup (`G10.3` & `G10.4`):**
   Deploy `/privacy` and `/account-deletion` under HTTPS production domains, run `node .\scripts\smoke-test-play-urls.mjs --api-url=... --web-url=...`, generate `1024x500` feature graphic + screenshots + `512x512` PNG icon, complete Data Safety / IARC / Target Audience / App Access / Play App Signing registration, and verify deletion SLA (`<= 30 days`) for `ACCOUNT_ACCESS` requests.
5. **P1 — Execute Physical Android & Track Acceptance (`G10.6` & `G10.4`):**
   Run Internal Testing + physical handset checklist on >= 2 physical devices (and >= 12 testers / 14 days Closed Testing if applicable). Keep EKOMILK, ESP32, weighing scale, RFID reader, physical biometric peripherals, and ESC/POS printer disabled or unadvertised until connected and verified.
6. **Optional Window Check (`G10.7`):**
   Re-run `npm test --workspace=services/backend` (or `node --test`) between `05:00–12:00` or `16:00–23:00` IST if strict green exit code is desired before tagging a release branch.

---

## 12. Final Git Status & Proof Collection PWA Has Zero Diff

**Status:** **PASS** (verified after final edit)

- **Branch (`git rev-parse --abbrev-ref HEAD`):** `feat/unified-dairy-operations-platform`
- **HEAD (`git rev-parse HEAD`):** `3e294c4586b2fb6bdf296fbbef8bf82b2d451b20` (unchanged; zero commits, pushes, or tags made)
- **`git status --porcelain` summary:** `21` modified tracked (`M`) files + `9` untracked (`??`) files (exactly the 21 tracked edits + 8 new code/config files + `DDFARM_PHASE_10_1_RELEASE_BLOCKER_CLOSURE_REPORT.md` listed in Section 3)
- **`git diff -- apps/dfarm-collection-app`:** empty (`0` bytes)
- **`git status --short -- apps/dfarm-collection-app`:** empty (`0` files modified/untracked in Collection PWA)
