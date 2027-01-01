# DFarm Dairy Admin Daily Operations Dashboard Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `DATABASE VERIFIED: BLOCKED (PG17)` | `UI RUNTIME: NOT VERIFIED`

## Critical Architecture Finding — Dead Duplicate Dashboard Module
- The **mounted** dashboard router in `services/backend/src/presentation/routes/index.ts` is `presentation/routes/dashboard.routes.ts` (`/api/v1/dashboard/metrics` and `/api/v1/dashboard/summary`).
- `services/backend/src/modules/dashboard/dashboard.service.ts` (+ `dashboard.routes.ts`, `dashboard.controller.ts`) is **UNMOUNTED DEAD/DUPLICATE CODE** containing broken SQL (UTC date, non-existent `cla.account_type = 'CUSTOMER_PAYABLE'`, wrong `customer_advances.balance_amount` / `'DISBURSED'`, missing reversed milk exclusion, silent catch returning `0`). Nothing imports it. It was left untouched per safety rules and flagged for future cleanup.

## Defects Confirmed & Fixed in Active Dashboard (`presentation/routes/dashboard.routes.ts` + `Dashboard.tsx`)
1. **Multi-Center Participation Scoping Bug (P1 FIXED):** `customerParticipationService.getSummary` previously received only `centerId: effectiveCenterId`, omitting `allowedCenterIds` for multi-center staff when `effectiveCenterId` was null. Added `allowedCenterIds` support to `CustomerParticipationService.ts` and passed it from `dashboard.routes.ts`.
2. **Missing Daily Operational Summaries (P1 FIXED):** Added read-only summaries to `GET /api/v1/dashboard/summary` (never calculating new farmer payables!):
   - `milkInventory`: active tanks, usable/held Liters and KG (units kept strictly separated!).
   - `bulkDispatch`: active bulk buyers, dispatched/accepted/rejected/shortage Liters, pending acceptance count.
   - `retailSales`: sales count, sold Liters, gross/net invoice value, actual receipts recorded, pending amount, refunded amount.
   - `billingAndPayments`: read-only counts from `monthly_bills` (`bill_status`), `payment_batches`, `customer_payouts`.
3. **Silent Zero Masking Eliminated (P1 FIXED):** Failed operational sub-queries return `null` and push the section name into `unavailableSections[]`; `Dashboard.tsx` renders `—` / `DATA UNAVAILABLE` instead of fake zeros (and shows `—` / `DATA UNAVAILABLE` on primary metric cards when `isMetricsError && !metrics`).
4. **Filter Propagation Fixed:** `Dashboard.tsx` now passes `filterParams` (`centerId`, `businessDate`/`fromDate`/`toDate`, `shift`, `milkCategory`, `transactionStatus`) to `api.dashboard.getSummary(filterParams)` with `filterParams` in the React Query key.
5. **Real SQL Bug Caught by Phase 22 Test (`monthly_bills.status`):** Our new test immediately caught `unavailableSections: ["billingAndPayments"]` because `monthly_bills` uses `bill_status` (not `status`). Fixed in `dashboard.routes.ts`, rebuilt `@dfarm/backend`, and re-verified `unavailableSections: []` (`phase22-operations-audit.test.mjs` `5/5 PASS`).

## Remaining Note
- `Dashboard.tsx` displays Feed low-stock via `generalSummary.inventory`, and operational metrics via `api.dairyAdmin.getMetrics` + `generalSummary`. Today's feed sales count/value widget is not yet surfaced on Dashboard (available inside `/feed/inventory` and `/reports`).
