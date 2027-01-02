# DFARM – PHASE 24: SUPER ADMIN WEB API & NETWORK AUDIT

**Target:** `apps/dfarm-super-admin` (React 19 + Vite 8 + TanStack Query v5 SPA)  
**Evidence Basis:** **100% static source inspection.** Runtime browser DevTools capture: **`BLOCKED`** (Vite `:5173` & backend `:4000` not running; production Render off-limits).

---

## 1. Stack, Entry Points, StrictMode & QueryClient

- **Stack** (`package.json:1-48`): React `^19.3.1`, Vite `^8.3.6`, React Router `^7.18.5`, `@tanstack/react-query ^5.107.1`, Recharts `^3.10.1`, `@googlemaps/js-api-loader ^2.1.3`. No Axios, Zustand, Redux, SWR, or Service Worker.
- **StrictMode:** **ENABLED** (`src/main.tsx:7-9`) — double-invokes dev effects in `AuthContext`, `useSuperAdminRealtimeEvents`, `ActivationPage`, `DairyLocationPicker`.
- **`QueryClient` Count:** **1** (`src/App.tsx:91-99`) — `staleTime: 30000`, `retry: 1`, `refetchOnWindowFocus: false` (inherits `gcTime: 300000`, `refetchOnMount: true`, `refetchOnReconnect: true`, `mutations.retry: 0`).
- **Routes** (`src/App.tsx:157-209`): 4 public (`/login`, `/activate`, `/privacy`, `/privacy-policy`) + 18 lazy authenticated components across 20 paths (`ProtectedRoute` supports `requiredPermission` but `App.tsx:174` passes none).
- **Session Storage:** `sessionStorage` (`dfarm_super_admin_session`) + memory mirror (isolated from Dairy Admin keys).

---

## 2. API Clients & Transport Mechanisms (3 Paths)

| # | Transport / File | Notes / Key Issues |
| --- | --- | --- |
| 1 | `safeFetch` / `authorizedSafeFetch` (`src/api/client.ts:157-298`) | Single module (`2030` lines) exporting `apiClient`, `centralStoreApi`, `centralOrdersApi`; timeout `15000ms` (`60s` `createDairy`, `25s` resend/activate); **overwrites caller `options.signal`** (`:169`); post-resolution 401 refresh race; **refresh does NOT update `AuthContext` React state** (`:242-251`); `getActiveSession` clears session on transient refresh failure (`:392-401`); unguarded `res.json()` (`:1571-2026`); sends literal `'all'` in `getDairies`/`getAdmins`/`getAlerts`; redundant `Content-Type` header on `GET`/`DELETE` |
| 2 | SSE `EventSource` (`useSuperAdminRealtimeEvents.ts:109-315`) | `POST /super-admin/events/ticket` → `EventSource` `/super-admin/events?ticket=...`; backoff 5s→60s, pauses hidden; **shared `isCancelledRef`** causes StrictMode race (`:55,110,305`); **403 leaves ref null** so every focus/online re-fires ticket POST (`:166-172,272-301`); passes stale `session?.token` after refresh (`:162`) |
| 3 | Google Maps JS SDK (`DairyLocationPicker.tsx:212-298`) | Loads SDK even in `readOnly={true}` mode; Places autocomplete debounced 280ms (good!) |

- **Total unique normalized endpoints:** **105** (104 REST + 1 SSE; 5 unused: `sync-foundation`, `PUT measurement-config`, `PATCH amc/plans/:id/policy`, `GET records/:recordId`, `GET central-store/categories`; 1 test-only: `DELETE /dairies/purge/phone/:phone`).

---

## 3. Dashboard Cold-Load Deep Dive (`/`)

**10 HTTP requests (9 REST + 1 SSE), 3–4 hop waterfall (12+ in StrictMode dev):**
1. **Hop 1 (Auth gate blocks render):** `GET /auth/super-admin/me` (`AuthContext.tsx:38`)
2. **Hop 2 (`AppLayout` + `Topbar`):** `POST /super-admin/events/ticket`, `GET /dairies?status=draft_onboarding` (**unpaginated, `.length` only**), `GET /super-admin/alerts?status=open` (**unpaginated, `.length` only**), `GET /super-admin/support/active`
3. **Hop 3 (SSE + lazy `DashboardPage`):** `GET /super-admin/events?ticket=...`, `GET /super-admin/dashboard/metrics` (backend 8 sequential COUNTs), `GET /super-admin/dashboard/analytics`, `GET /dairies` (**unpaginated, `.slice(0,4)`**), `GET /super-admin/audit` (**unpaginated, `.slice(0,4)`**) *(alerts query deduped with `AppLayout`)*

---

## 4. Pagination, Search Debounce & Cache Audit

