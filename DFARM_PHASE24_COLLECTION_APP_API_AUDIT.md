# DFARM – PHASE 24: COLLECTION APP API, OFFLINE & SYNC AUDIT

**Target:** `apps/dfarm-collection-app` (React 19 + Vite 8 SPA PWA with IndexedDB v4, Web Serial/BLE, ONNX YuNet+SFace)  
**Evidence Basis:** **100% static source inspection.** Runtime browser/kiosk Network tab capture: **`BLOCKED`** (Vite `:5175` & backend `:4000` not running; production Render off-limits).

---

## 1. Stack, Entry Points, Routes & QueryClient

- **Stack** (`package.json:1-41`): React `^19.3.1`, Vite `^8.3.6`, React Router `^7.18.5`, `@tanstack/react-query ^5.107.1`, `onnxruntime-web ^1.31.1`, `recharts ^3.10.1`. Deployed via Cloudflare Workers Static Assets (`wrangler.json`). **Not** Expo/Capacitor — browser Web APIs + Service Worker (`public/sw.js`).
- **Entry & StrictMode:** `src/main.tsx:8-34` calls `pwaService.init()`, attaches `window.__DFARM__` in DEV, wraps `<StrictMode><App /></StrictMode>`.
- **`QueryClient` Count:** **1** (`src/App.tsx:16-22`) — `staleTime: 300_000` (5 min), `retry: 1` (inherits `gcTime: 300_000`, `refetchOnMount: true`, `refetchOnWindowFocus: true`, `refetchOnReconnect: true`).
- **Routes** (`src/App.tsx:31-46`): `/login`, `/collection` (primary landing/counter screen — no separate `/dashboard` or `/reports`), `/customers` (F2), `/sessions` (F3), `/devices` (F4), `/sync` (F5), `/settings` (F6 — `general` + `configuration` tabs), `/ledger-feed` (F7). Dead/unimported UI files: `MainNavigation.tsx`, `CustomerLookupModal.tsx`, `OpenSessionModal.tsx`, `CloseSessionModal.tsx`.

---

## 2. API Clients & Transport Mechanisms (7 Paths + Service Worker)

| # | Transport / File | Behavior | Issues |
| --- | --- | --- | --- |
| 1 | `apiRequest` (`src/api/client.ts:334-472`) | `fetch` wrapper; `VITE_API_BASE_URL` → DEV `/api/v1` (Vite proxy default `https://dfarm-backend.onrender.com`) → prod hardcoded Render; `timeoutMs: 30000`; 1 transient GET retry (750ms); 1 post-401 refresh retry (all methods); `inFlightGetRequests` dedupe | **3 duplicate tenant headers** (`X-Dairy-Id`, `X-Dairy-Tenant-Id`, `X-Organization-Id`); `signal: fetchOptions.signal \|\| controller?.signal` (`:380`) drops timeout whenever caller supplies `signal` |
| 2 | Raw `fetch` — `refreshAccessTokenOnce` (`client.ts:204-256`) | Single-flighted via `inFlightTokenRefresh` | **No timeout** (hung refresh deadlocks all 401 callers forever); verifies `deviceId` but **NOT `organizationId`** (`:228`); writes `localStorage` without updating `AuthContext` React state (`:242`) |
| 3 | Raw `fetch` — `ratesApi.downloadRateCharts` (`client.ts:1613-1892`) | Supports HTTP 304 ETag (`If-None-Match`), 45s timeout | Bypasses `notifyNetworkObserver`; `inFlightRateSyncRequests` key missing `token` (`:267,1619`); **center 403 retries as `ORGANIZATION_WIDE` then calls `markInactiveStaleRateCharts(..., cleanCenterId)`** (`:1705-1708,1864`) risking superseding valid center charts; validation catch returns `[]` (`:1858-1860`) |
| 4 | Raw `fetch` — `AuthContext.logout` (`AuthContext.tsx:72-79`) | Fire-and-forget `POST /auth/logout` | No timeout, no tenant headers, **never calls `queryClient.clear()`** |
| 5 | Raw `fetch` — `device-crypto.ts:180,235` | `POST /auth/device/challenge` | No timeout / `AbortController`, no tenant headers |
| 6 | Raw `fetch` — `network-manager.ts:300-325` | 15s timeout probe chain: `/health/live` → `/auth/health` → `/health` | Only tries fallback on network throw (not HTTP 404/500); omits `X-Dairy-Id`/`X-Organization-Id`/`X-Center-Id` |
| 7 | Raw `fetch` — `pwa-service.ts:697,750` | `GET /index.html?_t=...`, `GET /version.json?_t=...` (`no-store`) | No timeout |

