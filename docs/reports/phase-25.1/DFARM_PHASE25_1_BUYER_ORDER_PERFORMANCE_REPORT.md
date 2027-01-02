# DFARM Phase 25.1 — Buyer Order Batch Hydration & Performance Report

- **File Audited:** `services/backend/src/application/services/BuyerOrderService.ts`
- **Tested Commit:** `ed0fd066ff0e6e65bb1f1e5592fc7cfa8aab17af`
- **Source & Query-Count Verification:** `VERIFIED_IN_SOURCE` / `VERIFIED_BY_AUTOMATED_TEST`
- **PostgreSQL 17 `EXPLAIN ANALYZE` & Index Usage:** **`BLOCKED`** (no isolated PG17 staging DB available)

---

## 1. Source Code Audit (`hydrateSellerOrders`, lines 1032–1097)

| Check | Status | Evidence / Detail |
| --- | --- | --- |
| No per-order N+1 query pattern | `VERIFIED_IN_SOURCE` | `listDairyOrders`, `listCentralOrders`, `listBuyerCheckouts`, `getBuyerCheckoutDetail`, `getBuyerOrderDetail`, `getDairyOrderDetail`, `getCentralOrderDetail` all route through `hydrateSellerOrders()`. |
| Parameterized `IN` placeholders | `VERIFIED_IN_SOURCE` | Uses `$1::uuid, $2::uuid, ...` built solely from array index (`orderIds.map((_, idx) => \`$${idx + 1}::uuid\`).join(', ')`) with values passed via parameter array. Zero SQL injection surface. |
| Empty ID list handled | `VERIFIED_IN_SOURCE` | `hydrateSellerOrders([])` returns `[]` (`L1033-1035`); `listBuyerCheckouts()` returns `[]` on zero checkouts (`L1152-1154`). |
| UUID validation | `VERIFIED_IN_SOURCE` (partial) | Detail endpoints validate `UUID_RE.test(...)` (`L1101`, `L1190`, `L1229`, `L1268`). List endpoints cast `$n::uuid` in SQL (rejects non-UUIDs safely). |
| Query parameter bounds / chunking | `VERIFIED_IN_SOURCE` (minor note) | Current list endpoints cap queries via `LIMIT 100` (`listDairyOrders`, `listCentralOrders`) and `LIMIT 50` (`listBuyerCheckouts`, typically ≤100 orders across 2 seller types). However, `hydrateSellerOrders()` itself has **no internal chunking loop** if a future caller passes >100 orders (or approaches PG's 65,535 bind-param limit). |
| Tenant / seller isolation routing | `VERIFIED_IN_SOURCE` | Tables live in `CONTROL_PLANE` (`db`). `listDairyOrders` filters `seller_type = 'DAIRY' AND organization_id = $1`; `listCentralOrders` filters `seller_type = 'DFARM_STORE' AND organization_id IS NULL`. |
| Grouping accuracy (items / history / refunds) | `VERIFIED_IN_SOURCE` | Uses three `Map<string, any[]>` structures keyed by `String(row.seller_order_id)`, avoiding cartesian joins and duplicates. |
| Orders without items/history/refunds | `VERIFIED_IN_SOURCE` | Falls back cleanly to `?? []` (`L1090-1093`). |
| Stable ordering & pagination | `VERIFIED_IN_SOURCE` | `items`: `ORDER BY created_at ASC, id ASC`; `history`: `ORDER BY created_at ASC, id ASC`; `refunds`: `ORDER BY created_at DESC, id DESC`; `buyer_checkouts`: `ORDER BY created_at DESC, id DESC LIMIT 50`; `buyer_seller_orders` lists: `ORDER BY created_at DESC, id DESC LIMIT 100`. |
| Deduplicated order IDs | `VERIFIED_IN_SOURCE` | `Array.from(new Set(orderRows.map((o) => String(o.id))))` (`L1037`). |
| Minor note: `statusFilter` | `VERIFIED_IN_SOURCE` | Parameterized safely (no injection), uppercased without explicit allowlist check (invalid statuses return empty array). |

---

## 2. Measured SQL Query Counts (8 Scenarios, Instrumented `BuyerOrderService`)

Executed directly against compiled `services/backend/dist/application/services/BuyerOrderService.js` with an in-memory query-counting `db.query` spy (matching schema contracts; **not** a physical PostgreSQL 17 timing benchmark):

| Scenario | SQL Query Count | Max Bind Params | Expected | Result |
| --- | ---: | ---: | --- | --- |
| 1 seller order (`listDairyOrders`) | **4** | 1 | 4 | **PASS** |
| 10 seller orders (`listDairyOrders`) | **4** | 10 | 4 | **PASS** |
| 100 seller orders (`listDairyOrders`, 10 with refunds) | **4** | 100 | ~4 (vs 301 pre-Phase 25) | **PASS** |
| 50 checkouts with 100 mixed-seller orders (`listBuyerCheckouts`) | **5** | 100 | ~5 (vs ~401 pre-Phase 25) | **PASS** |
| Empty dairy orders (`listDairyOrders`) | **1** | 1 | 1 | **PASS** |
| Empty buyer checkouts (`listBuyerCheckouts`) | **1** | 2 | 1 | **PASS** |
| Multi-tenant isolation (`org1` = 1 order, `org2` = 2 orders) | **4** | 1 | 4, `resultCount=1` | **PASS** |
| Order with no items, no history, no refunds | **4** | 1 | 4, `items=0` | **PASS** |

Additionally, `phase25-backend-optimizations.test.mjs` (`P24-BE-002`: **3/3 PASS**) verified full DTO parity, `listCentralOrders`, and exact query counts.

---

## 3. PostgreSQL 17 Staging Measurements (`EXPLAIN ANALYZE`)

| Metric | Status | Blocker |
| --- | --- | --- |
| Physical PG17 execution time (p50 / p95) | **`BLOCKED`** | Docker Engine stopped; no isolated PG17 staging DB |
| `EXPLAIN (ANALYZE, BUFFERS)` query plans | **`BLOCKED`** | Never run on remote Supabase production |
| Rows scanned vs rows returned | **`BLOCKED`** | Requires seeded synthetic PG17 staging DB |
| B-tree index usage verification (`IN ($1::uuid, ...)`) | **`BLOCKED`** | Requires seeded synthetic PG17 staging DB |
