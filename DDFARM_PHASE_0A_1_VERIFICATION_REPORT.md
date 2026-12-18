# DDFarm — Phase 0A.1: Production-Grade Verification Gate Report

**Gate Status:** **VERIFIED** *(Database, Security, Concurrency, RLS/Grants, Backend Regressions, Expo Typecheck/Jest/Bundle, Debug APK compilation, and Feature Preservation verified; live physical-device/emulator OTP UI flows and signed production release APK/AAB remain blocked/not tested due to external/hardware constraints documented in Sections 10–12.)*

**Date:** 2026-12-15  
**Repository:** `Swiftify0099/DFarm`

---

## 1. Actual Branch, HEAD, Upstream & Worktree State

| Check | Result |
| :--- | :--- |
| Current Branch | `feat/unified-dairy-operations-platform` |
| Upstream Tracking | `origin/feat/unified-dairy-operations-platform` |
| Current `HEAD` | `bca77758a19bca1b538a84f2191b38d9a2a572f0` |
| Previously Reported `HEAD` | `28dd0bcf3133665e2a6e9ebc5d3aa560f90ff65f` |
| Difference vs Report | `HEAD` is **2 commits ahead** of `28dd0bcf`: `f2bf0403` (*feat: implement unified login and device security features...*) committed the prior uncommitted Phase 0A work, and `bca77758` (*feat: implement annual bonus and support helpdesk features...*) added Phase 2B/2C along with migrations `070` and `071`. |
| Comparison vs `origin/main` | `origin/main` is at `30e129f6160ac3225d56b7cc9bfd6e333d7ac182`; `HEAD` is **3 ahead / 3 behind** (`git rev-list --left-right --count origin/main...HEAD` -> `3 3`). |
| Active Worktree | `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init` (`bca77758 [feat/unified-dairy-operations-platform]`) |
| Sibling Worktrees | `C:/Users/panka/OneDrive/Desktop/DFarm` (`f6faf199 [stabilization/dfarm-two-app-stability]`), `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_mobile_app` (`6a3b890c [dfarm_customer_mobile_app]`), `C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_trilingual_localization` (`37cfcdb4 [feat/dfarm-trilingual-localization]`) |
| Starting Workspace Status | Clean working tree (`bca77758`, zero uncommitted edits prior to verification). |

---

## 2. Workspace Status & Files Changed During Verification

Workspace safety rules were strictly observed: no `git reset`, `clean`, `stash`, `rebase`, `merge`, `commit`, or `push`; migrations `001`–`068` untouched; Android package ID and iOS bundle identifier `com.dfarm.customer` untouched; zero production database writes or tests; Collection PWA IndexedDB/pending queue untouched.

### Modified / Created Tracked Files (`7` modified + `1` report created)

