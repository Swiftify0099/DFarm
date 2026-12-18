# DDFarm Phase 4.2.1 — Actor Isolation Hardening Report

**Status:** COMPLETE — Stopped cleanly after verification before Gate 4.3  
**Repository:** `Swiftify0099/DFarm` (`apps/dfarm-customer-app`)  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD Commit:** `dd49abf3fdf12e8a74b73a1886ceb17e3700c82a` (`origin/feat/unified-dairy-operations-platform`, `0` ahead / `0` behind)  
**Scope:** Strictly Gate 4.2.1 (**Farmer / Staff Actor Isolation Hardening**). No visual redesign, no backend/DB/migration edits, no Gate 4.3 Owner Dashboard work, and no git history mutations (`commit`, `push`, `merge`, `rebase`, `reset`, `stash`, `clean`).

---

## 1. Root Causes Identified & Resolved

1. **Fail-Open `(main)` Route-Group Check (`routeGuard.ts`):**
   - Previously `canAccessRouteGroup(session, '(main)')` only checked `if (session.actorType === 'STAFF') return false`, allowing `undefined`, `null`, unknown `actorType` values, `GUEST_FARMER`, and inconsistent combinations such as `CUSTOMER + ACCOUNTANT` to enter `(main)`.
   - Similarly, `resolveInitialAuthDestination(session)` and `evaluateRouteAccess(session, '/(onboarding)...')` previously treated non-`STAFF` or unknown `actorType` values as Farmer defaults.
2. **Silent Fallback to `'CUSTOMER'` / `'FARMER_CUSTOMER'` on Hydration & Legacy Logins (`useAuth.ts`):**
   - `sessionQuery` previously returned `actorType: actorType || 'CUSTOMER'` and `role: role || 'FARMER_CUSTOMER'`, silently masking missing, corrupted, or invalid actor metadata and feeding `(main)` fails-open.
   - `verifyOtpMutation` and `switchDairyMutation` (and `useRegistration.ts` registration persistence) saved sessions without writing explicit `actorType` / `role` values.
3. **Silent Conversion of Unknown Actor Type on Unified Login (`useUnifiedAuth.ts`):**
   - `persistUnifiedSession` previously coerced any non-`'STAFF'` value via `session.actorType === 'STAFF' ? 'STAFF' : 'CUSTOMER'` and defaulted missing roles to `'COLLECTION_OPERATOR'` / `'FARMER_CUSTOMER'`.
   - `secureStorage.getActorType()` returned `null` for non-standard values without exposing the raw stored actor string during hydration verification.

---

## 2. Hardened Behavior Implemented

1. **Strict Actor & Role Verification (`src/features/auth/unified/routeGuard.ts`):**
   - Added `normalizeActorType`, `isApprovedFarmerIdentity`, `isGuestFarmerIdentity`, `isValidStaffIdentity`, `hasConsistentActorAndRole`, `decodeJwtIdentityClaimsUnsafe`, and `resolveHydratedSessionIdentity`.
   - `(main)` Farmer Portal access (`canAccessRouteGroup(..., '(main)')` and `evaluateRouteAccess`) strictly requires `actorType === 'CUSTOMER'`, `role === 'FARMER_CUSTOMER'`, and a non-pending/non-unregistered/non-blocked status (`APPROVED` / `ACTIVE` / non-blocked).
   - `CUSTOMER + GUEST_FARMER` is strictly denied `(main)` and `(staff)` and restricted to `(onboarding)` routes matching `status` (`UNREGISTERED` -> `/(onboarding)/dairy-discovery`, `PENDING_APPROVAL` -> `/(onboarding)/pending-approval`; inconsistent or blocked statuses -> `/(auth)/unified-login`).
   - Missing, `null`, empty, or unknown `actorType` values and inconsistent actor/role pairs (`CUSTOMER + ACCOUNTANT`, `STAFF + FARMER_CUSTOMER`, `STAFF + missing role`, `CUSTOMER + missing role`, or `SUPER_ADMIN` / `PLATFORM_OPERATOR`) default to **DENY** across `(main)`, `(staff)`, and authenticated `(onboarding)`, routing to `/(auth)/unified-login`.
