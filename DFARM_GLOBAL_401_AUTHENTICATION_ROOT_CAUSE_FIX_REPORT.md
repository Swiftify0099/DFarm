# DFARM — Critical Global 401 Unauthorized Root Cause & Fix Report

**Date:** 2026-12-06  
**Branch:** `fix/deep-audit-problems-1-to-4`  
**HEAD:** `16447a1d90dd2dbb43666b0917f6ba1ce8060715` (matches `origin/main`)  
**Scope:** Backend Authentication (`services/backend`) + All 4 Frontend Clients (`dfarm-dairy-admin`, `dfarm-super-admin`, `dfarm-collection-app`, `dfarm-customer-app`)

---

## A. Executive Summary & Confirmed Root Causes

Every protected route in `services/backend` properly accepts valid HMAC-SHA256 JWTs signed with the active backend `JWT_SECRET` (verified across all 28 backend routes in isolated `pg-mem` integration tests). The global `401 Unauthorized` failure experienced by users was **not** caused by a dead backend, disabled auth, or broken JWT cryptography — it was caused by **token/secret divergence across environments combined with non-recovering or racy client session handling**:

1. **Multi-Environment `JWT_SECRET` Divergence & Proxy Mismatch (Primary Global 401 Driver)**
   - Three distinct `JWT_SECRET` values exist across environments:
     - Repo root `.env`: `len:55, sha256_8:A064B502` (also omits `TENANT_DB_ENCRYPTION_KEY` and `OFFLINE_LEASE_SIGNING_KEY`).
     - `services/backend/.env`: `len:64, sha256_8:74A445B1`.
     - Render (`render.yaml`): configured with `JWT_SECRET: generateValue: true` (distinct deployed secret).
   - `services/backend/src/config/env.ts` (`autoLoadDotEnv()`) loads the first `.env` found relative to `process.cwd()`, so launching the backend from repo root vs `services/backend` silently switches the active signing/verification key.
   - `apps/dfarm-dairy-admin/vite.config.ts` (pre-existing local working tree modification) and `.env.local` in `dfarm-dairy-admin` (`:5174`) / `dfarm-collection-app` (`:5175`) proxy `/api` to `https://dfarm-backend.onrender.com/` while no local backend runs on `:4000`. Any token previously issued by a local backend (`sha256_8:A064B502` or `sha256_8:74A445B1`)—or a stale Render session after a blueprint/secret change—is immediately rejected with `401` by Render.
2. **Backend Runtime Secret Resolution & Reverse-Proxy Rate-Limit Distortion**
   - `HmacJwtTokenService` and `SseTicketService` resolved `process.env['JWT_SECRET']` only at module construction/import time instead of dynamically via `getSecret()` like `src/jwt.ts`, creating subtle split-brain verification if environment loading occurred later and causing import-order fragility.
   - `services/backend/src/app.ts` lacked `app.set('trust proxy', 1)` behind Render's reverse proxy, causing client IP attribution to collapse onto proxy headers and triggering premature `429 RATE_LIMIT_EXCEEDED` responses (observed on `/api/v1/dashboard/summary`).
3. **Frontend Stale-Session Trap, Missing/Incomplete Refresh, and Single-Use Rotation Races**
   - **Dairy Admin (`dfarm-dairy-admin`):** Never persisted `refreshToken`, had no `401` refresh/retry flow, swallowed `401` in `api.auth.getMe()` without clearing `localStorage`, and built absolute SSE URLs incorrectly when `API_BASE_URL` was relative (`/api/v1`). Stale tokens remained in `localStorage` indefinitely, keeping the dashboard mounted while every API call returned `401`.
   - **Super Admin (`dfarm-super-admin`):** Validated reload sessions purely via client-side `expiresAt` timestamp without calling `/auth/admin/me` and lacked a refresh/retry or `401` auto-logout handler across `safeFetch` and tenant DB endpoints, leaving invalid tokens active in `dfarm_super_admin_session`.
   - **Collection App (`dfarm-collection-app`):** Left stale tokens in `localStorage` and `AuthContext` authenticated even after `/auth/refresh-token` returned `401`/`403`, excluded `/auth/server-time` from refresh retry via `startsWith('/auth/')`, and skipped refresh retry on `ratesApi.syncRateCharts()`.
   - **Customer App (`dfarm-customer-app`):** Lacked a single-flight mutex around `/auth/refresh-token`. Concurrent `401` responses on dashboard load raced against backend `TokenRevocationService.tryConsumeSingleUseToken()` (atomic single-use refresh rotation), so the first request rotated the token while concurrent sibling requests failed with `401 TOKEN_REVOKED` and executed `secureStorage.clearSession()` — wiping the newly issued session and bouncing users into global `401`s. Guest tokens (`tokenType: 'access'`) were also mistakenly sent as `refreshToken`.

