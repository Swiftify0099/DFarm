# DFARM – PHASE 24: FINAL AUDIT SIGN-OFF & 20-QUESTION ANSWERS

**Phase Status:** **AUDIT-ONLY COMPLETE — STOPPED FOR NEXT IMPLEMENTATION PHASE**  
**Code Changes Made:** **None** (only the 15 `DFARM_PHASE24_*.md` reports created at repo root).  
**Git State Preserved:** Branch `fix/category-aware-milk-measurement-parity`. Audit started at HEAD `3971c46822c90bee8ab5311a208f587cf082b7a1` with 13 modified + 9 untracked Phase 23.5 files; during the audit, an external commit advanced HEAD to `84f600ccdbf5253351593be1336ed677904a16e2` (committing Phase 23.5 WIP plus `error-handler.ts` and `checkoutFlow.ts` updates). Only the 15 untracked `DFARM_PHASE24_*.md` files were created by this audit; zero source/config/test files were edited, and no commit, push, or deploy was performed by this agent.

---

## Answers to the 20 Final Sign-Off Questions

1. **How many API clients exist across the four apps?**  
   **4 primary API clients** (1 Axios singleton in Customer App + 3 `fetch` wrappers in Collection App, Dairy Admin, and Super Admin) **plus 24 secondary/raw/SSE/XHR/download/external transport paths = 28 total transport mechanisms** (`10` Customer + `7` Collection + `8` Dairy Admin + `3` Super Admin). Each app has **exactly 1 `QueryClient` singleton**.

2. **How many unique endpoints are called?**  
   **512 normalized unique backend endpoints** across the 4 apps (script-verified union of `217` Customer + `46` Collection + `328` Dairy Admin + `105` Super Admin; `3` shared by all 4 apps, `19` shared by 3+ apps). On the backend, **730 active Express route registrations** exist (`697` unique handlers + aliases/HTML routes).

3. **How many endpoints are duplicated unnecessarily?**  
   Across client + backend static evidence, **25+ distinct duplicate/redundant call patterns** affect **30+ endpoints** (documented in [`DFARM_PHASE24_DUPLICATE_API_REQUEST_MATRIX.md`](DFARM_PHASE24_DUPLICATE_API_REQUEST_MATRIX.md)), led by `MilkCollectionModuleView` (4 looping GETs), `useCustomerRealtimeSync` (6 GETs/8s fallback), `FeedInventory` (5 GETs/keystroke), `useCamera` (`face/match` every 600ms), `GET /customers/memberships`, `GET /health/live`, `GET /rate-charts`, `GET /auth/server-time`, `GET /dairies/:id/measurement-config`, `GET /staff/centers` (10 keys), `GET /dairies` (4 keys), and backend duplicate `customer_buyer_memberships` & double-auth middleware queries.

4. **Which screens generate the highest request volume?**  
   - **Customer App — Staff Milk Collection (`MilkCollectionModuleView.tsx`)**: unbounded refetch loop while focused (`P24-CUST-001`).
   - **Collection App — Counter (`/collection`)**: **14** cold-load requests + **~100 POST/min** per unrecognized face (`P24-COL-001`) + infinite sync retries (`P24-COL-002`).
   - **Dairy Admin — Dashboard (`/dashboard`)**: **15** cold-load requests (+4/min idle even with SSE live; 16–17 in StrictMode dev); and **`/feed/inventory`** (**5 GETs/keystroke** + 11 invalidations/mutation).
   - **Customer App — Farmer Home (`(main)/index.tsx`)**: **9–10** cold-load requests, escalating to **~45 req/min** if SSE disconnects (`P24-CUST-002`).
   - **Super Admin — Dashboard (`/`)**: **10** cold-load requests (12+ in StrictMode dev) across 3–4 hops.

