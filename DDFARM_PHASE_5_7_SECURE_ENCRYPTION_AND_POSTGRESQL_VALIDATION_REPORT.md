# DDFarm — Phase 5.7: Secure At-Rest Encryption & PostgreSQL Migration Validation Report

**Date:** 2026-12-17  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**Base HEAD:** `e07eee3ad8e9c1d88704be4aeb03a7cde9530945`  
**Target Package / Application ID:** `apps/dfarm-customer-app` (`com.dfarm.customer`)  
**Phase Status:** Implemented & Verified (No commit, no push, no Phase 6 sensitive offline persistence unlocked)

---

## 1. Executive Summary & Phase 6 Readiness Decision

**Phase 5.7 Objective Status:** **PASS (Local Disposable PostgreSQL 17, Chromium WebCrypto AES-256-GCM, and Native Android `x86_64` SQLCipher 4.17.0 APK Verified)**  
**Phase 6 Readiness Decision:** **`CONDITIONAL — SAFE FOR NON-SENSITIVE METADATA ONLY; SENSITIVE PHASE 6 ENTITIES REMAIN EXPLICITLY LOCKED`**

### Summary of Security Gaps Closed & Verified
1. **Native Android At-Rest SQLCipher Encryption (Gates 5.7.1, 5.7.3, 5.7.5):**
   - Enabled `expo-sqlite` (`~58.0.17` / `58.0.19`) SQLCipher compilation (`["expo-sqlite", { "useSQLCipher": true }]` in `apps/dfarm-customer-app/app.json` and `expo.sqlite.useSQLCipher=true` in `apps/dfarm-customer-app/android/gradle.properties`).
   - Built `app-debug.apk` (`x86_64`, `100,832,955` bytes) linking `libcrypto.so` (`openssl-3.3.2-1`) and compiling `vendor/sqlcipher/sqlite3.c` with `-DSQLITE_HAS_CODEC=1 -DSQLITE_EXTRA_INIT=sqlcipher_extra_init -DSQLITE_EXTRA_SHUTDOWN=sqlcipher_extra_shutdown -DSQLCIPHER_CRYPTO_OPENSSL -DUSE_SQLCIPHER=true`.
   - Verified dynamically inside the running Android APK on emulator `dfarm_p57_clean` (Android API Baklava / `emu64xa`) that `PRAGMA cipher_version` returned `"4.17.0 community"`.
   - Implemented fail-closed startup verification, CSPRNG 256-bit key generation without `Math.random()` (`expo-secure-store` backed by Android Keystore), crash-safe atomic plaintext `v1` -> encrypted SQLCipher migration of `ddfarm_customer_offline.db`, fail-closed wrong-key / missing-key / corrupted-DB checks, and paused-write/paused-sync key rotation (`v1 -> v2`).
   - Eliminated a critical `expo-sqlite` hazard discovered during source audit: `SQLiteDatabase.withExclusiveTransactionAsync()` internally calls `Transaction.createAsync(this)` with `{ useNewConnection: true }`, which opens a **new unkeyed connection** without calling `PRAGMA key`. `ExpoSqliteDriver` in `SQLiteStorageAdapter.native.ts` serializes `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` on the single `PRAGMA key`-verified connection via `opMutex`.
2. **Web Browser IndexedDB Payload Encryption (Gate 5.7.2 & 5.7.3):**
   - Upgraded `ddfarm_customer_offline_v1` from IndexedDB schema v1 to v2 (`crypto_keys` store + encrypted `local_entities`, `outbox_events`, and `offline_conflicts` rows) in `IndexedDBStorageAdapter.web.ts` and `webCryptoManager.ts`.
   - Uses WebCrypto `AES-256-GCM` with non-extractable `CryptoKey` (`extractable: false`), unique 96-bit CSPRNG nonces per write, AAD metadata binding (`organizationId|actorType|actorId|storeName|recordId|keyVersion`), atomic plaintext v1 -> encrypted v2 migration, tamper rejection (`WEB_CRYPTO_TAMPERED_OR_INVALID_KEY`), missing-key fail-closed behavior (`WEB_CRYPTO_KEY_MISSING`), and `v1 -> v2` key rotation.
   - **Honest Threat-Model Disclosure:** On Web, `isEncryptedAtRest` explicitly stays `false` (`isPayloadEncrypted: true`, `isHardwareBackedEncryption: false`, `keyManagementProvider: "webcrypto-nonextractable-indexeddb-xss-unprotected"`), because non-extractable WebCrypto keys stored in IndexedDB cannot resist same-origin JavaScript/XSS attacks and are not hardware Keystore backed.
   - Legacy Collection PWA IndexedDB `dfarm_collection_local_db` (schema version `4`) was verified 100% untouched.
