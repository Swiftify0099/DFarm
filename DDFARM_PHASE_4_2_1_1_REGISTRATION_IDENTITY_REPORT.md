# DDFarm — Gate 4.2.1.1: Registration Identity Consistency Verification Report

**Date:** 2026-12-16  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform` (tracking `origin/feat/unified-dairy-operations-platform`)  
**HEAD:** `dd49abf3` (`feat: implement design tokens, vector assets, and staff shell for Phase 4.1 and 4.2`)  
**Scope:** End-to-end verification of new Farmer registration identity contract across Backend `/customers/register`, `useRegistration.register`, `secureStorage`, `useAuth.sessionQuery`, `resolveHydratedSessionIdentity`, `/(onboarding)/pending-approval`, and `/(main)` routing — plus fail-closed checks for corrupted/inconsistent identities.

---

## 1. Confirmed Backend Registration & Auth Identity Contract

1. **`POST /api/v1/customers/register` (`services/backend/src/presentation/routes/customers.routes.ts` & `services/backend/src/application/use-cases/customers/CustomerDirectoryUseCases.ts`)**
   - `RegisterCustomerUseCase.execute` creates/updates the tenant `Customer` record with `status: 'INACTIVE'` and `registrationStatus: 'PENDING_APPROVAL'`, and creates/updates the central `CustomerMembership` record with `membershipStatus: 'PENDING_APPROVAL'`.
   - For non-staff callers (`req.user?.actorType !== 'STAFF'`), `customers.routes.ts` (lines 1041–1093) mints fresh HMAC JWT tokens (`accessToken` + `refreshToken`) with claims:
     - `userId`: `data.id` (new tenant customer UUID)
     - `organizationId`: `targetOrgId`
     - `centerId`: `data.centerId || centerId`
     - `globalCustomerId`: `data.globalCustomerId || req.user?.globalCustomerId`
     - `actorType`: `'CUSTOMER'`
     - `role`: `'FARMER_CUSTOMER'`
     - plus `personId`, `phoneNumber`, `fullName`, `mobileDeviceId`, `mobileDeviceSlot`, `mobileSessionVersion` when present on `req.user`.
   - HTTP `201` response payload (`customers.routes.ts` lines 1098–1112):
     - `success: true`, `partialSuccess: false`, `customerCreated: true`, `biometricEnrolled: boolean`
     - `accessToken`, `refreshToken`, `expiresIn: 86400`
     - `customerUuid: data.id`
     - `status: data.registrationStatus` (`'PENDING_APPROVAL'`)
     - `data`: customer DTO (`id`, `globalCustomerId`, `organizationId`, `centerId`, `fullName`, `registrationStatus`, `faceTemplateEnrolled`, `isBiometricEnrolled`)

2. **Returning Unified OTP Login (`services/backend/src/application/services/UnifiedAccountResolutionService.ts` & `unified-auth.routes.ts`)**
   - A pending customer membership (`membershipStatus: 'PENDING_APPROVAL'`) resolves to `routingDecision: 'CUSTOMER_PENDING_APPROVAL'` with `actorType: 'CUSTOMER'`, `role: 'FARMER_CUSTOMER'`, `user.status: 'PENDING_APPROVAL'`, and JWT claims `{ actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER' }`.
   - Once approved by the Dairy Admin, backend resolves `routingDecision: 'DIRECT_FARMER_DASHBOARD'` with `actorType: 'CUSTOMER'`, `role: 'FARMER_CUSTOMER'`, `user.status: 'APPROVED'`, and JWT claims `{ actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER' }`.

3. **Canonical Registration Status Endpoint (`GET /api/v1/customers/:id/status`, `customers.routes.ts` lines 1180–1243)**
   - Returns `{ success: true, data, status: data.registrationStatus, registrationStatus: data.registrationStatus, reason, rejectionReason, assignedDairyName, customerCode, fullName }`.

---

## 2. Client Persistence, Hydration & Findings Fixed

### 2.1 Persisted Identity in `useRegistration.register`
`apps/dfarm-customer-app/src/features/registration/useRegistration.ts` persists to `secureStorage`:
- `actorType`: `'CUSTOMER'`
- `role`: `'FARMER_CUSTOMER'` (verified against `decodeJwtIdentityClaimsUnsafe(resolvedAccessToken)` so JWT claims and stored role cannot diverge; if reconciling from a timeout recovery without fresh backend tokens while holding an existing `GUEST_FARMER` JWT, preserves `GUEST_FARMER` to match the JWT rather than creating a corrupted `storedRole !== jwtClaims.role` mismatch)
- `status`: `'PENDING_APPROVAL'` (read from `result.status || result.data?.registrationStatus`, defaulting to `'PENDING_APPROVAL'`)
- `customerId`: `result.customerUuid`
- `globalCustomerId`: `result.data?.globalCustomerId || result.globalCustomerId || existingGlobalId`
- `dairyId`: `data.selectedDairyId`, plus `centerId` and `fullName` when available
- `accessToken` / `refreshToken`: server-issued `FARMER_CUSTOMER` tokens

Non-customer JWT claims (`actorType !== 'CUSTOMER'` or `!isFarmerRole(jwtClaims.role)`) are rejected before calling `secureStorage.saveSession`.

### 2.2 Consistency Gap Found and Fixed in `checkStatusQuery`
- **Issue found during trace:** `useRegistration({ enableStatusPolling: true })` (used on `src/app/(onboarding)/pending-approval.tsx`) polled `GET /customers/${customerId}/status`, and `handleProceedToDashboard` / `handleManualCheck` navigated directly via `router.replace('/(main)')` when `APPROVED`. However, `checkStatusQuery` never updated `dfarm_auth_status` in `secureStorage` or `['auth', 'session']` in React Query. Consequently:
  1. `RouteAuthGate` (`src/app/_layout.tsx`) and `MainTabsLayout` (`src/app/(main)/_layout.tsx`) saw `session.status === 'PENDING_APPROVAL'` in `canAccessRouteGroup(session, '(main)')` and immediately bounced the newly approved farmer back to `'/(onboarding)/pending-approval'`.
  2. Reopening the app after approval (without re-running OTP login) also hydrated `status: 'PENDING_APPROVAL'` from `secureStorage`.
- **Fix applied (`apps/dfarm-customer-app/src/features/registration/useRegistration.ts`):**
  - `checkStatusQuery` now inspects `registrationStatus || status` (`PENDING_APPROVAL | APPROVED | REJECTED | SUSPENDED`) and synchronizes `secureStorage.saveSession(...)` + `['auth', 'session']` **only** when `resolveHydratedSessionIdentity` confirms an established `CUSTOMER` identity (`identity.identityEstablished && identity.actorType === 'CUSTOMER'`).
  - `registerMutation` also populates `['auth', 'session']` synchronously (alongside query invalidation) so `RouteAuthGate` has an up-to-date identity immediately on navigation to `/(onboarding)/pending-approval`.
  - No fail-closed route guard in `routeGuard.ts`, `(main)/_layout.tsx`, or `_layout.tsx` was weakened, and no actor/role coercion was introduced.

---

## 3. Session Hydration & Route Guard Trace

| Lifecycle / State | Persisted `(actorType, role, status)` + JWT | `useAuth.sessionQuery` -> `resolveHydratedSessionIdentity` | `resolveInitialAuthDestination` | `canAccessRouteGroup('(main)')` | `canAccessRouteGroup('(staff)')` | `evaluateRouteAccess` Behavior |
|---|---|---|---|---|---|---|
| Fresh Farmer Registration | `('CUSTOMER', 'FARMER_CUSTOMER', 'PENDING_APPROVAL')` + `FARMER_CUSTOMER` JWT | `{ actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER', identityEstablished: true }` | `'/(onboarding)/pending-approval'` | `false` | `false` | `(onboarding)/pending-approval` -> `ALLOW`; `(main)` -> `WRONG_ACTOR_GROUP -> /(onboarding)/pending-approval` |
| Approved Farmer (after poll or reopen) | `('CUSTOMER', 'FARMER_CUSTOMER', 'APPROVED')` + `FARMER_CUSTOMER` JWT | `{ actorType: 'CUSTOMER', role: 'FARMER_CUSTOMER', identityEstablished: true }` | `'/(main)'` | `true` | `false` | `(main)` -> `ALLOW`; `(staff)` -> `WRONG_ACTOR_GROUP -> /(main)` |
| Corrupted `actorType: 'CORRUPT_ACTOR'` + `FARMER_CUSTOMER` JWT | `('CORRUPT_ACTOR', 'FARMER_CUSTOMER', 'PENDING_APPROVAL')` | `{ actorType: 'INVALID', role: 'FARMER_CUSTOMER', identityEstablished: false }` | `'/(auth)/unified-login'` | `false` | `false` | `(main)` / `(onboarding)` -> `WRONG_ACTOR_GROUP -> /(auth)/unified-login` |
| Missing `actorType: null` + `ACCOUNTANT` | `(null, 'ACCOUNTANT', 'APPROVED')` | `{ actorType: null, role: 'ACCOUNTANT', identityEstablished: false }` | `'/(auth)/unified-login'` | `false` | `false` | Denied everywhere protected; redirects to `'/(auth)/unified-login'` |
| Stored `FARMER_CUSTOMER` + `GUEST_FARMER` JWT mismatch | `('CUSTOMER', 'FARMER_CUSTOMER', ...)` + `GUEST_FARMER` JWT | `{ actorType: null, role: null, identityEstablished: false }` | `'/(auth)/unified-login'` | `false` | `false` | Denied fail-closed (`storedRole !== jwtClaims.role`) |
| Non-customer (`STAFF`) token in registration response | Blocked before `saveSession` | Not persisted (`null`) | `'/(auth)/unified-login'` | `false` | `false` | `useRegistration.register` throws and leaves storage clean |

---

## 4. Files Changed in Gate 4.2.1.1

### Modified
- `apps/dfarm-customer-app/src/features/registration/useRegistration.ts`
  - Added JWT claim verification in `registerMutation` (rejects non-`CUSTOMER` or non-Farmer roles, preserves consistent `FARMER_CUSTOMER` / `GUEST_FARMER` identity without coercion, reads `result.data?.globalCustomerId`, `result.data?.centerId`, `result.data?.fullName`, `result.status`, and updates `['auth', 'session']`).
  - Added established-customer status synchronization (`APPROVED` / `REJECTED` / `SUSPENDED` / `PENDING_APPROVAL`) in `checkStatusQuery`.
- `apps/dfarm-customer-app/src/types/customer.ts`
  - Added optional `globalCustomerId` and `data` metadata fields on `RegistrationResponse` matching the backend `POST /customers/register` response contract.

### Added
- `apps/dfarm-customer-app/src/test/phase4-2-1-1-registration-identity.test.tsx`
  - End-to-end regression test covering `Register -> Persist Session -> Hydrate Session -> Pending Approval Route -> Approved Dashboard transition`.
  - Fail-closed regression coverage for non-customer/inconsistent registration JWTs, corrupted `actorType`, mismatched `GUEST_FARMER` JWT vs `FARMER_CUSTOMER` storage, and missing `actorType` + `ACCOUNTANT`.
- `DDFARM_PHASE_4_2_1_1_REGISTRATION_IDENTITY_REPORT.md`
  - This verification report.

*(All prior Gate 4.1, Gate 4.2, and uncommitted Gate 4.2.1 changes remain preserved; no backend, database, migration, UI redesign, or Gate 4.3 files were edited; no git commit, push, merge, rebase, or reset was performed.)*

---

## 5. Verification Results

- **Expo TypeScript Check (`npm run typecheck --workspace=apps/dfarm-customer-app`):**
  - `tsc --noEmit` -> **PASSED** (exit code `0`)
- **Complete Expo Jest Test Suite (`npx jest --verbose` in `apps/dfarm-customer-app`):**
  - `9 passed, 9 total` suites; `36 passed, 36 total` tests (0 failed, 0 skipped):
    - `src/test/support-071-operations.test.ts` (2 passed)
    - `src/test/normalizers-and-auth.test.ts` (3 passed)
    - `src/test/customer-operations.test.ts` (4 passed)
    - `src/test/auth-401-refresh.test.ts` (2 passed)
    - `src/test/unified-auth-and-devices.test.ts` (5 passed)
    - `src/test/design-system-phase4-1.test.tsx` (4 passed)
    - `src/test/phase4-2-1-actor-isolation.test.tsx` (7 passed)
    - `src/test/phase4-2-shell-and-permissions.test.tsx` (7 passed)
    - `src/test/phase4-2-1-1-registration-identity.test.tsx` (2 passed)

---

## 6. Remaining Limitations

1. **Test Harness Environment:** Regression tests execute in Jest (Node + `react-dom/server` SSR markup + in-memory `expo-secure-store` mock + mocked `apiClient` transport) rather than against a live PostgreSQL + Express backend and physical Android/iOS binary.
2. **Pre-existing Jest Open-Handle Notice:** Jest reported `A worker process has failed to exit gracefully` from `@tanstack/react-query` default `gcTime` timers across suites; all 36 assertions passed.
3. **Timeout Reconciliation Fallback (`tryReconcileTimedOutRegistration`):** Because timeout recovery calls `GET /customers/memberships` and `GET /customers/:id` without minting new JWTs, a recovered session retains its pre-existing `GUEST_FARMER` JWT (`role: 'GUEST_FARMER'`), which cleanly routes to `/(onboarding)/pending-approval` while continuing to deny `/(main)` until a fresh `FARMER_CUSTOMER` JWT is obtained via OTP login or dairy selection.

**STOPPED after Gate 4.2.1.1 report. Gate 4.3 has NOT been started.**
