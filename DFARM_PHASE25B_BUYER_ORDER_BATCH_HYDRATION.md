# DFARM – PHASE 25B: BUYER ORDER BATCH HYDRATION (`P24-BE-002`)

**Priority:** P0  
**File Modified:** `services/backend/src/application/services/BuyerOrderService.ts`  
**Tests Added:** `services/backend/tests/phase25-backend-optimizations.test.mjs`  
**Classification:** **`SOURCE VERIFIED` / `TEST VERIFIED`** (`EXPLAIN ANALYZE` on PG17 staging: **`BLOCKED`**)

---

## 1. Root Cause Analysis

`BuyerOrderService.hydrateSellerOrder()` executed 3 separate SQL queries (`buyer_order_items`, `buyer_order_status_history`, `buyer_refunds`) per seller order:

- `listDairyOrders()` / `listCentralOrders()` (up to 100 rows): `1 + (3 × 100) = 301` queries (executed concurrently via `Promise.all`, exhausting the central pool `max: 15`).
- `listBuyerCheckouts()` (up to 50 checkouts): fetched checkouts (`1`), then looped `getBuyerCheckoutDetail()` per checkout (`50 × (2 + 3 × orders)` — **~401+ queries** for 100 nested seller orders).

---

## 2. Changes Implemented

- Added pure DTO mappers `buildSellerOrderDto()` and `buildCheckoutHeaderDto()` with zero behavior changes (preserving item ordering, history ordering, refund ordering, null handling, `roundHalfUp` rounding, `toIso` formatting, customer visibility, seller scope, and limits).
- Added **`hydrateSellerOrders(orderRows)`**:
  - Returns `[]` immediately when empty (`0` extra queries).
  - Deduplicates `orderIds` and issues **exactly 3** batched parallel queries with explicit column projections (no `SELECT *`, no cartesian join!):
    1. `buyer_order_items WHERE seller_order_id IN ($1::uuid, ...) ORDER BY created_at ASC, id ASC;`
    2. `buyer_order_status_history WHERE seller_order_id IN ($1::uuid, ...) ORDER BY created_at ASC, id ASC;`
    3. `buyer_refunds WHERE seller_order_id IN ($1::uuid, ...) ORDER BY created_at DESC, id DESC;`
  - Groups rows in memory using `Map<string, any[]>` keyed by `seller_order_id`.
- Refactored `hydrateSellerOrder()`, `getBuyerCheckoutDetail()`, `getBuyerOrderDetail()`, `listDairyOrders()`, `getDairyOrderDetail()`, `listCentralOrders()`, and `getCentralOrderDetail()` to use `hydrateSellerOrders()`.
- Refactored **`listBuyerCheckouts(scope)`**:
  - Query 1: Fetch up to 50 checkouts (explicit projection). If empty, returns `[]` (**1 query total**).
  - Query 2: Batch-fetch all seller orders for all `checkoutIds` (`WHERE checkout_id IN ($1::uuid, ...) ORDER BY created_at ASC, id ASC;`).
  - Queries 3–5: Call `hydrateSellerOrders(ordRes.rows)`.
  - Regroup hydrated seller orders back onto each checkout in original order.

### Important `pg-mem` Compatibility Fix Discovered During Testing
Running `phase23-checkout-and-payments.test.mjs` revealed that `pg-mem` returns `0` rows for `WHERE <indexed_uuid_col> = ANY($1::uuid[])` when a B-tree index exists on the column (`idx_bso_checkout`, `idx_boi_order`, `idx_bosh_order`). Switching to bounded parameterized `IN ($1::uuid, $2::uuid, ...)` (max 100 bind params, well within PostgreSQL 17's 65,535 limit) fixes `pg-mem` **and** uses the exact same B-tree index cleanly on PostgreSQL 17.

---

## 3. Instrumented Query Counts (Verified via Unit Test Query Counter)

| Endpoint / Method | Dataset | Phase 24 Static Est. | Phase 25 Measured | Reduction |
| --- | --- | ---: | ---: | ---: |
| `listDairyOrders()` | 0 orders | `1` | **`1`** | `0%` |
| `listDairyOrders()` | 100 orders | `301` | **`4`** | **`98.7%`** |
| `listCentralOrders()` | 0 orders | `1` | **`1`** | `0%` |
| `listCentralOrders()` | 100 orders | `301` | **`4`** | **`98.7%`** |
| `listBuyerCheckouts()` | 0 checkouts | `1` | **`1`** | `0%` |
| `listBuyerCheckouts()` | 50 checkouts / 100 mixed orders | `~401` | **`5`** | **`98.8%`** |

*(Service-level SQL queries, excluding shared auth middleware queries.)*

---

## 4. Verification Summary

- `phase25-backend-optimizations.test.mjs` (`P24-BE-002`): **3/3 PASS** (exact query counts + DTO parity + half-up rounding + mixed-seller grouping).
- `phase23-checkout-and-payments.test.mjs`: **PASS**.
- `phase23-1-checkout-rollback-and-runtime.test.mjs`: **7/7 PASS**.
- `phase23-2-concurrency-compensation-reconciliation.test.mjs`: **12/12 PASS**.
- `phase23-4-checkout-root-cause.test.mjs`, `phase23-5-address-checkout-integration.test.mjs`, `prompt5-orders-payments-subscriptions.test.mjs`: **PASS**.
- **Note:** Real PG17 `EXPLAIN (ANALYZE, BUFFERS)` latency benchmarks remain **`BLOCKED`**.
