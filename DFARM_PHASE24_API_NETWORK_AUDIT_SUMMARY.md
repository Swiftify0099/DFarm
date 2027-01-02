# DFARM – PHASE 24: COMPLETE FOUR-APP API NETWORK AUDIT SUMMARY

**Repository:** `Swiftify0099/DFarm`  
**Phase:** 24 — **AUDIT-ONLY** (Zero source code, DB schema, scheduler, or config modifications performed)  
**Audit Date:** 2027-01-02 (IST)  
**Evidence Basis:** **100% static source inspection** + read-only environment/git inspection. **Runtime HTTP/Network-tab capture, Android logcat capture, PostgreSQL `EXPLAIN ANALYZE`, and latency percentiles (p50/p75/p95/p99) are `BLOCKED` / `NOT MEASURED`** (see §2 and [`DFARM_PHASE24_PERFORMANCE_BASELINE.md`](DFARM_PHASE24_PERFORMANCE_BASELINE.md)).

---

## 0. Git Safety & Baseline Record

| Item | Value |
| --- | --- |
| Current Branch | `fix/category-aware-milk-measurement-parity` |
| HEAD Commit | Started at `3971c46822c90bee8ab5311a208f587cf082b7a1`; **externally advanced** during audit to `84f600ccdbf5253351593be1336ed677904a16e2` (`fix: implement buyer address map and checkout flow with error handling` — committing the Phase 23.5 WIP plus `error-handler.ts` and `checkoutFlow.ts` updates) |
| `origin/main` Commit | `3971c46822c90bee8ab5311a208f587cf082b7a1` (ahead `0` / behind `0`) |
| Remote | `origin https://github.com/Swiftify0099/DFarm.git` |
| Staged Changes | None (0 files) |
| Unstaged Modified Files | **13 files** (preserved untouched — Phase 23.5 WIP in `apps/dfarm-customer-app/*` and `services/backend/src/presentation/routes/buyer-catalog.routes.ts` + 3 `dist/` artifacts) |
| Untracked Files | **9 files** (preserved untouched — 7 `DFARM_PHASE23_5_*.md`, `addressGeocoding.ts`, `phase23-5-address-checkout-integration.test.mjs`) |
| Git Operations Prohibited | No branch switch, reset, clean, stash, rebase, merge, commit, push, deploy, delete, or overwrite performed |

### Pre-Existing User Work Observed (Preserved Unchanged)
- `apps/dfarm-customer-app/.env.example`, `package.json`
- `apps/dfarm-customer-app/src/app/(buyer)/addresses.tsx`, `checkout.tsx`
- `apps/dfarm-customer-app/src/components/buyer/BuyerAddressMap.tsx`, `BuyerAddressMap.native.tsx`, `buyerMapBridge.ts`
- `apps/dfarm-customer-app/src/features/buyer/addressGeocoding.ts` (untracked)
- `apps/dfarm-customer-app/src/test/buyer-map-config.test.ts`, `phase23-checkout-and-animation.test.ts`
- `services/backend/src/presentation/routes/buyer-catalog.routes.ts` (+ 3 rebuilt `dist/` files)
- `services/backend/tests/phase23-5-address-checkout-integration.test.mjs` (untracked)
- 7 `DFARM_PHASE23_5_*.md` reports (untracked)

### Prior Phase Context (21, 22, 23, 23.1–23.5)
- **Phase 21** (`DFARM_PHASE21_PRODUCTION_READINESS.md`): `78/78` offline `pg-mem` pass; real PG17 staging & Union Bank smoke test `BLOCKED`.
- **Phase 22** (`DFARM_PHASE22_FINAL_OPERATIONAL_SIGNOFF.md`): Fixed Customer App `refetchOnMount: 'always'` + focus burst in Farmer tabs (`useCollection`, `useLedger`, `useBills`); noted `modules/dashboard/*` unmounted dead code; live p50/p95 `NOT VERIFIED`.
- **Phase 23–23.2** (`DFARM_PHASE23_2_FINAL_SIGNOFF.md`): Added atomic checkout tx, `GET /buyer/checkouts/by-idempotency/:idempotencyKey`, migrations `089`/`090`, `BuyerStockCompensationService` (`770106`), and `pg-mem` rollback fidelity.
- **Phase 23.3–23.4** (`DFARM_PHASE23_4_FINAL_SIGNOFF.md`): Flagged missing auto-migration hazard (`server.ts` / `render.yaml`), `503 SCHEMA_MIGRATION_REQUIRED` fix, stale idempotency key reuse fix, and Render free-tier cold-start >45s timeout risk.
- **Phase 23.5** (untracked WIP): Fixed `buyer-catalog.routes.ts:84-94` `globalCustomerId` mismatch check, added `addressGeocoding.ts` with 400ms debounce + 10s timeout + sequence guard, gated `checkout.tsx` quote on `addressesQuery.isSuccess`, added `gm_authFailure` & `Retry Map`, and flagged shared/unrestricted Google Maps key.

