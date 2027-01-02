# DFARM – PHASE 25: BEFORE / AFTER PERFORMANCE COMPARISON

> [!NOTE]
> Every metric below clearly separates **Phase 24 Static Estimate**, **Phase 25 Automated Test Measurement**, **Local Runtime Measurement**, and **PG17 Staging Measurement**. Zero production traffic was generated; `pg-mem` / mock timings are **never** presented as production database latency.

---

## 1. Phase 25A — Customer App & Collection App

| Metric | Phase 24 Static Baseline | Phase 25 After (Automated Test Measurement) | Local Runtime / Android | Basis & Evidence |
| --- | --- | --- | --- | --- |
| **Customer — `MilkCollectionModuleView` focus loop refetches (10 query state flip renders)** | Unbounded loop (callback recreated on every `useQuery` object change) | **`0` loop refetches** (1 stable callback; 1 bounded refresh on explicit focus; 1 combined refresh across focus+foreground+reconnect inside 2s window) | `NOT VERIFIED` (no Android device) | `phase25-refetch-loop-and-sse-polling.test.tsx` |
| **Customer — SSE disconnected fallback polling (first 29s / steady-state per min)** | `~6 GETs` every `8s` (`~45 req/min`, ~3–4 broad cycles in 30s, overlapping w/ foreground) | **`0` calls in 0–29s**; **max `1` single-flight cycle at `30s`** (`<= 2 cycles/min` initially, backing off to **`1 cycle / 5 min`** on repeated failures; **`0`** while SSE connected, backgrounded, or offline) | `NOT VERIFIED` | `phase25-refetch-loop-and-sse-polling.test.tsx` |
| **Customer — Overlapping `RESYNC_REQUIRED` operations (3 concurrent events / 2 mounts)** | Multiple timers (1 per mount), no single-flight guard | **`1` coordinator**, **`1` resync cycle** (`4` prefix operations, active-only refetch) | `NOT VERIFIED` | `phase25-refetch-loop-and-sse-polling.test.tsx` |
| **Collection — Online `POST /identity/face/match` for 1 unknown face over 30s** | Up to **`~50 POSTs`** (`600ms` throttle = ~100 POST/min) | **`<= 4 POSTs`** over 30s (`8,000ms` per-face cooldown + cosine dedupe `0.65` + single in-flight guard; **~92% reduction**); genuinely different face still eligible immediately | `NOT VERIFIED` (no camera/Android) | `phase25-face-throttle-and-sync-retry.test.tsx` |
| **Collection — Sync retries after permanent generic HTTP `403`** | **Infinite** (every `1–30s` forever) | **`0` retries** (moves immediately to `MANUAL_REVIEW`, preserves full payload & `idempotencyKey`, engine `PAUSED`) | `NOT VERIFIED` | `phase25-face-throttle-and-sync-retry.test.tsx` |
| **Collection — Sync retries after transient HTTP `503`** | **Infinite** (`maxRetries: 10` unenforced) | **Exactly `10` total attempts** (`retryCount: 10`, moves to `MANUAL_REVIEW` with `MAX_RETRIES_EXCEEDED`, `0` 11th calls even after restart) | `NOT VERIFIED` | `phase25-face-throttle-and-sync-retry.test.tsx` |
| **Collection — Offline record loss on permanent error / max retries** | N/A | **`0` records lost / `0` silently marked `SYNCED`**; auditable manual retry preserves exact `idempotencyKey` & `offlineAuthorizationToken` | `NOT VERIFIED` | `phase25-face-throttle-and-sync-retry.test.tsx` |

---

## 2. Phase 25B — Backend & Database

| Metric | Phase 24 Static Baseline | Phase 25 After (Automated Test Measurement) | PG17 Staging Measurement | Basis & Evidence |
| --- | --- | --- | --- | --- |
| **`BuyerOrderService.listDairyOrders()` (100 orders)** | `301` SQL queries (`1 + 3×100` via `Promise.all` vs pool `max: 15`) | **`4` SQL queries** (**98.7% reduction**); empty list: **`1` query** | `BLOCKED` | Instrumented query counter in `phase25-backend-optimizations.test.mjs` |
| **`BuyerOrderService.listCentralOrders()` (100 orders)** | `301` SQL queries | **`4` SQL queries** (**98.7% reduction**); empty list: **`1` query** | `BLOCKED` | Instrumented query counter in `phase25-backend-optimizations.test.mjs` |
| **`BuyerOrderService.listBuyerCheckouts()` (50 checkouts, 100 nested orders)** | `~401` SQL queries (`1 + 50×2 + 100×3`) | **`5` SQL queries** (**98.8% reduction**); empty list: **`1` query** | `BLOCKED` | Instrumented query counter in `phase25-backend-optimizations.test.mjs` |
| **Scheduler distributed lock correctness** | Pooled `db.query` session advisory locks (broken on PgBouncer `:6543`) + **`770104` collision** | Atomic DB lease table (`091_scheduler_job_leases.sql`) with monotonic `fencing_token`, heartbeat, stale-owner abort, owner-checked release; **7 distinct keys** (`ShiftSessionScheduler` moved to `770107`) | `BLOCKED` | `phase25-backend-optimizations.test.mjs` (in-memory lease double) |
| **Realtime outbox worker idle polling frequency (per backend worker)** | Fixed **`60` ticks/min** (`1s` interval × every active tenant) | Steady-state idle **`~4` ticks/min** (`15s` adaptive cap: `1s → 2s → 4s → 8s → 15s`, **~93% fewer idle sweeps**; resets immediately to `1s` on local `broadcast()`; error backoff up to `30s`) | `BLOCKED` | Fake-timer test in `phase25-backend-optimizations.test.mjs` |
| **Realtime SSE dispatch timing relative to DB commit** | `res.write()` executed **inside open DB tx** before `COMMIT` | Strictly **after `COMMIT`** (`txCommitted === true` asserted; `0` writes on rollback) | `BLOCKED` | Instrumented mock tx test in `phase25-backend-optimizations.test.mjs` |
| **Event delivery latency (p50 / p95)** | `NOT MEASURED` | Active cadence stays `1s` (immediate local dispatch via `broadcast()`; adaptive reset on activity) | `NOT MEASURED` (`BLOCKED`) | Requires isolated PG17 + running backend |

---

## 3. Out-of-Scope Items Retained for Future Phases

`P24-DAIRY-001`, `P24-SUPER-001`, `P24-COL-005`, `P24-CUST-003`, `P24-CUST-004`, `P24-CUST-006`, `P24-CUST-007`, `P24-BE-004` through `P24-BE-013`, and remaining P2/P3 items from Phase 24 were intentionally **not** modified in Phase 25.
