# DFarm Dairy Admin — End-to-End Business Workflow Report

**दस्तऐवज क्रमांक:** Prompt 3 Report 3 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
## Workflow-by-Workflow Results (Workflows A–P)
| Workflow | Environment Verified | Result | Key Finding |
|---|---|---|---|
| **A. Auth / Unified OTP / Device Cap / Logout** | `pg-mem` + Chrome Mock | **PASS** | Portal role blocking (`403`), token refresh (`401`), logout revocation, max-2 device cap PASS |
| **B. Dairy Config & Profile** | `pg-mem` + Chrome Mock | **PARTIALLY PASS** | Timezone/Location backend PASS; `hasOwnShop` toggle missing (**`DA-BUG-006`**) |
| **C. Centers / Branches** | Source + `pg-mem` | **MANUAL TEST REQUIRED** | No CRUD UI/API in Dairy Admin (`DA-PROFILE-007`) |
| **D. Farmer Lifecycle** | `pg-mem` + Chrome Mock | **PARTIALLY PASS** | Approve/edit/suspend/reactivate/cross-tenant PASS; `dup=201` suspected (**`DA-BUG-032`**); 404 spinner (**`DA-BUG-007`**); fake C-101 (**`DA-BUG-031`**) |
| **E. Buyer Lifecycle** | `pg-mem` + Chrome Mock | **PASS** | New/Farmer/Staff/multi-dairy buyers, suspend/reactivate, audit PASS (`prompt2`) |
| **F. Staff & Invitations** | `pg-mem` | **PASS** | Invites backend `201` + invalid validate `404`; UI missing for invites |
| **G. Milk Collection & Measurement** | `pg-mem` + Chrome Gorilla | **PARTIALLY PASS** | Parity tests & bounds (`409`) PASS; **`DA-BUG-014`** offset preview/submit mismatch; **`DA-BUG-028`** double-click fires 2 POSTs |
| **H. Rate Charts & Vision OCR** | `pg-mem` + Vitest | **PARTIALLY PASS** | Golden pricing, Viraj 41×11, BazaarLink OCR PASS; pre-059 regression (**`DA-BUG-029`**), Vitest selector (**`DA-BUG-025`**), OCR 402 hang (**`DA-BUG-030`**) |
| **I. Fresh Milk & `hasOwnShop` Rule** | `pg-mem` + Chrome Mock | **PASS (Gating) / FAIL (Toggle)** | `hasOwnShop=false` blocks `dairy_store_*` (`403 DAIRY_SHOP_NOT_ENABLED`) while Fresh Milk/Buyers/Orders stay ACTIVE; forged flag rejected (`403 FORGED_SHOP_FLAG_REJECTED`); post-creation toggle missing (**`DA-BUG-006`**) |
| **J. Retail Sales, Bulk Dispatch & Tank Inventory** | `pg-mem` | **PASS** | `retail-bulk-068` & `d3` tank/batch transfers, wastage, physical verify PASS |
| **K. Dairy Store & Buyer Orders** | `pg-mem` + Chrome Mock | **PARTIALLY PASS** | Checkout/splitting/webhooks/refund state PASS; **`DA-BUG-015`** COD does NOT mirror to Tenant Cash Book; policy modal omits slots (**`DA-BUG-011`**) |
| **L. Advances & Loans** | `pg-mem` | **PASS (Core) / FAIL (CashBook)** | `advances-066` maker-checker/reversals PASS; **`DA-BUG-027`** ₹800 manual cash recovery missing in `cash-bank-book` summary |
| **M. Billing, Ledger & Payouts** | `pg-mem` + Chrome Gorilla | **PARTIALLY PASS** | `phase6-8` payout linkedBill & PDF PASS; Billing modal hardcoded Nov 2026 dates (**`DA-BUG-023`**); `audit-problems-1-to-4` P4 check failed in Batch A |
| **N. Annual Bonus & Support Helpdesk** | `pg-mem` | **PASS** | `bonus-070` & `support-071` full lifecycle & SLA breach suites PASS |
| **O. HR & Payroll** | `pg-mem` | **PARTIALLY PASS** | `d2-employee-hr-payroll` APIs PASS; **`DA-BUG-026`** salary disburse missing Cash Book outflow |
| **P. Hardware / AMCU / EKOMILK / RFID** | `pg-mem` + Unit | **PARTIALLY PASS** | Decoders, simulator & backend `rfid:manage` PASS; UI RFID broken (**`DA-BUG-001`**); empty-`centerId` block bypass (**`DA-BUG-005`**); live BLE/scale hardware BLOCKED |