5. **Which APIs are called twice or more unexpectedly?**  
   - `GET /collections/sessions/active`, `/collections/transactions`, `/dairies/:id/measurement-config`, `/rate-charts` (Customer `MilkCollectionModuleView` loop).
   - `POST /identity/face/match` (Collection `600ms` storm).
   - `GET /health/live` (Customer Staff Home ×2 concurrent).
   - `GET /rate-charts` (Customer Rate Charts module ×2).
   - `GET /auth/server-time` & `GET /dairies/:id/measurement-config` (Collection cold-load logical dupes).
   - `POST /dairy-admin/events/ticket` & `POST /super-admin/events/ticket` (StrictMode ×2; Super Admin 403 focus retry).
   - `GET /dairies`, `/super-admin/dashboard/metrics`, `/dairies/:id` (Super Admin modal double-refetch).
   - `GET /reports/profit-loss` (Dairy Admin `ReportsHub` dup key).
   - `POST /super-admin/reports/generate` (Super Admin `useQuery` `retry: 1`).
   - `POST /auth/refresh-token` (post-resolution race in Dairy Admin & Super Admin).
   - `SELECT ... FROM customer_buyer_memberships` (backend every `/buyer/*` request).

6. **Which duplicates are intentional?**  
   `MonitoringPage` 10s health polling (while tab open), `network-manager` 60s health probe, `pwa-service` 5m `/version.json`, `useStaffRealtimeSync` 30s fallback, `Dashboard` 30s/60s fallback *when SSE is down*, `GET /rates/sync` ETag/304 conditional check, `POST /buyer/checkout/quote` (authoritative server quote, `retry: false`, empty-cart gated), and `addresses.tsx` `geocodeAsync` → `reverseGeocodeAsync` pair.

7. **Are any React Query configurations causing refetch storms?**  
   **Yes:** Customer App omits global `staleTime` (defaults to `0`) causing `memberships` (`useAuth` in ~35+ callers) and `buyerAddresses` to refetch constantly; Super Admin sets global `retry: 1` while wrapping non-idempotent `POST /super-admin/reports/generate` in `useQuery`; Dairy Admin `Dashboard.tsx:221` omits `!isLive` on `generalSummary`; `Header`/`Sidebar` ignore SSE `isLive` and `429`; `FeedInventory` couples 5 queries to un-debounced `filterKey` and invalidates 11 queries per mutation; Collection App `useCamera` + `sync-engine` drive non-RQ storms.

8. **Are any `useEffect`/`useFocusEffect` hooks causing loops?**  
   **Yes — `P24-CUST-001` (`MilkCollectionModuleView.tsx:425-503`):** `useSafeFocusEffect`, `AppState`, and offline-recovery effects depend on entire `useQuery` result objects (new refs on every `isFetching` toggle), creating an unbounded refetch loop. Also StrictMode/race effects in `AuthContext.tsx:109` (Dairy Admin), `useSuperAdminRealtimeEvents.ts:55,110`, `useCustomerRealtimeSync.ts:352,374`, and `useStaffRealtimeSync.ts:354,372`.

9. **Which APIs have the highest p95 latency?**  
   **`NOT MEASURED`** (no local isolated runtime/PG17; production off-limits). By static complexity, highest-latency candidates are: `POST /bills/generate` (`O(farmers × items)` ~30,000+ round-trips), `GET /buyer/checkouts` (`401` queries), `GET /dairy-store/orders` & `/platform/central-store/orders` (`301` concurrent queries vs central pool `max: 15`), `POST /collections/sync/bulk` (`~500–1,000+` uncached queries), `GET /dairy-admin/centers/metrics` (`1+4N`), `POST /identity/face/match` (sync AES decrypt + ONNX), and `GET /dashboard/metrics` & `/summary` (~20–25 sequential queries).

10. **Are any backend endpoints doing N+1 queries?**  
    **Yes:** `GET /buyer/checkouts` (`1 + N×(2+3M)`), `GET /dairy-store/orders` & `/platform/central-store/orders` (`1 + 3N`), `GET /dairy-admin/centers/metrics` (`1 + 4N`), `billing.service.ts:generateBills` (`O(farmers × items)`), `BulkCollectionSyncUseCase` (`O(N)` uncached reads), `finalizePeriodWithBills` (`1 + N`), plus sequential loops in `RetailAndBulkMilkSalesService` (7), `AnnualBonusService` (5), `batch.service` (3), `MilkInventoryService` (2), `payout.service` (1), and `reports.routes` (1).