---

## 1. Executive Architecture & Key Metrics

| Metric | Value (Static Verified) | Basis |
| --- | --- | --- |
| Applications Audited | **4** (`apps/dfarm-customer-app`, `apps/dfarm-collection-app`, `apps/dfarm-dairy-admin`, `apps/dfarm-super-admin`) + `services/backend` + `packages/*` | Source |
| Primary API Clients | **4** (1 Axios + 3 `fetch` wrappers) | Source |
| Total Transport Mechanisms (incl. raw `fetch`, SSE, XHR, downloads, maps, geocoder) | **28** (`10` Customer + `7` Collection + `8` Dairy Admin + `3` Super Admin) | Source |
| `QueryClient` Singletons | **4** (exactly `1` per app — no duplicate `QueryClient` instances) | Source |
| Normalized Unique Backend Endpoints Referenced Across 4 Apps | **512** (`217` Customer + `46` Collection + `328` Dairy Admin + `105` Super Admin; union = `512`) | Script-verified (`:param` normalized) |
| Shared Endpoints Across All 4 Apps | **3** (`GET /dairies/:id/measurement-config`, `POST /auth/logout`, `POST /auth/refresh-token`) | Script-verified |
| Shared Endpoints Across 3+ Apps | **19** | Script-verified |
| Total Mounted Backend Express Route Registrations | **730** (`697` unique handlers + `25` `/collection/*` alias + `2` `/settings/snf-formula` alias + `6` root HTML/JS routes) | Source |
| Unmounted Dead Backend Route Files | **10** (incl. `modules/dashboard`, `modules/ledger`, `modules/reports`, `modules/sync` `deviceRouter`) | Source |
| Database Migrations (`supabase/migrations`) | **89** SQL files (`001`–`090`, duplicate `031` quarantined as `MANUAL_REVIEW_REQUIRED`) | Source |
| Total Cataloged Findings | **50** (`6` P0, `23` P1, `17` P2, `4` P3) — grouped cleanly by app/layer | Source |

---

## 2. Runtime Capture & Safety Status

| Check | Status | Detail |
| --- | --- | --- |
| Local Backend (`:4000`) | **NOT RUNNING** | No process listening on TCP `4000` |
| Dairy Admin (`:5174`) / Super Admin (`:5173`) / Collection (`:5175`) | **NOT RUNNING** | No Vite dev servers listening |
| Customer App Expo/Metro (`:8081`) | RUNNING (existing user process) | PID `22416` — left untouched; existing `node --test` PID `23028` left untouched |
| Android Device / Emulator | **BLOCKED** | `adb devices` returned `0` devices; `emulator` binary not installed |
| Local PostgreSQL / `psql` / `pg_isready` | **BLOCKED** | Not installed locally; root `.env` `DATABASE_URL` points to remote Supabase pooler (`aws-1-ap-northeast-2.pooler.supabase.com:6543`) — off-limits for synthetic load/`EXPLAIN ANALYZE` |
| Live API Target in `.env` Files | **OFF-LIMITS** | Points to `https://dfarm-backend.onrender.com/api/v1` (production Render backend) — zero traffic sent |
| Browser DevTools Network / HAR Capture | **BLOCKED** | No local isolated backend + web runtime running; production traffic prohibited |
| Latency Percentiles (`p50/p75/p95/p99`) | **NOT MEASURED** | Static code-level query/call estimates reported separately |