3. **Explicit Phase 5.7 Sensitive Entity Lockdown (Gate 5.7.3):**
   - All 14 Phase 6 business/PII entities (`CUSTOMER_PROFILE`, `STAFF_PROFILE`, `MILK_COLLECTION`, `FARMER_LEDGER`, `ADVANCE`, `BILL_PAYMENT`, `PAYMENT`, `BONUS`, `STOCK`, `INVENTORY`, `RETAIL_SALE`, `BULK_DISPATCH`, `RATE_CHART`, `BIOMETRIC_DATA`) remain strictly blocked (`strictNonSensitiveAllowlistEnforced: true`) on both Android SQLCipher and Web IndexedDB adapters until separate Phase 6 authorization.
4. **Real PostgreSQL 17 Migration 072 & Backend Remediation (Gate 5.7.4):**
   - Against an isolated disposable Docker `postgres:17-alpine` (`PostgreSQL 17.12` on `127.0.0.1:15432`), applied all `21` control-plane migrations and all `58` tenant-operational migrations (`001` through `072_mobile_offline_outbox_idempotency.sql`) via `MigrationRunner`, verified repeatability of `072`, verified PK/FK/`ON DELETE RESTRICT`/unique constraints/indexes/RLS policies, tested `NOBYPASSRLS` non-owner isolation (`dfarm_rls_nonowner`), concurrent PostgreSQL `23505` idempotency locking, and transaction rollback zero-partial-receipt invariants.
   - **Real PostgreSQL Bug Discovered & Fixed:** Testing `MobileOfflineSyncService` against non-owner `dfarm_rls_nonowner` exposed that `validateEventAuthorization` (`customers`, `dairy_centers`, `resolveStaffCenterScope`) and `getActorSyncStatus` (`mobile_offline_outbox_receipts`, `mobile_offline_sync_cursors`) ran bare `tenantDb.query(...)` calls outside `tenantDb.withTransaction(...)`, leaving `app.current_organization_id` unset under `NOBYPASSRLS`. Wrapped both methods cleanly inside `tenantDb.withTransaction(...)` in `services/backend/src/application/services/MobileOfflineSyncService.ts` and verified end-to-end `FARMER_CUSTOMER` non-owner RLS execution on PostgreSQL 17.12.
   - **Documented Migration 003 Limitation:** Under a non-`BYPASSRLS` PostgreSQL role without `request.jwt.claims`, staff queries against `users` and `user_center_assignments` (created in `003_user_identity_foundation.sql` without `048`'s `tenant_session_*` `current_app_org_id()` policy) fail closed with `CENTER_ACCESS_REVOKED`. Backend worker/API pools checking staff center assignments must continue using `service_role`/owner (`BYPASSRLS`) unless a future migration adds `tenant_session_*` policies to those two `003` tables.

---

## 2. Git State & Workspace Preservation

- **Initial State (Before Phase 5.7 Edits):**
  - Branch: `feat/unified-dairy-operations-platform`
  - HEAD: `e07eee3ad8e9c1d88704be4aeb03a7cde9530945`
  - Modified tracked file: `DDFARM_PHASE_5_6_RUNTIME_SECURITY_VALIDATION_REPORT.md` (`+56` lines)
- **Final State (After Phase 5.7 Edits & Verification, Before Writing This Report):**
  - Branch: `feat/unified-dairy-operations-platform`
  - HEAD: `e07eee3ad8e9c1d88704be4aeb03a7cde9530945` (no commits, no rebases, no pushes, no resets, no stashes)
  - Temporary `dfarm_p57_clean` AVD deleted cleanly (`Pixel_9_Pro_XL_API_Baklava` preserved untouched)
  - Temporary `dfarm_p57_pg` Docker container removed cleanly (`docker rm -f dfarm_p57_pg`)
  - `apps/dfarm-collection-app` completely unmodified (`dfarm_collection_local_db` schema version remains `4`)
- **Files Modified (20 tracked files in `git diff --stat`):**
  - `DDFARM_PHASE_5_6_RUNTIME_SECURITY_VALIDATION_REPORT.md` *(preserved unchanged from Phase 5.6.1)*
  - `apps/dfarm-customer-app/app.json` *(added `["expo-sqlite", { "useSQLCipher": true }]` plugin entry, preserved `com.dfarm.customer`)*
  - `apps/dfarm-customer-app/android/gradle.properties` *(added `expo.sqlite.useSQLCipher=true`)*
  - `apps/dfarm-customer-app/src/offline/types.ts` *(added `AtRestEncryptionStatus`, optional capability fields, `rotateEncryptionKey` contract)*
  - `apps/dfarm-customer-app/src/offline/security.ts` *(added `PHASE6_DISABLED_BUSINESS_ENTITIES`, explicit Phase 5.7 strict allowlist enforcement)*
  - `apps/dfarm-customer-app/src/offline/OfflineDatabase.ts` *(delegated explicit capability getters, `getEncryptionStatus()`, and `rotateEncryptionKey()`)*
  - `apps/dfarm-customer-app/src/offline/OfflineEntityRepository.ts` *(passed `strictNonSensitiveAllowlistEnforced` into storage policy check)*
  - `apps/dfarm-customer-app/src/offline/OutboxRepository.ts` *(passed `strictNonSensitiveAllowlistEnforced` into storage policy check)*
  - `apps/dfarm-customer-app/src/offline/ConflictRepository.ts` *(passed `strictNonSensitiveAllowlistEnforced` into `sanitizePlaintextSnapshot`)*
  - `apps/dfarm-customer-app/src/offline/SyncStatusService.ts` *(added `setEncryptionStatusProvider` and `getEncryptionStatus()`)*
  - `apps/dfarm-customer-app/src/offline/useOfflineSyncCoordinator.ts` *(wired `statusService.setEncryptionStatusProvider(() => db.getEncryptionStatus())`)*
  - `apps/dfarm-customer-app/src/offline/adapters/BaseSqliteStorageAdapter.ts` *(default unencrypted metadata fields)*
  - `apps/dfarm-customer-app/src/offline/adapters/InMemoryStorageAdapter.ts` *(explicit unencrypted metadata + strict allowlist)*
  - `apps/dfarm-customer-app/src/offline/adapters/SQLiteStorageAdapter.native.ts` *(`NativeSqlcipherStorageAdapter` with `PRAGMA cipher_version` gate, single-connection mutex driver, plaintext migration, rotation, and `expo-secure-store` integration)*
  - `apps/dfarm-customer-app/src/offline/adapters/IndexedDBStorageAdapter.web.ts` *(WebCrypto `AES-256-GCM` v2 payload encryption, v1 migration, AAD verification, key rotation, and honest capability reporting)*
  - `apps/dfarm-customer-app/src/offline/index.ts` *(re-exported Phase 5.7 key/crypto/migration modules)*
  - `services/backend/src/application/services/MobileOfflineSyncService.ts` *(wrapped tenant auth & status queries inside `tenantDb.withTransaction()` for PostgreSQL RLS session context)*
  - `services/backend/dist/application/services/MobileOfflineSyncService.{js,js.map,d.ts.map}` *(rebuilt tracked backend artifacts)*
- **Files Created (4 code/test files + this report):**
  - `apps/dfarm-customer-app/src/offline/nativeKeyManager.ts`
  - `apps/dfarm-customer-app/src/offline/nativeSqlcipherMigration.ts`
  - `apps/dfarm-customer-app/src/offline/webCryptoManager.ts`
  - `apps/dfarm-customer-app/src/test/phase5-7-encryption-and-rotation.test.ts`
  - `DDFARM_PHASE_5_7_SECURE_ENCRYPTION_AND_POSTGRESQL_VALIDATION_REPORT.md`

---

## 3. Native SQLCipher, Key Management, Migration & Rotation (Gates 5.7.1, 5.7.3, 5.7.5)

### Architecture & Invariants Implemented
- **Key Generation (`nativeKeyManager.ts`):**
  - `generateCryptographicHex256Key()` never uses `Math.random()` and never derives keys from user/tenant IDs.
  - Mixes CSPRNG entropy via `crypto.getRandomValues` (when available) and unbiased uniform hex nibbles extracted from 3 independent native `globalThis.expo.uuidv4()` (`java.security.SecureRandom` in `expo-modules-core`) XORed with SQLCipher OpenSSL `RAND_bytes`-backed `SELECT lower(hex(randomblob(32)))` when probed.
- **Secure Key Storage (`SQLiteStorageAdapter.native.ts`):**
  - Strictly uses `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`). Keystore read/write errors throw `OFFLINE_DB_KEYSTORE_ERROR` without falling back to `AsyncStorage` or regenerating a key.
