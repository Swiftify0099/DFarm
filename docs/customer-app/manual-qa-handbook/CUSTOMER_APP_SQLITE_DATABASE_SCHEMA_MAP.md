# DFarm Customer Mobile App — SQLite & Local Storage Schema Map

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, workspace `apps/dfarm-customer-app`.  
> **Runtime Disclaimer**: `adb devices -l` reported **0 attached Android devices/emulators**. No real device SQLCipher binary or Android Keystore runtime was inspected. All schema definitions below are **`SOURCE VERIFIED`** / **`SQLITE SCHEMA VERIFIED` (source DDL)**; runtime execution on Android is **`NOT VERIFIED`**.

---

## 1. Local Database Engines & Isolation Summary

| Platform / Context | Engine / Adapter | Database Name | Schema / Store Version | At-Rest Encryption | Hardcoded Allowlist Lock | Evidence Status |
|---|---|---|---|---|---|---|
| **Android / iOS Native** | `expo-sqlite` (`~58.0.17`) via `SQLiteStorageAdapter.native.ts` (`ExpoSqliteDriver`) | `ddfarm_customer_offline.db` (`OFFLINE_SQLITE_DB_NAME`) | `OFFLINE_SCHEMA_VERSION = 1` | SQLCipher (`expo.sqlite.useSQLCipher=true` in `app.json` & `android/gradle.properties`); `PRAGMA key = "x'...'"` | `strictNonSensitiveAllowlistEnforced = true` (`SQLiteStorageAdapter.native.ts:336`) | `SOURCE VERIFIED`; Android binary **`NOT VERIFIED`** |
| **Expo Web / Browser** | IndexedDB via `IndexedDBStorageAdapter.web.ts` | `ddfarm_customer_offline_v1` (`OFFLINE_INDEXEDDB_NAME`) | `INDEXEDDB_STORAGE_VERSION = 2` (SQL logical schema `v1`) | WebCrypto AES-256-GCM payload envelopes (`webCryptoManager.ts`), non-extractable keys in `crypto_keys` store | `strictNonSensitiveAllowlistEnforced = true` (`IndexedDBStorageAdapter.web.ts:229`) | `SOURCE VERIFIED`; browser runtime **`NOT VERIFIED`** |
| **SSR / Headless Tests** | `InMemoryStorageAdapter.ts` | `ddfarm_customer_offline_memory_fallback` | `OFFLINE_SCHEMA_VERSION = 1` (mocked) | **None** (`isEncryptedAtRest = false`) | `strictNonSensitiveAllowlistEnforced = true` (`InMemoryStorageAdapter.ts:54`) | `SOURCE VERIFIED` |
| **Legacy PWA Isolation Guard** | Blocked in `IndexedDBStorageAdapter.web.ts:145-154` | `dfarm_collection_local_db` (v4 — Collection PWA) | N/A (forbidden) | N/A | Throws `SECURITY_LEGACY_PWA_DB_ISOLATION` if opened | `SOURCE VERIFIED` |

> **Critical Expo Go Constraint** (`SOURCE VERIFIED`): Expo Go does **not** ship SQLCipher. Opening `SQLiteStorageAdapter.native.ts` inside Expo Go fails closed with `SQLCIPHER_UNAVAILABLE`. A custom dev client or release build (`npx expo run:android`) is mandatory for native offline storage.

---

## 2. Exact SQLite Schema (`OFFLINE_SQLITE_MIGRATIONS`, Version 1)

Source: `apps/dfarm-customer-app/src/offline/schema.ts` (L1–146).  
Migration record: `version = 1`, `name = '001_initial_offline_entities_outbox_sync_conflicts'`, `checksum = 'ddfarm-offline-sqlite-v1-001'`.

### 2.1 Table: `schema_migrations`
Tracks applied additive local schema migrations.

| Column | Type | Null | Default | Constraint | Purpose |
|---|---|---|---|---|---|
| `version` | `INTEGER` | NO | — | `PRIMARY KEY` | Monotonic schema version |
| `name` | `TEXT` | NO | — | — | Migration identifier |
| `checksum` | `TEXT` | NO | — | — | Tamper / drift detection checksum |
| `applied_at` | `TEXT` | NO | — | — | ISO-8601 application timestamp |

Evidence: `SQLITE SCHEMA VERIFIED` (`src/offline/schema.ts:19-24`).

### 2.2 Table: `local_entities`
Stores locally cached or dirty draft/entity records partitioned strictly by organization and actor.

