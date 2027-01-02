# DFARM – PHASE 24: CUSTOMER APP API & NETWORK AUDIT

**Target:** `apps/dfarm-customer-app` (Unified Expo 58 / React Native 0.88.1 multi-role app: Farmer `(main)`, Milk Buyer `(buyer)`, Staff `(staff)`, Onboarding `(onboarding)`, Auth `(auth)`)  
**Evidence Basis:** **100% static source inspection** (including uncommitted Phase 23.5 WIP files on disk). Runtime browser/Android network captures: **`BLOCKED`** (`adb devices` = 0, backend `:4000` not running, live Render off-limits).

---

## 1. Stack, Entry Points & Providers

- **Framework / Key Deps** (`package.json:1-63`): `expo ~58.0.0`, `expo-router ~58.0.31`, `react 19.3.0`, `react-native 0.88.1`, `@tanstack/react-query ^5.66.0`, `axios ^1.7.9`, `zustand ^5.0.3`, `expo-location ~58.0.22`, `expo-secure-store ~58.0.3`, `expo-sqlite ~58.0.17`, `expo-file-system ~58.0.13`, `expo-camera ~58.0.14`, `@expo/dom-webview ~58.0.2`, `onnxruntime-web ^1.31.1`. *(No `@react-native-community/netinfo` installed.)*
- **`QueryClient` Count:** **1** (`src/app/_layout.tsx:30-42`).
- **Entry & Layouts:**
  - `src/app/_layout.tsx:44-147` (`RootLayout` → `RouteAuthGate`): hydrates locale, runs `useOfflineSyncLifecycle()`, watches `buildSessionIdentitySignature(session)` to run `clearSensitiveBusinessQueries(qc)`.
  - `src/app/index.tsx:1-43`: Splash (`minDurationMs={3200}`), re-calls `hydrateCustomerLocale()`, routes via `resolveInitialAuthDestination(session)`.
  - `src/app/(main)/_layout.tsx:17-135`: Mounts `useCustomerRealtimeSync()`.
  - `src/app/(buyer)/_layout.tsx:10-71`: Syncs `useBuyerCartStore.getState().setScope(dairyId, globalCustomerId || customerId)`.
  - `src/app/(staff)/_layout.tsx:17-131`: Calls `useMobileDevices(isStaffAuthorized)` for notifications badge.

---

## 2. API Clients & Transport Mechanisms (10 Paths)

| # | Transport / File | Purpose / Behavior | Key Issues Found |
| --- | --- | --- | --- |
| 1 | Axios singleton (`src/services/api-client.ts:583-747`) | Base URL from `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_API_BASE_URL` / `EXPO_PUBLIC_WEB_API_URL` / `VITE_API_BASE_URL`; `timeout: 45000`; `FACE_READINESS_TIMEOUT_MS = 20000`, `FACE_INFERENCE_TIMEOUT_MS = 60000`; `useStaffConnectivity` `8000`; `HttpOutboxSyncTransport` `15000` | Sends **3 duplicate tenant headers** (`X-Dairy-Id`, `X-Dairy-Tenant-Id`, `X-Organization-Id`); `X-Client-App: DFarm-Customer-Android` hardcoded on Web & iOS (`:588`); `/auth/unified/context/select` missing from `PUBLIC_CUSTOMER_AUTH_ENDPOINTS` (`:530`); refresh `axios.post` (`:619`) has **no timeout** and no correlation/client headers; N concurrent 401 rejections execute N duplicate `clearSession()` + `notifyCustomerAuthExpired()` (`:714-716`) |
| 2 | Web `EventSource` (`useCustomerRealtimeSync.ts:221-285`) | `POST /customers/events/ticket` → SSE `GET /customers/events?ticket=...` | Async ref race on `AppState` resume / `online` (ref assigned after `await`) |
| 3 | Web `EventSource` (`useStaffRealtimeSync.ts:231-290`) | `POST /dairy-admin/events/ticket` → SSE `GET /dairy-admin/events?ticket=...` | Same async ref race (`:372,381`) |
| 4 | Native XHR SSE (`useCustomerRealtimeSync.ts:288-353`) | Raw `XMLHttpRequest` to `/customers/events` with `Authorization` header | Bypasses `apiClient` — **no 401 refresh**, no `X-Request-Id`, no `X-Dairy-Id`/`X-Organization-Id`, infinite 401 reconnect backoff capped at 15s |
| 5 | Native XHR SSE (`useStaffRealtimeSync.ts:292-354`) | Raw `XMLHttpRequest` to `/dairy-admin/events` | Same bypass — infinite 401 reconnect backoff capped at 30s |
| 6 | `File.downloadFileAsync` (`src/services/report-export.service.ts:101`) | `GET /reports/farmer-documents/:docType`, `GET /bills/:billId/pdf` | Bypasses `apiClient` — no 401 refresh, no `X-Request-Id` |
| 7 | `File.downloadFileAsync` (`src/services/milk-diary-export.ts:291`) | `GET /collection/export/pdf` | Bypasses `apiClient` — no 401 refresh |
| 8 | `File.downloadFileAsync` (`src/services/operations.service.ts:242`) | `GET /bonus/my/:allocationId/pdf` | Bypasses `apiClient`; sends only `X-Dairy-Tenant-Id` (omits `X-Dairy-Id`/`X-Organization-Id`) |
| 9 | Google Maps JS SDK (`BuyerAddressMap.tsx:21`, `BuyerAddressMap.native.tsx:129-145`) | Web `<script>` & native `@expo/dom-webview` HTML written to `Paths.cache/dfarm-buyer-address-map.html` | Web lacks load timeout; native persists Maps API key in cleartext cache HTML (Phase 23.5 WIP adds `12000ms` init timeout, `Retry Map`, `gm_authFailure`) |
| 10 | OS Geocoder (`addresses.tsx:154,318`) | `expo-location` `geocodeAsync` / `reverseGeocodeAsync` | Phase 23.5 WIP adds 400ms debounce, 10s `withTimeout`, monotonic `geocodeSeqRef` |

