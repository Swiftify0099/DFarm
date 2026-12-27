# DFarm Member App — Pixel-Perfect Redesign & Feature Preservation Report

## 1. Branch, HEAD & Git Safety
- **Repository:** `Swiftify0099/DFarm`
- **Active branch:** `fix/category-aware-milk-measurement-parity` (up to date with `origin/main`)
- **HEAD commit:** `97085676` (`feat: add category-aware milk measurements, OCR fixes, and shared package definitions`)
- **Git safety:** No `reset`, `clean`, branch switch, commit, push, merge, rebase, or deploy executed. Pre-existing unrelated working-tree changes in `apps/dfarm-dairy-admin`, `services/backend`, `.env.example`, and `render.yaml` were left untouched (note: additional background edits appeared in `.env.example`, `render.yaml`, `apps/dfarm-dairy-admin/src/api/index.ts`, and `services/backend` OcrExtractionJobService/env during the session and were not touched by this task).

## 2. Scope & Reference Attachments Inspected
Following the user's explicit instruction (*"first attachment is for collacation app and second attach ment for home or dashbrod for member role dont change any other ok make pexal perfacation this ui"*):

| Screen | Reference Attachment | Status |
| --- | --- | --- |
| **Member Collection** (`/(main)/collection`) | `media_1798359707673_40c81126.jpg` (`941×1672`) | Redesigned to match reference |
| **Member Home / Dashboard** (`/(main)`) | `media_1798359707772_5406f2e3.jpg` (`852×1846`, exact `390×844` ratio) | Redesigned to match reference |
| **Shared Member Bottom Tab Bar** (`/(main)/_layout.tsx`) | Present on both attachments | Redesigned to match reference |
| **Khata** (`/(main)/ledger`) | None supplied | **Left unchanged** per user instruction |
| **Bills** (`/(main)/bills`) | None supplied | **Left unchanged** per user instruction |
| **Profile** (`/(main)/profile/*`, `security/devices`, `support`) | None supplied | **Left unchanged** per user instruction |

## 3. Design System Tokens Extracted & Applied
Centralized in `apps/dfarm-customer-app/src/components/member/memberTheme.ts` without any legacy forbidden colors (`#F7D6C1`, `#FFF7ED`, `#FFEDD5`, `#FFE9D6`, `#FFF9F5`, `#FED7AA`, `#1E293B`):
- **Screen Canvas:** Warm Cream `#FCF3E4` / Soft `#F8EFE0`
- **Cards:** Warm Ivory `#FFF9F2` / Pure `#FFFCF6`, border `#E7DECD`, radii `18dp` / `14dp`, controlled warm elevation
- **Hero Header:** Deep Forest `#073E27` / `#0B4930`, custom pasture photography with S-curve wave + sage-olive accent ribbon (`#CEDAA8` → `#B3BE3E`) melting into `#FCF3E4`
- **Total Footer Bar:** Deep Forest `#0B432B` with transparent brushed-steel milk can cutout
- **Sage Accents:** Header strip `#EDF2DA`, Date badge `#EFF4E2`, Wallet card `#DFE9C4` / `#C3D3A3`, Wallet icon `#066229`
- **Shift Pills:** Morning `#D9EED3` / `#144D23`, Evening `#DEEAF5` / `#1F496B`
- **Bottom Tab Bar:** `#FEFAF2` background, `#E6DFCF` top border, filled active `#0B432B` icon, `3dp` bottom underline indicator with generous clearance below Devanagari/Kannada descenders

### Custom Brand Assets Generated & Processed
Stored in `apps/dfarm-customer-app/assets/member/`:
- `member-hero-pasture.jpg` (`1170×450`, 103 KB) — dark forest-green left fade into golden-hour pasture with Holstein cows
- `member-cow.png` (`244×280`, 97 KB) — BFS flood-fill transparent cutout preserving opaque white fur
- `member-buffalo.png` (`300×244`, 84 KB) — BFS flood-fill transparent cutout of Murrah buffalo
- `member-milk-can.png` (`125×180`, 25 KB) — transparent stainless-steel milk can with cleared handle loops

