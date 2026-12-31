# DFarm Dairy Admin — Final Database Integrity Report

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Base Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f` *(uncommitted local Prompt 5 bug-fix diffs only; NO commit/push/deploy performed)*  
**Scope:** **DFarm Dairy Admin Only** (`apps/dfarm-dairy-admin`; Embedded Farmer Portal `MOD-32` boundary separately noted; Super Admin-only screens excluded)  
**Safety Statement:** Live remote Supabase (`fecxjzwookyirqbptsqg.supabase.co`) & Render (`dfarm-backend.onrender.com`) were **NOT** written to or attacked. All verification ran strictly on **isolated local `pg-mem` + Express**, **Playwright Fail-Closed Mock Sandbox (`http://localhost:5174`)**, **Vitest**, **`tsc`**, **`oxlint`**, and **Vite production build**.

---
- **Schema Catalog:** `node scripts/migrate.js --validate-only` **PASS** (`85` manifest = `84` active + `1` quarantined; `207` tables: `51` control-plane, `11` shared, `145` tenant).
- **Live Remote Supabase Writes:** **0** (strictly blocked for safety).
- **Tenant Isolation (`pg-mem`):** **PASS** (cross-Dairy `5/5` PASS + intra-Dairy cross-Center `SEC-RBAC-07` fixed to `403/403`!).
- **Remaining Open DB / Accounting Defects:** `DA-BUG-015` (COD confirm → Tenant Cash Book mirror), `DA-BUG-026` (Payroll disburse → Cash Book outflow mirror), `DA-BUG-027` (₹800 manual advance recovery missing in Cash Book `600 !== 1400`), `DA-BUG-029` (pre-059 tenant DB `rc.axes_mode`), `DA-BUG-032` (duplicate farmer `register=201` suspected).