- **SQLCipher Fail-Closed Initialization (`nativeSqlcipherMigration.ts`):**
  1. Opens `:memory:` and queries `PRAGMA cipher_version`; fails closed (`SQLCIPHER_UNAVAILABLE`) if empty.
  2. Runs interrupted-crash recovery if `.plain_bak` or `.rot_bak` side files exist from an aborted swap.
  3. Checks on-disk header bytes via `expo-file-system` `File`:
     - Fresh install (no DB file): ensures v1 key in `SecureStore`, opens with `PRAGMA key = "x'<64hex>'"`, validates `PRAGMA integrity_check === 'ok'`.
     - Existing plaintext v1 DB (`53514c69746520666f726d6174203300`): flushes WAL (`PRAGMA wal_checkpoint(TRUNCATE)`), snapshots `user_version`, all 5 table counts, and sorted `outbox_events` signatures `(id, idempotency_key, sequence_number, status)`, copies backup to `.plain_bak`, exports to `.enc_tmp` using `ATTACH DATABASE ... AS encrypted KEY "x'...'"` + `SELECT sqlcipher_export('encrypted')`, verifies ciphertext header != SQLite magic + `PRAGMA integrity_check === 'ok'` + exact snapshot match, moves `.enc_tmp -> ddfarm_customer_offline.db`, reopens and re-verifies integrity/counts, commits `activeVersion = 1`, and only then removes `.plain_bak`.
     - Encrypted/non-plaintext file without SecureStore key/metadata: fails closed (`OFFLINE_DB_KEY_MISSING`), preserving the file unmodified.
     - Wrong key or corrupted ciphertext: fails closed (`OFFLINE_DB_AUTH_OR_CORRUPTION_FAILED`) without resetting or overwriting the database.
