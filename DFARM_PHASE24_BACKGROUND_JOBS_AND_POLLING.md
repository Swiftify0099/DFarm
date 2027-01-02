# DFARM – PHASE 24: BACKGROUND JOBS, SCHEDULERS & POLLING AUDIT

**Evidence Basis:** **100% static source inspection.** No schedules modified in Phase 24.

---

## 1. Backend Schedulers, Workers & Timers

| Job / Timer | File:Line | Interval | Scope / Batch | Multi-Instance Safety | Risk / Defect |
| --- | --- | --- | --- | --- | --- |
| `accountDeletionOverdue` | `PlatformSchedulerCoordinator.ts:138` | `15m` | Control DB | `pg_try_advisory_lock(770101)` via `db.query` | **P0 (`P24-BE-001`):** Pooled lock — acquire/unlock can hit different connections! Broken on PgBouncer tx pooler (`:6543`) |
| `notificationRetries` | `PlatformSchedulerCoordinator.ts:148` | `60s` | `20`/tenant, **first 100 orgs only** | `pg_try_advisory_lock(770102)` via `db.query` | **P0 (`P24-BE-001`)** + **P2 (`P24-BE-013`):** `processRetries()` lacks `SKIP LOCKED`; silent 100-org cap |
| `dairyOperationsSweep` | `PlatformSchedulerCoordinator.ts:158` | `5m` | **first 100 orgs only** | `pg_try_advisory_lock(770103)` via `db.query` | **P0 (`P24-BE-001`)** + **P2 (`P24-BE-013`):** silent 100-org cap; 4+ queries/org |
| `buyerSubscriptions` | `PlatformSchedulerCoordinator.ts:168,384` | `15m` | **UNBOUNDED** `SELECT *` | `pg_try_advisory_lock(770104)` via `db.query` | **P0 (`P24-BE-001`):** **COLLIDES with `ShiftSessionScheduler` (`770104`)** + pooled lock + unbounded batch (`P24-BE-010`) |
| `buyerExpiredReservations` | `PlatformSchedulerCoordinator.ts:178` | `5m` | **UNBOUNDED** `SELECT DISTINCT` | `pg_try_advisory_lock(770105)` via `db.query` | **P0 (`P24-BE-001`)** + **P1 (`P24-BE-006`/`010`):** unindexed `(status, expires_at)` + unbounded candidate loop |
| `buyerStockCompensations` | `PlatformSchedulerCoordinator.ts:188` | `60s` | `LIMIT 50`, backoff `30s–30m` | `pg_try_advisory_lock(770106)` via `db.query` | **P0 (`P24-BE-001`):** pooled lock (batch & backoff design is good!) |
| `ShiftSessionScheduler` | `ShiftSessionScheduler.ts:18,30,68-262` | `60s` (+ startup run) | **ALL** active orgs (no limit) | `pg_try_advisory_lock(770104)` via `db.query` | **P0 (`P24-BE-001`):** **COLLIDES with `buyerSubscriptions` (`770104`)** + pooled lock |
| `RealtimeEventPublisher` outbox | `RealtimeEventPublisher.ts:228-234` | **`1s`!** | `100×100` orgs, conc `4`, `LIMIT 50`/tenant | `FOR UPDATE SKIP LOCKED` | **P1 (`P24-BE-003`):** Opens full tx (`BEGIN` + `set_config` + `SELECT` + `COMMIT`) on **every active tenant DB every 1s** even with 0 events & 0 SSE clients! Calls `res.write()` inside open tx; starts in `NODE_ENV=test`; not stopped on shutdown |
| `RealtimeEventPublisher` heartbeat | `RealtimeEventPublisher.ts:219` | `20s` | In-memory clients | Local | Not stopped in `stopServer()` (`P24-BE-005`) |
| `RealtimeEventPublisher` purge | `RealtimeEventPublisher.ts:239` | `1h` | `500`/tenant, 7d retention | `SKIP LOCKED` CTE | Safe; not stopped in `stopServer()` |
| `SuperAdminRealtimePublisher` heartbeat | `SuperAdminRealtimePublisher.ts:58` | `20s` | In-memory clients | Local | Starts in constructor (even test); not stopped in `stopServer()` |
| `SseTicketService` cleanup | `SseTicketService.ts:45` | `60s` | DB DELETE expired | Idempotent | Starts in constructor (even test); not stopped in `stopServer()` |
| `TokenRevocationService` prune | `TokenRevocationService.ts:24` | `1h` | `500` expired rows | Idempotent | Not stopped in `stopServer()` |
| `OcrExtractionJobService` cleanup | `OcrExtractionJobService.ts:129` | `5m` | In-memory map (30m TTL) | Local | Not stopped in `stopServer()` |
| `OcrExtractionJobService` SSE heartbeat | `OcrExtractionJobService.ts:944` | `15s` | Per SSE response | Local | Cleared on `close`/`finish` (good) |
| `BillingScheduler` | `modules/billing/billing.scheduler.ts` | Manual trigger only | Per center | None | Not registered in `server.ts` |

- **No duplicate `start()` registrations** found in `server.ts`. No `node-cron` dependency exists.

### Why `pg_try_advisory_lock` via `db.query` Is Critical (`P24-BE-001`)
Session-level advisory locks belong to the **backend PostgreSQL session (TCP connection)**. Calling `db.query('SELECT pg_try_advisory_lock($1)')` acquires the lock on connection A; the `finally` block calls `db.query('SELECT pg_advisory_unlock($1)')` which can run on connection B, leaving connection A locked indefinitely (causing silent job starvation across all instances) — or failing immediately under PgBouncer transaction pooling (`:6543`). Furthermore, because `770104` is shared between `ShiftSessionScheduler` and `buyerSubscriptions`, whichever runs first blocks the other even on a single backend instance!  
*Safe fix pattern for Phase 25:* Pin one dedicated `pg.PoolClient` per lock hold (or use a dedicated `DIRECT_URL` session client / DB lease table with TTL + heartbeat), and assign distinct lock keys (e.g., `770107` for `ShiftSessionScheduler`).

