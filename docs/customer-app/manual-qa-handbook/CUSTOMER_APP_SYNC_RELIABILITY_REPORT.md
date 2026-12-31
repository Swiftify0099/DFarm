# DFarm Customer Mobile App — Sync Reliability Report (Prompt 3)

## Reliability Scenarios Verified vs Blocked

| Reliability Scenario | Executed Result | Status | Evidence |
|---|---|---|---|
| 1 pending item → sync | Verified inside `phase5-sync` (6/6) & `P3-SYNC-008` | **`PASS` (engine)** | `jest-results.json`, `p3-harness-results.json` |
| Multiple pending items (12 → batches 10 + 2) | `batchSizes=[10,2]`, 8 synced, 1 conflict, 1 val-err, 1 auth-err, 1 pending | **`PASS` (engine)** | `P3-SYNC-004` |
| Repeated concurrent sync trigger | Mutex returns `CONCURRENT_SYNC_IN_PROGRESS` | **`PASS` (engine)** | `P3-SYNC-004` |
| Timeout / lost response after server write | Client resets `PENDING`, retries same `idempotencyKey`; server returns `DUPLICATE` | **`PASS` (split: client sim + backend `pg-mem`)** | `phase5-sync` + `be-phase5-offline-outbox-idempotency` (5/5) |
| Server `200` with missing per-event ACK | Never marks `SYNCED`; resets `PENDING` (`ev3=PENDING`) | **`PASS` (engine)** | `P3-SYNC-004` |
| Server validation rejection (`422`) | Marked `REJECTED_VALIDATION`; no infinite loop | **`PASS` (engine + `pg-mem`)** | `P3-SYNC-004`, `be-phase5` test 3 |
| Auth expiry (`401`) | Halts `PAUSED_AUTH`; preserves outbox row (`pending=1`) | **`PASS` (engine)** | `P3-SYNC-008` |
| Temp outage / `429` / `5xx` backoff | `1s → 5m` + 25% jitter, respects `Retry-After`, quarantines at `attempt >= 8` (except net/`0`/timeout) | **`PASS` (unit)** | Prompt 2 `phase5-sync` (6/6) |
| App kill mid-`SYNCING` + reopen | `recoverInterruptedSyncEvents()` restores `SYNCING → PENDING` | **`PASS` (`node:sqlite` disk)** | `P3-SYNC-003` |
| Render live cold start (`>25s`) vs `15s` timeout | **DEFECT (`BUG-P2-002`)** — Render sleep exceeded client `15s` sync timeout! | **`FAIL` (live)** | Prompt 2 `live-api-readonly-observations.json` |
| Live rate limiter (`HTTP 429`) | Verified live on 12-probe burst | **`PASS` (live)** | `p3-live-api-boundary-probes.json` |
| `d4-offline-outbox-sync.test.mjs` | Exceeded `90s` timeout under `Start-Process` | **`NEEDS INVESTIGATION`** | `backend-pgmem-summary.log` |
| Network switching (Wi-Fi ↔ cellular / airplane) | No `@react-native-community/netinfo` (`BUG-P2-028`); Android **`BLOCKED`** | **`BLOCKED`** | Prompt 2/3 env |
| Recovery UI for stuck `PENDING` / `QUARANTINED` | No manual Sync or Conflict Review screen (`BUG-P2-017`) | **`GAP`** | Static audit |

## Note on Sync Reliability
Client-side **queue durability, ordering, backoff, mutex, and missing-ACK safety** are **solid** in Node/SQLite simulation. Production **field reliability** cannot be certified until: (1) Render cold-start timeout mismatch (`BUG-P2-002`) is addressed, (2) `NetInfo` is added, (3) manual Sync/Conflict UI exists, (4) `d4-offline-outbox-sync` timeout is investigated, and (5) real Android airplane-mode testing passes.
