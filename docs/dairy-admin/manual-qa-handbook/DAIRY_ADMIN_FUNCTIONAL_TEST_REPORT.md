# DFarm Dairy Admin — Functional Test Report

**दस्तऐवज क्रमांक:** Prompt 3 Report 1 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
## 1. Execution Totals Across Suites
| Suite | Files / Specs | Total Tests | PASS | FAIL | Status |
|---|---|---|---|---|---|
| **Backend Core Offline (`pg-mem`, P2)** | 14 files (15 suites) | 74 | **74** | 0 | Complete |
| **Backend Batch B Offline (`pg-mem`, P3)** | 20 files | 123 | **120** | **2** | Complete (`unified-dairy-operations`, `rate-chart-schema-42703`, `three-critical-bugs` failures!) |
| **Backend Batch A Offline (`pg-mem`, P3)** | 20 files | 6 suites finished | **5 suites PASS** | **1 suite FAIL** (`audit-problems-1-to-4` P4) | 14 files cancelled after 16m log stall (no output since 12:58:24) |
| **Prompt 3 Custom Synthetic E2E & Cross-DB** | 2 suites (Part 1+2) | 13 assertions | 8 PASS, 1 PARTIAL, 1 BLOCKED | **4 FAIL** | Complete (`DA-BUG-005`, `006`, `015`, `026` confirmed; `DA-BUG-001` backend PASS) |
| **Playwright Gorilla UI Spec (`05-gorilla`)** | 1 spec | 10 sequences | 6 PASS, 1 OBS | **3 FAIL** | Complete (`DA-BUG-014`, `023`, `028`, `031`) |
| **Playwright P2 E2E (Net)** | 4 specs | 12 tests | **10** | **2** | Complete |
| **Dairy Admin Vitest** | 28 files | 102 tests | **101** | **1** | Complete (`DA-BUG-025`) |
| **Live Remote Supabase / Render** | 0 | 0 | 0 | 0 | **BLOCKED (safety gate)** |

## 2. Canonical Functionality-ID Disposition Counts (`n=179`)
| Status | Count |
|---|---|
| `BLOCKED` | **2** |
| `FAIL` | **21** |
| `MANUAL TEST REQUIRED` | **2** |
| `PARTIALLY PASS` | **13** |
| `PASS` | **141** |