- **Key Rotation (`rotateSqlcipherDatabaseKey` & `NativeSqlcipherStorageAdapter.rotateEncryptionKey`):**
  - Calls `onPauseSync()`, blocks concurrent reads/writes (`OFFLINE_DB_ROTATION_IN_PROGRESS`), drains in-flight transactions, stages `v(k+1)` key, exports encrypted DB via `ATTACH ... KEY`, verifies ciphertext header + `integrity_check` + snapshot parity + rejection of old `v(k)` key BEFORE atomic swap using `.rot_bak`, and commits `v(k+1)`.
- **Verified Native Runtime Evidence (`verify-android-sqlcipher.mjs` on `emulator-5554` / `x86_64` APK):**
  - Plaintext v1 seed pushed onto device verified `53514c69746520666f726d6174203300` before init.
  - Post-`initialize()`: `sqlcipherVersion = "4.17.0 community"`, `isEncryptedAtRest = true`, `encryptionAlgorithm = "SQLCipher-AES-256-CBC-HMAC-SHA512"`, `keyManagementProvider = "expo-secure-store"`, `isHardwareBackedEncryption = true`, `activeKeyVersion = 1`, `strictNonSensitiveAllowlistEnforced = true`.
  - Pre-seeded entity (`note-plain-seed-1`), `PENDING` outbox item (`evt-plain-migrate-1`, `idem-plain-migrate-1`), and sync cursor (`cursor-pre-mig-1`) survived intact.
  - Pulled on-device DB file verified ciphertext header `08eb19425e06fc1ab4ef6813d840d3b3`, zero plaintext idempotency strings on disk, zero `.plain_bak`/`.enc_tmp` leftovers, and host plain `node:sqlite` rejected opening with `file is not a database`.
  - Blocked all tested Phase 6 entities (`SECURITY_PHASE6_ENTITY_DISABLED_IN_PHASE5`) and sensitive credentials (`SECURITY_FORBIDDEN_LOCAL_SECRET`).
  - Native force-stop & cold restart -> rotated `v1 -> v2` (`pausedCallbacks: ["PAUSE", "RESUME"]`) -> second native force-stop & cold restart under `v2` preserved all 3 pending outbox items across logout (`afterLogoutCount: 3`).
  - Deleting `SecureStore*.xml` triggered fail-closed `OFFLINE_DB_KEY_MISSING` with exact SHA-256 preservation (`shaPreservedOnMissingKey: true`).

