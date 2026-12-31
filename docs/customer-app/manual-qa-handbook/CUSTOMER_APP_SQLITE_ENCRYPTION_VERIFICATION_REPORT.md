# DFarm Customer Mobile App — SQLite Encryption & Native SQLCipher Verification Report (Prompt 3)

> **Previously Reported Issue Investigated**: `SQLCIPHER_UNAVAILABLE ... PRAGMA cipher_version`  
> **Classification**: **`NOT REPRODUCIBLE IN CURRENT NATIVE APKS — REQUIRES NATIVE BUILD RUNTIME VERIFICATION`** (occurs intentionally in **Expo Go** or older pre-SQLCipher binaries!).

## 1. Binary-Level Proof Inside Compiled APKs (`System.IO.Compression.ZipFile`)

We directly extracted and inspected `lib/arm64-v8a/libexpo-sqlite.so` in **both** compiled Android APKs:

| APK Artifact | Build Date | `libexpo-sqlite.so` Size | `cipher_version` | `SQLCipher` refs | `sqlite3_key` refs | `PRAGMA cipher` refs | `libcrypto.so` ABIs |
|---|---|---:|---:|---:|---:|---:|---|
| **`app-release.apk`** | `2026-12-27` | `1,793,680 B` | **`1`** | **`159`** | **`2`** | **`17`** | All 4 (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) |
| **`app-debug.apk`** | `2026-12-19` | `2,166,368 B` | **`1`** | **`171`** | **`2`** | **`17`** | All 4 (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) |

- **`android/gradle.properties:79`**: `expo.sqlite.useSQLCipher=true` (`SOURCE VERIFIED`).
- **`app.json:34-39`**: `["expo-sqlite", { "useSQLCipher": true }]` (`SOURCE VERIFIED`).
- **Separate `libsqlcipher.so` count**: `0` — SQLCipher is **statically linked** inside `libexpo-sqlite.so`, paired with bundled `libcrypto.so` across all 4 ABIs!
- **Bonus Binary Proof — ONNX Models**: `TOTAL .onnx entries in APK: 0` in both APKs; largest non-`.so`/`.dex` entries are only `assets/index.android.bundle` (`4.34 MB`) and `res/oa.mp4` (`3.22 MB` splash video). Confirms server-side face inference.

## 2. Exact `PRAGMA cipher_version` Check Evaluation (`SQLiteStorageAdapter.native.ts:238-246`)
- `ExpoSqliteDriver` runs `PRAGMA key = "x'...'";` → `PRAGMA cipher_version;` → throws `SQLCIPHER_UNAVAILABLE: PRAGMA cipher_version returned empty` if empty, then `PRAGMA foreign_keys = ON;`.
- Uses `{ useNewConnection: true }` and manual `BEGIN IMMEDIATE`/`COMMIT`/`ROLLBACK` mutex to avoid `Transaction.createAsync` opening an unkeyed handle.
- `useOfflineSyncCoordinator.ts:51-58` gives a clear diagnostic distinguishing **Expo Go** (which omits SQLCipher) from an outdated native build.
- **No silent downgrade** occurs: if SQLCipher fails, DB initialization fails closed and refuses unencrypted persistence.

## 3. Remaining Encryption Gaps / Risks
1. **Runtime Verification Pending**: Executing `PRAGMA cipher_version;` live on an Android device/emulator + inspecting raw `.db` header bytes (`!= "SQLite format 3\0"`) remains **`NOT VERIFIED`**.
2. **Android Auto-Backup Exclusion Gap (`BUG-P2-030`, `SUSPECTED`)**: `secure_store_backup_rules.xml` & `secure_store_data_extraction_rules.xml` exclude `sharedpref/SecureStore` only — NOT `domain="database"` (`ddfarm_customer_offline.db`). Restoring an encrypted DB without its Keystore key could break startup until cleared.
3. **Zero Secrets Logged**: No keys, passphrases, or key slots printed in any QA report.
