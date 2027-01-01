# DFarm — Payment Batch & Bill Allocation Report

- **Source Files**: `services/backend/src/modules/payments/batch.service.ts`, `services/backend/src/modules/payments/payout.service.ts`, `services/backend/src/modules/payments/settlement-calculation.service.ts`
- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`five-farmer-one-day-reconciliation.test.mjs` 9/9 PASS; `root-cause-fixes-regression.test.mjs` verified)

## Root Cause Fixed

Previously `BatchService.createBatch()` created `customer_payouts` and `payment_batch_items` rows without inserting `payment_bill_allocations` or setting `customer_payouts.linked_bill_id` / `bill_allocations`. `reconcileBatch()` also fell back to a non-unique batch-level UTR (`BATCH-UTR-${batchNumber}`), and `BatchService` lacked strict cross-center/cross-dairy validation when period dates were omitted.

## Implemented Fixes

1. **Strict Ownership Validation**: When `customerIds` is provided (with or without period dates), every requested customer is verified against `organization_id`, `is_deleted = FALSE`, and `centerId` (rejects cross-center with `CROSS_CENTER_ACCESS_DENIED` and cross-dairy with `CUSTOMER_NOT_FOUND` / `CROSS_TENANT_ACCESS_DENIED`).
2. **Negative & Zero Balance Exclusion**: Farmers with `netPayableAmount <= 0` are excluded from bank payout batches and listed in `excludedFarmers[]` with explicit reasons (e.g. `Negative balance carry-forward (₹600.00 due to dairy)`).
3. **Deterministic Oldest-Due-First Allocation**: For each eligible payout, `monthly_bills` (`bill_status <> 'CANCELLED'`) are locked without `LEFT JOIN ... FOR UPDATE` (PostgreSQL 17 safe), joined in memory with `billing_periods.end_date`, sorted by `(end_date ASC, created_at ASC, id ASC)`, and allocated in integer paise up to `MIN(budgetPaise, billRemainingPaise)`. Persists:
   - `payment_bill_allocations` rows (`UNIQUE (payout_id, bill_id)`)
   - `customer_payouts.linked_bill_id` (when 1 bill is allocated)
   - `customer_payouts.bill_allocations` JSONB snapshot
   - `payment_settlement_snapshots` immutable calculation snapshot
4. **Pending Reservation Protection**: `CanonicalFarmerAccountingService` queries active pending payout statuses using parameterized `IN (...)` (fixed `pg-mem` `ANY($3::text[])` bug), preventing double-batching of reserved balances.
5. **Per-Item Fallback UTR**: `reconcileBatch()` fallback changed to `BATCH-UTR-${batch_number}-${farmer_code || itemId8}`.
6. **Duplicate UTR Rejection**: `payoutService.confirmPayoutInTransaction()` rejects reusing any `SETTLED` payout's UTR on a different payout inside the same dairy (`ConflictError`, `DUPLICATE_UTR_REFERENCE`).

## Verified Results

- **5-Farmer Trial Batch (`QA-BATCH-5F-20270101`)**:
  - `totalBeneficiaries = 4` (`QA-FARMER-001`: `1250.00`, `QA-FARMER-002`: `1400.00`, `QA-FARMER-003`: `2000.00`, `QA-FARMER-005`: `1600.00`).
  - `totalAmount = ₹6,250.00` === `SUM(payment_bill_allocations.allocated_amount)`.
  - `excludedFarmers = [QA-FARMER-004]` with reason `Negative balance carry-forward (₹600.00 due to dairy)`.
  - Post-batch `pendingReservedAmount` for `QA-FARMER-001` = `₹1,250.00`, `availableForNewBatch = ₹0.00`.
- **Multi-Bill Allocation (`QA-MULTI-BILL`)**: Two open bills (`₹1,000.00` on `2027-01-01`, `₹1,500.00` on `2027-01-02`) allocated oldest-due-first (`b1Id` = `₹1,000.00`, `b2Id` = `₹1,500.00`).
- **Cross-center & cross-dairy rejections**: Verified in Suite 1 Test 4.
- **Maker-checker**: Accountant approval rejected (`ForbiddenError`); independent checker approval succeeded.
