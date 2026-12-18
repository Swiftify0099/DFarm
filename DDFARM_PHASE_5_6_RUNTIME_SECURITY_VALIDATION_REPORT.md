# DDFarm — Phase 5.6 Runtime, Database & Security Validation Report

**Date:** 2026-12-17  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD Before/After Validation:** `25ee0369f70be13422353707fb18966549c43356` (no commits or pushes performed)  
**Target App:** `apps/dfarm-customer-app` (`com.dfarm.customer`)

---

## 1. Executive Summary & Phase 6 Readiness Decision

**Phase 6 Readiness Decision: READY ONLY FOR NON-SENSITIVE PHASE 6 WIRING; GATED (BLOCKED) FOR OFFLINE PII / MILK / FINANCIAL STORAGE UNTIL BLOCKERS ARE RESOLVED**

Phase 5's offline-first engine has now been executed on **real native Android Hermes (`expo-sqlite`)** and **real Chromium Playwright (`IndexedDB`)**, alongside full client/server regression and security hardening. Real-runtime execution uncovered two genuine runtime bugs that mocked unit tests missed—both are now fixed and verified:

1. **Android Hermes CSPRNG Crash Fixed (`generateUuidV4`):** On Android Hermes (`com.dfarm.customer`), `globalThis.crypto` is `undefined`, causing `OutboxRepository` / `ConflictRepository` ID generation to fail with `CSPRNG_UNAVAILABLE` at runtime. Updated `generateUuidV4()` in `apps/dfarm-customer-app/src/offline/security.ts` to use `expo-modules-core`'s native JSI CSPRNG `globalThis.expo.uuidv4()` when `globalThis.crypto` is absent (retaining fail-closed rejection with no `Math.random()` fallback).
2. **Web IndexedDB ReferenceError Fixed (`idbGetMigrations`):** Inside `apps/dfarm-customer-app/src/offline/adapters/IndexedDBStorageAdapter.web.ts`, `const idbGetMigrations = ...` was declared after the enclosing `buildTxContext()` `return { ... }` statement, throwing `ReferenceError: idbGetMigrations is not defined` inside real Chromium `listAppliedMigrations()`. Moved the declaration above `return` and verified in Chromium.
3. **Plaintext At-Rest Hardening (`isEncryptedAtRest = false`):** Both Android SQLite (`ddfarm_customer_offline.db`) and Web IndexedDB (`ddfarm_customer_offline_v1`) remain unencrypted at rest. Implemented and verified a fail-closed client & server allowlist rejecting farmer/staff PII, milk collection measurements, financial balances/advances/payments, and sensitive free-text patterns unless verified at-rest encryption is active.
4. **Backend Sync Authorization Hardened:** `MobileOfflineSyncService.ts` now validates `deviceId` shape/non-emptiness, verifies `global_mobile_app_devices` revocation & `person_id` ownership even when stale JWTs omit `mobileDeviceId`, verifies live `customers` (`APPROVED`, `ACTIVE`, `is_deleted = false`, `primary_center_id`) on every `CUSTOMER` batch event, and enforces matching server-side payload allowlists.
5. **Remaining Blockers for Sensitive Phase 6 Entities & Production Release:**
   - **Blocker 1 (At-Rest Encryption):** No SQLCipher or verified at-rest database encryption is installed. Any Phase 6 caching/outbox queuing of PII, milk collections, balances, payments, advances, bonuses, or stock **must remain blocked** until verified SQLCipher/at-rest encryption is integrated and verified.
   - **Blocker 2 (Live PostgreSQL / Migration 072 Execution):** Neither `psql`/`pg_isready`, a local PostgreSQL service, nor a running Docker daemon was available in this environment, and `services/backend/.env` could not be assumed disposable/staging; Migration `072` SQL safety was audited statically and via `pg-mem`, **not** against live PostgreSQL.
   - **Blocker 3 (Physical Android Hardware):** Native runtime checks executed on a clean x86_64 Android Emulator (`emulator-5554`), not a physical ARM64 handset.

---

## 2. Git State & History Reconciliation

### History Between `d949f1d3` and `25ee0369` (`git log --stat d949f1d3..25ee0369`)
| Commit | Timestamp | Author | Summary & Scope |
|---|---|---|---|
| `d949f1d3acb87f20311ea6557477b79823c09130` | `2026-12-17 09:41:58 +0530` | — | Combined Phase 4.5/4.6 unified platform, localization & regression reports (`59 files`, `+6011/-1048`, atop `10c7e7ba`). |
| `19eecc8d1e5be806bb7e21bedcb5ac77ac8dcf87` | `2026-12-17 10:29:33 +0530` | `samuDattawadkar` | Phase 4.7 security remediation commit: entered `DDFARM_PHASE_4_7_SECURITY_REMEDIATION_REPORT.md`, `app.json`, `notifications.tsx`, `phase4-7-notifications-permission.test.tsx`, `centerScope.ts`, `reports.routes.ts`, `RetailAndBulkMilkSalesService.ts`, `phase4-7-reports-center-isolation.test.mjs`, and built `dist/` (`19 files`, `+2158/-164`). |
| `25ee0369f70be13422353707fb18966549c43356` | `2026-12-17 12:02:50 +0530` | `samuDattawadkar` | Phase 5 offline-first SQLite/outbox/IndexedDB engine, backend Migration `072`, `MobileOfflineSyncService.ts`, and `DDFARM_PHASE_5_OFFLINE_FIRST_SQLITE_OUTBOX_IMPLEMENTATION_REPORT.md` (`52 files`, `+8567/-6`). |

