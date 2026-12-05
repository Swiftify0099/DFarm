# DFarm Collection PWA — IndexedDB Data Preservation & Schema Migration Report

**Branch:** `feat/pwa-safe-auto-update-indexeddb-protection`  
**Primary Database:** `dfarm_collection_local_db` (Current Schema Version: **v4**)  
**Keystore Database:** `dfarm_biometric_keystore_v1` (Schema Version: **v1**)  

---

## 1. Audited IndexedDB Databases & Object Stores

### A. `dfarm_collection_local_db` (`src/services/local-storage.ts`)
Managed through `LocalCollectionDB` with strict durability (`{ durability: 'strict' }` on `readwrite` transactions when supported by Chromium):

| Store Name | Introduced In | KeyPath | Preserved Indexes | Purpose |
| :--- | :---: | :--- | :--- | :--- |
| `offline_queue` | v1 (+v4 idx) | `eventId` | `clientIntakeUuid`, `status`, `timestamp`, `syncQueueStatus` (v4) | Pending & retryable offline milk intake sync records |
| `completed_transactions` | v1 (+v4 idx) | `id` | `timestamp`, `syncStatus`, `customerId`, `sessionId`, `clientIntakeUuid`, `dairyId` (v4) | Locally persisted collection & receipt records |
| `active_session` | v1 | `id` | — | Active collection shift/session state |
| `customers_cache` | v1 | `id` | `customerCode`, `rfidCardUid`, `dairyId` | Cached dairy farmer/customer directory & RFID mappings |
| `rate_charts_cache` | v1 | `id` | `milkCategory`, `dairyId` | Offline Cow/Buffalo rate charts |
| `sync_metadata` | v1 | `key` | — | Sync engine cursors & checkpoints |
| `face_templates_encrypted` | v2 | `id` | `dairyId`, `customerId` | AES-GCM-256 encrypted offline facial biometric embeddings |
| `pending_customer_registrations` | v2 (+v4 idx) | `provisionalClientUuid` | `dairyId`, `reconciliationStatus`, `createdAt` (v4) | Provisional customer registrations awaiting reconciliation |
| `directory_sync_meta` | v2 | `key` | — | Incremental customer/directory sync watermarks |
| `dairy_debit_cards_cache` | v3 | `cardUid` | `dairyId` | RFID / debit card authorization cache |
| `dairy_sales_rates_cache` | v3 | `id` | `dairyId` | Dairy milk & product sales rate configuration |
| `snf_formula_cache` | v3 | `key` | — | Cached SNF calculation formula config |
| `dairy_sales_queue` | v3 | `idempotencyKey` | `dairyId`, `status` | Offline dairy sales queue |
| `schema_migrations` | v4 | `version` | — | Additive audit ledger of successfully committed schema migrations |

### B. `dfarm_biometric_keystore_v1` (`src/services/biometric-keystore.ts`)
- Store: `device_keys` (`keyPath: 'id'`) storing the non-extractable device-bound WebCrypto `AES-GCM-256` `CryptoKey` (`active_biometric_aes_gcm_key_v1`) used to decrypt `face_templates_encrypted` and offline sensitive fields.
- Never deleted, never exported, never downgraded during PWA updates.

---

## 2. Additive Versioned Migration Architecture

### Declarative Incremental Pipeline (`CORE_INDEXEDDB_MIGRATIONS`)
- Implemented `ensureStoreAndIndexes(db, tx, storeName, options, indexes)` which checks `db.objectStoreNames.contains(storeName)` and `store.indexNames.contains(idx.name)` before creation—making every step additive and non-destructive.
- Upgrades execute inside IndexedDB's native atomic `onupgradeneeded` `versionchange` transaction only for versions `step.version > oldVersion && step.version <= this.targetVersion`.
- **v3 -> v4 Additive Upgrade** creates the `schema_migrations` audit store and adds non-destructive secondary indexes (`offline_queue.syncQueueStatus`, `completed_transactions.dairyId`, `pending_customer_registrations.createdAt`) while leaving all v1–v3 stores and rows intact.
- Ledger rows in `schema_migrations` (`version`, `name`, `appliedAt`, `status: 'APPLIED'`, `appVersion`, `buildVersion`, `storesCount`) are written inside the same `versionchange` transaction so an aborted upgrade leaves **zero** phantom migration records.

---

## 3. Data Safety, Atomicity & Multi-Tab Upgrade Guarantees

1. **Zero Automatic `deleteDatabase()` or Store Clearing**:
   - Audited all source files under `apps/dfarm-collection-app/src`. `indexedDB.deleteDatabase` exists ONLY behind the explicit manual Settings button (`SettingsView.tsx:128` `handleResetLocalDatabase`) and in unit test mocks. No startup path, SW activation, update handler, or migration catch block ever deletes databases or clears stores.
   - `clearAllStoresForTesting` exists only as a testing helper on `LocalCollectionDB` and is never called in application runtime.
2. **Atomic Rollback on Migration Error**:
   - If any migration `step.up(db, tx)` throws inside `onupgradeneeded`, `localDB.init()` catches the error, explicitly invokes `tx.abort()`, marks `migrationStatus.state = 'FAILED'`, records `lastError`, and preserves all pre-existing stores/data without calling `deleteDatabase`.
   - Failed migrations do NOT write to `schema_migrations` or claim `READY`.
3. **Version Mismatch Protection (`VersionError`)**:
   - If older code attempts to open a higher-version IndexedDB (`VersionError`), `LocalCollectionDB` refuses to delete the DB, sets state to `VERSION_MISMATCH`, preserves all local records, and calls `pwaService.checkForUpdates(true)`.
4. **Cross-Tab Blocked Upgrade Coordination (`onblocked` & `onversionchange`)**:
   - Both `local-storage.ts` and `biometric-keystore.ts` attach `db.onversionchange` handlers to cleanly close idle handles when another tab upgrades.
   - On `request.onblocked`, `local-storage.ts` sets `blockedByOtherTab = true` (`state: 'BLOCKED'`), broadcasts `{ type: 'IDB_CLOSE_FOR_UPGRADE', dbName }` over `BroadcastChannel('dfarm_idb_coordination_v1')` (tabs close their DB handle only when `activeWriteTxCount === 0`), and enforces a `4500ms` timeout if another tab cannot release in time.
5. **Write Transaction Protection Against Mid-Commit Reloads**:
   - Every `readwrite` transaction in `LocalCollectionDB.getTransaction()` and `BiometricKeystore.getOrCreateDeviceKey()` registers a critical operation (`idb-tx-*` / `idb-keystore-write-*` released on `complete`/`error`/`abort`) and migrations register `idb-migration-*` so `pwaService` never reloads mid-write.
6. **Cache Separation**:
   - IndexedDB databases are completely independent from Cache Storage; SW `activate` only removes old `dfarm-shell-*` and `dfarm-runtime-*` caches while preserving `dfarm-wasm-models-v1`, foreign caches, and all IndexedDB stores.
