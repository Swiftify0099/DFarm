# DFarm Dairy Admin — Disabled, Hidden & Incomplete Features Runtime Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 7 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Runtime Confirmation of Prompt 1 Gaps (Real Chrome, Mock Sandbox)
| Gap / ID | Prompt 1 Status | Prompt 2 Runtime Finding | Exact Evidence |
|---|---|---|---|
| `GAP-01` (`DA-RFID-002..005`) | `DISABLED UNINTENTIONALLY` | **CONFIRMED**: Zero Assign/Issue buttons; blank ACTIONS column even for `PRIMARY_DAIRY_ADMIN` | `02-rfid-manage-bug.png` |
| `GAP-02` (`DA-PROFILE-008`) | `NEEDS BUSINESS CONFIRMATION` | **CONFIRMED**: `hasOwnShop=false` hides Store menu & shows honest disabled banner; Fresh Milk/Buyers/Orders stay active; `hasOwnShop=true` shows Store; **NO toggle in `/profile`** | `03-hasownshop-false-sidebar.png`, `03-hasownshop-false-store-direct.png`, `03-hasownshop-true-store.png` |
| `GAP-03` (`DA-QUAL-001`) | `INACCESSIBLE` | **CONFIRMED**: No sidebar link; direct URL loads chart & table | `02-quality-analytics-hidden.png` |
| `GAP-07` (`DA-SESSION-004`) | `NOT IMPLEMENTED` | **CONFIRMED**: No manual Open Session button on `/collection/sessions` | `module-probes.json` |
| `GAP-09` (`DA-LEGAL-002`) | `PARTIALLY IMPLEMENTED` | **CONFIRMED**: Static info card only; no OTP deletion form; `d.farm.expart@gmail.com` email | `01-account-deletion-spa.png` |
| `GAP-10` (`DA-SHELL-007`) | `PARTIALLY IMPLEMENTED` | **CONFIRMED**: Empty drawer blank; no mark-read button | `02-notifications-drawer-empty.png` |
| `GAP-11` (`DA-PAY-005`) | `PARTIALLY IMPLEMENTED` | Tab 2 (`Payable Customers (1)`) & all 6 tabs render; real Union Bank file export/UTR deferred to Prompt 3 | `02-payments.png` |
| `GAP-14` (`DA-ORDER-006`) | `BACKEND ONLY` | Confirmed policy modal omits `slots` & `freeDeliveryMinOrder`; refund UI absent | `04-delivery-policy-modal.png` |
| **39 Unused FE APIs & 7 `BACKEND ONLY` IDs** | `BACKEND ONLY` | Not callable via UI (verified in Prompt 1 Doc 4; test via API in Prompt 3) | Doc 4 / Doc 7 |
| **`DA-LIVECOL-004/005` (BLE/Scale)** | `PARTIALLY IMPLEMENTED` | Physical Web Bluetooth / EKOMILK / ESP32 required (not automatable in headless browser) | — |
