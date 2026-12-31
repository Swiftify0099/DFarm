# DFarm Dairy Admin — Browser Test Execution Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 2 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Execution Summary (Honest Separation: Mock Sandbox vs Live vs Offline Suites)

| Suite | Executed | PASS | FAIL | BLOCKED / NOT RUN | Notes |
|---|---|---|---|---|---|
| **Playwright Initial Run (`P2_001`)** | **12** | **8** | **4** | 0 | 2 selector-issue fails resolved in `P2_002`; 2 real defect fails remain |
| **Playwright Selector Re-Run (`P2_002`)** | **2** | **2** | **0** | 0 | Confirmed Logout revocation + Unified Context Picker |
| **Net Playwright E2E Result (12 Specs)** | **12** | **10** | **2** | 0 | FAIL #1: `GAP-09 / DA-LEGAL-002`; FAIL #2: 3 blank screens (`/audit`, `/feed/inventory`, `/feed/sales`) |
| **Existing Dairy Admin Vitest Suite** | **28 files (102 tests)** | **27 files (101 tests)** | **1 file (1 test)** | 0 | `ocr-network-and-upload.test.tsx:322` (`BASELINE ISSUE` selector drift) |
| **Existing Backend Offline (`pg-mem`)** | **14 files (15 suites, 74 tests)** | **74 tests** | **0** | 40 files not run | `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0` |
| **Live Backend / Live DB Browser Tests** | **0** | **0** | **0** | **ALL** | Blocked for safety (backend port 4000 down; Vite proxy defaults to prod) |

## 2. All 32 Authenticated Routes Walked (`PRIMARY_DAIRY_ADMIN`, Mock Sandbox)
- **Rendered:** **29 / 32** | **Blank Screen Crash:** **3 / 32** (`/feed/inventory`, `/feed/sales`, `/audit`) | **API Calls Captured:** **283** | **External Leaks:** **0** | **Uncaught `pageerror`s:** **3**

