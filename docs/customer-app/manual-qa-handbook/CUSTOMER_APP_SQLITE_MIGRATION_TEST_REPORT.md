# DFarm Customer Mobile App — SQLite Migration Test Report (Prompt 3)

> **Scope**: Local SQLite `OFFLINE_SQLITE_MIGRATIONS` (`schema.ts`), Web IndexedDB v1→v2 (`IndexedDBStorageAdapter.web.ts`), native SQLCipher plaintext→encrypted migration (`nativeSqlcipherMigration.ts`), and backend SQL migration `072`.

| Migration Layer | Current Version | Tested How? | Result | Evidence |
|---|---:|---|---|---|
| Local SQLite DDL (`OFFLINE_SQLITE_MIGRATIONS`) | **`v1`** (`ddfarm-offline-sqlite-v1-001`) | Fresh init + repeated init + disk reopen (`node:sqlite`) | **`PASS`** (`DATABASE VERIFIED` local) | `P3-SQL-001`, `P3-SQL-002`, `P3-SYNC-003` |
| Older SQLite `v0`/`v1→v2` upgrade | N/A (only `v1` exists) | No `v2` migration exists yet in `schema.ts` | **`NOT APPLICABLE`** | `src/offline/schema.ts` |
| Native plaintext → SQLCipher migration + key rotation | Key slots `v1..vN` | `phase5-7-encryption-and-rotation.test.ts` (9/9 PASS — **simulated XOR harness `SQLCIPHER_SIM_V4:`**) | **`PASS` (simulated)** / **`NOT VERIFIED` (real Android)** | Prompt 2 `jest-results.json` |
| Web IndexedDB `v1 → v2` envelope migration | **`v2`** (6 stores incl. `crypto_keys`) | Code inspection only (`IndexedDBStorageAdapter.web.ts:552`) | **`NOT VERIFIED` (needs browser)** | Prompt 1/2 audit |
| Backend SQL migration `072` | `072` (of 85 files; 84 active, 1 quarantined `031_remove_*`) | Tested inside `pg-mem` backend suites | See `backend-pgmem-summary.json` | `supabase/migrations/072_*.sql` |

## Key Findings
- Interrupted migration / key-rotation rollback safety is properly coded in `nativeSqlcipherMigration.ts:601-709` (`rotBak` backup + `rotTmp` header & old-key isolation check before atomic swap + rollback on failure).
- Interrupted real-OS crash during `moveDbFile` on Android flash storage remains **`NOT VERIFIED`**.
- **Important Note**: Any future addition of `MILK_BUYER` to `CHECK (actor_type ...)` will require a proper additive `v2` SQLite table-rebuild migration preserving existing rows.