---

## 4. Web IndexedDB AES-256-GCM Encryption (Gate 5.7.2)

- **Key & Envelope Design:**
  - Non-extractable 256-bit `AES-GCM` `CryptoKey` generated via `crypto.subtle.generateKey(..., false, ['encrypt', 'decrypt'])` and persisted solely in `ddfarm_customer_offline_v1` (`crypto_keys` store; `localStorage.length === 0`).
  - Every write in `local_entities`, `outbox_events`, and `offline_conflicts` strips plaintext payload fields before IDB storage and writes `encryptedPayload` (`AES-256-GCM`, unique CSPRNG 96-bit `ivB64`, AAD `ddfarm|idb|v1|<organizationId>|<actorType>|<actorId>|<storeName>|<recordId>|<keyVersion>`).
- **Verified Chromium Playwright Evidence (`run-web-p57-playwright.mjs` against exported `p57-web-export-final`):**
  - Hydrated real exported Expo Web UI (`expoWebBodyLen: 85`, 0 page errors) and left `dfarm_collection_local_db` at schema version `4` with `col-pwa-preserved-p57` untouched.
  - Seeded v1 plaintext `ddfarm_customer_offline_v1` -> `initialize()` upgraded schema to v2 (`migrationsCount: 2`), encrypted all plaintext payloads without exposing `payloadJson`/`dataJson`, confirmed `keyExtractable === false` (`exportKey` rejected), generated 3 distinct IVs for 3 outbox entries, verified atomic TX rollback (`SIMULATED_WEB_AES_ROLLBACK`, `rbEntityNull: true`), and blocked all 14 Phase 6 entities.
  - Verified `page.reload()`, key rotation (`v1 -> v2` removing `key_v1`), cold persistent Chromium context restart (`context2`), ciphertext bit-flip rejection (`WEB_CRYPTO_TAMPERED_OR_INVALID_KEY`), and deleted-key fail-closed rejection (`WEB_CRYPTO_KEY_MISSING`).

---

## 5. Real PostgreSQL 17 Migration 072 & Backend Validation (Gate 5.7.4)

