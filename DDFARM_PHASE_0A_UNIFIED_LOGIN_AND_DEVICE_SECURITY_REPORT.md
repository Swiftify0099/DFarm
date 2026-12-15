# DDFarm — Phase 0A: Unified Identity, Login & Personal Device Security Report

## 1. Git Preflight & Repository State

- **Repository:** `Swiftify0099/DFarm`
- **Active Working Tree:** `C:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init`
- **Current Branch:** `feat/unified-dairy-operations-platform`
- **Local HEAD (Unchanged):** `28dd0bcf3133665e2a6e9ebc5d3aa560f90ff65f`
- **Remote Tracking HEAD (`origin/feat/unified-dairy-operations-platform`):** `28dd0bcf3133665e2a6e9ebc5d3aa560f90ff65f`
- **`origin/main` Divergence:** `30e129f6160ac3225d56b7cc9bfd6e333d7ac182` (`feat` is 1 commit ahead, 3 commits behind `main`; no merge/rebase performed)
- **Baseline Verification:** Migration `068_retail_milk_sales_and_bulk_dispatch.sql` and prior Phase 1C/2A changes verified present.
- **Worktrees Audited:**
  - `C:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_app_init` (`feat/unified-dairy-operations-platform`, active workspace)
  - `C:\Users\panka\OneDrive\Desktop\DFarm` (`stabilization/dfarm-two-app-stability`, clean)
  - `C:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_customer_mobile_app` (`dfarm_customer_mobile_app`, clean)
  - `C:\Users\panka\.gemini\antigravity\worktrees\DFarm\dfarm_trilingual_localization` (`feat/dfarm-trilingual-localization`, untouched)
- **Git Discipline:** Zero commits, zero pushes, zero resets/rebases/stashes, zero edits to old migrations (`001`–`068`), and zero modifications to the separate localization worktree.

---

## 2. Existing Customer Flow Preservation

All existing Farmer/Customer capabilities, routes, contracts, and screens inside `apps/dfarm-customer-app` and `services/backend` remain intact:

- Legacy routes preserved without contract breakage:
  - `POST /api/v1/auth/request-otp`, `POST /api/v1/auth/verify-otp`
  - `POST /api/v1/auth/customer/request-otp`, `POST /api/v1/auth/customer/verify-otp`, `POST /api/v1/auth/customer/select-dairy`
  - `POST /api/v1/auth/refresh-token` (single-use atomic refresh rotation preserved via `tryConsumeSingleUseToken`)
  - `POST /api/v1/auth/logout`
  - `POST /api/v1/customers/register`, `POST /api/v1/customers/switch-dairy`, `GET /api/v1/customers/memberships`
  - Farmer collection history (`/api/v1/collection/history`, `/api/v1/collection/summary/monthly`), Khata ledger (`/api/v1/ledger/summary`, `/api/v1/ledger/entries`), bills, biometric enrollment/update, and realtime SSE sync.
- Existing Expo routes `(auth)/login.tsx`, `(auth)/verify-otp.tsx`, `(auth)/select-dairy.tsx`, `(onboarding)/dairy-discovery.tsx`, `(onboarding)/register.tsx`, `(onboarding)/face-enroll.tsx`, `(onboarding)/pending-approval.tsx`, and `(main)/*` tabs remain untouched in their request/response flows.
- Additive preservation in `SelectDairyMembershipUseCase.ts`, `RefreshTokenUseCase` (`CustomerAuthUseCases.ts`), and `customers.routes.ts` forwards personal device claims (`personId`, `mobileDeviceId`, `mobileDeviceSlot`, `mobileSessionVersion`) seamlessly when present without requiring them for legacy callers.

---

## 3. New Unified Authentication, Device Security & Staff Invitation Endpoints

