# DFarm Plant Acceptance & Shortage Reconciliation Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `DATABASE VERIFIED: BLOCKED (PG17)` | `UI RUNTIME: NOT VERIFIED`

## Invariant Enforced
$$\text{Dispatched Quantity (mL)} = \text{Accepted Quantity (mL)} + \text{Rejected Quantity (mL)} + \text{Shortage Quantity (mL)}$$

## Defects Confirmed & Fixed in Phase 22
1. **Floating-Point Tolerance Replaced with Exact Integer Milli-Liters (`RetailAndBulkMilkSalesService.ts`):**
   - Previously used `Math.abs(dispatched - accepted - rejected - shortage) > 0.001`, allowing a `0.001 L` discrepancy to slip past.
   - **Fix:** Converted all quantities to integer milli-liters (`toMilliLiters`) and enforced **exact equality** (`dispatchedMlCheck !== acceptedMlCheck + rejectedMlCheck + shortageMlCheck`). Verified in `phase22-operations-audit.test.mjs` test 4 (`96 + 2 + 1.999 != 100` -> `400 INVALID_DISPATCH`; `96 + 2 + 2 == 100` -> `200 PARTIALLY_ACCEPTED`).
2. **Pre-Acceptance Receivable Guard Preserved:**
   - Pre-acceptance `accepted_value` and `net_receivable_amount` remain strictly `0.00`.
   - Settling a `DRAFT`, `DISPATCHED`, `REJECTED`, or `CANCELLED` challan fails with `409 DISPATCH_NOT_ACCEPTED`.
   - Over-settlement by even `₹0.01` fails with `409 SETTLEMENT_EXCEEDS_RECEIVABLE` (`retail-bulk-068`).
3. **UI Acceptance Modal Improved (`MilkSalesAndDispatch.tsx`):**
   - Added live computed shortage preview (`Dispatched - Accepted - Rejected`), optional `Accepted FAT %` / `Accepted SNF %`, and `Rejection / Shortage Remarks` input.

## Remaining Observations
- `recordBulkDispatchAcceptance` allows updating acceptance quantities while `settled_amount == 0` (to correct entry typos prior to settlement), recorded in `bulk_dispatch_status_history` and `audit_logs`. Consider adding a separate permission or explicit `isCorrection` flag if business policy requires strict maker-checker lock on first acceptance.
- `acceptedClrDensity` and plant receipt reference/photo attachment fields are not yet exposed in the web modal.