11. **Are database pools under avoidable pressure?**  
    **Yes:** Central pool hardcoded `max: 15`, tenant pool default `max: 5` with **no LRU/idle eviction cap**, `connectionTimeoutMillis: 60000` (env default), **no `statement_timeout`/`query_timeout`**, `ROLLBACK` without `.catch()` and `client.release()` without `err`, `stopServer()` leaks pools & timers, `RealtimeEventPublisher` opens a tx on **every active tenant DB every 1s** (and holds tx during `res.write`), middleware executes `4–12` central DB queries per request with index-defeating `::text` casts on UUIDs, and 13 hot indexes are missing.

12. **Are schedulers or polling processes duplicating work?**  
    **Yes — Critical (`P24-BE-001`):** `PlatformSchedulerCoordinator.ts` and `ShiftSessionScheduler.ts` run session-level `pg_try_advisory_lock`/`unlock` via pooled `db.query()` (lock/unlock can hit different connections; broken on PgBouncer transaction pooler `:6543`) **AND** lock key **`770104` collides** between `ShiftSessionScheduler` and `buyerSubscriptions`! `RealtimeEventPublisher` polls every `1s` across all instances with 0 clients. `notificationRetries` and `dairyOperationsSweep` silently cap at 100 orgs.

13. **Which APIs return oversized responses?**  
    No HTTP compression (`gzip`/`brotli`) anywhere in Express (`P24-BE-011`). Biggest payloads: `GET /identity/face/templates` (unpaginated 128-D embeddings), `GET /customers/directory-sync` (ignores delta cursor), `GET /bills?includeItems=true` & `GET /collection/history?pageSize=200` on Farmer Home, `GET /customers` (unbounded), `GET /dairy-admin/participation`, `GET /buyer/checkouts` (nested up to 50), `GET /buyer/catalog/*` (`SELECT *` full store tables), `GET /dairies` & `/super-admin/audit` on Super Admin Dashboard, and 20+ unpaginated Dairy Admin lists.

14. **Are Customer/Center/Dairy cache scopes correct?**  
    **No — multiple gaps:** Super Admin **never** calls `queryClient.clear()` (`P24-SUPER-001`); Collection App **never** calls `queryClient.clear()`, omits `dairyId`/`centerId`/`userId` on RQ keys, has cross-dairy IDB gaps (`dairy_debit_cards_cache`, queue getters, `resumeAuthPausedTransactions`, `dairy_sales_queue`), and stores plaintext 128-D `faceEmbedding` (`P24-COL-005`); Dairy Admin omits `dairyId` on ~55+ keys and blocks `clear()` behind timeout-less `await logout()`; Customer App exempts `['auth']` from clearing and omits `customerId`/`dairyId` on 10 keys; backend `dashboard.routes.ts:331-345` omits `center_id` on `payment_batches`/`customer_payouts`.

15. **Which issues create the highest server load?**  
    `P24-BE-002` (`401`/`301` N+1 storms vs central pool `max: 15`), `P24-BE-003` (`1s` idle outbox polling across all tenant DBs), `P24-CUST-001` (`MilkCollectionModuleView` infinite loop), `P24-COL-001` (`600ms` `face/match` CPU+ONNX storm), `P24-CUST-002` (`8s` SSE fallback = ~45 req/min/client), `P24-COL-002` (infinite sync retries), `P24-DAIRY-001` (`5 GETs/keystroke`), `P24-BE-004`/`006` (middleware `4–12` queries + `::text` casts + missing indexes), and `P24-BE-009` (`generateBills` + `sync/bulk` O(N)).