- **Safety Protocol:** Remote `.env` URLs were confirmed `REMOTE` and never touched. Validation executed exclusively against a clean disposable `postgres:17-alpine` container (`PostgreSQL 17.12`) on `127.0.0.1:15432` (destroyed afterward). Minimal local test bootstrap roles (`anon`, `authenticated`, `service_role`, non-superuser `NOBYPASSRLS` role `dfarm_rls_nonowner`) and `auth.uid()/role()/jwt()` stubs were provisioned only in the disposable Docker instance.
- **Schema, Constraints & RLS Catalog Verified:**
  - `MigrationRunner.runControlPlaneMigrations`: **21/21** applied cleanly.
  - `MigrationRunner.runTenantMigrations`: **58/58** (`001` through `072_mobile_offline_outbox_idempotency.sql`) applied cleanly; re-applying `072` succeeded idempotently.
  - Verified `rowsecurity = true` and `6` RLS policies (`tenant_session_*` + `service_role_*`) across `mobile_offline_outbox_receipts`, `mobile_offline_entity_versions`, and `mobile_offline_sync_cursors`, plus PKs, FKs (`ON DELETE CASCADE` for `organizations`, `ON DELETE RESTRICT` for `dairy_centers`), and unique constraints (`uq_mobile_offline_outbox_org_idem`, `uq_mobile_offline_entity_key`, `uq_mobile_offline_sync_cursor`).
- **Security & Concurrency Results on Real PostgreSQL 17.12:**
  - Non-owner `dfarm_rls_nonowner` (`rolsuper=false, rolbypassrls=false`): empty context returns `0` rows & raises `42501`; Org A `set_config('app.current_organization_id', ...)` isolates Org A vs Org B across all 3 tables & raises `42501` on cross-org writes; non-empty `request.jwt.claims` forces `current_app_org_id()` to return `NULL` (`0` rows).
  - Real concurrent two-connection race on identical `(organization_id, idempotency_key)`: Connection 1 committed `APPLIED`, Connection 2 blocked and rejected with SQLSTATE `23505` (`1` authoritative receipt row). Explicit SQL `ROLLBACK` left `0` partial receipts.
  - `MobileOfflineSyncService` integration (`verify-pg17-sync-service.mjs`):
    - **Track A (`FARMER_CUSTOMER` under `dfarm_rls_nonowner` `NOBYPASSRLS`):** 3 concurrent requests resolved cleanly as `['APPLIED', 'DUPLICATE', 'DUPLICATE']` (`1` receipt row), `getActorSyncStatus()` accurately read receipt count & cursor inside `withTransaction()`.
    - **Track B (`STAFF` via backend owner pool):** verified concurrent `APPLIED`+`DUPLICATE`, `409 IDEMPOTENCY_PAYLOAD_MISMATCH`, `409 STALE_VERSION`, `403 MOBILE_DEVICE_REVOKED`, `403 DEVICE_IDENTITY_MISMATCH`, `422 UNSUPPORTED_OFFLINE_AGGREGATE_TYPE` for `MILK_COLLECTION`, cross-actor cursor isolation, and `503 DEVICE_VERIFICATION_FAILED` fail-closed behavior under control-plane DB failure.

---

## 6. Verification Command Matrix (Post-Final Edit)

