# DFARM – PHASE 24: PERFORMANCE BASELINE (STATIC vs RUNTIME)

> [!WARNING]
> **Runtime Capture Status: `BLOCKED` / Metrics: `NOT MEASURED`.**  
> No traffic was sent to the live production Render backend (`https://dfarm-backend.onrender.com`) or remote Supabase pooler (`aws-1-ap-northeast-2.pooler.supabase.com:6543`). Zero synthetic/load tests were run against production. This baseline records **exact static call/query counts** alongside explicit `NOT MEASURED` placeholders to be populated in Phase 25+ inside an isolated local/staging environment.

---

## 1. Environment Availability Matrix

| Component | Status | Detail |
| --- | --- | --- |
| Backend (`:4000`) | **NOT RUNNING** | No TCP listener on `:4000`; `services/backend/dist/server.js` exists on disk |
| Dairy Admin Vite (`:5174`) | **NOT RUNNING** | No listener |
| Super Admin Vite (`:5173`) | **NOT RUNNING** | No listener |
| Collection App Vite (`:5175`) | **NOT RUNNING** | No listener |
| Customer App Metro (`:8081`) | RUNNING (existing user process) | PID `22416` — left untouched |
| Android Device / Emulator | **BLOCKED** | `adb devices` empty; `emulator` binary not found |
| Local PostgreSQL / `psql` | **BLOCKED** | Not installed; root `.env` targets remote Supabase pooler (off-limits) |
| Docker Engine | Client installed, daemon not started | Available for Phase 25 isolated PG17 staging container |
| Browser HAR / DevTools Network | **BLOCKED** | Requires local isolated backend + authenticated staging user |
| Android Logcat / Axios Timing | **BLOCKED** | Requires connected Android device/emulator + staging backend |

---

## 2. Repeatable Dashboard Cold-Load Baseline Table

| App / Screen | Static Init Calls | Unique Endpoints | Static Duplicates | Static Waterfalls | Transfer Size | Slowest Endpoint (Static Risk) | p50 / p95 Latency | API Failures | Retries | Backend DB Queries (Static Est.) |
| --- | ---: | ---: | --- | --- | --- | --- | --- | --- | --- | --- |
| **Customer — Farmer Home** `(main)/index` | **9** (native) / **10** (web) | 9 / 10 | 0 on cold load *(6 GETs/8s if SSE down!)* | 1 (web SSE ticket → stream) | `NOT MEASURED` | `GET /bills?includeItems=true` & `GET /collection/history?pageSize=200` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `M`×9 + history + summary + bills + ledger |
| **Customer — Buyer Home** `(buyer)/index` | **3** | 3 | 0 | 0 | `NOT MEASURED` | `GET /buyer/catalog/home` (`SELECT *` full tables) | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `M`×3 + full store scans |
| **Customer — Staff Home** `(staff)/index` (OWNER) | **7** | 6 | **1** (`GET /health/live` ×2) | 0 | `NOT MEASURED` | `GET /dashboard/metrics` (~20–25 seq queries) | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `M`×6 + ~20–25 seq dashboard |
| **Customer — Staff Milk Collection** | Loop risk | 4 looping | **Unbounded loop** (`P24-CUST-001`) | — | `NOT MEASURED` | `GET /collections/sessions/active` + `transactions` + `config` + `rate-charts` | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | Unbounded while focused |
| **Collection — Counter** `/collection` | **14** (13 API + `/version.json`) | 14 | **2 logical** (`server-time`, `measurement-config`) | **3-stage waterfall** | `NOT MEASURED` | `GET /identity/face/templates` (sync AES decrypt, unpaginated) | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `M`×12 + unpaginated reads (+ pages if >250 farmers) |
| **Dairy Admin — Dashboard** `/dashboard` | **15** (14 post-login; 16–17 dev StrictMode) | 15 | 0 prod cold *(+4/min idle w/ SSE live; 2× ticket in dev)* | 1 (`POST /events/ticket` → SSE) | `NOT MEASURED` | `GET /dairy-admin/centers/metrics` (`1+4N`), `GET /dashboard/summary` (~20–25 seq) | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `M`×14 + **~125+ queries** (25-center example) |
| **Super Admin — Dashboard** `/` | **10** (9 REST + 1 SSE; 12+ dev StrictMode) | 10 | 2 `/dairies` calls (filtered + full) | **3–4 hops** (auth → layout/ticket → SSE + dashboard) | `NOT MEASURED` | `GET /super-admin/dashboard/metrics` (8 seq COUNTs), `GET /super-admin/audit` (unpaginated) | `NOT MEASURED` | `NOT MEASURED` | `NOT MEASURED` | `M`×9 + 8 seq COUNTs + full `/dairies` & `/audit` |

*(`M` = middleware DB queries per request: 4–6 central for `STAFF`, 2–4 central + 1 tenant for `FARMER_CUSTOMER`, 2–4 central + 1 dup handler query for `MILK_BUYER`.)*

---

## 3. Standard 15-Step Runtime Capture Protocol (For Phase 25 Staging Execution)

Run identically **before** and **after** fixes against isolated local PG17 + local backend (`:4000`, `VITE_API_PROXY_TARGET=http://127.0.0.1:4000`, `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api/v1`) with sanitized HAR export (strip `Authorization`, `Cookie`, tokens, PII):

1. Cold application start
2. Login
3. Dashboard load
4. Open each major module
5. Navigate back
6. Reopen same screen (verify warm cache behavior)
7. Change filters
8. Change date ranges
9. Pull to refresh
10. Switch dairy / center (where supported)
11. Trigger one normal data mutation
12. Return to dashboard
13. Keep app idle for 2 minutes (measure background polling / SSE)
14. Resume from background / tab switch
15. Reconnect network after temporary interruption

Record per run: initial call count, unique endpoints, duplicate count, transfer bytes (compressed/uncompressed), slowest endpoint, p50/p95 (N≥30 samples), failure count, retry count, backend SQL count per request (via `pg_stat_statements` or dev query counter), and dashboard TTI/load duration.
