# DFarm Phase 23.1 — Stock Rollback & Transaction Boundary Verification

- **Date**: `2027-01-01`
- **Test Suite Added**: `services/backend/tests/phase23-1-checkout-rollback-and-runtime.test.mjs` (7/7 PASS, offline `pg-mem`)
- **Production Code Modified**: **None** (per Phase 23.1 scope: no checkout rewrite; latent defects are documented below with exact line references for a focused follow-up patch).

## 1. `DAIRY_STORE` Compensation Logic Audit (`BuyerOrderService.ts`)

| Question | Answer | Evidence |
|---|---|---|
| Does the tenant transaction rollback already restore stock on intra-tenant failure? | **YES.** | Lines `564–629`: all `DAIRY_STORE` deductions + `STOCK_OUT` inserts execute inside a single `tdb.withTransaction(...)`. On physical PG (`TenantDatabaseManager.ts:2148-2167`) it executes `ROLLBACK`; on `pg-mem` (`TenantDatabaseManager.ts:2796-2838`) it invokes `backup.restore()`. Verified in `phase23-1` **Test 1** (`item 1` deducted then `item 2` failed → `item 1` back at `10`, version `1`, `0` `STOCK_OUT`, `0` `STOCK_IN`). |
| Is `STOCK_IN` compensation executed only when a separately committed deduction genuinely needs reversal? | **YES.** | `dairyDeductions` (lines `630–639`) is populated strictly **after** `tdb.withTransaction` resolves and commits. Therefore intra-tenant failures leave `dairyDeductions = []` and skip `compensateRestoreStock()`. Only post-tenant-commit control-plane failures (`db.withTransaction` throw, `DuplicateCheckoutSentinel`, or PG `23505`) populate `dairyDeductions` and trigger `STOCK_IN` compensation. Verified in `phase23-1` **Tests 1, 2, and 3**. |
| Can stock be restored twice? | **NO in normal single-call execution; latent risks exist under concurrency/crashes/expiry races.** | Intra-tenant rollback skips compensation. `compensateRestoreStock` runs at most once per `placeCheckout` catch block. `releaseOrderReservationsIdempotent()` uses atomic `WHERE id = $1 AND status IN ('RESERVED', 'COMMITTED')` so repeated cancellation calls return `0` (`phase23-1` **Test 4**). **However, see latent defects R1–R5 below.** |

## 2. `DFARM_STORE` Transaction Boundary Audit (`BuyerOrderService.ts`)

Static query-escape scan confirmed **zero** stray `db.query(...)` or `tdb.query(...)` calls inside either:
- `tdb.withTransaction` (lines `560–642`)
- `db.withTransaction` (lines `645–880`)

Everything in `DFARM_STORE` + control-plane checkout executes on the single transaction `client`:
1. In-tx idempotency re-check (`SELECT id FROM buyer_checkouts WHERE buyer_membership_id = $1 AND idempotency_key = $2 LIMIT 1`) → throws `DuplicateCheckoutSentinel`.
2. `central_store_products` optimistic-lock stock deduction (`WHERE id = $2 AND version = $3 AND stock_quantity >= $4::numeric`) + `central_store_stock_movements` (`STOCK_OUT`).
3. `INSERT INTO buyer_checkouts`
4. `INSERT INTO buyer_payment_transactions`
5. `INSERT INTO buyer_seller_orders`
6. `INSERT INTO buyer_order_items`
7. `INSERT INTO buyer_inventory_reservations`
8. `INSERT INTO buyer_payment_allocations`
9. `INSERT INTO buyer_order_status_history`

Notifications (`buyerNotificationService.emit`) run **strictly after** `db.withTransaction` commits (lines `904–907`). `DFARM_STORE` is **never** added to `dairyDeductions`, so `compensateRestoreStock` never double-restores `DFARM_STORE`.

### CRITICAL Offline Test-Double Discovery (`PostgresPool.ts:941-955`)

