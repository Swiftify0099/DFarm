# DFarm Customer Mobile App — Authentication & Role Isolation Test Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Safety**: Zero live OTP requests, zero brute-force attempts, zero JWTs/OTPs logged.

## 1. Executed Tests & Live Read-Only Probes

| Test | Scope | Result | Evidence |
|---|---|---|---|
| `unified-auth-and-devices.test.ts` | Unified OTP contract, device persistence, EN/MR/KN | **PASS (6/6)** | `evidence/prompt2/jest-results.json` |
| `auth-401-refresh.test.ts` | Single-flight 401 refresh & session integrity | **PASS (2/2)** | `evidence/prompt2/jest-results.json` |
| `phase4-2-1-actor-isolation.test.tsx` | Farmer vs Staff actor isolation | **PASS (7/7)** | `evidence/prompt2/jest-results.json` |
| `phase4-2-1-1-registration-identity.test.tsx` | Registration identity consistency | **PASS (2/2)** | `evidence/prompt2/jest-results.json` |
| `phase4-4-1-center-scope-isolation.test.tsx` | Center scope & role home API isolation | **PASS (6/6)** | `evidence/prompt2/jest-results.json` |
| `milk-buyer-identity-and-routing.test.ts` | `MILK_BUYER` route guard & permissions | **PASS (5/5)** | `evidence/prompt2/jest-results.json` |
| `normalizers-and-auth.test.ts` | Auth/membership error normalization | **PASS (3/3)** | `evidence/prompt2/jest-results.json` |
| `phase7-web-storage-security.test.ts` | Web encrypted storage isolation | **PASS (1/1)** | `evidence/prompt2/jest-results.json` |
| `phase4-2-shell-and-permissions.test.tsx` | Unified shell & permission routing | **`FAIL` (compile)** | `BUG-P2-001` (`DairyStoreMobileView.tsx:15`) |
| Live unauth probes (13 protected endpoints) | `/customers/me`, `/buyer/me`, `/buyer/catalog/home`, `/buyer/catalog/milk`, `/auth/unified/devices`, `/auth/unified/contexts`, `/collections/history`, `/bills`, `/dashboard/metrics`, `/sync/outbox/status`, `/identity/face/readiness`, `/dairy-store/access`, `/notifications` | **PASS (13/13 returned `401 UNAUTHORIZED`)** | `evidence/prompt2/live-api-readonly-observations.json` |

## 2. Fresh Milk vs `hasOwnShop` Business Rule Verification (Prompt Section 11)
- **Verified in source + unit test**:
  - `BuyerCatalogService.ts:54,125,297,347`: `DAIRY_STORE` items require `has_own_shop === true`, whereas `listDairyMilkItems()` runs unconditionally.
  - `(buyer)/index.tsx:342` & `(buyer)/explore.tsx:317`: Fresh Dairy Milk ALWAYS renders regardless of `hasOwnShop`.
  - `DairyStoreMobileView.tsx:369`: Explicitly informs staff `"Milk sales continue normally."` when `hasOwnShop = NO`.
  - Unit tests `buyer-ui-rules-and-helpers.test.ts` (5/5) & `dairy-store-mobile.test.ts` (3/3) **PASSED**.
- **Live dual-dairy runtime check (`hasOwnShop=true` vs `false`)**: **`BLOCKED`** (requires 2 synthetic buyer identities in Prompt 3).

## 3. Auth & Device Defects Recorded
- **`BUG-P2-013` (`HIGH`)**: `device-recovery.tsx:100-104` missing `MILK_BUYER` → `/(buyer)` redirect when `selectable.length === 1`.
- **`BUG-P2-014` (`HIGH`)**: `pending-approval.tsx:68` drops `dairyId`/`dairyName`/`mobileNumber` on rejected re-apply.
- **`BUG-P2-020` (`HIGH`)**: `AccountDeletionService.ts:1288-1318` ignores `customer_buyer_memberships` when revoking devices.
- **`BUG-P2-027` (`HIGH`, `SUSPECTED`)**: Live `/api/v1/identity/face/readiness` returns `401`, not handled by client fallback (`404`/`403 UNMAPPED_IDENTITY`).
- **Legacy gap**: `POST /api/v1/auth/customer/verify-otp` skips personal device binding; `/api/v1/auth` dual-mounted.
- **Not executed (blocked for safety)**: Real OTP delivery, expired/wrong OTP lockout, 3rd device `409`, `SECONDARY` revocation, logout/session expiry on Android — queued for Prompt 3/4 with isolated synthetic identities.