## 4. Files Added & Modified (Strictly Customer App Member Scope)
### Added
- `apps/dfarm-customer-app/assets/member/member-hero-pasture.jpg`
- `apps/dfarm-customer-app/assets/member/member-cow.png`
- `apps/dfarm-customer-app/assets/member/member-buffalo.png`
- `apps/dfarm-customer-app/assets/member/member-milk-can.png`
- `apps/dfarm-customer-app/src/features/collection/memberCollectionAggregation.ts`
- `apps/dfarm-customer-app/src/components/member/memberTheme.ts`
- `apps/dfarm-customer-app/src/components/member/MemberIcons.tsx`
- `apps/dfarm-customer-app/src/components/member/MemberHeroHeader.tsx`
- `apps/dfarm-customer-app/src/components/member/MemberMilkSplitCard.tsx`
- `apps/dfarm-customer-app/src/components/member/MemberSponsoredAdSlot.tsx`
- `apps/dfarm-customer-app/src/test/member-home-collection-redesign.test.tsx`

### Modified
- `apps/dfarm-customer-app/src/app/(main)/_layout.tsx`
- `apps/dfarm-customer-app/src/app/(main)/index.tsx`
- `apps/dfarm-customer-app/src/app/(main)/collection.tsx`
- `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts` (added EN/MR/KN member keys; updated `farmerTabCollection.en` to `'Collection'`)
- `apps/dfarm-customer-app/src/test/phase4-5-module-shells-and-farmer-pass.test.tsx` (added `Image` and `expo-status-bar` test mocks matching `phase4-6`)

## 5. Data Integrity Fix & Functional Preservation
### Today's Collection Aggregation Fix (`memberCollectionAggregation.ts`)
Replaced `new Date().toISOString().split('T')[0]` + `.find(...)` (which used UTC date and dropped additional shifts/categories) with:
- Authoritative **`Asia/Kolkata` (IST)** business date (`getIndiaBusinessDateIso`).
- Full-day aggregation across **all** eligible records for that date (`aggregateMilkRecords`).
- Independent **Cow** vs **Buffalo** and **Morning** vs **Evening** buckets.
- Strict **mixed-unit protection**: never sums `KG` and `LITERS` together (`totalUnit: 'MIXED'`, `totalQuantity: null`, displays `—` with localized warning banner).
- Weighted FAT, SNF, and CLR ignoring null/zero missing readings; effective rate computed honestly without fabricating readings.
- Honest empty states (`—` and localized message) when no records exist.