| File | Reason |
| :--- | :--- |
| [069_unified_identity_and_personal_devices.sql](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/069_unified_identity_and_personal_devices.sql) | **Confirmed Defect #2 fix:** Revoked `ALL` table/function privileges from `PUBLIC`, `anon`, and `authenticated` (blocking `TRUNCATE` exposed under Supabase default ACLs), granted DML/execute only to `service_role`, scoped `pg_policies` cleanup to `schemaname = current_schema()`, added `WITH CHECK (false)` on `deny_all_non_service`, and added `service_role_full_access`. |
| [UnifiedAccountResolutionService.ts](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/UnifiedAccountResolutionService.ts) | **Confirmed Defect #3 fix:** Removed non-existent `m.customer_name` from `customer_dairy_memberships` `SELECT` and fallback `INSERT` (`ON CONFLICT (organization_id, global_customer_id) DO NOTHING`), resolving `customerName` from active tenant DB `customers.full_name`. |
| `services/backend/dist/application/services/UnifiedAccountResolutionService.{js,js.map,d.ts.map}` | Rebuilt backend TypeScript artifacts (`npm run build:backend`). |
| [unified-auth-and-device-security.test.mjs](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/tests/unified-auth-and-device-security.test.mjs) | Removed non-existent `customer_name` column from `INSERT INTO customer_dairy_memberships` test seeds to match migration `037`. |
| [test-migration-069-pg.mjs](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/scripts/test-migration-069-pg.mjs) | **Confirmed Defect #1 fix:** Fixed broken `executeMigrationTrackCore` signature, removed harness-side locks in favor of real trigger `FOR UPDATE NOWAIT` probing, and implemented Gates A–E across isolated disposable PG databases. |
| [DDFARM_PHASE_0A_1_VERIFICATION_REPORT.md](file:///C:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_0A_1_VERIFICATION_REPORT.md) | Verification gate deliverable. |

*Note:* Untracked local file `apps/dfarm-customer-app/.env` pre-existed in the workspace (untouched). Android Debug build artifacts reside in gitignored `apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk`. Expo Android export output was written outside the repo under `<appDataDir>/brain/986892ef-15b2-418c-ae21-8bdaa6c046d8/scratch/expo-android-export`.

---

## 3. Migration 069 Clean-Database Execution Result — `PASS`

- **Prior `REAL_POSTGRES_UNAVAILABLE` Root Cause:**
  1. Docker Desktop / local PostgreSQL daemon was stopped on the host (`localhost:5432` and `54322` had no listener). When `TEST_POSTGRES_URL` is unset/unreachable, `scripts/test-migration-069-pg.mjs` intentionally exits with code `2` and `STATUS: REAL_POSTGRES_UNAVAILABLE`.
  2. In addition, the prior `scripts/test-migration-069-pg.mjs` passed `(migrationsDir, schemaName)` instead of `('control_plane', { migrationsDir })` to `executeMigrationTrackCore(...)`, which immediately threw `Refusing arbitrary migration track` even when a PostgreSQL instance was supplied.
- **Disposable Test Environments Used:**
  - Container 1: `postgres:17-alpine` on `127.0.0.1:55432` (`dfarm-p0a-pg`, removed after verification).
  - Container 2: `public.ecr.aws/supabase/postgres:17.11.0.018` on `127.0.0.1:55433` (`dfarm-p0a-supa-pg`, removed after verification; includes native Supabase `anon`/`authenticated`/`authenticator`/`service_role` roles and default ACLs).
  - Each run created a fresh clean database (`dfarm_p0a_verify_*`), applied simulated Supabase default ACLs, ran Gates A–E, and dropped the database in `finally`.
- **Checks Executed (`PASS`):**
  - `npm run db:validate` passed (`totalEntries: 70`, `activeEntries: 69`, `quarantinedEntries: 1`, `controlPlaneCount: 21`, `tenantOperationalCount: 57`, `diskSqlFilesChecked: 70`). Migration `069_unified_identity_and_personal_devices.sql` is registered under `CONTROL_PLANE_MIGRATIONS`.
  - Clean execution of `CONTROL_PLANE_MIGRATIONS` (`001`..`069`+) succeeded cleanly (`res069.status === 'APPLIED'`, 64-char SHA-256 checksum).
  - Re-run idempotency passed (`SKIPPED_ALREADY_APPLIED`, `checksumMismatch: false`).
  - Tampering `schema_migrations.checksum` for `069` reliably triggered `checksumMismatch: true`.
  - Verified all 7 tables present in `public` with `rowsecurity = true`: `unified_otp_challenges`, `global_mobile_app_identities`, `global_mobile_app_devices`, `global_mobile_app_sessions`, `global_mobile_app_device_events`, `global_mobile_app_security_alerts`, `staff_invitations`.
  - Verified partial unique/lookup indexes on `global_mobile_app_devices`: `uq_mobile_device_active_primary`, `uq_mobile_device_active_secondary`, `uq_mobile_device_active_installation`, `uq_mobile_device_active_credential`, `uq_mobile_device_active_pubkey`, `idx_mobile_devices_person_status`.
  - Verified triggers: `trg_enforce_max_two_active_mobile_devices`, `set_global_mobile_identities_updated_at`, `set_global_mobile_devices_updated_at`, `set_staff_invitations_updated_at`.
  - Verified `CHECK` constraints on `global_mobile_app_devices`: `chk_mobile_device_slot`, `chk_mobile_device_status`, `chk_mobile_device_platform`, `chk_mobile_device_revocation_state`.

---

## 4. PostgreSQL Device Constraint Results — `PASS`

Verified in Gate B on both PG17 Alpine and Supabase PG 17.11:

- First device for `personA` registers in slot `PRIMARY` (`ACTIVE`).
- Duplicate active `PRIMARY` insert for `personA` fails with SQLSTATE `23505` (`uq_mobile_device_active_primary`).
- Second device for `personA` registers in slot `SECONDARY` (`ACTIVE`).
- Third active device / duplicate `SECONDARY` insert fails in DB (`P0001` / `23505`).
- Inconsistent revocation state (`REVOKED` with `revoked_at IS NULL`) fails with `23514` (`chk_mobile_device_revocation_state`).
- Independent person `personB` registers its own `PRIMARY` + `SECONDARY` devices cleanly; cross-person active `installation_id` reuse fails (`23505` / `23503`).
- Revoking `personA`'s `SECONDARY` frees the active slot (`COUNT(*) = 1`), inserting a replacement active `SECONDARY` succeeds, and attempting to un-revoke the old revoked row back to `ACTIVE` fails (`P0001` / `23505`).

---

## 5. PostgreSQL Concurrency Results — `PASS`

Verified in Gate C on separate `pg.Client` connections with **zero** test-harness locking:

- `tx1` opens `BEGIN` and inserts an uncommitted `SECONDARY` row for `personC`.
- A separate `lockProbe` connection runs `SELECT id FROM global_mobile_app_identities WHERE id = $1 FOR UPDATE NOWAIT` and immediately rejects with SQLSTATE `55P03` (`lock_not_available`), proving `trg_enforce_max_two_active_mobile_devices` itself acquires the person-level `FOR UPDATE` row lock.
- Competing `tx2` attempts a concurrent `SECONDARY` insert for `personC`: `tx2` stays blocked behind `tx1`'s trigger lock (`tx2Settled === false` after 200ms) until `tx1` issues `COMMIT`, then `tx2` fails with SQLSTATE `P0001` (`DEVICE_LIMIT_REACHED`).
- Rollback & retry: `tx3` holds `SECONDARY` uncommitted; `tx4` waits behind the trigger `FOR UPDATE` lock; `tx3` executes `ROLLBACK`; `tx4` unblocks, commits, and leaves `personC` at exactly `2` active devices.
- Simultaneous `PRIMARY` registration race (`tx5` vs `tx6`) on fresh `personD` produces strictly `1` winner (`OK`) and `1` loser (`23505`).

---

## 6. RLS and Grants Results — `PASS` *(After Confirmed Defect #2 Fix)*

Verified in Gate D across all 7 migration 069 tables on both PG17 Alpine and Supabase PG 17.11:

- **Defect Found & Fixed:** Before the fix, Supabase `pg_default_acl` automatically granted `arwdDxtm` (`TRUNCATE` included) on new `public` tables to `anon` and `authenticated`. Because RLS does not block `TRUNCATE`, `SET LOCAL ROLE authenticated; TRUNCATE global_mobile_app_security_alerts;` could succeed despite `relrowsecurity = true`. Migration 069 now revokes `ALL` privileges from `PUBLIC`, `anon`, and `authenticated` on all 7 tables and `enforce_max_two_active_mobile_devices()`.
- **Policies Inspected (`pg_policies`):** Every 069 table has `deny_all_non_service` (`qual = 'false'`, explicit `WITH CHECK (false)`) and `service_role_full_access` (`TO service_role`, `qual = 'true'`).
- **Grants Verified (`has_table_privilege`):** `public`, `anon`, and `authenticated` have `false` for all 7 checked privileges (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`) across all 7 tables. `service_role` has `SELECT`, `INSERT`, `UPDATE`, `DELETE` = `true` and `TRUNCATE` = `false`.
- **Live Access Checks:**
  - `SET LOCAL ROLE anon`, `SET LOCAL ROLE authenticated`, and `SET LOCAL ROLE authenticator; SET LOCAL ROLE authenticated` all fail with SQLSTATE `42501` on `SELECT`, `DELETE`, `TRUNCATE`, and `INSERT`.
  - Temporarily granting DML inside a rolled-back transaction confirmed `deny_all_non_service` hides all rows (`0`) and blocks `INSERT` (`42501`) even if table privileges exist.
  - `SET LOCAL ROLE service_role` executes `INSERT` and `SELECT` cleanly while remaining subject to `trg_enforce_max_two_active_mobile_devices` (`P0001` / `23505`).

---

## 7. Session & Revocation Security Results — `PASS`

Verified in Gate E running compiled backend services (`PersonalDeviceService`, `HmacJwtTokenService`, `TokenRevocationService`, `resolveVerifiedPresentationUser`, `RefreshTokenUseCase`, `doveOtpService`, `UnifiedAccountResolutionService`) directly against disposable real PostgreSQL 17 (`REQUIRE_REAL_POSTGRES=1`):

- Registering `PRIMARY` and `SECONDARY` devices records 4 active JTI rows in `global_mobile_app_sessions` bound to each `mobile_device_id` (`access` + `refresh`), generates 1 security alert (`unreadAlertsCount === 1`), and rejects a 3rd device with `409 DEVICE_LIMIT_REACHED`.
- Revoking `SECONDARY` via `PersonalDeviceService.revokeSecondaryDevice` sets `status = 'REVOKED'`, stamps `revoked_at`, increments `session_version` to `2`, marks `global_mobile_app_sessions` rows revoked, and persists JTIs in durable `revoked_tokens`.
- After `SECONDARY` revocation:
  - Old `SECONDARY` access token fails `resolveVerifiedPresentationUser` (`401`).
  - Mismatched `mobileSessionVersion` (`99`) fails with `401 MOBILE_DEVICE_REVOKED`.
  - Revoked session JTI on an `ACTIVE` device fails `verifyActiveMobileDeviceSession` with `401 MOBILE_DEVICE_REVOKED`.
  - Old `SECONDARY` refresh token reports `tokenRevocationService.isRevoked(...) === true` and fails `RefreshTokenUseCase.execute` with `401 MOBILE_DEVICE_REVOKED`.
- Surviving `PRIMARY` refresh token rotates cleanly, keeping `mobileDeviceId` and leaving station `deviceId === undefined`.
- Station token with `deviceId: 'KIOSK-PG-01'` rotates and authenticates with `deviceId === 'KIOSK-PG-01'` and `mobileDeviceId === undefined`; control-plane `to_regclass('public.devices')` is `null` (strict separation from tenant station `devices`).
- `doveOtpService` enforces purpose isolation (`UNIFIED_AUTH` OTP fails `DEVICE_RECOVERY` verification, succeeds `UNIFIED_AUTH`).
- **Confirmed Defect #3 Verification:** Dual-role phone (`FARMER` membership in `customer_dairy_memberships` + `SUPERVISOR` in `users`) resolves `routingDecision === 'CONTEXT_CHOOSER'` cleanly on real PostgreSQL without failing on `customer_name`.

---

## 8. Backend & Platform Preservation Regression Results — `PASS`

*Note:* The 6 Node `.test.mjs` backend regression suites run with `test-harness.mjs` / `pg-mem` (in-memory SQL emulation); real PostgreSQL compatibility for Phase 0A SQL paths is separately verified by Gate E in Section 7 above.

| Suite | Result | Counts | Exit Code | Mode |
| :--- | :--- | :--- | :--- | :--- |
| `services/backend/tests/unified-auth-and-device-security.test.mjs` | **PASS** | `7 / 7` passed, `0` skipped | `0` | `pg-mem` |
| `services/backend/tests/auth-role-policy-readiness.test.mjs` | **PASS** | `9 / 9` passed, `0` skipped | `0` | `pg-mem` |
| `services/backend/tests/global-401-auth-regression.test.mjs` | **PASS** | `6` subtests (`7` reported including suite), `0` fail, `0` skipped | `0` | `pg-mem` |
| `services/backend/tests/unified-dairy-operations.test.mjs` | **PASS** | `6 / 6` passed, `0` skipped | `0` | `pg-mem` |
| `services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs` | **PASS** | `6 / 6` passed, `0` skipped | `0` | `pg-mem` |
| `services/backend/tests/retail-bulk-068-sales-dispatch.test.mjs` | **PASS** | `5 / 5` passed, `0` skipped | `0` | `pg-mem` |
| `apps/dfarm-collection-app` PWA Preservation (`vitest`) | **PASS** | `3` files, `16 / 16` tests passed, `0` skipped | `0` | `jsdom` |

### Verified Security Guarantees (Backend Regression + Real PG Gate E)

- **OTP Challenge Purpose Isolation:** Verified (`unified-auth-and-device-security` Test 2 & Gate E `UNIFIED_AUTH` vs `DEVICE_RECOVERY`).
- **No Account Enumeration Before OTP:** Verified (`unified-auth-and-device-security` Test 2 across farmer, staff, super-admin, and unknown phones).
- **Farmer Identity & Multi-Dairy Memberships:** Verified (`unified-auth-and-device-security` Test 3: `DIRECT_FARMER_DASHBOARD` vs `CUSTOMER_SELECT_DAIRY` + `/switch-dairy`).
- **All Active Staff Roles Resolved Without `LIMIT 1`:** Verified (`unified-auth-and-device-security` Test 5).
- **Farmer + Staff Account Selection Only After OTP:** Verified (`unified-auth-and-device-security` Test 4 & Gate E `CONTEXT_CHOOSER`).
- **Platform `SUPER_ADMIN` & `PLATFORM_OPERATOR` Blocked From Dairy/Mobile App:** Verified (`unified-auth-and-device-security` Test 5 & `auth-role-policy-readiness` Test 4).
- **Suspended Staff & Suspended Organizations Rejected:** Verified (`unified-auth-and-device-security` Test 5 & `auth-role-policy-readiness` Test 6).
- **Client Role / Organization / Dairy Spoofing Rejected:** Verified (`unified-auth-and-device-security` Test 4).
- **Staff Invitations Expiring & Single-Use:** Verified (`unified-auth-and-device-security` Test 7).
- **Station/Kiosk Auth Backward-Compatible:** Verified (`unified-auth-and-device-security` Test 7, `auth-role-policy-readiness` Test 3, and Gate E `KIOSK-PG-01`).
- **Revoked Mobile Devices Cannot Continue Using Old Sessions:** Verified (`unified-auth-and-device-security` Test 6 & Gate E).

### Section 5 Feature Preservation Check — `PASS`

- Git history (`git diff --stat f2bf0403^..f2bf0403` and `28dd0bcf..HEAD`) confirms Phase 0A (`f2bf0403`) made **zero modifications** to:
  - `apps/dfarm-collection-app/` (IndexedDB storage, offline records, and sync queues preserved; verified by `vitest run src/test/pwa-sync-and-network.test.ts src/test/pwa-safe-auto-update.test.ts src/test/audit-problems-1-to-4-kiosk.test.tsx`).
  - `apps/dfarm-super-admin/` (platform portal routing in `src/App.tsx` and `requirePlatformStaffRole` / `requireSuperAdminRole` in `super-admin.routes.ts` intact).
  - Existing Customer/Farmer Expo screens: `apps/dfarm-customer-app/src/app/(auth)/login.tsx`, `verify-otp.tsx`, `select-dairy.tsx`, `(main)/index.tsx`, `(main)/collection.tsx`, `(main)/ledger.tsx`, `(main)/bills.tsx`, `(main)/profile/update-face.tsx`, and `(onboarding)/*` (`dairy-discovery.tsx`, `register.tsx`, `face-enroll.tsx`, `pending-approval.tsx`).
  - Backend station routes (`services/backend/src/presentation/routes/devices.routes.ts`) remain separate from personal mobile devices.

---

## 9. Expo Typecheck & Jest Results — `PASS`

- **TypeScript Check (`tsc --noEmit` via `npm run typecheck --workspace=apps/dfarm-customer-app`):** **PASS** (exit `0`, zero type errors).
- **Jest Unit/Client Suite (`npx jest --verbose` in `apps/dfarm-customer-app`):** **PASS** (`5 / 5` suites passed, `16 / 16` tests passed, `0` skipped, `0` failed, exit `0`; Jest printed open-handle force-exit warning). *Runs with mocked network/storage layers — does not prove live device/OTP execution.*
  - `src/test/support-071-operations.test.ts`: `2 / 2` passed
  - `src/test/normalizers-and-auth.test.ts`: `3 / 3` passed
  - `src/test/customer-operations.test.ts`: `4 / 4` passed
  - `src/test/auth-401-refresh.test.ts`: `2 / 2` passed
  - `src/test/unified-auth-and-devices.test.ts`: `5 / 5` passed (trilingual EN/MR/KN toggle, persistent `installationId`/`deviceCredential`, stale `X-Dairy-Id` clearing, Farmer vs Staff route-group isolation + Super Admin block, `401 MOBILE_DEVICE_REVOKED` forced logout)

---

## 10. Android Build & Export Results

*(Expo JS bundle export and native APK/AAB builds are reported strictly separately as required.)*

| Deliverable | Status | Result / Notes |
| :--- | :--- | :--- |
| Android Package & iOS Bundle ID | **PASS** | `com.dfarm.customer` verified unchanged across `apps/dfarm-customer-app/app.json`, `app.config.ts`, `android/app/build.gradle`, and `strings.xml` (`app_name = DDFarm`). |
| Expo JS/Hermes Bundle Export (`expo export --platform android`) | **PASS** | Exit `0`: bundled `1438 modules` -> `_expo/static/js/android/entry-c6dc21bb4463b0fed6c2a555b441022d.hbc` (`3.7MB`), `28` assets, `metadata.json` (`1.9KB`). **JS/Hermes bundle only — NOT a signed production APK/AAB.** |
| Native Android Debug APK (`.\gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64`) | **PASS** | Exit `0` (`BUILD SUCCESSFUL in 22m 36s`, `346 actionable tasks: 302 executed, 44 up-to-date`). Output: `apps/dfarm-customer-app/android/app/build/outputs/apk/debug/app-debug.apk` (`92,912,131` bytes, debug-signed `x86_64` slice). |
| Signed Production Release APK / AAB (`assembleRelease` / `bundleRelease`) | **NOT TESTED** | Not built. Moreover, `apps/dfarm-customer-app/android/app/build.gradle` currently assigns `signingConfig signingConfigs.debug` to the `release` buildType (a dedicated production upload keystore is not configured in Gradle). *(Pre-existing `android/app/build/outputs/apk/release/app-release.apk` dated `12/04/2026` predates Phase 0A.)* |

---

## 11. Real Device / Emulator Tests Performed

- **Hardware / Emulator Environment:**
  - `adb devices -l`: zero physical Android devices attached.
  - Existing AVD `Pixel_9_Pro_XL_API_Baklava` (Android API 35) initially failed to launch due to host commit memory pressure (`Needed: 15552 MB`, `Remaining: 861 MB` while Docker Desktop/Gradle were active). After stopping Docker Desktop and Gradle daemons, headless boot succeeded (`BOOT_COMPLETED:1`, `emulator-5554`), and the emulator was shut down cleanly after diagnostics.
  - **APK Install Blocker:** `adb -s emulator-5554 install -r apps\dfarm-customer-app\android\app\build\outputs\apk\debug\app-debug.apk` failed (`ADB_INSTALL_EXIT:1`): `android.os.ParcelableException: java.io.IOException: Requested internal only, but not enough space`. `adb shell df -h` showed `/data` has only `379M` available out of `5.8G` (`94%` used by pre-existing user apps on the AVD), below PackageInstaller's internal threshold for the `88.6 MiB` debug APK. Existing AVD data/apps were preserved untouched.
  - **OTP / Backend Constraint:** `apps/dfarm-customer-app/.env` configures `EXPO_PUBLIC_API_URL=https://dfarm-backend.onrender.com/api/v1` and `EXPO_PUBLIC_DOVE_SMS_KEY` (live remote backend & SMS gateway); live OTP UI scenarios must not run destructively against production.

### Required Scenarios Status

| # | Scenario | Live Emulator / Physical Device Status | Underlying Code/Mock Verification Note |
| :--- | :--- | :--- | :--- |
| 1 | Registered Farmer logs in with mobile number + OTP | **BLOCKED** *(AVD `/data` 379M install limit + live OTP/prod URL boundary)* | API/backend verified in `unified-auth-and-device-security` (`pg-mem`). |
| 2 | Farmer reaches existing Farmer dashboard | **BLOCKED** | Client routing (`useUnifiedAuth.ts`, `routeGuard.ts`) & Jest (`5/5`) passed with mocks. |
| 3 | Staff logs in and reaches role-specific route | **BLOCKED** | Verified in `unified-auth-and-device-security` & PG Gate E. |
| 4 | Farmer + Staff sees account selection after OTP | **BLOCKED** | Verified in `unified-auth-and-device-security` Test 4 & PG Gate E (`CONTEXT_CHOOSER`). |
| 5 | Multiple dairy memberships show only authorized dairies | **BLOCKED** | Verified in `unified-auth-and-device-security` Tests 3 & 5. |
| 6 | Staff invitation activation works | **BLOCKED** | Verified in `unified-auth-and-device-security` Test 7. |
| 7 | First mobile is `PRIMARY` | **BLOCKED** | Verified in Real PG Gates B/E & `unified-auth-and-device-security` Test 6. |
| 8 | Second mobile is `SECONDARY` | **BLOCKED** | Verified in Real PG Gates B/E & `unified-auth-and-device-security` Test 6. |
| 9 | Third mobile is blocked | **BLOCKED** | Verified in Real PG Gates B/C/E & `unified-auth-and-device-security` Test 6. |
| 10 | Revoked mobile loses access | **BLOCKED** | Verified in Real PG Gate E & Jest Test 5 (`MOBILE_DEVICE_REVOKED`). |
| 11 | Primary recovery requires secure verification | **BLOCKED** | Verified in PG Gate E OTP purpose isolation & `unified-auth-and-device-security` Test 6. |
| 12 | Existing Customer/Farmer flows continue to work | **BLOCKED** | Verified in `unified-auth-and-device-security` Test 1, Collection `vitest` (`16/16`), and Expo Jest (`16/16`). |

---

## 12. Failures & Unresolved Blockers

1. **Emulator `/data` Space Exhaustion (`379M` free):** `adb install` failed with `Not enough space` on `Pixel_9_Pro_XL_API_Baklava`; uninstalling user apps or wiping AVD data was avoided to obey safety constraints.
2. **Physical Device / Live Dove SMS OTP Unavailable:** No physical dual-device hardware test or safe non-production SMS OTP verification environment was available without hitting `https://dfarm-backend.onrender.com/api/v1`.
3. **Production Signed Release APK/AAB Not Built:** Release Gradle task not executed (`build.gradle` uses `signingConfigs.debug` for `release`).
4. **Host RAM Constraint (`7.5 GB` physical):** Requires running Docker/PostgreSQL, Gradle native builds, and Android Emulator sequentially rather than concurrently.

---

## 13. Confirmed Defects & Minimal Fixes Applied

1. **Defect #1 — Broken Real-PostgreSQL Test Harness (`scripts/test-migration-069-pg.mjs`):**
   - *Cause:* Passed `(migrationsDir, schemaName)` instead of `('control_plane', { migrationsDir })` to `executeMigrationTrackCore`, performed `FOR UPDATE` locking inside test code rather than verifying trigger locking, and omitted grant/CRUD/session-revocation tests.
   - *Fix:* Corrected catalog track call, added `55P03 NOWAIT` lock probe proving trigger-owned `FOR UPDATE`, added full `has_table_privilege` + `anon`/`authenticated`/`authenticator`/`service_role` live tests, and wired Gate E directly to compiled backend services under `REQUIRE_REAL_POSTGRES=1`.
2. **Defect #2 — `anon`/`authenticated` `TRUNCATE` & Default Privilege Exposure in Migration `069`:**
   - *Cause:* Confirmed on Supabase PG 17.11: default `pg_default_acl` grants `arwdDxtm` (`TRUNCATE` included) on `public` tables to `anon`/`authenticated`, and PostgreSQL RLS does not block `TRUNCATE`. Also `pg_policies` cleanup lacked `schemaname = current_schema()` and lacked an explicit `service_role` policy/grant.
   - *Fix:* Updated `supabase/migrations/069_unified_identity_and_personal_devices.sql` to `REVOKE ALL` from `PUBLIC`, `anon`, and `authenticated` on all 7 tables and `enforce_max_two_active_mobile_devices()`, `GRANT` DML/execute to `service_role`, scope policy drops with `schemaname = current_schema()`, set `WITH CHECK (false)` on `deny_all_non_service`, and add `service_role_full_access`.
3. **Defect #3 — Non-Existent `customer_dairy_memberships.customer_name` Column Crash on Real PostgreSQL:**
   - *Cause:* `UnifiedAccountResolutionService.resolveContextsForVerifiedPhone` queried and inserted `customer_name` in `customer_dairy_memberships`. Migration `037` does not define `customer_name` (`PostgresPool.ts` `pg-mem` shim masked this), causing `SQLSTATE 42703` when tested against real PostgreSQL in Gate E.
   - *Fix:* Removed `m.customer_name` from `SELECT` and fallback `INSERT` (using `ON CONFLICT (organization_id, global_customer_id) DO NOTHING`) in `UnifiedAccountResolutionService.ts` (resourced from tenant `customers.full_name`), updated `unified-auth-and-device-security.test.mjs` test seeds to match real DDL, and rebuilt `services/backend/dist`.

---

## 14. Exact Commands & Exit Codes Executed

| # | Command | Result | Exit Code |
| :--- | :--- | :--- | :--- |
| 1 | `git branch --show-current; git rev-parse HEAD; git rev-parse origin/main; git rev-list --left-right --count origin/main...HEAD; git status -sb; git worktree list; git diff --stat` | Clean starting tree; verified `feat/unified-dairy-operations-platform`, `bca77758`, `3/3` vs `origin/main` | `0` |
| 2 | `npm run build:backend` | Rebuilt `shared-types`, `shared-validation`, `database`, `backend` | `0` |
| 3 | `npm run db:validate` | Validated 70 disk SQL files (`69` active, `1` quarantined, `069` in `CONTROL_PLANE`) | `0` |
| 4 | `Remove-Item Env:TEST_POSTGRES_URL; node scripts/test-migration-069-pg.mjs` | Safety guard printed `STATUS: REAL_POSTGRES_UNAVAILABLE` | `2` |
| 5 | `$env:TEST_POSTGRES_URL='postgresql://postgres:postgres@127.0.0.1:55432/dfarm_p0a_test'; node scripts/test-migration-069-pg.mjs` | Clean PG17 Alpine Gates A–E: `STATUS: REAL_POSTGRES_069_VERIFIED` | `0` |
| 6 | `$env:TEST_POSTGRES_URL='postgresql://postgres:postgres@127.0.0.1:55433/postgres'; node scripts/test-migration-069-pg.mjs` | Clean Supabase PG 17.11 Gates A–E: `STATUS: REAL_POSTGRES_069_VERIFIED` | `0` |
| 7 | `node --test services/backend/tests/unified-auth-and-device-security.test.mjs` *(+ 5 sibling suites run sequentially in `task-341`)* | `unified-auth-and-device-security` (`7/7`), `auth-role-policy-readiness` (`9/9`), `global-401-auth-regression` (`6` subtests / `7`), `unified-dairy-operations` (`6/6`), `advances-066-lifecycle-reversal-auth` (`6/6`), `retail-bulk-068-sales-dispatch` (`5/5`) | `0` *(each)* |
| 8 | `Push-Location apps\dfarm-collection-app; npx vitest run src/test/pwa-sync-and-network.test.ts src/test/pwa-safe-auto-update.test.ts src/test/audit-problems-1-to-4-kiosk.test.tsx` | Collection PWA preservation: `3` files, `16/16` passed | `0` |
| 9 | `npm run typecheck --workspace=apps/dfarm-customer-app` | Expo app `tsc --noEmit` passed cleanly | `0` |
| 10 | `Push-Location apps\dfarm-customer-app; npx jest --verbose` | Expo Jest: `5/5` suites, `16/16` tests passed | `0` |
| 11 | `Push-Location apps\dfarm-customer-app; npx expo export --platform android --output-dir ...\scratch\expo-android-export` | Exported `1438` modules (`.hbc` `3.7MB` bundle only) | `0` |
| 12 | `Push-Location apps\dfarm-customer-app\android; .\gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64` | Built `app-debug.apk` (`92,912,131` bytes) in `22m 36s` | `0` |
| 13 | `& "$env:ANDROID_HOME\emulator\emulator.exe" -avd Pixel_9_Pro_XL_API_Baklava -memory 2048 -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect` + `wait-for-device` | Booted `emulator-5554` to `sys.boot_completed=1` (API 35) | `0` |
| 14 | `& "$env:ANDROID_HOME\platform-tools\adb.exe" -s emulator-5554 install -r apps\dfarm-customer-app\android\app\build\outputs\apk\debug\app-debug.apk` | Failed: `/data` has `379M` free (`Requested internal only, but not enough space`) | `1` |
| 15 | `& "$env:ANDROID_HOME\platform-tools\adb.exe" -s emulator-5554 emu kill` + `docker rm -f dfarm-p0a-pg dfarm-p0a-supa-pg` + `docker desktop stop` | Disposable containers and headless emulator shut down cleanly | `0` *(emu kill / docker rm)* |
