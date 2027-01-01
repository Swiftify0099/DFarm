# DFarm Phase 22 — Permissions & Tenant Isolation Audit

**Classification:** `SOURCE VERIFIED` | `API VERIFIED (pg-mem)` | `PG17 RLS: BLOCKED`

## Controls Verified & Hardened in Phase 22
1. **Milk Inventory Read Center Isolation (P0/P1 FIXED):**
   - `GET /milk-inventory/tanks`, `/batches`, `/movements`, `/reconciliation` now run `resolveStaffCenterScope` (`milk-inventory.routes.ts`) and apply parameterized SQL center filters (`MilkInventoryService.ts`).
   - Verified in `phase22-operations-audit.test.mjs`: `CENTER_MANAGER` assigned to Center A receives HTTP `403` attempting to query Center B across all 4 endpoints, and default `GET /tanks` returns only Center A tanks.
2. **Retail Sale & Bulk Dispatch Detail Center Isolation (P1 FIXED):**
   - `GET /sales/retail/:saleId` and `GET /sales/bulk-dispatch/:dispatchId` now pass `buildSalesActor(req)` into `getRetailSaleDetail` / `getBulkDispatchDetail` to enforce center access server-side.
3. **Dashboard Multi-Center Participation Scoping (P1 FIXED):**
   - `presentation/routes/dashboard.routes.ts` now passes `allowedCenterIds` into `customerParticipationService.getSummary`, closing the multi-center leak where `effectiveCenterId = null` fell through to org-wide counts.
4. **Existing Isolation Controls Re-Verified (`retail-bulk-068` + `five-farmer`):**
   - `SUPER_ADMIN` / `PLATFORM_OPERATOR` blocked from tenant sales (`403 CROSS_TENANT_ACCESS_DENIED`).
   - Cross-dairy header spoofing (`x-dairy-tenant-id`) blocked (`403`).
   - Cross-tenant bulk buyer and farmer references blocked (`403`/`404`).
   - Center-scoped operator posting sale to another center blocked (`403`).
   - Customer App `useCollection`, `useLedger`, `useBills`, `profile/index.tsx` cache keys scoped by `dairyId` + `customerId` and wiped on session signature change (`_layout.tsx`).
5. **Protected Role Matrix:** Dairy Owner / Admin / Accountant / Independent Checker / Center Manager / Collection Operator / Farmer permissions remain unchanged and server-enforced.

## Remaining Risk
- **PostgreSQL 17 Row-Level Security (RLS) enforcement** (`SET LOCAL app.current_organization_id`, `FORCE ROW LEVEL SECURITY`) remains **BLOCKED** pending isolated PG17 staging access (`pg-mem` cannot prove PG17 RLS).
