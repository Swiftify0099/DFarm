# DFarm Dairy Admin — Sanitized API & Network Observation Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 9 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Network Telemetry Summary (Mock Sandbox — `0` External Leaks!)
- **Total Mocked `/api/v1/**` Requests Captured (32-route walk):** **283**
- **External Non-Localhost Requests Aborted:** **0** (zero packets hit `dfarm-backend.onrender.com`!)
- **HTTP `>=400` Responses Observed:** Only intentional simulated tests (`403` on `SUPER_ADMIN`/`MILK_BUYER` login, `403` on `/dairy-store/products` with `hasOwnShop=false`, `401` on initial `/auth/dairy-admin/me` refresh test, `404` on missing customer test, `400` on missing activation token).
- **Live Backend Timing / Error Behavior:** **NOT MEASURED** (local backend port `4000` down; deferred to Prompt 3).

## 2. Top Repeated Sanitized Endpoints During 32-Route Walk
| Count | Method & Sanitized Route | Note |
|---|---|---|
| 32 | `GET /api/v1/auth/dairy-admin/me` | Queried across multiple route transitions / shell polling |
| 32 | `GET /api/v1/customers/pending?organizationId` | Queried across multiple route transitions / shell polling |
| 32 | `GET /api/v1/dairy-store/access` | Queried across multiple route transitions / shell polling |
| 32 | `GET /api/v1/notifications` | Queried across multiple route transitions / shell polling |
| 32 | `GET /api/v1/devices` | Queried across multiple route transitions / shell polling |
| 15 | `GET /api/v1/staff/centers` | Queried across multiple route transitions / shell polling |
| 12 | `GET /api/v1/customers?includeSoftDeleted&organizationId` | Queried across multiple route transitions / shell polling |
| 4 | `POST /api/v1/dairy-admin/events/ticket` | Queried across multiple route transitions / shell polling |
| 4 | `GET /api/v1/dairy-admin/events?ticket&organizationId` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/dairies/00000000-0000-4000-8000-00000000d001/measurement-config` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/bills` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/payments` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/products` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/categories` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/movements` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/sales` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/suppliers` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/purchases` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/returns` | Queried across multiple route transitions / shell polling |
| 2 | `GET /api/v1/feed/customer-outstanding` | Queried across multiple route transitions / shell polling |
