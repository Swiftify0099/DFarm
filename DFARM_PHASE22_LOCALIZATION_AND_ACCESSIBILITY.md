# DFarm Phase 22 — Localization & Accessibility Audit

**Classification:** `SOURCE VERIFIED` | `TEST VERIFIED (Customer App Jest + Dairy Admin Vitest)` | `VISUAL DEVICE/BROWSER CLIPPING: NOT VERIFIED`

## Customer App (EN / MR / KN)
- All 14 new Phase 22 keys in `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts` include non-empty English (`en`), Marathi (`mr`), and Kannada (`kn`) entries:
  - `onbFaceSkipBtn`, `onbFaceSkipHint`, `onbFaceSkipSubmittingBtn`, `onbPendingBioSkippedVal`
  - `farmerHomeLatestBillTitle`, `farmerHomeNoBillsShort`, `commonLoadingText`, `commonLoadErrorMsg`
  - `farmerBillsOpeningBal`, `farmerBillsClosingBal`, `farmerBillsFeedRepayCredit`, `farmerBillsFeedReturnCredit`, `farmerBillsAdvanceInstallment`, `farmerBillsPriorPayouts`
- Replaced 6 previously hardcoded English breakdown labels in `apps/dfarm-customer-app/src/app/(main)/bills.tsx`.
- Automated checks:
  - `phase22-optional-face-and-dashboard.test.tsx`: **PASS**
  - `phase4-6-localization-parity.test.ts`: **PASS**
  - `member-home-collection-redesign.test.tsx`: **PASS** (renders Home & Collection in `en`, `mr`, `kn`)

## Dairy Admin Web (`I18nContext.tsx`)
- `Sidebar.tsx`, `ReportsHub.tsx`, and `BuyerManagement.tsx` support Marathi/English (`buyer-menu-and-permissions.test.tsx` **9/9 PASS**, verifies Marathi label `खरेदीदार व्यवस्थापन`).
- **Remaining Gap (`PARTIAL`):** `MilkSalesAndDispatch.tsx`, `MilkTankInventoryTab.tsx`, and the newly added operational summary stat cards inside `Dashboard.tsx` still use English literals rather than `t(...)` translation keys (including Kannada parity on web). Follow-up localization pass recommended before non-English web rollout.

## Accessibility & Visual Sizing
- Interactive controls in Customer App use `accessibilityRole="button"` and `adjustsFontSizeToFit`/`numberOfLines` where added.
- Live font-scale clipping, contrast checks, and screen-reader walkthrough on real Android/Chrome viewports remain **NOT VERIFIED**.