- **Service Worker (`public/sw.js:1-425`):** Strict network-only for `/api/*`, `Authorization` requests, `/version.json`, `/sw.js`, non-GET, `port === '4000'` (legacy), `render.com`, `supabase.co` (legacy). Persistent cache-first for `.wasm`/`.onnx` (`dfarm-wasm-models-v1`).

---

## 3. Screen-to-API Map (46 Normalized Unique Backend Endpoints + 6 Asset Paths)

- **`/login`** (`Login.tsx`): `POST /auth/device/challenge`, `POST /auth/operator/otp/request`, `POST /auth/operator/otp/verify`.
- **`/collection`** (`CollectionWorkspace.tsx` — cold load below): manual search fallback `GET /customers?search&organizationId&centerId`; RFID `GET /rfid/lookup/:uid`; Face ID local ONNX → fallback **`POST /identity/face/match` every 600ms**; save milk intake → IDB atomic → `syncEngine.triggerSync()` (`GET /auth/server-time` + `POST /collections/sync/bulk`); Dairy Debit sale → `POST /sales` (or IDB queue); ESP32 registry `GET /devices?centerId=`.
- **`/customers` (F2)** (`CustomerLookup.tsx`): `GET /collections/participation` (refetches on `isNetworkOnline` flap!); manual Sync Directory → `directory-sync`, `face/templates`, `rfid/dairy-debit`, `participation`.
- **`/sessions` (F3)** (`SessionManagement.tsx`): `refreshSession()` + `GET /collections/sessions` on every mount.
- **`/devices` (F4)** (`DeviceDiagnostics.tsx`): no mount HTTP; manual `GET /devices?centerId=` and `pwaService.checkForUpdates(true)`.
- **`/sync` (F5)** (`OfflineQueueView.tsx`): IDB only on mount; Flush → `syncEngine.triggerSync()` (`server-time`, `reconcile-provisional`/`customers/:id/status`, `collections/sync/bulk`, `sales/sync/bulk`).
- **`/ledger-feed` (F7)** (`CustomerLedgerFeedView.tsx`): debounced (220ms) `GET /customers?limit=15`; 4 `useQuery` hooks (`GET /ledger/accounts/:customerId`, `GET /ledger/entries?limit=100&offset=0`, `GET /feed/products?centerId`, `GET /feed/sales?customerId&limit=25`); `POST /feed/sales` (idempotency header + body).
- **`/settings` (F6)** (`SettingsView.tsx`, `ConfigurationPanel.tsx`): `refreshRateCharts()` + `refreshCustomersAndTemplates()`; Quick Rate Publish (`draft` → `submit` → `approve` → `activate` → `refreshRateCharts`); Configuration tab mount → `GET /dairies/:dairyId/measurement-config?centerId=` (redundant with context; Refresh calls it **twice**!).
- **Dead unimported modal** (`CustomerLookupModal.tsx:96`): un-debounced per-keystroke `GET /customers?search=`.
- **Dead API methods** (`client.ts:962,1264,1326,2332`): `GET /customers/:id`, `POST /collections/transactions`, `GET /collections/transactions/recent`, `POST /sync/transactions`.

---

## 4. Cold-Load Analysis (`/collection`) — **14 HTTP Requests** (3-Stage Waterfall)

