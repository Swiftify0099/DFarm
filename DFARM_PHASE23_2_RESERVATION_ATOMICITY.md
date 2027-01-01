# DFarm Phase 23.2 — Reservation Atomicity & Optimistic Locking (R3 & R4)

- **Date**: `2027-01-01`
- **Status**: **`SOURCE VERIFIED` / `TEST VERIFIED` (offline `pg-mem`)** · **Real PG17 Locking & Constraints: `BLOCKED`**

## R3 — Optimistic Locking & Unique Movement Protection

### Previous Defects
- `compensateRestoreStock()` and `releaseOrderReservationsIdempotent()` updated `dairy_store_products` and `central_store_products` without checking `AND version = $n`, allowing lost updates under concurrent checkouts.
- Neither `dairy_store_stock_movements` nor `central_store_stock_movements` had a unique idempotency constraint on compensation/release movements.

### Changes Implemented
- **Tenant DB (`DAIRY_STORE`)**: `restoreDairyStoreStockAtomic()` selects with `FOR UPDATE`, executes `UPDATE dairy_store_products ... WHERE id = $2 AND organization_id = $3 AND version = $4 RETURNING id, version`, and retries inside a bounded loop (`maxVersionRetries = 5`) on 0-row conflict. Exhausting retries throws `StockVersionConflictError` (`errorClass = 'VERSION_CONFLICT'`, retryable — never silently dropped).
- **Control-Plane DB (`DFARM_STORE`)**: `restoreCentralStoreStockWithClient()` selects with `FOR UPDATE`, executes `UPDATE central_store_products ... WHERE id = $2 AND version = $3 RETURNING id, version, location_id` inside a `SAVEPOINT` with bounded retry (`maxVersionRetries = 5`).
- **Checkout Deduction Paths**: `BuyerOrderService.placeCheckout()` now also locks stock rows with `FOR UPDATE`, uses exact milli-units, enforces `AND version = $4` / `AND version = $3`, and writes `idempotency_key = 'chk-out:' + attemptId + ':' + productId` on `STOCK_OUT` movements.
- **Unique Indexes** (standard non-partial unique indexes allowing multiple `NULL`s for legacy/manual movements without triggering `pg-mem` partial-index planner bugs):
  - `uq_central_store_mov_idemp` on `central_store_stock_movements (idempotency_key)` (Migration `089`).
  - `uq_dairy_store_mov_org_idemp` on `dairy_store_stock_movements (organization_id, idempotency_key)` (Migration `090`).
- **Duplicate Movement Rollback Guard**: `INSERT ... ON CONFLICT ... DO NOTHING RETURNING id` compares returned `id` against the generated `newMovementId` (fixes `pg-mem`'s bug where `DO NOTHING RETURNING` returns the existing row!). On conflict, `DAIRY_STORE` throws `DuplicateMovementSentinel` (rolling back the redundant `UPDATE` via tenant tx), and `DFARM_STORE` executes `ROLLBACK TO SAVEPOINT`.
- **Note on Existing Constraints Reviewed**: Migrations `083` (`dairy_store_stock_movements`) and `084` (`central_store_stock_movements`) had zero prior `idempotency_key` columns or unique indexes; migrations `089` and `090` are strictly additive with no conflicting constraints.

## R4 — Reservation Release Atomicity

### Previous Defect
`releaseOrderReservationsIdempotent()` updated `buyer_inventory_reservations` to `RELEASED` outside any transaction before attempting stock restoration (and without a durable intent), so a crash mid-loop permanently claimed the reservation while leaking stock.

### Changes Implemented
- Replaced claim-before-restore with atomic `claimAndStageOrderReservationReleasesTx(client, ...)` executing inside `db.withTransaction(...)` under the canonical lock order (`checkout → payment_tx → orders → reservations`):
  - **For `DFARM_STORE`**: reservation claim + `buyer_stock_compensation_jobs` intent + `central_store_products` optimistic-locked restore + `central_store_stock_movements` `STOCK_IN` + job `COMPLETED` all commit **atomically in one control-plane transaction**.
  - **For `DAIRY_STORE`**: reservation claim + durable `PENDING` `buyer_stock_compensation_jobs` intent + `INTENT_CREATED` event (+ order `CANCELLED` + history + checkout status recomputation) commit **atomically in one control-plane transaction**. Cross-DB tenant restoration executes strictly post-commit via `executeCompensationJob()` and remains durably recoverable across any failure or restart.
- `transitionOrderStatus()` now runs state validation, ownership check, status update (`AND order_status = $7`), `buyer_order_status_history` insert, `claimAndStageOrderReservationReleasesTx`, and `buyer_checkouts.checkout_status` recomputation in one atomic control-plane transaction.
- **Lifecycle Guard on Direct `releaseOrderReservationsIdempotent()`**: `COMMITTED` reservations may only be released when `order.order_status` is `CANCELLED` or `REJECTED` (and never on active `COD`/`PLACED`/`PAID` orders or expiry sweeps).

## Verification

- `phase23-2` Test 6: Verified `AND version = $4` in SQL, external concurrent bump `6 → 5 (v1 → v2)` triggered retry without lost update (`5 + 2 = 7.000`, `v3`, `VERSION_CONFLICT_RETRY` event logged), conflict exhaustion persisted `PENDING` (`VERSION_CONFLICT`), duplicate non-null keys rejected on both `dairy_store_stock_movements` and `central_store_stock_movements`, and multiple `NULL` keys allowed (**`TEST VERIFIED`**, `pg-mem`).
- `phase23-2` Test 7: Active `COD` and `PAID` orders refused direct `releaseOrderReservationsIdempotent()` (`0` released); concurrent cancel returned `[200, 409]` with `1` `STOCK_IN` movement and exact stock `5.000`; repeat release returned `0` (**`TEST VERIFIED`**, `pg-mem`).
- `phase23-2` Test 9: Crash after intent and crash after tenant `STOCK_IN` both recovered cleanly with zero duplicate movements (**`TEST VERIFIED`**, `pg-mem`).
- Real PostgreSQL 17 DDL / index / lock enforcement: **`BLOCKED`**.
