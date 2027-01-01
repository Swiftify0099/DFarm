# DFarm — Legacy Advance Compatibility Report

- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`advances-066-lifecycle-reversal-auth.test.mjs` 6/6 PASS; `five-farmer-one-day-reconciliation.test.mjs` Suite 2 Test 3 PASS)

## Backward-Compatibility Strategy

Historical advances disbursed before migration `088` already debited their full approved principal from `customer_ledger_accounts` (`CUSTOMER_PAYABLE`) at disbursement time. Rewriting immutable `ledger_transactions` rows or re-debiting monthly installments on those advances would corrupt historical balances or double-charge farmers.

## Classification Column (`customer_advances.accounting_mode`)

Added via forward-only migration `088_canonical_billing_and_advance_installments.sql`:

```sql
accounting_mode VARCHAR(40) NOT NULL DEFAULT 'LEGACY_FULL_PRINCIPAL_DEBIT'
CHECK (accounting_mode IN ('LEGACY_FULL_PRINCIPAL_DEBIT', 'INSTALLMENT_SCHEDULE'))
```

| Aspect | `LEGACY_FULL_PRINCIPAL_DEBIT` | `INSTALLMENT_SCHEDULE` |
|---|---|---|
| Existing rows after migration `088` | Automatically classified as legacy | Never applied retroactively |
| New `MONTHLY_BILL_DEDUCTION` / `MANUAL` requests (default) | Preserves legacy full-principal debit behavior | Opt-in via `accountingMode: 'INSTALLMENT_SCHEDULE'` or `recoveryType: 'INSTALLMENTS'` |
| At disbursement | Debits `CUSTOMER_PAYABLE` by full principal + Cash/Bank outflow | Debits `ADVANCE_RECEIVABLE` / credits `CASH_BANK` (no `CUSTOMER_PAYABLE` debit) |
| At billing | Only updates `customer_advance_recoveries` tracker; **does NOT debit `CUSTOMER_PAYABLE` again** | Posts `ADVANCE_INSTALLMENT_DEBIT` once per due installment |
| At bill cancellation | Reverses recovery tracker row cleanly; no extra `CUSTOMER_PAYABLE` credit or cash entry | Reverses recovery, posts `ADVANCE_RECOVERY_CREDIT`, restores installment to `DUE`, zero cash entry |
| Immutable `ledger_transactions` | Never edited or deleted | Never edited or deleted |

## Test Proof

1. `QA-LEGACY` in `five-farmer-one-day-reconciliation.test.mjs` Suite 2 Test 3:
   - Legacy `MONTHLY_BILL_DEDUCTION` advance of `₹2,000.00` approved & disbursed -> `accountingMode === 'LEGACY_FULL_PRINCIPAL_DEBIT'`.
   - Milk collection `₹3,000.00` on `2027-01-01`.
   - Bill generated -> `closingBalance === ₹1,000.00` (exact `3000 - 2000`; **zero double debit**).
2. `advances-066-lifecycle-reversal-auth.test.mjs`: **6/6 PASS** covering balance invariants, role isolation, maker-checker override, bill cancellation recovery reversal, manual cash/online reversal, and migration `067` security lockdown.