| Module | Route | Rendered? | Redirected To | Unnamed Btns | Unlabeled Inputs | Overflow? | Console Err | Findings |
|---|---|---|---|---|---|---|---|---|
| `MOD-04` | `/dashboard` | **YES** | `/dashboard` | 0 | 1 | NO | 0 | — |
| `MOD-05` | `/profile` | **YES** | `/profile` | 0 | 0 | NO | 0 | CONFIRMED GAP-02: DairyProfile has NO hasOwnShop visibility or toggle control |
| `MOD-06` | `/customers/directory` | **YES** | `/customers/directory` | 1 | 2 | NO | 0 | — |
| `MOD-06` | `/customers/detail/00000000-0000-4000-8000-00000000f001` | **YES** | `/customers/detail/00000000-0000-4000-8000-00000000f001` | 0 | 0 | NO | 0 | — |
| `MOD-07` | `/customers/approvals` | **YES** | `/customers/approvals` | 0 | 0 | NO | 0 | — |
| `MOD-08` | `/customers/buyers` | **YES** | `/customers/buyers` | 0 | 1 | NO | 0 | — |
| `MOD-09` | `/biometrics/face-enrollment` | **YES** | `/biometrics/face-enrollment` | 0 | 0 | NO | 0 | — |
| `MOD-10` | `/rfid/cards` | **YES** | `/rfid/cards` | 0 | 0 | NO | 0 | CONFIRMED BUG GAP-01: Assign Farmer RFID Card button HIDDEN for PRIMARY_DAIRY_ADMIN due to broken MANAGE_RFID permission check; CONFIRMED BUG GAP-01: Issue Dairy Debit Card button HIDDEN for PRIMARY_DAIRY_ADMIN due to broken MANAGE_RFID permission check |
| `MOD-11` | `/collection/live` | **YES** | `/collection/live` | 0 | 0 | NO | 0 | — |
| `MOD-12` | `/collection/sessions` | **YES** | `/collection/sessions` | 0 | 0 | NO | 0 | CONFIRMED GAP-07: CollectionSessions has no manual Open Session button |
| `MOD-13` | `/collection/register` | **YES** | `/collection/register` | 0 | 2 | NO | 0 | — |
| `MOD-14` | `/quality/analytics` | **YES** | `/quality/analytics` | 0 | 1 | NO | 0 | CONFIRMED BUG GAP-03: /quality/analytics has NO sidebar navigation link |
| `MOD-15` | `/rate-charts` | **YES** | `/rate-charts` | 0 | 3 | NO | 0 | — |
| `MOD-16` | `/milk-sales` | **YES** | `/milk-sales` | 0 | 0 | NO | 0 | — |
| `MOD-17` | `/advances` | **YES** | `/advances` | 0 | 1 | NO | 0 | — |
| `MOD-18` | `/bonus` | **YES** | `/bonus` | 0 | 0 | NO | 0 | — |
| `MOD-19` | `/ledger` | **YES** | `/ledger` | 0 | 0 | NO | 0 | — |
| `MOD-20` | `/billing` | **YES** | `/billing` | 0 | 0 | NO | 0 | — |
| `MOD-21` | `/payments` | **YES** | `/payments` | 0 | 0 | NO | 0 | — |
| `MOD-22` | `/cash-bank-book` | **YES** | `/cash-bank-book` | 0 | 0 | NO | 0 | — |
| `MOD-23` | `/feed/inventory` | **NO (BLANK)** | `/feed/inventory` | 0 | 0 | NO | 0 | — |
| `MOD-23` | `/feed/sales` | **NO (BLANK)** | `/feed/sales` | 0 | 0 | NO | 0 | Opened Feed Sales |
| `MOD-24` | `/dairy-store/products` | **YES** | `/dairy-store/products` | 0 | 0 | NO | 1 | — |
| `MOD-25` | `/dairy-store/orders` | **YES** | `/dairy-store/orders` | 0 | 0 | NO | 0 | — |
| `MOD-26` | `/devices` | **YES** | `/devices` | 0 | 1 | NO | 2 | — |
| `MOD-27` | `/reports` | **YES** | `/reports` | 0 | 0 | NO | 0 | — |
| `MOD-28` | `/staff` | **YES** | `/staff` | 0 | 0 | NO | 0 | — |
| `MOD-29` | `/hr/employees` | **YES** | `/hr/employees` | 0 | 3 | NO | 0 | — |
| `MOD-29` | `/hr/attendance` | **YES** | `/hr/attendance` | 0 | 0 | NO | 0 | — |
| `MOD-29` | `/hr/payroll` | **YES** | `/hr/payroll` | 0 | 0 | NO | 0 | — |
| `MOD-30` | `/audit` | **NO (BLANK)** | `/audit` | 0 | 0 | NO | 0 | — |
| `MOD-31` | `/support` | **YES** | `/support` | 0 | 4 | NO | 0 | — |

## 3. Public Routes, Back/Forward, Refresh & Token Recovery
- `/privacy`, `/privacy-policy`: PASS (rendered cleanly).
- `/account-deletion`, `/delete-account`: **FAIL (`GAP-09`)** — static text only, no interactive OTP deletion form.
- `/activate` (missing token): PASS (shows invalid/missing token state).
- Unauthenticated `/dashboard` → redirects to `/login`; Back/Forward works; Refresh preserves AES-GCM encrypted `sessionStorage` (no plain token in `localStorage`).
- `401` on `/auth/dairy-admin/me` → triggers `POST /auth/refresh-token` automatically and stays on `/dashboard` (**PASS**).
- `SUPER_ADMIN` & `MILK_BUYER` → blocked on login with `403 PORTAL_ROLE_FORBIDDEN` (**PASS**).
- Logout via Header Account Menu → calls `POST /auth/logout` and redirects to `/login` (**PASS**, `P2_002`).
