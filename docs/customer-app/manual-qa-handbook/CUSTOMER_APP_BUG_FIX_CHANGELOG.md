# DFarm Customer Mobile App — Bug Fix & Remediation Changelog (Prompt 5)

> **Branch**: `fix/category-aware-milk-measurement-parity` | **Base Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`  
> Every change below is a **minimal, scoped remediation** preserving all pre-existing user modifications (`DairyStoreMobileView.tsx` inline category creation diff, `services/backend/src/app.ts` payload-limit diff, and all unrelated workspace modifications).

## Files Modified by Prompt 5

### Mobile App (`apps/dfarm-customer-app/`)
1. **`src/components/modules/DairyStoreMobileView.tsx`** — `BUG-P2-001`, `BUG-P2-015` (3 modals), `BUG-P2-016` (SKU validation)
   - Replaced static `import * as ImagePicker from 'expo-image-picker'` with lazy `require('expo-image-picker')` inside `pickProductImage()` with graceful error banner when native module unavailable.
   - Added `onRequestClose` to Add/Edit Product, Price, and Stock `<Modal>` components.
   - Added `cleanSku.length < 2` validation on product creation. *(Pre-existing inline category creation diff preserved 100% untouched.)*
2. **`src/components/modules/BillingPaymentsModuleView.tsx`** — `BUG-P2-008` (`CRITICAL`)
   - Added `gates.dataScope.isOrganizationWide` to `useQuery` `enabled` guards and moved early `ScopeRestrictedView` return after all hooks.
3. **`src/components/modules/AdvancesModuleView.tsx`** — `BUG-P2-009` (`CRITICAL`)
   - Same Rules-of-Hooks fix.
4. **`src/components/modules/LedgerModuleView.tsx`** — `BUG-P2-010` (`CRITICAL`)
   - Same Rules-of-Hooks fix.
5. **`src/components/modules/BonusModuleView.tsx`** — `BUG-P2-011` (`CRITICAL`)
   - Same Rules-of-Hooks fix.
6. **`src/components/modules/RetailDispatchModuleView.tsx`** — `BUG-P2-012` (`CRITICAL`)
   - Same Rules-of-Hooks fix.
7. **`src/app/(auth)/device-recovery.tsx`** — `SEC-013` / `BUG-P2-013`
   - Added `else if (session.role === 'MILK_BUYER') { router.replace('/(buyer)' as any); }` for single-context buyer recovery.
8. **`src/app/(onboarding)/pending-approval.tsx`** — `BUG-P2-014`
   - Added `dairyId` and `mobileNumber` to `useLocalSearchParams` and forwarded `dairyId`, resolved `dairyName` (omitting localized fallback text), and `mobileNumber` on rejected re-apply navigation.
9. **`src/app/(buyer)/addresses.tsx`** — `BUG-P2-015` (1 modal)
   - Added `onRequestClose={() => setFormOpen(false)}`.
10. **`src/app/(buyer)/explore.tsx`** — `BUG-P2-015` (1 modal)
    - Added `onRequestClose={() => setFilterOpen(false)}`.
11. **`src/app/(buyer)/orders.tsx`** — `BUG-P2-015` (2 modals)
    - Added `onRequestClose` to Order Details and Cancel Order modals.
12. **`src/app/(buyer)/profile.tsx`** — `BUG-P2-015` (3 modals)
    - Added `onRequestClose` to Settings, Help, and About modals.
13. **`src/app/(buyer)/subscriptions.tsx`** — `BUG-P2-015` (2 modals)
    - Added `onRequestClose` to Create Subscription and Skip Delivery Date modals.
14. **`src/offline/OfflineBusinessOperations.ts`** — `BUG-P3-001`
    - Added `Number.isFinite` & non-negative validation for `fatPercentage` and non-null `snfPercentage`/`degreeValue` before `.toFixed()` calls.
15. **`src/app/(buyer)/checkout.tsx`** — `SEC-004`
    - Replaced `Math.random()` in `buildIdempotencyKey()` with CSPRNG-backed `createOperationIdempotencyKey('chk')`.
16. **`src/services/api-client.ts`** — `SEC-004`, `SEC-012`
    - Upgraded `createCorrelationId()` to prefer `globalThis.crypto.getRandomValues`.
    - Added `/public/account-deletion/otp/request`, `/public/account-deletion/requests`, and `/public/account-deletion/status` to `PUBLIC_CUSTOMER_AUTH_ENDPOINTS`.
17. **`src/features/registration/faceEnrollmentService.ts`** — `SEC-004`
    - Upgraded `createIdempotencyKey()` to prefer `globalThis.crypto.getRandomValues`.
18. **`src/services/operations.service.ts`** — `SEC-004`
    - Replaced `Math.random()` in `makeIdempotencyKey()` with `createOperationIdempotencyKey(prefix)`.
19. **`src/components/LegalPrivacyDeletionViews.tsx`** — `SEC-012`
    - Replaced all 3 raw `fetch()` calls with `apiClient.post(..., { validateStatus: () => true })`.
20. **`src/components/modules/EkomilkCalibrationSection.tsx`** — `SEC-018` / `BUG-P2-024`
    - Cleared `passcode1/2/3` on mutation error and unmount; added `keyboardType="decimal-pad"` to `After Value` input.
21. **`app.json`** — `SEC-007` / `BUG-P2-003`
    - Removed unused `USE_BIOMETRIC` Android permission.
22. **`android/app/src/main/AndroidManifest.xml`** — `SEC-006`, `SEC-007`
    - Removed unused `android.permission.USE_BIOMETRIC`; switched `fullBackupContent` and `dataExtractionRules` to `@xml/dfarm_backup_rules` and `@xml/dfarm_data_extraction_rules`.

### New Files Created by Prompt 5
23. **`apps/dfarm-customer-app/android/app/src/main/res/xml/dfarm_backup_rules.xml`** — `SEC-006`
24. **`apps/dfarm-customer-app/android/app/src/main/res/xml/dfarm_data_extraction_rules.xml`** — `SEC-006`
25. **`apps/dfarm-customer-app/src/test/prompt5-remediation-regressions.test.ts`** — Automated regression suite covering 10 Prompt 5 fixes.
26. **`services/backend/tests/prompt5-account-deletion-buyer-device.test.mjs`** — Backend `pg-mem` regression test for `SEC-002` / `BUG-P2-020`.

### Backend (`services/backend/`)
27. **`src/application/services/AccountDeletionService.ts`** — `SEC-002` / `BUG-P2-020`
    - Added `customer_buyer_memberships` active/pending non-revoked check inside `revokeDevicesIfNoRemainingActiveContexts()`.
    - Recompiled `services/backend/dist` cleanly via `npm run build` (`EXIT 0`).

### Files Explicitly NOT Touched
- Zero lockfiles (`package-lock.json`), zero `.env` files, zero migrations, zero real database records, zero APK binaries, zero pre-existing unrelated files outside scope.
