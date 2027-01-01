# DFarm Customer App — Optional Face Enrollment Registration Audit

**Classification:** `SOURCE VERIFIED` | `TEST VERIFIED (Jest)` | `DEVICE RUNTIME: NOT VERIFIED`

## Root Cause Found
- **Backend already supported registration without face biometrics:** `services/backend/src/presentation/routes/customers.routes.ts` lines 810 & 1174 only validate/store `faceTemplate` when `body.faceTemplate` is provided.
- **Mobile app forced face enrollment:**
  1. `apps/dfarm-customer-app/src/types/customer.ts` marked `faceTemplate` and `biometricConsent: true` as unconditionally mandatory.
  2. `apps/dfarm-customer-app/src/features/registration/useRegistration.ts` threw an error whenever `result.biometricEnrolled === false`.
  3. `apps/dfarm-customer-app/src/app/(onboarding)/face-enroll.tsx` had **no `Skip for Now` button**, blocking registration on camera permission and ONNX model readiness.
  4. `apps/dfarm-customer-app/src/app/(onboarding)/pending-approval.tsx` hardcoded `onbPendingBioStatusVal` (`Enrolled (128-D Vector)`) even when biometrics were skipped.

## Fixes Implemented in Phase 22
1. **`types/customer.ts`:** Made `faceTemplate` and `biometricConsent` optional in `CustomerRegistrationSchema` (matching backend contract).
2. **`useRegistration.ts`:** Added `skipFaceEnrollment?: boolean`. Only enforces `result.biometricEnrolled !== false` when biometric enrollment was actually requested (`!skipFaceEnrollment && Boolean(data.faceTemplate)`). Existing biometric-enrollment error guard preserved (`phase22-optional-face-and-dashboard.test.tsx` tests both paths!).
3. **`face-enroll.tsx`:** Added **`Skip for Now`** button (`onbFaceSkipBtn`) with explanatory hint (`onbFaceSkipHint`):
   - Does **not** require camera permission.
   - Does **not** wait for biometric model readiness.
   - Sends **no** fake biometric data (`faceTemplate` omitted, `biometricConsent: false`).
   - Uses a stable `REG-SKIP-*` idempotency key to prevent duplicate submissions.
   - Preserves all entered registration fields (`dairyId`, `fullName`, `village`, `milkSupplyType`, `mobileNumber`, `bankDetails`).
   - Navigates directly to `/(onboarding)/pending-approval` with `faceSkipped: 'true'`.
   - Full **Enroll Face** security, camera permission handling, model readiness check, and retry remain intact.
4. **`pending-approval.tsx`:** Displays localized `onbPendingBioSkippedVal` (`Skipped (Optional — enroll from Profile)`) when `faceSkipped === 'true'`.
5. **Later Enrollment:** Profile (`(main)/profile/index.tsx` -> `profile/update-face.tsx`) retains full optional face enrollment and diagnostics after approval.

## Automated Verification
- `phase4-2-1-1-registration-identity.test.tsx`: **PASS**
- `phase22-optional-face-and-dashboard.test.tsx`: **PASS** (proves `skipFaceEnrollment: true` succeeds with `biometricEnrolled: false` and omitted `faceTemplate`, AND proves submitting `faceTemplate` with `biometricEnrolled: false` still rejects!).

## Not Verified (Honest Status)
- Live Android camera capture, permission-denied OS dialog, app kill/restart, and offline server timeout retry on physical device: **NOT VERIFIED** (`adb devices` empty).
