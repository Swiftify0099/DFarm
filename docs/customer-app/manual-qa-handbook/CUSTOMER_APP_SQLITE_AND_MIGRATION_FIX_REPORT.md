# DFarm Customer Mobile App — SQLite & Migration Fix Report (Prompt 5)

## 1. Current Architecture Verified (No Unnecessary Schema Rewrites)
- **Native Database**: `ddfarm_customer_offline.db` (`expo-sqlite ~58.0.17`, `useSQLCipher: true` in `app.json`).
- **Web Database**: `ddfarm_customer_offline_v1` (IndexedDB v2, AES-256-GCM; isolated from legacy PWA `dfarm_collection_local_db`).
- **Binary SQLCipher Verification (from Prompt 3)**: `libexpo-sqlite.so` statically links SQLCipher (`159` symbols in release / `171` in debug, `cipher_version`, `sqlite3_key`, `libcrypto.so` across all 4 ABIs). **No fake `SQLCIPHER_UNAVAILABLE` downgrade exists in release binaries.**
- **Existing Migrations**: Zero released SQLite or PostgreSQL migrations were deleted, altered, or rewritten. Backward compatibility is 100% preserved.

## 2. Prompt 5 Fixes Applied
| ID | File Changed | Fix | Verification |
|---|---|---|---|
| **`BUG-P3-001`** | `apps/dfarm-customer-app/src/offline/OfflineBusinessOperations.ts` | Added `Number.isFinite` & non-negative validation for `fatPercentage` (and non-null `snfPercentage` & `degreeValue`) before `.toFixed()` formatting, eliminating uncaught `TypeError` crashes on malformed provisional milk collection input. | `prompt5-remediation-regressions.test.ts` (`OFFLINE_INVALID_COLLECTION_FAT`, `_SNF`, `_DEGREE`) |
| **`SEC-006` / `BUG-P2-030`** | `android/app/src/main/res/xml/dfarm_backup_rules.xml`, `dfarm_data_extraction_rules.xml`, `AndroidManifest.xml` | Added custom Android backup & device-transfer XML rules excluding **both** `sharedpref/SecureStore` and `domain="database"` (`ddfarm_customer_offline.db`, `-wal`, `-shm`) so encrypted SQLite vaults cannot be restored onto another device without keys. | `prompt5-remediation-regressions.test.ts` *(Native APK rebuild + Android restore test still pending)* |

## 3. Open / Blocked SQLite Items
- **Real Android `expo-sqlite` + SQLCipher open/upgrade/restart**: **`BLOCKED`** (`BUG-P2-005` — 0 USB devices, `15.5 GB` AVD > `7.35 GB` host RAM).
- **`SEC-014` (`LOW`)**: Internal `${tbl}` SQL interpolation in `nativeSqlcipherMigration.ts:146` reads strictly internal `sqlite_master` names (zero user input) — deferred as low-risk hygiene.
- **Allowlist Lock (`CM-OFFLINE-009`)**: `strictNonSensitiveAllowlistEnforced = true` preserved intentionally pending product approval to enable offline business writes on UI.