- **Header casing duplication:** `src/features/profile/useProfile.ts:19,42-45` adds lowercase `x-dairy-tenant-id`/`x-organization-id`/`x-dairy-id` (and query `organizationId`); `HttpOutboxSyncTransport.ts:64-67` duplicates `X-Dairy-Id`/`X-Dairy-Tenant-Id`.
- **Cancellation:** `AbortController` used only in `MilkCollectionModuleView.tsx:1058` (`/rate-charts/preview`) and `SyncCoordinator.ts:367` (`/sync/outbox/batch`). React Query `{ signal }` not forwarded to Axios.
- **No `eas.json`** exists in repo; `app.json`/`app.config.ts` configure `com.dfarm.customer`.

---

## 3. Complete Screen-to-API Map (217 Normalized Unique Endpoints)

### Auth & Onboarding
| Screen | Hook / Service | Endpoint(s) |
| --- | --- | --- |
| `(auth)/unified-login.tsx` | `useUnifiedAuth` | `POST /auth/unified/otp/request` |
| `(auth)/unified-verify-otp.tsx` | `useUnifiedAuth` | `POST /auth/unified/otp/verify` |
| `(auth)/account-context.tsx`, `staff-dairy-select.tsx` | `useUnifiedAuth` | `POST /auth/unified/context/select` |
| `(auth)/device-recovery.tsx` | `useMobileDevices` | `POST /auth/unified/devices/recovery/otp/request`, `.../recovery/complete` |
| `(auth)/staff-invite-activate.tsx` | `useUnifiedAuth` | `GET /staff/invitations/validate`, `POST /staff/invitations/otp/request`, `.../activate` |
| `(auth)/login.tsx`, `verify-otp.tsx` | `useAuth` | `POST /auth/request-otp`, `POST /auth/verify-otp` |
| `(auth)/select-dairy.tsx` | `useAuth` | `GET /customers/memberships`, `POST /customers/switch-dairy` |
| `(onboarding)/dairy-discovery.tsx` | `useDairyDiscovery`, `useAuth` | `GET /dairies/nearby` (dup params `search`/`searchQuery`, `lat`/`latitude`, `lng`/`longitude`), `GET /customers/memberships`, `POST /customers/switch-dairy` |
| `(onboarding)/register.tsx` | `apiClient` | `GET /health/live` (mount prewarm) |
| `(onboarding)/face-enroll.tsx` | `faceEnrollmentService`, `useRegistration` | `GET /health/live`, `GET /identity/face/readiness`, `POST /identity/face/detect-and-embed` (×5 samples, up to 4 retries each), `POST /customers/register` (reconcile: `GET /customers/memberships`, `GET /customers/:id`) |
| `(onboarding)/pending-approval.tsx` | `useRegistration` | `GET /customers/:customerId/status` (10s poll — **never stops on terminal status!**) |
| `privacy*.tsx`, `account-deletion*.tsx`, `delete-account.tsx` | `LegalPrivacyDeletionViews` | `POST /public/account-deletion/otp/request`, `.../requests`, `.../status` |