During `phase23-1` **Test 2** (initial run), injecting a failure at `INSERT INTO buyer_checkouts` after `central_store_products` deducted `10 → 9` revealed:
```text
{"targetSql":"INSERT INTO buyer_checkouts","stockBefore":10,"stockAfter":9,"stockOutBefore":0,"stockOutAfter":1,"stockInDelta":0}
```
A standalone `pg-mem` probe confirmed why:
```text
mid: [ { q: 9 } ] after client: [ { q: 9 } ] after pool: [ { q: 9 } ]
after backup.restore: [ { q: 9 } ]
```
- `pg-mem`'s `pool.connect()` treats `client.query('ROLLBACK')` as a **no-op** unless paired with `db.backup()` / `backup.restore()`.
- `TenantDatabaseManager.ts:2812-2824` **does** call `backup.restore()` on `pg-mem`, which is why `DAIRY_STORE` rollback genuinely reverted in `Test 1`.
- `PostgresPool.ts:941-955` **does not** save the `pg-mem` `db` instance or call `backup.restore()`, so `DFARM_STORE` rollback cannot be runtime-proven against `pg-mem`. Phase 23's test never caught this because it stubbed `controlDb.withTransaction = async () => { throw ... }` *before* any SQL ran inside the transaction.
- **Physical PostgreSQL impact**: `PostgresPool.ts:908-924` (real PG path) properly issues `BEGIN` → `callback(client)` → `COMMIT` / `ROLLBACK` → `client.release()`. **However, actual physical `DFARM_STORE` rollback execution remains `BLOCKED` until run against isolated PostgreSQL 17 staging.**

## 3. Rollback Path Regression Coverage (`phase23-1-checkout-rollback-and-runtime.test.mjs`)

| Test # | Rollback Path | Verified Outcome | Status |
|---|---|---|---|
| **Test 1** | Intra-tenant `DAIRY_STORE` failure (item 1 deducted, mid-tx `40001` before item 2) | `item 1` rolled back to `10` (v1), `0` `STOCK_OUT`, `0` `STOCK_IN`, `0` `buyer_checkouts` | **PASS** (`pg-mem`) |
| **Test 2** | Failure at each of the 7 control-plane inserts (`buyer_checkouts`, `buyer_payment_transactions`, `buyer_seller_orders`, `buyer_order_items`, `buyer_inventory_reservations`, `buyer_payment_allocations`, `buyer_order_status_history`) | Single-client `BEGIN` + `UPDATE central_store_products` + `ROLLBACK` (no `COMMIT`), `0` stray `db.query`, `DAIRY_STORE` compensated with exact `1` `STOCK_OUT` + `1` `STOCK_IN` pair, `DFARM_STORE` emitted `0` `STOCK_IN` movements, `0` notifications emitted; `pg-mem` `ROLLBACK` no-op confirmed on all 7 cases | **PASS** (protocol; real PG17 `ROLLBACK` **`BLOCKED`**) |
| **Test 3** | Duplicate idempotency recovery via both in-tx `DuplicateCheckoutSentinel` AND simulated PG `23505` after `DAIRY_STORE` committed | Both paths returned `isDuplicate: true` with winner's `checkout.id`, compensated committed `DAIRY_STORE` deduction (`STOCK_IN`), kept net stock `8` (from `10`), and left exactly `1` `buyer_checkouts` row | **PASS** (`pg-mem`) |
| **Test 4** | Cancel order + repeated `releaseOrderReservationsIdempotent()` | Cancel restored `1 → 2`; second call returned `0` and left stock at `2` | **PASS** (`pg-mem`) |
| **Test 6** | Race between `releaseExpiredReservationsOnce()` and mid-sweep `CAPTURED` webhook | **Reproduced real race defect (R1):** order ended `PLACED` + `PAID` while reservation flipped `COMMITTED → RELEASED` and stock jumped `4 → 5` | **PASS** (reproduces defect R1) |
| **Test 7** | Tenant DB outage during `compensateRestoreStock()` | **Reproduced real silent-swallow defect (R2):** original error rethrown, compensation error swallowed with zero retry outbox, `DAIRY_STORE` stock leaked `5 → 3` with `1` `STOCK_OUT` and `0` `STOCK_IN` | **PASS** (reproduces defect R2) |

