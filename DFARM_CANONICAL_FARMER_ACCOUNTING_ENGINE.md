# DFarm — Canonical Farmer Accounting Engine

- **Source File**: `services/backend/src/modules/billing/canonical-accounting.service.ts`
- **Export**: `CanonicalFarmerAccountingService.calculateForFarmer(db, params)`
- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`pg-mem` offline harness)

## Single Source of Truth

All three billing and settlement entry points delegate exclusively to `CanonicalFarmerAccountingService`:

1. `POST /api/v1/bills/generate` (`services/backend/src/presentation/routes/bills.routes.ts`)
2. `BillingService.generateBills()` and `BillingService.calculateCustomerStatementPreview()` (`services/backend/src/modules/billing/billing.service.ts`)
3. `SettlementCalculationService.calculateSettlement()` (`services/backend/src/modules/payments/settlement-calculation.service.ts`)

## Arithmetic Guarantee

- Every rupee input is converted to exact integer paise via `toPaiseHalfUp()` from `@dfarm/shared-types`.
- All accumulations, deductions, net calculations, and negative carry-forwards occur in integer paise.
- Rupee outputs are projected once at the end via `fromPaise()`.
- Zero floating-point accumulation is used for settlement totals.

## Canonical Formula (Integer Paise)

```text
totalCreditsPaise =
    milkCollectionCreditsPaise
  + feedRepaymentCreditsPaise
  + feedReturnCreditsPaise
  + otherCreditsPaise          // incentives, bonus, approved adjustments, advance recovery credits
  + payoutReversalsPaise

totalDebitsPaise =
    feedPurchaseDebitsPaise
  + advanceInstallmentDebitsPaise  // posted + due unbilled INSTALLMENT_SCHEDULE installments
  + legacyAdvanceDebitsPaise       // LEGACY_FULL_PRINCIPAL_DEBIT disbursements only
  + otherAuthorizedDebitsPaise     // unbilled customer_deductions + retail/dairy milk sale debits
  + otherDebitsPaise               // manual debits, recovery reversals, prior-period collection reversals

closingBalancePaise =
    openingBalancePaise
  + totalCreditsPaise
  - totalDebitsPaise
  - settledPayoutsPaise

netPayablePaise            = MAX(0, closingBalancePaise)
amountDueToDairyPaise      = MAX(0, -closingBalancePaise)
availableForNewBatchPaise  = MAX(0, closingBalancePaise - pendingPayoutReservationsPaise)
```

## Explicit Whitelist (`CANONICAL_LEDGER_TYPE_WHITELIST`)

- **Milk**: `MILK_COLLECTION_CREDIT` (reconciled against `milk_collections.total_amount`, never double-counted), `COLLECTION_REVERSAL_DEBIT`.
- **Feed**: `FEED_PURCHASE_DEBIT`, `FEED_REPAYMENT_CREDIT`, `FEED_RETURN_CREDIT`.
- **Advances**: `ADVANCE_DEBIT`, `CUSTOMER_ADVANCE_DEBIT` (legacy), `ADVANCE_INSTALLMENT_DEBIT` (scheduled), `ADVANCE_RECOVERY_CREDIT`, `ADVANCE_RECOVERY_REVERSAL_DEBIT`.
- **Deductions & Milk Sales**: `DEDUCTION_DEBIT`, `AUTHORIZED_DEDUCTION_DEBIT`, `RETAIL_MILK_SALE_DEBIT`, `DAIRY_MILK_SALE_DEBIT`.
- **Bonuses & Adjustments**: `CUSTOMER_INCENTIVE_CREDIT`, `ANNUAL_BONUS_CREDIT`, `ANNUAL_BONUS_REVERSAL_DEBIT`, `LEDGER_ADJUSTMENT_CREDIT`, `APPROVED_ADJUSTMENT_CREDIT`, `LEDGER_ADJUSTMENT_DEBIT`, `APPROVED_ADJUSTMENT_DEBIT`, `RETAIL_MILK_RETURN_CREDIT`, `RETAIL_MILK_PAYMENT_CREDIT`, `RETAIL_MILK_SALE_REVERSAL_CREDIT`, `CUSTOMER_RECEIPT_CREDIT`, `BILL_REVERSAL_CREDIT`, `BILL_REVERSAL_DEBIT`, `RECEIPT_REVERSAL_DEBIT`, `OPENING_BALANCE_CREDIT`, `OPENING_BALANCE_DEBIT`.
- **Payouts**: `PAYMENT_PAYOUT_DEBIT`, `PAYOUT_SETTLEMENT_DEBIT`, `PAYOUT_REVERSAL_CREDIT`.

Unknown `transaction_type` rows emit `UNKNOWN_LEDGER_TRANSACTION_TYPE` warnings instead of being silently ignored. Direction mismatches emit `LEDGER_DIRECTION_MISMATCH` reconciliation errors. Milk-vs-ledger variance emits `MILK_COLLECTION_VS_LEDGER_MISMATCH`.

## Anti-Double-Counting Safeguards

1. `MILK_COLLECTION_CREDIT` is reconciled against `milk_collections.total_amount` (using authoritative stored collection snapshot) rather than added twice.
2. Same-period reversed collections are excluded from `milkCollections` and their paired reversal debits are skipped.
3. `customer_deductions` rows whose `id` appears as `reference_id` on a `DEDUCTION_DEBIT`/`AUTHORIZED_DEDUCTION_DEBIT` ledger entry are skipped.
4. Legacy `customer_payments` rows whose `id` appears in `PAYMENT_PAYOUT_DEBIT`/`PAYOUT_SETTLEMENT_DEBIT` are skipped.
5. `pendingPayoutReservations` (`DRAFT`, `CALCULATED`, `PENDING_APPROVAL`, `UNDER_REVIEW`, `APPROVED`, `SUBMITTED`, `SUBMITTED_TO_BANK`, `PROCESSING`) never reduce `closingBalance` or `settledPayouts`; they only reduce `availableForNewBatch`.
6. Scheduled `INSTALLMENT_SCHEDULE` due installments are included in `advanceInstallmentDebitsPendingPaise` before billing and move to `advanceInstallmentDebitsPostedPaise` after billing (status changes from `DUE` → `RECOVERED`), ensuring zero double deduction on post-bill previews.