### Farmer / Member `(main)`
| Screen | Hook / Service | Endpoint(s) |
| --- | --- | --- |
| `(main)/_layout.tsx` | `useAuth`, `useCustomerRealtimeSync` | `GET /customers/memberships`, `POST /customers/events/ticket` (web), `GET /customers/events` (SSE/XHR) |
| `(main)/index.tsx` (Dashboard) | `useCollection`, `useLedger`, `useBills`, `useProfile`, `useMobileDevices`, `DairySwitchModal` | `GET /customers/memberships`, `GET /collection/history?page=1&pageSize=200&limit=200`, `GET /collection/summary/monthly`, `GET /ledger/entries?page=1&pageSize=30` (**UNUSED**), `GET /ledger/summary`, `GET /bills?includeItems=true` (**UNBOUNDED**), `GET /customers/:id`, `GET /auth/unified/devices`, SSE |
| `(main)/collection.tsx` | `useCollection`, `useProfile`, `useMobileDevices`, `milk-diary-export` | `GET /collection/history`, `GET /collection/summary/monthly` (**UNUSED**), `GET /customers/:id`, `GET /auth/unified/devices`, `GET /collection/export/pdf` |
| `(main)/bills.tsx` | `useBills`, `report-export.service` | `GET /bills?includeItems=true`, `GET /bills/:billId/pdf` |
| `(main)/ledger.tsx` | `useLedger`, `customerOperationsService` | `GET /ledger/entries`, `GET /ledger/summary`, `GET /ledger/advances`, `POST /ledger/advances/request`, `GET /bonus/my`, `GET /bonus/my/:id`, `GET /bonus/my/:id/pdf`, `GET /reports/farmer-documents/:docType` |
| `(main)/support.tsx` | `customerOperationsService` | `GET /support/tickets`, `GET /support/kb`, `GET /support/tickets/:id`, `POST /support/tickets`, `.../attachments`, `.../messages`, `.../close`, `.../reopen` |
| `(main)/profile/index.tsx` | `useProfile`, `useAuth`, `useUnifiedAuth`, `useMobileDevices` | `GET /customers/:id`, `GET /customers/memberships`, `POST /auth/logout`, `GET /auth/unified/contexts`, `GET /auth/unified/devices`, `GET /support/tickets` (eager), `GET /support/kb` (modal), ticket detail/create/reply |
| `(main)/profile/update-face.tsx` | `faceEnrollmentService` | `GET /health/live`, `GET /identity/face/readiness`, `POST /identity/face/detect-and-embed` (×5), `POST /customers/:id/biometrics/update` |
| `(main)/profile/diagnostics.tsx` | `face-ai/diagnostics.ts`, `useProfile` | `POST /identity/face/detect-and-embed`, `POST /identity/face/match`, `GET /customers/:id` |
| `(main)/security/devices.tsx` | `useMobileDevices` | `GET /auth/unified/devices`, `POST /auth/unified/devices/:id/revoke`, `.../alerts/:id/read` |

