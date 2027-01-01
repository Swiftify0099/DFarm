# DFarm — Five-Farmer Manual Owner Test Guide (Phase 21 Reviewed)

> [!CAUTION]
> **DO NOT** run this guide against real farmer accounts until:
> 1. Migration `088_canonical_billing_and_advance_installments.sql` has been applied and verified on an **isolated PostgreSQL 17 staging database** with confirmed backup.
> 2. Real PostgreSQL 17 concurrency/RLS checks and live browser/Android UI verification are complete.
> 3. The Dairy Owner explicitly approves a controlled real five-farmer trial window.
>
> **Never create fake successful bank settlements or enter synthetic UTRs on real farmer accounts.**

## 1. Pre-Checks & Selection (Read-Only)

1. Confirm the exact **Dairy Organization** (`organizations.id`, `name`, `timezone` — default `Asia/Kolkata`) and **Collection Center** (`dairy_centers.id`).
2. Select **exactly five real farmer accounts** belonging to that single Dairy and Center, with `status = 'ACTIVE'`, `registration_status = 'APPROVED'`, and verified beneficiary bank account + IFSC details (`UBIN...`).
3. Confirm distinct staff user accounts for maker-checker segregation:
   - **Dairy Owner (`DAIRY_OWNER`)**: creates `DAILY` billing period, approves advances.
   - **Accountant (`ACCOUNTANT`)**: generates bills, disburses advances, creates payment batch, uploads bank file & reconciles.
   - **Independent Checker (`DAIRY_ADMIN` or `SUPERVISOR`, different user ID from batch creator)**: approves payment batch.
4. **Read-Only Opening Balance Verification**: Before entering or billing any trial date transactions, record each of the five farmers' current `customer_ledger_accounts.current_balance` and confirm it matches `SUM(CREDIT) - SUM(DEBIT)` from immutable `ledger_transactions` (prior to the trial business date). Do **not** alter opening balances via direct SQL.

## 2. Read-Only Transaction Verification on the Trial Business Date

For the single chosen business date (inclusive `periodStart = periodEnd = YYYY-MM-DD` in the Dairy timezone):

1. **Milk Collections**: Confirm only `COMPLETED` / `ADJUSTED` records are included (no `REVERSED` rows). Check quantity, unit (`KG` or `LITERS`), FAT, SNF, CLR (where applicable), applied rate snapshot, and exact `total_amount`. Verify `SUM(milk_collections.total_amount)` matches the sum of `MILK_COLLECTION_CREDIT` entries.
2. **Feed Credits, Repayments & Returns**:
   - Confirm `CASH` / `ONLINE` feed sales do **not** appear as bill deductions.
   - Confirm `LEDGER_DEBIT` feed sales appear once (`FEED_PURCHASE_DEBIT`).
   - Confirm direct repayments (`FEED_REPAYMENT_CREDIT`) and `LEDGER_CREDIT` returns (`FEED_RETURN_CREDIT`) offset gross feed purchases (`netFeedDebit = gross − repayments − returns`).
   - Confirm `CASH_REFUND` / `ONLINE_REFUND` returns do **not** add a second credit to the farmer's ledger.
3. **Advance Installments & Legacy Compatibility**:
   - For **existing legacy advances** (`accounting_mode = 'LEGACY_FULL_PRINCIPAL_DEBIT'`): confirm the full principal was already debited at disbursement and will **not** be debited again at billing.
   - For **new installment advances** (`accounting_mode = 'INSTALLMENT_SCHEDULE'`): confirm disbursement did **not** debit `CUSTOMER_PAYABLE`, and check `customer_advance_installments` to verify whether a `DUE` installment falls on the trial date (non-due dates must show `₹0.00`).

## 3. One-Day Bill Preview & Generation

1. Log in as **Dairy Owner** and create a `DAILY` billing period (`startDate = trial date`, `endDate = trial date`, `cycleType = DAILY`).
2. Inspect **Settlement Preview** before generating bills — verify opening balance, milk earnings, net feed deduction, due advance installment, prior settled payouts, closing balance, `netPayable`, and `amountDueToDairy`.
3. Log in as **Accountant** and generate bills for the **exact five selected farmers** (`Billing Management`).
4. Verify:
   - Any farmer with negative closing balance shows `netPayable = ₹0.00` and **`Due to Dairy = |closingBalance|`**.
   - Any farmer with pending/failed payouts shows them separated from `settledPayouts`.
   - `monthly_bills`, `customer_ledger_accounts`, and `Settlement Preview` match to **`₹0.00`**.
5. **Do not click `Finalize` prematurely** — finalizing locks the bill PDF/hash permanently (see Irreversible Actions below).

## 4. Payment Batch Preview & Maker-Checker Approval

1. Log in as **Accountant** and create a payment batch for the trial date.
2. Confirm:
   - Farmers with `netPayable <= ₹0.00` (negative or zero balance) are **excluded** with an explicit reason (`excludedFarmers`).
   - Total batch amount equals the exact sum of the allocated `monthly_bills.remaining_payable` values (`payment_bill_allocations`).
   - Attempt self-approval as Accountant and confirm it is **blocked** (`403`).
3. Log in as **Independent Checker** (different user ID) and approve the batch.

## 5. Genuine Bank Submission, UTR & Reconciliation

1. Export the Union Bank bulk file (`FILE_EXPORTED` status — verify it does **not** prematurely claim `SUBMITTED_TO_BANK`).
2. Upload the file to the bank portal only after owner sign-off, then mark submitted (`SUBMITTED_TO_BANK`).
3. Wait for the **genuine bank settlement response file and real UTR references**. Never fabricate UTRs or mark an unpaid item `SETTLED`.
4. Reconcile using the genuine bank response:
   - **Full success**: bill transitions to `PAID` (`remaining_payable = ₹0.00`).
   - **Failure**: ledger stays untouched; bill stays `UNPAID` with full remaining due.
   - **Partial payout**: bill transitions to `PARTIALLY_PAID` with exact remaining amount.
   - **Idempotency check**: re-uploading the identical response file must not create a second ledger debit or duplicate `amount_paid`.

## 6. Final Ledger & Customer App Verification

1. Compare all five amounts across: (a) Backend API, (b) `monthly_bills`, (c) `customer_ledger_accounts`, (d) Dairy Admin `Payment Register` & `Billing Management`, (e) Customer App **Bills**, **Ledger**, and **PDF Statement**.
2. Confirm next-day carry-forward: any negative closing balance appears as the next day's opening balance, and monthly installment advances are **not** charged on non-due dates.

## 7. Clearly Marked Irreversible Actions

| Action | Reversible? | Notes |
|---|---|---|
| Generating a `GENERATED` draft bill | Yes (before payout) | Non-destructive `Cancel Bill` reverses linked installment recoveries with compensating ledger entries and zero cash entries |
| Finalizing a bill (`FINALIZED`) | **No (immutable snapshot/PDF)** | Corrections require audited adjustment or compensating journal entries; never mutate `ledger_transactions` |
| Disbursing an advance (`CASH` / `BANK_TRANSFER`) | **Real cash movement** | Requires formal reversal / recovery workflow; `dairy_cash_bank_entries` is append-only |
| Submitting bank bulk file to bank portal | **Irreversible externally** | Bank clearing executes payouts once uploaded; verify batch total & accounts before portal upload |
| Confirming `SETTLED` payout with genuine UTR | **Ledger entry immutable** | Requires bank bounce/return proof and formal `reversePayout` (`PAYOUT_REVERSAL_CREDIT`) to reverse |
