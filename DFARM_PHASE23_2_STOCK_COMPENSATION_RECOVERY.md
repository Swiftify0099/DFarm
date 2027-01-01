# DFarm Phase 23.2 — Durable Stock Compensation & Recovery (R2)

- **Date**: `2027-01-01`
- **Status**: **`SOURCE VERIFIED` / `TEST VERIFIED` (offline `pg-mem`)** · **Real PG17 Schema Application: `BLOCKED`**

## Root Cause (R2 — HIGH)

`BuyerOrderService.compensateRestoreStock()` previously ended with an empty `catch { // Logged best-effort; ... }` block:
- Tenant DB failures (`ECONNREFUSED`, timeouts, tx rollbacks) were silently discarded.
- No durable compensation intent, retry metadata, error classification, backoff schedule, or monitoring surface existed.
- Phase 23.1 Test 7 reproduced permanent `DAIRY_STORE` stock leakage (`5 → 3` with `0` `STOCK_IN` movements).

## Database Architecture (Additive Migrations)

Because `buyer_checkouts` / `buyer_seller_orders` / `central_store_*` live in the **control-plane DB** while `dairy_store_*` lives in an isolated **tenant DB**, cross-DB ACID transactions are impossible. Phase 23.2 implements a durable transactional outbox pattern:

1. **[089_buyer_stock_compensation_and_movement_idempotency.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/089_buyer_stock_compensation_and_movement_idempotency.sql)** (`CONTROL_PLANE`):
   - `buyer_stock_compensation_jobs`: durable intent table with unique `idempotency_key`, `compensation_type` (`CHECKOUT_ROLLBACK` | `RESERVATION_RELEASE`), `source_type` (`DAIRY_STORE` | `DFARM_STORE`), `chk_bscj_org_scope` CHECK, `NUMERIC(12,3)` positive `quantity`, `status` (`PENDING` | `RETRYING` | `COMPLETED` | `PERMANENT_FAILURE`), `attempt_count`, `max_attempts` (default `8`), `next_retry_at`, `locked_at`, `locked_by`, `last_error_class`, `last_error_code`, `last_error_message`, `completed_at`, `completed_movement_id`.
   - `buyer_stock_compensation_events`: append-only audit log (`INTENT_CREATED`, `ATTEMPT_STARTED`, `VERSION_CONFLICT_RETRY`, `RETRY_SCHEDULED`, `COMPLETED`, `RECONCILED_ALREADY_APPLIED`, `PERMANENT_FAILURE`).
   - Nullable `idempotency_key` + unique index `uq_central_store_mov_idemp` on `central_store_stock_movements`.
   - Least-privilege RLS (`service_role` only, matching migrations `084`/`085`/`086`).
2. **[090_dairy_store_stock_movement_idempotency.sql](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/supabase/migrations/090_dairy_store_stock_movement_idempotency.sql)** (`TENANT_OPERATIONAL`):
   - Nullable `idempotency_key` + org-scoped unique index `uq_dairy_store_mov_org_idemp (organization_id, idempotency_key)` on `dairy_store_stock_movements`.
3. Registered both in [catalog.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/packages/database/src/catalog.ts), `PostgresPool.ts` (`pg-mem` test migrations), and `TenantDatabaseManager.ts` (`pg-mem` test migrations). `validateMigrationsDirectory()` passes (`quarantinedEntries: 1`, `activeEntries >= 86`).

## Implemented Recovery Flow ([BuyerStockCompensationService.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/BuyerStockCompensationService.ts))

- **Stable Unique Keys**:
  - `RESERVATION_RELEASE`: `resv-release:${reservation.id}` (at-most-once across retries, concurrent workers, restarts).
  - `CHECKOUT_ROLLBACK`: `chk-rb:${attemptId}:${productId}` (each physical `DAIRY_STORE` deduction attempt carries a unique `attemptId`, so repeated retries of the same deduction stay strictly idempotent while two distinct duplicate-race deduction attempts are each compensated once).
- **Exact Fixed-Point Arithmetic**: `toMilliUnits()` / `fromMilliUnits()` using `BigInt` (`1 unit = 1000 milli-units`) — zero floating-point drift.
- **No Silent Failures**: Every failure logs structured `logger.error(...)`, classifies error (`CONNECTION_UNAVAILABLE`, `TIMEOUT`, `VERSION_CONFLICT`, `TRANSACTION_ROLLBACK`, `SCHEMA_OR_CONSTRAINT`, `PRODUCT_NOT_FOUND`, `OWNERSHIP_MISMATCH`, `UNKNOWN_DB_ERROR`), records an audit event, and keeps the job `PENDING` (or transitions to `PERMANENT_FAILURE` for non-retryable errors or exhausted `max_attempts`, emitting deduplicated `PLATFORM_ADMIN` + `DAIRY_ADMIN` alert notifications).
- **Exponential Backoff**: `30s * 2^(attempt-1)` capped at `30m` (`5s * 2^(attempt-1)` capped at `5m` for `VERSION_CONFLICT`).
- **Commit-Before-Complete**: Job is marked `COMPLETED` with `completed_movement_id` strictly **after** the restoration transaction durably commits.
- **Crash-Safe Reconciliation**: On retry after a crash between tenant commit and control-plane completion, existing `idempotency_key` in `dairy_store_stock_movements` (or `central_store_stock_movements`) short-circuits without incrementing stock again, records `RECONCILED_ALREADY_APPLIED`, and marks the job `COMPLETED`.
- **Scheduler Recovery**: Added `buyerStockCompensations` job (`advisoryLockKey: 770106`, interval `60s`) to [PlatformSchedulerCoordinator.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/application/services/PlatformSchedulerCoordinator.ts).
- **Monitoring & Operator Control**:
  - `GET /api/v1/platform/central-store/stock-compensations` (`unresolvedOnly`, `status`, `organizationId`, summary counts + events)
  - `POST /api/v1/platform/central-store/stock-compensations/retry`
  - `GET /api/v1/dairy-store/stock-compensations` (strictly scoped to caller's `organizationId`)
  - `GET /api/v1/platform/central-store/scheduler/status` (now includes `buyerStockCompensations`)

## Verification

- `phase23-2` Test 5 (`ECONNREFUSED` → `TIMEOUT` → `40001` rollback → 3 concurrent retries → repeated API retry → `PRODUCT_NOT_FOUND` permanent failure + monitoring tenant isolation): **PASS (`TEST VERIFIED`)**.
- `phase23-2` Test 9 (crash boundary A after intent, crash boundary B stale lock after tenant `STOCK_IN`, restart recovery via `PlatformSchedulerCoordinator`): **PASS (`TEST VERIFIED`)**.
- `phase23-1` Test 7 (tenant outage during `placeCheckout` rollback now persists `PENDING` `CONNECTION_UNAVAILABLE` job and recovers `3 → 5` exactly once): **PASS (`TEST VERIFIED`)**.
- Real PostgreSQL 17 migration execution of `089`/`090` and multi-instance `pg_try_advisory_lock(770106)`: **`BLOCKED`** (no PG17 environment available).