### Milk Buyer `(buyer)`
| Screen | Hook / Store | Endpoint(s) |
| --- | --- | --- |
| `(buyer)/index.tsx` | `buyerApi` | `GET /buyer/catalog/home`, `GET /buyer/addresses`, `GET /buyer/notifications` |
| `(buyer)/explore.tsx` | `buyerApi` | `GET /buyer/catalog/home`, `GET /buyer/catalog/search` (un-debounced!) |
| `(buyer)/product/[source]/[id].tsx` | `buyerApi` | `GET /buyer/catalog/products/:ownershipType/:productId` |
| `(buyer)/cart.tsx` | `buyerApi` | Manual refresh: `POST /buyer/cart/refresh` |
| `(buyer)/addresses.tsx` *(Phase 23.5 WIP)* | `buyerApi`, `addressGeocoding` | `GET/POST /buyer/addresses`, `PATCH/DELETE /buyer/addresses/:id`, `POST /buyer/addresses/:id/select` + Maps JS + `Location.geocodeAsync`/`reverseGeocodeAsync` |
| `(buyer)/checkout.tsx` *(Phase 23.5 WIP)* | `buyerApi`, `checkoutFlow` | `GET /buyer/addresses` (`staleTime: 0` → waterfall), `POST /buyer/checkout/quote` (gated on `addressesQuery.isSuccess` & non-empty cart), `POST /buyer/checkout/place`, `GET /buyer/checkouts/by-idempotency/:key` |
| `(buyer)/order-success.tsx` | `buyerApi` | `GET /buyer/checkouts/:checkoutId` (or full `GET /buyer/checkouts` if only `checkoutRef`) |
| `(buyer)/orders.tsx` | `buyerApi` | `GET /buyer/checkouts`, `POST /buyer/orders/:orderId/cancel`, Reorder: **sequential `for`-loop** `GET /buyer/catalog/products/:source/:id` |
| `(buyer)/notifications.tsx` | `buyerApi` | `GET /buyer/notifications`, `POST /buyer/notifications/:id/read` |
| `(buyer)/subscriptions.tsx` | `buyerApi` | `GET /buyer/subscriptions`, modal-gated `catalog/home` + `addresses`, `POST /buyer/subscriptions`, `.../{pause,resume,skip,cancel}` |
| `(buyer)/profile.tsx` | `buyerApi`, `useUnifiedAuth` | `GET /buyer/notifications`, `GET /auth/unified/contexts`, `POST /auth/logout` |
| *Defined, unused* | `buyerApi.ts:323,436` | `GET /buyer/me`, `GET /buyer/orders/:orderId` |

### Staff `(staff)`
| Screen / Module | Key Endpoint(s) |
| --- | --- |
| `(staff)/_layout.tsx` & `index.tsx` | `GET /auth/unified/devices`, `GET /auth/unified/contexts`, **`GET /health/live` ×2 (dup)**, `GET /dairy-store/access`; OWNER: `GET /dashboard/metrics`, `GET /collections/sessions`; other roles: `sessions/active`, `cash-bank-book`, `payments/batches`, `advances/report`, `feed/products`, `feed/financial-summary`, `customers/pending`, `customers?limit=1` |
| `(staff)/analytics.tsx` | `dashboard/metrics`, `reports/collections`, `reports/profit-loss`, `collection-trends`, `quality/readings`, `participation`, `ReportsHubView` (19 `/reports/*` + unbounded `GET /customers`) |
| `(staff)/notifications.tsx` & `support.tsx` & `more.tsx` | `auth/unified/devices`, `support/reports/sla`, `support/tickets*`, `auth/unified/contexts`, `auth/logout`, `health/live`, `sessions/active` |
| `module/milk-collection` | `useStaffRealtimeSync` (`POST /dairy-admin/events/ticket`, `GET /dairy-admin/events`), `sessions/active`, `transactions?limit=8`, `devices`, `measurement-config`, `rate-charts`, `customers?limit=8`, `rfid/lookup`, `preview`, `intake`, calibration endpoints |
| `module/rate-charts` | **`GET /rate-charts` ×2 (dup keys!)**, `measurement-config`, `versions/:id/cells`, `draft`, `PUT`, `ocr-extract`, `submit/approve/activate/deactivate` |
| `module/farmers`, `billing-payments`, `advances`, `ledger`, `bonus`, `stock-inventory`, `retail-dispatch`, `dairy-store`, `biometrics/rfid/settings` | Full operational CRUD (exact list in §10 of parent endpoint matrix / `count_endpoints.py` — 217 total unique normalized endpoints in this app) |

---

## 4. Dashboard Cold-Load Analysis (Static)

| Dashboard | HTTP Calls | Unique | Waterfalls | Key Waste / Storm Risk |
| --- | ---: | ---: | --- | --- |
| **Farmer Home** `(main)/index.tsx` | **9** (native) / **10** (web) | 9 / 10 | Web SSE ticket → EventSource | Unused `GET /ledger/entries?pageSize=30`; unbounded `GET /bills?includeItems=true`; `collection/history?pageSize=200&limit=200`; `memberships` `staleTime: 0`. **If SSE drops: `6 GETs / 8s` (~45 req/min)!** |
| **Buyer Home** `(buyer)/index.tsx` | **3** | 3 | 0 | Cleanest dashboard (`catalog/home`, `addresses`, `notifications`, all `staleTime: 30s`). Waterfall moves to `checkout.tsx` (`addresses` `staleTime: 0` → `quote`). |
| **Staff Home** `(staff)/index.tsx` (OWNER) | **7** | **6** | 0 | **Duplicate `GET /health/live`** (`ConnectedStaffShellHeader` + `(staff)/index.tsx` per-hook `inFlightRef`). |

