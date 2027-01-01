# DFarm Customer App Dashboard UX Audit

**Classification:** `SOURCE VERIFIED` | `TEST VERIFIED (Jest SSR)` | `ANDROID VISUAL QA: NOT VERIFIED`

## Design System Preserved
- Forest `#173F33` / `#245844`, Ivory `#F7F5EB`, Brass accents, and `MemberHeroHeader` / `MemberMilkSplitCard` preserved without an architectural rewrite.

## Clutter Removed from `(main)/index.tsx`
1. **Removed `Test Face` debug shortcut chip** (`farmerHomeTestFaceBtn`) from the top dairy selector row.
2. **Removed redundant `Face Sensor` quick action card** (`farmerHomeQuickSensor`) from the bottom Quick Actions row (sensor diagnostics remain cleanly under **Profile -> Account & Biometrics**).
3. **Removed heavy duplicate `Face Biometrics Not Enrolled` banner** from Home (optional face enrollment belongs in Profile/Security so Home stays clean).

## Improvements Added
1. **Added `Latest Bill Status` summary card** powered by `useBills()` showing latest cycle label, payment status badge (`PAID` / `PARTIALLY_PAID` / `UNPAID`), and remaining payable amount — tapping opens `/(main)/bills`.
2. **Honest Error / Retry Feedback:** If `isErrorCollections` or `isErrorLedger` is true, Home displays a tappable Retry error banner and displays `—` instead of silently showing `₹0.00` for the Khata balance.
3. **Clean Essential Content Retained:** Today's milk qty (Cow/Buffalo split), quality (FAT/SNF/CLR when present) & rate, Khata/Payable balance with milk credits/feed debits, recent entries (max 3), sync status indicator, monthly summary, and essential quick navigation (`Collection History`, `Bills & Statements`).
4. **Sponsored Ad Slot:** `MemberSponsoredAdSlot` hides completely when zero active campaigns exist (`member-home-collection-redesign.test.tsx` verified).

## Not Verified
- Visual layout, font scaling, overflow, and touch ergonomics on physical Android viewports: **NOT VERIFIED** (no Android emulator/device connected).
