# DFARM – PHASE 25B: REALTIME OUTBOX OPTIMIZATION (`P24-BE-003`)

**Priority:** P1  
**Files Modified:**
- `services/backend/src/infrastructure/realtime/RealtimeEventPublisher.ts`
- `services/backend/src/server.ts` (`await realtimePublisher.destroy()` added to `stopServer()`)

**Tests Added:** `services/backend/tests/phase25-backend-optimizations.test.mjs`  
**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (Mocked tenant transaction & fake timers) — **Real PG17 multi-worker staging: `BLOCKED`**

---

## 1. Root Cause Analysis

1. `RealtimeEventPublisher` started a fixed `setInterval(..., 1000)` polling loop unconditionally in its constructor (including in `NODE_ENV=test`), executing full tenant DB transactions (`BEGIN` + `set_config` + `SELECT ... FOR UPDATE SKIP LOCKED` + `COMMIT`) on every active tenant every second even with zero pending events.
2. `processTenantOutboxBatch()` called `this.dispatchToClients(event)` (`res.write()`) **inside** the open PostgreSQL transaction before `UPDATE ... status = 'PUBLISHED'` and `COMMIT` — holding DB row locks across slow/stalled SSE sockets and risking phantom client delivery on transaction rollback.
3. `stopServer()` in `server.ts` never called `realtimePublisher.destroy()`, leaking timers and open SSE handles during graceful shutdown.

---

## 2. Changes Implemented

- **Single adaptive non-overlapping `setTimeout` worker loop:**
  - `OUTBOX_ACTIVE_POLL_INTERVAL_MS = 1_000` (when events were just processed or local activity occurred).
  - `OUTBOX_IDLE_MAX_POLL_INTERVAL_MS = 15_000` (idle backoff: `1s → 2s → 4s → 8s → 15s`, cutting idle worker ticks from **60/min** to **~4/min** per worker at steady state — **~93% reduction**).
  - `OUTBOX_ERROR_BASE_BACKOFF_MS = 2_000`, `OUTBOX_ERROR_MAX_BACKOFF_MS = 30_000` (DB outage exponential backoff — never hot-loops).
  - `notifyOutboxActivity()` resets idle delay immediately to `1s` on local `broadcast()`.
  - Never disables outbox recovery completely; preserves `FOR UPDATE SKIP LOCKED`, bounded tenant discovery pagination, and bounded tenant concurrency (`4`).
- **Safe post-commit SSE dispatch transaction boundary:**
  - Inside `tenantDb.withTransaction(...)`: set RLS context, claim `PENDING` rows with `FOR UPDATE SKIP LOCKED`, persist `UPDATE ... SET status = 'PUBLISHED', published_at = COALESCE(published_at, NOW())`, and **commit**.
  - **Only after `withTransaction(...)` resolves** does the worker update the tenant ring buffer, dedup set, and call `this.dispatchToClients(event)`.
  - If the transaction throws/rolls back: zero SSE frames written, ring buffer untouched, dedup set untouched, pending rows retained safely in DB.
  - Crash after commit before local dispatch remains recoverable via existing `PUBLISHED` cross-instance cursor sync and `Last-Event-ID` replay.
- **Clean lifecycle & shutdown:**
  - Constructor skips auto-starting background timers when `NODE_ENV === 'test'`; exposes `startBackgroundWorkers()`, `isOutboxWorkerRunning()`, and `getCurrentOutboxPollDelayMs()`.
  - `stopServer()` calls `await realtimePublisher.destroy()`, clearing all timers (`heartbeatInterval`, `outboxWorkerTimer`, `retentionCleanupInterval`), disconnecting SSE sockets, and awaiting all in-flight background work.

---

## 3. Verification Summary

- `phase25-backend-optimizations.test.mjs` (`P24-BE-003`): **3/3 PASS**:
  - Rollback on `UPDATE` failure → `0` SSE deliveries, failed run recorded cleanly.
  - Successful commit → SSE write strictly observed `txCommitted === true`.
  - Cross-instance `PUBLISHED` cursor sync delivers `EVT-CROSS-1` cleanly on second publisher instance; closed SSE socket (`writableEnded = true`) skipped safely.
  - Fake-timer adaptive polling verified: `1000ms → 2000ms → 4000ms → 8000ms → 15000ms`, immediate reset to `1000ms` on `notifyOutboxActivity()`, backoff to `2000ms` on control-plane DB outage, and `isOutboxWorkerRunning() === false` after `destroy()`.