---

## 5. Offline, Checkout Idempotency & Payment Protection

- **Offline Engine (`src/offline/*`):** 5-tier policy (`RATE_CHART` encrypted cache; `ONLINE_ONLY` for financial settlements/dispatches; `PROHIBITED_LOCAL_PERSISTENCE` for biometrics/auth). SQLCipher SQLite (custom dev client only), encrypted IndexedDB (web), InMemory fallback. `SyncCoordinator`: batch `10`, max `10` batches/pass, `15s` timeout with `AbortController`, backoff `1s→5m` + jitter, max `8` attempts, pauses on `401`.
- **CRITICAL Native Checkout Persistence Gap (`P24-CUST-003`):** `checkoutFlow.ts:28-44` and `buyerCartStore.ts:84-109` persist **only to `window.localStorage`**, which is `undefined` on native Android/iOS. Pending checkout `idempotencyKey`, cart, and `celebratedRefs` live **in memory only** on native devices — an app kill during a timeout loses the recovery key.
- **Checkout Good Controls (preserve!):** `quoteItems.length > 0` guard; `addressesQuery.isSuccess` gate (Phase 23.5 WIP); `synchronous isSubmittingRef` double-tap guard; `STALE_OTHER_CART` separation; `isConfirmedOrderForCelebration` requires `PAID` for `ONLINE` orders; `GET /buyer/checkouts/by-idempotency/:key` reconciliation.
- **Missing Idempotency Keys (admin/buyer mutations):** `generateCustomerBill`, `cancelCustomerBill`, `createManualLedgerAdjustment`, `markPaymentBatchSubmitted`, `buyerApi.createSubscription`, `buyerApi.cancelOrder`.

---

## 6. Bug Register (Customer App)

