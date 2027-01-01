# DFarm Phase 21 — Clock-Window Regression Fix Report

- **Date**: `2027-01-01` (`Asia/Kolkata` system date matches `2027-01-01`)
- **Production Files Modified**: **None (`0`)** — Zero production calculations were changed.
- **Assertions Weakened**: **None (`0`)** — Every numeric assertion remains 100% identical.
- **Status**: **`TEST VERIFIED`** (`12/12` PASS, `0` FAIL, `0` CANCELLED, `0` SKIPPED)

## Independent Root-Cause Verification

All three failures reported in the prior phase were independently traced to hardcoded `2026-12-31` upper query boundaries while the test suite executed against wall-clock `NOW()` on **`2027-01-01`**:

1. **`services/backend/tests/d3-inventory-and-pnl-reconciliation.test.mjs`**
   - Root cause: `POST /api/v1/milk-inventory/verify` (deficit `-0.5 L` → `milkWastageCost = 210`) and `POST /api/v1/feed/adjustments` (`DAMAGED_WRITE_OFF` → `feedWastageCost = 2000`) record timestamps with `NOW()` (`2027-01-01`), while lines 491 & 563 queried `GET /api/v1/reports/profit-loss?fromDate=2026-03-01&toDate=2026-12-31`.
   - Fix: Derived `TODAY_IST = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)` and `PNL_TO_DATE = TODAY_IST > '2026-12-31' ? TODAY_IST : '2026-12-31'`.
   - All assertions kept intact (`completenessStatus === 'COMPLETE'`, `retailMilkSalesRevenue === 1400`, `bulkDispatchRevenue === 1920`, `milkProcurementCost === 5400`, `milkWastageCost === 210`, `feedWastageCost === 2000`, `payrollExpense === 6000`, `netProfitLoss === -10790`).

2. **`services/backend/tests/shift-automation-ledger-feed.test.mjs`**
   - Root cause: `POST /api/v1/feed/sales` posts `FEED_PURCHASE_DEBIT` (`₹1,700`) with `NOW()` (`2027-01-01`), while line 547 generated a bill for `periodStart: '2026-12-01'`, `periodEnd: '2026-12-31'`. Under strict Dairy-timezone inclusive date filtering, the `2027-01-01` feed debit was correctly excluded from `2026-12-31`.
   - Fix: Computed `todayIst = sharedTypes.formatDateInTimeZone(new Date(), 'Asia/Kolkata')` and `billPeriodEnd = todayIst > '2026-12-31' ? todayIst : '2026-12-31'`.
   - All assertions kept intact (`grossMilkAmount === 800`, `feedPurchasesDebit === 1700`, `totalDebits === 1700`, `netPayableAmount === 0`, `remainingPayable === 0`).

3. **`services/backend/tests/unified-dairy-operations.test.mjs`**
   - Root cause: Live routes for annual bonus posting (`₹550`), advance disbursement (`₹2,000`), cash recovery (`₹800`), retail return (`₹120`) stamp entries with `NOW()` (`2027-01-01`), while `POST /api/v1/bills/generate`, `profit-loss`, `cash-bank-book`, and `milk-sales` queried `2026-12-01..2026-12-31`.
   - Fix: Derived `TODAY_IST = formatDateInTimeZone(new Date(), DEFAULT_DAIRY_TIMEZONE)` and `REPORT_TO_DATE = TODAY_IST > '2026-12-31' ? TODAY_IST : '2026-12-31'`.
   - All assertions kept intact (`grossMilkAmount === 5000`, `annualBonusExpense === 550`, `retailMilkSalesRevenue === 780`, `bulkDispatchRevenue === 4840`, `totalBankIn === 4840`, `totalCashIn === 1400`, `totalCashOut === 2120`, `%PDF-` header, `bill_status === 'CANCELLED'`).

## Executed Verification Command & Exact Output Summary

```text
node --test services/backend/tests/d3-inventory-and-pnl-reconciliation.test.mjs services/backend/tests/shift-automation-ledger-feed.test.mjs services/backend/tests/unified-dairy-operations.test.mjs
```

- `tests`: **12**
- `suites`: **3**
- `pass`: **12** (`d3` 3/3, `shift-automation` 3/3, `unified-dairy-operations` 6/6)
- `fail`: **0**
- `cancelled`: **0**
- `skipped`: **0**
- `duration_ms`: `76281.9648`
- Classification: **`TEST VERIFIED`** (offline `pg-mem` harness)
