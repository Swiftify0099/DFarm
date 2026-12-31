# DFarm Dairy Admin — Database Integrity & Relationship Report

**दस्तऐवज क्रमांक:** Prompt 3 Report 2 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
## 1. Schema & Migration Catalog Validation (`node scripts/migrate.js --validate-only`)
- **Result:** **PASS** (`totalEntries: 85`, `activeEntries: 84`, `quarantinedEntries: 1`, `controlPlaneCount: 29`, `tenantOperationalCount: 65`, `diskSqlFilesChecked: 85`).
- **Configured `.env` Target (NOT WRITTEN TO):** `fecxjzwookyirqbptsqg.supabase.co` / `aws-1-ap-northeast-2.pooler.supabase.com:6543/postgres` (**LIVE REMOTE — strictly untouched!**).
- **Test Engine Used:** Isolated in-memory PostgreSQL (`pg-mem`) running real Express routes and real migrations via `services/backend/tests/test-harness.mjs`.

## 2. Verified Persistence, Constraints & Cross-Tenant Integrity
| Check | DB / Table | Result | Evidence |
|---|---|---|---|
| `PATCH /dairies/:id/location` persistence & cross-tenant block | Central `organizations` | **PASS** | `lat=18.5204, lng=73.8567`; Tenant B = `403` |
| `PATCH /customers/:id`, `suspend`, `reactivate` persistence | Tenant `customers` | **PASS** | `full_name` updated, `status=ACTIVE`, `registration_status=APPROVED`; Tenant B = `404` |
| Device `chk_device_type` / `chk_device_status` constraints | Tenant `devices` | **PASS** | Enforced (`COUNTER_TERMINAL`, `ACTIVE`) |
| **`DA-BUG-005` Device Block DB mutation by empty-`centerId` `CENTER_MANAGER`** | Tenant `devices` | **FAIL** | `is_blocked` flipped to `true` on Center A2 device! |
| **`DA-BUG-006` `has_own_shop` immutability** | Central `organizations` | **FAIL** | Remained `false` despite HTTP `200` on `PATCH /dairies/:id/config` |
| **`DA-BUG-015` Cross-DB COD Cash Book Mirror** | Central `buyer_seller_orders` → Tenant `dairy_cash_bank_entries` | **FAIL** | `confirmCodCollection` NEVER writes to Tenant DB! |
| **`DA-BUG-026` Payroll Disbursement Cash Book Mirror** | Tenant `employee_salary_payments` → `dairy_cash_bank_entries` | **FAIL** | Salary disbursement does NOT write cash/bank outflow! |
| **`DA-BUG-027` Manual Advance Recovery Cash Inflow** | Tenant `dairy_cash_bank_entries` / `reports/cash-bank-book` | **FAIL** | `totalCashIn = 600` vs expected `1400` (`unified-dairy-operations.test.mjs:572`) |
| **`DA-BUG-029` Pre-059 Tenant Schema Compat** | Tenant `rate_charts` | **FAIL** | `column "rc.axes_mode" does not exist` (`rate-chart-schema-42703.test.mjs`) |
| Tenant Isolation Suite (`d1`, `phase4-4-2`, `phase4-7`) | Multi-tenant `pg-mem` | **PASS** | Cross-dairy & cross-center isolation verified |
| **`DA-BUG-032` Duplicate Farmer Mobile Check** | Tenant `customers` | **SUSPECTED** | `create=201, dup=201` — verify if upsert or duplicate row |