1. **T=0 Parallel (6):** `GET /health/live` (100ms), `GET /version.json?_t=...`, `GET /collections/sessions/active?deviceId&centerId` (includes `schedule`!), `GET /customers/directory-sync?limit=250&offset=0` (+ extra sequential pages if >250), `GET /rates/sync` (includes `measurementConfig`! or 304), `GET /devices?centerId=` (unpaginated, even if BLE disconnected).
2. **Waterfall #1 after `directory-sync` (2 sequential):** `GET /identity/face/templates` (**unpaginated**, all 128-D embeddings) → `GET /rfid/dairy-debit` (**unpaginated**).
3. **Waterfall #2 after `rates/sync` (6):** `GET /rate-charts` (**unpaginated**), `GET /sales/rates`, `GET /collections/snf-formula`, `GET /dairies/:id/entitlement`, **`GET /auth/server-time?organizationId&centerId` (logical DUP of `activeSession.schedule`)**, **`GET /dairies/:id/measurement-config?centerId=` (logical DUP of `/rates/sync`)**.
- **Conditional extra calls:** if offline queue/provisional/sales non-empty, `syncEngine` 500ms timer fires **`GET /auth/server-time?organizationId=` (no `centerId` — defeats `inFlightGetRequests` dedupe!)** + reconcile + sync POSTs. If active session stale, auto `POST /collections/sessions/close` + `open` (without multi-tab lock!).

---

## 5. CRITICAL Offline, IndexedDB & Sync Engine Findings

- **Durability (good, preserve!):** `saveIntakeAtomically` (`local-storage.ts:523-552`) writes `completed_transactions` + `offline_queue` in one `{ durability: 'strict' }` IDB tx; `markTransactionSynced` (`:563-623`) atomically marks synced & deletes queue entry; idempotency keys preserved across retries (`INTAKE-${uuid}`, `PROV-REG-${uuid}`, `DAIRY-SALE-${uuid}`, `FEED-COL-${uuid}`).
- **Critical Sync Defects:**
  - **Dead `maxRetries: 10` (`sync-engine.ts:48`) + 403 retry fallthrough (`:1153-1172`)** → infinite retry loop every ≤30s (`P24-COL-002`).
  - **Multi-tab lock double-execution (`multi-tab-lock.ts:132-144`)**: `.catch()` around `navigator.locks.request` catches `action()` exceptions and re-runs the entire sync cycle via `executeWithIdbLockOnly` (`P24-COL-003`).
  - **`syncPendingDairySales` (`sync-engine.ts:520-582`)**: unbounded single batch, no `SYNCING` mark, ignores `RETRYABLE` response, swallows 401/403/`DEVICE_BLOCKED` without notifying `networkManager` (`P24-COL-004`).
  - **HTTP 413 split (`sync-engine.ts:1084-1114,849`)**: recurses without lowering `this.config.batchSize` and shares fixed PWA lock key `'sync-batch-commit'` (`firstHalf` releases lock mid-sync) (`P24-COL-004`).
  - **Stuck `PENDING_APPROVAL` polling (`sync-engine.ts:602-608`)**: forces `GET /auth/server-time` + `GET /customers/:id/status` on every `triggerSync()` (`P24-COL-004`).
  - **Missing offline lease gap (`sync-engine.ts:873-880,916`)**: sends `offlineAuthorizationToken: undefined` instead of pausing locally (`P24-COL-004`).
  - **Full directory dump (`client.ts:767-790`)**: reads `metaBefore` but never passes delta cursor (`P24-COL-009`).
  - **6–10+ redundant full `offline_queue` IDB `getAll()` scans per sync cycle** (`sync-engine.ts:593-597,678,719`, `HardwareContext.tsx:1491`).
  - **`cleanupSyncedTransactions` (`local-storage.ts:1871`) never called** → unbounded `completed_transactions` growth.
- **Cross-Dairy IndexedDB & Biometric At-Rest Findings (`P24-COL-005`):**
  - `dairy_debit_cards_cache` keyPath is `cardUid` (no `dairyId`!).
  - `getOfflineQueue`, `getQueueSummary`, `getEligibleQueueItems`, and `resumeAuthPausedTransactions` ignore `dairyId`!
  - `getDairyMilkSalesQueue(dairyId)` ignores `centerId`!
  - `getEncryptedFaceTemplates` / `getPendingRegistrations` leak `centerId: null` records to any center.
  - **`pending_customer_registrations` stores raw plaintext 128-D `faceEmbedding` float array** (`HardwareContext.tsx:2270`), unlike `face_templates_encrypted` (AES-GCM-256).
  - Plaintext operator JWT, `refreshToken`, and `dfarm_station_token` in `localStorage`.

