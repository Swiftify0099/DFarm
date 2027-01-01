# DFarm Phase 23.2 — Exact Stock Reconciliation Report

- **Date**: `2027-01-01`
- **Arithmetic Model**: Exact fixed-point integer milli-units (`BigInt`, `NUMERIC(12,3)`, `1 unit = 1000 milli-units`) — zero floating-point approximation.
- **Status**: **`TEST VERIFIED`** (offline `pg-mem`) · **Production / PG17 Staging Data: `BLOCKED`**

## Stock Model Clarification (Zero Double-Counting)

In DFarm's store inventory model (`083`/`084`/`086`):
- Stock (`dairy_store_products.stock_quantity` / `central_store_products.stock_quantity`) is **already deducted immediately when checkout is placed** (recorded as `STOCK_OUT` in `*_stock_movements`).
- `buyer_inventory_reservations` (`RESERVED` for unpaid `ONLINE`, `COMMITTED` for `COD` or paid `ONLINE`) tracks ownership of those already-deducted units so they can be committed or released at most once — it is **NOT** subtracted a second time from `stock_quantity`.
- Formula verified:
  - Ledger Conservation: `Opening + Σ(STOCK_IN) - Σ(|STOCK_OUT|) = Current Product Stock Balance`
  - Active Reservation Conservation (store products with no manual adjustments): `Opening - Σ(active RESERVED + COMMITTED) - Σ(PENDING/RETRYING compensation qty) = Current Product Stock Balance`
  - Once pending compensations complete: `Opening - Σ(active RESERVED + COMMITTED) = Current Product Stock Balance`
- Milk tanks/batches (`milk_tanks`, `milk_batches`, `milk_inventory_movements`) are verified separately in `d3-inventory-and-pnl-reconciliation.test.mjs` (`3/3 PASS`) and `phase22-operations-audit.test.mjs` (`5/5 PASS`) and are untouched by store product checkout.

## Synthetic Product Reconciliation (`phase23-2` Test 11)

### 1. Synthetic `DAIRY_STORE` Product (`P232RECON-SKU`)

| Step | Event | Movement Delta | Product Balance | Active Reservations (`RESERVED`+`COMMITTED`) | Pending Compensation | Reconciliation State |
|---|---|---:|---:|---:|---:|---|
| 0 | Opening stock | `+25.000` | `25.000` | `0.000` | `0.000` | `EXACT (0.000 diff)` |
| 1 | Mixed `COD` checkout (`m1`) | `-2.250` | `22.750` | `2.250` (`COMMITTED`) | `0.000` | `EXACT` |
| 2 | `ONLINE` checkout + `CAPTURED` (`m2`) | `-1.750` | `21.000` | `4.000` (`COMMITTED`) | `0.000` | `EXACT` |
| 3 | `ONLINE` checkout pending (`m3`) | `-0.500` | `20.500` | `4.500` (`4.000 C + 0.500 R`) | `0.000` | `EXACT` |
| 4 | Expired `ONLINE` checkout (`m4`, tenant DB down during restore) | `-3.000` | `17.500` | `4.500` (`m4 RELEASED`) | **`3.000` (`PENDING`)** | **`PENDING_COMPENSATION` (explicitly tracked!)** |
| 5 | `reconcilePendingJobs()` recovers `m4` | `+3.000` | `20.500` | `4.500` | `0.000` | **`EXACT (0.000 diff)`** |

- **Ledger Net (`Σ delta_quantity`)**: `25.000 - 2.250 - 1.750 - 0.500 - 3.000 + 3.000 = 20.500`
- **Product Balance**: `20.500`
- **Opening − Active Reservations**: `25.000 - 4.500 = 20.500`
- **Unresolved Compensation Jobs**: `0`
- **Discrepancy**: **`0.000` (`0n` milli-units)**

### 2. Synthetic `DFARM_STORE` Product (`P232-RG-*`)

| Step | Event | Movement Delta | Product Balance | Active Reservations | Pending Compensation | Reconciliation State |
|---|---|---:|---:|---:|---:|---|
| 0 | Opening stock | `+20.000` | `20.000` | `0.000` | `0.000` | `EXACT` |
| 1 | Mixed `COD` checkout (`m1`) | `-1.500` | `18.500` | `1.500` (`COMMITTED`) | `0.000` | `EXACT` |
| 2 | `ONLINE` checkout + `CAPTURED` (`m2`) | `-2.000` | `16.500` | `3.500` (`COMMITTED`) | `0.000` | `EXACT` |
| 3 | Cancel `m1` Central order (atomic in-tx) | `+1.500` | `18.000` | `2.000` (`COMMITTED`) | `0.000` | `EXACT` |
| 4 | `ONLINE` checkout pending (`m3`) | `-0.500` | `17.500` | `2.500` (`2.000 C + 0.500 R`) | `0.000` | `EXACT` |

- **Ledger Net (`Σ delta_quantity`)**: `20.000 - 1.500 - 2.000 + 1.500 - 0.500 = 17.500`
- **Product Balance**: `17.500`
- **Opening − Active Reservations**: `20.000 - 2.500 = 17.500`
- **Unresolved Compensation Jobs**: `0`
- **Discrepancy**: **`0.000` (`0n` milli-units)**

## Discrepancies Found

**None (`0n` milli-units across product balances, reservation balances, movement ledgers, and compensation outbox).**
