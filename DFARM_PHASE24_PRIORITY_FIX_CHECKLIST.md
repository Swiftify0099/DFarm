# DFARM – PHASE 24: PRIORITY FIX CHECKLIST (DO NOT FIX YET)

**Status:** **AUDIT-ONLY COMPLETE — ZERO CODE CHANGES APPLIED.**  
Wait for explicit approval in the next implementation phase before modifying code, migrations, or schedules.

### Implementation Risk & Verification Legend
- **Safe Quick Fix:** Isolated client/UI/hook fix with low regression risk.
- **Medium Risk:** Client auth/offline/sync, shared cache key refactors, middleware/route dedupe, or backend batching.
- **High Risk:** Connection pools, distributed locks, DB migrations/indexes, or financial/checkout/sync invariants.
- **Requires PG17 Staging:** Must be verified on isolated PostgreSQL 17 with migrations `001`–`090` + concurrency/`EXPLAIN ANALYZE`.
- **Requires Android Testing:** Must be verified on physical Android device or emulator (`app-debug.apk` / release rebuild).

---

## [ ] Customer App Issues (`apps/dfarm-customer-app`)

- [ ] **`P24-CUST-001` (P0 — Safe Quick Fix, Requires Android Testing):** Fix infinite `useSafeFocusEffect` / `AppState` / offline-recovery refetch loop in `MilkCollectionModuleView.tsx:425-503` by depending on stable `.refetch` callbacks / primitives instead of entire `useQuery` result objects.
- [ ] **`P24-CUST-002` (P0 — Safe Quick Fix):** Throttle `useCustomerRealtimeSync.ts:397-408` SSE fallback polling from `8s` (4 broad prefixes / ~6 GETs) to `30–60s` targeting only active screen; deduplicate `AppState` resume resync.
- [ ] **`P24-CUST-003` (P1 — Medium Risk, Requires Android Testing):** Replace `window.localStorage`-only persistence in `checkoutFlow.ts:28-44` and `buyerCartStore.ts:84-109` with durable native storage (`AsyncStorage`/`SecureStore`/SQLite) so pending checkout `idempotencyKey` survives app kill on Android/iOS.
- [ ] **`P24-CUST-004` (P1 — Medium Risk):** Lift `useAuth` (`membershipsQuery`) into a single provider with `staleTime: 5m`, scoped key, and one auth-expired listener (`useAuth.ts:25-30,87-99`).
- [ ] **`P24-CUST-005` (P1 — Safe Quick Fix):** Fix dead invalidation keys (`['staff-dashboard-metrics']`, `['staff-role-home-advances']`, `['staff-role-home-cashbank']`) across `useStaffRealtimeSync.ts` and 5 staff modules.
- [ ] **`P24-CUST-006` (P1 — Medium Risk, Requires Android Testing):** Fix async SSE ref race (`useCustomerRealtimeSync.ts:352,374`, `useStaffRealtimeSync.ts:354,372,381`) and add 401 refresh + correlation/tenant header consistency to native XHR SSE & `File.downloadFileAsync` paths (`report-export.service.ts`, `milk-diary-export.ts`, `operations.service.ts`).
- [ ] **`P24-CUST-007` (P1 — Medium Risk):** Add timeout + headers to refresh `axios.post` (`api-client.ts:619`) and guard `clearSession()`/`notifyCustomerAuthExpired()` so N concurrent 401s tear down once (`:714-716`).
- [ ] **`P24-CUST-008` (P2 — Safe Quick Fix):** Make `useStaffConnectivity` `inFlightRef` module-level single-flight to stop duplicate `GET /health/live` on Staff Home.
- [ ] **`P24-CUST-009` (P2 — Safe Quick Fix):** Unify `GET /rate-charts` `queryKey` between `RateChartsModuleView.tsx:226` and `useStaffModuleData.ts:969`.
- [ ] **`P24-CUST-010` (P2 — Safe Quick Fix):** Skip unused `GET /ledger/entries` on Farmer Home and unused `summary/monthly` on Collection tab; bound `GET /bills` & `collection/history` on Home; add search/limit to `ReportsHubView` farmer picker.
- [ ] **`P24-CUST-011` (P2 — Safe Quick Fix):** Set `staleTime: 30–60s` on `buyerAddresses` to remove checkout waterfall; batch `orders.tsx:101-114` reorder calls (`Promise.all` or cart refresh); stop `pending-approval` `10s` polling on terminal status (`APPROVED`/`REJECTED`).
- [ ] **`P24-CUST-012` (P2 — Safe Quick Fix):** Debounce (250–300ms) the 10 un-debounced search inputs (`explore.tsx`, `support.tsx`, `DairyStoreMobileView.tsx`, `useDairyDiscovery.ts`, 6 staff modules).
- [ ] **`P24-CUST-014` (P3 — Safe Quick Fix):** Defer face prewarm until camera permission; lookup `checkoutRef` directly; remove state setters from `FarmersModuleView` `queryFn`; wire RN `focusManager`/`onlineManager`; fix `X-Client-App` platform value & `PUBLIC_CUSTOMER_AUTH_ENDPOINTS`; clean duplicate query params in `useDairyDiscovery`; add Web Maps script load timeout.

