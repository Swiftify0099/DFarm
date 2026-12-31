# DFarm Customer Mobile App — API & Backend Integration Report (Prompt 3)

## 1. Isolated Backend Integration Tests (`Express + supertest + pg-mem`)

| Suite (`services/backend/tests/`) | Status | Pass | Fail | Key Integrations Verified |
|---|---|---:|---:|---|
| `phase5-offline-outbox-idempotency.test.mjs` | **`PASS`** | **5** | 0 | `POST /sync/outbox/batch` CREATE idempotency, `409` stale version, `422` secret/aggregate reject, actor/center/device spoofing block, `503` DB fail-closed |
| `offline-sync-provisional-rfid-ledger.test.mjs` | **`PASS`** | **4** | 0 | Provisional collection, RFID, and ledger backend sync rules |
| `unified-auth-and-device-security.test.mjs` | **`PASS`** | **7** | 0 | Unified OTP, `PRIMARY`+`SECONDARY` 2-device limit, 3rd device `409`, revoke invalidation, recovery |
| `milk-buyer-identity-and-auth.test.mjs` | **`PASS`** | **6** | 0 | `MILK_BUYER` auth, memberships, isolation from Farmer/Biometrics |
| `prompt2-shop-config-and-buyer-registration.test.mjs` | **`PASS`** | **4** | 0 | `hasOwnShop` dairy config & buyer registration rules |
| `prompt3-stores-and-catalog.test.mjs` | **`PASS`** | **3** | 0 | Dairy Store (`hasOwnShop`) vs Central Store catalog isolation |
| `prompt4-buyer-catalog-and-addresses.test.mjs` | **`PASS`** | **3** | 0 | Buyer catalog home/search/milk + delivery addresses CRUD |
| `account-deletion-compliance.test.mjs` | **`PASS`** | **9** | 0 | Public deletion OTP/idempotency, 30-day SLA, multi-dairy concurrency, RLS immutability (`075`) |
| `prompt5-orders-payments-subscriptions.test.mjs` | **`PASS`** | **3** | 0 | Buyer orders, split checkout (`DAIRY`+`DFARM_STORE`), COD-only subscriptions, webhook replay guard |
| `d4-offline-outbox-sync.test.mjs` | **`TIMEOUT_90S`** | — | — | Exceeded 90s per-suite guard — investigate in Prompt 5 |

*(Final subtotal across all 9 completed suites: **44 assertions PASS, 0 FAIL** on real Express + `pg-mem` — zero live database touched! Note: PowerShell `Start-Process` printed `FAIL()` only because `$p.ExitCode` evaluated to `$null` with `-RedirectStandardOutput`.)*

## 2. Live Production Read-Only Probes (`https://dfarm-backend.onrender.com`)
- **Prompt 2 Batch (26 probes)**: `3 × HTTP 0` cold-start timeouts (>25s), `8 × HTTP 200`, `13 × HTTP 401 UNAUTHORIZED`, `1 × HTTP 400 MISSING_TOKEN`, `1 × HTTP 404` (envelope inconsistency `BUG-P2-006`).
- **Prompt 3 Gorilla Burst (12 probes)**: **`12 × HTTP 429`** (`410–2,826 ms`) — confirms global `/api/v1` rate limiter actively shields backend! Live probes stopped immediately after observing `429`.

## 3. Integration Risks
1. Render cold-start latency (>25s) exceeds `SyncCoordinator` `15s` timeout (`BUG-P2-002`).
2. `GET /api/v1/identity/face/readiness` returns `401` unauthenticated (`BUG-P2-027`).
3. `biometricUpdateIdempotencyStore` & `registrationIdempotencyStore` are process-memory only.
4. `modules/notifications/routes/*` and `modules/rfid/rfid.routes.ts` are unmounted.
5. `AccountDeletionService` ignores `customer_buyer_memberships` (`BUG-P2-020`).
6. Dual `/api/v1/auth` mount (`app.ts:107` & `111`).