> Note: Existing `services/backend/dist/server.js` exists, and Docker client is installed (daemon not started in this audit). Bringing up an isolated local PG17 + backend + Vite/Android runtime is reserved for the follow-up measurement/remediation phase.

---

## 3. Severity Breakdown

| Severity | Count | Headline Themes |
| --- | ---: | --- |
| **P0** | **6** | `MilkCollectionModuleView` `useFocusEffect` refetch loop; pooled `pg_try_advisory_lock` + `770104` key collision; `BuyerOrderService` N+1 (`401` / `301` concurrent queries vs central pool `max: 15`); Collection App `600ms` face match POST storm; Collection App infinite sync retry loop (`maxRetries` dead code); Customer App `8s` SSE fallback polling storm (`~45 req/min`) |
| **P1** | **23** | `FeedInventory` `5 req/keystroke`; `RealtimeEventPublisher` `1s` idle outbox poll + `res.write` inside open tx; middleware `4–12` DB queries + UUID `::text` casts + duplicate buyer lookup; pool `60s` timeout / no `statement_timeout` / no LRU eviction / leak on shutdown; 13 missing indexes; `/centers/metrics` `1+4N` N+1; `/dashboard/*` 20–25 sequential queries + `center_id` gap; `generateBills` / `sync/bulk` O(N) storms; unbounded sweeps & JS catalog filtering; native `localStorage`-only checkout persistence; `useAuth` `staleTime: 0` across 35+ mounts; dead invalidation keys; native XHR/download auth bypass; refresh timeout/race; Collection App `multi-tab-lock` double execution & cross-dairy IDB leaks & plaintext `faceEmbedding`; Dairy Admin full-tenant `/bills` & `/payments`, no global timeout, `Date.now()` idempotency keys, SSE storms, silent `limit: 100` truncation; Super Admin missing `queryClient.clear()`, stale session after refresh, non-idempotent `POST` inside `useQuery`, unpaginated lists; security-scope/webhook/map-key risks |
| **P2** | **17** | Staff Home dup `/health/live`; Rate Charts dup `/rate-charts`; Farmer Home wasted/oversized payloads; checkout waterfall & reorder sequential loop; un-debounced searches across all 4 apps; Collection App cold-load dupes & `downloadRateCharts` 403 bug; Dairy Admin `Dashboard.tsx` missing `showParticipationTable` key + SSE-blind polling + 10-key `/staff/centers` fragmentation; Super Admin modal double-refetches & 4-key `/dairies` fragmentation; no HTTP compression, `rawBody` memory doubling, missing `Cache-Control: no-store`, duplicate route mounts, sync disk I/O |
| **P3** | **4** | Minor prewarm/unused calls, dead files (`dairy-indexeddb.ts`, `storage.ts`, unused API methods), redundant headers (`X-Dairy-Id`/`X-Dairy-Tenant-Id`/`X-Organization-Id`, `Content-Type` on `GET`), minor logging/constructor-timer/UI hygiene |

*(Exact Bug ID cross-reference for every item is in [`DFARM_PHASE24_PRIORITY_FIX_CHECKLIST.md`](DFARM_PHASE24_PRIORITY_FIX_CHECKLIST.md).)*

---

## 4. Top 10 Most Important Bugs