## [ ] Collection App Issues (`apps/dfarm-collection-app`)

- [ ] **`P24-COL-001` (P0 — Safe Quick Fix):** Add per-face cooldown (5–10s), embedding similarity dedupe, and `AbortController` to online `POST /identity/face/match` fallback in `useCamera.ts:532-573` (stops ~100 POST/min storm).
- [ ] **`P24-COL-002` (P0 — Medium Risk):** Enforce `maxRetries: 10` in `sync-engine.ts:48` and classify permanent non-`DEVICE_BLOCKED` HTTP 403 as `REJECTED`/`MANUAL_REVIEW` instead of retrying forever (`:1153-1172`).
- [ ] **`P24-COL-003` (P1 — Medium Risk):** Fix `multi-tab-lock.ts:132-144` so `.catch()` falls back to `executeWithIdbLockOnly` ONLY when Web Locks API is unavailable/rejected — never on errors thrown by `action()`.
- [ ] **`P24-COL-004` (P1 — Medium Risk):** Fix `sync-engine.ts` issues: chunk & status-track `syncPendingDairySales` (handle `RETRYABLE`/401/403/`DEVICE_BLOCKED`), separate `PENDING_APPROVAL` poll cadence from intake flush, lower `batchSize` on HTTP 413 + unique PWA op keys, pause items missing offline lease locally.
- [ ] **`P24-COL-006` (P2 — Safe Quick Fix):** Eliminate cold-load duplicates by reusing `activeSession.schedule` & `/rates/sync` `measurementConfig`; include `centerId` on `sync-engine` `server-time` call; parallelize independent cold-load calls; lazy-load full `/rate-charts` for Settings.
- [ ] **`P24-COL-007` (P2 — Medium Risk):** Fix `downloadRateCharts` (`client.ts:1705-1708,1858-1864`): stop superseding `cleanCenterId` after org-wide fallback, call `notifyNetworkObserver`, include `token` in dedupe key, throw on validation error.
- [ ] **`P24-COL-008` (P2 — Medium Risk):** Add timeout + `organizationId` claim check + `AuthContext` sync to `refreshAccessTokenOnce` (`client.ts:216,228,242`); combine caller `signal` with timeout via `AbortSignal.any` (`:380`).
- [ ] **`P24-COL-009` (P2 — Medium Risk):** Send delta cursor on `/customers/directory-sync`; reduce 6–10+ redundant IDB `getAll()` scans per sync cycle; lock read-path `refreshSession()` close/open transition; remove duplicate `ConfigurationPanel` config fetch.
- [ ] **`P24-COL-010` (P2 — Safe Quick Fix):** Add `activeCenterId` dep in `useCamera.ts:660`; debounce/delete dead `CustomerLookupModal.tsx`; stabilize `CustomerLookup.tsx:132` against network flap; invoke `cleanupSyncedTransactions` periodically.
- [ ] **`P24-COL-011` (P3 — Safe Quick Fix):** Remove dead API methods (`customersApi.getById`, `transactionsApi.submit/getRecent`, `syncApi.pushBatch`), legacy `sw.js` checks, hardcoded `IST` defaults, hardcoded DB name in `SettingsView.tsx:189`.

## [ ] Dairy Admin Issues (`apps/dfarm-dairy-admin`)

