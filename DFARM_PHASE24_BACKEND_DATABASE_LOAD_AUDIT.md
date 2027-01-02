# DFARM – PHASE 24: BACKEND, DATABASE & CONNECTION POOL LOAD AUDIT

**Targets:** `services/backend`, `packages/database`, `supabase/migrations` (`001`–`090`, 89 files)  
**Evidence Basis:** **100% static source inspection.** No `EXPLAIN ANALYZE` or load test executed (local `psql` absent; root `.env` targets remote Supabase pooler `aws-1-ap-northeast-2.pooler.supabase.com:6543` — strictly off-limits).

---

## 1. Connection Pool Configuration & Lifecycle (`P24-BE-005`)

**Env var names only (zero values exposed):** `CENTRAL_DATABASE_URL`, `DATABASE_URL`, `DATABASE_PROVISIONER_URL`, `DIRECT_URL`, `DATABASE_TLS_MODE`, `TENANT_POOL_MAX`, `TENANT_POOL_IDLE_TIMEOUT_MS`, `TENANT_POOL_CONNECTION_TIMEOUT_MS`.

| Pool | File:Line | `max` | `min` | `idleTimeoutMillis` | `connectionTimeoutMillis` | `statement_timeout` / `query_timeout` | Issues |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Central | `PostgresPool.ts:90-96` | **`15`** (hardcoded) | `0` | `TENANT_POOL_IDLE_TIMEOUT_MS` (`30000`) | `TENANT_POOL_CONNECTION_TIMEOUT_MS` (`env.ts` default **`60000`**, code fallback `30000`) | **NONE** (JS `withTimeout` race at `:865` does NOT cancel PG query!) | `max: 15` saturated by `/dairy-store/orders` (`301` parallel queries); `60s` stall on exhaustion |
| Tenant | `TenantDatabaseManager.ts:154-166` | `TENANT_POOL_MAX` (**`5`**) | `0` | `30000` | **`60000`** (`env.ts` default) | **NONE** (no JS wrapper in `wrapPgPool.query()` at `:2147` either) | **No idle tenant pool eviction / LRU cap** — `tenantPools` Map grows forever |
| Admin / Provisioner | `TenantDatabaseManager.ts:171-177` | pg default `10` | `0` | pg default `10000` | `60000` | **NONE** | Temporary pool during provisioning |
| Deprovision Scan | `TenantDatabaseManager.ts:1577` | single `pg.Client` | — | — | `<=10000` | `statement_timeout: 5000` | Only place `statement_timeout` is set anywhere in backend! |

**Leak / Transaction / Shutdown Risks:**
- **`ROLLBACK` & `client.release()` (`PostgresPool.ts:975-978`, `TenantDatabaseManager.ts:2161-2167`):** `await client.query('ROLLBACK')` lacks `.catch(() => {})` (masks root error on dead socket), and `client.release()` never passes `err` (can return broken/unsynced socket to pool!).
- **Missing shutdown cleanup (`server.ts:71-95`):** `stopServer()` does **NOT** call `db.close()` or `tenantDbManager.closeAllPools()`, nor stop `RealtimeEventPublisher`, `SuperAdminRealtimePublisher`, `SseTicketService`, `TokenRevocationService`, or `OcrExtractionJobService` timers.
- **No-op `FOR UPDATE` (`billing.service.ts:991`):** Runs `SELECT * FROM billing_periods WHERE id = $1 FOR UPDATE;` outside `withTransaction` (lock immediately released).
- **Open tx holding slow network writes (`RealtimeEventPublisher.ts:800-844`):** Calls `dispatchToClients(event)` (`res.write()` to slow SSE sockets!) **inside** the DB tx holding `FOR UPDATE SKIP LOCKED` rows before `COMMIT`.
- **RLS context gap (`TenantDatabaseManager.ts:2154`):** `wrapPgPool.withTransaction()` calls `set_config('app.current_organization_id', $1, true)`, whereas `wrapPgPool.query()` does **not** — direct queries rely on role bypass or fail closed on strict RLS tables.
- **PgBouncer transaction-pooling incompatibility:** `PlatformSchedulerCoordinator.ts:247-274` & `ShiftSessionScheduler.ts:68-262` call session-level `pg_try_advisory_lock`/`unlock` via `db.query(...)` on a pooled `pg.Pool` (`P24-BE-001`) — note root `.env` uses Supabase pooler port **`6543`** (transaction pooler)!

