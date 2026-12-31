# DFarm Dairy Admin — Functional Coverage Report (Separate Metrics)

**दस्तऐवज क्रमांक:** Prompt 3 Report 9 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
## Five Separate Coverage Metrics (Denominator = `179` Canonical IDs)
| Metric | Count | % | Honest Basis |
|---|---|---|---|
| **A. Functional Coverage (Executed in P3)** | **175 / 179** | **97.8%** | PASS=141, FAIL=21, PARTIALLY PASS=13; BLOCKED=2; MANUAL=2 |
| **B. Isolated DB Verification (`pg-mem`)** | **174 / 179** | **97.2%** | Real Express + real 84 migrations in memory (**Live Remote Supabase = `0%` BLOCKED**) |
| **C. Cross-Module Integration Coverage** | **10 chains** | **—** | 5 PASS, 4 BROKEN/FAIL, 1 BROKEN UI LINK |
| **D. Gorilla Testing Coverage** | **17 sequences** | **—** | 10 Playwright UI + 7 Backend API sequences |
| **E. Manual Test Case CSV Coverage** | **179 / 179** | **100.0%** | Every single `DA-*` ID has a row in `DAIRY_ADMIN_MANUAL_TEST_EXECUTION_SHEET.csv` |

> **Backend Batch A Snapshot:** 6 of 20 files produced suite verdicts (**5 PASS, 1 FAIL** — `audit-problems-1-to-4` P4); **14 remaining files** stalled with zero output for 16+ minutes and were cancelled honestly (must be isolated individually in Prompt 5 regression).