### How Phase 4.7 Entered History
Phase 4.7 remediation work (previously local/untracked) was committed cleanly in `19eecc8d1e5be806bb7e21bedcb5ac77ac8dcf87` atop `d949f1d3`, and Phase 5 implementation was subsequently committed cleanly in `25ee0369f70be13422353707fb18966549c43356` (`HEAD`).

### Working Tree State After Phase 5.6 Validation & Hardening (`git status --short`)
- **Branch:** `feat/unified-dairy-operations-platform`
- **HEAD:** `25ee0369f70be13422353707fb18966549c43356`
- **Modified Tracked Files (`13 files`, `+1237/-54`):**
  - `apps/dfarm-customer-app/src/offline/ConflictRepository.ts`
  - `apps/dfarm-customer-app/src/offline/OfflineEntityRepository.ts`
  - `apps/dfarm-customer-app/src/offline/OutboxRepository.ts`
  - `apps/dfarm-customer-app/src/offline/adapters/IndexedDBStorageAdapter.web.ts`
  - `apps/dfarm-customer-app/src/offline/security.ts`
  - `apps/dfarm-customer-app/src/offline/useOfflineSyncCoordinator.ts` (`__DEV__`-gated global test handle attachment)
  - `apps/dfarm-customer-app/src/test/phase5-sqlite-storage-and-outbox.test.ts`
  - `apps/dfarm-customer-app/src/test/phase5-sync-coordinator-and-security.test.ts`
  - `services/backend/src/application/services/MobileOfflineSyncService.ts`
  - `services/backend/dist/application/services/MobileOfflineSyncService.js` (+ `.d.ts.map`, `.js.map` rebuilt by `tsc`)
  - `services/backend/tests/phase5-offline-outbox-idempotency.test.mjs`
- **Untracked Files Added:** `DDFARM_PHASE_5_6_RUNTIME_SECURITY_VALIDATION_REPORT.md` only.
- **Preservation Confirmed:** `apps/dfarm-collection-app` is completely unmodified; all prior Phase 4.x/5 reports remain untouched; temporary scratch scripts live solely under the conversation `scratch/` directory; **zero commits, stages, resets, stashes, or pushes occurred**.

---

## 3. Native Android `expo-sqlite` Runtime Validation

### Environment & Build
- **Tooling Inspected:** Java `22.0.2`, Gradle `9.4.1`, Android NDK `27.1.12297006`, `compileSdk=37`, `targetSdk=36`, `minSdk=24`, WHPX `10.0.26300` available.
- **APK Build:** Compiled debug APK cleanly via `.\gradlew.bat :app:assembleDebug --no-daemon -PreactNativeArchitectures=x86_64` (`94,714,533` bytes; full multi-ABI debug APK also built cleanly at `289,298,287` bytes) autolinking `expo-sqlite (58.0.19)` and `expo-secure-store`.
- **Disposable Clean Emulator Setup:** Because the pre-existing `Pixel_9_Pro_XL_API_Baklava` AVD only had `131–223 MB` free on `/data`, it was left untouched and a disposable clone AVD `dfarm_p56_clean` (`emulator-5554`, `sdk_gphone64_x86_64` x86_64, `4.9 GB` free) was booted headless, verified, and cleanly deleted after testing. Verified via `emulator.exe -list-avds` that `Pixel_9_Pro_XL_API_Baklava` remains intact.
- **Metro / CDP Connectivity Fix:** Configured `debug_http_host = 127.0.0.1:8081` over persistent `adb reverse tcp:8081 tcp:8081` in the emulator's debug preferences (bypassing QEMU SLIRP `10.0.2.2` HTTP chunked-transfer framing corruption) and connected via React Native Bridgeless Inspector CDP (`ws://127.0.0.1:8081/json/list` with `executionContextId`).

### Real Runtime Defect Caught & Fixed
- **Defect Found:** First live execution inside Android Hermes failed with:
  `ANDROID_SQLITE_RUNTIME_FAILED: Error: Hermes Async Exception: CSPRNG_UNAVAILABLE: Cryptographic random generator is required`
  because Android Hermes does not define `globalThis.crypto`.
- **Fix Applied (`apps/dfarm-customer-app/src/offline/security.ts`):** Updated `generateUuidV4()` resolution order to `globalThis.crypto.randomUUID()` -> native JSI `globalThis.expo.uuidv4()` (`expo-modules-core`) -> `globalThis.crypto.getRandomValues()` -> explicit fail-closed throw (`CSPRNG_UNAVAILABLE`).

### Re-Run Verification Results After Fix (Live `expo-sqlite` on `emulator-5554`)
Command: `verify-android-sqlite.mjs` -> **Exit Code `0`, `"status": "PASS"`**
1. **Adapter & Storage Identity:** `db.kind === 'sqlite'`, `db.storageName === 'ddfarm_customer_offline.db'`, `db.isEncryptedAtRest === false`.
2. **Migration Execution:** `schema_migrations` applied version `1` (`migrationsCount === 1`, `migrationVersion === 1`).
3. **Filesystem Proof (`adb shell run-as com.dfarm.customer ls -la files/SQLite`):**
   - `ddfarm_customer_offline.db` (`90,112` bytes)
   - `ddfarm_customer_offline.db-shm` (`32,768` bytes)
   - `ddfarm_customer_offline.db-wal` (`103,032` bytes)
