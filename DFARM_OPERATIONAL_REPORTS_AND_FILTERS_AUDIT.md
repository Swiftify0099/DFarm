# DFarm Operational Reports & Filters Audit

**Classification:** `SOURCE VERIFIED` | `PARTIAL` | `LIVE EXPORT/PRINT RUNTIME: NOT VERIFIED`

## Reports Discovered (`services/backend/src/presentation/routes/reports.routes.ts` & `ReportsHub.tsx`)
- Collection Register (`/reports/collections`) — strict center scope, KG vs LITERS strictly separated, excludes `REVERSED`/`CANCELLED`.
- Collection Trends (`/reports/collection-trends`) — KG vs LITERS separated.
- Customer Participation (`/reports/participation`).
- Feed Stock, Sales, COGS & Profit (`/reports/feed`).
- Ledger Summary (`/reports/ledger`).
- Operating Expenses (`/reports/operating-expenses`).
- Profit & Loss (`/reports/profit-loss`, `/pnl`).
- Shift Summary, Period Collection, Center Performance, Farmer Collection, Billing Obligations, Pending Approvals, Rate Charts, Registration Directory, Audit History, Farmer Documents (8 canonical document types with PDF/XLSX/CSV export).
- Milk Sales & Dispatch (`/reports/milk-sales`), Cash/Bank Book, Advances, Annual Bonus, Outstanding, Staff Activity, Device Health.

## Defect Found & Fixed in Phase 22
- **`ReportsHub.tsx` UTC Default Date Bug (FIXED):** Line 82 initialized `todayIso = new Date().toISOString().slice(0, 10)` (UTC instead of Dairy timezone!). Fixed to `formatDateInTz(new Date(), timezone)`.

## Remaining Gaps (`PARTIAL`)
- **No Dedicated Milk Tank / Batch Inventory Report Endpoint:** `ReportsHub.tsx` has Feed Inventory and Milk Sales & Dispatch reports, but no dedicated `/reports/milk-inventory` export entry (reconciliation is currently viewed inside `/milk-sales` -> `Tank & Batch Inventory` tab and `/api/v1/milk-inventory/reconciliation`).
- `reports.routes.ts` `/collection-trends` fallback `fromDate`/`toDate` still uses `new Date().toISOString().slice(0, 10)` (UTC) when query dates are omitted; callers should always pass explicit Dairy-timezone dates.
- `FeedInventory.tsx` line 117 (`purDate`) still defaults via UTC `new Date().toISOString().split('T')[0]`.
- Live PDF/XLSX download & browser print verification: **NOT VERIFIED**.
