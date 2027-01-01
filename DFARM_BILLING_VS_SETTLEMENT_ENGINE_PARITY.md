# DFarm — Billing vs Settlement Engine Parity Report

- **Verification**: **SOURCE VERIFIED** and **TEST VERIFIED** (`five-farmer-one-day-reconciliation.test.mjs` 9/9 PASS; `₹0.00` variance)

## Previous Divergence (Before Fix)

| Concern | Legacy `POST /bills/generate` | `BillingService.generateBills()` | `SettlementCalculationService` |
|---|---|---|---|
| Feed repayments/returns | Ignored | Ignored | Ignored |
| Milk collection source | `milk_collections` | `milk_collections` | `GREATEST(milk, credit_milk_incentives)` (masked drift & mixed bonuses) |
| Advance installments | Tracker after bill insert (skipped if milk insufficient) | Only read `ADVANCE_DEBIT` | Only read `ADVANCE_DEBIT` |
| Date bucketing | `created_at::date` (UTC/server TZ) | `created_at::date` | `($2::date)::timestamptz` |
| Missing dates | Silently defaulted to `2026-01-01`..`2026-12-31` | Required period row | Required dates |
| Pending payout reservations | Not separated | Not separated | Inline SQL check |
| `CANCELLED` bills | Excluded | Included in existing-bill check & totals | N/A |

## Unified State (After Fix)

All three engines call `CanonicalFarmerAccountingService.calculateForFarmer()` with exact integer paise, Dairy IANA timezone (`organizations.timezone`, defaulting to `Asia/Kolkata`), strict `YYYY-MM-DD` validation, explicit transaction whitelist, and identical negative-balance semantics:

- `closingBalance = openingBalance + totalCredits - totalDebits - settledPayouts`
- `netPayable = MAX(0, closingBalance)`
- `amountDueToDairy = MAX(0, -closingBalance)`
- `availableForNewBatch = MAX(0, closingBalance - pendingPayoutReservations)`

## 4-Way Parity Verification (`2027-01-01`, 5 QA Farmers)

All four sources matched to **`0` paise (`₹0.00`)** difference for every farmer:
1. `monthly_bills` (persisted via `BillingService.generateBills()` on `DAILY` period)
2. `customer_ledger_accounts.current_balance`
3. `SettlementCalculationService.calculateSettlement()` (pre-bill AND post-bill)
4. Customer App API `GET /api/v1/bills` (including non-empty `items`) and `GET /api/v1/ledger/accounts/:id`

`POST /api/v1/bills/generate` parity was additionally verified across Suite 2 Tests 3, 4, and 5 plus `advances-066`, `audit-problems-1-to-4`, and `phase6-8`.