- [ ] **`P24-DAIRY-001` (P1 — Safe Quick Fix):** Debounce `FeedInventory.tsx` search (300ms) and split `filterKey` so `feedCashLedger` & `feedFinancialSummary` stop refetching on unused `search`/`paymentMode` (stops 5 GETs/keystroke).
- [ ] **`P24-DAIRY-002` (P1 — Medium Risk):** Pass `customerId` server-side on `CustomerDetail.tsx:66-70,90-94` for `/bills` and `/payments` instead of fetching entire tenant lists & filtering in JS.
- [ ] **`P24-DAIRY-003` (P1 — Medium Risk):** Add global `AbortController` timeout to `authorizedFetch` (`client.ts:846`); fix post-resolution 401 refresh race (`:768-817`); clear `queryClient` & local auth immediately before/concurrently with fire-and-forget `logout()` (`AuthContext.tsx:264-270`).
- [ ] **`P24-DAIRY-004` (P1 — Medium Risk):** Deduplicate/abort `POST /dairy-admin/events/ticket` under StrictMode; coalesce/throttle SSE invalidations; pause SSE reconnect while offline/hidden; add `user?.dairyId` dep (`useDairyAdminRealtimeEvents.ts`).
- [ ] **`P24-DAIRY-005` (P1 — Medium Risk):** Generate stable UUID idempotency keys per form/submission session (NOT `Date.now()` inside `mutationFn`) in `AdvancesManagement`, `CashBankBook`, `AnnualBonusManagement`, `MilkSalesAndDispatch`, `MilkTankInventoryTab`.
- [ ] **`P24-DAIRY-006` (P1 — Medium Risk):** Add server-side pagination UI across unpaginated modules, fixing silent `limit: 100` truncation (`EmployeesDirectory`, `AttendanceManagement`) and `.slice(0,50)` (`Dashboard.tsx:928`).
- [ ] **`P24-DAIRY-007` (P2 — Safe Quick Fix):** Add `showParticipationTable` to `Dashboard.tsx:203` `queryKey`; add `!isLive &&` guard on `generalSummary` (`:221`); make `handleRefresh` refetch all active dashboard queries (`:251`).
- [ ] **`P24-DAIRY-008` (P2 — Safe Quick Fix):** Pause `Header` (`notifications`, `devices` 60s), `Sidebar` (`pending` 45s), and `DeviceManagement` (`stations` 15s) polling on HTTP `429`, and gate `Header`/`Sidebar` polling when SSE `isLive`.
- [ ] **`P24-DAIRY-009` (P2 — Medium Risk):** Consolidate `GET /staff/centers` (10 keys → 1), `GET /customers` (4 → 1), `GET /bills` (3 → 1), and scope ~55+ missing keys by `dairyId` (plus `centerId`/`userId` where relevant).
- [ ] **`P24-DAIRY-010` (P2 — Safe Quick Fix):** Fix missed invalidations (`PaymentRegister`, `CustomerDirectory`/`PendingApprovals`/`FaceEnrollmentList`/`RfidManagement`, `ReportsHub` P&L, `MilkSalesAndDispatch`), narrow `FeedInventory.invalidateAllFeed()` (11 → 1–3), decouple `PaymentRegister` `batchCenterId` from `paymentOverview`, unify duplicate `profit-loss` key.
- [ ] **`P24-DAIRY-011` (P2 — Safe Quick Fix):** Debounce (300ms) the 6 other un-debounced searches; move `AuthContext.tsx:109` `lastCheckedAt` to a ref; add backoff cap/controls to OCR `1500ms` polling fallback.
- [ ] **`P24-DAIRY-012` (P3 — Safe Quick Fix):** Remove repeated `deleteDatabase` query in `FeedInventory.tsx:256`, delete unused `dairy-indexeddb.ts` (432 lines), remove dead `dairyMeasurementConfig` invalidation, add `encodeURIComponent` on path params (`api/index.ts`), fix `Object.assign(headers, customHeaders)`, add `AbortController` to `LiveCollectionCounter` rate preview.

## [ ] Super Admin Issues (`apps/dfarm-super-admin`)

