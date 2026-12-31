# DFarm Customer Mobile App — Mobile UI/UX & Accessibility Defect Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Method**: Static AST / layout / accessibility / modal audit (`SOURCE VERIFIED`); visual screenshot verification on Android **`BLOCKED`** (`BUG-P2-005`).

## 1. Confirmed / Baseline UI & UX Defects

1. **12 `<Modal>`s Missing `onRequestClose` (`BUG-P2-015`, HIGH)** — Hardware Android Back button fails to close:
   - `src/app/(buyer)/addresses.tsx` (1 modal)
   - `src/app/(buyer)/explore.tsx` (1 modal)
   - `src/app/(buyer)/orders.tsx` (2 modals)
   - `src/app/(buyer)/profile.tsx` (3 modals)
   - `src/app/(buyer)/subscriptions.tsx` (2 modals)
   - `src/components/modules/DairyStoreMobileView.tsx` (3 modals)
   - *(Positive baseline: `DairySwitchModal.tsx` and `ClayModal.tsx` correctly implement `onRequestClose`.)*
2. **Severe Accessibility Label Gap (`BUG-P2-025`, MEDIUM)** — Static count of `<Pressable|TouchableOpacity|ClayButton>` vs `accessibilityLabel`:
   - `(auth)`: `27` controls, **`0` `accessibilityLabel`** (0%)
   - `(onboarding)`: `18` controls, **`0` `accessibilityLabel`** (0%)
   - `(main)` Farmer: `83` controls, **`4` `accessibilityLabel`** (4.8%)
   - `(staff)` shells: `31` controls, **`3` `accessibilityLabel`** (9.7%)
   - `(buyer)` Buyer: `94` controls, **`23` `accessibilityLabel`** (24.5%)
3. **Missing Pull-to-Refresh (`RefreshControl`) (`BUG-P2-026`, LOW)**:
   - `(buyer)`: present **only** on `index.tsx` — missing on `explore`, `cart`, `orders`, `subscriptions`, `addresses`, `notifications`, `profile`.
   - `(main)`: present on `bills`, `collection`, `index`, `ledger` — missing on `support`, `profile/index`, `security/devices`.
   - `(staff)`: present on `index`, `notifications` — missing on `analytics`, `scan`, `more`, `security`, `support`.
4. **Hardcoded / Mixed-Language Visual Breaks (`BUG-P2-018`, HIGH)**:
   - 9/10 `(buyer)` screens English-only; `buyerFormat.ts` lacks Indian comma grouping & localized months.
   - Heavy English leftovers in `RateChartsModuleView`, `MilkCollectionModuleView`, `StockInventoryModuleView`, `DairyStoreMobileView`, `AnalyticsCharts`, `ReportsHubView`.
5. **Misleading / Broken UI States**:
   - `face-enroll.tsx:62`: `faceDetected` state stuck `true` (static overlay falsely implying detection).
   - `SupervisorHomeView`: renders mixed-units warning unconditionally & `0` instead of Restricted when `shiftPermission && !metricsAllowed`.
   - `OperatorHomeView`: always labels KPI 3 Restricted regardless of permissions.
   - `DairyStoreMobileView`: missing `categoryId` picker inside Add/Edit modal.
   - `HardwareDiagnosticsPanel`: `pushDiagnosticsMutation` reuses `"Refresh Diagnostics"` label.
   - `StockInventoryModuleView`: `LEDGER_DEBIT` renders credit label; `ONLINE` renders UPI label; 9 queries hide errors as empty state.
   - `ReportsHubView`: `FARMER_DOCS` masks customer fetch error as `"No farmers found"`.
   - `EkomilkCalibrationSection`: `After Value` omits `keyboardType="decimal-pad"`.
   - `MemberSponsoredAdSlot`: returns `null` (clean).
   - `(buyer)/profile.tsx`: static Help & Support modal; no Device Security entry link.
6. **Keyboard & Orientation Baseline**:
   - `KeyboardAvoidingView` appears **24** times across screens/components (runtime keyboard-overlap test still **`BLOCKED`**).
   - `screenOrientation="portrait"`, `supportsTablet: false`, `edgeToEdgeEnabled=true` (safe-area padding visual verification on Android 15/16 edge-to-edge **`BLOCKED`**).

## 2. Visual Checks Queued for Android Runtime (Prompt 2 Rerun / Prompt 5)
Small-screen overflow (`320–360 dp`), Marathi/Kannada glyph wrapping/clipping, font scaling (1.3×–1.5×), Android 15/16 edge-to-edge status/nav bar padding, touch target `< 48dp` verification, and dark-mode contrast checks (app forces `userInterfaceStyle: "light"`).
