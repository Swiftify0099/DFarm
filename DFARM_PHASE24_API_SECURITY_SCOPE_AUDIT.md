# DFARM – PHASE 24: API SECURITY, TENANT ISOLATION & CACHE SCOPE AUDIT

**Rule:** Performance optimizations MUST NEVER bypass authentication, authorization, dairy scope, center scope, customer scope, Super Admin scope, RLS, audit logging, or idempotency.  
**Secrets Rule:** Zero API keys, tokens, passwords, phone numbers, cookies, or credential values are reproduced in this report.

---

## 1. Cache-Key & Logout Isolation Matrix Across All 4 Apps

| App | Tenant/Center/User in Keys? | Cleared on Logout / 401 Expiry? | Gap / Finding | Bug ID |
| --- | --- | --- | --- | --- |
| **Super Admin** | N/A (control plane, operator-scoped) | **NO — 0 calls to `queryClient.clear()`!** | Operator B signing in on the same tab sees Operator A's cached org/admin/audit/DB rows for up to 5m (`gcTime`) | **`P24-SUPER-001` (P1)** |
| **Collection App** | **NO** — 3/4 RQ keys miss `dairyId`/`centerId`/`userId` (4th misses `userId`); IDB `dairy_debit_cards_cache` lacks `dairyId`; queue getters & `resumeAuthPausedTransactions` ignore `dairyId`; `getDairyMilkSalesQueue` ignores `centerId`; `face_templates`/`pending_registrations` leak `centerId: null` | **NO — 0 calls to `queryClient.clear()`!** (Only `clearTenantMemoryState()` clears RAM) | Cross-dairy IDB collisions & queue leakage on shared kiosks; cross-operator RQ leak in same tab session | **`P24-COL-005` (P1)** |
| **Dairy Admin** | **~55+ RQ keys omit `dairyId`** (and `centerId`/`userId` on staff/support keys) | **YES** (`queryClient.clear()`), **but** `logout()` `await`s timeout-less `fetch('/auth/logout')` BEFORE clearing! | Hung network leaves cached tenant data on screen; mid-session center/role reassignment serves stale org-wide cached rows | **`P24-DAIRY-003` (P1)**, **`P24-DAIRY-009` (P2)** |
| **Customer App** | **10 RQ keys omit `customerId`/`dairyId`** (`buyerNotifications`, `buyerCheckoutQuote`, `buyerProductDetail`, `farmer-support-tickets`, `farmer-support-ticket`, `customer-support-tickets`, `memberships`, `registration-status`, `auth/unified/contexts`, `auth/unified/devices`) | **Partial** — `clearSensitiveBusinessQueries` **exempts `['auth', ...]`**; logout never clears Zustand buyer/realtime stores or `localStorage` cart/pending-checkout keys | Cross-account residue on `['auth','unified','contexts'|'devices']` and browser `localStorage` keys | **`P24-CUST-013` (P2)** |

---

## 2. Backend Authorization, Tenant, Center & RLS Audit

- **Positive verified controls:**
  - Server verifies DB identity, membership, and permissions on **every** authenticated request (no endpoint trusts client caching for auth).
  - Uncommitted Phase 23.5 fix in `buyer-catalog.routes.ts:84-94` correctly compares `req.body.globalCustomerId` against `req.user?.globalCustomerId` (case-insensitive) instead of `req.user?.userId`, rejecting forged IDs with `403 FORGED_OWNER_REJECTED`.
  - Signed image URLs (`/dairy-store/images/:productId`, `/platform/central-store/images/:productId`, `/category-images/:categoryId`) bind scope/productId/orgId/keyHash/TTL via HMAC.
  - SSE streams use short-lived purpose-specific tickets on web (never long-lived JWT in URL query string).
  - `payments/batches/:batchId/download` uses ephemeral download token + `Cache-Control: no-store`.