16. **Which fixes can reduce requests safely?**  
    Fix `MilkCollectionModuleView` deps (`P24-CUST-001`), add `face/match` cooldown (`P24-COL-001`), slow SSE fallback (`P24-CUST-002`), debounce all 19+ search inputs (`P24-DAIRY-001`/`011`, `P24-CUST-012`, `P24-SUPER-006`), pause Dairy Admin polling when SSE live / 429 (`P24-DAIRY-007`/`008`), unify fragmented keys (`/staff/centers` 10→1, `/dairies` 4→1, `/rate-charts` 2→1), lift `useAuth` `staleTime: 5m` (`P24-CUST-004`), reuse `activeSession.schedule` & `/rates/sync` config in Collection App (`P24-COL-006`), remove duplicate Super Admin modal refetches (`P24-SUPER-005`), switch `ReportsPage` POST to `useMutation` (`P24-SUPER-003`), add `queryClient.clear()` to Super Admin & Collection App logout, and wire `P24-CUST-008` single-flight `/health/live`.

17. **Which fixes need staging database verification?**  
    `P24-BE-001` (dedicated client advisory locks + `770104` split), `P24-BE-002` (batched order/checkout hydration), `P24-BE-003` (outbox polling / `LISTEN-NOTIFY` + tx split), `P24-BE-004` (removing `::text` casts + auth dedupe), `P24-BE-005` (`statement_timeout`, pool sizing, LRU eviction), `P24-BE-006` (`CREATE INDEX CONCURRENTLY` + `EXPLAIN ANALYZE`), `P24-BE-007` (`/centers/metrics` SQL grouping), `P24-BE-008` (dashboard SQL + `center_id` fix), `P24-BE-009` (`generateBills` batching + `BulkCollectionSyncUseCase`), `P24-BE-010` (SQL catalog search + bounded sweeps), and `P24-BE-013` (`SKIP LOCKED` + >100 org pagination).

18. **Which fixes need browser or Android runtime tests?**  
    All 3 web apps need sanitized HAR capture against local staging backend (`:4000`) to verify cold-load counts, StrictMode ticket behavior, SSE fallback, debounce, pagination, and logout cache wipes. Customer App needs physical Android/emulator runtime tests (`app-debug.apk` + stale `app-release.apk` rebuild) for `P24-CUST-001` (`MilkCollectionModuleView`), `P24-CUST-003` (native durable checkout persistence), `P24-CUST-006` (native XHR SSE + PDF download 401 refresh), and Phase 23.5 map/address/checkout E2E. Collection App needs browser/kiosk IndexedDB + multi-tab lock + offline reconnect verification for `P24-COL-001`–`005`.

19. **What are the top 10 most important bugs?**  
    1. `P24-BE-001` (P0) — Pooled `pg_try_advisory_lock` + `770104` collision  
    2. `P24-CUST-001` (P0) — `MilkCollectionModuleView` infinite `useFocusEffect` refetch loop  
    3. `P24-BE-002` (P0) — `BuyerOrderService` `401` / `301` concurrent N+1 storms vs central pool `max: 15`  
    4. `P24-COL-001` (P0) — `useCamera.ts` `600ms` `POST /identity/face/match` storm  
    5. `P24-COL-002` (P0) — `sync-engine.ts` dead `maxRetries: 10` + infinite 403 retry loop  
    6. `P24-CUST-002` (P0) — `useCustomerRealtimeSync` `8s` fallback polling storm (~45 req/min)  
    7. `P24-BE-003` (P1) — `RealtimeEventPublisher` `1s` idle outbox polling + `res.write` inside open tx  
    8. `P24-BE-004` & `P24-BE-006` (P1) — Middleware `4–12` queries + UUID `::text` casts + 13 missing indexes  
    9. `P24-DAIRY-001` (P1) — `FeedInventory` `5` simultaneous GETs per keystroke  
    10. `P24-SUPER-001`, `P24-COL-005` & `P24-CUST-003` (P1) — Missing `queryClient.clear()`, cross-dairy IDB leaks + plaintext `faceEmbedding`, native `localStorage`-only checkout persistence

20. **What is the complete implementation checklist?**  
    See [`DFARM_PHASE24_PRIORITY_FIX_CHECKLIST.md`](DFARM_PHASE24_PRIORITY_FIX_CHECKLIST.md) — organized by app, shared API client, backend endpoints, database/pools, schedulers, cache, security-scope risks, and measurement blockers, with Bug IDs, risk tiers, and staging/Android requirements.

---

> **STOP GATE:** Phase 24 is complete. Do NOT apply fixes until the next implementation phase is authorized.