### 3.1 Unified Identity & Context Routes (`/api/v1/auth/unified`)
- `POST /api/v1/auth/unified/otp/request` (`UNIFIED_AUTH` purpose in `unified_otp_challenges`, 60s durable cooldown in `otp_rate_limits`, 5 max attempts, 5m TTL, domain-separated HMAC `${secret}:UNIFIED_AUTH`, identical generic response regardless of whether farmer, staff, super-admin, or unknown phone)
- `POST /api/v1/auth/unified/otp/verify` (verifies OTP, resolves all Farmer + Dairy Staff contexts server-side without `LIMIT 1`, enforces post-OTP blocks for `SUPER_ADMIN`/`PLATFORM_OPERATOR` [`403 PORTAL_ROLE_FORBIDDEN`] and suspended-only staff/orgs [`403 ACCOUNT_SUSPENDED` / `ORG_SUSPENDED`], registers/verifies personal device installation under the max-2 atomic policy [`409 DEVICE_LIMIT_REACHED`], and either issues bound session tokens for unambiguous single destinations or issues a short-lived `unified_proof` token for chooser flows)
- `GET /api/v1/auth/unified/contexts` (`authenticate`, returns all server-verified Farmer & Dairy Staff contexts for an authenticated session alongside active device count and unread alert count)
- `POST /api/v1/auth/unified/context/select` (accepts verified `proofToken` OR active Bearer token; resolves `contextId` strictly against server-computed contexts; rejects spoofed `contextId`, mismatched client `role`/`organizationId`/`actorType` with `403 UNAUTHORIZED_CONTEXT`; enforces active personal device binding; issues context-scoped `accessToken` + `refreshToken` and records JTIs in `global_mobile_app_sessions`)

### 3.2 Personal Mobile Device Security & Recovery Routes (`/api/v1/auth/unified/devices`)
- `GET /api/v1/auth/unified/devices` (`authenticate`, returns masked `activeDevices` [Primary/Secondary], recent `revokedDevices` audit summary, `alerts`, and `unreadAlertsCount`)
- `POST /api/v1/auth/unified/devices/register` (`authenticate`, idempotently verifies/registers current device under atomic max-2 enforcement)
- `POST /api/v1/auth/unified/devices/:deviceId/revoke` (`authenticate`, revokes an active `SECONDARY` installation and invalidates all its active JWTs immediately; rejects direct `PRIMARY` revocation with `403 PRIMARY_RECOVERY_REQUIRED`; never deletes Farmer/Staff accounts or ledger history)
- `POST /api/v1/auth/unified/devices/alerts/:alertId/read` (`authenticate`, marks new-device security alert read)
- `POST /api/v1/auth/unified/devices/recovery/otp/request` (generic pre-OTP response using isolated `DEVICE_RECOVERY` OTP purpose in `unified_otp_challenges`)
- `POST /api/v1/auth/unified/devices/recovery/complete` (`DEVICE_RECOVERY` OTP verification + required recovery audit reason -> revokes lost `PRIMARY` device + invalidates all its tokens -> promotes `SECONDARY` or binds replacement `PRIMARY` while maintaining the strict 2-device cap)