| Check Category | Exact Command / Runner | Environment Type | Result | Exit Code |
|---|---|---|---|---|
| Packages Database Build | `npm run build --workspace=packages/database` | Static / TypeScript (`tsc`) | 0 errors | `0` |
| Backend TypeScript Build | `npm run build --workspace=services/backend` | Static / TypeScript (`tsc`) | 0 errors | `0` |
| Full Backend Regression | `node --test tests/*.test.mjs` *(2026-12-17 18:50:56–18:52:58 +05:30 IST, active Evening shift)* | Node test runner + `pg-mem` / unit mocks | **25/25 files, 29/29 suites, 166/166 passed, 0 failed, 0 skipped** | `0` |
| Expo TypeScript Check | `npm run typecheck --workspace=apps/dfarm-customer-app` | Static / TypeScript (`tsc --noEmit`) | 0 errors | `0` |
| Complete Expo Jest Suite | `npx jest --runInBand` *(in `apps/dfarm-customer-app`)* | Jest + `node:sqlite` + simulated SQLCipher driver + Node 22 real WebCrypto (`subtle`) | **19/19 suites, 95/95 tests passed, 0 failed** | `0` |
| Collection PWA Regression | `npx vitest run --fileParallelism=false` *(in `apps/dfarm-collection-app`)* | Vitest + jsdom mocks | **11/11 files, 41/41 tests passed, 0 failed** | `0` |
| Expo Web Export | `npx expo export --platform web --output-dir "<scratch>/p57-web-export-final" --clear` | Metro Web production bundler | **39 JS bundles + 20 assets** | `0` |
| Expo Android Hermes Export | `npx expo export --platform android --output-dir "<scratch>/p57-android-export-final" --clear` | Metro Android Hermes bytecode (`1503` modules) | **`4.4 MB` `.hbc` + 28 assets** | `0` |
| Native Android SQLCipher APK Build | `.\gradlew.bat :app:assembleDebug -PreactNativeArchitectures=x86_64 --info` *(pre-backend-only TS edit)* | Gradle 9.4.1 / NDK 27.1 / CMake / SQLCipher + OpenSSL 3.3.2 | Built `app-debug.apk` (`100,832,955` B), `369` tasks | `0` |
| Native Android SQLCipher Runtime | `node <scratch>/verify-android-sqlcipher.mjs` *(pre-backend-only TS edit; app TS unchanged afterward)* | **Real Android `x86_64` Emulator + Real SQLCipher `4.17.0 community` + Android Keystore (`expo-secure-store`)** | **PASS** (migration, key rotation `v1->v2`, cold restarts, fail-closed missing-key) | `0` |
| Web IndexedDB AES-GCM Runtime | `node <scratch>/run-web-p57-playwright.mjs` *(against final `p57-web-export-final`)* | **Real Chromium Browser + Real WebCrypto `AES-256-GCM` + IndexedDB** | **PASS** (hydration, v1->v2 migration, rotation, persistent restart, tamper, missing-key, PWA v4 preserved) | `0` |
| PostgreSQL 17 Migration 072 & Sync | `node <scratch>/verify-pg17-migration-072.mjs` & `verify-pg17-sync-service.mjs` | **Real Disposable PostgreSQL 17.12 (`postgres:17-alpine`)** | **PASS** (79 total migrations, RLS `NOBYPASSRLS`, concurrency `23505`, `MobileOfflineSyncService`) | `0` |

---

## 7. Remaining Limitations & Explicitly Unverified Items

1. **Physical ARM64 Android Device Testing:** All native SQLCipher runtime tests ran on the `x86_64` Android Emulator (`emulator-5554`), NOT on a physical ARM64 handset (`arm64-v8a`). Multi-ABI release AAB/APK build (`arm64-v8a`, `armeabi-v7a`) and physical handset testing remain unverified here.
2. **Remote Staging / Production Database Deployment:** Migration `072_mobile_offline_outbox_idempotency.sql` was verified on local disposable PostgreSQL 17.12 only. Remote `.env` Supabase instances were intentionally not migrated because no isolated remote non-production staging target was verified.
3. **Migration 003 Staff RLS Under `NOBYPASSRLS` Roles:** `users` and `user_center_assignments` do not include `tenant_session_*` (`current_app_org_id()`) policies in `048`; backend database connections validating staff center scope without JWT claims must run under `service_role`/owner (`BYPASSRLS`) unless a future additive policy migration adds session-tenant policies for those two tables.
4. **Web XSS Boundary & Phase 6 Boundaries:** Web `IndexedDBStorageAdapter` cannot defend against same-origin XSS (`isEncryptedAtRest = false`), and all 14 Phase 6 business/PII entities remain disabled across both platforms until separately authorized Phase 6 work.
5. **No Commit / Push / Phase 6 Performed:** Workspace remains uncommitted (`git status --short` clean of unexpected artifacts; zero Phase 6 sensitive business workflows enabled).
