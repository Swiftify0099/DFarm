# DFarm Bulk Milk Buyer Management Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `DATABASE VERIFIED: BLOCKED (PG17)` | `UI RUNTIME: NOT VERIFIED`

## Crucial Distinction (Two Buyer Concepts)
| Concept | Route (UI) | API Base | Table | Purpose |
|---|---|---|---|---|
| **Consumer Milk Buyers** (`MILK_BUYER`) | `/customers/buyers` (`BuyerManagement.tsx`) | `/api/v1/customers/buyers` | Control-plane buyer memberships | B2C consumers placing milk orders/subscriptions |
| **Bulk Milk Buyers / Plants** | `/milk-sales` -> `Plants & Unions` tab (`MilkSalesAndDispatch.tsx`) | `/api/v1/sales/bulk-buyers` | `bulk_milk_buyers`, `bulk_milk_buyer_rate_agreements` | Chilling plants, milk unions, institutional bulk tanker buyers |

## Backend Capabilities Verified (`RetailAndBulkMilkSalesService.ts` & `dairy-sales.routes.ts`)
- Create (`POST /sales/bulk-buyers`), List (`GET /sales/bulk-buyers`), Detail (`GET /sales/bulk-buyers/:buyerId`), Update (`PATCH /sales/bulk-buyers/:buyerId`), Soft Deactivate/Reactivate (`POST /sales/bulk-buyers/:buyerId/deactivate`).
- Contract rate agreements: List/Add (`GET/POST /sales/bulk-buyers/:buyerId/rates`).
- Buyer ledger & statement: `GET /sales/bulk-buyers/:buyerId/ledger` (dispatches, shortages, net receivables, settlements, outstanding balance).
- Inactive buyer blocked from receiving new dispatches (`400 INVALID_DISPATCH`).
- Cross-tenant buyer isolation enforced (`tenantB` cannot read or dispatch to `tenantA` buyer).

## Defects Found & Fixed in Phase 22
1. **Duplicate Bulk Buyer on Double-Click / Retry (`BROKEN` -> `FIXED`):** `createBulkBuyer` generated random `BUY-XXXX` codes with no deduplication. Fixed to reject duplicate `buyerCode` OR matching `(organization_id, LOWER(name), buyer_type, phone_number)` with `409 DUPLICATE_BULK_BUYER` (zero new migration required).
2. **Inactive Buyer Visible in Dispatch Dropdown (`BROKEN` -> `FIXED`):** `MilkSalesAndDispatch.tsx` listed deactivated buyers inside `New Tanker Dispatch`. Fixed to filter `buyers.filter((b) => b.isActive !== false)`.
3. **Missing UI Buyer Fields & Activation Control (`PARTIAL` -> `IMPROVED`):** Added `defaultBuffaloRate`, `gstNumber`, `address`, active/inactive badge, and Deactivate/Reactivate button in `MilkSalesAndDispatch.tsx`, plus API wrappers (`updateBulkBuyer`, `deactivateBulkBuyer`, `addBulkBuyerRate`, `getBulkBuyerLedger`) in `apps/dfarm-dairy-admin/src/api/index.ts`.

## Remaining Gaps (`PARTIAL`)
- Inline modal UI for **editing** an existing bulk buyer, **adding contract rate agreements**, and viewing the **full bulk buyer ledger statement** are exposed in `api.milkSales.*` and backend APIs, but dedicated UI modals remain a follow-up enhancement.
- `bulk_milk_buyers` table has no `idempotency_key` column; deduplication relies on unique `(org, code)` and `(org, name, type, phone)` check within the transaction.