| Column | Type | Null | Default | Constraint / CHECK | Purpose |
|---|---|---|---|---|---|
| `entity_type` | `TEXT` | NO | — | Part of PK | Entity classification (currently locked to 6 plaintext-safe types) |
| `entity_id` | `TEXT` | NO | — | Part of PK | Local or server record ID |
| `organization_id` | `TEXT` | NO | — | Part of PK | Tenant organization isolation key |
| `dairy_id` | `TEXT` | YES | `NULL` | — | Dairy scope (must match `organization_id` in context validation) |
| `center_id` | `TEXT` | YES | `NULL` | — | Collection center scope |
| `actor_type` | `TEXT` | NO | — | Part of PK, `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))` | Actor portal isolation (note: **no `MILK_BUYER` enum**) |
| `actor_id` | `TEXT` | NO | — | Part of PK | Authenticated actor ID |
| `device_id` | `TEXT` | NO | — | — | Installation/device binding |
| `data_json` | `TEXT` | NO | — | — | Canonical JSON payload (validated by `security.ts`) |
| `local_version` | `INTEGER` | NO | `1` | — | Local optimistic mutation counter |
| `server_version` | `INTEGER` | YES | `NULL` | — | Last server-confirmed entity version |
| `sync_status` | `TEXT` | NO | — | `CHECK (sync_status IN ('CLEAN', 'DIRTY_LOCAL', 'CONFLICT', 'QUARANTINED'))` | Synchronization state |
| `is_deleted` | `INTEGER` | NO | `0` | `CHECK (is_deleted IN (0, 1))` | Soft-delete tombstone |
| `created_at` | `TEXT` | NO | — | — | ISO-8601 creation timestamp |
| `updated_at` | `TEXT` | NO | — | — | ISO-8601 update timestamp |
| `last_synced_at` | `TEXT` | YES | `NULL` | — | Last confirmed server sync time |

- **Primary Key**: `(organization_id, actor_type, actor_id, entity_type, entity_id)`
- **Indexes**: `idx_local_entities_scope_type` on `(organization_id, actor_type, actor_id, entity_type, is_deleted, updated_at)`
- **Evidence**: `SQLITE SCHEMA VERIFIED` (`src/offline/schema.ts:26-46`).

### 2.3 Table: `outbox_events`
Transactional durable mutation queue for FIFO-per-aggregate, idempotent synchronization.

| Column | Type | Null | Default | Constraint / CHECK | Purpose |
|---|---|---|---|---|---|
| `id` | `TEXT` | NO | — | `PRIMARY KEY` | UUID v4 event ID |
| `idempotency_key` | `TEXT` | NO | — | `UNIQUE (organization_id, idempotency_key)` | Server-side deduplication key |
| `aggregate_type` | `TEXT` | NO | — | Part of UNIQUE sequence key | Entity/aggregate class |
| `aggregate_id` | `TEXT` | NO | — | Part of UNIQUE sequence key | Target record ID |
| `sequence_number` | `INTEGER` | NO | — | `CHECK (sequence_number >= 1)`, UNIQUE w/ scope+agg | Guarantees FIFO ordering per aggregate |
| `operation_type` | `TEXT` | NO | — | `CHECK (operation_type IN ('CREATE', 'UPDATE', 'UPSERT', 'DELETE'))` | Mutation verb |
| `payload_json` | `TEXT` | NO | — | — | Serialized event payload |
| `expected_server_version` | `INTEGER` | YES | `NULL` | — | Optimistic concurrency token |
| `actor_type` | `TEXT` | NO | — | `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))` | Actor isolation |
| `actor_id` | `TEXT` | NO | — | — | Originating user/customer |
| `organization_id` | `TEXT` | NO | — | — | Tenant org ID |
| `dairy_id` | `TEXT` | YES | `NULL` | — | Dairy ID |
| `center_id` | `TEXT` | YES | `NULL` | — | Center ID |
| `device_id` | `TEXT` | NO | — | — | Originating device |
| `status` | `TEXT` | NO | — | `CHECK (status IN ('PENDING', 'SYNCING', 'SYNCED', 'CONFLICT', 'REJECTED_AUTH', 'REJECTED_VALIDATION', 'QUARANTINED'))` | Queue lifecycle state |
| `attempt_count` | `INTEGER` | NO | `0` | `CHECK (attempt_count >= 0)` | Retry attempts executed |
| `created_at` | `TEXT` | NO | — | — | Creation timestamp |
| `last_attempt_at` | `TEXT` | YES | `NULL` | — | Most recent dispatch attempt |
| `next_retry_at` | `TEXT` | YES | `NULL` | — | Backoff eligibility timestamp |
| `last_error_code` | `TEXT` | YES | `NULL` | — | Last categorized error code |
| `last_error_category` | `TEXT` | NO | `'NONE'` | — | Error bucket (`NONE`, `TIMEOUT`, etc.) |
| `last_error_message` | `TEXT` | YES | `NULL` | — | Redacted error text (max 500 chars via `sanitizeErrorMessageForLog`) |
| `server_record_id` | `TEXT` | YES | `NULL` | — | Server-assigned ID on ack |
| `server_version` | `INTEGER` | YES | `NULL` | — | Server version returned on ack |
| `conflict_json` | `TEXT` | YES | `NULL` | — | Serialized server conflict snapshot |
| `acknowledged_at` | `TEXT` | YES | `NULL` | — | Server ack timestamp |
| `retention_until` | `TEXT` | YES | `NULL` | — | Purge eligibility (`acknowledged_at + 7 days` via `DEFAULT_SYNCED_RETENTION_MS`) |
| `updated_at` | `TEXT` | NO | — | — | Last row mutation timestamp |

