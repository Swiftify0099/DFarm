# DFarm — Five-Farmer Golden Test Results

- **Test Suite**: `services/backend/tests/five-farmer-one-day-reconciliation.test.mjs`
- **Command**: `node --test services/backend/tests/five-farmer-one-day-reconciliation.test.mjs`
- **Business Date / Timezone**: `2027-01-01` (`Asia/Kolkata`)
- **Result**: **9/9 PASS**, `0` FAIL, `0` CANCELLED, `0` SKIPPED (`duration_ms 24111.97`, offline `pg-mem` harness)
- **Tolerance**: `₹0.00` (`0` paise)

## Expected vs Actual Summary (`DFARM_FIVE_FARMER_EXPECTED_VS_ACTUAL.csv`)

| Farmer Code | Scenario | Opening | Milk | Feed Debit | Feed Repay | Feed Return | Adv Inst | Prior Payout | Exp Closing | Act Closing | Exp Net | Act Net | Diff | Status |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `QA-FARMER-001` | Milk (40kg cow + 10kg buffalo) + feed credit | 0.00 | 2650.00 | 1400.00 | 0.00 | 0.00 | 0.00 | 0.00 | 1250.00 | 1250.00 | 1250.00 | 1250.00 | 0.00 | PASS |
| `QA-FARMER-002` | Milk + feed credit + repayment + return (net ₹3,600) | 0.00 | 5000.00 | 7000.00 | 2000.00 | 1400.00 | 0.00 | 0.00 | 1400.00 | 1400.00 | 1400.00 | 1400.00 | 0.00 | PASS |
| `QA-FARMER-003` | Milk + `INSTALLMENT_SCHEDULE` advance (₹12k/12, due today) | 0.00 | 3000.00 | 0.00 | 0.00 | 0.00 | 1000.00 | 0.00 | 2000.00 | 2000.00 | 2000.00 | 2000.00 | 0.00 | PASS |
| `QA-FARMER-004` | Negative opening (-₹200) + milk + feed credit > earnings | -200.00 | 1000.00 | 1400.00 | 0.00 | 0.00 | 0.00 | 0.00 | -600.00 | -600.00 | 0.00 | 0.00 | 0.00 | PASS |
| `QA-FARMER-005` | Milk + prior settled ₹900 + excluded failed ₹300 | 0.00 | 2500.00 | 0.00 | 0.00 | 0.00 | 0.00 | 900.00 | 1600.00 | 1600.00 | 1600.00 | 1600.00 | 0.00 | PASS |

## 4-Way Parity Assertions

Every farmer passed exact integer-paise equality across:
1. `monthly_bills` (persisted `DAILY` period bill)
2. `customer_ledger_accounts.current_balance`
3. `SettlementCalculationService.calculateSettlement()` (pre-bill and post-bill)
4. Customer App API (`GET /api/v1/bills` with non-empty `items` + `GET /api/v1/ledger/accounts/:id`)

## Subtests Executed (9 Total)

1. Pre-bill `SettlementPreview` parity + non-due date (`2027-01-02`) charges `₹0.00` installment — **PASS**
2. Owner-only `DAILY` period creation, 5 bills generated, 4-way parity (`₹0.00` diff), advance outstanding `12000 -> 11000` — **PASS**
3. Idempotent re-run of `BillingService.generateBills()` (no duplicate installment or bill) — **PASS**
4. Payment batch (`4` eligible, `₹6,250.00` total, `QA-FARMER-004` excluded), bill allocations sum match, cross-center/cross-dairy rejections, pending reservation blocks double-batching, maker-checker, mixed settle/fail/duplicate-recon/reverse/duplicate-UTR/partial payment, next-day carry-forward — **PASS**
5. Feed `CASH`/`ONLINE` sales + duplicate replay + `CASH_REFUND` return (0 farmer ledger impact) — **PASS**
6. Explicit negative carry-forward (`0 + 1000 - 1500 = -500`, next day `+1200 = +700`) — **PASS**
7. Advance remainder (`₹1000/3` = `[333.33, 333.33, 333.34]`), insufficient milk negative (`-₹233.33`), concurrent bill gen (`[201, 409]`), bill cancel reversal (0 cash entries), manual repayment + reversal on `INSTALLMENT_SCHEDULE`, legacy advance compatibility (`3000 - 2000 = 1000`) — **PASS**
8. Dairy timezone boundary (`2026-12-31T19:00:00Z` = `2027-01-01T00:30:00+05:30` IST), missing/inverted dates `400`, `COLLECTION_OPERATOR` `403`, cross-customer `403`, reversed milk exclusion, milk-vs-ledger mismatch detection — **PASS**
9. Oldest-due-first multi-bill allocation across 2 open bills — **PASS**
