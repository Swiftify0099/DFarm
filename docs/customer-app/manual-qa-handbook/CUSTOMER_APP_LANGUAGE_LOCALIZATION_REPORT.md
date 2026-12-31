# DFarm Customer Mobile App — Language & Localization Report

> **Evidence Scope Notice**: Read-only AST & source audit on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app `apps/dfarm-customer-app`. All counts and line numbers are **`SOURCE VERIFIED`** (via TypeScript AST parsing of `MESSAGES` and JSX/props scans across all 50 `src/app/` files and 41 `src/components/` files).

---

## 1. Supported Languages & Dictionary Parity (`useCustomerLanguage.ts`)

- **File**: `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts` (4,715 lines, 303,210 bytes)
- **Type**: `export type CustomerLocale = 'en' | 'mr' | 'kn';` (L3)
- **Selector UI**: `src/components/LanguageSelectorBar.tsx` (86 lines) renders 3 pills: **`mr` (`मराठी`)**, **`en` (`English`)**, **`kn` (`ಕನ್ನಡ`)** with `testID="language-pill-${opt.code}"`.

| Metric | `en` (English) | `mr` (Marathi) | `kn` (Kannada) | Total / Notes |
|---|---:|---:|---:|---|
| Unique translation keys | **1,313** | **1,313** | **1,313** | **1,313** total properties, **0 duplicates**, **0 extra languages** |
| Missing keys | **0** | **0** | **0** | 100% key parity |
| Empty string values | **0** | **0** | **0** | — |
| Non-string values | **0** | **0** | **0** | — |
| `{placeholder}` mismatches vs `en` | — | **0** | **0** | Clean interpolation tokens |
| Wrong-script leaks (`kn` in `mr`, `mr` in `kn`) | — | **0** | **0** | Clean scripts |
| Latin-only values differing from `en` | — | **0** | **0** | — |
| 3+ consecutive English words (outside `{tokens}`) | — | **0** | **0** | — |
| Keys identical to `en` (no Indic script) | — | **3** | **3** | Intentional script-neutral keys (see below) |

**3 intentionally script-neutral keys** (matching `ALLOW_NO_INDIC_SCRIPT_KEYS` in `src/test/phase4-6-localization-parity.test.ts:51-55`):
1. `appBrandName` (L194): `"DDFarm"`
2. `farmerColFatSnfCol` (L3062): `"FAT / SNF"`
3. `farmerLedgerCowBuffBasis` (L3497): `"{total} ({cowLabel} {cow} / {buffLabel} {buff}) • {days} • {quality}"`

---

## 2. Persistence, Hydration & Fallback Behavior

| Aspect | Implementation | Evidence |
|---|---|---|
| **Zustand Store** | `useCustomerLanguageStore` (`useCustomerLanguage.ts:53-83`), default initial state `locale: 'en'`, `hasHydratedLocale: false` | `SOURCE VERIFIED` |
| **Native Persistence** | `expo-secure-store` key `ddfarm_preferred_locale` (`secure-storage.ts:27,374,389`); falls back to web helpers if `SecureStore` throws and DOM exists | `SOURCE VERIFIED` |
| **Web Persistence** | Plaintext `window.localStorage['ddfarm_preferred_locale']` — explicitly exempted from `scrubLegacyLocalStorageKey` (L79) & `safeDeleteWebItem` (L350) | `SOURCE VERIFIED` |
| **Logout Preservation** | `clearSession()` (`secure-storage.ts:647-668`) intentionally **preserves** `PREFERRED_LOCALE` | `SOURCE VERIFIED` |
| **Offline Policy Note** | `preferredLocale` allowlisted under `PROFILE_PREFERENCE_DRAFT` (`src/offline/security.ts:133`) | `SOURCE VERIFIED` |
| **Startup Hydration** | Fire-and-forget `void hydrateCustomerLocale();` in `src/app/_layout.tsx:100` and `src/app/index.tsx:15` (**does NOT block initial render** — brief English flash possible on cold start before hydration completes!) | `SOURCE VERIFIED` |
| **Fallback Rules** | `normalizeCustomerLocale()` defaults any invalid value to `'en'`. `translateMessage()` logs missing keys via `console.warn` in `__DEV__`, tracks them in `observedMissingTranslationKeys`, returns `'—'` for missing keys, falls back to `row.en` for blank values, and leaves unmatched `{tokens}` verbatim. | `SOURCE VERIFIED` |

---

## 3. Formatting Split: `i18n/formatters.ts` vs `buyer/buyerFormat.ts`