- [ ] **`P24-SUPER-001` (P1 — Safe Quick Fix):** Call `queryClient.clear()` in `AuthContext.tsx` on logout, expiry, and auth-expired event (currently 0 calls!).
- [ ] **`P24-SUPER-002` (P1 — Medium Risk):** Sync refreshed token & `expiresAt` into `AuthContext.session` (`client.ts:242-251`); do NOT clear session storage in `getActiveSession()` when refresh fails transiently (`rejected: false`).
- [ ] **`P24-SUPER-003` (P1 — Safe Quick Fix):** Move `POST /super-admin/reports/generate` (`ReportsPage.tsx:31-45`) to `useMutation` or `retry: false` so `retry: 1` never retries non-idempotent POST.
- [ ] **`P24-SUPER-004` (P1 — Medium Risk):** Wire `page`/`pageSize` into `ClayTable` & `apiClient.getDairies`/`getAdmins` and remaining 15+ unpaginated endpoints; add `limit=4` / count-only endpoints for `DashboardPage` & `AppLayout` badges.
- [ ] **`P24-SUPER-005` (P2 — Safe Quick Fix):** Remove redundant parent `refetch*()` calls where modals already call `invalidateQueries` (`DashboardPage`, `DairyListPage`, `DairyDetailPage`).
- [ ] **`P24-SUPER-006` (P2 — Safe Quick Fix):** Debounce (300ms) `AuditLogsPage`, `CentralStoreProductsPage`, and `TenantDatabaseManagerPage` searches.
- [ ] **`P24-SUPER-007` (P2 — Safe Quick Fix):** Unify the 4 `GET /dairies` cache keys, narrow `CentralStoreProductsPage` invalidation, and invalidate `['superAdminAmcAudit']` on AMC mutations.
- [ ] **`P24-SUPER-008` (P2 — Safe Quick Fix):** Use local `let cancelled = false` + `AbortController` + terminal 403 flag in `useSuperAdminRealtimeEvents.ts`; skip duplicate refresh when stored token rotated (`client.ts:265`); merge caller `signal` in `safeFetch:169`.
- [ ] **`P24-SUPER-009` (P3 — Safe Quick Fix):** Omit literal `'all'` query params; lazy-load hidden tabs & `readOnly` Maps SDK; guard `res.json()` calls; remove dead `rawToken`/unused `storage.ts`/prod test-purge export; add `'platform:admin'` fallback check.

## [ ] Shared API Client Issues

- [ ] **`P24-CUST-007` / `P24-DAIRY-003` / `P24-COL-008` / `P24-SUPER-008` (P1/P2 — Medium Risk):** Standardize timeout, `AbortSignal.any`, single-flight token refresh with sent-vs-current token comparison, single logout teardown, and 1 canonical tenant header (`X-Dairy-Tenant-Id`) + omit `Content-Type` on bodyless `GET`/`DELETE` (keep backend multi-header compat).
- [ ] **`P24-BE-014` (P2 — Safe Quick Fix):** Ensure `scripts/vite-api-proxy.mjs` does NOT silently target production Render when `VITE_API_PROXY_TARGET` is unset in local dev; remove duplicate `VITE_API_BASE_URL` key in root `.env`.

## [ ] Backend Endpoint Issues (`services/backend`)