---

## 2. Per-Request Middleware DB Amplification (`P24-BE-004`)

| Actor / Route Path | Central Queries (Before Handler) | Tenant Queries | Root Cause |
| --- | ---: | ---: | --- |
| Non-mobile `STAFF` | **4** | `0` | `revoked_tokens` + `users JOIN organizations` + `user_center_assignments JOIN dairy_centers` + `staff_permission_grants` |
| Mobile `STAFF` | **6** | `0` | +2 (`global_mobile_app_devices`, `global_mobile_app_sessions`) |
| `FARMER_CUSTOMER` | **2–4** | **1** | + `customers LEFT JOIN dairy_centers` on tenant DB |
| `MILK_BUYER` | **2–4** | `0` | **+1 duplicate** `buyerMembershipRepository.findById()` inside every `/buyer/*` handler! |
| `resolveStaffCenterScope(verifyDbAssignments: true)` | **+2** | **+2** | Duplicates `verifyStaff()` center assignments lookup |
| `/dairies/:id/database/*` & `/super-admin/tenants/:id/database/*` | **8–12** (2×!) | `0` | Double `authenticate` (`dairies.routes.ts:2835` / `super-admin.routes.ts:148,989` + `tenant-database.routes.ts:12`) |
| Valid token revocation check | **1 every req** | `0` | `TokenRevocationService.ts:154-199` caches **only revoked** keys (negative/valid always hits DB) |

**Index-defeating `::text` casts on UUID columns** (re-enable UUID B-tree indexes after strict UUID format validation!):
- `AccountAuthorityService.ts:81,147,253,269,336,479`
- `PersonalDeviceService.ts:764,802`
- `centerScope.ts:119-120,192-193,199`
- `AmcEntitlementService.ts:265,301`

**Repeated schema/sync on request path:** `DeviceChallengeService.ts:177` runs `ensureTableExists()` per challenge verify; `DairyStoreService.ts:249-380` runs `syncCentralCategoriesToTenant` (reads + loop INSERT/UPDATE) inside `listCategories`/`listProducts`.

---

## 3. Route Inventory & Duplicate Mounts (`P24-BE-012`)

- **730 active Express route registrations** (`697` unique handlers + `25` `/collection/*` alias + `2` `/settings/snf-formula` alias + `6` root HTML/JS routes).
- **10 unmounted legacy dead route files** (incl. `modules/dashboard`, `modules/ledger`, `modules/reports`, `modules/rfid`, `modules/customers`, `modules/collections`, `modules/feed`, `modules/notifications/*`, `modules/sync` `deviceRouter`).
- **Overlapping mounts:**
  - `/api/v1/auth` mounted **twice** (`presentation/routes/auth.routes.ts` + `modules/auth/auth.routes.ts`).
  - `/api/v1/collections` AND `/api/v1/collection` (25×2).
  - `/api/v1/collections/snf-formula` AND `/api/v1/settings/snf-formula` (2×2).
  - `/api/v1/payments` mixes `presentation` (6 routes, `req.user`) falling through to `modules` (31 routes, `req.auth`).
  - `/api/v1/customers` mounts both `customerRoutes` (48, incl. 18 biometric aliases) + `customerBiometricRouter` (3, `req.auth`).
  - `/api/v1/dairies/:dairyId/database` AND `/api/v1/super-admin/tenants/:dairyId/database` (14×2, both double-auth).
- **Note on Phase 23.5 dirty diff:** `services/backend/src/presentation/routes/buyer-catalog.routes.ts:84-94` fixes `req.body.globalCustomerId` comparison (`req.user?.globalCustomerId` instead of `req.user?.userId`, case-insensitive). Zero perf impact; pure tenant/owner security fix.

---

## 4. Schema, Migrations & Missing Index Recommendations (`P24-BE-006`)