- **Concrete Backend Security & Scope Findings:**
  1. **Center-scope discrepancy on `dashboard.routes.ts:331-345` (`P24-BE-008`):** `payment_batches` and `customer_payouts` counts filter by `organization_id` only — omitting `center_id` for center-scoped staff (unlike `monthly_bills`, `milk_collections`, `retail_milk_sales`, `bulk_milk_dispatches`).
  2. **Webhook HMAC over `JSON.stringify(req.body)` (`P24-SEC-001`):** `buyer-payment-webhook.routes.ts:19` ignores `req.rawBody` and re-serializes `req.body`, making signature verification brittle to whitespace/key ordering (unlike `whatsapp-webhook.controller.ts:32`).
  3. **Missing `Cache-Control: no-store, private` (`P24-BE-011`):** Absent on sensitive PII/financial JSON routes (`ledger.routes.ts`, `reports.routes.ts`, `dashboard.routes.ts`, `buyer-catalog.routes.ts`, `buyer-orders.routes.ts`, `buyer-profile.routes.ts`, and non-SSE `customers.routes.ts`).
  4. **RLS context on `wrapPgPool.query()` (`P24-BE-005`):** `TenantDatabaseManager.wrapPgPool.withTransaction()` calls `set_config('app.current_organization_id', $1, true)`, whereas `wrapPgPool.query()` does **not** — direct queries depend on non-enforcing role bypass or fail closed.
  5. **Missing stricter rate limiter on `staff.routes.ts:775,817,859` (`P24-SEC-001`):** Public staff invitation OTP/activation endpoints lack the dedicated stricter limiter used by `dairies.routes.ts`.
  6. **Rate limiter is in-memory only (`P24-BE-012`):** Global `/api/v1` and per-router limiters reset per instance and aren't shared across horizontal replicas. Also `TELEMETRY_READ_PATH_REGEX` skips the global limiter based on unverified `Authorization: Bearer` length ≥ 16 (mitigated by `authenticatedTelemetryRateLimiter` downstream).
  7. **Dev CORS (`P24-BE-015`):** `cors.ts:55-57` permits all origins when `NODE_ENV !== 'production'`.
  8. **Token refresh `organizationId` claim gap (`P24-COL-008`):** Collection App `refreshAccessTokenOnce` (`client.ts:228`) verifies `deviceId` matches, NOT `organizationId`.
  9. **Missing `PUBLIC_CUSTOMER_AUTH_ENDPOINTS` entry (`P24-CUST-014`):** Customer App omits `/auth/unified/context/select`.

---

## 3. Client-Side Secret, Biometric & Key Hygiene Findings

1. **Plaintext 128-D `faceEmbedding` at rest (`P24-COL-005`):** Collection App `HardwareContext.tsx:2270` writes raw biometric float arrays to IndexedDB `pending_customer_registrations` (unlike `face_templates_encrypted`, which uses AES-GCM-256).
2. **Plaintext tokens in `localStorage` (`P24-SEC-001`):** Collection App stores operator JWT, `refreshToken`, and raw `dfarm_station_token` in `localStorage` (`client.ts:47-51`, `device-crypto.ts:5-8`), whereas Dairy Admin & Customer App Web encrypt session storage via non-extractable WebCrypto AES-GCM-256 keys.
3. **Shared / unrestricted Google Maps key & cleartext cache file (`P24-SEC-001`):** Per Phase 23.5 findings (`DFARM_PHASE23_5_MAP_PROVIDER_AND_ANDROID_CONFIG.md`), `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` is currently shared with `VITE_GOOGLE_MAPS_API_KEY` without HTTP referrer restrictions, and `BuyerAddressMap.native.tsx:129-145` writes the key into `Paths.cache/dfarm-buyer-address-map.html`. *(Use separate restricted Android SDK / Web referrer keys before production release.)*
4. **Super Admin test purge helper in prod bundle (`P24-SUPER-009`):** `DELETE /dairies/purge/phone/:phone` (`client.ts:1385`) ships in the prod bundle (UI gated behind `MODE === 'test'`).
5. **Super Admin missing route-level `requiredPermission` props (`P24-SUPER-009`):** `App.tsx:174` passes none to `ProtectedRoute`; `CentralStoreProductsPage`/`CentralOrdersPage` inline checks omit `'platform:admin'` fallback.
6. **Weak `Date.now()` idempotency keys (`P24-DAIRY-005`):** Dairy Admin generates idempotency keys inside `mutationFn` in 5 modules (`AdvancesManagement`, `CashBankBook`, `AnnualBonusManagement`, `MilkSalesAndDispatch`, `MilkTankInventoryTab`), breaking retry idempotency.
7. **Unencoded URL path parameters (`P24-DAIRY-012`):** `apps/dfarm-dairy-admin/src/api/index.ts:2651-2730,3014` omit `encodeURIComponent`.
8. **Env hygiene note:** Root `.env` contains a duplicate `VITE_API_BASE_URL` definition (first `/api/v1`, then production Render URL). No `.env` values are disclosed here.
