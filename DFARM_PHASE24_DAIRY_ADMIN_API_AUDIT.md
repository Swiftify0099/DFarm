# DFARM – PHASE 24: DAIRY ADMIN WEB API & NETWORK AUDIT

**Target:** `apps/dfarm-dairy-admin` (React 19 + Vite 8 + TanStack Query v5 SPA)  
**Evidence Basis:** **100% static source inspection.** Runtime browser DevTools capture: **`BLOCKED`** (Vite `:5174` & backend `:4000` not running; production Render off-limits).

---

## 1. Stack, Entry Points, StrictMode & QueryClient

- **Stack** (`package.json:1-41`): React `^19.3.1`, Vite `^8.3.6`, React Router `^7.18.5`, `@tanstack/react-query ^5.107.1`, Recharts `^3.10.1`, Tailwind CSS `^4.3.5`. No Axios, Zustand, Redux, SWR, or Service Worker.
- **StrictMode:** **ENABLED** (`src/main.tsx:7-13`) — double-invokes dev mount effects (causing double `POST /dairy-admin/events/ticket` & `GET /auth/dairy-admin/me` resets).
- **`QueryClient` Count:** **1** (`src/App.tsx:121-143`) — `staleTime: 15000`, `gcTime: 300000` (default), `refetchOnMount: true`, `refetchOnWindowFocus: false`, `refetchOnReconnect: true`, `retry`: skips `400/401/403/404/409/422`, retries `429` & `5xx`/network once with backoff+jitter (`429` respects `Retry-After` capped 60s), `mutations.retry: 0`.
- **Vite Proxy:** `vite.config.ts:103-135` proxies `/api` via `scripts/vite-api-proxy.mjs` (240s timeout, retries bodyless `GET/HEAD/OPTIONS` up to 2×, **default target `https://dfarm-backend.onrender.com`** if `VITE_API_PROXY_TARGET` unset).
- **Auth Storage:** AES-GCM-256 encrypted `sessionStorage` (`dfarm_admin_sec_session_v1`) with non-extractable WebCrypto key in IDB `dfarm_admin_web_keystore_v1` (good!). Dead 432-line file `src/services/dairy-indexeddb.ts` is unused & actively deleted.

---

## 2. API Clients & Transport Mechanisms (8 Paths)

