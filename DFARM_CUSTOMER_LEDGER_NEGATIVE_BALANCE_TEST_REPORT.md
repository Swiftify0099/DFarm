# DFarm — Customer Ledger & Negative Balance Test Report

- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`five-farmer-one-day-reconciliation.test.mjs` 9/9 PASS)

## Core Rules Verified

1. `closingBalance = openingBalance + totalCredits - totalDebits - settledPayouts` (signed integer paise; negatives are preserved, never clamped).
2. `netPayable = MAX(0, closingBalance)` (negative bank payouts are impossible).
3. `amountDueToDairy = MAX(0, -closingBalance)` (explicitly stored on `monthly_bills.amount_due_to_dairy`, surfaced in Dairy Admin & Customer App).
4. Negative balances carry forward automatically into the next period's `openingBalance`.

## Test Scenarios Executed

| Scenario | Opening | Credits | Debits | Expected Closing | Actual Closing | Net Payable | Due to Dairy | Batch Status |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `QA-FARMER-004` (`2027-01-01`) | -200.00 | 1000.00 | 1400.00 | -600.00 | -600.00 | 0.00 | 600.00 | Excluded (`Negative balance carry-forward (₹600.00 due to dairy)`) |
| `QA-FARMER-004` (`2027-01-02`) | -600.00 | 1200.00 | 0.00 | +600.00 | +600.00 | 600.00 | 0.00 | Eligible |
| `QA-NEG-CF` (`2027-01-01`) | 0.00 | 1000.00 | 1500.00 | -500.00 | -500.00 | 0.00 | 500.00 | Excluded |
| `QA-NEG-CF` (`2027-01-02`) | -500.00 | 1200.00 | 0.00 | +700.00 | +700.00 | 700.00 | 0.00 | Eligible |
| `QA-ADV-MAT` (insufficient milk vs ₹333.33 due inst.) | 0.00 | 100.00 | 333.33 | -233.33 | -233.33 | 0.00 | 233.33 | Excluded |

## Customer App & Dairy Admin Parity

- `GetCustomerBillsUseCase` bug fixed (`mbi.item_type`/`mbi.reference_id` instead of non-existent `mbi.source_type`/`mbi.source_id`).
- `apps/dfarm-customer-app/src/utils/normalizers.ts`:
  - `normalizeLedgerEntry()` maps `ADVANCE_INSTALLMENT_DEBIT` to `CASH_ADVANCE_DEBIT`, and classifies non-milk credits (`ADVANCE_RECOVERY_CREDIT`, `PAYOUT_REVERSAL_CREDIT`, `BILL_REVERSAL_CREDIT`, adjustments, bonuses, receipts) accurately instead of labeling them `MILK_CREDIT`.
  - `normalizeBillStatement()` preserves `openingBalance`, `closingBalance`, `feedRepaymentCredits`, `feedReturnCredits`, `feedNetDebit`, `advanceInstallmentDebit`, `settledPayoutsAmount`, `pendingPayoutReservations`, `amountDueToDairy`, `isNegativeBalance`, and `clrDensity`.
- `apps/dfarm-customer-app/src/app/(main)/bills.tsx` renders full canonical breakdown and `Due to Dairy` when `closingBalance < 0`.
- `apps/dfarm-dairy-admin/src/pages/billing/BillingManagement.tsx` and `utils/billing.ts` display matching values and negative carry-forward indicators.
- UI verification scope: **SOURCE VERIFIED** + TypeScript/build verified (`dfarm-customer-app` `tsc --noEmit` exit 0; `dfarm-dairy-admin` `tsc -b && vite build` exit 0). Visual browser/mobile E2E rendering was **not executed**.