### 3.1 Localized Formatter (`src/features/i18n/formatters.ts`, 286 lines) — Used by Farmer & Staff
- `getIntlLocaleTag`: `'en-IN' | 'mr-IN' | 'kn-IN'`; `getIntlNumericLocaleTag`: `'en-IN' | 'mr-IN-u-nu-latn' | 'kn-IN-u-nu-latn'` (keeps Western Arabic digits).
- `formatLocalizedNumber`: deliberately uses `'en-IN'` across all locales so Indian lakh/crore grouping (`1,24,850.50`) stays uniform (CLDR `kn-IN` defaults to 3-digit grouping).
- `formatLocalizedCurrency`: `₹` prefix, Indian grouping, sign support.
- `formatLocalizedUnitLabel` / `formatLocalizedMilkQuantity`: strict `parseCertifiedMilkUnit` (`'KG' | 'LITERS' | null`, returns `'—'` if missing/`'MIXED'`). `mr`: `'किलो'`/`'लि'`/`'लिटर'`; `kn`: `'ಕೆ.ಜಿ'`/`'ಲೀ'`/`'ಲೀಟರ್'`; `en`: `'kg'`/`'KG'`/`'L'`/`'Liters'`.
- `formatLocalizedDistance`: `< 1 km` in `m`/`मी`/`ಮೀ`, else `km`/`किमी`/`ಕಿ.ಮೀ`.
- `formatLocalizedDate` / `Time` / `DateTime` / `MonthYear`: invalid/empty → `'—'`.

### 3.2 Hardcoded English Formatter (`src/features/buyer/buyerFormat.ts`, 165 lines) — **GAP**
Used by **8/10 `(buyer)` screens**, completely bypassing `formatters.ts` and `useCustomerLanguage.ts`:
- `formatRupees()`: no Indian comma grouping; returns `'Rate N/A'` when invalid.
- `formatOrderDate()`: hardcoded English month array (`'Jan'..'Dec'`), ignores active locale.
- `formatPackUnit()`: hardcoded `'1 Ltr'`, `'1 kg'`, `'ml'`, `'g'`.
- `formatOrderStatusLabel()`: hardcoded `'Pending Payment'`, `'Placed'`, `'Accepted'`, `'Preparing'`, `'Packed'`, `'Ready'`, `'Dispatched'`, `'Out for Delivery'`, `'Delivered'`, `'Cancelled'`, `'Rejected'`, `'Failed'`.
- `getStockBadgeInfo()`: hardcoded `'Out of Stock'`, `'Unavailable'`, `'Low Stock'`, `'In Stock'`.
- `getAddressDisplayTitle()` / `getAddressShortTag()`: hardcoded `'Current Address'`, `'Home'`, `'Office'`, `'Other'`.

---

## 4. Hardcoded English Strings Audit (All 50 `src/app/` + 41 `src/components/` Files)

### 4.1 Route Group Summary (`SOURCE VERIFIED` AST Scan)
| Route Group | Files | Imports `i18n`? | Hardcoded `JsxText` / Props Findings | Hardcoded `Alert.alert` | Status |
|---|---:|---:|---|---:|---|
| **`(auth)`** | 9 | 9/9 | **0** AST `JsxText` English literals (note: minor hardcoded inline validation/error strings in `staff-invite-activate.tsx` & `unified-verify-otp.tsx`) | 0 | Mostly localized |
| **`(onboarding)`** | 4 | 4/4 | **0** AST `JsxText` English literals | 0 (2 Alerts, both localized) | Localized |
| **`(main)` (Farmer)** | 11 | 10/11 (`_layout` skipped) | Minor leftovers: `collection.tsx` (7 hits incl. `"FAT:"`, `"SNF:"`, `"Rate Chart"` L1060), `index.tsx` (`"CLR"` L308), `profile/index.tsx` (`"English"` L411, `"DDFarm v1.0.0"` L439, `"OpenCV YuNet + SFace INT8 (ARM64)"` L444), `ledger.tsx` (`placeholder="e.g. 2500"` L716) | 0 (4 Alerts, all localized) | Mostly localized |
| **`(buyer)` (Buyer)** | **10** | **1/10** (`profile.tsx` for 2 keys only!) | **MAJOR GAP**: **176+ hardcoded `JsxText` & 35+ props across all 10 screens** — `addresses.tsx` (23 JSX/9 props), `cart.tsx` (11/4), `checkout.tsx` (24/2), `explore.tsx` (21/4), `index.tsx` (18/3), `notifications.tsx` (3/0), `orders.tsx` (28/3), `product/[source]/[id].tsx` (9/5), `profile.tsx` (16/3), `subscriptions.tsx` (28/2) | **3 hardcoded English** (`addresses.tsx:255`, `cart.tsx:78,85`) | **CRITICAL i18n GAP** |
| **`(staff)` (Staff shells)** | 9 | 8/9 (`module/[moduleId]` delegates) | `analytics.tsx` (18 JSX, 1 prop: `"Total Liters"`, `"Total KG"`, `"Date-Wise Milk Collection Trends"`, `"Milk Quality Analytics"`, `"Refresh"`), `more.tsx` (2 JSX, 2 props: `"Configuration"`, `"Next Shift"`, `"Refresh Shift Status"`, `"Open Configuration & Hardware"`), `scan.tsx` (`placeholder="RFID-00412"`) | 0 | Partially localized |
| **Root / Legal** | 6 | Delegates to `LegalPrivacyDeletionViews.tsx` (`i18n=true`) | `LegalPrivacyDeletionViews.tsx:318` `placeholder="DEL-YYYYMMDD-XXXXXX"`, `DFarmSplashScreen.tsx:155` `accessibilityLabel` | 0 | Mostly localized |

