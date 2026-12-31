# DFarm Dairy Admin — Role & Permission Access Test Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 8 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Runtime Role Matrix Verified in Real Chrome (Mock Sandbox, `hasOwnShop=true`)
| Role | Landing URL | Sidebar Links | `/staff` Direct URL | `/dashboard` Direct URL | Result |
|---|---|---|---|---|---|
| `DAIRY_ADMIN` | `/dashboard` | **29** | `/staff` | `/dashboard` | **PARTIAL — see note below** |
| `CENTER_MANAGER` | `/dashboard` | **26** | `/staff` | `/dashboard` | **PARTIAL — see note below** |
| `COLLECTION_OPERATOR` | `/dashboard` | **16** | `/staff` | `/dashboard` | **PARTIAL — see note below** |
| `ACCOUNTANT` | `/dashboard` | **19** | `/staff` | `/dashboard` | **PARTIAL — see note below** |
| `INVENTORY_MANAGER` | `/dashboard` | **10** | `/staff` | `/dashboard` | **PARTIAL — see note below** |
| `REGISTRATION_OFFICER` | `/dashboard` | **8** | `/staff` | `/dashboard` | **PARTIAL — see note below** |
| `FARMER_CUSTOMER` | `/farmer/home` | **6** | `/farmer/home` | `/farmer/home` | **PASS (Isolated to /farmer/home)** |

> [!IMPORTANT]
> **Critical Test-Interpretation Note (No False Positives!):** In our smoke script, `staffBlockedText` returned `true` for **ALL** 6 staff roles (including `DAIRY_ADMIN`!) simply because the word `"permission"` / `"restricted"` appears inside normal `StaffManagement` page copy. **Prompt 4** must assert an explicit unauthorized banner/HTTP `403` from the **live backend API** (never relying on substring matching or sidebar hiding!).
- **Login Portal Blocking (PASS):** `SUPER_ADMIN` and `MILK_BUYER` rejected with `403 PORTAL_ROLE_FORBIDDEN` on `/login`; Unified Context Picker disables `BUYER (Use Mobile App)` button while allowing `PRIMARY DAIRY ADMIN` (**PASS**, `P2_002`).
- **Backend `pg-mem` Authorization Suites (PASS):** `auth-role-policy-readiness.test.mjs`, `global-401-auth-regression.test.mjs`, `d1-tenant-isolation-regression.test.mjs`, `buyer-admin-menu-and-scheduler-audit.test.mjs`, `unified-auth-and-device-security.test.mjs` — all **PASS**.
- **Prompt 4 Security Follow-Ups:** `DA-BUG-005` (station block/unblock hardcoded roles + empty `centerId`), `DA-BUG-016` (Advances role fallback), `DA-BUG-017` (17 non-canonical FE permission tokens).