| # | Transport / File | Notes / Key Issues |
| --- | --- | --- |
| 1 | `authorizedFetch`/`apiRequest` (`src/api/client.ts:724-935`) | **NO global request timeout** (only OCR sets 180s!); **post-resolution 401 refresh race** (doesn't compare sent vs rotated token); sends 3 dup tenant headers + `Content-Type: application/json` on `GET`; `Object.assign(headers, customHeaders)` fails on `Headers`/tuples; in-flight GET dedupe skipped when `signal` passed; **0 queries pass `{ signal }`** |
| 2 | Raw `fetch` — auth OTP/verify/context (`api/index.ts:384-560`) | No timeout, no `X-Request-Id` |
| 3 | Raw `fetch` — logout (`api/index.ts:836`) | No timeout, no `X-Client-App`; `AuthContext.tsx:264-270` **`await`s it BEFORE `queryClient.clear()`/`setUser(null)`** |
| 4 | Raw `fetch` — invitations (`api/index.ts:3476-3501`) | No timeout, no `X-Request-Id`, no `X-Client-App` |
| 5 | Raw `fetch` — `AccountDeletionPage.tsx:63,106,162,215` | No timeout, no offline guard, no `X-Client-App` |
| 6 | Raw `fetch` — `RateChartManagement.tsx:508` | `GET /health/live` on every switch to `VISION_OCR` mode, no timeout |
| 7 | SSE `EventSource` (`useDairyAdminRealtimeEvents.ts:115-160`) | `POST /dairy-admin/events/ticket` (no abort, 2× in StrictMode) → `EventSource` (`/dairy-admin/events`); **never pauses when offline/hidden**; unthrottled 1 event → 3–5 GETs; missing `user?.dairyId` dep |
| 8 | OCR SSE + Polling Fallback (`api/index.ts:1676-1844`) | `POST /rate-charts/ocr-jobs/sse-ticket` → stream; if dropped, `while (true)` **polls every `1500ms`** up to 180s (~120 GETs) |

- **Unencoded path params:** `api/index.ts:2651-2730,3014` interpolate `${batchId}`, `${customerId}`, `${itemId}`, `${payoutId}`, `${id}` without `encodeURIComponent`.
- **Total unique normalized endpoints:** **328** (330 raw listings before `:param` normalization — covers Auth, Dashboard/Realtime, Customers/Buyers/Biometrics/RFID, Collections/Quality/Rate Charts, Config/Staff/Audit/Notifications, Devices/EKOMILK Calibration, Ledger/Advances/Bonus/Billing/Payments, Feed, Milk Sales/Bulk Dispatch/Tank Inventory, Dairy Store/Orders, Reports, Support, HR Employees/Attendance/Payroll).

---

## 3. Dashboard Cold-Load Deep Dive (`/dashboard`)

**15 HTTP requests on sessionStorage hydration (14 post-login; 16–17 in StrictMode dev)** — 15 unique endpoints, 1 sequential waterfall (`POST /events/ticket` → `EventSource`):
1. `GET /auth/dairy-admin/me` (`AuthContext.tsx:107`; `lastCheckedAt` local var resets on StrictMode remount; farmer `getMe` fires 2 calls)
2. `GET /notifications` (`Header.tsx:37`) — **60s poll, ignores SSE `isLive` & `429`**
3. `GET /devices` (`Header.tsx:45`) — **60s poll, ignores SSE `isLive` & `429`**
4. `GET /customers/pending?organizationId=` (`Sidebar.tsx:139`) — **45s poll, ignores SSE `isLive` & `429`**
5. `GET /dairy-store/access` (`Sidebar.tsx:151`)
6. `POST /dairy-admin/events/ticket` (`useDairyAdminRealtimeEvents.ts:115`) — **2× in StrictMode dev**
7. `GET /dairy-admin/events?ticket=...` (SSE)
8. `GET /staff/centers` (`Dashboard.tsx:129`)
9. `GET /dairy-admin/metrics` (`Dashboard.tsx:143`, 30s fallback poll)
10. `GET /dairy-admin/centers/metrics` (`Dashboard.tsx:161`, 30s fallback poll; **backend `1+4N` N+1!**)
11. `GET /dairy-admin/collections/feed?limit=25` (`Dashboard.tsx:173`, 30s fallback poll)
12. `GET /dairy-admin/sessions` (`Dashboard.tsx:189`, 30s fallback poll)
13. `GET /dairy-admin/participation?includeCustomers=false` (`Dashboard.tsx:203`, 60s fallback poll; **missing `showParticipationTable` in `queryKey`!**)
14. `GET /dashboard/summary` (`Dashboard.tsx:216`) — **60s poll ALWAYS (missing `!isLive` guard!)**
15. `GET /reports/collection-trends?days=14` (`Dashboard.tsx:225`, 60s fallback poll)

> Even with SSE **healthy**, Dairy Admin keeps firing **4 polling GETs/min** (`notifications`, `devices`, `pending`, `summary`) + **3–5 GETs per incoming SSE event**.

---

## 4. Pagination, Search Debounce & Cache Fragmentation

- **Zero `useInfiniteQuery`, zero server-side pagination UI anywhere in Dairy Admin.**
  - Unbounded lists across 20+ modules: `/customers`, `/customers/pending`, `/customers/buyers`, `/identity/face/enrollments`, `/rfid*`, `/collections/transactions`, `/collections/sessions`, `/collections/quality/readings`, `/ledger/entries`, `/ledger/advances`, `/bonus/*`, `/bills`, `/payments*`, `/feed/*` (8 endpoints), `/sales*`, `/milk-inventory/*`, `/dairy-store/*`, `/devices`, `/notifications`, `/staff`, `/audit`, `/payroll*`, `/support/*`.
  - **Silent truncation bugs (`P24-DAIRY-006`):** `EmployeesDirectory.tsx:168` & `AttendanceManagement.tsx:132,149` hardcode `limit: 100` with no offset/page controls; `Dashboard.tsx:928` slices participation `.slice(0, 50)`.
- **Un-debounced search inputs (no `AbortController`):**
  - **`FeedInventory.tsx:160-241,957`**: **5 simultaneous GETs per keystroke** (incl. `feedCashLedger` & `feedFinancialSummary`, which ignore `search`/`paymentMode`!).
  - **6 other inputs (1 GET/keystroke):** `AdvancesManagement.tsx:409`, `BuyerManagement.tsx:315`, `DairyStoreProducts.tsx:544`, `EmployeesDirectory.tsx:605`, `SupportHelpdesk.tsx:426`, `SupportHelpdesk.tsx:857`.
- **Fragmented duplicate cache keys (`P24-DAIRY-009`):**
  - `GET /staff/centers`: **10 distinct keys** (`dairyCenters`, `centers`, `centersList`, `staffCenters`, `dairyCentersForSupport`, `reportCenters`, `hrAccessibleCenters`, `milkInventoryCenters`, with/without `dairyId`).
  - `GET /customers`: **4 distinct keys**. `GET /bills`: **3**. `GET /payments`, `/staff`, `/sales/rates`, `/reports/cash-bank-book`, `/reports/profit-loss`: **2 each**.
  - **~55+ query keys omit `dairyId`** (relying exclusively on `queryClient.clear()` during auth transitions).

---

## 5. Bug Register (Dairy Admin Web)

| Bug ID | Sev | Class | Source Path & Lines | Summary & Impact |
| --- | --- | --- | --- | --- |
| `P24-DAIRY-001` | **P1** | Storm / No Debounce | `pages/feed/FeedInventory.tsx:160-241,957` | `filterSearch`/`paymentMode` inside shared `filterKey` triggers **5 simultaneous GETs/keystroke** (incl. 2 ignoring both params) |
| `P24-DAIRY-002` | **P1** | Over-fetch / Privacy | `pages/customers/CustomerDetail.tsx:66-70,90-94` | Fetches **ALL** dairy `/bills` & `/payments` and filters by `customerId` in JS; keys never invalidated |
| `P24-DAIRY-003` | **P1** | Reliability / Auth | `src/api/client.ts:768-817,846,862-875`, `AuthContext.tsx:264-270`, `api/index.ts:836` | No global timeout in `authorizedFetch`; post-resolution 401 refresh race; `await logout()` blocks `queryClient.clear()` on timeout-less fetch |
| `P24-DAIRY-004` | **P1** | SSE Storm | `hooks/useDairyAdminRealtimeEvents.ts:60-81,115,175-187,283` | StrictMode 2× ticket POST; 1 event → 3–5 unthrottled GETs; retries forever offline/hidden; missing `user?.dairyId` dep |
| `P24-DAIRY-005` | **P1** | Duplicate Write Risk | `AdvancesManagement.tsx:88,159`, `CashBankBook.tsx:56`, `AnnualBonusManagement.tsx:307,376`, `MilkSalesAndDispatch.tsx:120,150,203,229,268`, `MilkTankInventoryTab.tsx:117,134,152,171` | `Date.now()` idempotency keys generated inside `mutationFn` (new key on every retry/double-click) |
| `P24-DAIRY-006` | **P1** | Truncation / Unbounded | `EmployeesDirectory.tsx:168`, `AttendanceManagement.tsx:132,149`, `Dashboard.tsx:928` + 20+ modules | Zero server pagination UI; hardcoded `limit: 100` (HR) & `.slice(0,50)` silently drop rows |
| `P24-DAIRY-007` | **P2** | Cache / Poll Bug | `pages/dashboard/Dashboard.tsx:203-222,251-253` | Missing `showParticipationTable` in `queryKey` (stale empty table!); `generalSummary` polls 60s even with SSE live; Refresh only refetches `metrics` |
| `P24-DAIRY-008` | **P2** | Polling | `Header.tsx:37-51`, `Sidebar.tsx:139-145`, `DeviceManagement.tsx:108` | 429/SSE-blind polling (`notifications` 60s, `devices` 60s, `pending` 45s, `stations` 15s) |
| `P24-DAIRY-009` | **P2** | Fragmentation | Multiple pages (see §4) | `/staff/centers` **10 keys**, `/customers` **4 keys**, `/bills` **3**, ~55 keys missing `dairyId` |
| `P24-DAIRY-010` | **P2** | Invalidation | `PaymentRegister.tsx:114,261,277`, `CustomerDirectory`/`PendingApprovals`/`FaceEnrollmentList`/`RfidManagement`, `ReportsHub.tsx:336,430,454`, `FeedInventory.tsx:453-465`, `DairyOrdersPage.tsx:81-82`, `MilkSalesAndDispatch.tsx:154,255,274` | Missing batch/customer invalidations; mismatched `['customers', dairyId]` vs `['customers']`; dup `profit-loss` key; 11 invalidations per feed mutation; cross-tab coupling |
| `P24-DAIRY-011` | **P2** | No Debounce / Poll | `AdvancesManagement:409`, `BuyerManagement:315`, `DairyStoreProducts:544`, `EmployeesDirectory:605`, `SupportHelpdesk:426,857`, `api/index.ts:1788-1844`, `AuthContext.tsx:109` | 6 un-debounced searches; OCR `1500ms` polling fallback (~120 GETs); `lastCheckedAt` resets in StrictMode |
| `P24-DAIRY-012` | **P3** | Minor / Dead | `FeedInventory.tsx:256-260`, `dairy-indexeddb.ts`, `DairyProfile.tsx:127,176`, `RateChartManagement.tsx:504,1222`, `api/client.ts:696,707-714`, `api/index.ts:2651-2730,3014` | Repeated `deleteDatabase`; dead 432-line file; dead `dairyMeasurementConfig` invalidation; 3 dup tenant headers + `Content-Type` on GET; unencoded path params; `Object.assign` bug |
