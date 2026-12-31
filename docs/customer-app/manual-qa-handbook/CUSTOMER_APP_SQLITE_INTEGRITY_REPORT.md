# DFarm Customer Mobile App — SQLite Database Integrity Report (Prompt 3)

> **Environment**: Isolated disk SQLite (`evidence/prompt3/scratch/qa-p3-synth.sqlite`, **90,112 bytes**, Node 22 `node:sqlite`) running REAL `apps/dfarm-customer-app/src/offline/*` TypeScript classes via `ts-jest` (`p3-sqlite-sync-gorilla.test.ts` — **18/18 PASS**, exit `0`).  
> **Native Android SQLite Status**: **`NOT VERIFIED` on device** (host RAM 7.35 GB < AVD 15.5 GB; 0 USB devices).

## 1. Verified Schema & Integrity Checks (`DATABASE VERIFIED` — Local SQLite)

| Test ID | Check | Result | Exact Evidence |
|---|---|---|---|
| `P3-SQL-001` | Fresh DB init + repeated init idempotency (`ddfarm_customer_offline` DDL) | **`PASS`** | Exact 5 tables: `local_entities`, `offline_conflicts`, `outbox_events`, `schema_migrations`, `sync_metadata` |
| `P3-SQL-002` | `schema_migrations` version & checksum tracking | **`PASS`** | Single row: `version=1`, `checksum='ddfarm-offline-sqlite-v1-001'` |
| `P3-SQL-003` | `PRAGMA foreign_keys = ON` rejects orphan `offline_conflicts` row | **`PASS`** | `fkRejected=true` (`outbox_event_id` FK enforced) |
| `P3-SQL-004` | `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))` rejects `MILK_BUYER` | **`PASS`** (confirms schema gap!) | `buyerCheckRejected=true` — matches `schema.ts:33,59,98,125` |
| `P3-SQL-005` | Exclusive transaction rollback leaves zero partial rows | **`PASS`** | `rolledBack=true` after `SIMULATED_MID_TX_CRASH` |
| `P3-SYNC-001` | `UNIQUE(organization_id, idempotency_key)` + payload hash conflict | **`PASS`** | 12 rows queued atomically; replay `deduplicated=true`; tampered payload threw `IDEMPOTENCY_KEY_REUSE_CONFLICT` |
| `P3-SYNC-003` | Close & reopen disk `.sqlite` preserves all 12 rows + crash recovery | **`PASS`** | `recovered=1` (`SYNCING`→`PENDING`), `pendingAfter=12` |
| `P3-SYNC-007` | Strict actor isolation (`STAFF` vs `CUSTOMER` outbox rows) | **`PASS`** | `staffSynced=8`, `farmerPending=1` |

## 2. Backend Migration `072` Cross-Check (`SOURCE VERIFIED`)
`supabase/migrations/072_mobile_offline_outbox_idempotency.sql` creates 3 tenant-operational tables isolated from kiosk `sync_journal` & legacy PWA `dfarm_collection_local_db` v4:
- `mobile_offline_outbox_receipts` (`uq_mobile_offline_outbox_org_idem`, `request_hash`, RLS `current_app_org_id()` + `service_role`)
- `mobile_offline_entity_versions` (`uq_mobile_offline_entity_key`, optimistic `server_version`, RLS)
- `mobile_offline_sync_cursors` (`uq_mobile_offline_sync_cursor`, RLS)

## 3. Discrepancies & Gaps Found
1. **`MILK_BUYER` Actor Gap** (`P3-SQL-004` / `schema.ts:33,59,98,125` & `072` SQL): Neither local SQLite nor backend `072` allows `actor_type = 'MILK_BUYER'`.
2. **Buyer Cart/Favorites Bypass SQLite**: `buyerCartStore.ts` uses Web `localStorage` only (lost on Android force-stop); `buyerFavoritesStore.ts` is memory-only.
3. **Zero UI Consumers of SQLite Entities**: Only allowlisted non-sensitive drafts pass; `OfflineBusinessOperations` is unwired.
4. **Native `ExpoSqliteDriver` Runtime**: Still requires real Android device/AVD verification (uses `BEGIN IMMEDIATE` / `useNewConnection: true` workaround avoiding unkeyed `Transaction.createAsync`).

## 4. Conclusion
Local SQLite schema integrity, FK/UNIQUE/CHECK constraints, atomic rollback, disk reopen persistence, and actor/org scoping are **reliable and verified** on `node:sqlite`. **Reliability on real Android `expo-sqlite` + SQLCipher remains `NOT VERIFIED` until executed on an Android device/AVD.**