---

## 2. Client-Side Polling & Timer Inventory

| App | File:Line | Endpoint / Action | Interval | Pauses Hidden/BG? | Pauses on SSE Live? | Pauses on 429/Err? | Classification / Bug ID |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Customer** | `useCustomerRealtimeSync.ts:401` | `RESYNC_REQUIRED` (6 GETs!) | **`8s`** | Yes (`appState==='active'`) | Yes (only when disconnected) | **No** | **P0 Storm (`P24-CUST-002`)** |
| **Customer** | `useStaffRealtimeSync.ts:405` | `active-session` | `30s` | Yes | Yes | No | **INTENTIONAL** (fallback) |
| **Customer** | `useRegistration.ts:236` | `GET /customers/:id/status` | `10s` | No (screen mounted) | N/A | **No (ignores `APPROVED`/`REJECTED`!)** | **P2 (`P24-CUST-011`)** |
| **Customer** | `MilkCollectionModuleView.tsx:375,403` | `measurement-config`, `rate-charts` | `60s` | Yes (`refetchIntervalInBackground: false`) | **No** | No | **INTENTIONAL / P3** (redundant w/ SSE) |
| **Collection** | `network-manager.ts:114` | `GET /health/live` (+ fallbacks) | `60s` online; `10→60s` offline | Yes (when online) | N/A | Backoff | **INTENTIONAL** |
| **Collection** | `pwa-service.ts:272` | `GET /version.json?_t=` + SW update | `5m` | Yes | N/A | Throttled 30s | **INTENTIONAL** |
| **Collection** | `sync-engine.ts:1270` | `triggerSync()` retry timer | `1s–30s ±20%` | No | N/A | **NO max retries!** | **P0 Loop (`P24-COL-002`)** |
| **Collection** | `HardwareContext.tsx:1562` | `evaluateShiftBoundary` (local math) | `30s` | N/A | N/A | Fires API only on shift rollover | **NECESSARY** |
| **Collection** | `useCamera.ts:543,573` | `POST /identity/face/match` | **`600ms`** | Only while camera active & unknown face | N/A | **No cooldown!** | **P0 Storm (`P24-COL-001`)** |
| **Dairy Admin** | `Header.tsx:42` | `GET /notifications` | `60s` | Yes (RQ default) | **No** | **No** | **P2 (`P24-DAIRY-008`)** |
| **Dairy Admin** | `Header.tsx:50` | `GET /devices` | `60s` | Yes (RQ default) | **No** | **No** | **P2 (`P24-DAIRY-008`)** |
| **Dairy Admin** | `Sidebar.tsx:144` | `GET /customers/pending` | `45s` | Yes (RQ default) | **No** | **No** | **P2 (`P24-DAIRY-008`)** |
| **Dairy Admin** | `DeviceManagement.tsx:108` | `GET /dairy-admin/stations` | `15s` | Yes (RQ default) | Yes (`!isLive`) | **No** | **P2 (`P24-DAIRY-008`)** |
| **Dairy Admin** | `Dashboard.tsx:148,166,182,199` | Metrics, centers, feed, sessions | `30s` | Yes (RQ default) | Yes | Yes (`!429`) | **INTENTIONAL** |
| **Dairy Admin** | `Dashboard.tsx:212,235` | Participation, trends | `60s` | Yes (RQ default) | Yes | Yes (`!429`) | **INTENTIONAL** |
| **Dairy Admin** | `Dashboard.tsx:221` | `GET /dashboard/summary` | `60s` | Yes (RQ default) | **No!** | Yes (`!429`) | **P2 (`P24-DAIRY-007`)** |
| **Dairy Admin** | `api/index.ts:1788-1844` | `GET /rate-charts/ocr-jobs/:id` | **`1.5s`** (SSE fallback, max 180s) | No | Only on SSE drop | Stops on terminal/180s | **P2 (`P24-DAIRY-011`)** (~120 GETs) |
| **Dairy Admin** | `useDairyAdminRealtimeEvents.ts:175` | `POST /dairy-admin/events/ticket` | `2s→60s` backoff | **No (runs hidden/offline!)** | N/A | Respects 429 Retry-After | **P1 (`P24-DAIRY-004`)** |
| **Super Admin** | `MonitoringPage.tsx:25` | `GET /super-admin/health` | `10s` | Yes (RQ default) | N/A | No | **INTENTIONAL** (live monitoring tab) |
| **Super Admin** | `AppLayout:23,30`, `Topbar:33`, `SupportAccessPage:48` | Draft dairies, open alerts, active support | `60s` | Yes (RQ default) | Yes (`isDegraded && !isLive`) | No | **INTENTIONAL** |
| **Super Admin** | `AuthContext.tsx:51-63` | Local expiry check (stale `expiresAt`!) | `15s` | No | N/A | Causes false logout | **P1 (`P24-SUPER-002`)** |
| **Super Admin** | `SupportAccessPage.tsx:64` | Local countdown | `1s` | N/A | N/A | Ref-guarded | **NECESSARY** |

*(Also note: Collection App `multi-tab-lock.ts:52` runs a `≤15s` IndexedDB heartbeat with zero network calls.)*
