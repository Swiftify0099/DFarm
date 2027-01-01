# DFarm Phase 23.2 — Store Ownership Parity & Database Routing (R5)

- **Date**: `2027-01-01`
- **Status**: **`SOURCE VERIFIED` / `TEST VERIFIED` (offline `pg-mem`)** · **Real PG17 Verification: `BLOCKED`**

## Why the `DFARM_STORE` Branch Was Previously Dead

In `BuyerOrderService.placeCheckout()`:
- `DAIRY_STORE` deductions commit in a separate tenant DB transaction (`tdb.withTransaction`) before the control-plane transaction starts, so they are pushed into `dairyDeductions` for compensating rollback if control-plane commit fails.
- `DFARM_STORE` deductions execute **inside** the control-plane `db.withTransaction` alongside `buyer_checkouts`, so `ROLLBACK` reverts them automatically — they were (and still are) **never** pushed into `dairyDeductions`.
- Therefore the inline `if (d.sourceType === 'DFARM_STORE')` branch inside `compensateRestoreStock()` was unreachable, lacked optimistic locking, lacked `idempotency_key`, lacked durable intents, and swallowed errors. Meanwhile `releaseOrderReservationsIdempotent()` had its own separate duplicated `DFARM_STORE` and `DAIRY_STORE` SQL blocks.

## Schema Comparison & Explicit Routing

| Aspect | `DFARM_STORE` (Control-Plane DB) | `DAIRY_STORE` (Tenant Operational DB) |
|---|---|---|
| Tables | `central_store_products`, `central_store_stock_movements` (`084` + `089`) | `dairy_store_products`, `dairy_store_stock_movements` (`083` + `090`) |
| DB Client | `db` (`PostgresPool`) — **never** tenant DB | `tenantDbManager.getStrictTenantDb(orgId)` — **never** control-plane DB |
| Scope Column | `location_id` (no `organization_id`; `buyer_stock_compensation_jobs.organization_id IS NULL`) | `organization_id` (no `location_id`; `buyer_stock_compensation_jobs.organization_id IS NOT NULL`) |
| Unique Movement Index | `uq_central_store_mov_idemp (idempotency_key)` | `uq_dairy_store_mov_org_idemp (organization_id, idempotency_key)` |
| Optimistic Lock Clause | `WHERE id = $2 AND version = $3` | `WHERE id = $2 AND organization_id = $3 AND version = $4` |
| Stock Quantity Type | `NUMERIC(12,3)` (exact milli-units) | `NUMERIC(12,3)` (exact milli-units) |
| Release Atomicity | Same DB tx as reservation claim (`SAVEPOINT` + `markJobCompletedWithClient`) | Durable `PENDING` intent in control-plane tx + post-commit tenant tx + retry worker |

## Unified Ownership-Specific Implementation

- Both `BuyerOrderService.compensateRestoreStock()`, `claimAndStageOrderReservationReleasesTx()`, and the scheduler recovery worker now delegate to the **single canonical engine** in `BuyerStockCompensationService.ts`:
  - `restoreCentralStoreStockWithClient()` — strictly `central_store_*` SQL on control-plane DB.
  - `restoreDairyStoreStockAtomic()` — strictly `dairy_store_*` SQL on strict tenant DB.
- `validateOwnershipScope()` rejects `DFARM_STORE` with non-null `organizationId` and `DAIRY_STORE` with null `organizationId` (`OWNERSHIP_MISMATCH`, `PERMANENT_FAILURE`, zero cross-DB SQL). This invariant is also enforced at the database layer via `chk_bscj_org_scope`.
- `placeCheckout()` still **never** pushes `DFARM_STORE` deductions into `dairyDeductions`, preventing any rollback double-restore.

## Verification (`phase23-2` Test 8 & `phase23-1` Test 2)

- Direct `DFARM_STORE` compensation via `compensateRestoreStock()`: restores `7.000 → 10.000`, `1` `STOCK_IN` movement, job `COMPLETED`; replay is a no-op (**`TEST VERIFIED`**, `pg-mem`).
- Ownership mismatch (`DFARM_STORE` with `organizationId`): rejected fail-closed (`completed = 0`, zero cross-DB SQL) (**`TEST VERIFIED`**, `pg-mem`).
- `DFARM_STORE` rollback on expiry `INSERT INTO central_store_stock_movements`: reservation stays `RESERVED`, order stays `PENDING_PAYMENT`, stock stays `8.000` (**`TEST VERIFIED`**, `pg-mem`).
- `DAIRY_STORE` rollback on `INSERT INTO dairy_store_stock_movements` (`40001`): tenant stock stays `8.000`, `0` `STOCK_IN` movements, job stays `PENDING` (`TRANSACTION_ROLLBACK`) (**`TEST VERIFIED`**, `pg-mem`).
- Mixed checkout 7-point failure test (`phase23-1` Test 2): `DFARM_STORE` emits `0` `STOCK_IN` compensation movements and rolls back cleanly on `pg-mem`; `DAIRY_STORE` emits exact `1:1` `STOCK_OUT`/`STOCK_IN` (**`TEST VERIFIED`**, `pg-mem`; PG17 **`BLOCKED`**).