- [ ] **`P24-BE-002` (P0 — High Risk, Requires PG17 Staging):** Batch-hydrate `BuyerOrderService.listBuyerCheckouts` (`401` → ~3–4 queries), `listDairyOrders`, and `listCentralOrders` (`301` parallel → ~3–4 queries) using `WHERE id = ANY($1)`.
- [ ] **`P24-BE-007` (P1 — Medium Risk, Requires PG17 Staging):** Replace `1+4N` sequential loop in `GET /api/v1/dairy-admin/centers/metrics` (`dairy-admin.routes.ts:593-775`) with grouped SQL queries; fix `exRes` filter forwarding.
- [ ] **`P24-BE-008` (P1 — Medium Risk, Requires PG17 Staging):** Parallelize `dashboard.routes.ts` sequential queries, reuse `organizations` & `serverTime`, add count-only mode to `CustomerParticipationService.getSummary()` when `includeCustomers: false`, and **fix missing `center_id` filter** on `payment_batches` / `customer_payouts`.
- [ ] **`P24-BE-009` (P1 — High Risk, Requires PG17 Staging):** Batch-load/insert in `billing.service.ts:generateBills` (keep canonical accounting 100% identical!), wrap `finalizePeriod` `FOR UPDATE` inside `withTransaction`, and memoize device/customer/config/rate-chart lookups per batch in `BulkCollectionSyncUseCase.ts`.
- [ ] **`P24-BE-010` (P1 — Medium Risk, Requires PG17 Staging):** Push `searchCatalog` filtering / `getProductDetail` / `refreshCartItems` into parameterized SQL with `LIMIT` + projections; move `syncCentralCategoriesToTenant` out of read-path; bound `runDueSubscriptionsOnce` and `releaseExpiredReservationsOnce`.
- [ ] **`P24-BE-011` (P2 — Medium Risk):** Add HTTP `compression` (skipping SSE streams), attach `req.rawBody` only on webhook routes, add `Cache-Control: no-store, private` on PII/financial JSON routes, add ETag/304 on static config endpoints.
- [ ] **`P24-BE-012` (P2 — Medium Risk):** Consolidate duplicate `/api/v1/auth` mount, remove double-auth on `tenantDatabaseRoutes`, remove/archive 10 unmounted legacy `modules/*` routers, plan Redis/shared rate-limit store for horizontal scaling.
- [ ] **`P24-BE-013` (P2 — Medium Risk):** Replace `fs.*Sync` in `ProductImageStorage`, `SupportAttachmentStorage`, `durable-statement-storage`, and `deflateRawSync` in `ReportSpreadsheetExporter` with async/streaming I/O; consider caching decrypted face templates in memory with invalidation; batch `NotificationService` transactions.
- [ ] **`P24-BE-015` (P3 — Safe Quick Fix):** Suppress `pino-http` logging on `/health/live`; skip background timer auto-start in `NODE_ENV=test`; remove per-verify `ensureTableExists()` in `DeviceChallengeService.ts:177`; plan deprecation of duplicate legacy dashboard aliases.

## [ ] Database Query & Pool Issues (`packages/database`, `supabase/migrations`)

- [ ] **`P24-BE-004` (P1 — High Risk, Requires PG17 Staging):** Remove `::text` casts on UUID equality in `AccountAuthorityService`, `PersonalDeviceService`, `centerScope`, `AmcEntitlementService` (with UUID regex guard); cache positive valid token checks briefly (e.g., 5–15s) or verify trade-off with revocation SLA; eliminate duplicate `buyerMembershipRepository.findById` & double `verifyStaff()` center lookup.
- [ ] **`P24-BE-005` (P1 — High Risk, Requires PG17 Staging):** Configure `statement_timeout` & `query_timeout` on central and tenant pools; tune `connectionTimeoutMillis` (60s → e.g. 5–10s fail-fast); add idle/LRU eviction cap on `tenantPools` Map; `.catch()` on `ROLLBACK` + `client.release(err)` on socket error; close DB pools & stop all timers in `stopServer()`; ensure RLS context on `wrapPgPool.query()` if required by policies.
- [ ] **`P24-BE-006` (P1 — High Risk, Requires PG17 Staging):** Add missing indexes using **`CREATE INDEX CONCURRENTLY`** (outside transactions, verified with `EXPLAIN (ANALYZE, BUFFERS)` on staging): `buyer_payment_transactions(checkout_id)` / `(provider_order_ref)`, `buyer_inventory_reservations(status, expires_at) WHERE status='RESERVED'`, `buyer_refunds(seller_order_id, created_at DESC)`, `buyer_payment_allocations(seller_order_id)`, `milk_collections`, `monthly_bills`, `retail_milk_sales`, `bulk_milk_dispatches`, `dashboard_events_outbox` partial index, `customers`, `devices`, `payment_batches`, `customer_payouts`, `customer_dairy_memberships`.
- [ ] **`P24-BE-014` (P2 — Medium Risk):** Replace `SELECT *` in top 14 services (`RetailAndBulkMilkSalesService`, `BuyerOrderService`, `SupportHelpdeskService`, `AnnualBonusService`, `MilkInventoryService`, etc.) with explicit column projections; combine 8 sequential `COUNT(*)` calls in `PostgresSuperAdminRepository.getDashboardMetrics`.

