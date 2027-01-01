# DFarm Phase 23.1 — Android Runtime & Visual QA Report

- **Date**: `2027-01-01`
- **Overall Live Android Runtime Status**: **`BLOCKED`**

## Environment Check Results

| Check | Result | Detail |
|---|---|---|
| `adb.exe` | Present | `C:\Users\panka\AppData\Local\Android\Sdk\platform-tools\adb.exe` |
| `adb devices -l` | **`0` devices / emulators attached** | No physical Android device connected and no emulator booted |
| Local AVD | `Pixel_9_Pro_XL_API_Baklava` (`android-Baklava`) | Present at `C:\Users\panka\.android\avd\Pixel_9_Pro_XL_API_Baklava.avd`, `emulator.exe` exists |
| Existing built APKs | **Stale (pre-Phase 23)** | `app-debug.apk` (294.1 MB, `2026-12-19 00:56:35`) and `app-release.apk` (152.9 MB, `2026-12-27 19:54:51`) — both built **before** Phase 23's `order-success.tsx` / `OrderSuccessConfetti.tsx` / `checkoutFlow.ts` changes |
| App backend URL (`apps/dfarm-customer-app/.env`) | `https://dfarm-backend.onrender.com/api/v1` | Points to **live Render / live Supabase** (`fecxjzwookyirqbptsqg.supabase.co`). No isolated staging API/DB is available, so launching the app to run checkout mutations was intentionally **not** performed |

## Requested Android Runtime Checklist (Item 9)

| Step | Status | Evidence / Reason |
|---|---|---|
| Open Customer App | **`BLOCKED`** | No attached device; no isolated staging backend; existing APKs predate Phase 23 |
| Select a test product | **`BLOCKED`** | Same as above |
| Add to cart | **`BLOCKED`** | Same as above |
| Open checkout | **`BLOCKED`** | Same as above |
| Press Proceed | **`BLOCKED`** | Same as above |
| Verify order confirmation (`order-success.tsx`) | **`BLOCKED`** | Live rendering not verified |
| Verify My Orders (`orders.tsx`) | **`BLOCKED`** | Live rendering not verified |
| Verify order amount | **`BLOCKED`** | Live rendering not verified |
| Verify stock reduction | **`BLOCKED`** | Live rendering not verified |
| Verify success confetti plays **exact once** | **`BLOCKED`** (live) / **Logic PASS** (Jest) | Code verified in `OrderSuccessConfetti.tsx` (`animatedRef.current === checkoutRef`) + `order-success.tsx` (`usePendingCheckoutStore.hasCelebrated/markCelebrated`) — **note native caveat below** |
| Verify NO confetti for pending/failed orders | **`BLOCKED`** (live) / **Logic PASS** (Jest) | `isConfirmedOrderForCelebration()` rejects `PENDING_PAYMENT`, `PAYMENT_FAILED`, `FAILED`, `CANCELLED`, `REJECTED`, and malformed records |
| Verify reduced-motion behavior | **`BLOCKED`** (live) / **Source verified** | `OrderSuccessConfetti.tsx` reads `AccessibilityInfo.isReduceMotionEnabled()` and subscribes to `reduceMotionChanged`; renders static seal with `burstVisible = false` when enabled |

## Non-Runtime Verification Completed on Customer App

| Command | Result | Exit Code |
|---|---|---:|
| `npm run typecheck --workspace=apps/dfarm-customer-app` (`tsc --noEmit`) | PASS (0 errors) | `0` |
| `npx jest --runInBand src/test/phase23-checkout-and-animation.test.ts src/test/prompt4-buyer-app-and-cart.test.ts src/test/prompt5-buyer-orders-and-subscriptions.test.ts src/test/prompt5-remediation-regressions.test.ts` | 4/4 suites, 22/22 tests PASS | `0` |

## Native Android Caveats Identified During Source Audit

1. **Cross-process restart persistence of `celebratedRefs` / `pendingByScope` (`checkoutFlow.ts:24-40`)**:
   - `safeReadStorage` / `safeWriteStorage` uses `window.localStorage`, which exists on Web but **not** on native Android React Native runtime.
   - Within a single app session on Android, Zustand in-memory state prevents duplicate confetti replay and preserves `pendingByScope`. After a full native app force-close/restart, `celebratedRefs` resets in memory (so re-opening `order-success` with params for an already-placed order could replay the animation once after app kill) and `pendingByScope` resets in memory (though server-side `uq_buyer_checkout_idemp` still blocks duplicate orders for any repeated `idempotencyKey`).
2. **Pre-Phase 23 APKs on disk**:
   - Before running Android runtime QA against staging, rebuild the Customer App APK pointing `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_API_BASE_URL` at an isolated staging backend URL (never production Supabase).
3. **Component-level render test gap**:
   - `apps/dfarm-customer-app/package.json` does not include `jest-expo` or `@testing-library/react-native`; Jest tests verify `checkoutFlow.ts` logic and source invariants rather than mounted React Native `Animated` frames.
