# DFarm Customer Mobile App — Live API & Network Observation Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Target**: `https://dfarm-backend.onrender.com` (read-only probes only; `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`).  
> **Raw Sanitized Evidence**: `evidence/prompt2/live-api-readonly-observations.json`. Zero OTPs, JWTs, passwords, PII, or request secrets logged.

---

## 1. Initial Cold-Start Batch (19 Probes — Unauthenticated Read-Only)

| # | Method | Sanitized Endpoint | HTTP | Latency (ms) | Top-Level JSON Keys / Content | Observation |
|---:|---|---|---:|---:|---|---|
| 1 | `GET` | `/health` | **`0`** | `25,679` | Timeout | **Render cold start sleep timeout (`BUG-P2-002`)** |
| 2 | `GET` | `/api/v1/health/live` | **`0`** | `25,002` | Timeout | Exceeds `SyncCoordinator` 15s timeout! |
| 3 | `GET` | `/api/v1/health` | **`0`** | `25,008` | Timeout | Same cold-start wake-up |
| 4 | `GET` | `/api/v1/public/account-deletion/policy` | **`200`** | `23,220` | `[success, data]` (594 B) | Backend finished waking up! |
| 5 | `GET` | `/api/v1/dairies/nearby?lat=18.5204&lng=73.8567&radiusKm=50` | **`200`** | `2,315` | `[success, count, data]` (1,671 B) | Public dairy discovery working |
| 6 | `GET` | `/api/v1/customers/me` | **`401`** | `1,481` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 7 | `GET` | `/api/v1/buyer/me` | **`401`** | `1,687` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 8 | `GET` | `/api/v1/auth/unified/devices` | **`401`** | `1,565` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 9 | `GET` | `/api/v1/auth/unified/contexts` | **`401`** | `1,385` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 10 | `GET` | `/api/v1/collections/history` | **`401`** | `1,977` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 11 | `GET` | `/api/v1/bills` | **`401`** | `1,379` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 12 | `GET` | `/api/v1/dashboard/metrics` | **`401`** | `1,628` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 13 | `GET` | `/api/v1/sync/outbox/status` | **`401`** | `963` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 14 | `GET` | `/api/v1/identity/face/readiness` | **`401`** | `793` | `[success, code, error]` (`UNAUTHORIZED`) | **Suspected onboarding impact (`BUG-P2-027`)** — client only falls back on `404`/`403 UNMAPPED_IDENTITY`, NOT `401`! |
| 15 | `GET` | `/api/v1/buyer/catalog/home` | **`401`** | `2,699` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 16 | `GET` | `/api/v1/dairy-store/access` | **`401`** | `1,395` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 17 | `GET` | `/api/v1/notifications` | **`401`** | `1,370` | `[success, code, error]` (`UNAUTHORIZED`) | Properly fail-closed |
| 18 | `GET` | `/privacy` | **`200`** | `3,908` | HTML (5,196 B) | Public Play Store privacy page live |
| 19 | `GET` | `/account-deletion` | **`200`** | `1,427` | HTML (6,876 B) | Public Play Store deletion page live |

## 2. Warm Follow-Up Probes (7 Probes)

| # | Method | Sanitized Endpoint | HTTP | Latency (ms) | Keys / Code | Observation |
|---:|---|---|---:|---:|---|---|
| 20 | `GET` | `/health` | **`200`** | `4,467` | `[success, data, meta]` | Warm response OK |
| 21 | `GET` | `/api/v1/health/live` | **`200`** | `1,706` | `[success, data, meta]` | Warm response OK |
| 22 | `GET` | `/api/v1/health` | **`200`** | `1,663` | `[success, data, meta]` | Warm response OK |
| 23 | `GET` | `/api/v1/nonexistent-qa-probe` | **`404`** | `1,642` | `[success, error, meta]` (no `code`) | **Envelope inconsistency (`BUG-P2-006`)** vs `400`/`401` |
| 24 | `GET` | `/api/v1/staff/invitations/validate` | **`400`** | `1,846` | `[success, code, error]` (`MISSING_TOKEN`) | Clean validation failure |
| 25 | `GET` | `/api/v1/buyer/catalog/milk` | **`401`** | `1,565` | `[success, code, error]` (`UNAUTHORIZED`) | Protected as expected |
| 26 | `GET` | `/api/v1/dairies/nearby` (no lat/lng) | **`200`** | `2,037` | `[success, count, data]` | Tolerates missing coords cleanly |

## 3. Key Findings & Untested Status Codes

- **Rollup (26 probes)**: `8 × HTTP 200`, `13 × HTTP 401`, `1 × HTTP 400`, `1 × HTTP 404`, **`3 × HTTP 0` timeouts (cold start)**.
- **Critical UX Finding (`BUG-P2-002`)**: First connection after Render sleep took **> 75 seconds** cumulatively to wake up. `api-client.ts` general timeout is `45s`, `FACE_READINESS_TIMEOUT_MS` is `20s`, and `SyncCoordinator` `requestTimeoutMs` is **`15s`**. Users opening the app after backend sleep may hit false `OFFLINE` status or timeouts.
- **Not Probed on Live (Blocked for Safety)**: `403`, `409`, `422`, `429`, `500`, `503` (requires authenticated writes, rate-limit floods, or invalid mutations — reserved for **Prompt 3** on isolated local/staging backend). Note: `401` refresh rotation, `403`/`409`/`422`/`429`/`5xx` classification ARE unit-tested inside passing Jest suites (`auth-401-refresh.test.ts`, `phase5-sync-coordinator-and-security.test.ts`).