## [ ] Background Scheduler Issues

- [ ] **`P24-BE-001` (P0 — High Risk, Requires PG17 Staging):** Pin a dedicated `pg.PoolClient` (or `DIRECT_URL` / DB lease table) for `pg_try_advisory_lock`/`unlock` in `PlatformSchedulerCoordinator.ts` and `ShiftSessionScheduler.ts` (incompatible with pooled `db.query` & PgBouncer `:6543`); **assign distinct lock key** to eliminate `770104` collision between `ShiftSessionScheduler` and `buyerSubscriptions`.
- [ ] **`P24-BE-003` (P1 — High Risk, Requires PG17 Staging):** Replace `1s` idle outbox polling in `RealtimeEventPublisher.ts` with `LISTEN/NOTIFY` or adaptive backoff (e.g., `5s–15s` when idle / skip tenants with 0 SSE clients if cross-instance routing allows); **move `dispatchToClients(event)` (`res.write`) OUTSIDE the open DB transaction**.
- [ ] **`P24-BE-013` (P2 — Medium Risk, Requires PG17 Staging):** Paginate past the silent `100`-org cap in `listActiveTenantOrganizationIds()` for `notificationRetries` and `dairyOperationsSweep`; add `FOR UPDATE SKIP LOCKED` to `NotificationService.processRetries()`.

## [ ] Cache Issues

- [ ] Implement shared freshness-tiered `queryKeys.ts` & `staleTime` constants across all 4 apps (see [`DFARM_PHASE24_REACT_QUERY_CACHE_AUDIT.md`](DFARM_PHASE24_REACT_QUERY_CACHE_AUDIT.md)).
- [ ] Ensure every cache key includes `[domain, dairyId, centerId?, actorId, ...]` where scoped, and every logout/expiry/switch wipes React Query + Zustand + scoped storage.

## [ ] Security-Scope Risks

- [ ] **`P24-SEC-001` (P1 — Medium/High Risk):** Fix `buyer-payment-webhook.routes.ts:19` to verify HMAC over `req.rawBody`; add stricter invitation rate limiter on `staff.routes.ts:775,817,859`; restrict Google Maps API key(s) & stop writing cleartext key to `Paths.cache`; migrate Collection App plaintext `localStorage` tokens/station secret to safer storage/BFF cookie model where supported.
- [ ] **`P24-COL-005` (P1 — High Risk):** Scope all Collection App IndexedDB stores/queries by `dairyId` (+ `centerId` on sales/templates/pending); encrypt 128-D `faceEmbedding` in `pending_customer_registrations` via AES-GCM-256 (`biometric-keystore.ts`).
- [ ] **`P24-SUPER-001` (P1 — Safe Quick Fix):** Wipe `queryClient` on logout/expiry in Super Admin.
- [ ] **`P24-BE-008` (P1 — High Risk):** Fix missing `center_id` filter on `payment_batches` & `customer_payouts` in `dashboard.routes.ts:331-345`.
- [ ] **`P24-BE-011` (P2 — Medium Risk):** Add `Cache-Control: no-store, private` to PII/financial JSON endpoints.

## [ ] Performance Measurement Blockers

- [ ] **Isolated PG17 Staging DB:** Start Docker Engine / provision local PG17 with migrations `001`–`090` + synthetic seed (Phase 23.3/23.4/23.5 blocker carried forward). Do NOT run `EXPLAIN ANALYZE` or load tests against remote Supabase pooler.
- [ ] **Local Isolated Backend + Web Dev Servers:** Boot backend on `:4000` with staging DB + run Vite (`:5173`, `:5174`, `:5175`) with `VITE_API_PROXY_TARGET=http://127.0.0.1:4000` to capture real sanitized HARs and p50/p95 latencies.
- [ ] **Android Runtime Device / Emulator:** Free host RAM / attach physical Android device (`adb devices` = 0 currently), rebuild `app-release.apk` (stale from `2026-12-27`), and capture Axios/logcat timing against local staging backend.
- [ ] **Payment Gateway Sandbox:** Configure `BUYER_PAYMENT_PROVIDER` & `BUYER_PAYMENT_WEBHOOK_SECRET` in staging (currently unset → `503 PAYMENT_PROVIDER_NOT_CONFIGURED`).
