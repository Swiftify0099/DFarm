# Milk Tank/Batch Inventory, Feed Stock & P&L Accounting (D3)

> **Source of truth:** [077_milk_tank_batch_inventory.sql](file:///supabase/migrations/077_milk_tank_batch_inventory.sql), [MilkInventoryService.ts](file:///services/backend/src/application/services/MilkInventoryService.ts), [RetailAndBulkMilkSalesService.ts](file:///services/backend/src/application/services/RetailAndBulkMilkSalesService.ts), [FeedAccountingService.ts](file:///services/backend/src/application/services/FeedAccountingService.ts), [reports.routes.ts](file:///services/backend/src/presentation/routes/reports.routes.ts)

## 1. Milk Tank & Batch Inventory Model (`077`)

- **Tables Added (Tenant Operational DB, RLS enabled):**
  - `milk_tanks`: Tank master per center (`KG` or `LITERS` unit consistency enforced).
  - `milk_batches`: Source batch traceability linking milk intake -> tank storage -> closing stock.
  - `milk_inventory_movements`: Immutable, signed movement ledger (`INTAKE_FROM_COLLECTION`, `TRANSFER_IN`, `TRANSFER_OUT`, `RETAIL_SALE`, `BULK_DISPATCH`, `WASTAGE_LOSS`, `QUALITY_HOLD`, `QUALITY_RELEASE`, `QUALITY_REJECT`, `PHYSICAL_ADJUSTMENT`, `REVERSAL`).
  - `milk_collection_batch_allocations`: Unique constraint preventing the same milk collection transaction from being double-allocated into tanks.
- **Dispatch & Sale Linkage:** Nullable `source_tank_id`, `source_batch_id`, `source_movement_id` on `retail_milk_sales` and `bulk_milk_dispatches` preserve backward compatibility while atomically deducting selected tank/batch inventory inside database transactions (`SELECT ... FOR UPDATE`).

## 2. Inventory Integrity Protections

- Negative stock blocked unconditionally inside atomic DB transactions.
- Cross-tank transfers lock source and destination tanks in deterministic UUID order to prevent deadlocks and validate identical measurement units (`KG` vs `LITERS`).
- Historical movements are never mutated or deleted; corrections record `PHYSICAL_ADJUSTMENT` or compensating `REVERSAL` entries (protected against double-reversal and post-reversal negative balances).

## 3. Feed Accounting & Profit & Loss Integration

- **Feed Stock Adjustments:** `POST /api/v1/feed/adjustments` (`DAMAGED_WRITE_OFF`, adjustments) atomically updates `center_product_inventory`, inserts `stock_movements` + `inventory_adjustments`, and `GET /api/v1/feed/reconciliation` exposes opening/received/sold/consumed/wastage/closing balances scoped to authorized centers.
- **P&L Completeness (`buildDairyProfitLossReport`):** Uses integer **paise (`BigInt`)** across procurement cost, retail & bulk revenue, feed sales & COGS, wastage losses (`milkWastageCost`, `feedWastageCost`), `FINALIZED`/`PAID` `payroll_runs` (`EMPLOYEE_PAYROLL`), and reversible `dairy_operating_expenses`. Reports emit `COMPLETE` only when operating expenses and COGS inputs are populated; otherwise they explicitly label `PARTIAL` with `incompleteReasons`.
