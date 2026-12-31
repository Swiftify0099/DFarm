# DFarm Dairy Admin — API Security Audit Report

**दस्तऐवज क्रमांक:** Prompt 4 Report 5 of 8 | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`

## 1. Static Route & Auth Middleware Audit (`48` Mounted Routers, `295` Backend Files)
- **Unauthenticated Route Scan:** Flagged 6 lines in `presentation/routes/*.routes.ts`:
  1. `buyer-payment-webhook.routes.ts:17` (`POST /`) — webhook endpoint (HMAC-SHA256 verified in `prompt5` test).
  2. `dairies.routes.ts:1108` (`GET /nearby`) — intentionally public discovery endpoint.
  3. `dairies.routes.ts:2708-2709` (`DELETE /admin/by-phone/:phone`, `/purge/phone/:phone`) — **guarded by `guardPurgeEndpoint` (`authenticate` + `authorizeRoles('SUPER_ADMIN')`)**; `SEC-API-01` verified Dairy Admin gets **`403`**.
  4. `publicDeletion.routes.ts:24` (`GET /policy`) — intentionally public DPDP policy endpoint.
  5. `unified-auth.routes.ts:290` (`POST /context/select`) — guarded by `proofToken` verification (`INVALID_TOKEN_TYPE` blocks operational reuse).
- **SQL Parameterization Scan (`sqlInterpHits = 29`):** Template interpolations inspected are internal SQL clause builders (`conditions.join(' AND ')`, `sets.join(', ')`, `statusPriorityOrder`), savepoint names (`spName`), or internal DB creation names (`dbName`). **`SEC-INJ-01`** harmless `' OR '1'='1` test returned `HTTP 200`, `leaked=false`.
- **Command Execution / `eval` Scan:** **0** `child_process` / `exec()` / `spawn()` / `eval()` / `new Function()` hits across `295` backend files (all regex `.exec()` hits are benign string parsing).
- **Stack Trace Leakage Scan:** **0** `err.stack` leaks returned in HTTP responses (`cleanErrorHandler` emits structured `{ success: false, code, error: { code, message } }`).

## 2. Security Headers, CORS & Body Limits
- **`SEC-HDR-01` (`PASS`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security: present`, `X-Powered-By: none` (`helmet()` active in `app.ts:26`).
- **CORS (`cors.ts`):** Production strips `localhost` and non-HTTPS origins and forbids `*` with credentials. **Hardening note (`DA-SEC-011`):** `if (!isProduction) return true;` should exclude `staging`.
- **Body Limit (`DA-SEC-009`):** Global `express.json({ limit: '16mb' })` applies to every endpoint — narrow to OCR/upload routes only.
- **Rate Limiting (`DA-SEC-008`):** Global `100 req/min` in-memory `express-rate-limit` (skips authenticated telemetry reads into `300/min` bucket). Multi-instance production should use shared Redis/PG store + stricter per-route limits on OCR/exports.
