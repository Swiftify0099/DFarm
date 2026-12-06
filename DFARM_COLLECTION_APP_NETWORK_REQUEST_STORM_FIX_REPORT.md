# DFarm Collection App — Network Request Storm Fix Report

**Status:** `FIXED_BUT_RUNTIME_UNVERIFIED` (local automated unit, integration, StrictMode, 11-minute idle simulation, TypeScript, and Vite production build checks are `FIXED_AND_TESTED`; live production deployment and browser DevTools Network retest remain pending per stop rules).

---

## 1. Starting Branch and HEAD

- **Branch:** `fix/deep-audit-problems-1-to-4`
- **Local `HEAD`:** `227367b138e024de44fdd29eaf1565cf9fb2de0d` (`feat: add Vision OCR SSE streaming and configurable timeout support`)
- **Pre-existing uncommitted changes preserved:**
  - `apps/dfarm-collection-app/src/api/client.ts` (in-flight GET deduplication & transient 502/503/504 retry)
  - `apps/dfarm-collection-app/vite.config.ts`
  - `apps/dfarm-collection-app/src/test/proxy-resilience-dedupe.test.ts`
  - Unrelated uncommitted changes in `apps/dfarm-dairy-admin`, `apps/dfarm-super-admin`, `packages/shared-types`, and `services/backend` (all preserved untouched).

## 2. Latest `origin/main` Commit Used

- **`origin/main`:** `227367b138e024de44fdd29eaf1565cf9fb2de0d` (local `HEAD` matched `origin/main`).

---

## 3. Exact Repeated Request Root Causes

1. **`HardwareContext` monolithic startup `useEffect` restarted on `activeSession` updates and StrictMode cycles (`apps/dfarm-collection-app/src/context/HardwareContext.tsx`)**
   - The startup effect previously included `handleResolvedRfidScan` in its dependency array, while `handleResolvedRfidScan` depended on `[activeSession?.dairyId, activeSession?.centerId]`.
   - As soon as `refreshSession()` resolved and populated `activeSession`, `handleResolvedRfidScan` changed identity, tearing down and restarting the entire startup lifecycle (`refreshSession`, `refreshCustomersAndTemplates`, `refreshRateCharts`, `syncEngine.init()`, `networkManager.init()`, and all driver/service subscriptions).
   - Combined with React `StrictMode` (`apps/dfarm-collection-app/src/main.tsx`), the startup lifecycle ran 3+ times on a single cold dashboard load.

2. **`CustomerIdentityPanel` duplicate full-directory & biometric bootstrap (`apps/dfarm-collection-app/src/components/workspace/CustomerIdentityPanel.tsx`)**
   - Lines 71–75 previously invoked `refreshCustomersAndTemplates(activeDairyId, activeCenterId)` on every mount of `CustomerIdentityPanel`, duplicating `HardwareContext`'s bootstrap on initial load (2x under StrictMode) and again on workspace remounts.

3. **Cross-endpoint overlap between `refreshCustomersAndTemplates` and `refreshRateCharts` (`apps/dfarm-collection-app/src/context/HardwareContext.tsx`)**
   - Both `refreshCustomersAndTemplates()` and `refreshRateCharts()` independently called `salesApi.getActiveRates`, `snfFormulaApi.getActiveFormula`, `amcApi.getEntitlement`, and `timeApi.getServerTime`.
   - Calling both on startup (and on `syncCompleted` / `handleAuthChanged`) fired 2x requests per cycle for `/sales/rates`, `/collections/snf-formula`, `/dairies/:id/entitlement`, and `/auth/server-time`.

