# DFarm Milk Tank & Batch Inventory Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `DATABASE VERIFIED: BLOCKED (PG17)` | `UI RUNTIME: NOT VERIFIED`

## Flow Audited
`milk_collections (COMPLETED, unallocated)` -> `milk_collection_batch_allocations` -> `milk_batches` -> `milk_tanks` -> `milk_inventory_movements` (`COLLECTION_RECEIPT`, `TANK_TRANSFER_OUT/IN`, `RETAIL_SALE_OUT`, `BULK_DISPATCH_OUT`, `WASTAGE_LOSS`, `QUALITY_HOLD/RELEASE/REJECT`, `PHYSICAL_VERIFICATION_*`, `REVERSAL`).

## Defects Confirmed & Fixed in Phase 22
1. **Missing Center-Scope Enforcement on Inventory Read Endpoints (P0/P1 FIXED):**
   - `GET /milk-inventory/tanks`, `/batches`, `/movements`, `/reconciliation` previously accepted any `centerId` query param without checking staff center assignment!
   - **Fix:** Added `resolveInventoryReadScope` using `resolveStaffCenterScope` in `milk-inventory.routes.ts` and `appendInventoryCenterFilter` (parameterized `IN (...)`, `pg-mem` safe) in `MilkInventoryService.ts`.
   - **Verified:** `CENTER_MANAGER` assigned to Center A receives `403` when requesting Center B on all four endpoints, and default `GET /tanks` returns only Center A tanks (`phase22-operations-audit.test.mjs` test 2).
2. **Incomplete Batch Restoration on Movement Reversal (P1 FIXED):**
   - Extracted `reverseMovementInTx(tx, ...)` for atomic caller composition (`cancelBulkDispatch`, `cancelRetailSaleInTx`).
   - Fixed `OUT` movement reversal to decrement `dispatched_quantity`, `wastage_quantity`, or `rejected_quantity` cleanly, cap `available_quantity <= initial_quantity`, and preserve `QUALITY_HOLD` when `held_quantity > 0`.
3. **Tank-vs-Batch Reconciliation Blind Spot (P1 FIXED):**
   - `getReconciliationSummary` previously checked only `SUM(IN) - SUM(OUT) == tank.current_quantity`.
   - **Fix:** Added `batchExpectedBalance`, `tankBatchDiscrepancy`, `isBatchReconciled`, and `allBatchesReconciled` to `/api/v1/milk-inventory/reconciliation`.
4. **Hardcoded Timezone & Missing UI Batch Selectors (P1/P2 FIXED):**
   - Replaced hardcoded `DEFAULT_DAIRY_TIMEZONE` in `MilkInventoryService.ts` with `resolveDairyTimezoneInTx`.
   - Fixed `MilkTankInventoryTab.tsx` UTC `receiveDate` default -> `formatDateInTz(new Date(), timezone)`.
   - Added `sourceBatchId` selector on Transfer modal and `batchId` selector on Wastage/Hold modal so tank and batch stay reconciled.

## Remaining Observations
- Tank-level transfers/wastage/physical verification without selecting a `batchId` remain allowed by the API (for legacy tanks without batches) and will now be surfaced transparently by `allBatchesReconciled: false`.
- `reverseMovement` UI button in `MilkTankInventoryTab.tsx` still sends a hardcoded `'Operator audit reversal'` reason instead of opening a reason input modal.
- `receiveFromCollections` and `transferBetweenTanks` still use `ANY($1)` / `ANY($2)` (`uuid[]`) which passed on `d3` and `phase22` tests, but should be tested on real PG17 staging.
