# DFarm — Advance Monthly Installment Accounting

- **Migration**: `supabase/migrations/088_canonical_billing_and_advance_installments.sql` (`TENANT_OPERATIONAL`, additive, forward-only)
- **Service**: `services/backend/src/application/services/AdvanceService.ts`
- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`pg-mem` offline harness)

## New Target Model: `INSTALLMENT_SCHEDULE`

Used automatically for new advances requested with `recoveryType: 'INSTALLMENTS'` (or explicit `accountingMode: 'INSTALLMENT_SCHEDULE'`).

### 1. At Disbursement
- Records real Cash/Bank **OUTFLOW** in `dairy_cash_bank_entries`.
- Posts balanced double-entry subledger entries into `advance_receivable_entries`:
  - `DEBIT ADVANCE_RECEIVABLE` = full principal
  - `CREDIT CASH_BANK` = full principal
- Inserts deterministic schedule rows into `customer_advance_installments` (`UNIQUE (advance_id, installment_number)`).
- **Does NOT debit `CUSTOMER_PAYABLE`** (`customer_ledger_accounts.current_balance` is unchanged at disbursement).

### 2. Integer-Paise Installment Schedule (`buildInstallmentSchedulePaise`)
- `basePaise = Math.trunc(principalPaise / installmentCount)`
- `remainderPaise = principalPaise % installmentCount`
- Remainder paise are added `1` paisa each to the final `remainderPaise` installments so `SUM(installments) === principalPaise` deterministically:
  - Example 1: `₹12,000.00 / 12` = 12 installments × `₹1,000.00`.
  - Example 2: `₹1,000.00 / 3` = `[₹333.33, ₹333.33, ₹333.34]` (sum = `₹1,000.00`, verified in Suite 2 Test 3).

### 3. Due-Date Control & Daily Billing Separation
- Only installments with `status = 'DUE'` and `due_date BETWEEN periodStart AND periodEnd` are eligible.
- A one-day bill on a non-due date (`2027-01-02` for `QA-FARMER-003`) deducts **`₹0.00`**.
- A one-day bill on a due date (`2027-01-01` for `QA-FARMER-003`) deducts exactly **`₹1,000.00`** once.

### 4. At Billing Recovery (`recoverInstallmentForBillInTransaction`)
- Debits `CUSTOMER_PAYABLE` via `ADVANCE_INSTALLMENT_DEBIT` in `ledger_transactions` (immutable).
- Posts balanced entries in `advance_receivable_entries`:
  - `DEBIT CUSTOMER_PAYABLE` / `CREDIT ADVANCE_RECEIVABLE`.
- Inserts durable `customer_advance_recoveries` row linked to `bill_id`.
- Marks installment `RECOVERED` and links `bill_id`, `recovery_id`, `ledger_transaction_id`.
- Reduces `customer_advances.outstanding_amount` by exact recovered amount.
- **Insufficient milk policy**: Scheduled installment is applied **in full** (never silently skipped). Farmer balance goes negative (e.g., `₹100.00` milk − `₹333.33` due installment = `-₹233.33` closing, `netPayable = ₹0.00`, `amountDueToDairy = ₹233.33`).

### 5. Bill Cancellation (`reverseBillAdvanceRecoveriesInTransaction`)
- Reverses bill-linked recovery row as `REVERSED`.
- Restores `customer_advance_installments.status = 'DUE'`, `recovered_amount = 0`.
- Restores `customer_advances.outstanding_amount`.
- Posts compensating `ADVANCE_RECOVERY_CREDIT` ledger entry (`DEBIT ADVANCE_RECEIVABLE` / `CREDIT CUSTOMER_PAYABLE`).
- Creates **zero** cash/bank inflows or outflows (verified via row count check).

### 6. Direct Manual Repayment & Reversal on `INSTALLMENT_SCHEDULE`
- Manual cash/online repayment records cash/bank inflow, settles oldest `DUE` installments, credits `ADVANCE_RECEIVABLE` (does **NOT** credit `CUSTOMER_PAYABLE`).
- Manual repayment reversal reverses `advance_receivable_entries` and reopens non-bill-recovered installments without altering `CUSTOMER_PAYABLE`.

## Coverage Verified
- 12-installment schedule (`₹12,000`), remainder distribution (`₹1,000 / 3`), due date vs non-due date (`₹0.00`), insufficient milk earnings negative closing (`-₹233.33`), duplicate/concurrent bill generation (`201` + `409`), bill cancellation reversal with zero cash entries, manual repayment & reversal, farmer self-approval block (`403`).
