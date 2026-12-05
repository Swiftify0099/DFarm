# DFarm Collection PWA — Safe Auto-Update Implementation Report

**Branch:** `feat/pwa-safe-auto-update-indexeddb-protection`  
**Base Commit:** `a1c5a4a1`  
**Application Scope:** `apps/dfarm-collection-app`

---

## 1. Unified Build Identity Architecture

### Shared Dependency-Free Constants
- **[pwa-constants.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/config/pwa-constants.ts)** defines single-source constants shared by Vite (`vite.config.ts`) and browser runtime:
  - `DFARM_APP_DEFAULT_VERSION = '1.0.0'`
  - `DFARM_INDEXEDDB_NAME = 'dfarm_collection_local_db'`, `DFARM_INDEXEDDB_SCHEMA_VERSION = 4`
  - `DFARM_KEYSTORE_DB_NAME = 'dfarm_biometric_keystore_v1'`, `DFARM_KEYSTORE_SCHEMA_VERSION = 1`
  - `DFARM_CACHE_PREFIXES` (`dfarm-shell-`, `dfarm-runtime-`, `dfarm-wasm-models-`) & `DFARM_WASM_CACHE_NAME`

### Production Build Pipeline (`vite.config.ts` & `src/vite-env.d.ts`)
- **[vite.config.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/vite.config.ts)** (`dfarmPwaPlugin()`):
  - Executes `closeBundle()` **strictly when `config.command === 'build' && !process.env.VITEST`** so `vitest` runs never corrupt `dist/`.
  - Resolves real `appVersion` (from env/`package.json`), `gitSha` (`CF_PAGES_COMMIT_SHA` / `WORKERS_CI_COMMIT_SHA` / `GITHUB_SHA` / `git rev-parse --short=8 HEAD`), `buildTimestamp` (ISO-8601), `buildVersion` (`v{appVersion}-{gitSha}-{epoch36}`), and SHA-256 `assetHash` over sorted `.js`/`.css` chunks in `dist/assets/`.
  - Strips prior tags idempotently (`stripExistingDfarmMetaTags`) and injects `<meta name="dfarm-*">` tags (`dfarm-app-version`, `dfarm-build-version`, `dfarm-build-timestamp`, `dfarm-git-sha`, `dfarm-asset-hash`, `dfarm-schema-version`) into `dist/index.html`, then copies `dist/200.html` directly from it.
  - Writes `dist/version.json` containing `appVersion`, `buildVersion`, `buildId`, `buildTimestamp`, `gitSha`, `assetHash`, `indexedDbSchemaVersion`, `keystoreSchemaVersion`, and `assets`.
  - Always compiles `dist/sw.js` from the clean `public/sw.js` template and throws if any `__DFARM_*__` placeholder remains unreplaced.
  - Injects compile-time constants (`__DFARM_APP_VERSION__`, `__DFARM_BUILD_VERSION__`, `__DFARM_BUILD_TIMESTAMP__`, `__DFARM_GIT_SHA__`, `__DFARM_ASSET_HASH__`, `__DFARM_SCHEMA_VERSION__`, `__DFARM_KEYSTORE_SCHEMA_VERSION__`) typed in `src/vite-env.d.ts`.

---

## 2. Atomic Service Worker Lifecycle & Cache Separation

**[public/sw.js](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/public/sw.js)**:
1. **Atomic App Shell Install (`install`)**:
   - Opens versioned `SHELL_CACHE` (`dfarm-shell-${BUILD_VERSION}`) and persistent `WASM_CACHE` (`dfarm-wasm-models-v1`).
   - Validates every required core asset (`'/'`, `'/index.html'`, `'/manifest.webmanifest'`, and all build `INJECTED_ASSETS`) via `fetchAndVerifyAsset()` + `isResponseValidForAsset()`: checks `response.ok && response.status === 200` and rejects `text/html` MIME responses when `.js`, `.mjs`, `.css`, `.json`, or `.webmanifest` is expected.
   - If ANY required asset fails or returns invalid MIME/status, `install` cleans up the partial `SHELL_CACHE` (`caches.delete(SHELL_CACHE)`) and rejects installation — preserving the previously active Service Worker and working offline shell.
   - Branding icons are best-effort; biometric ONNX/ORT-WASM assets in `dfarm-wasm-models-v1` are checked (`wasmCache.match`) and left untouched across UI updates.
2. **Safe Cache Cleanup & Activation (`activate`)**:
   - Deletes only obsolete caches matching `dfarm-shell-*` or `dfarm-runtime-*` not equal to current `SHELL_CACHE` / `RUNTIME_CACHE`.
   - **Never purges `dfarm-wasm-models-v1`, foreign/browser caches, or IndexedDB.**
3. **Version-Scoped Routing & Network Rules (`fetch`)**:
   - `/api/*`, `/version.json`, `/sw.js`, non-`GET`, requests with `Authorization`, `:4000`, `render.com`, and `supabase.co` are strictly Network-Only.
   - `.wasm`, `.onnx`, `/ort-wasm*.mjs` use persistent `WASM_CACHE` (`dfarm-wasm-models-v1`).
   - Navigation (`req.mode === 'navigate'`) uses Network-First with `cache: 'no-store'` and `'Cache-Control': 'no-cache'`, falling back offline to `SHELL_CACHE`.
   - `/assets/*.js` and `/assets/*.css` check only current version's `SHELL_CACHE` and `RUNTIME_CACHE` (eliminating cross-version stale asset contamination).
4. **Verification Messaging (`message`)**:
   - Supports `SKIP_WAITING` (called only by `PwaManager` when safe & idle), expanded `GET_VERSION`, and `VERIFY_SHELL_ASSETS` (confirms every `CORE_REQUIRED_ASSETS` entry is present in `SHELL_CACHE` before activation).

