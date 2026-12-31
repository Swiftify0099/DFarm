# DFarm Dairy Admin — Gorilla & Exploratory Test Results

**दस्तऐवज क्रमांक:** Prompt 3 Report 5 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
## 1. Playwright UI Gorilla Sequences (10 Executed — `p3-gorilla-ui.json`)
| ID | Func ID | Sequence | Expected | Actual | Status | Bug ID |
|---|---|---|---|---|---|---|
| `GOR-UI-01` | `DA-LIVECOL-006` | Set FAT offset +0.5 in Calibration tab -> switch to Desk -> enter FAT 4.0 -> check Preview vs Submit payload | Effective FAT (4.5) matches in both Rate Preview and Submit payloads | previewPayload={"milkCategory":"BUFFALO","fat":4,"snf":8.5,"degreeValue":null,"volume":10,"centerId":"00000000-0000-4000-8000-00000000c001"}, submitPayload={"customerId":"00000000-0000-4000-8000-00000000f001","milkCategory":"BUFFALO","weightLiters":10,"fatPercentage":4.5,"snfPercentage":8.5,"clrDensity":null,"identificationMethod":"MANUAL_SEARCH","deviceId":"UNIFIED_WEB_COUNTER","idempotencyKey":"UCOLL-1kvpcop-5ba83b9663c9","provenance":{"weightSource":"MANUAL","fatSource":"MANUAL","rawAnalyzerFrame":null,"softwareOffsetApplied":true}} (offsetInPreview=false, offsetInSubmit=true) | **FAIL** | `DA-BUG-014` |
| `GOR-UI-02` | `DA-LIVECOL-003` | Rapidly toggle Buffalo -> Cow -> Buffalo milk type, then double-click Save Milk Collection | At most 1 collection POST dispatched on rapid double-click | Collection POST count delta = 2 | **FAIL** | `DA-BUG-028` |
| `GOR-UI-03` | `DA-BUYER-002` | Type unsaved name -> Escape -> reopen Add Buyer -> clear -> submit empty | No POST fired on empty submit; unsaved draft cleared or safely handled | valAfterReopen="", emptySubmitPosts=0 | **PASS** | `—` |
| `GOR-UI-04` | `DA-BUYER-002` | Refresh browser while Add Buyer modal open | Modal closes cleanly; page loads without crash or stale partial form | url=/customers/buyers, pageErrors=0 | **PASS** | `—` |
| `GOR-UI-05` | `DA-FARMER-001` | Rapidly churn 8 search queries including empty and non-matching terms | Zero crashes; UI settles cleanly on final query | bodyLen=488, pageErrors=0 | **PASS** | `—` |
| `GOR-UI-06` | `DA-FARMER-003` | Open invalid route /customers/detail/not-a-valid-uuid-qa | Graceful error/not-found message with Back action | mainText="Back to Customer Directory ACTIVE C-101 COW Milk  +91 • • Member since 2026-12-31  PENDING BALANCE DUE  ₹0 1. Profile & " | **OBSERVATION** | `DA-BUG-031` |
| `GOR-UI-07` | `DA-STORE-001` | Open /dairy-store/products in two tabs and reload both simultaneously | Both tabs maintain valid isolated session without corruption | tab1=/dairy-store/products, tab2=/dairy-store/products | **PASS** | `—` |
| `GOR-UI-08` | `DA-SHELL-001` | /dashboard -> /payments -> /reports -> Back -> Forward | Back lands on /payments; Forward lands on /reports | afterBack=/payments, afterFwd=/reports | **PASS** | `—` |
| `GOR-UI-09` | `DA-LIVECOL-001` | Type farmer search code then overwrite with non-matching value | No crash; farmer selection cleared cleanly | url=/collection/live, pageErrors=0 | **PASS** | `—` |
| `GOR-UI-10` | `DA-BILL-002` | Open Generate Fortnightly Bill modal on 2026-12-31 and inspect default dates | Dynamic current fortnight dates around 2026-12 | dateVals=["2026-11-01","2026-11-15"] | **FAIL** | `DA-BUG-023` |

## 2. Backend API Gorilla & Security Sequences (Executed on `pg-mem`)
| ID | Func ID | Sequence | Expected | Actual | Status | Bug ID |
|---|---|---|---|---|---|---|
| `P3-SEC-001` | `DA-DEV-003` | `CENTER_MANAGER` w/ `centerId=A1` blocks Center A2 station | HTTP `403` | HTTP `403` | **PASS** | — |
| `P3-SEC-002` | `DA-DEV-003` | `CENTER_MANAGER` w/ **empty `centerId`** blocks Center A2 station | HTTP `403` fail-closed | **HTTP `200`, `db.is_blocked=true`** | **FAIL** | `DA-BUG-005` |
| `P3-CFG-002` | `DA-STORE-002` | Forge `hasOwnShop: true` in product POST | HTTP `403` | HTTP `403 FORGED_SHOP_FLAG_REJECTED` | **PASS** | — |
| `P3-GOR-001` | `DA-FARMER-003` | Invalid non-UUID farmer ID | HTTP `400/404` | HTTP `404` | **PASS** | — |
| `P3-GOR-101` | `DA-LIVECOL-003` | `FAT=99%`, `qty=-5L`, empty body on `/collections/intake` | All `4xx` | `409`, `409`, `404` | **PASS** | — |
| `P3-FRM-101` | `DA-FARMER-001` | Submit duplicate farmer mobile twice | Duplicate blocked/flagged | `create=201, dup=201` | **PARTIALLY PASS** | `DA-BUG-032` |
| `P3-RFID-101` | `DA-RFID-002` | Assign same RFID twice then mark lost | Idempotent + lost | `assign=200, dup=200, lost=200` | **PASS** | `DA-BUG-001` (UI only) |
