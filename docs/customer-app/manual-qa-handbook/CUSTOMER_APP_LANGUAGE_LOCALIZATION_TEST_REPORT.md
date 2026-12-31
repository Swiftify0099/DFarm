# DFarm Customer Mobile App — Language & Localization Test Report (`en` / `mr` / `kn`)

> **Run ID**: `P2-CUSTOMER-20261231-1930` | Cross-referenced with Prompt 1 `CUSTOMER_APP_LANGUAGE_LOCALIZATION_REPORT.md`.

## 1. Executed Localization Test Results

| Test Suite / Check | Result | Scope |
|---|---|---|
| `phase4-6-localization-parity.test.ts` | **PASS (5/5)** | Trilingual `en`/`mr`/`kn` dictionary parity (`1,313 / 1,313 / 1,313`, `0` missing/empty/mismatches, `3` script-neutral keys), `SecureStore` persistence, localized formatting |
| `customer-operations.test.ts` | **PASS (4/4)** | Bilingual EN/MR/KN store & operations service parity |
| `account-deletion-compliance.test.tsx` | **PASS (4/4)** | Public deletion & privacy views in EN/MR/KN |
| `phase4-6-screens-formatting-security.test.tsx` | **`FAIL` (compile)** | Blocked by `BUG-P2-001` (`DairyStoreMobileView.tsx:15` static `ImagePicker`) |
| Maestro `01_splash_locale_and_login_smoke.yaml` & `05_public_legal_and_deletion.yaml` | `TEST CREATED` (`BLOCKED`) | Switch `mr` → `kn` → `en`, stop/relaunch persistence, legal deep links (`BUG-P2-005`) |

## 2. Verified Defects & Visual Risks

1. **`BUG-P2-018` (`HIGH`, `BASELINE ISSUE`) — Buyer Portal English-Only Gap**:
   - **9/10** `(buyer)` screens do not import `useCustomerTranslation`; **0/10** use `i18n/formatters.ts`.
   - `buyerFormat.ts` hardcodes English months, units, order statuses, stock badges, and ungrouped `₹` amounts.
   - **3 hardcoded English `Alert.alert`s**: `addresses.tsx:255`, `cart.tsx:78`, `cart.tsx:85`.
2. **Staff Module Hardcoded English Hotspots**: `RateChartsModuleView` (53 JSX / 65 props), `MilkCollectionModuleView` (51/6), `StockInventoryModuleView` (30/27), `DairyStoreMobileView` (27/9), `BiometricsRfidSettingsModuleViews` (16/3), `analytics.tsx` (18/1), `AnalyticsCharts` (14/0), `ReportsHubView` (9/5).
3. **`BUG-P2-029` (`MEDIUM`, `SUSPECTED`) — Cold-Start EN Flash**: Non-blocking `void hydrateCustomerLocale()` in `_layout.tsx:100` & `index.tsx:15` may briefly render English before `mr`/`kn` loads from `SecureStore`.
4. **Backend Messages / Notifications**: API error strings & `customer_notifications` / `buyer_notification_outbox` do not negotiate `Accept-Language`.
5. **Misleading Marathi/Kannada Reuse in `StockInventoryModuleView`**: `LEDGER_DEBIT` renders `opsLedAdjustCredit` label; `ONLINE` renders `opsPayMethodUpi` label (`BUG-P2-021`).
6. **Offline Language Persistence**: `SecureStore` (`ddfarm_preferred_locale`) on native / `localStorage` on web — preserved across `clearSession()` logout (needs Android restart confirmation in Maestro flow `01`).
7. **Visual Truncation / Wrapping / Font Scale**: **`BLOCKED`** — requires Android screenshots across `en`, `mr` (Devanagari), and `kn` (Kannada) on `360 dp` and `448 dp` screens.