1. **`P24-BE-001` (P0)** — Pooled `pg_try_advisory_lock`/`unlock` + lock key `770104` collision (`PlatformSchedulerCoordinator.ts:247-274,384`, `ShiftSessionScheduler.ts:18`)
2. **`P24-CUST-001` (P0)** — `MilkCollectionModuleView.tsx:425-503` infinite `useFocusEffect` refetch loop (entire `useQuery` objects in deps)
3. **`P24-BE-002` (P0)** — `BuyerOrderService.ts:1072-1130` N+1 storms (`401` queries on `/buyer/checkouts`, `301` concurrent on `/dairy-store/orders` & `/central-store/orders` vs central pool `max: 15`)
4. **`P24-COL-001` (P0)** — `useCamera.ts:532-573` continuous `POST /identity/face/match` every `600ms` (~100 POST/min per unrecognized face)
5. **`P24-COL-002` (P0)** — `sync-engine.ts:48,1153-1172` dead `maxRetries: 10` + 403 falling through to infinite retry loop (≤30s)
6. **`P24-CUST-002` (P0)** — `useCustomerRealtimeSync.ts:397-408` `8s` fallback polling storm (~6 GETs/8s = ~45 req/min per client when SSE drops)
7. **`P24-BE-003` (P1)** — `RealtimeEventPublisher.ts:228-234,800-844` `1s` idle outbox polling across every tenant DB + `res.write()` inside open DB tx
8. **`P24-BE-004` / `P24-BE-006` (P1)** — Middleware `4–12` DB queries + index-defeating UUID `::text` casts + missing indexes on `buyer_payment_transactions`, `buyer_inventory_reservations`, `buyer_refunds`, `milk_collections`, `dashboard_events_outbox`
9. **`P24-DAIRY-001` (P1)** — `FeedInventory.tsx:160-241,957` un-debounced `5` simultaneous API calls per keystroke (incl. 2 endpoints ignoring `search`/`paymentMode`)
10. **`P24-SUPER-001` / `P24-COL-005` / `P24-CUST-003` (P1)** — Missing `queryClient.clear()` in Super Admin & Collection App logout + cross-dairy IDB leaks & plaintext `faceEmbedding` in Collection App + `localStorage`-only pending checkout `idempotencyKey` on native Android/iOS

---

## 5. Complete Phase 24 Report Index

1. [`DFARM_PHASE24_API_NETWORK_AUDIT_SUMMARY.md`](DFARM_PHASE24_API_NETWORK_AUDIT_SUMMARY.md) *(this report)*
2. [`DFARM_PHASE24_CUSTOMER_APP_API_AUDIT.md`](DFARM_PHASE24_CUSTOMER_APP_API_AUDIT.md)
3. [`DFARM_PHASE24_COLLECTION_APP_API_AUDIT.md`](DFARM_PHASE24_COLLECTION_APP_API_AUDIT.md)
4. [`DFARM_PHASE24_DAIRY_ADMIN_API_AUDIT.md`](DFARM_PHASE24_DAIRY_ADMIN_API_AUDIT.md)
5. [`DFARM_PHASE24_SUPER_ADMIN_API_AUDIT.md`](DFARM_PHASE24_SUPER_ADMIN_API_AUDIT.md)
6. [`DFARM_PHASE24_DUPLICATE_API_REQUEST_MATRIX.md`](DFARM_PHASE24_DUPLICATE_API_REQUEST_MATRIX.md)
7. [`DFARM_PHASE24_SLOW_ENDPOINTS_REPORT.md`](DFARM_PHASE24_SLOW_ENDPOINTS_REPORT.md)
8. [`DFARM_PHASE24_BACKEND_DATABASE_LOAD_AUDIT.md`](DFARM_PHASE24_BACKEND_DATABASE_LOAD_AUDIT.md)
9. [`DFARM_PHASE24_REACT_QUERY_CACHE_AUDIT.md`](DFARM_PHASE24_REACT_QUERY_CACHE_AUDIT.md)
10. [`DFARM_PHASE24_BACKGROUND_JOBS_AND_POLLING.md`](DFARM_PHASE24_BACKGROUND_JOBS_AND_POLLING.md)
11. [`DFARM_PHASE24_API_PAYLOAD_SIZE_AUDIT.md`](DFARM_PHASE24_API_PAYLOAD_SIZE_AUDIT.md)
12. [`DFARM_PHASE24_API_SECURITY_SCOPE_AUDIT.md`](DFARM_PHASE24_API_SECURITY_SCOPE_AUDIT.md)
13. [`DFARM_PHASE24_PERFORMANCE_BASELINE.md`](DFARM_PHASE24_PERFORMANCE_BASELINE.md)
14. [`DFARM_PHASE24_PRIORITY_FIX_CHECKLIST.md`](DFARM_PHASE24_PRIORITY_FIX_CHECKLIST.md)
15. [`DFARM_PHASE24_FINAL_AUDIT_SIGNOFF.md`](DFARM_PHASE24_FINAL_AUDIT_SIGNOFF.md)