---

## B. Redacted Evidence Ledger

### 1. Environment & Secret Consistency (No Secret Values Exposed)

| Location | `JWT_SECRET` Presence | Redacted Fingerprint (`sha256_8`) | Length | Notes |
| --- | --- | --- | --- | --- |
| Root `.env` | Present | `A064B502` | 55 | Missing `TENANT_DB_ENCRYPTION_KEY`, `OFFLINE_LEASE_SIGNING_KEY` |
| `services/backend/.env` | Present | `74A445B1` | 64 | Loaded only when CWD is `services/backend` |
| `render.yaml` | `generateValue: true` | *(Render-managed, unverified)* | N/A | Generates an isolated Render secret unless pinned in Render dashboard |

### 2. Live Render Backend Read-Only HTTP Probes (`https://dfarm-backend.onrender.com`)

| Endpoint | Method | Status | Redacted Body / Observation | Auth Stage |
| --- | --- | --- | --- | --- |
| `/health/live` | `GET` | `200` | `UP` | Public health check |
| `/health/ready` | `GET` | `200` | `READY` (`PHYSICAL_POSTGRES`, `controlPlane: CONNECTED`) | Public readiness check |
| `/api/v1/auth/admin/me` | `GET` | `401` | `Invalid token header encoding` (synthetic invalid bearer test) | `authenticate` JWT verification |
| `/api/v1/billing/periods` | `GET` | `401` | `INVALID_TOKEN` (unauthenticated/invalid bearer test) | `authenticate` JWT verification |
| `/api/v1/super-admin/dashboard/metrics` | `GET` | `401` | `Authentication token required for Super Admin endpoints` | `authenticate` missing bearer |
| `/api/v1/dashboard/summary` | `GET` | `429` | `RATE_LIMIT_EXCEEDED` | Rate limiter (proxy IP aggregation before `trust proxy`) |

### 3. Read-Only Control Plane Database State (Supabase `BEGIN READ ONLY ... ROLLBACK`)

| Control-Plane Table | Observed State |
| --- | --- |
| `schema_migrations` | `46` migrations applied (`max_ver: "053"`) |
| `organizations` | `3` `ACTIVE` |
| `dairy_database_mappings` | `3` `ACTIVE` |
| `users` | `3` rows (`1 INACTIVE PRIMARY_DAIRY_ADMIN`, `1 ACTIVE PRIMARY_DAIRY_ADMIN`, `1 ACTIVE SUPER_ADMIN`) |
| `user_center_assignments` | `1` row |
| `customer_dairy_memberships` | `3` `APPROVED` |
| `global_customer_identities` | `3/3` verified |
| `revoked_tokens` | `3` active rows (`REFRESH_ROTATED` — proves single-use rotation has been active in production) |

### 4. Backend Route Classification & `pg-mem` Authenticated Probe

All **28 routes** probed in isolated `pg-mem` with valid tokens signed by the matching backend `JWT_SECRET` succeeded (`200`, or `400` on `/rates/sync` when optional `scope` was omitted), confirming middleware ordering and claim verification across both `src/presentation/middleware/authenticate.ts` and `src/middleware/authenticate.ts`:

- **Public / Health:** `/health/live`, `/health/ready`, `/auth/health`
- **Login / Registration / Device Handshake:** `/auth/request-otp`, `/auth/verify-otp`, `/auth/admin/otp/request`, `/auth/admin/otp/verify`, `/auth/operator/otp/request`, `/auth/operator/otp/verify`, `/auth/customer/request-otp`, `/auth/customer/verify-otp`, `/auth/device/challenge`
- **Token Lifecycle (Exempt from Access-Token `authenticate`, Validated Internally):** `/auth/refresh-token`, `/auth/logout`
- **Protected Routes (Require `Authorization: Bearer <access-token>` + DB/Role/Tenant Checks):** `/auth/admin/me`, `/auth/server-time`, `/api/v1/dashboard/*`, `/api/v1/billing/*`, `/api/v1/super-admin/*`, `/api/v1/collections/*`, `/api/v1/customers/*`, `/api/v1/rate-charts/*`, `/api/v1/feed/*`, `/api/v1/reports/*`, SSE event streams (`/events/*`, `/realtime/*`)

### 5. Git & Working Tree Inventory

- Pre-existing user modifications preserved untouched:
  - `apps/dfarm-dairy-admin/vite.config.ts` (proxies `/api` to `https://dfarm-backend.onrender.com/`)
  - `DFARM_GITLEAKS_SECURITY_ROOT_CAUSE_AUDIT.md` (untracked)
  - Uncommitted Problem 1–4 working-tree changes in `packages/shared-types/src/pricing.ts`, `packages/database/src/catalog.ts`, `supabase/migrations/060_payment_bill_allocations_and_bank_export_statuses.sql`, `apps/dfarm-collection-app/src/{components,context/HardwareContext.tsx,pages/sessions/SessionManagement.tsx}`, `apps/dfarm-dairy-admin/src/pages/{feed/FeedInventory.tsx,rate-charts/RateChartManagement.tsx}`, and backend domain/route files including `services/backend/src/presentation/routes/rate-charts.routes.ts`.

---

## C. Backend Authentication, Middleware & Tenant Isolation Audit

### Findings & Fixes Applied in `services/backend`

1. **[`services/backend/src/infrastructure/security/HmacJwtTokenService.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/security/HmacJwtTokenService.ts)**
   - **Finding:** Cached `process.env['JWT_SECRET']` in the constructor at module load time instead of reading dynamically like `src/jwt.ts`.
   - **Fix:** Switched to dynamic `getSecret()` resolving `this.explicitSecret || process.env['JWT_SECRET'] || config.JWT_SECRET` with production entropy enforcement (never falling back to an insecure hardcoded secret).
2. **[`services/backend/src/infrastructure/security/SseTicketService.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/infrastructure/security/SseTicketService.ts)**
   - **Finding:** Also cached its signing secret eagerly instead of matching `HmacJwtTokenService` and `src/jwt.ts`.
   - **Fix:** Aligned with dynamic `getSecret()` resolution so SSE ticket issuance and verification always use the active runtime secret.