4. **`syncEngine` firing `server-time` and `syncCompleted` on 0-item sync cycles (`apps/dfarm-collection-app/src/services/sync-engine.ts` & `HardwareContext.tsx`)**
   - `syncEngine.executeSyncCycle()` unconditionally called `timeApi.getServerTime(dairyId)` and fired `syncCompletedListeners` even when there were zero pending provisional registrations, zero queued/waiting collections, and zero pending dairy sales.
   - `HardwareContext`'s `syncCompleted` subscriber unconditionally called `refreshRateCharts()`, `refreshCustomersAndTemplates()`, and `refreshSession()`, turning every `networkManager` `BACKEND_UNREACHABLE -> ONLINE` transition (and `syncEngine.init()`'s 500ms timer) into a full re-bootstrap storm of 10+ API calls.

5. **`NetworkStateManager` listener leaks, untracked startup probe timer, and overlapping forced probes (`apps/dfarm-collection-app/src/services/network-manager.ts`)**
   - `init()` was non-idempotent and attached 4 anonymous arrow listeners (`window.online`, `window.offline`, `window.focus`, `document.visibilitychange`) that `destroy()` could not remove.
   - Repeated `init()` calls (StrictMode + `HardwareContext` restarts) accumulated multiple permanent listeners and untracked 100ms `setTimeout` probes.
   - `checkReachability(true)` bypassed `isChecking`, allowing concurrent forced `/health/live` probes to overlap, and `handleVisibilityEvent` could overwrite `online`'s pending force flag.

6. **`CollectionSyncEngine` non-idempotent `init()` and uncleaned subscription/timer (`apps/dfarm-collection-app/src/services/sync-engine.ts`)**
   - `init()` did not retain the unsubscribe callback returned by `networkManager.subscribeRestored()` or track its 500ms initial sync `setTimeout`, and `destroy()` did not clean them up.

7. **PWA update check bypassing throttle on initial network transition (`apps/dfarm-collection-app/src/context/HardwareContext.tsx`)**
   - `networkManager.subscribeRestored` called `pwaService.checkForUpdates(true)` (bypassing the 30s throttle) right after `pwaService.register()` already checked `/version.json`, causing 2 `/version.json` requests at startup. Changed to `pwaService.checkForUpdates(false)` so initial startup coalesces within the 30s throttle while genuine later recoveries still check.

8. **React Query (`apps/dfarm-collection-app/src/App.tsx`)**
   - Verified `App.tsx` sets `staleTime: 5 minutes`, `retry: 1`, and no `useQuery` hooks override these defaults with aggressive `refetchInterval` or focus polling in `apps/dfarm-collection-app/src`.

---

## 4. Endpoint-to-Caller Inventory (Post-Fix vs. Pre-Fix Initiators)