- **Unique Constraints**:
  1. `UNIQUE (organization_id, idempotency_key)`
  2. `UNIQUE (organization_id, actor_type, actor_id, aggregate_type, aggregate_id, sequence_number)`
- **Indexes**:
  1. `idx_outbox_pending_lookup` on `(organization_id, actor_type, actor_id, status, next_retry_at, created_at)`
  2. `idx_outbox_aggregate_order` on `(organization_id, aggregate_type, aggregate_id, sequence_number)`
  3. `idx_outbox_idempotency` on `(organization_id, idempotency_key)`
  4. `idx_outbox_retention` on `(status, retention_until)`
- **Evidence**: `SQLITE SCHEMA VERIFIED` (`src/offline/schema.ts:48-90`), `OutboxRepository.ts:44`.

### 2.4 Table: `sync_metadata`
Tracks sync cursors, last attempt/success timestamps, and device sync status per actor/device/resource.

| Column | Type | Null | Default | Constraint / CHECK | Purpose |
|---|---|---|---|---|---|
| `scope_key` | `TEXT` | NO | — | `PRIMARY KEY` | `${orgId}:${actorType}:${actorId}:${deviceId}:${resource}` |
| `organization_id` | `TEXT` | NO | — | Part of UNIQUE | Tenant org ID |
| `actor_type` | `TEXT` | NO | — | `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))`, UNIQUE | Actor type |
| `actor_id` | `TEXT` | NO | — | Part of UNIQUE | Actor ID |
| `device_id` | `TEXT` | NO | — | Part of UNIQUE | Device ID |
| `resource` | `TEXT` | NO | — | Part of UNIQUE | Synced resource key |
| `cursor` | `TEXT` | YES | `NULL` | — | Server delta cursor |
| `server_version` | `TEXT` | YES | `NULL` | — | Last server sync version |
| `last_attempt_at` | `TEXT` | YES | `NULL` | — | Last sync attempt time |
| `last_success_at` | `TEXT` | YES | `NULL` | — | Last completed sync time |
| `device_sync_status` | `TEXT` | NO | — | `CHECK (device_sync_status IN ('IDLE', 'SYNCING', 'OFFLINE', 'PAUSED_AUTH', 'BACKOFF', 'ERROR'))` | Coordinator state |
| `last_connectivity_state` | `TEXT` | YES | `NULL` | — | Last observed network state |
| `last_error_code` | `TEXT` | YES | `NULL` | — | Last error code |
| `last_error_message` | `TEXT` | YES | `NULL` | — | Redacted error message |
| `updated_at` | `TEXT` | NO | — | — | Last updated timestamp |

- **Unique Constraint**: `UNIQUE (organization_id, actor_type, actor_id, device_id, resource)`
- **Index**: `idx_sync_metadata_scope` on `(organization_id, actor_type, actor_id, device_id)`
- **Evidence**: `SQLITE SCHEMA VERIFIED` (`src/offline/schema.ts:92-112`).

### 2.5 Table: `offline_conflicts`
Stores reviewable conflict snapshots so sensitive records can never be silently overwritten via blind last-write-wins (LWW).