2. **Zero Silent Coercion & Safe Legacy Farmer Recovery (`src/features/auth/useAuth.ts`, `src/services/secure-storage.ts`, `src/features/registration/useRegistration.ts`):**
   - Added `secureStorage.getRawActorType()` (preserving `getActorType()` API compatibility).
   - `useAuth.sessionQuery` resolves `(actorType, role)` through `resolveHydratedSessionIdentity`: never coerces `'UNKNOWN'` or partial `missing actorType + role` sessions into `CUSTOMER`, and only establishes a pre-Gate legacy Farmer session when BOTH stored `actorType` and `role` are absent (or already matching Farmer) AND the persisted backend JWT explicitly declares `actorType: 'CUSTOMER'` with `role: 'FARMER_CUSTOMER' | 'GUEST_FARMER'`.
   - `membershipsQuery` is enabled only when `sessionQuery.data?.actorType === 'CUSTOMER'`.
   - Legacy `verifyOtp`, `switchDairy`, and `useRegistration.register` now validate JWT claims (if present) and persist explicit `actorType: 'CUSTOMER'` and verified customer `role`.
3. **Strict Unified Persistence Validation (`src/features/auth/unified/useUnifiedAuth.ts`):**
   - `persistUnifiedSession` validates explicit `normalizeActorType(...)` and `hasConsistentActorAndRole(actorType, resolvedRole)` before persisting; any missing, unknown, or inconsistent server payload clears local session storage and throws instead of coercing to `'CUSTOMER'`.

---

## 3. Exact Files Modified & Created

### Modified Files (6 files)
1. [`apps/dfarm-customer-app/src/features/auth/unified/routeGuard.ts`](apps/dfarm-customer-app/src/features/auth/unified/routeGuard.ts) (`285` lines changed in diff) — Strict actor/role validators, legacy JWT-backed hydration resolver (`resolveHydratedSessionIdentity`), fail-closed `canAccessRouteGroup`, `resolveInitialAuthDestination`, and `evaluateRouteAccess`.
2. [`apps/dfarm-customer-app/src/features/auth/useAuth.ts`](apps/dfarm-customer-app/src/features/auth/useAuth.ts) — Removed `actorType || 'CUSTOMER'` and `role || 'FARMER_CUSTOMER'` fallbacks; wired `resolveHydratedSessionIdentity` + `getRawActorType()`; explicit `CUSTOMER` + Farmer role saving on `verifyOtp` and `switchDairy`; customer-scoped `membershipsQuery`.
3. [`apps/dfarm-customer-app/src/features/auth/unified/useUnifiedAuth.ts`](apps/dfarm-customer-app/src/features/auth/unified/useUnifiedAuth.ts) — Strict actor/role validation in `persistUnifiedSession` with fail-closed session rejection.
4. [`apps/dfarm-customer-app/src/features/registration/useRegistration.ts`](apps/dfarm-customer-app/src/features/registration/useRegistration.ts) — Added explicit `actorType: 'CUSTOMER'` and `role: 'FARMER_CUSTOMER'` when saving pending registration session.
5. [`apps/dfarm-customer-app/src/services/secure-storage.ts`](apps/dfarm-customer-app/src/services/secure-storage.ts) — Added `getRawActorType()` so corrupted/unknown stored values remain distinguishable from `null`.
6. [`apps/dfarm-customer-app/src/test/unified-auth-and-devices.test.ts`](apps/dfarm-customer-app/src/test/unified-auth-and-devices.test.ts) — Updated the two existing `resolveInitialAuthDestination` `CUSTOMER` fixtures to include `role: 'FARMER_CUSTOMER'` and added an explicit assertion verifying `{ token: 't', actorType: 'CUSTOMER', status: 'APPROVED' }` (omitted `role`) now safely redirects to `/(auth)/unified-login`.

*(Diff stat for tracked files: `6 files changed, 356 insertions(+), 41 deletions(-)`.)*

