# DFarm Dairy Admin — Form & Field Validation Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 6 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Forms Tested in Real Chrome (Mock Sandbox)
| Form | Test Cases Run | Observed Behavior | Evidence / Status |
|---|---|---|---|
| **Login (`/login`)** | Empty submit; short mobile (`98765`); valid 10-digit + 6-digit OTP; blocked roles | Inline required / 10-digit error shown; `403` message displayed cleanly for `SUPER_ADMIN`/`MILK_BUYER` | **PASS** (`01-public-and-auth.spec.ts`) |
| **Buyers (`/customers/buyers`)** | Empty modal submit check | Button stayed enabled (`disabledEmpty: false`); no inline text matched regex — **needs explicit field-level validation test in Prompt 3** | **PARTIAL / VERIFY P3** (`form-validation-results.json`) |
| **Delivery Policy (`/dairy-store/orders`)** | Open modal & check policy fields | `slots`: **`false`**; `freeDeliveryMinOrder`: **`false`** (**confirmed omission `DA-BUG-011`**) | **FAIL** (`04-delivery-policy-modal.png`) |
| **Live Collection (`/collection/live`)** | Inspect numeric inputs & hardware offsets | 4 numeric inputs visible (`weight`, `fat`, `snf`, `clr`); `fatOffset`/`snfOffset` omitted in rate preview (`DA-BUG-014`, suspected) | **PARTIAL** (`02-live-collection.png`) |
| **Dairy Store Products (`/dairy-store/products`)** | Product modal trigger & required attrs | `hasOwnShop=true` loads cleanly; `hasOwnShop=false` shows blocked notice & no form | **PASS (Gating)** |
| **Staff / Advances / Billing / Feed / Bonus / HR / Support** | Full required/boundary/duplicate/backend Zod testing | **`BLOCKED`** for live backend validation because port `4000` down & proxy points to prod | **DEFERRED TO PROMPT 3** |

## 2. Backend Validation Tests Verified via Offline `pg-mem` (`74 / 74` PASS)
- `prompt2-shop-config-and-buyer-registration.test.mjs`: Buyer duplicate, name isolation, mobile format & `hasOwnShop` YES/NO rules **PASS**.
- `prompt3-stores-and-catalog.test.mjs`: Product validation, optimistic concurrency, signed image MIME checks **PASS**.
- `prompt5-orders-payments-subscriptions.test.mjs`: Coverage PIN mismatch, price-change confirm, webhook HMAC replay protection **PASS**.
- `advances-066-lifecycle-reversal-auth.test.mjs`: Maker-checker & over-recovery guards **PASS**.
- `bonus-070-annual-incentives.test.mjs`, `retail-bulk-068-sales-dispatch.test.mjs`, `support-071-helpdesk.test.mjs`: Lifecycle & validation guards **PASS**.