| Column | Type | Null | Default | Constraint / CHECK / FK | Purpose |
|---|---|---|---|---|---|
| `id` | `TEXT` | NO | — | `PRIMARY KEY` | Conflict ID |
| `outbox_event_id` | `TEXT` | NO | — | `FOREIGN KEY REFERENCES outbox_events(id) ON DELETE CASCADE` | Linked outbox event |
| `entity_type` | `TEXT` | NO | — | — | Conflicted entity type |
| `entity_id` | `TEXT` | NO | — | — | Conflicted record ID |
| `organization_id` | `TEXT` | NO | — | — | Tenant org ID |
| `dairy_id` | `TEXT` | YES | `NULL` | — | Dairy ID |
| `center_id` | `TEXT` | YES | `NULL` | — | Center ID |
| `actor_type` | `TEXT` | NO | — | `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))` | Actor type |
| `actor_id` | `TEXT` | NO | — | — | Actor ID |
| `device_id` | `TEXT` | NO | — | — | Device ID |
| `conflict_type` | `TEXT` | NO | — | — | E.g. `STALE_VERSION`, `CONCURRENT_DEVICE_UPDATE`, `SERVER_DELETED`, `REJECTED_AUTH`, `RATE_OR_MEASUREMENT_CHANGED` |
| `resolution_state` | `TEXT` | NO | — | `CHECK (resolution_state IN ('OPEN', 'KEEP_LOCAL_RETRY', 'ACCEPT_SERVER', 'REQUIRES_REVIEW', 'RESOLVED'))` | Review workflow state |
| `is_sensitive_business_record` | `INTEGER` | NO | — | `CHECK (is_sensitive_business_record IN (0, 1))` | Blocks blind LWW when `1` (`FORBIDDEN_AUTO_LWW_OVERRIDE`) |
| `local_snapshot_json` | `TEXT` | NO | — | — | Local attempted data snapshot |
| `server_snapshot_json` | `TEXT` | YES | `NULL` | — | Server authoritative snapshot |
| `local_version` | `INTEGER` | NO | — | — | Local version at conflict |
| `server_version` | `INTEGER` | YES | `NULL` | — | Server version at conflict |
| `details_json` | `TEXT` | YES | `NULL` | — | Structured reason metadata |
| `created_at` | `TEXT` | NO | — | — | Created timestamp |
| `resolved_at` | `TEXT` | YES | `NULL` | — | Resolution timestamp |
| `resolved_by` | `TEXT` | YES | `NULL` | — | Actor/user who resolved |

- **Index**: `idx_offline_conflicts_scope` on `(organization_id, actor_type, actor_id, resolution_state, created_at)`
- **Evidence**: `SQLITE SCHEMA VERIFIED` (`src/offline/schema.ts:114-142`).

---

## 3. Web IndexedDB Schema (`ddfarm_customer_offline_v1`, Version 2)

Source: `apps/dfarm-customer-app/src/offline/adapters/IndexedDBStorageAdapter.web.ts` (L24–89, L154–210, L552).

| Object Store | `keyPath` | Indexes | Encryption Note |
|---|---|---|---|
| `schema_migrations` | `version` | — | Logical schema tracking |
| `local_entities` | `_pk` | `scope_type` | Payload migrated v1→v2 into AES-256-GCM `encryptedPayload` (`WebEncryptedEnvelope`) |
| `outbox_events` | `id` | `org_idempotency` (unique), `scope_status` | `payloadJson` / `conflictJson` / `lastErrorMessage` encrypted in `encryptedPayload` |
| `sync_metadata` | `scopeKey` | — | Metadata |
| `offline_conflicts` | `id` | `scope_state` | Conflict snapshots |
| `crypto_keys` | `id` (`__meta__`, `key_vN`) | — | Non-extractable WebCrypto `CryptoKey` entries (`AES-GCM`, 256-bit, 12-byte IV, AAD-bound) |

- Separate Web Auth Keystore: `secure-storage.ts` uses IndexedDB `ddfarm_web_keystore_v1` for encrypted session tokens + persistent device credentials, keeping only `ddfarm_preferred_locale` in plaintext `localStorage`.
- Evidence: `SOURCE VERIFIED`; live browser IndexedDB runtime **`NOT VERIFIED`**.

---

## 4. SQLCipher Key Management, Migration & Key Rotation

Sources: `src/offline/nativeKeyManager.ts`, `src/offline/nativeSqlcipherMigration.ts` (L1–709), `src/offline/webCryptoManager.ts`.

### 4.1 Native Key Generation & Storage
- 256-bit (64-char hex) raw key validated by `assertValidHex256Key()` (`nativeKeyManager.ts:19-40`).
- Persisted in `expo-secure-store` (Android Keystore-backed) under versioned slots + `__meta__` JSON (`activeVersion`).
- Corrupted metadata fails closed (`OFFLINE_DB_KEY_METADATA_CORRUPTED`).

