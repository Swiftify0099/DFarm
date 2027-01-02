# DFARM – PHASE 24: REACT QUERY, EFFECT & CLIENT CACHE AUDIT

**Scope:** All 4 applications (`@tanstack/react-query` v5 + custom contexts, Zustand stores, IndexedDB, `localStorage`/`sessionStorage`, `useEffect`/`useFocusEffect`).  
**Evidence Basis:** **100% static source inspection.**

---

## 1. Global `QueryClient` Comparison (4 Singletons — No Duplicate `QueryClient`s)

| App | File:Line | `staleTime` | `gcTime` | `refetchOnMount` | `refetchOnWindowFocus` | `refetchOnReconnect` | `retry` | `mutations.retry` | Logout `queryClient.clear()`? |
| --- | --- | ---: | ---: | --- | --- | --- | --- | --- | --- |
| **Customer App** | `src/app/_layout.tsx:30-42` | **`0` (omitted!)** | `300_000` | `true` (default) | `true` *(unwired on RN!)* | `true` *(unwired on RN!)* | `shouldRetrySafeOnlineQuery` (max 2, skips offline/4xx/500/timeout) | `false` | Partial (`clearSensitiveBusinessQueries` exempts `['auth']`!) |
| **Collection App** | `src/App.tsx:16-22` | `300_000` (5m) | `300_000` | `true` (default) | `true` (default) | `true` (default) | `1` | `0` | **NO (0 calls!)** |
| **Dairy Admin** | `src/App.tsx:121-143` | `15_000` (15s) | `300_000` | `true` (default) | `false` | `true` (default) | Skips 400/401/403/404/409/422; `429` & `5xx` once w/ jitter | `0` | Yes (but blocked by timeout-less `await logout()`!) |
| **Super Admin** | `src/App.tsx:91-99` | `30_000` (30s) | `300_000` | `true` (default) | `false` | `true` (default) | **`1` (retries `POST /reports/generate`!)** | `0` | **NO (0 calls!)** |

> **No app forwards React Query's `{ signal }` to `fetch`/`axios`.** Stale requests are never aborted on unmount or filter change.

---

## 2. Detailed Issue Table (Source Path, Hook, Current Config, Effect, Endpoint, Recommended Policy)

| Bug ID | App | Source Path & Hook | Current Config | Actual Effect | Endpoint(s) | Recommended Policy (by Freshness Class) |
| --- | --- | --- | --- | --- | --- | --- |
| `P24-CUST-001` | Customer | `MilkCollectionModuleView.tsx:425-503` (`useSafeFocusEffect`, `AppState`, offline effect) | Entire `useQuery` objects in deps | Infinite `refetch()` loop while focused | `sessions/active`, `transactions`, `measurement-config`, `rate-charts` | Operational live: stable `refetch` ref + `staleTime: 15–30s`; config/charts: `staleTime: 5m` |
| `P24-CUST-004` | Customer | `useAuth.ts:87-99` (`['customers', 'memberships']`) | `staleTime: 0`, missing `customerId`/`dairyId` | Refetched on every screen mount (~35+ callers) | `GET /customers/memberships` | Mostly static config: `staleTime: 5m`, single provider, key `['customers', 'memberships', userId, dairyId]` |
| `P24-CUST-005` | Customer | `useStaffRealtimeSync.ts:131,136` + 5 modules | Dead keys `['staff-dashboard-metrics']`, `['staff-role-home-advances']`, `['staff-role-home-cashbank']` | Match 0 queries → stale KPIs | `/dashboard/metrics`, `/ledger/advances/report`, `/reports/cash-bank-book` | Align invalidations with exact query keys from shared `queryKeys.ts` |
| `P24-CUST-009` | Customer | `RateChartsModuleView.tsx:226` vs `useStaffModuleData.ts:969` | Two keys for `GET /rate-charts` | Duplicate call on module open | `GET /rate-charts` | Mostly static config: single key, `staleTime: 5m` |
| `P24-CUST-011` | Customer | `checkout.tsx:90,373`, `addresses.tsx:103` | `staleTime: 0` on `buyerAddresses` | Refetches every checkout entry + 2-step waterfall | `GET /buyer/addresses` | Frequently changing: `staleTime: 60s` (invalidated on address mutations) |
| `P24-CUST-011` | Customer | `useRegistration.ts:171,236` (`pending-approval.tsx`) | `refetchInterval: 10000` unconditional | Polls forever even when `APPROVED`/`REJECTED` | `GET /customers/:id/status` | Stop polling once terminal status reached |
| `P24-CUST-013` | Customer | 10 keys missing `customerId`/`dairyId` + `queryLifecycle.ts:48` | `['auth', ...]` exempt; missing IDs in `buyerNotifications`, `buyerCheckoutQuote`, `buyerProductDetail`, `farmer-support-*`, `memberships`, `registration-status` | Cross-account cache risk | Multiple | Scope all keys by `[domain, dairyId, centerId?, actorId, ...]` + wipe `['auth']` on logout/401 |
| `P24-CUST-014` | Customer | `apps/dfarm-customer-app/src/app/_layout.tsx:30-42` | Global `staleTime: 0`, `focusManager`/`onlineManager` unwired | Native misses focus/online hooks; web refetches aggressively | All queries | Wire RN `AppState` + connectivity; set safe default `staleTime: 30s` |
| `P24-COL-005` | Collection | `CustomerLedgerFeedView.tsx:168-190,299` | 3/4 keys omit `dairyId`/`centerId`/`userId` (4th omits `userId`); `invalidateQueries(['feedProducts'])` broad | Cross-operator stale data possible; logout doesn't clear | `/ledger/*`, `/feed/*` | Scope keys by `[dairyId, centerId, actorId, ...]`; call `queryClient.clear()` on logout |
| `P24-DAIRY-001` | Dairy Admin | `FeedInventory.tsx:160-241` | `filterKey` includes `search` & `paymentMode` for 5 queries (2 ignore both) | 5 GETs/keystroke | `/feed/*` | Debounce 300ms; split `filterKey` |
| `P24-DAIRY-007` | Dairy Admin | `Dashboard.tsx:203-222` | Missing `showParticipationTable` in `queryKey`; `generalSummary` omits `!isLive` | Stale empty table; polls 60s when SSE live | `/dairy-admin/participation`, `/dashboard/summary` | Include toggle in key; operational live: `staleTime: 15–30s`, poll only when `!isLive && !429` |
| `P24-DAIRY-009` | Dairy Admin | 10 keys for `/staff/centers`, 4 for `/customers`, 3 for `/bills`, ~55 missing `dairyId` | Fragmented ad-hoc keys | Extra GETs per page nav; relies solely on `clear()` | Multiple | Centralize `queryKeys.ts` scoped by `[dairyId, centerId, actorId]` |
| `P24-DAIRY-010` | Dairy Admin | `PaymentRegister:261,277`, `FeedInventory:453-465`, `ReportsHub:336,430,454`, `CustomerDirectory` | Missed invalidations, 11-query blanket invalidate, dup `profit-loss` key, `['customers', dairyId]` vs `['customers']` mismatch | Stale UI or 11× refetch blast | Multiple | Targeted invalidation per mutation |
| `P24-SUPER-001` | Super Admin | `AuthContext.tsx:40-48,56-58,70-73` | 0 calls to `queryClient.clear()` | Cross-operator tenant cache persists in same tab | All Super Admin endpoints | Call `queryClient.clear()` on logout, expiry, and login switch |
| `P24-SUPER-003` | Super Admin | `ReportsPage.tsx:31-45` | `POST /super-admin/reports/generate` inside `useQuery` with `retry: 1` | Auto-retries non-idempotent `POST` | `POST /super-admin/reports/generate` | Use `useMutation` (`retry: 0`) or `retry: false` |
| `P24-SUPER-005` | Super Admin | `DashboardPage`, `DairyListPage`, `DairyDetailPage` + modals | `invalidateQueries` + manual `refetch*()` | Double GETs per mutation | `/dairies`, `/metrics`, `/dairies/:id` | Single invalidation path only |
| `P24-SUPER-007` | Super Admin | 4 keys for `GET /dairies`; `CentralStoreProductsPage:212`; `AmcManagementPage:133` | Fragmented keys, broad `['centralStore']`, dead `superAdminAmcAudit` | Extra fetches / stale audit modal | `/dairies`, `/central-store/*`, `/amc/audit` | Normalize params (omit `'all'`), narrow invalidation, add AMC audit invalidation |