- **89 SQL files** (`001_extensions_and_common.sql` → `090_dairy_store_stock_movement_idempotency.sql`). Duplicate `031` properly quarantined (`031_remove_dairy_admin_7507495615.sql` → `MANUAL_REVIEW_REQUIRED`).
- **Zero `CREATE INDEX CONCURRENTLY`** usages across inspected migrations (Phase 23.3 already flagged blocking `SHARE` locks in `089`/`090` on large existing tables).

> **DO NOT create or drop indexes during Phase 24.** In implementation, apply via `CREATE INDEX CONCURRENTLY` outside transactions on staging first, then verify plans with `EXPLAIN (ANALYZE, BUFFERS)`.

| Priority | Table & Proposed Index | Benefit | Risk |
| --- | --- | --- | --- |
| **P0** | Remove `::text` casts in `AccountAuthorityService`, `PersonalDeviceService`, `centerScope`, `AmcEntitlementService` | Restores existing PK/FK UUID B-tree lookups on every auth request | Low (guard UUID regex first to avoid `22P02`) |
| **P0** | `buyer_payment_transactions (checkout_id)` and `(provider_order_ref) WHERE provider_order_ref IS NOT NULL` | Eliminates seq scans & lock extension on webhooks/cancel/expiry | Very low |
| **P0** | `buyer_inventory_reservations (status, expires_at) WHERE status = 'RESERVED'` | Shrinks 5-min expiry sweep to tiny partial index | Very low |
| **P0** | `buyer_refunds (seller_order_id, created_at DESC)` | Removes seq scan inside every `hydrateSellerOrder()` | Very low |
| **P1** | `buyer_payment_allocations (seller_order_id)` | Speeds order refund/settlement lookups | Very low |
| **P1** | `milk_collections (organization_id, business_date)` & `(customer_id, business_date DESC)` | Speeds org dashboards & farmer history | Medium (write overhead; build concurrently) |
| **P1** | `monthly_bills (organization_id, center_id, bill_status)` & `(customer_id, billing_period_id)` | Speeds dashboard summary & `generateBills` duplicate check | Low |
| **P1** | `retail_milk_sales (organization_id, business_date, center_id)` & `bulk_milk_dispatches (organization_id, dispatch_date, center_id)` | Speeds daily sales summaries | Low |
| **P1** | `dashboard_events_outbox (organization_id, created_at ASC, id ASC) WHERE status = 'PENDING'` | Stops scanning `PUBLISHED` rows every 1s | Low |
| **P2** | `customers (organization_id, primary_center_id) WHERE is_deleted = FALSE` | Speeds center-scoped counts | Low |
| **P2** | `devices (organization_id, center_id, status)` | Speeds station health & shift scheduler | Very low |
| **P2** | `payment_batches (organization_id, status)` & `customer_payouts (organization_id, status)` | Speeds dashboard payout/batch counts | Very low |
| **P2** | `customer_dairy_memberships (tenant_customer_id)` | Supports `verifyCustomer` without leading `organization_id` | Very low |

---

## 5. `SELECT *` & `COUNT(*)` Density (`P24-BE-014`)

- **Top `SELECT *` files:** `RetailAndBulkMilkSalesService.ts` (39), `SupportHelpdeskService.ts` (24), `BuyerOrderService.ts` (24), `AnnualBonusService.ts` (24), `MilkInventoryService.ts` (23), `AdvanceService.ts` (18), `billing.service.ts` (12), `CentralStoreService.ts` (11), `AccountDeletionService.ts` (11), `DairyStoreService.ts` (10), `PostgresSuperAdminRepository.ts` (10), `DairyMeasurementConfigService.ts` (9), `batch.service.ts` (8), `PersonalDeviceService.ts` (8).
- **Top `COUNT(*)` files:** `PostgresSuperAdminRepository.ts` (13), `billing.service.ts` (11), `reports.routes.ts` (9), `dashboard.routes.ts` (5), `rate-charts.routes.ts` (5), `RetailAndBulkMilkSalesService.ts` (5), `payout.service.ts` (5), `dairy-admin.routes.ts` (4), `ledger.service.ts` (4).
