# DFarm Customer Mobile App — SQLite & Local Data Security Report (Prompt 4)

| Control | Actual Implementation / Evidence | Status | Finding ID |
|---|---|---|---|
| **At-rest encryption binary (`app-release.apk` & `app-debug.apk`)** | SQLCipher **statically linked** inside `libexpo-sqlite.so` (`SQLCipher=159` release / `171` debug, `cipher_version=1`, `sqlite3_key=2`, `libcrypto.so` ×4 ABIs) | **`STATICALLY VERIFIED`** (runtime pending) | — |
| **No silent downgrade to plaintext** | `ExpoSqliteDriver` throws `SQLCIPHER_UNAVAILABLE` if `PRAGMA cipher_version` empty | **`SOURCE VERIFIED`** | — |
| **Hardcoded non-sensitive allowlist lock** | `strictNonSensitiveAllowlistEnforced = true` hardcoded across all 4 adapters; **all 14 business/sensitive types blocked** (`P3-POL-001/003`) | **`SECURITY TEST VERIFIED`** (`node:sqlite`) | — |
| **PII/financial regex guard in plaintext notes** | `P3-POL-004` rejected 8/8 (phone, email, Aadhaar, PAN, IFSC, UPI, `₹`, >240 chars) | **`SECURITY TEST VERIFIED`** (`node:sqlite`) | — |
| **Key generation & storage** | 256-bit CSPRNG key (`nativeKeyManager.ts`, zero `Math.random()`) stored in `expo-secure-store` (Android Keystore) | **`SOURCE VERIFIED`** | — |
| **Legacy PWA DB isolation** | Blocks opening `dfarm_collection_local_db` (`SECURITY_LEGACY_PWA_DB_ISOLATION`) | **`SOURCE VERIFIED`** | — |
| **Web IndexedDB encryption** | AES-256-GCM envelopes, non-extractable WebCrypto keys in `crypto_keys` | **`SOURCE VERIFIED`** (browser runtime pending) | — |
| **Android Auto-Backup rules** | `allowBackup="true"` in `app-release.apk`; XML rules exclude `sharedpref/SecureStore` only — **omit `database/` (`ddfarm_customer_offline.db`)**! | **`FAIL` (`SEC-006`, `MEDIUM`)** | **`SEC-006`** / `BUG-P2-030` |
| **SQL identifier interpolation in migration helper** | `nativeSqlcipherMigration.ts:146` uses `` `SELECT count(*) AS cnt FROM ${tbl};` `` (from internal `sqlite_master` only) | **`FAIL` (`SEC-014`, `LOW`)** | **`SEC-014`** |
| **Plaintext Buyer cart in Web `localStorage`** | `buyerCartStore.ts:88,99` (non-sensitive SKUs/prices; not encrypted) | **`INFORMATIONAL / LOW` (`SEC-016`)** | **`SEC-016`** |
| **Real Android DB sandbox / WAL / backup inspection** | No Android device/emulator | **`BLOCKED`** | `BUG-P2-005` |