---

## 3. Recommended Freshness-Based Cache Policy Tiers (Do NOT Use One `staleTime` Blindly)

| Data Freshness Tier | Examples | Recommended `staleTime` | Polling / Focus Behavior |
| --- | --- | --- | --- |
| **Real-time / near-real-time** | Active shift session, live collection feed, alerts, SSE-backed KPI counters, support active session | `0–15s` (SSE pushes invalidation) | Poll **only** when SSE disconnected (`30–60s`), pause on hidden tab & HTTP `429` |
| **Operational live data** | Pending approvals, stations/devices, buyer orders, feed stock, tank balances, checkout quote | `15–30s` (checkout quote: `0` on change, `retry: false`) | Targeted invalidation on mutation/SSE; no blanket refocus storms |
| **Frequently changing data** | Customer directory, addresses, notifications, bills list, ledger summary, dairy list | `30–60s` | Invalidate on mutation; keep `placeholderData: keepPreviousData` for paginated lists |
| **Mostly static configuration** | Centers, measurement config, rate charts, SNF formula, permissions catalog, AMC plans, memberships, categories | `5–15 min` (with ETag/304 where available) | Refresh on explicit edit, scope switch, or version event |
| **Historical / read-only data** | Closed billing periods, finalized payroll/bonus, settled bills, completed report snapshots, audit history | `10–30 min` (immutable snapshots: `Infinity` until manual refresh) | Never auto-poll |

---

## 4. `useEffect` / `useFocusEffect` High-Risk Inventory

- **Infinite loop (`P24-CUST-001`):** `MilkCollectionModuleView.tsx:425-503` (4 `useQuery` objects in deps).
- **StrictMode resets / races:**
  - Dairy Admin `AuthContext.tsx:109` (`lastCheckedAt` local closure var, resets on StrictMode remount).
  - Dairy Admin `useDairyAdminRealtimeEvents.ts:115` (un-aborted ticket POST fires 2× in StrictMode).
  - Super Admin `useSuperAdminRealtimeEvents.ts:55,110,305` (shared `isCancelledRef` reset by mount 2 allows stale mount 1 ticket response to open doomed `EventSource`).
  - Collection App `HardwareContext.tsx:1479` (StrictMode cleanup destroys/recreates `syncEngine` & `networkManager`, re-firing `/health/live`).
- **Missing / stale deps:**
  - Collection App `useCamera.ts:660` (missing `activeCenterId` in frame-loop effect).
  - Dairy Admin `useDairyAdminRealtimeEvents.ts:283` (missing `user?.dairyId`).
  - Customer App `addresses.tsx:108,125` (unstable `[]` fallback churns effect while loading; guarded by `!== null`).
- **Network-flap refetch:** Collection App `CustomerLookup.tsx:106,132` (`isNetworkOnline` triggers participation GET on flap).