---

## 3. Automatic Safe-Update Coordinator & Multi-Tab Coordination

**[src/services/pwa-service.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/services/pwa-service.ts)** (`PwaManager` / `pwaService`):
- **Registration & Detection Triggers**:
  - Registers `/sw.js` with `{ scope: '/', updateViaCache: 'none' }`.
  - Runs `checkForUpdates()` (throttled at 30s unless forced) on: startup/registration, `visibilitychange` (`visible`), window `focus`, `online` event + `networkManager.subscribeRestored` (`HardwareContext.tsx`), periodic timer (`5 * 60 * 1000` ms default), and SW `updatefound` / waiting-worker events.
  - Fetches `/version.json?_t=...` with `cache: 'no-store'` and `Cache-Control: no-cache`, verifying `application/json` content-type (ignoring SPA HTML fallbacks safely).
- **Zero-Click Automatic Application & Asset Verification**:
  - When a waiting worker exists, queries `VERIFY_SHELL_ASSETS`; aborts (`updatePhase = 'FAILED'`) if any core asset is missing.
  - Automatically triggers `applyUpdate()` -> `waitingWorker.postMessage({ type: 'SKIP_WAITING' })` with no operator button click required.
  - Tracks full update lifecycle phases (`IDLE`, `CHECKING`, `DOWNLOADING`, `WAITING_FOR_IDLE`, `APPLYING`, `APPLIED`, `FAILED`) and exposes `verifiedBuildMatch`.
- **Anti-Loop & First-Install Safeguards**:
  - `hadControllerAtInit` prevents forcing reload on a browser's very first Service Worker install.
  - When `/version.json` drifts without a waiting worker, `verifyFreshHtmlMatchesBuild()` fetches `/index.html?_t=...` (`cache: 'no-store'`) and checks `<meta name="dfarm-build-version">`; if HTML is still stale at an edge CDN, reload is blocked (`FAILED`) to prevent an infinite loop.
  - `sessionStorage` reload guard (`dfarm_pwa_reload_guard_v1`) allows at most `MAX_RELOAD_ATTEMPTS_PER_VERSION = 2` within `120_000` ms.
- **Multi-Tab Safety Coordination**:
  - Each tab publishes busy state with `tabId` and TTL (`30_000` ms) to `localStorage` (`dfarm_pwa_busy_tabs_v1`) and `BroadcastChannel` (`dfarm_pwa_coordination_v1`).
  - Reload/activation is postponed if ANY tab is mid-operation; `storage` and `TAB_BUSY_STATE` events automatically wake idle tabs once all tabs finish.
  - `dfarm_pwa_apply_lease_v1` prevents concurrent `SKIP_WAITING` races across tabs, and `controllerchange` on a busy tab defers reload (`pendingControllerReload = true`) until idle.

---

## 4. Complete Critical Dairy Operation Protection Coverage

| Critical Operation Key | Location | Protected Activity |
| :--- | :--- | :--- |
| `collection-shell-state` (predicate) | `CollectionAppShell.tsx` | Blocks reload whenever `activeAttempt` exists or `workflowState` is outside `IDLE`/`SCANNING` |
| `active-collection-flow` | `HardwareContext.tsx` | Protects `manualCustomer`, `activeDairyDebitCard`, RFID/face matches, and non-zero weight/fat/SNF/CLR readings |
| `milk-save` | `TransactionSummaryPanel.tsx` | Atomic IndexedDB save + ledger + queue enqueue |
| `milk-receipt-hold` | `TransactionSummaryPanel.tsx` | Receipt hold / 2.5s post-save intake reset timer (serial print made non-blocking `void printReceipt(...)`) |
| `provisional-reg` / `provisional-save` | `RegisterProvisionalCustomerModal.tsx`, `HardwareContext.tsx` | Provisional customer registration form & local DB persistence |
| `customer-lookup-input` | `CustomerIdentityPanel.tsx` | Active farmer search/manual entry inputs |
| `open-session-modal` / `close-session-modal` | `OpenSessionModal.tsx`, `CloseSessionModal.tsx` | Shift session open/close dialogs |
| `settings-rate-form` | `SettingsView.tsx` | Rate chart configuration editing |
| `operator-login-form` | `Login.tsx` | Operator credentials / station commissioning input |
| `sync-batch-commit` | `sync-engine.ts` | Cloud sync batch commit (`processBatch`) |
| `idb-migration-*` / `idb-tx-*` / `idb-keystore-write-*` | `local-storage.ts`, `biometric-keystore.ts` | IndexedDB upgrades and every `readwrite` IndexedDB transaction |

---

## 5. Non-Intrusive UI & Diagnostics (`CollectionAppShell.tsx`, `PwaDiagnosticsCard.tsx`)

- Removed any manual `"Update App"` click requirement.
- Added a subtle top status strip in `CollectionAppShell.tsx` visible only during active update transitions (`DOWNLOADING`, `WAITING_FOR_IDLE`, `APPLYING`, `FAILED`), using existing DFarm colors (`bg-dfarm-orange` / `bg-amber-50`) without redesigning the terminal layout.
- Updated `PwaDiagnosticsCard.tsx` to display `appVersion`, `buildVersion`, `serviceWorkerVersion`, `gitSha`, `buildTimestamp`, `indexedDbSchemaVersion`, `updatePhase`, `verifiedBuildMatch`, `lastSuccessfulUpdateAt`, `lastUpdateCheckAt`, deferral reason (including other-tab reasons), and failure/safe-mode notices.