4. **Plaintext Allowlist Enforced on Native SQLite:** Saving `MILK_COLLECTION` threw `SECURITY_PLAINTEXT_ENTITY_DISALLOWED: Entity type "MILK_COLLECTION" cannot be persisted without verified at-rest encryption`.
5. **Atomic Transaction Rollback:** Triggering `SIMULATED_ANDROID_SQLITE_ROLLBACK` inside `saveLocalAndEnqueue` rolled back both entity & outbox writes cleanly (`rbEntity === null`).
6. **OS Process Kill & Cold Restart Persistence (`adb shell am force-stop com.dfarm.customer` + cold relaunch):**
   - Pre-kill committed `STAFF_SHIFT_CHECKLIST_DRAFT` (`shift-and-1`, `chillerTempC: 3.9`) and simulated crashed `CLIENT_NOTE` (`note-and-crash-1`, manually marked `SYNCING`) both survived OS kill and relaunch (`loaded_post_kill=2`, `survivedChiller === 3.9`).
   - Interrupted `SYNCING` row automatically recovered to `PENDING` upon `coordinator.setActiveContext(ACTOR_A)`.
7. **Retry & Server Acknowledgement Persistence:** Pass 1 simulated HTTP `503` -> preserved both rows in `PENDING` (`retriedCount: 2`, `attemptCount: [1, 1]`); Pass 2 cleared retry timer and simulated HTTP `200 APPLIED` -> both rows marked `SYNCED` with non-null `acknowledgedAt` and entity status `CLEAN`.
8. **Logout & Actor Switching Isolation:** With network offline, Actor A queued `note-and-logout-keep` (`PENDING`), logged out (`setActiveContext(null)` -> `hasActiveContext: false`), then Actor B logged in online (`setActiveContext(ACTOR_B, { autoSync: true })`): Actor B transmitted `0` events (`actorBSyncCalls: 0`, `actorBOutboxLen: 0`) while Actor A's pending row remained untouched (`actorAStillPendingCount: 1`).

**Limitation:** Executed on an x86_64 Android Emulator (`emulator-5554`), not a physical ARM64 Android phone.

---

## 4. Browser IndexedDB Runtime Validation (Playwright Chromium)

Executed headless Chromium (`chromium-1181`) against the freshly exported Expo Web bundle (`scratch/p5-web-export`) and Vite-bundled real TypeScript modules (`apps/dfarm-customer-app/src/offline/*`).

### Real Runtime Defect Caught & Fixed
- **Defect Found:** First browser run threw `ReferenceError: idbGetMigrations is not defined` inside `IndexedDBStorageAdapter.web.ts` `buildTxContext()` because `const idbGetMigrations = ...` was unreachable below `return { ... }`.
- **Fix Applied (`apps/dfarm-customer-app/src/offline/adapters/IndexedDBStorageAdapter.web.ts`):** Moved `const idbGetMigrations = () => this.readStoreAll<SchemaMigrationRecord>(STORE_MIGRATIONS);` before `return { ... }`.