### Preserved Functionality (Home, Collection & Navigation)
- **Home (`index.tsx`):** Greeting + full name, dairy & center subtitle, `DairySwitchModal`, realtime connectivity pill (`CONNECTED` vs `AUTO SYNC`), notification bell linking to `/(main)/security/devices` with live `unreadAlertsCount`, avatar linking to `/(main)/profile`, Test Face shortcut (`/(main)/profile/diagnostics`), face enrollment reminder banner (`/(main)/profile/update-face`), `OfflineSensitiveNoticeBanner`, Today's Cow/Buffalo/Total split card, FAT/SNF/Rate cards + conditional CLR strip, Khata wallet card (`currentBalance`, payable/due badge, `totalMilkEarnings`, `totalFeedDebits`, `totalOtherDeductions`, `View Details →` ledger), Recent Entries (real backend records with Morning/Evening badges — **no fake `Paid` badges**), Monthly Performance card, Quick Actions (Shift History / Statements / Face Sensor), pull-to-refresh, `useFocusEffect` refetch.
- **Collection (`collection.tsx`):** Back navigation, dairy switch modal, header date pill, inline 3-column filter bar (**Date Range:** Today, Last 7 Days, Last 30 Days, All Dates, Custom modal with `YYYY-MM-DD` validation; **Milk Type:** All/Cow/Buffalo; **Shift:** All/Morning/Evening), Cow/Buffalo/Total summary card + weighted FAT/SNF/Amount bar, interactive Morning/Evening Shift cards (tap toggles shift filter), `Entry List` / `Dairy Book` toggle, `Print` & `Export PDF` wired to real `exportMilkDiaryPdf`, `Collection History` rows + day-grouped Dairy Book slots, full Digital Receipt modal (Receipt #, biometric badge, Animal, Shift, Qty, FAT, SNF, CLR, Rate Chart version/axes, Rate, Amount, Certified Officer), pull-to-refresh, `useFocusEffect` refetch.
- **Navigation (`_layout.tsx`):** Exact 5 tabs (`index`, `collection`, `ledger`, `bills`, `profile`), hidden routes (`security/devices`, `support`), `useCustomerRealtimeSync()`, `canAccessRouteGroup` auth guard unchanged.
- **Ads Slot (`MemberSponsoredAdSlot.tsx`):** Confirmed via repo search that no backend Ads API exists in `services/backend`, `apps/dfarm-customer-app`, or `apps/dfarm-super-admin`. Implemented a clean boundary component that hides completely (`null`) when no eligible active campaign is supplied (no hardcoded cattle-feed ad or invented API). Enforces active flag, date window, dairy targeting, audience, placement, and single-slot display (one ad at a time).

### APIs, Query Keys, Offline, Auth & Security
- Zero changes to `api-client.ts`, `useCollection.ts`, `useLedger.ts`, `useBills.ts`, `useProfile.ts`, `useAuth.ts`, `useUnifiedAuth.ts`, `routeGuard.ts`, `useCustomerRealtimeSync.ts`, `milk-diary-export.ts`, `normalizers.ts`, or `src/offline/**`.

## 6. Localization Verification
- `phase4-6-localization-parity.test.ts` **passed**: 100% EN/MR/KN key parity, zero duplicates, exact placeholder parity, zero stray Latin tokens in MR/KN, every `t()` reference exists in `MESSAGES`.

## 7. Tests & Build Validation
| Check | Baseline | Final | Result |
| --- | --- | --- | --- |
| `npm run typecheck --workspace=apps/dfarm-customer-app` | Exit `0` | Exit `0` | **PASS** |
| Jest regression suites (12 existing + 1 new) | 12/12 suites (66 tests) | **13/13 suites (74 tests)** | **PASS** |
| `npm run lint --workspace=apps/dfarm-customer-app` | Script absent | Script absent | N/A (not configured in `package.json`) |
| `npx expo export --platform web` (to scratch dir) | Not run | 43 web bundles, 27 assets, Exit `0` | **PASS** |

## 8. Visual Verification (Live Expo Web Export in Headless Chromium)
Captured real rendered screenshots from the exported Expo Web bundle with Playwright-intercepted API payloads matching reference values (zero production code mocks or hardcoded demo data). Screenshots saved under `C:/Users/panka/.gemini/antigravity/brain/c566f712-9961-4def-aa9c-ffb1dfe72936/scratch/screenshots/`:
- `home-mr-390x844.png`, `home-en-390x844.png`, `home-en-390x844-full.png`
- `home-en-360x800.png`, `home-en-412x915.png`
- `collection-en-390x844-today.png`, `collection-en-390x844-7d.png`, `collection-en-390x844-full.png`
- `collection-mr-390x844-7d.png`, `collection-en-360x800-7d.png`, `collection-en-412x915-7d.png`

### Issues Caught & Fixed During Visual Review
1. **Inline `ListHeaderComponent={renderTopSection}` remount bug (`collection.tsx`):** Fixed by passing JSX element `renderTopSection()`, eliminating DOM detachment/flicker during refreshes.
2. **360dp Home card title truncation (`MemberMilkSplitCard.tsx`):** Added `adjustsFontSizeToFit minimumFontScale={0.78}` and tuned size to `15dp` so `"Today's Milk Delivery"` fits cleanly on one line at `360px`.
3. **Collection History & Shift card text clipping (EN & MR):** Tightened row column widths/cutout sizes and used concise `FAT` / `SNF` labels in compact rows/shift cards — zero truncation in EN and MR at both `360px` and `390px`.
4. **Collection 3-column filter bar clipping at `390px`:** Tightened pill padding/gaps so `Date Range | Milk Type | Shift` (`Today`, `All/Cow/Buffalo`, `All/Morning/Evening`) all display completely side-by-side on one row at `390px` and `412px` while remaining horizontally scrollable on narrow `360px` or longer Indic labels.
5. **Hero icon contrast & tab bar descender spacing:** Added subtle top-edge emerald scrim behind bell/avatar/calendar icons, enriched the olive-gold wave ribbon, and increased bottom tab bar height/underline clearance for Marathi/Kannada matras.

### Viewport Overflow Metrics
- `360×800`, `390×844`, `412×915` (EN & MR): `scrollWidth === innerWidth` (`overflows: false`), zero console/page errors.

## 9. Remaining Issues / Notes
- **Sponsored Ads Platform:** No backend Ads API or Super Admin campaign manager exists yet; `MemberSponsoredAdSlot` stays hidden (`null`) until built as a separate backend task.
- **Khata, Bills & Profile screens:** Intentionally left unchanged per the user's explicit instruction to redesign only Collection, Home, and the shared bottom tab bar.
- **Physical Android/iOS device screenshot:** Visual verification used the live exported Expo Web bundle in Chromium mobile viewports (`360×800`, `390×844`, `412×915`); testing on a physical Android/iOS device for native font metrics, shadow elevation, and status-bar safe-area insets is recommended before release.
- **Lint script:** `apps/dfarm-customer-app/package.json` defines no `lint` script.
