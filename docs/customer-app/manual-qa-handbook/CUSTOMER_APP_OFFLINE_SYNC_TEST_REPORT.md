# DFarm Customer Mobile App — Offline Sync Test Report (Prompt 3)

> **Evidence Split**:
> - **Client SQLite + `SyncCoordinator` Engine**: **`DATABASE VERIFIED` (local disk `node:sqlite`)** — `p3-sqlite-sync-gorilla.test.ts` (**18/18 PASS**, `qa-p3-synth.sqlite` `90,112 B`) + Prompt 2 Jest `phase5-sqlite` (8/8), `phase5-sync` (6/6), `d4-offline` (3/3).
> - **Backend `/api/v1/sync/outbox/batch` (`pg-mem` + Express)**: **`API VERIFIED` & `DATABASE VERIFIED` (isolated `pg-mem`)** — `phase5-offline-outbox-idempotency.test.mjs` (**5/5 PASS, 0 fail**), `offline-sync-provisional-rfid-ledger.test.mjs` (**4/4 PASS, 0 fail**); `d4-offline-outbox-sync.test.mjs` **`TIMEOUT_90S` (`BLOCKED/NEEDS INVESTIGATION`)**.
> - **Real Android `expo-sqlite` + SQLCipher + Live Render Sync**: **`NOT VERIFIED`** (`BUG-P2-005` host RAM / no device; business allowlist lock active).

## 1. End-to-End Trace Verification (UI → SQLite → Outbox → API → Server → Ack → UI)

| Layer | Executed Evidence | Status |
|---|---|---|
| **UI → Local Validation** | `DairyStoreMobileView` lacks offline guard (`BUG-P2-016`); business UI forms do NOT call `OfflineBusinessOperations` (`BUG-P2-017`) | **`FAIL` (UI unwired/locked)** |
| **SQLite Tx → Outbox Creation** | `P3-SYNC-001` (12 rows atomic + replay dedup + tampered key rejected), `P3-SQL-005` (rollback) | **`PASS` (`node:sqlite`)** |
| **Crash Recovery & Disk Reopen** | `P3-SYNC-003` (`SYNCING` → `PENDING`, all 12 rows preserved after close/reopen) | **`PASS` (`node:sqlite`)** |
| **Sync Worker / Mutex / Batching** | `P3-SYNC-004` (`r1=QUEUE_EMPTY`, `r2=CONCURRENT_SYNC_IN_PROGRESS`, `batchSizes=[10,2]`) | **`PASS` (mock transport)** |
| **Missing ACK Safety** | `P3-SYNC-004` (`qa-idem-p3-3` omitted from `200` ACK → stays **`PENDING`**, never falsely marked `SYNCED`!) | **`PASS` (mock transport)** |
| **HTTP `401` / `403` / `409` / `422`** | `P3-SYNC-004`, `005`, `008`: `401→PAUSED_AUTH`, `403→REJECTED_AUTH+conflict`, `409→CONFLICT+conflict`, `422→REJECTED_VALIDATION` | **`PASS` (mock transport)** |
| **Backend `/sync/outbox/batch` (`pg-mem`)** | `phase5-offline-outbox-idempotency.test.mjs` (**5/5 PASS**): concurrent CREATE idempotency, `409` stale version, `422` secret/aggregate rejection, actor/center/device spoofing block, `503` fail-closed DB error | **`PASS` (`pg-mem` + Express)** |
| **Backend Provisional Collection / RFID / Ledger (`pg-mem`)** | `offline-sync-provisional-rfid-ledger.test.mjs` (**4/4 PASS**) | **`PASS` (`pg-mem` + Express)** |
| **Final Mobile UI Refresh** | No manual Sync button & no Conflict Review UI screen (`BUG-P2-017`) | **`PARTIAL / GAP`** |

## 2. Verdict
The **offline sync engine + backend idempotency contract** are strongly engineered and **verified across isolated `node:sqlite` and `pg-mem`**. However, **end-to-end Android offline sync is NOT active or verified** because: (a) `strictNonSensitiveAllowlistEnforced = true` locks all 14 business entities, (b) `OfflineBusinessOperations` is unwired from UI, (c) `d4-offline-outbox-sync.test.mjs` hit our 90s timeout, and (d) no Android device/emulator ran.