3. **[`services/backend/src/app.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/services/backend/src/app.ts)**
   - **Finding:** Missing `trust proxy` configuration caused Express behind Render/Cloudflare proxies to misidentify client IPs under `express-rate-limit` and audit logs.
   - **Fix:** Added `app.set('trust proxy', 1)` inside `createApp()`.
4. **Verified Unchanged Protections (`AccountAuthorityService`, `TokenRevocationService`, Route Middleware):**
   - `AccountAuthorityService` validates live DB account status (`ACTIVE` vs `INACTIVE`), role, and `organizationId` / `dairyId` ownership on protected requests.
   - `TokenRevocationService.tryConsumeSingleUseToken()` enforces atomic single-use refresh token consumption (`REFRESH_ROTATED` / revocation) so replay attacks fail with `401`.
   - Cross-dairy / insufficient-role requests continue to return `403 Forbidden`, cleanly separated from `401 Unauthorized`.

---

## D. Frontend Token Handling & Session Recovery Fixes

### 1. Dairy Admin (`apps/dfarm-dairy-admin`)
- [`apps/dfarm-dairy-admin/src/api/client.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/client.ts), [`index.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/api/index.ts), [`context/AuthContext.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/context/AuthContext.tsx), [`hooks/useDairyAdminRealtimeEvents.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/hooks/useDairyAdminRealtimeEvents.ts)
- Persists `REFRESH_TOKEN` alongside access token in storage.
- Added single-flight `refreshDairyAdminAccessToken()` and `authorizedFetch()` automatic `401` retry with updated `Authorization: Bearer <token>`.
- Clears local session and dispatches `DAIRY_ADMIN_AUTH_EXPIRED_EVENT` on unrecoverable `401`/`403` (including inside `api.auth.getMe()` on reload) so users return cleanly to Login instead of firing endless rejected requests.
- Calls `/auth/logout` for backend token revocation on sign-out and fixes relative base URL resolution in `useDairyAdminRealtimeEvents.ts` via `new URL(..., originBase)`.

### 2. Super Admin (`apps/dfarm-super-admin`)
- [`apps/dfarm-super-admin/src/types/auth.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/types/auth.ts), [`api/client.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/api/client.ts), [`context/AuthContext.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/context/AuthContext.tsx), [`hooks/useSuperAdminRealtimeEvents.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/hooks/useSuperAdminRealtimeEvents.ts)
- Added `refreshToken` on `SuperAdminSession` and single-flight `refreshSuperAdminAccessToken()`.
- Routed API calls (including Section 18 tenant database management endpoints) through `authorizedSafeFetch()` with automatic one-shot retry after refresh.
- `getActiveSession()` now validates persisted sessions against `/auth/admin/me` instead of trusting client-side `expiresAt` alone, and `SUPER_ADMIN_AUTH_EXPIRED_EVENT` synchronizes `AuthContext` logout on failed refresh.
- Fixed relative base URL construction in `useSuperAdminRealtimeEvents.ts`.

### 3. Collection App (`apps/dfarm-collection-app`)
- [`apps/dfarm-collection-app/src/api/client.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/api/client.ts), [`context/AuthContext.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/context/AuthContext.tsx)
- Updated `refreshAccessTokenOnce()` to distinguish explicit auth rejection (`401`/`403` -> clear session + emit `COLLECTION_AUTH_EXPIRED_EVENT`) from offline/network errors (preserves local station session for offline kiosk collection).
- Switched auth-skip list to explicit `PUBLIC_COLLECTION_AUTH_ENDPOINTS`, restoring token refresh & retry on protected `/auth/server-time` requests.
- Routed `ratesApi.syncRateCharts()` through `401` refresh recovery and wired best-effort `/auth/logout` revocation on sign-out.

### 4. Customer App (`apps/dfarm-customer-app`)
- [`apps/dfarm-customer-app/src/services/api-client.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/services/api-client.ts), [`features/auth/useAuth.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/auth/useAuth.ts), [`features/realtime/useCustomerRealtimeSync.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/realtime/useCustomerRealtimeSync.ts)
- Added single-flight `refreshPromise` mutex in `ApiClientService` so concurrent `401` requests share one `/auth/refresh-token` call instead of racing `tryConsumeSingleUseToken`.
- Guarded against sending public `/auth/*` failures or guest `access` tokens (`tokenType !== 'refresh'` or `refreshToken === accessToken`) to `/auth/refresh-token`.
- Preserved `authStatus` (`PENDING_APPROVAL`, `APPROVED`, etc.) across refreshed session writes and subscribed `useAuth` to `subscribeCustomerAuthExpired`.
- Fixed relative base URL resolution in `useCustomerRealtimeSync.ts`.

---

## E. Regression Test & Workspace Build Verification

All checks below reflect actual observed runs after final edits:

