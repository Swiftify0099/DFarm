# DFarm Bulk Tanker Dispatch End-to-End Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `DATABASE VERIFIED: BLOCKED (PG17)` | `UI RUNTIME: NOT VERIFIED`

## End-to-End Path Audited
`Active Bulk Buyer` -> `Authorized Center` -> `Milk Category (COW/BUFFALO/MIXED)` -> `Rate Agreement / Default / Manual Rate` -> `Source Tank / Batch` -> `Dispatch Challan & Invoice` -> `Plant Acceptance` -> `Buyer Receivable & Settlement`

## Defects Confirmed & Fixed in Phase 22
1. **Silent Stock Bypass on Optional `sourceTankId` (P0/P1 FIXED):**
   - Previously `createBulkDispatch` silently skipped tank deduction if `sourceTankId` was omitted, and the UI offered `"Do not deduct tank stock"`.
   - **Fix:** When a center has active `LITERS` milk tanks, omitting `sourceTankId` now **requires** `stockBypassReason` (min 5 chars) and records an auditable `BULK_DISPATCH_STOCK_BYPASS` entry in `audit_logs`; otherwise the backend rejects with `400 SOURCE_TANK_REQUIRED`. Centers with zero tanks configured preserve backward compatibility (`retail-bulk-068` stays green).
2. **Permanent Milk Stock Loss on Dispatch Cancellation (P0 FIXED):**
   - Previously `cancelBulkDispatch` set `status = 'CANCELLED'` **without reversing** `source_movement_id` in `milk_inventory_movements` — milk vanished from tank & batch permanently.
   - **Fix:** `cancelBulkDispatch` now invokes `milkInventoryService.reverseMovementInTx` atomically inside the same transaction, restoring tank `current_quantity` and batch `available_quantity`/`dispatched_quantity` via a compensating `REVERSAL` movement.
3. **Hardcoded Timezone (`DEFAULT_DAIRY_TIMEZONE`) (P1 FIXED):** Replaced with `resolveDairyTimezoneInTx(tx, organizationId)` reading `organizations.timezone`.
4. **Center Authorization on Detail Endpoint (`GET /sales/bulk-dispatch/:dispatchId`) (P1 FIXED):** Route now passes `buildSalesActor(req)` into `getBulkDispatchDetail` to enforce center ownership.
5. **UI Gaps Fixed (`MilkSalesAndDispatch.tsx`):** Filtered inactive buyers, removed silent bypass label, added `stockBypassReason` input when no tank is selected, added **Cancel Dispatch** modal with reason & stock-restoration explanation, and replaced UTC `todayIso` with `formatDateInTz(new Date(), timezone)`.

## Verified Automated Scenarios (`phase22-operations-audit.test.mjs` & `retail-bulk-068`)
- `400 SOURCE_TANK_REQUIRED` when omitting tank and bypass reason on tank-enabled center (`PASS`).
- `201` + `audit_logs.action = 'BULK_DISPATCH_STOCK_BYPASS'` when explicit reason provided (`PASS`).
- Tracked dispatch deducts exact tank & batch quantity; duplicate retry with same `idempotencyKey` replays (`200 isIdempotentReplay: true`) with zero extra deduction (`PASS`).
- Cancel restores tank (`150 -> 250 L`) and keeps `allReconciled = true` and `allBatchesReconciled = true` (`PASS`).
- `DRAFT` -> `DISPATCHED` -> `PARTIALLY_ACCEPTED` -> `SETTLED` -> reversal flow preserved (`retail-bulk-068` `5/5 PASS`).
- Platform roles (`SUPER_ADMIN`) & cross-tenant access blocked (`403`) (`PASS`).

## Remaining Gaps
- `issueBulkDispatch` for previously saved `DRAFT` dispatches without `sourceTankId` does not yet re-check the bypass rule on issue (only `createBulkDispatch` enforces it on initial `DISPATCHED`).
- Dedicated UI fields for `sealNumber`, `driverPhone`, `agreementId`, `sourceBatchId`, and `Issue Draft` button remain follow-up UI enhancements.
