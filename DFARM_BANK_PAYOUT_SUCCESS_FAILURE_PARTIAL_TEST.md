# DFarm — Bank Payout Success, Failure, Partial & Reversal Test Report

- **Source Files**: `services/backend/src/modules/payments/payout.service.ts`, `services/backend/src/modules/payments/batch.service.ts`
- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`five-farmer-one-day-reconciliation.test.mjs` Suite 1 Test 4)

## Scenarios Tested & Outcomes

| Scenario | Farmer / Payout | Expected Behavior | Actual Verified Result |
|---|---|---|---|
| Prior settled partial payout | `QA-FARMER-005` (`₹900.00`, `PRIOR-UTR-F5-001`) | Reduces closing balance exactly once | `2500.00 - 900.00 = ₹1,600.00` |
| Prior failed payout | `QA-FARMER-005` (`₹300.00`, `FAILED`) | Excluded from settled total; never debits ledger | Excluded; closing stayed `₹1,600.00` |
| Full batch bank success | `QA-FARMER-001` (`₹1,250.00`, `UTR-QA-001`) | Bill `amount_paid = 1250.00`, `remaining_payable = 0.00`, `payment_status = 'PAID'` | Matched exactly |
| Duplicate reconciliation replay | `QA-FARMER-001` (`UTR-QA-001` replayed) | Idempotent; no second ledger debit or `amount_paid` increment | `amount_paid` stayed `1250.00`, `remaining_payable = 0.00` |
| Bank failure in batch | `QA-FARMER-003` (`₹2,000.00`, `FAILED`) | Ledger untouched; bill stays `UNPAID`, `remaining_payable = 2000.00` | Matched exactly |
| Partial bank payout | `QA-FARMER-003` (`₹750.00`, `UTR-PARTIAL-F3`) | Bill `amount_paid = 750.00`, `remaining_payable = 1250.00`, `payment_status = 'PARTIALLY_PAID'` | Matched exactly |
| Settled payout reversal | `QA-FARMER-002` (`₹1,400.00`, `REV-QA-002-KEY`) | Compensating `PAYOUT_REVERSAL_CREDIT` posted once; bill restored to `amount_paid = 0.00`, `remaining_payable = 1400.00`, `payment_status = 'UNPAID'` | Matched exactly |
| Duplicate UTR across different payout | `UTR-QA-001` reused on `QA-FARMER-003` payout | Rejected with `ConflictError` (`DUPLICATE_UTR_REFERENCE`) | Rejected as expected |
| Pending payout reservation | `QA-FARMER-001` post-batch preview | `pendingReservedAmount = 1250.00`, `availableForNewBatch = 0.00` | Matched exactly |

## Atomicity & Real-DB Note

All payout confirmation, bill allocation update, and payout reversal writes execute inside the caller's tenant DB transaction (`confirmPayoutInTransaction` / `reversePayoutInTransaction`) using integer paise (`toPaiseHalfUp` / `fromPaise`). **Real PostgreSQL 17 row-lock contention (`FOR UPDATE`) and unique-index race testing remain unexecuted** because PostgreSQL is unavailable in this environment (`pg-mem` offline harness only).