- **Only 1 paginated endpoint:** `GET /super-admin/tenants/:dairyId/database/tables/:tableName/records` (`limit` 10/25/50/100). `ClayTable` supports pagination UI, and `DairyListQuery`/`AdminListQuery` declare `page`/`pageSize`, **but 0 list pages pass them**. 15+ list endpoints are completely unpaginated (`/dairies`, `/admins`, `/users`, `/alerts`, `/audit`, `/support/*`, `/hardware`, `/amc/*`, `/policies/*`, `/platform/central-store/*`).
- **Search debounce:** Debounced on `DairyListPage` (500ms) & `AdminListPage` (500ms). **Un-debounced server searches (1 GET/keystroke, no abort):** `AuditLogsPage.tsx:24`, `CentralStoreProductsPage.tsx:147`, `TenantDatabaseManagerPage.tsx:65`.
- **Cache key fragmentation:** `GET /dairies` uses **4 incompatible keys** (`['dairies']`, `['dairies','list',{}]`, `['dairies','list',undefined]`, `['dairies','list',{search:'',status:'all',state:'all'}]`). 7 ad-hoc keys live outside `queryKeys.ts`.
- **No N+1 org detail loops** found in Super Admin UI.
- **Polling:** `MonitoringPage.tsx:25` polls `GET /super-admin/health` every `10s` while visible (intentional monitoring); `AppLayout`/`Topbar`/`SupportAccessPage` poll `60s` only when SSE `isDegraded && !isLive` (good!).

---

## 5. Bug Register (Super Admin Web)

| Bug ID | Sev | Class | Source Path & Lines | Summary & Impact |
| --- | --- | --- | --- | --- |
| `P24-SUPER-001` | **P1** | Security / Cache | `src/context/AuthContext.tsx:40-48,56-58,70-73` | **`queryClient.clear()` called 0 times** anywhere in app — multi-tenant cached data persists across operator login switch in same tab |
| `P24-SUPER-002` | **P1** | Auth / Refresh | `src/api/client.ts:242-251,392-401`, `AuthContext.tsx:51-63`, `useSuperAdminRealtimeEvents.ts:162` | Refresh doesn't sync `AuthContext.session` (force-logout on stale `expiresAt`, stale countdown, SSE sends expired JWT); `getActiveSession()` clears session on transient refresh failure |
| `P24-SUPER-003` | **P1** | Non-Idemp Retry | `features/reports/ReportsPage.tsx:31-45`, `src/App.tsx:95` | Non-idempotent **`POST /super-admin/reports/generate`** wrapped in `useQuery` with `retry: 1` (auto-retries failed POST!) |
| `P24-SUPER-004` | **P1** | Unbounded / Over-fetch | `DashboardPage.tsx:77,88`, `AppLayout.tsx:22,29` + 15+ list pages | Full `/dairies` & `/audit` fetched for `.slice(0,4)`; full `draft_onboarding` & `open` alerts fetched for `.length`; 15+ unpaginated endpoints |
| `P24-SUPER-005` | **P2** | DUPLICATE | `DashboardPage:586`+`CreateDairyModal:186`, `DairyListPage:417,424,431`+modals, `DairyDetailPage:1197`+`DairyActivationModal:214` | Modal invalidates AND parent `onSuccess` manually calls `refetch*()` (+1 to +2 extra GETs per action) |
| `P24-SUPER-006` | **P2** | No Debounce | `AuditLogsPage.tsx:24`, `CentralStoreProductsPage.tsx:147`, `TenantDatabaseManagerPage.tsx:65` | Un-debounced server searches (1 GET/keystroke, no abort) |
| `P24-SUPER-007` | **P2** | Cache / Invalidation | `DairyListPage:63`, `DashboardPage:76`, `TenantDatabaseManagerPage:86`, `AdminListPage:66`, `CentralStoreProductsPage:212`, `AmcManagementPage:133` | 4 keys for `GET /dairies`; broad `['centralStore']` invalidation refetches everything on 1 field edit; `['superAdminAmcAudit']` never invalidated |
| `P24-SUPER-008` | **P2** | SSE / Race / Abort | `useSuperAdminRealtimeEvents.ts:55,110,166-172,272-301`, `client.ts:169,265-298` | Shared `isCancelledRef` StrictMode race; 403 re-fires ticket POST on focus/online; post-resolution 401 refresh race; `safeFetch` overwrites caller `signal` |
| `P24-SUPER-009` | **P3** | Hygiene / Minor | `client.ts:472-476,703-706,837-839,1385,1571-2026`, `DairyDetailPage:106-153,653`, `AdminListPage:59-68`, `DairyActivationModal:48`, `CentralStoreProductsPage:141`, `MonitoringPage:25` | Literal `'all'` params; eager hidden tabs & `readOnly` Maps SDK; unguarded `res.json()`; dead `rawToken`; omitted `'platform:admin'` fallback; test purge helper in prod bundle; dead `storage.ts`; unconditional 10s health poll |
