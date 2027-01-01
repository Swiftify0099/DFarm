# DFarm Phase 23.2 — PostgreSQL & `pg-mem` Transaction Verification (R6)

- **Date**: `2027-01-01`
- **Test-Double (`pg-mem`) Transaction Verification**: **`TEST VERIFIED`**
- **Real PostgreSQL 17 Verification**: **`BLOCKED`**

## Clear Separation: Test Double vs. Real PostgreSQL 17

| Environment | Status | Details |
|---|---|---|
| `pg-mem` (`PostgresPool.withTransaction`) | **`TEST VERIFIED`** | Fixed in Phase 23.2 to snapshot/restore via `db.backup()`/`backup.restore()`, serialize concurrent tx/queries with an async mutex, and emulate `SAVEPOINT`/`RELEASE`/`ROLLBACK TO SAVEPOINT`. |
| `pg-mem` (`TenantDatabaseManager.withTransaction`) | **`TEST VERIFIED`** | Already used `acquireMutex()` + `db.backup()`/`backup.restore()` + savepoints; now also runs Migration `090`. |
| Real PostgreSQL 17 | **`BLOCKED`** | No local `psql`, `postgres`, Windows PostgreSQL service, or Docker runtime is installed. Live Supabase (`fecxjzwookyirqbptsqg.supabase.co`) was strictly excluded from test writes. |

`pg-mem` is **NOT** equivalent to PostgreSQL 17 (it omits real MVCC, true `FOR UPDATE` row locking, `pg_try_advisory_lock`, RLS evaluation, and real `ON CONFLICT ... DO NOTHING RETURNING` conflict suppression).

## What Changed in [PostgresPool.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/database/PostgresPool.ts) (Test-Compatible Fallback Only)

The **physical PostgreSQL** `withTransaction()` path (`BEGIN` → `callback(client)` → `COMMIT` / `ROLLBACK` → `client.release()`) was **not weakened or altered**.

Changes were confined strictly to the `if (canFallbackToMem)` `pg-mem` fallback:
1. Stored `this.memDbInstance = db` inside `getOrCreateTestMemDb()`.
2. Added `acquireMemDbMutex()` async mutex (matching `TenantDatabaseManager.ts`) across `pg-mem` `query()` and `withTransaction()` so concurrent `db.backup()` / `backup.restore()` snapshots can never wipe a sibling committed transaction.
3. Snapshotted `const backup = this.memDbInstance?.backup?.()` before `BEGIN` and called `backup.restore()` in `catch` after `ROLLBACK` (using `.catch(() => {})` only on rollback cleanup so the original error is never masked).
4. Added `executePgMemSavepointSql()` supporting `SAVEPOINT`, `RELEASE [SAVEPOINT]`, and `ROLLBACK TO [SAVEPOINT]` inside `pg-mem` transactions.
5. Added `089_buyer_stock_compensation_and_movement_idempotency.sql` to `testMigrationFiles`.

## Additional `pg-mem` Behavioral Finding Discovered & Mitigated

A standalone probe (`node --input-type=module`) confirmed that `pg-mem` returns the **existing conflicting row** instead of 0 rows on `INSERT ... ON CONFLICT (...) DO NOTHING RETURNING id;`:
```text
{ aRows: 1, bRows: 1, total: 1, b: [ { id: '0c155138-6844-4cd7-a6c7-e2409d056486' } ] }
```
Mitigation applied in `BuyerPaymentService.ts` (`buyer_webhook_events`) and `BuyerStockCompensationService.ts` (`buyer_stock_compensation_jobs`, `central_store_stock_movements`, `dairy_store_stock_movements`): generate explicit `UUID` IDs and check `ins.rows.length === 0 || String(ins.rows[0].id) !== generatedId`. This is 100% safe on PostgreSQL 17 and eliminates the `pg-mem` bug without extra round-trips.

## Test Evidence

- `phase23-2` Test 10:
  - Throw after `INSERT` → `0` rows visible afterward (`ROLLBACK` restored state).
  - `SAVEPOINT sp_test_1` → write → `ROLLBACK TO SAVEPOINT sp_test_1` → `COMMIT` kept pre-savepoint row (`1`) and dropped rolled-back row (`0`).
  - Concurrent `Promise.allSettled([commitTx, rollbackTx])` kept committed row (`1`) and dropped rolled-back row (`0`).
- `phase23-1` Test 2 (all 7 control-plane insert failure points):
  - Single-client `BEGIN` + `UPDATE central_store_products` + `ROLLBACK` (no `COMMIT`), `0` stray `db.query` calls.
  - `pgMemRollbackGapObserved.length === 0` (previously `7/7` no-op gaps in Phase 23.1!).
  - `DFARM_STORE` stock and movement counts reverted cleanly on all 7 cases with `0` `STOCK_IN` double-restores.
- `phase23-2` Test 8: `DFARM_STORE` rollback on expiry `STOCK_IN` insert reverted reservation/order/stock cleanly; `DAIRY_STORE` rollback on tenant `STOCK_IN` insert reverted stock cleanly and left job `PENDING`.