### 3.3 Authorized Staff Invitations (`/api/v1/staff/invitations`)
- `POST /api/v1/staff/invitations` (`authenticate` + `authorizePermission('dairy:manage_staff', 'MANAGE_STAFF')`, scoped to caller's active dairy, bound to canonical phone + org + allowed staff role + center, SHA-256 hashed single-use token with configurable expiry defaulting to 48h)
- `GET /api/v1/staff/invitations/validate` (validates invitation state and returns masked mobile + dairy/role/center preview)
- `POST /api/v1/staff/invitations/otp/request` (dispatches `STAFF_INVITATION` OTP strictly to the invitation-bound mobile number)
- `POST /api/v1/staff/invitations/activate` (verifies OTP, rejects client attempts to override `role`/`organizationId`/`dairyId`/`mobileNumber` with `403 INVITATION_OVERRIDE_FORBIDDEN`, atomically marks invitation `CONSUMED`, provisions org-scoped `users` + `user_center_assignments` safely across single or multiple dairies without `op_<phone>` username collisions, and syncs tenant DB when provisioned)

---

## 4. Identity Resolution Model

1. **Canonical Human Person Identity (`global_mobile_app_identities`):** One OTP-verified E.164 mobile number maps 1-to-1 to a single `person_id` UUID (`normalized_mobile_number UNIQUE`) and optionally links `global_customer_identity_id` -> `global_customer_identities(id)` without duplicating human identity across roles or cooperatives.
2. **Lookup Normalization:** `UnifiedAccountResolutionService.resolveContextsForVerifiedPhone()` matches both canonical E.164 (`+91XXXXXXXXXX`) and legacy 10-digit values (`clean10`) across `global_customer_identities`, `customer_dairy_memberships`, and `users`, plus falls back to tenant `customers` when unmapped legacy farmers exist.
3. **Complete Staff Query (No `LIMIT 1`):** Queries all `users` rows matching the verified phone, resolves authoritative role via `resolveAuthoritativeRoleFromColumns(user_role, role)`, loads all active `user_center_assignments` scoped to each active organization, and loads effective permissions via `PermissionService`.
4. **Role & Platform Guardrails:** `SUPER_ADMIN` and `PLATFORM_OPERATOR` are never returned in DDFarm mobile contexts (`403 PORTAL_ROLE_FORBIDDEN` if platform-only). Dairy creation remains restricted to `SUPER_ADMIN` (`POST /api/v1/dairies` returns `403` for farmers/dairy roles), and uncontrolled staff self-registration is prohibited.

---

## 5. Role / Context Resolution Matrix

| Verified Accounts for Phone | Backend `routingDecision` | Expo Destination & Behaviour |
|---|---|---|
| 1 approved Farmer membership | `DIRECT_FARMER_DASHBOARD` | Enters `/(main)` Farmer dashboard directly |
| 2+ approved Farmer memberships | `CUSTOMER_SELECT_DAIRY` | Routes to `/(auth)/account-context` server dairy list |
| 1 active Dairy Staff account | `DIRECT_STAFF_DASHBOARD` | Enters `/(staff)` role-aware DDFarm Staff workspace |
| Active Staff across 2+ dairies | `STAFF_DAIRY_SELECT` | Routes to `/(auth)/staff-dairy-select` |
| Approved Farmer + Active Staff (same or different dairies) | `CONTEXT_CHOOSER` | Routes to `/(auth)/account-context` under one `personId` |
| 1 pending Farmer membership | `CUSTOMER_PENDING_APPROVAL` | Routes to `/(onboarding)/pending-approval` |
| Rejected / Suspended Farmer membership only | `CUSTOMER_MEMBERSHIP_BLOCKED` | Displays membership status card without issuing operational tokens |
| No Farmer or Staff accounts | `CUSTOMER_DAIRY_DISCOVERY` | Issues device-bound `GUEST_FARMER` token & routes to `/(onboarding)/dairy-discovery` |
| Inactive/suspended staff only | Blocked post-OTP (`403 ACCOUNT_SUSPENDED`) | Displays translated suspended error |
| Suspended dairy organization only | Blocked post-OTP (`403 ORG_SUSPENDED`) | Displays translated organization suspended error |
| `SUPER_ADMIN` / `PLATFORM_OPERATOR` only | Blocked post-OTP (`403 PORTAL_ROLE_FORBIDDEN`) | Displays Super Admin web portal restriction notice |

---

## 6. Personal Device Schema & Maximum-Two Enforcement

Implemented in forward-only control-plane migration `supabase/migrations/069_unified_identity_and_personal_devices.sql` (registered in `packages/database/src/catalog.ts` under `MigrationTarget.CONTROL_PLANE`), strictly separate from operational collection station `devices`:

- **`global_mobile_app_identities`**: Canonical verified phone -> single `person_id`.
- **`global_mobile_app_devices`**: Stores personal installations (`id`, `person_id`, `installation_id`, `slot` IN `PRIMARY | SECONDARY`, `status` IN `ACTIVE | REVOKED`, HMAC-SHA256 `credential_hash`, optional `public_key`, platform, device name/model, OS/app version, `session_version`, timestamps, revocation audit fields).
  - Partial unique indexes:
    - `uq_mobile_device_active_primary (person_id) WHERE status = 'ACTIVE' AND slot = 'PRIMARY'`
    - `uq_mobile_device_active_secondary (person_id) WHERE status = 'ACTIVE' AND slot = 'SECONDARY'`
    - `uq_mobile_device_active_installation (installation_id) WHERE status = 'ACTIVE'`
    - `uq_mobile_device_active_credential (credential_hash) WHERE status = 'ACTIVE'`
    - `uq_mobile_device_active_pubkey (public_key) WHERE status = 'ACTIVE' AND public_key IS NOT NULL`
  - Atomic database trigger `trg_enforce_max_two_active_mobile_devices`: acquires `FOR UPDATE` row lock on `global_mobile_app_identities` and raises `P0001 DEVICE_LIMIT_REACHED` if active count `>= 2`.
- **`global_mobile_app_sessions`**, **`global_mobile_app_device_events`**, **`global_mobile_app_security_alerts`**, **`unified_otp_challenges`**, and **`staff_invitations`**: All protected by `ENABLE ROW LEVEL SECURITY` with `deny_all_non_service`.
- **Service Serialization (`PersonalDeviceService.ts`):** Wraps transactions in an in-process per-person mutex (`withPersonDeviceLock`), logs `DEVICE_LIMIT_REJECTED` / `DEVICE_PROOF_REJECTED` audit rows outside rolled-back transactions, and returns `409 DEVICE_LIMIT_REACHED` with masked `activeDevices` details (no 3rd row inserted).

---

## 7. Primary / Secondary Lifecycle

1. **First Login:** Assigns `slot = 'PRIMARY'`, logs `DEVICE_REGISTERED_PRIMARY`, persists CSPRNG `installationId` and `deviceCredential` in hardware-backed Expo `SecureStore` (`src/features/devices/deviceIdentity.ts`) so ordinary restarts and logout/relogin retain identity and reuse the existing slot idempotently.
2. **Second Login:** Assigns `slot = 'SECONDARY'`, logs `DEVICE_REGISTERED_SECONDARY`, and inserts an unread `NEW_SECONDARY_DEVICE` alert into `global_mobile_app_security_alerts` targeting the `PRIMARY` device (`NEW_DEVICE_ALERT_CREATED` audit event). Never silently replaces `PRIMARY`.
3. **Person-Wide Enforcement:** Logging into a second dairy or switching Farmer <-> Staff shares the same `personId`; a 3rd device is rejected with `409 DEVICE_LIMIT_REACHED`.
4. **Proof Tampering Protection:** Same `installationId` with mismatched `deviceCredential`, cloned `deviceCredential` under another `installationId`, or active installation owned by another verified person fails with `403 DEVICE_PROOF_REJECTED` (`DEVICE_PROOF_REJECTED` audit event).

---

## 8. Secure Revocation & Recovery

- **Secondary Revocation:** Authenticated removal via `POST /api/v1/auth/unified/devices/:deviceId/revoke` marks the `SECONDARY` row `REVOKED`, increments `session_version`, revokes all rows in `global_mobile_app_sessions`, and writes all active access/refresh JTIs into `revoked_tokens`. Subsequent API requests and refresh calls on that device immediately fail with `401 MOBILE_DEVICE_REVOKED` (handled in `api-client.ts` by clearing session and triggering `notifyCustomerAuthExpired()`).
- **Direct Primary Removal Blocked:** Attempts to revoke `PRIMARY` via the standard endpoint fail with `403 PRIMARY_RECOVERY_REQUIRED`.
- **Primary Device Recovery:** Requires `DEVICE_RECOVERY` OTP verification + audit reason at `POST /api/v1/auth/unified/devices/recovery/complete`. Atomically revokes the lost `PRIMARY` device and all its tokens, logs `DEVICE_REVOKED_PRIMARY_RECOVERY`, and either promotes the surviving `SECONDARY` (`SECONDARY_PROMOTED_TO_PRIMARY`) or binds the verified replacement hardware into `PRIMARY` while preserving the 2-device maximum.
- **Data Integrity:** Neither secondary revocation nor primary recovery deletes `global_customer_identities`, `customers`, `users`, milk collections, bills, or ledger entries.

---

## 9. Token Changes & Middleware Verification

- Extended `TokenPayloadInput` / `VerifiedTokenClaims` (`services/backend/src/application/ports/index.ts`, `HmacJwtTokenService.ts`) with distinct mobile claims:
  - `personId`
  - `mobileDeviceId` (strictly distinct from station/kiosk `deviceId`)
  - `mobileDeviceSlot` (`'PRIMARY' | 'SECONDARY'`)
  - `mobileSessionVersion`
  - `purpose` (`OtpPurpose`), plus restricted token types `'unified_proof'` and `'device_recovery'`
- Both `services/backend/src/presentation/middleware/authenticate.ts` and `services/backend/src/middleware/authenticate.ts`:
  - Reject `'refresh'`, `'unified_proof'`, `'device_recovery'`, `'UNIFIED_AUTH_PROOF'`, and `'DEVICE_RECOVERY_ONLY'` tokens on operational routes (`401 INVALID_TOKEN_TYPE`).
  - Re-verify `claims.mobileDeviceId` against `PersonalDeviceService.verifyActiveMobileDeviceSession()` on every authenticated request (`401 MOBILE_DEVICE_REVOKED` immediately upon revocation or `session_version` mismatch).
- `RefreshTokenUseCase` validates active personal mobile device state BEFORE consuming the single-use refresh token and preserves all personal device claims and JTI session records across rotation.
- Collection Station `deviceId` tokens and `/api/v1/auth/device/challenge` remain backwards compatible.

---

## 10. Expo Screens, Routes & Isolation

- **New Unified & Staff Screens:**
  - `apps/dfarm-customer-app/src/app/(auth)/unified-login.tsx` (DDFarm branding, single 10-digit mobile input, EN/MR/KN selector, no Farmer/Staff toggle, links to Lost Primary Recovery & Staff Activation Token)
  - `apps/dfarm-customer-app/src/app/(auth)/unified-verify-otp.tsx` (OTP verification + `DEVICE_LIMIT_REACHED` masked device view + portal/suspension handling + routing)
  - `apps/dfarm-customer-app/src/app/(auth)/account-context.tsx` (server-returned Farmer + Staff / multi-dairy chooser)
  - `apps/dfarm-customer-app/src/app/(auth)/staff-dairy-select.tsx` (multi-dairy Staff chooser)
  - `apps/dfarm-customer-app/src/app/(auth)/device-recovery.tsx` (OTP-verified Primary Device Recovery)
  - `apps/dfarm-customer-app/src/app/(auth)/staff-invite-activate.tsx` (single-use staff invitation validation + OTP activation)
  - `apps/dfarm-customer-app/src/app/(main)/security/devices.tsx` (Customer Account & Device Security screen)
  - `apps/dfarm-customer-app/src/app/(staff)/_layout.tsx`, `index.tsx`, `security.tsx` (isolated role-aware Staff route group)
- **Strict Separation Guards:** `src/features/auth/unified/routeGuard.ts` + `(main)/_layout.tsx` redirect `STAFF` sessions to `/(staff)`, and `(staff)/_layout.tsx` redirects `CUSTOMER` / non-staff sessions to `/(main)` and blocks platform roles.
- **Entry & Profile:** `src/app/index.tsx` routes unauthenticated users to `/(auth)/unified-login` and authenticated sessions by `actorType`/`status`; `src/app/(main)/profile/index.tsx` adds Account & Device Security entry card, Kannada language toggle button, and multi-context switch modal (`ContextSwitchModal.tsx`).

---

## 11. Play Store App Identity Findings

- **Updated Display Name:** Changed app display name from `DFarm Customer` to **`DDFarm`** in:
  - `apps/dfarm-customer-app/app.json` (`"name": "DDFarm"`)
  - `apps/dfarm-customer-app/app.config.ts` (`name: 'DDFarm'`)
  - `apps/dfarm-customer-app/android/app/src/main/res/values/strings.xml` (`<string name="app_name">DDFarm</string>`)
- **Package / Bundle Identity Audit:**
  - Android `applicationId`: `com.dfarm.customer` (`app.json`, `app.config.ts`, `android/app/build.gradle`)
  - iOS `bundleIdentifier`: `com.dfarm.customer` (`app.json`)
  - `eas.json` does not exist and no `extra.eas.projectId` is configured in `app.json` or `app.config.ts`.
  - Release build configuration in `android/app/build.gradle` currently references `signingConfigs.debug` (`versionCode 1`, `versionName "1.0.0"`), and `.github/workflows` has only `secret-scan.yml`.
  - HTTP `HEAD https://play.google.com/store/apps/details?id=com.dfarm.customer` returned **`404`** (not publicly listed under `com.dfarm.customer`).
- **Recommendation (Awaiting Approval):** `com.dfarm.customer` was preserved unchanged in this phase as required. Because no public Play Store listing exists yet (`404`) and no EAS project/release keystore is bound yet, you can either keep `com.dfarm.customer` internally or approve renaming to `com.ddfarm.app` (or `in.ddfarm.app`) prior to initial Play Store registration. No Play Store upload occurred.

---

## 12. Marathi / English / Kannada Localization Coverage

- Expanded `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts` (`CustomerLocale = 'en' | 'mr' | 'kn'`) with full English, Marathi, and Kannada dictionaries for all login, OTP, context selection, device security, primary recovery, staff dashboard, and error strings while maintaining backward-compatible `toggleLocale()` initial transition (`en -> mr -> kn -> en`).
- Created reusable trilingual `LanguageSelectorBar` (`मराठी | English | ಕನ್ನಡ`) used on Unified Login and Staff Operations, plus Kannada option added directly on Customer Profile settings.
- Separate localization worktree (`dfarm_trilingual_localization`) was verified untouched.

---

## 13. Verification Commands & Exact Exit Codes

1. **Migration Catalog Validation (`npm run db:validate`):**
   - Command: `npm run db:validate`
   - Result: `totalEntries: 68, activeEntries: 67, quarantinedEntries: 1, controlPlaneCount: 21, tenantOperationalCount: 55, diskSqlFilesChecked: 68`
   - Exit Code: **`0`**
2. **Backend Monorepo TypeScript Build (`npm run build:backend`):**
   - Built `packages/shared-types`, `packages/shared-validation`, `packages/database`, and `services/backend` cleanly.
   - Exit Code: **`0`**
3. **Backend Test Suites (Offline `pg-mem`, 6 Suites After Final Edit):**
   - Command: `node --test services/backend/tests/unified-auth-and-device-security.test.mjs services/backend/tests/auth-role-policy-readiness.test.mjs services/backend/tests/global-401-auth-regression.test.mjs services/backend/tests/unified-dairy-operations.test.mjs services/backend/tests/advances-066-lifecycle-reversal-auth.test.mjs services/backend/tests/retail-bulk-068-sales-dispatch.test.mjs`
   - Result: **`40` tests, `40` passed, `0` failed, `0` skipped** (includes 7 comprehensive Phase 0A subtests covering customer regression, pre-OTP anti-enumeration, unified context matrix, spoof rejection, multi-dairy staff without `LIMIT 1`, atomic max-2 device cap & concurrent race, proof rejection, secondary revocation & token invalidation, OTP-verified primary recovery, staff invitations & override denial, and kiosk/super-admin isolation).
   - Exit Code: **`0`**
4. **Expo App TypeScript Check (`npm run typecheck --workspace=apps/dfarm-customer-app`):**
   - Result: `tsc --noEmit` completed with 0 errors.
   - Exit Code: **`0`**
5. **Expo App Jest Suite (`npx jest --verbose` in `apps/dfarm-customer-app`):**
   - Result: **`4` suites passed / `4` total, `13` tests passed / `13` total, `0` failed, `0` skipped** (`normalizers-and-auth.test.ts`, `customer-operations.test.ts`, `auth-401-refresh.test.ts`, `unified-auth-and-devices.test.ts`).
   - Exit Code: **`0`**
6. **Expo Android Metro Bundle Export (`npx expo export --platform android` to scratch directory):**
   - Result: `Android Bundled ... node_modules\expo-router\entry.js (1436 modules)`, emitted Hermes bytecode bundle `3.6MB`.
   - Exit Code: **`0`**
7. **Real PostgreSQL Migration 069 Constraint & Race Harness (`node scripts/test-migration-069-pg.mjs`):**
   - Result: `STATUS: REAL_POSTGRES_UNAVAILABLE — Set TEST_POSTGRES_URL to a disposable local/CI PostgreSQL instance.`
   - Exit Code: **`2`** (not executed against live PostgreSQL due to stopped Docker Desktop WSL2 / no local PostgreSQL instance).

---

## 14. All Changed & Added Files

### Added Files
- `supabase/migrations/069_unified_identity_and_personal_devices.sql`
- `services/backend/src/application/services/PersonalDeviceService.ts`
- `services/backend/src/application/services/UnifiedAccountResolutionService.ts`
- `services/backend/src/presentation/routes/unified-auth.routes.ts`
- `services/backend/tests/unified-auth-and-device-security.test.mjs`
- `scripts/test-migration-069-pg.mjs`
- `apps/dfarm-customer-app/src/types/unifiedAuth.ts`
- `apps/dfarm-customer-app/src/features/devices/deviceIdentity.ts`
- `apps/dfarm-customer-app/src/features/devices/useMobileDevices.ts`
- `apps/dfarm-customer-app/src/features/auth/unified/useUnifiedAuth.ts`
- `apps/dfarm-customer-app/src/features/auth/unified/routeGuard.ts`
- `apps/dfarm-customer-app/src/components/LanguageSelectorBar.tsx`
- `apps/dfarm-customer-app/src/components/DeviceSecurityView.tsx`
- `apps/dfarm-customer-app/src/components/ContextSwitchModal.tsx`
- `apps/dfarm-customer-app/src/app/(auth)/unified-login.tsx`
- `apps/dfarm-customer-app/src/app/(auth)/unified-verify-otp.tsx`
- `apps/dfarm-customer-app/src/app/(auth)/account-context.tsx`
- `apps/dfarm-customer-app/src/app/(auth)/staff-dairy-select.tsx`
- `apps/dfarm-customer-app/src/app/(auth)/device-recovery.tsx`
- `apps/dfarm-customer-app/src/app/(auth)/staff-invite-activate.tsx`
- `apps/dfarm-customer-app/src/app/(main)/security/devices.tsx`
- `apps/dfarm-customer-app/src/app/(staff)/_layout.tsx`
- `apps/dfarm-customer-app/src/app/(staff)/index.tsx`
- `apps/dfarm-customer-app/src/app/(staff)/security.tsx`
- `apps/dfarm-customer-app/src/test/unified-auth-and-devices.test.ts`
- `DDFARM_PHASE_0A_UNIFIED_LOGIN_AND_DEVICE_SECURITY_REPORT.md`

### Modified Source Files (Plus Rebuilt `packages/database/dist` & `services/backend/dist` Artifacts)
- `packages/database/src/catalog.ts`
- `services/backend/src/application/ports/index.ts`
- `services/backend/src/application/use-cases/auth/CustomerAuthUseCases.ts`
- `services/backend/src/application/use-cases/customers/SelectDairyMembershipUseCase.ts`
- `services/backend/src/infrastructure/database/PostgresPool.ts`
- `services/backend/src/infrastructure/otp/DoveOtpService.ts`
- `services/backend/src/infrastructure/otp/MemoryOrDevOtpService.ts`
- `services/backend/src/infrastructure/security/HmacJwtTokenService.ts`
- `services/backend/src/middleware/authenticate.ts`
- `services/backend/src/presentation/middleware/authenticate.ts`
- `services/backend/src/presentation/routes/auth.routes.ts`
- `services/backend/src/presentation/routes/customers.routes.ts`
- `services/backend/src/presentation/routes/staff.routes.ts`
- `apps/dfarm-customer-app/app.json`
- `apps/dfarm-customer-app/app.config.ts`
- `apps/dfarm-customer-app/android/app/src/main/res/values/strings.xml`
- `apps/dfarm-customer-app/src/app/_layout.tsx`
- `apps/dfarm-customer-app/src/app/index.tsx`
- `apps/dfarm-customer-app/src/app/(main)/_layout.tsx`
- `apps/dfarm-customer-app/src/app/(main)/profile/index.tsx`
- `apps/dfarm-customer-app/src/features/auth/useAuth.ts`
- `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
- `apps/dfarm-customer-app/src/services/api-client.ts`
- `apps/dfarm-customer-app/src/services/secure-storage.ts`

---

## 15. Remaining Blockers & Explicit Confirmations

- **Remaining Blockers / Environment Limits:**
  1. Real PostgreSQL constraint/trigger verification (`scripts/test-migration-069-pg.mjs`) requires a live disposable PostgreSQL instance via `TEST_POSTGRES_URL` (Docker Desktop WSL2 was stopped locally, yielding exit code `2 STATUS: REAL_POSTGRES_UNAVAILABLE`). In addition, `pg-mem` skips `uq_mobile_device_*` partial `WHERE` indexes and PL/pgSQL triggers during offline unit tests, so runtime atomic enforcement under `pg-mem` relies on `PersonalDeviceService`'s per-person lock and transaction while real PostgreSQL enforcement in `069` awaits execution of `scripts/test-migration-069-pg.mjs`.
  2. Play Store Android package ID rename decision (`com.dfarm.customer` vs final DDFarm ID) and EAS / release keystore configuration (`eas.json`) await explicit approval.
  3. Full native Android Gradle/APK compilation (`expo run:android` / EAS build) was not executed; TypeScript (`tsc --noEmit`) and Android Hermes JS bundle export (`expo export --platform android`) succeeded cleanly.
- **No Commit or Push Occurred:** Verified local HEAD remains `28dd0bcf3133665e2a6e9ebc5d3aa560f90ff65f`; all work sits uncommitted in the working tree.
- **Super Admin & Customer Registration Intact:** Verified via `auth-role-policy-readiness.test.mjs` and `unified-auth-and-device-security.test.mjs` that Super Admin portal separation (`/api/v1/auth/super-admin/*`), Station Kiosk auth (`/api/v1/auth/device/challenge`), and Customer self-registration (`/api/v1/customers/register` + `/api/v1/auth/verify-otp`) remain intact and operational.
