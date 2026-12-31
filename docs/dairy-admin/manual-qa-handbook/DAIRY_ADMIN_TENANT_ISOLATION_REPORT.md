# DFarm Dairy Admin — Multi-Dairy Tenant Isolation & IDOR/BOLA Report

**दस्तऐवज क्रमांक:** Prompt 4 Report 4 of 8 | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Scope:** Strictly synthetic **Tenant A** vs **Tenant B** inside isolated ephemeral `pg-mem` (zero real Dairy data accessed!).

## 1. Cross-Tenant Isolation Test Results
| Test ID | Attack Vector (Tenant A → Tenant B) | Expected | Actual | Result |
|---|---|---|---|---|
| `SEC-TEN-01` | `GET /api/v1/customers/:farmerBId` | `403/404` | **`404`** | **PASS** |
| `SEC-TEN-02` | `PATCH /api/v1/dairies/:tenantBId/config` | `403` | **`403`** | **PASS** |
| `SEC-TEN-03` | `PATCH /api/v1/dairies/:tenantBId/location` | `403` | **`403`** | **PASS** |
| `SEC-TEN-04` | `POST /api/v1/dairy-admin/stations/:devBId/block` | `403/404` | **`404`** | **PASS** |
| `SEC-TEN-05` | `GET /api/v1/dairy-admin/metrics` w/ spoofed `X-Dairy-Tenant-ID: tenantB` | `403` or Tenant A only | **`403`** | **PASS** |
| `SEC-MASS-01` | Forged `hasOwnShop`, `ownershipType`, `sellerType`, `centralInventoryId` | All `403` | **`403 / 403 / 403 / 403`** | **PASS** |
| Earlier `pg-mem` Suites | `d1-tenant-isolation-regression`, `phase4-4-2-center-isolation`, `phase4-7-reports-center-isolation` | All PASS | **All PASS** | **PASS** |

## 2. Architecture Assessment
- **Physical Barrier:** Database-per-Dairy via `TenantDatabaseManager.ts` (AES-256-GCM encrypted connection URIs in `dairy_database_mappings`).
- **Logical Barrier:** PostgreSQL RLS via `public.current_app_org_id()` / `set_config('app.current_organization_id', ..., true)` enabled across operational & compliance tables.
- **Cross-Center Gap Identified:** While **cross-Dairy** isolation held `100%` across every tested endpoint, **intra-Dairy cross-Center** isolation FAILED on `POST /dairy-admin/stations/:id/block` & `/unblock` when `req.user.centerId` is empty (**`DA-SEC-001` / `DA-BUG-005`**).
- **Live Remote Limitation:** Multi-DB physical Supabase connection pool isolation was **NOT** probed against remote live DB (`BLOCKED` per safety policy).