### 4.2 Component-Level Hardcoded English Hotspots (`src/components/`, 41 files, 0 `Alert.alert`)
| Component File | Hardcoded JSX Text | Hardcoded Props | Examples |
|---|---:|---:|---|
| `components/modules/RateChartsModuleView.tsx` | **53** | **65** | `"Capture: FAT On · SNF"`, `"Active Charts — COW:"`, `"Org-Wide"`, `title="Edit Draft"`, `title="Deactivate Override"` |
| `components/modules/MilkCollectionModuleView.tsx` | **51** | **6** | `"Center Context Conflict"`, `"Collection Closed Outside Shift Hours"`, `title="Clear Attempt"`, `title="Disconnect Analyzer"` |
| `components/modules/StockInventoryModuleView.tsx` | **30** | **27** | `"Select Feed Product"`, `"Recent Customer Feed Sales"`, `placeholder="Sugras Gold 50kg"` |
| `components/modules/DairyStoreMobileView.tsx` | **27** | **9** | `"Checking Dairy Store access..."`, `"Dairy Milk Offerings (Always Available)"`, `label="Shop Disabled"`, `placeholder="Search products or SKU..."` |
| `components/modules/BiometricsRfidSettingsModuleViews.tsx` | **16** | **3** | `"Global Capture v"`, `"Collection Closed Outside Shift Hours"`, `title="Refresh Shift Status"` |
| `components/analytics/AnalyticsCharts.tsx` | **14** | 0 | `"No collection trend data recorded..."`, `"Cow Milk ("`, `"Buffalo Milk ("`, `"Avg CLR"` |
| `components/modules/ReportsHubView.tsx` | **9** | **5** | `"Reports Hub"`, `"Loading farmers..."`, `"Connect to the internet to load live report previews..."` |
| `components/modules/EkomilkCalibrationSection.tsx` | **7** | **10** | `"Analyzer LCD display visually confirms Developer Mode state"`, `title="Confirm ON"` |
| `components/modules/HardwareDiagnosticsPanel.tsx` | **5** | **4** | `"Register Device / ESP32 BLE Bridge"` |
| `components/buyer/BuyerProductCard.tsx` | Uses `buyerFormat.ts` | — | Hardcoded English stock/rupee labels (`BuyerTabBar.tsx` properly uses `i18n`!) |
| Minor (`AdvancesModuleView`, `DeviceSecurityView`, `MemberHeroHeader`, `BuyerSellerEmblem`, `BillingPaymentsModuleView`, `BonusModuleView`, `FarmersModuleView`, `RetailDispatchModuleView`) | 1–2 each | 1–3 each | Date format placeholders `"YYYY-MM-DD"`, `"F-1042"`, `"FY 2025-26 Annual Bonus"` |

### 4.3 Dynamic Server Messages & Notifications
- Backend error strings and server notifications (`customer_notifications`, `buyer_notification_outbox`) are returned primarily in English without locale negotiation (`Accept-Language` not sent by `api-client.ts`).
- `src/face-ai/diagnostics.ts` `statusMessage` strings are hardcoded English.
- **Test coverage**: `phase4-6-localization-parity.test.ts` & `phase4-6-screens-formatting-security.test.tsx` verify dictionary parity and core Farmer/Staff screens; **no localization parity test covers `(buyer)` screens or the heavy Staff module views listed above**.