### Created Files (2 files including this report)
1. [`apps/dfarm-customer-app/src/test/phase4-2-1-actor-isolation.test.tsx`](apps/dfarm-customer-app/src/test/phase4-2-1-actor-isolation.test.tsx) — Dedicated 7-test actor isolation & hydration hardening regression suite.
2. `DDFARM_PHASE_4_2_1_ACTOR_ISOLATION_REPORT.md` — This Gate 4.2.1 report.

---

## 4. Verification & Test Results (Executed After Final Code Edit)

1. **Expo TypeScript Check (`npm run typecheck --workspace=apps/dfarm-customer-app`):**
   - **PASSED** (`TYPECHECK_EXIT=0`, 0 errors).

2. **Focused Gate 4.2.1 Actor Isolation Suite (`npx jest src/test/phase4-2-1-actor-isolation.test.tsx --verbose`):**
   - **PASSED** (`FOCUSED_EXIT=0`) — **1 / 1 suite passed, 7 / 7 tests passed** in `2.021 s`:
     - `CUSTOMER + FARMER_CUSTOMER` -> allowed in `(main)`, denied `(staff)`.
     - `CUSTOMER + GUEST_FARMER` -> onboarding only according to account status; denied `(main)` and `(staff)`.
     - `STAFF + ACCOUNTANT` & `STAFF + COLLECTION_OPERATOR` -> Farmer `(main)` and onboarding routes denied cleanly.
     - Missing `actorType + ACCOUNTANT`, `null` `actorType + ACCOUNTANT`, unknown `actorType + FARMER_CUSTOMER`, and `CUSTOMER + ACCOUNTANT` -> denied across protected and onboarding routes, routing to `/(auth)/unified-login`.
     - Legitimate legacy Farmer JWTs recovered cleanly ONLY when identity is verifiable; corrupted `UNKNOWN` storage, `missing actorType + ACCOUNTANT`, opaque tokens, and mismatched JWTs rejected without coercing to `CUSTOMER`.
     - Dual Farmer <-> Staff context switching works cleanly; `SUPER_ADMIN` and `PLATFORM_OPERATOR` remain blocked everywhere.
     - Authentication hydration conceals protected routes across `evaluateRouteAccess`, `MainTabsLayout`, `StaffTabsLayout`, and root `RootLayout` (`<RouteAuthGate>`).

3. **Complete Expo Jest Test Suite (`Push-Location apps\dfarm-customer-app; npx jest --verbose`):**
   - **PASSED** (`FULL_JEST_EXIT=0`) — **8 / 8 test suites passed, 34 / 34 tests passed, 0 failed, 0 skipped** in `4.309 s`:
     - `src/test/support-071-operations.test.ts` (2 passed)
     - `src/test/customer-operations.test.ts` (4 passed)
     - `src/test/normalizers-and-auth.test.ts` (3 passed)
     - `src/test/auth-401-refresh.test.ts` (2 passed)
     - `src/test/design-system-phase4-1.test.tsx` (4 passed)
     - `src/test/unified-auth-and-devices.test.ts` (5 passed)
     - `src/test/phase4-2-1-actor-isolation.test.tsx` (7 passed)
     - `src/test/phase4-2-shell-and-permissions.test.tsx` (7 passed)
   - Note: Pre-existing Jest worker force-exit notice still appears after all 34 tests pass.

---

## 5. Remaining Issues / Limitations

1. **Legacy Opaque Non-JWT Token Hydration:** By design (Requirement 4 & 5), if a client held a pre-existing token lacking both stored `actorType`/`role` AND readable JWT `actorType`/`role` claims, hydration now fails closed to `/(auth)/unified-login` for fresh OTP verification rather than guessing `'CUSTOMER'`. All current backend endpoints (`VerifyCustomerOtpUseCase`, `SelectDairyMembershipUseCase`, `UnifiedAccountResolutionService`) emit full JWT claims cleanly.
2. **Physical Device / Emulator Runtime:** Not run during Gate 4.2.1 (per previous environment limits recorded in earlier reports); behavioral verification relies on TypeScript checking and the mocked Jest suite above.
3. **Next Gate:** **Gate 4.3 (Owner Command Center Dashboard)** remains unstarted pending approval of this Gate 4.2.1 report.