| Workspace | Suite / Command | Result | Exact Observed Counts / Notes |
| --- | --- | --- | --- |
| `services/backend` | `node --test services/backend/tests/global-401-auth-regression.test.mjs` | **PASS** | `7/7` passed (`exit 0`) — covers public routes, admin OTP login, missing/malformed/bad-sig/expired/invalid-refresh `401`s, cross-tenant/role `403`s, concurrent single-use refresh race, and dynamic secret alignment |
| `services/backend` | `node --test services/backend/tests/feed-accounting-lifecycle.test.mjs` | **PASS** | `5/5` passed (`exit 0`) |
| `services/backend` | `node --test services/backend/tests/offline-sync-provisional-rfid-ledger.test.mjs` | **PASS** | `4/4` passed (`exit 0`) |
| `services/backend` | `node --test services/backend/tests/audit-problems-1-to-4.test.mjs` | **STALLED** | Subtests `1–2` passed; stalled after subtest 2 (`>3m47s`, cancelled; pre-existing Problem 1–4 uncommitted edits not modified per scope guard) |
| `services/backend` | `npx tsc -p services/backend/tsconfig.json` | **EXIT 2** | Only pre-existing error: `src/presentation/routes/rate-charts.routes.ts(1071,11): error TS18047: 'updatedCells' is possibly 'null'` (`dist/*.js` emitted) |
| `apps/dfarm-dairy-admin` | `npx vitest run` | **PASS** | `5/5` files, `14/14` tests passed (includes [`auth-401-recovery.test.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-dairy-admin/src/test/auth-401-recovery.test.tsx)) |
| `apps/dfarm-dairy-admin` | `npm run build --workspace=apps/dfarm-dairy-admin` | **PASS** | `tsc -b && vite build` exited `0` |
| `apps/dfarm-super-admin` | `npx vitest run` | **PASS** | `1/1` file, `2/2` tests passed ([`auth-401-recovery.test.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-super-admin/src/test/auth-401-recovery.test.tsx)) |
| `apps/dfarm-super-admin` | `npm run build --workspace=apps/dfarm-super-admin` | **PASS** | `tsc -b && vite build` exited `0` |
| `apps/dfarm-collection-app` | `npx vitest run` | **PASS** | `6/6` files, `19/19` tests passed (includes [`auth-401-recovery.test.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-collection-app/src/test/auth-401-recovery.test.tsx)) |
| `apps/dfarm-collection-app` | `npx tsc --noEmit -p apps/dfarm-collection-app/tsconfig.json` | **PASS** | Exited `0` |
| `apps/dfarm-customer-app` | `npx jest` | **PASS** | `2/2` suites, `5/5` tests passed (includes [`auth-401-refresh.test.ts`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/auth-401-refresh.test.ts)) |
| `apps/dfarm-customer-app` | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS** | `tsc --noEmit` exited `0` |

---

## F. Required Owner Actions & Session-Impact Plan (Render Not Auto-Deployed)

No secrets were modified, no Git branches were altered/pushed, and nothing was auto-deployed. Before deploying or testing locally against Render:

1. **Verify Render Environment Variable `JWT_SECRET` (Without Changing It Unnecessarily):**
   - `render.yaml` specifies `JWT_SECRET: generateValue: true`. Because Render environment variables were not directly accessible from this workspace, confirm in the Render Dashboard that `dfarm-backend` already has a stable `JWT_SECRET` set and was not regenerated on a recent Blueprint sync.
   - **Session Impact:** If `JWT_SECRET` on Render must ever be rotated or aligned with a fixed value, *every* currently logged-in access and refresh token across all 4 apps will immediately fail with `401`; coordinate a maintenance notice and let users re-authenticate cleanly (the frontend fixes above now auto-clear stale sessions on `401`).
2. **Unify Local Development Environment:**
   - Ensure root `.env` and `services/backend/.env` use the same local `JWT_SECRET` (and copy `TENANT_DB_ENCRYPTION_KEY` / `OFFLINE_LEASE_SIGNING_KEY` if launching from repo root) when running a local backend on `:4000`, so `process.cwd()` differences never split signing vs verification secrets.
   - Remember that `apps/dfarm-dairy-admin/vite.config.ts` and `.env.local` in `dfarm-dairy-admin` / `dfarm-collection-app` currently point to `https://dfarm-backend.onrender.com`; sessions created locally will return `401` against Render until signed in against Render (and vice versa).
3. **Deploy Backend `app.ts` (`trust proxy`), `HmacJwtTokenService`, `SseTicketService` & Updated Frontends:**
   - Once Problem 1–4's pre-existing `rate-charts.routes.ts(1071,11)` TS error (`updatedCells` null check) is resolved by its owner/branch work, rebuild and deploy backend + web/mobile clients cleanly.
