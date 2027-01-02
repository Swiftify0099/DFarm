# DFARM Phase 25.1 — Realtime Outbox Optimization & Safety Report

- **Files Audited:** `services/backend/src/infrastructure/realtime/RealtimeEventPublisher.ts`, `services/backend/src/server.ts`
- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af`
- **Automated Verification:** `VERIFIED_IN_SOURCE` / `VERIFIED_BY_AUTOMATED_TEST` (`phase25-backend-optimizations.test.mjs` `P24-BE-003`: **3/3 PASS**)
- **Real PostgreSQL 17 Multi-Worker `SKIP LOCKED` Test:** **`BLOCKED`**

---

## 1. Source Code Verification Checklist

| Requirement | Source Line(s) | Status | Detail |
| --- | --- | --- | --- |
| Adaptive polling start interval | `L20`, `L230` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | `OUTBOX_ACTIVE_POLL_INTERVAL_MS = 1000` (1s) |
| Idle backoff progression & bound | `L21`, `L280-285` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | Doubles on idle (`1s → 2s → 4s → 8s → 15s`), capped at `OUTBOX_IDLE_MAX_POLL_INTERVAL_MS = 15000` |
| Error backoff & bound | `L22-23`, `L271-277`, `L289-294` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | `2s → 4s → 8s → 16s → 30s`, capped at `OUTBOX_ERROR_MAX_BACKOFF_MS = 30000` (`outboxConsecutiveErrors` capped at 6) |
| Local activity resets polling | `L301-307`, `L818` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | `broadcast()` calls `notifyOutboxActivity()`, resetting delay to `1s` (note subtle caveat below) |
| Non-overlapping execution | `L262-265`, `L1044-1056` | `VERIFIED_IN_SOURCE` | Single recursive `setTimeout` + `isProcessingOutbox` boolean guard prevent overlap |
| Bounded timer accumulation | `L246-259` | `VERIFIED_IN_SOURCE` | `scheduleNextOutboxTick()` clears any previous `outboxWorkerTimer` before creating a new one and calls `.unref?.()` |
| Post-commit SSE dispatch only (worker path) | `L863-916` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | `processTenantOutboxBatch()` claims `PENDING` rows with `FOR UPDATE SKIP LOCKED`, marks `PUBLISHED`, exits `tenantDb.withTransaction()` (`COMMIT`), and **only afterward** updates ring buffer, dedup set, and writes SSE frames |
| No network write inside open DB transaction | `L863-916`, `L959-997` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | Zero `res.write` calls inside `withTransaction()` in both pending worker and cross-instance sync |
| Shutdown clears timers & awaits active dispatch | `L1585-1614`, `server.ts:75` | `VERIFIED_IN_SOURCE` | `destroy()` clears `heartbeatInterval`, `outboxWorkerTimer`, `retentionCleanupInterval`, disconnects SSE clients, loops `await Promise.allSettled(...)` until `inFlightBackgroundWork.size === 0`, clears ring buffers/cursors; `stopServer()` awaits `realtimePublisher.destroy()` |
| Restart recovery of committed outbox events | `L852-910`, `L950-1005` | `VERIFIED_IN_SOURCE` & `VERIFIED_BY_AUTOMATED_TEST` | Unprocessed `PENDING` rows stay in DB until committed `PUBLISHED`; committed `PUBLISHED` rows are recoverable via cross-instance cursor sync & `Last-Event-ID` replay |
| Duplicate dispatch protection | `L481-521`, `L997-1002` | `VERIFIED_IN_SOURCE` | Bounded per-tenant ring buffer (`500` events) + `recentDispatchedIds` (`1000` IDs) + `MAX_TRACKED_TENANTS_IN_MEMORY = 250` LRU eviction |

---

## 2. Subtle Risks & Edge Cases Identified

1. **`notifyOutboxActivity()` Resets Error Backoff During Outages (Low/Medium):**
   At `L301-307`, `notifyOutboxActivity()` unconditionally sets `this.outboxConsecutiveErrors = 0` and reschedules at `1000ms` even when the worker is currently in error backoff. Under sustained DB outages with frequent local `broadcast()` calls, outbox ticks could stay at ~1s instead of honoring the `2s → 30s` backoff.
2. **Direct `broadcast()` Persistence Path Is Fire-and-Forget (Low/Design Tradeoff):**
   At `L793-818`, `broadcast()` writes to local SSE clients immediately and invokes `this.persistOutboxEvent(sanitizedEvent).catch(...)` asynchronously (logging errors and incrementing `totalPersistenceFailures`). Callers requiring strict durability before delivery must use `publishWithTransaction()` (`L720-760`).
3. **2-Second Cross-Instance Lookback Overlap Uses `UPDATE` `NOW()` (Low/Medium):**
   At `L896` and `L20`, `published_at = COALESCE(published_at, NOW())` records transaction *start* time, not commit time. If a transaction claiming a batch pauses >`2000ms` (`OUTBOX_CROSS_SYNC_OVERLAP_MS`) between `UPDATE` and `COMMIT`, a sibling instance whose cursor has already advanced past that timestamp could miss the event on its incremental cursor poll (clients reconnecting with `Last-Event-ID` still recover from the table).
4. **PostgreSQL 17 vs `pg-mem` Query Form (`= ANY($2::uuid[])`):**
   `L898` uses `id = ANY($2::uuid[])` (standard PG17 syntax, unlike `BuyerOrderService` which switched to `IN (...)` to work around a `pg-mem` bug). Must be verified live on real PG17 staging.

---

## 3. Scenario Coverage Summary

| Scenario | Verified By | Status |
| --- | --- | --- |
| 1. Idle backend backoff (`1s → 15s`) | `phase25-backend-optimizations.test.mjs` (fake timers) | `VERIFIED_BY_AUTOMATED_TEST` |
| 2. One new event / local activity reset | `phase25-backend-optimizations.test.mjs` | `VERIFIED_BY_AUTOMATED_TEST` |
| 3. Multiple events / cross-instance sync (`EVT-CROSS-1`) | `phase25-backend-optimizations.test.mjs` | `VERIFIED_BY_AUTOMATED_TEST` |
| 4. Database error backoff (`2s → 30s`) & rollback safety | `phase25-backend-optimizations.test.mjs` | `VERIFIED_BY_AUTOMATED_TEST` |
| 5. Network/client SSE write error cleanup | `VERIFIED_IN_SOURCE` (`L839-842` removes errored client) | `VERIFIED_IN_SOURCE` |
| 6. Backend shutdown during polling | `VERIFIED_IN_SOURCE` (`destroy()` awaits `inFlightBackgroundWork`) | `VERIFIED_IN_SOURCE` |
| 7. Multi-worker PG17 `FOR UPDATE SKIP LOCKED` + restart recovery | Real PG17 staging required | **`BLOCKED`** |