---

## 6. Bug Register (Collection App)

| Bug ID | Sev | Class | Source Path & Lines | Issue Summary & Impact |
| --- | --- | --- | --- | --- |
| `P24-COL-001` | **P0** | DUPLICATE (Storm) | `src/hooks/useCamera.ts:532-573` | Unrecognized face triggers `POST /identity/face/match` every **600ms** (~100 POST/min per face), no cooldown/AbortController |
| `P24-COL-002` | **P0** | DUPLICATE (Loop) | `src/services/sync-engine.ts:48,1153-1172` | `maxRetries: 10` never checked; non-`DEVICE_BLOCKED` 403 falls through to retry → **infinite retry loop** (≤30s) |
| `P24-COL-003` | **P1** | Concurrency | `src/services/multi-tab-lock.ts:132-144` | `.catch()` catches `action()` errors and re-runs entire sync cycle via IDB fallback (2× execution) |
| `P24-COL-004` | **P1** | Sync / Offline | `src/services/sync-engine.ts:520-582,602-608,849,873-916,1084-1114` | Unbounded dairy sales batch swallowing 401/403/`RETRYABLE`; stuck `PENDING_APPROVAL` poll on every `triggerSync`; 413 split doesn't lower `batchSize` & shares `'sync-batch-commit'` lock; missing lease sent anyway |
| `P24-COL-005` | **P1** | Security / Scope | `local-storage.ts:142,677,2344,2600,2671,3444`, `HardwareContext.tsx:2270`, `AuthContext.tsx:64-83`, `CustomerLedgerFeedView.tsx:168-190,299` | Cross-dairy IDB key/query gaps; plaintext 128-D `faceEmbedding`; logout never calls `queryClient.clear()`; 3/4 RQ keys omit `dairyId/centerId/userId`; broad `['feedProducts']` invalidation |
| `P24-COL-006` | **P2** | DUPLICATE / Waterfall | `HardwareContext.tsx:796-826,1127-1198`, `sync-engine.ts:645` | Cold-load logical dupes (`server-time`, `measurement-config`), `sync-engine` omits `centerId` breaking dedupe, 3-stage waterfall, unpaginated downloads |
| `P24-COL-007` | **P2** | Auth / Cache | `src/api/client.ts:267,1619,1705-1708,1858-1864` | `downloadRateCharts`: center 403 → `ORG_WIDE` then supersedes original `cleanCenterId`; skips `notifyNetworkObserver`; missing `token` in dedupe key; catches validation error returning `[]` |
| `P24-COL-008` | **P2** | Reliability | `src/api/client.ts:216,228,242,380` | Refresh lacks timeout, `organizationId` claim check & `AuthContext` sync; caller `signal` drops timeout |
| `P24-COL-009` | **P2** | Sync / Dupes | `client.ts:767-790`, `sync-engine.ts:593-719`, `HardwareContext.tsx:937,1002`, `ConfigurationPanel.tsx:68,123` | Full directory sync ignores delta cursor; 6–10+ full IDB scans/cycle; read-path `refreshSession` runs close/open POST without lock; `ConfigurationPanel` double-fetches `measurement-config` |
| `P24-COL-010` | **P2** | Effects / Dead | `CustomerLookupModal.tsx:96`, `CustomerLookup.tsx:106,132`, `useCamera.ts:660`, `local-storage.ts:1871` | Dead un-debounced modal; `isNetworkOnline` flap refetch; missing `activeCenterId` dep in camera loop; `cleanupSyncedTransactions` never called |
| `P24-COL-011` | **P3** | Minor / Hygiene | `SessionManagement.tsx:21`, `client.ts:357,962,1264,1326,2332`, `sw.js:211-213`, `SettingsView.tsx:189` | F3 opens 2 calls; 3 dup tenant headers; legacy SW checks; hardcoded `IST` defaults; 4 dead API methods; hardcoded DB name in purge |