### 4.2 Plaintext-to-SQLCipher Migration & Key Rotation Safety
`nativeSqlcipherMigration.ts` (L601–709) implements staged re-encryption:
1. Open source DB with current verified key; run `PRAGMA wal_checkpoint(TRUNCATE);`; capture `beforeSnapshot` (inventory + `userVersion`).
2. Delete sidecars, copy DB to backup (`rotBak`).
3. `ATTACH DATABASE '<rotTmp>' AS rotated KEY "x'<newKey>'";` → `SELECT sqlcipher_export('rotated');` → preserve `user_version` → `DETACH`.
4. Verify `rotTmp` header is **not** plaintext SQLite magic header (`SQLITE_PLAINTEXT_HEADER_HEX`), verify full decryption + snapshot parity (`assertSnapshotsMatch`), and **confirm old key cannot decrypt `rotTmp`** (`ROTATION_KEY_ISOLATION_FAILED`).
5. Swap `rotTmp` → active DB, re-verify `finalSnapshot`, commit active key version, delete `rotBak`.
6. Any failure rolls back active DB from `rotBak` and calls `keyManager.rollbackPendingTransition(currentVersion)`.

### 4.3 Android Auto-Backup Interaction (`SOURCE VERIFIED` — Security Review Flag)
- `android/app/src/main/AndroidManifest.xml:23` sets `android:allowBackup="true"` with:
  - `android:fullBackupContent="@xml/secure_store_backup_rules"`
  - `android:dataExtractionRules="@xml/secure_store_data_extraction_rules"`
- Actual XML rules in `node_modules/expo-secure-store/android/src/main/res/xml/*.xml` exclude **only** `<exclude domain="sharedpref" path="SecureStore"/>`.
- They do **not** explicitly exclude `domain="database"` (`ddfarm_customer_offline.db`). While an encrypted SQLCipher file cannot be decrypted without its Keystore-excluded key, restoring a stale ciphertext DB onto a reinstalled device will trigger key mismatch / unreadable DB recovery failures. Flagged for **Prompt 4 Security Audit**.

---

## 5. Gap & Testability Notes (SQLite vs Runtime)

| Check | Status | Evidence |
|---|---|---|
| Additive migrations v1 (`schema.ts`) | `AUTOMATED TEST VERIFIED` (Node 22 `node:sqlite` only) | `src/test/phase5-sqlite-storage-and-outbox.test.ts` |
| Disk close/reopen persistence | `AUTOMATED TEST VERIFIED` (`NodeSqliteDriver` only) | `src/test/d4-offline-policy-and-sync.test.ts` |
| SQLCipher migration & key rotation state machine | `AUTOMATED TEST VERIFIED` (**simulated** XOR `SQLCIPHER_SIM_V4:` harness — NOT real SQLCipher) | `src/test/phase5-7-encryption-and-rotation.test.ts` |
| Real `expo-sqlite` + SQLCipher native binary on Android | **`NOT VERIFIED`** | Zero imports of `SQLiteStorageAdapter.native.ts` in `src/test/` |
| Real `expo-secure-store` Keystore survival across app updates | **`NOT VERIFIED`** | Requires Android device/emulator test in Prompt 2/3 |
| Schema support for `MILK_BUYER` actor type | **GAP** — `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))` omits `MILK_BUYER` | `src/offline/schema.ts:33,57,96,121` |
| Business entity storage (collections, balances, profiles) | **BLOCKED AT RUNTIME** by hardcoded `strictNonSensitiveAllowlistEnforced = true` | `SQLiteStorageAdapter.native.ts:336`, `IndexedDBStorageAdapter.web.ts:229`, `InMemoryStorageAdapter.ts:54` |
| Local `buyerCartStore.ts` persistence on Android/iOS | **GAP** — uses `window.localStorage` (Web-only); in-memory on native | `src/features/buyer/buyerCartStore.ts` |
| Local `buyerFavoritesStore.ts` persistence | **GAP** — purely in-memory on all platforms, no SQLite/backend table | `src/features/buyer/buyerFavoritesStore.ts` |

---

## 6. Related Permanent Functionality IDs
`CM-OFFLINE-001` (SQLite/SQLCipher init), `CM-OFFLINE-002` (schema v1 migrations), `CM-OFFLINE-003` (local entity allowlist policy), `CM-OFFLINE-004` (transactional outbox enqueue), `CM-OFFLINE-005` (conflict repository & LWW block), `CM-OFFLINE-006` (sync metadata cursors), `CM-OFFLINE-007` (key rotation & plaintext-to-SQLCipher migration), `CM-OFFLINE-008` (Web IndexedDB v2 isolation & AES-GCM), `CM-PROFILE-006` (diagnostics ping / local storage inspection).