### Post-Final-Edit Playwright Verification Results (`run-web-idb-playwright.mjs`)
- **Command:** `node "...\p56-web-idb-test\run-web-idb-playwright.mjs"` -> **Exit Code `0`, `"status": "PASS"`**
- **Expo Web App Boot Check:** `expoWebBootTextLength: 85`, `pageErrorsCount: 0`. (`consoleErrorsCount: 1` strictly from Chromium's expected network log `"Failed to load resource: the server responded with a status of 503 (Service Unavailable)"` during the intentional 503 retry test.)
- **Database Creation & Schema:** Opened `ddfarm_customer_offline_v1` at IndexedDB schema `version: 1` (`step1.newDbMeta`).
- **Atomic Multi-Store Rollback:** Simulated abort (`SIMULATED_IDB_ABORT`) mid-transaction cleanly rolled back both entity store and outbox store (`rollbackEntityNull: true`, `outboxCountAfterRollback: 1`).
- **Plaintext PII Block in Browser:** Attempting to save `{ farmerName: ... }` threw `SECURITY_PLAINTEXT_PII_OR_FINANCIAL_DENIED`.
- **Reload Persistence (`page.reload()`):** Entity (`reloadedEntityChiller: 4.1`) and pending outbox (`pendingCountAfterReload: 1`) persisted cleanly across reload.
- **Offline Queue, 503 Retry & Ack:** Offline sync aborted safely (`offlineReason: "OFFLINE"`); first HTTP POST returned `503` (`after503AttemptCount: 1`, `after503Category: "SERVER_5XX"`); second POST returned `200 APPLIED` (`serverHttpAttempts: 2`, `retrySyncedCount: 1`, `syncedStatus: "SYNCED"`, `syncedServerRecordId: "srv-web-1"`, non-null `syncedAcknowledgedAt`, `cleanEntitySyncStatus: "CLEAN"`).
- **Cold Browser Context Restart (`context1.close()` -> fresh persistent `context2`):** Confirmed `syncedCountAfterRestart: 1`, `syncedAckPreserved: true`, `pendingCountAfterRestart: 1` (`restartNoteTitle: "Survives Browser Restart"`), and non-null `syncMetaLastSuccess`.
- **Legacy Collection PWA Isolation Verified:** Pre-seeded `dfarm_collection_local_db` (`version: 4`, stores `["milkCollections", "rateCharts"]`, sample record `col-pwa-preserved-1`) remained `version: 4` with its record completely intact alongside `ddfarm_customer_offline_v1` (`version: 1`).

---

## 5. Migration 072 & PostgreSQL Safety Audit

Inspected `supabase/migrations/072_mobile_offline_outbox_idempotency.sql` (118 lines):

| Object / Check | Audited Definition | Assessment |
|---|---|---|
| `public.mobile_offline_outbox_receipts` | Additive `CREATE TABLE IF NOT EXISTS`; FK `organization_id -> public.organizations(id) ON DELETE CASCADE`, FK `center_id -> public.dairy_centers(id) ON DELETE RESTRICT`; CHECK constraints on `operation_type`, `actor_type`, `status`; unique constraint `uq_mobile_offline_outbox_org_idem UNIQUE (organization_id, idempotency_key)`; indexes `idx_mobile_offline_receipts_actor` & `idx_mobile_offline_receipts_aggregate`. | Additive & safe; `ON DELETE RESTRICT` prevents silent center deletion over audit receipts; org-scoped idempotency key prevents cross-org key collisions while guaranteeing org-level deduplication. |
| `public.mobile_offline_entity_versions` | Additive `CREATE TABLE IF NOT EXISTS`; FKs on `organization_id` and `center_id`; CHECK on `actor_type`; `uq_mobile_offline_entity_key UNIQUE (organization_id, entity_type, entity_id)`; index `idx_mobile_offline_entity_scope`. | Additive; enables optimistic `server_version` CAS updates per org+entity. |
| `public.mobile_offline_sync_cursors` | Additive `CREATE TABLE IF NOT EXISTS`; FK on `organization_id`; CHECK on `actor_type`; `uq_mobile_offline_sync_cursor UNIQUE (organization_id, actor_type, actor_id, device_id, resource)`. | Additive; isolates sync cursors cleanly by `(org, actor_type, actor_id, device_id, resource)`. |
| RLS Policies (All 3 Tables) | `ENABLE ROW LEVEL SECURITY` + `tenant_session_* FOR ALL TO PUBLIC USING (organization_id = public.current_app_org_id()) WITH CHECK (organization_id = public.current_app_org_id())` + `service_role_* FOR ALL TO service_role USING (true) WITH CHECK (true)`. Matches `048`/`060`–`071` pattern where `current_app_org_id()` returns `NULL` when `request.jwt.claims` is set, failing closed on raw PostgREST JWT calls. | Safe against tenant leakage across sessions. Wait: backend uses service/tenant DB connection pool (`TenantDatabaseManager`), while raw Supabase PostgREST clients fail closed (`NULL`). |

### Live PostgreSQL Verification Blocker
- **Exact Blocker:** `psql` and `pg_isready` binaries are not installed on this host, no local PostgreSQL Windows service exists, and the Docker Desktop Linux engine pipe (`//./pipe/dockerDesktopLinuxEngine`) is unavailable. Although `services/backend/.env` exists, its target database is not confirmed as an isolated staging instance, so applying migrations there was intentionally skipped to protect potential production data.
- **Implication:** Concurrent `INSERT ... ON CONFLICT` / row-level `READ COMMITTED` lock blocking and live Postgres RLS execution for Migration `072` remain verified only in `pg-mem` and static DDL inspection—**not** against a real PostgreSQL engine. **Must be applied and concurrency-tested in a disposable/staging PostgreSQL database before production rollout.**

---

## 6. Plaintext Local Storage Data Classification & Security Hardening

Both storage backends truthfully report `isEncryptedAtRest = false`:
- `SQLiteStorageAdapter.native.ts` uses unencrypted `expo-sqlite` (`ddfarm_customer_offline.db`).
- `IndexedDBStorageAdapter.web.ts` uses browser IndexedDB (`ddfarm_customer_offline_v1`).

Until verified SQLCipher / encrypted storage is integrated, **`assertPlaintextSafeStorage()`** in `apps/dfarm-customer-app/src/offline/security.ts` (enforced inside `OfflineEntityRepository.ts` and `OutboxRepository.ts`, mirrored in backend `MobileOfflineSyncService.ts`, and complemented by `sanitizePlaintextSnapshot()` in `ConflictRepository.ts`) enforces strict **fail-closed allowlisting**:

### Data Classification Matrix (`isEncryptedAtRest === false`)
| Data Category | Examples / Fields | Plaintext Policy | Enforcement Location |
|---|---|---|---|
| **Authentication Secrets & Credentials** | `otp`, `password`, `pin`, `mpin`, `accessToken`, `refreshToken`, `deviceCredential`, `privateKey`, `secretKey`, `jwt`, `bearer` | **STRICTLY BLOCKED** (Client & Server, even if encrypted) | `FORBIDDEN_CREDENTIAL_KEYS` (`security.ts`), `FORBIDDEN_CREDENTIAL_FIELDS` (`MobileOfflineSyncService.ts`) |
| **Allowlisted Non-Sensitive Operations & UI Drafts** | **Only 6 entity types** with flat primitive keys: `OFFLINE_DIAGNOSTIC_PING`, `SYNC_CHECKPOINT`, `PROFILE_PREFERENCE_DRAFT`, `STAFF_SHIFT_CHECKLIST_DRAFT`, `CLIENT_NOTE`, `FARMER_DRAFT_NOTE` (max 240 chars strings, flat scalars only) | **ALLOWED** when free of PII/financial keys and patterns | `PLAINTEXT_SAFE_ENTITY_TYPES` + `PLAINTEXT_ALLOWED_KEYS_BY_ENTITY` (`security.ts`), `ALLOWED_PAYLOAD_KEYS_BY_ENTITY` (`MobileOfflineSyncService.ts`) |
| **Customer / Staff PII** | `farmerName`, `customerName`, `staffName`, `phoneNumber`, `mobile`, `email`, `aadhaar`, `pan`, `ifsc`, `upi`, `address`, `village`, `faceEmbedding` | **BLOCKED IN PLAINTEXT** (`SECURITY_PLAINTEXT_ENTITY_DISALLOWED` / `_PII_OR_FINANCIAL_DENIED` / `422`) | Entity/key denylist + allowlist (`security.ts` & `MobileOfflineSyncService.ts`) |
| **Milk Collection, Measurements & Financial Records** | `MILK_COLLECTION`, `FARMER_LEDGER`, `PAYMENT`, `ADVANCE`, `BONUS`, `STOCK`, `RETAIL_SALE`, `BULK_DISPATCH`, `RATE_CHART`; keys `liters`, `fat`, `snf`, `degree`, `clr`, `rate`, `balance`, `advanceAmount`, `paymentAmount`, `bonusAmount`, `utr` | **BLOCKED IN PLAINTEXT** | Fail-closed entity & key allowlists + conflict snapshot scrubbing |
| **Free-Text Note PII/Currency Leakage** | Embedded Indian mobile numbers, emails, 12-digit Aadhaar, PAN, IFSC, UPI handles, `₹`/`Rs.`/`INR` currency amounts, `account no ...`, or strings >240 chars inside `CLIENT_NOTE` / `FARMER_DRAFT_NOTE` | **BLOCKED IN PLAINTEXT** (`SECURITY_PLAINTEXT_PII_PATTERN` / `SECURITY_PLAINTEXT_TEXT_TOO_LONG` / `422`) | `PII_TEXT_PATTERNS` (`security.ts`) & `SERVER_PII_TEXT_PATTERNS` (`MobileOfflineSyncService.ts`) |

---

## 7. Sync Server Authorization & Response Matrix Verification

Direct `pg-mem` + `supertest` backend tests (`services/backend/tests/phase5-offline-outbox-idempotency.test.mjs`, `5/5` passed) plus Express global `rateLimiter` (`services/backend/src/middleware/rate-limit.ts`) & frontend `SyncCoordinator` tests verified all required authorization & status paths:

| Scenario | Verified Server / Engine Result | Verification Evidence |
|---|---|---|
| Missing / invalid Bearer JWT (`401`) | Endpoint rejects unauthenticated requests (`401`); client `SyncCoordinator` pauses sync cleanly (`PAUSED_AUTH`) without losing queue. | Backend `phase5-offline-outbox-idempotency.test.mjs` (`unauthRes.status === 401`); Client Jest `401` test. |
| Cross-actor (`CUSTOMER` A -> `CUSTOMER` B) (`403`) | `CROSS_ACTOR_EVENT_REJECTED` (`403`). | Backend `phase5-offline-outbox-idempotency.test.mjs` (`assert.equal(crossActor.status, 403)`). |
| Staff center escalation (`CENTER B` -> `CENTER A`) (`403`) | `CROSS_CENTER_ACCESS_DENIED` (`403`). | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Farmer center spoofing (`CUSTOMER_CENTER_MISMATCH`) (`403`) | Verified live `customers.primary_center_id` -> `403 CUSTOMER_CENTER_MISMATCH`. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Cross-organization / Super Admin (`403`) | Foreign org admin & `SUPER_ADMIN` rejected (`403`). | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Pending / Suspended Farmer in DB (`403`) | Live `customers` check rejects non-`APPROVED` / `SUSPENDED` farmers (`401`/`403`) even with unexpired JWT. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Revoked Center Assignment (`403`) | Deleted `user_center_assignments` row blocks staff sync immediately (`403`) even with valid stale JWT. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Revoked Mobile Device (incl. stale JWT) (`403`) | Live `global_mobile_app_devices` check returns `MOBILE_DEVICE_REVOKED` whether JWT carries `mobileDeviceId` or omits it. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Missing / invalid `deviceId` (`400` / `403`) | Zod schema rejects empty string (`400`); `'unknown'` / invalid values fail with `403 DEVICE_IDENTITY_REQUIRED`. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Unsupported aggregate & PII / secret payload (`422`) | Rejects unapproved entities (`422 UNSUPPORTED_AGGREGATE_TYPE`), credentials (`FORBIDDEN_CREDENTIAL_FIELDS`), PII/financial fields (`FORBIDDEN_SENSITIVE_PLAINTEXT_FIELD`), unlisted keys, and PII regex patterns. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Optimistic version conflict & mismatched idempotency (`409` / `422`) | Concurrent/stale version returns `409` (`STALE_VERSION`); reused `idempotencyKey` with different payload returns `422`. Concurrent identical `CREATE` requests produce one receipt and return consistent `APPLIED` ack. | Backend `phase5-offline-outbox-idempotency.test.mjs`. |
| Rate Limit (`429`) | Global `/api/v1` `rateLimiter` (`src/middleware/rate-limit.ts`) emits HTTP `429`; frontend `SyncCoordinator` honors `Retry-After` backoff (tested in Jest). *(Note: Backend `429` burst exhaustion was inspected in `rate-limit.ts` + `app.ts:80` rather than triggered via 100+ request burst in pg-mem.)* | `rate-limit.ts` inspection + Jest `429` retry test in `phase5-sync-coordinator-and-security.test.ts`. |
| Center lookup DB failure & `5xx` fail closed (`503`) | Injecting `SIMULATED_PG_CONNECTION_FAILURE` on `user_center_assignments` returns `503` (never falls back to org-wide access); client retries `5xx` with exponential backoff without losing events. | Backend `phase5-offline-outbox-idempotency.test.mjs`, Android & Playwright `503` retry runs. |

---

## 8. Post-Final-Edit Regression & Export Command Results

Every command below ran **after** all Phase 5.6 source edits were completed (`HEAD 25ee0369` + working tree):

| Check | Exact Command | Exit Code | Result & Counts | Test Environment |
|---|---|---|---|---|
| 1. DB + Backend Build | `npm run build --workspace=packages/database; npm run build --workspace=services/backend` | `0` | Passed (`tsc`, 0 errors) | Node `v22.20.0`, TypeScript |
| 2. Targeted Backend Outbox Security Suite | `Push-Location services\backend; node --test tests\phase5-offline-outbox-idempotency.test.mjs` | `0` | **5/5 subtests (1/1 suite) passed** (`0` failed) | `pg-mem` + Express `supertest` (not live Postgres) |
| 3. Full Backend Suite (`15:36 IST`) | `Push-Location services\backend; node --test tests/*.test.mjs` | `1` | **144 passed, 3 failed (`19` cancelled subtests)** across `25` top-level suites (`166` subtests). **All 3 failures occurred exclusively due to host execution at `15:36 IST` inside the `12:00–16:00 IST` inter-shift closed window** (`SHIFT_CLOSED` HTTP 409 `"Evening shift opens at 16:00"` in `phase4-7-reports-center-isolation.test.mjs:453`, `kiosk_shift_sessions_constraint_1` `shift=null` in `audit-problems-1-to-4.test.mjs:37`, and `Root-Cause Regression Suite`). All non-shift-gated suites (`Phase 4.1–4.5`, `End-to-End Integration 6/6`, `Phase 5 5/5`) passed. | `pg-mem` + `supertest` at `2026-12-17 15:36 +05:30` |
| 4. Expo App TypeScript | `npm run typecheck --workspace=apps/dfarm-customer-app` | `0` | Passed (`0` TS errors) | `tsc --noEmit` |
| 5. Complete Expo Jest Suite | `Push-Location apps\dfarm-customer-app; npx jest --no-cache` | `0` | **18/18 suites passed, 88/88 tests passed** (`0` failed, `0` skipped; includes `phase5-sqlite-storage-and-outbox.test.ts` and `phase5-sync-coordinator-and-security.test.ts`) | Jest (`node:sqlite` test driver + React Native Testing Library mocks) |
| 6. Collection PWA Vitest (parallel vs sequential) | `npm run test --workspace=apps/dfarm-collection-app` (default parallel) vs `npx vitest run --no-file-parallelism` | `1` (parallel) / `0` (sequential) | Parallel run: `10/11` files, `40/41` passed (`Network 2.1` timed/flaked returning `BROWSER_OFFLINE` at `4429ms`); Sequential solo run (`--no-file-parallelism`): **11/11 files, 41/41 tests passed** (`0` failed). `apps/dfarm-collection-app` code is unmodified. | Vitest `5.1.0` + JS/Browser mocks |
| 7. Expo Web Export | `Push-Location apps\dfarm-customer-app; npx expo export --platform web --clear --output-dir ...\scratch\p5-web-export` | `0` | Passed (`1127` modules bundled, `39` web JS bundles, `20` assets) | Metro Web static bundler |
| 8. Playwright Web IndexedDB Runtime | `node "...\scratch\p56-web-idb-test\run-web-idb-playwright.mjs"` | `0` | **PASS** (`ddfarm_customer_offline_v1` v1 + `dfarm_collection_local_db` v4 isolated, `pageErrors: 0`) | Real headless Playwright Chromium (`chromium-1181`) + Vite-bundled TS modules |
| 9. Expo Android Hermes Export | `Push-Location apps\dfarm-customer-app; npx expo export --platform android --clear --output-dir ...\scratch\p5-android-export` | `0` | Passed (`1501` modules bundled, `_expo/static/js/android/entry-b541842eabdb7faa1e83a243d692755e.hbc` `4.4 MB`, `28` assets) | Metro Hermes bytecode bundler |
| 10. Live Android `expo-sqlite` Verification | `node "...\scratch\p56-android-test\verify-android-sqlite.mjs"` | `0` | **PASS** (migration, WAL files, plaintext allowlist, rollback, `am force-stop` persistence, `SYNCING` recovery, 503->200 ack, logout/Actor B isolation) | Real x86_64 debug APK on Android Emulator `emulator-5554` + Metro |

---

## 9. Remaining Limitations & Phase 6 Prerequisites

1. **At-Rest Encryption Must Gate Sensitive Entities:** Neither `expo-sqlite` nor `IndexedDBStorageAdapter` provides verified encryption at rest (`isEncryptedAtRest = false`). Before any Phase 6 feature caches or queues farmer/staff PII, milk collection entries, ledger/balances, advances, payments, bonuses, or stock, integrate and verify SQLCipher (or OS/keystore-backed envelope encryption) on Android/iOS and maintain strict non-sensitive web bounds.
2. **Migration `072` Must Run on Staging/Disposable PostgreSQL:** Execute `supabase/migrations/072_mobile_offline_outbox_idempotency.sql` against a real isolated PostgreSQL / Supabase staging DB and re-verify concurrent idempotent `POST /api/v1/sync/outbox/batch` requests under real `READ COMMITTED` locking and RLS.
3. **Shift-Window Re-Run of Full Backend Suite:** Re-run `node --test tests/*.test.mjs` inside an open shift window (`05:00–12:00 IST` or `16:00–23:00 IST`) to capture a clean 0-exit run across the 3 shift-window-sensitive suites.
4. **Physical Device Validation:** Run a physical ARM64 Android smoke verification prior to production APK/AAB signing.

---

## 10. Final Confirmation

- **No commits or pushes performed.** (`git status` contains only the 13 validated Phase 5.6 working-tree updates plus this report.)
- **No Phase 6 implementation started.**
- **Collection PWA `dfarm_collection_local_db` v4 preserved untouched.**


---

## 11. Phase 5.6.1 — Final Regression Closure (Evening Shift Window)

**Execution Window:** `2026-12-17 16:13:43 +05:30` to `2026-12-17 16:56 +05:30` (Active Evening Shift `16:00–23:00 IST`)

### 11.1 Git State & Workspace Reconciliation (Phase 5.6.1 Entry vs Exit)
- **Expected Base Commit:** `25ee0369f70be13422353707fb18966549c43356`
- **Actual Entry HEAD:** `e07eee3ad8e9c1d88704be4aeb03a7cde9530945` (`feat: add offline-first SQLite sync, security validation reports, and backend service hardening`, `2026-12-17 16:12:48 +0530`) — commit `e07eee3ad` preserved and committed all `13` Phase 5.6 modified files plus the initial `DDFARM_PHASE_5_6_RUNTIME_SECURITY_VALIDATION_REPORT.md` (`14 files changed, 1442 insertions(+), 54 deletions(-)`), leaving a clean working tree (`git status --short` empty) before Phase 5.6.1 checks began.
- **Collection PWA Untouched:** Zero edits in `apps/dfarm-collection-app`; zero commits, pushes, staging, resets, or branch switches were run during Phase 5.6.1.

### 11.2 Evening-Window Full Backend Regression (`16:14:11–16:16:34 +05:30`)
- **Command:** `Push-Location services\backend; node --test tests/*.test.mjs`
- **Start Timestamp:** `2026-12-17 16:14:11 +05:30` (Evening Shift open `16:00–23:00 IST`)
- **Finish Timestamp:** `2026-12-17 16:16:34 +05:30` (`duration_ms: 142079.6746`)
- **Exit Code:** `0`
- **Totals:** `166/166` tests passed across `29/29` suites (`25` top-level suites), **`0` failed, `0` cancelled, `0` skipped, `0` todo**.
- **Closure Resolution:** All 3 suites that had failed during the `15:36 IST` inter-shift gap (`DFarm Deep Audit Problem Areas 1-4`, `Phase 4.7 Security Remediation: Direct Server-Side Center Isolation on All 4 Report Endpoints`, and `Root-Cause Regression Suite: Problems 1-4 & Metrics HTTP 429`) passed cleanly in the Evening shift window without weakening or modifying any shift authorization rules. Zero remaining backend failures exist in `pg-mem`.

### 11.3 Plaintext Security Allowlist Verification Summary (`isEncryptedAtRest = false`)
Audited [apps/dfarm-customer-app/src/offline/security.ts](apps/dfarm-customer-app/src/offline/security.ts), [OfflineEntityRepository.ts](apps/dfarm-customer-app/src/offline/OfflineEntityRepository.ts), [OutboxRepository.ts](apps/dfarm-customer-app/src/offline/OutboxRepository.ts), [ConflictRepository.ts](apps/dfarm-customer-app/src/offline/ConflictRepository.ts), and [SyncMetadataRepository.ts](apps/dfarm-customer-app/src/offline/SyncMetadataRepository.ts):
- **Rejects Unencrypted Storage of Sensitive Categories:**
  - Farmer/staff PII & identity records (`CUSTOMER_PROFILE`, `STAFF_PROFILE`, keys `farmerName`, `customerName`, `staffName`, `address`, `village`, `aadhaar`, `pan`, `ifsc`, `upi`, `faceEmbedding`).
  - Phone numbers & contact details (`phone`, `phoneNumber`, `mobile`, `mobileNumber`, `email`).
  - Milk collection & pricing records (`MILK_COLLECTION`, `COLLECTION`, `COLLECTION_ENTRY`, `RATE_CHART`, keys `liters`, `fat`, `snf`, `degree`, `clr`, `rate`, `ratePerLiter`, `ratePerKg`).
  - Balances, advances, bills & payments (`FARMER_LEDGER`, `LEDGER_ENTRY`, `PAYMENT`, `BILL_PAYMENT`, `ADVANCE`, `FARMER_ADVANCE`, unlisted `BILL`/`BILLS`, keys `balance`, `currentBalance`, `outstandingBalance`, `advanceAmount`, `paymentAmount`, `amount`, `utr`, `bankAccount`).
  - Bonuses & stock/inventory (`BONUS`, `ANNUAL_BONUS`, `STOCK`, `INVENTORY`, `RETAIL_SALE`, `BULK_DISPATCH`, key `bonusAmount`, and any non-allowlisted entity type).
  - Passwords, OTPs, PINs & tokens (`FORBIDDEN_CREDENTIAL_KEYS`: `otp`, `password`, `pin`, `mpin`, `accessToken`, `refreshToken`, `deviceCredential`, `privateKey`, `secretKey`, `jwt`, `bearer`).
  - Sensitive free-text payloads & conflict snapshots (strings >240 chars or matching Indian phone/email/Aadhaar/PAN/IFSC/UPI/`₹`/`Rs`/`INR`/bank-account regexes rejected by `assertPlaintextStringSafe`; incoming server conflict snapshots and details scrubbed via `sanitizePlaintextSnapshot`; `SyncMetadataRepository` stores only cursor/sync-state metadata and sanitized log summaries).
- **Allowed Non-Sensitive Metadata & Drafts Preserved:** Strictly the 6 allowlisted types (`OFFLINE_DIAGNOSTIC_PING`, `SYNC_CHECKPOINT`, `PROFILE_PREFERENCE_DRAFT`, `STAFF_SHIFT_CHECKLIST_DRAFT`, `CLIENT_NOTE`, `FARMER_DRAFT_NOTE`) with flat primitive allowlisted keys.

### 11.4 Phase 5.6.1 Final Regression & Export Verification Matrix
All checks below executed cleanly after HEAD `e07eee3ad8e9c1d88704be4aeb03a7cde9530945` inside the Evening shift window:

| Check | Exact Command | Exit Code | Actual Output / Counts | Environment |
|---|---|---|---|---|
| 1. Full Backend Regression (Evening) | `Push-Location services\backend; node --test tests/*.test.mjs` | `0` | **166/166 tests, 29/29 suites (`25` top-level) passed** (`0` fail, `0` cancel, `0` skip) | `pg-mem` + `supertest` (`16:14:11–16:16:34 +05:30`) |
| 2. Backend TypeScript Build | `npm run build --workspace=services/backend` | `0` | Passed (`tsc`, `0` errors) | Node `v22.20.0` |
| 3. Targeted Phase 5 Idempotency Suite | `Push-Location services\backend; node --test tests\phase5-offline-outbox-idempotency.test.mjs` | `0` | **5/5 subtests (1/1 suite) passed** (`0` fail) | `pg-mem` + `supertest` |
| 4. Expo App TypeScript | `npm run typecheck --workspace=apps/dfarm-customer-app` | `0` | Passed (`tsc --noEmit`, `0` errors) | TypeScript |
| 5. Complete Expo Jest Suite | `Push-Location apps\dfarm-customer-app; npx jest --no-cache` | `0` | **18/18 suites passed, 88/88 tests passed** (`0` fail, `0` skip) | Jest + `node:sqlite` + RNTL mocks |
| 6. Collection PWA Vitest (Sequential) | `Push-Location apps\dfarm-collection-app; npx vitest run --no-file-parallelism` | `0` | **11/11 files passed, 41/41 tests passed** (`0` fail; code unmodified) | Vitest `5.1.0` |
| 7. Expo Web Export | `Push-Location apps\dfarm-customer-app; npx expo export --platform web --clear --output-dir ...\scratch\p5-web-export` | `0` | Passed (`1127` modules, `39` web bundles, `20` assets) | Metro Web static bundler |
| 8. Expo Android Hermes Export | `Push-Location apps\dfarm-customer-app; npx expo export --platform android --clear --output-dir ...\scratch\p5-android-export` | `0` | Passed (`1501` modules, `4.4 MB` `.hbc`, `28` assets) | Metro Hermes bytecode bundler |

*(Prior Phase 5.6 live Android Emulator `expo-sqlite` PASS and headless Playwright Chromium Web IndexedDB PASS remain valid because zero source code files changed after commit `e07eee3ad8e9c1d88704be4aeb03a7cde9530945`.)*

### 11.5 Final Limitations, Phase 6 Readiness & Git Confirmation
- **Remaining Limitations:**
  1. Live PostgreSQL / Supabase staging validation for `supabase/migrations/072_mobile_offline_outbox_idempotency.sql` remains unexecuted (no `psql`, local PostgreSQL service, or running Docker daemon in host environment; target `.env` database not verified disposable).
  2. Verified SQLCipher / at-rest database encryption (`isEncryptedAtRest = false`) is not yet integrated.
  3. Physical ARM64 Android device runtime validation remains unexecuted (native runtime was verified on x86_64 Android Emulator `emulator-5554`).
- **Phase 6 Readiness Status:** **READY ONLY FOR NON-SENSITIVE PHASE 6 WIRING; GATED (BLOCKED) FOR SENSITIVE PII / MILK / FINANCIAL OFFLINE PERSISTENCE** until SQLCipher/verified at-rest encryption is integrated and Migration `072` is validated on live PostgreSQL/staging.
- **Final Git State:** Only `M DDFARM_PHASE_5_6_RUNTIME_SECURITY_VALIDATION_REPORT.md` modified in working tree atop HEAD `e07eee3ad8e9c1d88704be4aeb03a7cde9530945`; **no commit, push, merge, or Phase 6 code introduced**.