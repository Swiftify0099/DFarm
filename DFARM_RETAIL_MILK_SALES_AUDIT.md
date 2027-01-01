# DFarm Retail Milk Sales Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `DATABASE VERIFIED: BLOCKED (PG17)` | `UI RUNTIME: NOT VERIFIED`

## Payment Modes & Accounting Boundary Verified
- Supported modes: `CASH`, `ONLINE`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `CREDIT_LEDGER`, `MIXED` (`paymentAllocations`).
- Walk-in retail sales require full upfront payment (`creditDue > 0` rejected without registered `customerId`).
- Cash/Bank receipts post to `dairy_cash_bank_entries` (`RETAIL_MILK_SALE_RECEIPT`); farmer credit sales post balanced double-entry `CUSTOMER_PAYABLE` DEBIT / `MILK_SALES_REVENUE` CREDIT without modifying the protected canonical billing engine.
- Invoice value (`grossAmount`, `netAmount`), actual receipts (`paidAmount`), pending balance (`outstandingAmount`), and refunds (`returnedAmount`) are separated cleanly in `getRetailDailySummary` and the UI table.

## Defects Confirmed & Fixed in Phase 22
1. **Silent Stock Bypass on Optional `sourceTankId` (P1 FIXED):** On centers with active `LITERS` tanks, omitting `sourceTankId` without `stockBypassReason` (min 5 chars) now fails with `400 SOURCE_TANK_REQUIRED`. Explicit bypasses log `RETAIL_SALE_STOCK_BYPASS` to `audit_logs`.
2. **Stock Loss on Retail Sale Cancellation (P0 FIXED):** `cancelRetailSaleInTx` now calls `milkInventoryService.reverseMovementInTx` atomically to restore linked tank & batch stock on cancellation.
3. **Hardcoded Return Refund Mode in UI (P1 FIXED):** `MilkSalesAndDispatch.tsx` previously forced `CASH` for all non-credit returns (even `ONLINE`/`BANK_TRANSFER` sales). Added an explicit `Refund Mode` selector pre-populated from the sale's payment mode.
4. **Invoice vs Actual Received Hidden in Table (P1 FIXED):** Updated Retail table column to show `Net Invoice`, `Paid`, and `Due`.
5. **Center Scope Check & Timezone (P1 FIXED):** `getRetailSaleDetail` now verifies center scope via `buildSalesActor(req)`. Replaced hardcoded `DEFAULT_DAIRY_TIMEZONE` with `organizations.timezone` across create, payment, return, and cancel.

## Remaining Gaps
- Retail return (`returnRetailSale`) does not automatically re-enter returned milk into usable tank stock (intentionally safe against spoiled returns contaminating fresh milk, though a documented quarantine/wastage disposition option could be added later).
- UI modals for `Record Payment` on partial `CREDIT_LEDGER` retail sales and `Cancel Retail Sale` are wired in `api.milkSales.*` and backend routes, not yet added as table buttons in `MilkSalesAndDispatch.tsx`.
