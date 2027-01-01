# DFarm — Feed Purchase, Repayment & Return Reconciliation

- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`feed-accounting-lifecycle.test.mjs` 5/5 PASS; `five-farmer-one-day-reconciliation.test.mjs` 9/9 PASS)

## Root Cause Identified

Previously, `bills.routes.ts`, `billing.service.ts`, and `settlement-calculation.service.ts` summed `FEED_PURCHASE_DEBIT` while completely ignoring `FEED_REPAYMENT_CREDIT` and `FEED_RETURN_CREDIT`. A farmer with ₹7,000 credit purchase, ₹2,000 direct repayment, and ₹1,400 ledger-credit return had ₹7,000 deducted instead of the true net feed exposure of ₹3,600.

## Verified Rules & Implementation

| Mode / Event | Ledger Effect (`CUSTOMER_PAYABLE`) | Treasury / Cash-Bank Effect | Bill Treatment |
|---|---|---|---|
| Credit / `LEDGER_DEBIT` feed sale | `FEED_PURCHASE_DEBIT` (`DEBIT`) | None | Included in `feedPurchasesDebit` & `FEED_PURCHASE` bill item |
| `CASH` / `ONLINE` feed sale | None (0 debit) | Cash / Bank inflow | Excluded from milk bill deductions |
| Direct feed repayment (`FEED_REPAYMENT_CREDIT`) | `FEED_REPAYMENT_CREDIT` (`CREDIT`) | Cash / Bank inflow | Included in `feedRepaymentCredits` & `FEED_REPAYMENT` bill item |
| Feed return (`refundMode: LEDGER_CREDIT`) | `FEED_RETURN_CREDIT` (`CREDIT`) | None | Included in `feedReturnCredits` & `FEED_RETURN` bill item |
| Feed return (`refundMode: CASH_REFUND` / `ONLINE_REFUND`) | None (no second farmer credit) | Cash / Bank outflow | Excluded from farmer bill credits |

## Golden Test Proof (`QA-FARMER-002` & Suite 2 Test 1–2)

1. **`QA-FARMER-002` (`2027-01-01`)**:
   - Milk earnings: `₹5,000.00`
   - Feed credit purchase: `₹7,000.00` (`FEED_PURCHASE_DEBIT`)
   - Feed repayment credit: `₹2,000.00` (`FEED_REPAYMENT_CREDIT`)
   - Feed return credit: `₹1,400.00` (`FEED_RETURN_CREDIT`)
   - `feedNetDebit`: `7000.00 - 2000.00 - 1400.00 = ₹3,600.00`
   - Closing balance & net payable: `5000.00 - 3600.00 = ₹1,400.00` across `monthly_bills`, `customer_ledger_accounts`, `SettlementCalculationService`, and Customer App `/api/v1/bills`.
2. **CASH & ONLINE feed sales + `CASH_REFUND` return (`QA-FEED-CASH`)**:
   - Farmer ledger balance remained exactly `₹0.00`; duplicate idempotency replay returned the original sale without double-charging.
3. **Negative balance carry-forward (`QA-NEG-CF`)**:
   - Day 1 (`2027-01-01`): Opening `₹0.00` + Milk `₹1,000.00` − Feed `₹1,500.00` = Closing `-₹500.00`, Net Payable `₹0.00`, Amount Due to Dairy `₹500.00`.
   - Day 2 (`2027-01-02`): Opening `-₹500.00` + Milk `₹1,200.00` = Closing `+₹700.00`, Net Payable `+₹700.00`.
4. **Existing Feed Lifecycle Suite (`feed-accounting-lifecycle.test.mjs`)**: **5/5 PASS**, verifying WAC (`540.00`), COGS (`1080`), gross profit (`1720`), `SALEABLE` vs `DAMAGED` returns, over-return guard (`400`), and `customerFeedOutstandingNet = 3600`.