| Bug ID | Sev | Class | Source Path & Lines | Root Cause / Actual vs Expected | Extra Calls / Impact |
| --- | --- | --- | --- | --- | --- |
| `P24-CUST-001` | **P0** | DUPLICATE (Loop) | `src/components/modules/MilkCollectionModuleView.tsx:425-503` | `useSafeFocusEffect`, `AppState`, offline-recovery, and shift-timer effects depend on entire `useQuery` result objects (`activeSessionQuery`, `transactionsQuery`, `measurementConfigQuery`, `activeRateChartsQuery`) → `isFetching` flip retriggers endless `refetch()` loop | **Unbounded loop** (4 GETs per render cycle while focused) |
| `P24-CUST-002` | **P0** | DUPLICATE (Storm) | `src/features/realtime/useCustomerRealtimeSync.ts:368-379,397-408` | `setInterval(..., 8000)` when SSE disconnected + unconditional `AppState` resume invalidate 4 broad prefixes (`collection`, `ledger`, `bills`, `customers/profile`) | **~6 GETs / 8s (~45 req/min)** per active client when SSE drops |
| `P24-CUST-003` | **P1** | Idempotency/Offline | `src/features/buyer/checkoutFlow.ts:28-44`, `buyerCartStore.ts:84-109` | Persists pending checkout `idempotencyKey`, cart & celebrated refs only to `window.localStorage` (`undefined` on native) | Risk of duplicate checkout intent after native app kill during timeout |
| `P24-CUST-004` | **P1** | DUPLICATE | `src/features/auth/useAuth.ts:25-30,87-99` | `membershipsQuery` has `staleTime: 0` & no `customerId`/`dairyId` in key; ~35+ callers register duplicate `subscribeCustomerAuthExpired` listeners | +1 `GET /customers/memberships` per screen mount + N duplicate teardowns |
| `P24-CUST-005` | **P1** | Cache Bug | `useStaffRealtimeSync.ts:131,136`, `MilkCollectionModuleView.tsx:541`, `BillingPaymentsModuleView.tsx:142`, `FarmersModuleView.tsx:113`, `AdvancesModuleView.tsx:115`, `LedgerModuleView.tsx:137` | Dead invalidation keys (`['staff-dashboard-metrics']`, `['staff-role-home-advances']`, `['staff-role-home-cashbank']`) match 0 queries | Stale dashboard/KPI cards silently after mutations/SSE |
| `P24-CUST-006` | **P1** | Auth / Race | `useCustomerRealtimeSync.ts:294,352,374`, `useStaffRealtimeSync.ts:297,354,372,381`, `report-export.service.ts:101`, `milk-diary-export.ts:291`, `operations.service.ts:242` | Raw XHR SSE & `File.downloadFileAsync` bypass `apiClient` (no 401 refresh); SSE refs assigned *after* `await` permitting duplicate ticket POST + stream on rapid resume | Infinite 15s/30s 401 SSE reconnect loop + duplicate streams |
| `P24-CUST-007` | **P1** | Reliability | `src/services/api-client.ts:619,714-716` | Refresh `axios.post` has **no timeout** / correlation headers; N concurrent 401 rejections execute N duplicate `clearSession()` + notify calls | Hung refresh stalls app; N-1 duplicate teardowns |
| `P24-CUST-008` | **P2** | DUPLICATE | `(staff)/index.tsx:60`, `UnifiedStaffShellHeader.tsx:438`, `useStaffConnectivity.ts:32` | Per-hook `inFlightRef = useRef(false)` instead of module-level single-flight | +1 duplicate `GET /health/live` on Staff Home cold load |
| `P24-CUST-009` | **P2** | DUPLICATE | `RateChartsModuleView.tsx:226-231` vs `useStaffModuleData.ts:969` | Two different `queryKey`s for identical `GET /rate-charts` | +1 duplicate `GET /rate-charts` on module open |
| `P24-CUST-010` | **P2** | Over-fetch | `(main)/index.tsx:62`, `(main)/collection.tsx:131`, `useBills.ts:15`, `useCollection.ts:27`, `ReportsHubView.tsx:547` | Unused `GET /ledger/entries` on Home; unused `summary/monthly` on Collection; unbounded `GET /bills?includeItems=true` & `pageSize=200&limit=200`; `ReportsHubView` unbounded `GET /customers` | +1 wasted call on Home & Collection; large payloads |
| `P24-CUST-011` | **P2** | Waterfall / Poll | `checkout.tsx:90,373-388`, `addresses.tsx:103`, `orders.tsx:101-114`, `pending-approval.tsx:41` (`useRegistration.ts:236`) | `buyerAddresses` `staleTime: 0` → 2-step checkout waterfall; reorder loops sequential GETs; `pending-approval` polls 10s forever even on `APPROVED`/`REJECTED` | +1 GET + waterfall; N sequential GETs; infinite 10s poll |
| `P24-CUST-012` | **P2** | No Debounce | `explore.tsx:83`, `support.tsx:92`, `DairyStoreMobileView.tsx:101`, `useDairyDiscovery.ts:44`, 6 staff modules | Raw search text directly in `queryKey` | 1 HTTP GET per keystroke |
| `P24-CUST-013` | **P2** | Scope/Cache | `queryLifecycle.ts:48`, `useAuth.ts:224`, `useUnifiedAuth.ts:306`, 10 query keys | `['auth', ...]` exempt from clear; logout misses Zustand buyer/realtime stores + `localStorage`; 10 query keys omit `customerId`/`dairyId` | Cross-account cache residue risk |
| `P24-CUST-014` | **P3** | Hygiene | `face-enroll.tsx:76`, `update-face.tsx:61`, `order-success.tsx:60`, `FarmersModuleView.tsx:99`, `_layout.tsx:30`, `useDairyDiscovery.ts:70-80`, `api-client.ts:530,588`, `BuyerAddressMap.tsx:21` | Prewarm before camera permission; full `/buyer/checkouts` for `checkoutRef`; state setters in `queryFn`; `focusManager`/`onlineManager` unwired; dup query params; hardcoded `X-Client-App`; missing `/context/select` in public auth list; no Maps script timeout | Minor extra calls / DX |

- **INTENTIONAL / GOOD (do not suppress):** `addresses.tsx:318-353` (`geocodeAsync` → `reverseGeocodeAsync`, 400ms debounce, 10s timeout, seq guard); `checkout.tsx:374-388` (`POST /buyer/checkout/quote` as query, `retry: false`, gated on `quoteItems.length > 0` & `addressesQuery.isSuccess`); `MilkCollectionModuleView.tsx:1063` (debounced rate preview + `AbortController`); `buyer/subscriptions.tsx:57-67` (modal-gated queries).