## 4. Latent Defects / Risks Found (Not Modified in Phase 23.1)

| ID | Severity | Location | Finding | Recommended Follow-Up Fix |
|---|---|---|---|---|
| **R1** | **HIGH** | `BuyerOrderService.ts:1761-1770` + `1115-1122` | `releaseExpiredReservationsOnce()` selects `status = 'RESERVED' AND expires_at <= NOW()`, then delegates to `releaseOrderReservationsIdempotent()` which claims `status IN ('RESERVED', 'COMMITTED')`. If a `CAPTURED` webhook commits between those two queries, **paid order stock is released** while the order stays `PLACED` + `PAID`. **Reproduced in Test 6.** | Pass an `allowedStatuses: ('RESERVED')[]` parameter (or use a dedicated `releaseExpiredReservationAtomically` helper) requiring `WHERE status = 'RESERVED' AND expires_at IS NOT NULL AND expires_at <= NOW()` and checking `order_status = 'PENDING_PAYMENT'` inside one `db.withTransaction`. |
| **R2** | **HIGH** | `BuyerOrderService.ts:447-449` | `compensateRestoreStock()` has an empty `catch { // Logged best-effort; ... }` — does not log (`logger.error`) or enqueue a durable outbox retry record. A transient tenant DB disconnect permanently leaks `DAIRY_STORE` stock. **Reproduced in Test 7.** | Emit structured `logger.error` AND persist a durable central `buyer_notification_outbox` / compensation retry job (mirroring `reconcilePendingCodCashBookMirrors()`), replayed by `PlatformSchedulerCoordinator`. |
| **R3** | **MEDIUM** | `BuyerOrderService.ts:428-445` | `compensateRestoreStock()` updates `dairy_store_products` without `AND version = $4` optimistic locking (or retry loop) and `dairy_store_stock_movements` has no unique compensation `idempotency_key`. Concurrent checkouts during rollback can lose an update or corrupt movement `balance_before`/`balance_after`. | Add `WHERE ... AND version = $4` with bounded retry loop and a unique compensation reference/key on `dairy_store_stock_movements`. |
| **R4** | **MEDIUM** | `BuyerOrderService.ts:1108-1174` | `releaseOrderReservationsIdempotent()` claims `RELEASED` on `buyer_inventory_reservations` before restoring product stock outside a shared transaction (and without optimistic-lock `AND version = $n`). Process crash mid-loop leaks stock. | Wrap central claim + restore in `db.withTransaction`; add optimistic-lock retry on tenant `dairy_store_products` restore (and durable outbox on cross-DB failure). |
| **R5** | **LOW** | `BuyerOrderService.ts:389-416` | Unreachable `DFARM_STORE` branch remains inside `compensateRestoreStock()`. If future code ever pushes a rolled-back `DFARM_STORE` deduction into `dairyDeductions`, it would double-restore central stock. | Remove the dead `DFARM_STORE` branch from `compensateRestoreStock()` (or assert `d.sourceType === 'DAIRY_STORE'`). |
| **R6** | **TEST-ONLY** | `PostgresPool.ts:941-955` | `pg-mem` fallback in `PostgresPool.withTransaction()` lacks `db.backup()` / `backup.restore()`, making `ROLLBACK` a no-op in offline central-DB tests. | Store `memDbInstance` on `PostgresDatabase` and mirror `TenantDatabaseManager.ts`'s `backup.restore()` pattern on rollback (or run CI against real PostgreSQL 17). |
