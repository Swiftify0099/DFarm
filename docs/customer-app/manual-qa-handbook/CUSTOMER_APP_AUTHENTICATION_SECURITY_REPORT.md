# DFarm Customer Mobile App — Authentication Security Report (Prompt 4)

> **Scope**: `apps/dfarm-customer-app` + `services/backend/src/presentation/routes/{auth,unified-auth}.routes.ts`, `modules/auth/auth.routes.ts`, `UnifiedAccountResolutionService.ts`, `AccountAuthorityService.ts`.

| Control | Status | Evidence |
|---|---|---|
| Platform Admin exclusion (`SUPER_ADMIN`/`PLATFORM_OPERATOR`) | **`SECURITY TEST VERIFIED`** (`pg-mem`) | `UnifiedAccountResolutionService.ts:164-167`, `be-unified-auth` 7/7 PASS, `phase4-2-1-actor-isolation` 7/7 PASS |
| Unauthenticated API rejection | **`API VERIFIED` (live)** | 13/13 protected live endpoints returned `HTTP 401 UNAUTHORIZED` (`global-401-auth-regression` 7/7 `pg-mem` PASS) |
| Fail-closed DB error handling (`503 AUTH_DB_UNAVAILABLE`) | **`SOURCE VERIFIED`** | `AccountAuthorityService.ts:59-69` |
| Unified OTP binds personal mobile device (`global_mobile_app_devices`) | **`SECURITY TEST VERIFIED`** (`pg-mem`) | `unified-auth-and-device-security.test.mjs` 7/7 PASS |
| **Legacy `/api/v1/auth/customer/verify-otp` device binding** | **`FAIL` (`SEC-001`, `HIGH`)** | Issues JWTs **without** `mobileDeviceId` binding — bypasses personal 2-device cap! |
| **Dual `/api/v1/auth` mount** | **`FAIL` (`SEC-001`, `HIGH`)** | `app.ts:107` & `app.ts:111` layer two separate auth routers (`presentation/routes/auth.routes.ts` + `modules/auth/auth.routes.ts`) |
| **Primary Device Recovery routing for `MILK_BUYER`** | **`FAIL` (`SEC-013`, `MEDIUM`)** | `device-recovery.tsx:100-104` routes single-context buyer to `/(main)` instead of `/(buyer)` |
| **Global `/api/v1` Rate Limiter** | **`API VERIFIED` (live)** | 12/12 rapid Gorilla probes returned `HTTP 429` |
| **Live OTP brute-force / wrong-OTP UI flow** | **`BLOCKED`** | Safety: never send uncontrolled OTPs or brute-force real accounts |
| **Account enumeration on public account deletion** | **`SECURITY TEST VERIFIED`** (`pg-mem`) | `account-deletion-compliance.test.mjs` 9/9 PASS (prevents enumeration) |

**Result**: Core unified auth is strong and verified fail-closed, **but `SEC-001` (legacy OTP skipping device binding + dual `/api/v1/auth` mount) requires Prompt 5 remediation.**