| Endpoint | Caller File:Line | Trigger | Calls During One Idle Dashboard Load (StrictMode, First 2s: Pre-Fix -> Post-Fix) | Actual Repeat Interval / Cadence |
|---|---|---|---:|---|
| `GET /api/v1/health/live` | `services/network-manager.ts` (`NetworkStateManager.checkReachability`) | Initial 100ms probe + 60s periodic probe (`ONLINE`) / 10s–60s exp backoff (`BACKEND_UNREACHABLE`) + debounced `online`/`focus`/`visibilitychange` | 2 -> **1** | 60s when `ONLINE` (11 calls over 10m idle); 10s→20s→40s→60s backoff when unreachable |
| `GET /api/v1/collections/sessions/active` | `api/client.ts` (`sessionsApi.getActiveSession`) <- `context/HardwareContext.tsx` (`fetchAuthorizedActiveSession`) | Authenticated scope bootstrap, manual session actions, post-sync when collections/sales succeed | 3 (4 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/customers/directory-sync` | `api/client.ts` (`customersApi.syncFullDirectory`) <- `context/HardwareContext.tsx` (`refreshCustomersAndTemplates`) | Authenticated scope bootstrap, manual Directory/Settings refresh, post-sync when provisional customers reconcile | 3 (4 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/identity/face/templates` | `api/client.ts` (`identityApi.getFaceTemplates`) <- `context/HardwareContext.tsx` (`refreshCustomersAndTemplates`) | Authenticated scope bootstrap, manual Directory/Settings refresh, post-sync provisional reconciliation | 3 (4 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/rfid/dairy-debit` | `api/client.ts` (`rfidApi.listDairyDebitCards`) <- `context/HardwareContext.tsx` (`refreshCustomersAndTemplates`) | Authenticated scope bootstrap, manual Directory/Settings refresh | 3 (4 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/rates/sync` | `api/client.ts` (`ratesApi.downloadRateCharts`) <- `context/HardwareContext.tsx` (`refreshRateCharts`) | Authenticated scope bootstrap, manual Refresh Rates / Settings refresh | 3 (4 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/rate-charts` | `api/client.ts` (`ratesApi.listDairyCharts`) <- `context/HardwareContext.tsx` (`refreshRateCharts`) | Authenticated scope bootstrap, manual Refresh Rates / Settings refresh | 3 (4 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/sales/rates` | `api/client.ts` (`salesApi.getActiveRates`) <- `context/HardwareContext.tsx` (`refreshRateCharts`) | Authenticated scope bootstrap, manual Refresh Rates / Settings refresh | 6 (8 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/collections/snf-formula` | `api/client.ts` (`snfFormulaApi.getActiveFormula`) <- `context/HardwareContext.tsx` (`refreshRateCharts`) | Authenticated scope bootstrap, manual Refresh Rates / Settings refresh | 6 (8 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/dairies/:id/entitlement` | `api/client.ts` (`amcApi.getEntitlement`) <- `context/HardwareContext.tsx` (`refreshRateCharts`) | Authenticated scope bootstrap, manual Refresh Rates / Settings refresh | 6 (8 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /api/v1/auth/server-time` | `api/client.ts` (`timeApi.getServerTime`) <- `context/HardwareContext.tsx` (`refreshRateCharts`) & `services/sync-engine.ts` (when queue non-empty) | Authenticated scope bootstrap, manual Refresh Rates, or pre-flight of non-empty sync cycle | 7 (10 after 500ms) -> **1** | Event-driven only (0 idle polling) |
| `GET /version.json` | `services/pwa-service.ts` (`PwaManager.checkForUpdates`) | SW registration, 5-minute periodic interval, visibility/focus/online (30s throttle) | 2 -> **1** | Intended 5-minute periodic PWA update check |

---

## 5. `/live` Connection Diagnosis

- **Protocol & Endpoint:** `GET /api/v1/health/live` (standard HTTP JSON liveness check served by `services/backend/src/modules/health/health.routes.ts` -> `HealthController.live`), **not** a WebSocket, SSE (`EventSource`), socket.io, or long-polling stream. There are no WebSocket or `EventSource` connections anywhere in `apps/dfarm-collection-app/src`.
- **Initiator:** `NetworkStateManager.checkReachability()` in `apps/dfarm-collection-app/src/services/network-manager.ts`.
- **Why it repeated excessively:**
  1. `networkManager.init()` was called repeatedly (StrictMode double-mount + `HardwareContext` restarting on `activeSession` state updates) without an `initialized` guard.
  2. Each `init()` attached anonymous `online`/`offline`/`focus`/`visibilitychange` handlers that `destroy()` did not remove, and scheduled an untracked 100ms `setTimeout` probe.
  3. Forced probes (`checkReachability(true)`) did not share an in-flight probe promise, allowing parallel overlapping `/health/live` calls.
- **Fix applied:** `init()` is idempotent, stores bound listener references and `initialProbeTimer`, `destroy()` removes all listeners, cancels all timers, and aborts any active probe controller, concurrent probes (forced or unforced) join a single `inFlightProbe` promise, and `online`/`focus`/`visibilitychange` bursts coalesce via `debounceTimer` while preserving `pendingForceProbe`.

---

## 6. Files Changed

- `apps/dfarm-collection-app/src/services/network-manager.ts` — Idempotent `init()`, tracked listener references, complete listener/timer/abort cleanup in `destroy()`, in-flight probe deduplication (including forced probes), and burst coalescing.
- `apps/dfarm-collection-app/src/services/sync-engine.ts` — Idempotent async `init()` with generation guard, retained `subscribeRestored` unsubscribe and `initialSyncTimer` cleaned up in `destroy()`, no-op fast-return when zero provisional/collection/sale items need syncing, and change-scoped `syncCompleted` payload (`provisionalReconciled`, `salesSynced`).
- `apps/dfarm-collection-app/src/context/AuthContext.tsx` — Added read-only `useOptionalAuth()` helper so `HardwareProvider` coordinates cleanly with `AuthProvider` while remaining standalone-testable.
- `apps/dfarm-collection-app/src/context/HardwareContext.tsx` — Separated long-lived infrastructure lifecycle effect (`[]`-stable deps via `activeSessionRef` / handler refs) from authenticated scope bootstrap effect (`bootstrappedScopeRef` + `resolvedAuthScope`), separated customer/template/debit refresh from rate/SNF/AMC/server-time refresh, added per-scope in-flight deduplication for `refreshCustomersAndTemplates`, `refreshRateCharts`, and `refreshSession`, scoped post-sync refreshes to actual data changes, cleared tenant memory on logout while preserving IndexedDB, and throttled post-restore PWA update check.
- `apps/dfarm-collection-app/src/components/workspace/CustomerIdentityPanel.tsx` — Removed duplicate mount `useEffect` calling `refreshCustomersAndTemplates`; consumes shared `HardwareContext` state.
- `apps/dfarm-collection-app/src/api/client.ts` — Preserved uncommitted in-flight GET deduplication (`inFlightGetRequests`), `inFlightRateSyncRequests`, and transient 502/503/504 GET retry; tightened `dedupeKey` token segment to avoid collision across tokens sharing a signature suffix.
- `apps/dfarm-collection-app/src/test/request-storm-regression.test.tsx` — Added 7 comprehensive test suites covering all 26+ startup, StrictMode, scope, concurrent dedupe, network lifecycle, 11-minute idle simulation, and offline/financial safety requirements.

---

## 7. Before/After Request Measurements

Measured in Vitest + jsdom (`StrictMode`, `<AuthProvider>` + `<HardwareProvider>` + `<CustomerIdentityPanel>`):
- **Before (2s startup -> after 3 focus events -> after 10m idle):** measured directly on the pre-edit working tree (which already had uncommitted `client.ts` GET dedupe).
- **After (2s startup -> after 3 focus events -> after 11m idle):** measured via `src/test/request-storm-regression.test.tsx`.

| Endpoint | Before (Startup 2s / +3 Focus / 10m Idle) | After (Startup 2s / 11m Idle) | Expected Behaviour |
|---|---:|---:|---|
| `directory-sync` | 3 / 4 / 4 | **1 / 1** | Bootstrap/manual/relevant sync only |
| `face/templates` | 3 / 4 / 4 | **1 / 1** | Bootstrap/revocation refresh only |
| `active session` | 3 / 4 / 4 | **1 / 1** | Initial/scope/manual/post-sync-txn refresh |
| `rate-charts` | 3 / 4 / 4 | **1 / 1** | Initial/manual/relevant rate refresh |
| `rates` (`/rates/sync` + `/sales/rates`) | 3 + 6 / 4 + 8 / 4 + 8 | **1 + 1 / 1 + 1** | Relevant config refresh |
| `snf-formula` | 6 / 8 / 8 | **1 / 1** | Relevant config refresh |
| `entitlement` | 6 / 8 / 8 | **1 / 1** | Initial/authorized refresh |
| `server-time` | 7 / 10 / 10 | **1 / 1** | Initial and justified time refresh |
| `dairy-debit cards` | 3 / 4 / 4 | **1 / 1** | Initial/manual relevant refresh |
| `health/live` | 2 / 3 / 13 | **1 / 11–12** | 1 initial + 60s periodic probes (zero overlap/leaks) |
| `version.json` | 2 / 2 / 4 | **1 / 3** | Intended 5-minute PWA update checks |

Request breakdown in the **After** 11-minute idle run:
- **Initial bootstrap requests:** 1 each of `sessions/active`, `directory-sync`, `identity/face/templates`, `rfid/dairy-debit`, `rates/sync`, `rate-charts`, `sales/rates`, `snf-formula`, `entitlement`, `server-time`, plus 1 initial `/health/live` and 1 initial `/version.json`.
- **User-initiated requests:** 0 during idle; manual refreshes (`refreshCustomersAndTemplates`, `refreshRateCharts`, `refreshSession`) still execute on demand.
- **Event-triggered requests:** 0 spurious refreshes from camera/RFID/measurement re-renders, `activeSession` updates, focus bursts, or empty sync cycles.
- **Periodic background requests:** `/health/live` at 60s intervals (11–12 total over 11 min) and `/version.json` at 5-minute intervals (3 total over 11 min).
- **Persistent live connections:** None (0 WebSocket/SSE connections exist in the Collection App).

---

## 8. Tests and Validation Results

All commands executed after the final source edit:

- **`npm --prefix apps/dfarm-collection-app test`** (`vitest run`): **PASSED — 9 test files passed, 29 tests passed, 0 failed** (17.30s):
  - `src/test/biometrics-keystore.test.ts` (1 test)
  - `src/test/proxy-resilience-dedupe.test.ts` (2 tests)
  - `src/test/pwa-sync-and-network.test.ts` (3 tests)
  - `src/test/auth-401-recovery.test.tsx` (2 tests)
  - `src/test/audit-problems-1-to-4-kiosk.test.tsx` (2 tests)
  - `src/test/ui-participation.test.tsx` (1 test)
  - `src/test/stale-shift-closure.test.tsx` (1 test)
  - `src/test/pwa-safe-auto-update.test.ts` (10 tests)
  - `src/test/request-storm-regression.test.tsx` (7 tests)
- **`npm --prefix apps/dfarm-collection-app run build`** (`tsc -b && vite build`): **PASSED** (`built in 3.10s`).
- **`npm --prefix apps/dfarm-collection-app run lint`** (`oxlint`): **PASSED — 0 errors** (248 pre-existing warnings, 966ms on 84 files).

---

## 9. Offline and Multi-Tab Regression Results

Verified in `src/test/request-storm-regression.test.tsx` and `src/test/pwa-sync-and-network.test.ts`:
- Offline collection items remain queued in IndexedDB with original `clientIntakeUuid`, `idempotencyKey`, and `offlineAuthorizationToken` lease intact.
- Transient 503 / network failures transition items to `RETRYABLE` with bounded exponential backoff + jitter and sync idempotently on `networkManager` recovery without creating duplicate POST payloads (`POST /collections/sync/bulk` is never deduplicated by the GET layer).
- `multiTabLock.withLock` prevents concurrent sync execution for the same dairy/center lock key.
- Customer directory tombstones and biometric `REVOKED` template removals continue to propagate cleanly on directory/template refresh.
- Logout clears active in-memory tenant state without deleting IndexedDB offline collections or queue items.

---

## 10. Remaining Limitations

- All measurements and regression checks ran locally in Vitest (`jsdom` with mocked `fetch`, `localDB`, and hardware drivers); live browser DevTools Network verification against a deployed frontend/backend was not performed (per stop rules prohibiting production test traffic and auto-deployment).

---

## 11. Whether Deployment Is Required

- **Yes.** Because this fix modifies client-side lifecycle, sync, network reachability, and bootstrap code in `apps/dfarm-collection-app`, a frontend build & deployment of `apps/dfarm-collection-app` is required for operators to receive the fix in production, followed by a browser DevTools Network verification on the live dashboard. (No deployment or push was performed automatically.)
