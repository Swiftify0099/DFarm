# DFarm Customer Mobile App — Buyer Fresh Milk & `hasOwnShop` Business Rule Report (Prompt 3)

> **Critical Business Rule Tested**: Fresh milk is the Dairy's own product and **MUST remain available even when `hasOwnShop = false`**. `hasOwnShop` controls **additional dairy-shop products ONLY**.

## 1. Two-Case Parity Matrix Across All 4 Codebases

| Layer | CASE 1: `hasOwnShop = false` | CASE 2: `hasOwnShop = true` | Evidence |
|---|---|---|---|
| **Super Admin / Backend Config (`dairies.routes.ts:1309-1320`)** | Immutable via Dairy Admin (`400 HAS_OWN_SHOP_IMMUTABLE` — unstaged edit) | Super Admin explicitly passes boolean `hasOwnShop` on creation | `SOURCE VERIFIED` + `be-prompt2` (**4/4 PASS**) |
| **Dairy Admin Web (`DairyStoreProducts.tsx:142,438,472`)** | Shows `"Additional shop product management is disabled. Cow Milk and Buffalo Milk sales continue normally."` | Enables Dairy Store SKU CRUD | `SOURCE VERIFIED` |
| **Backend Catalog (`BuyerCatalogService.ts:54,125,297,347`)** | `listDairyMilkItems()` runs unconditionally; `DAIRY_STORE` blocked if `!hasOwnShop` | Returns Milk + Dairy Store + Central Store separated | `be-prompt3` (**3/3 PASS**) + `be-prompt4` (**3/3 PASS**) |
| **Customer Mobile Buyer App (`(buyer)/index.tsx:342`, `explore.tsx:317`)** | Fresh Milk **always visible**; `Dairy Store` chip/banner hidden; Central Store independent | Fresh Milk + Dairy Store + Central Store all visible & separated | Jest `buyer-ui-rules` (**5/5 PASS**), `prompt4` (**3/3 PASS**) |
| **Staff Mobile (`DairyStoreMobileView.tsx:91,368-369`)** | Displays `"Milk sales continue normally."` | Enables SKU management (missing offline guard / `categoryId` picker) | Jest `dairy-store-mobile` (**3/3 PASS**) |

## 2. Verdict on `hasOwnShop` Rule
- **Business Rule Compliance (Source + Unit + `pg-mem` Integration)**: **`PASS` / `PARTIALLY VERIFIED`** (disabling `hasOwnShop` does **NOT** hide or disable Fresh Milk ordering in backend, Dairy Admin web, or Customer Mobile!).
- **Live Dual-Dairy Android UI Check**: **`BLOCKED`** (requires 2 isolated synthetic `MILK_BUYER` accounts + Android device/AVD).
- **Buyer App Defects Affecting Production Experience**:
  - `BUG-P2-018` (`HIGH`): 9/10 `(buyer)` screens hardcoded English + `buyerFormat.ts` bypasses i18n.
  - `BUG-P2-019` (`HIGH`): Cart persists Web `localStorage` only (lost on Android restart!); Favorites memory-only.
  - `BUG-P2-015` (`HIGH`): 9 of the 12 modals missing `onRequestClose` live in `(buyer)` screens.
  - `CM-BUYER-CHK-002`: `ONLINE` payment unconfigured (`503 PAYMENT_PROVIDER_NOT_CONFIGURED`); subscriptions COD-only.
  - `CM-BUYER-ADDR-003`: Google Maps API key absent in `.env`.
  - `CM-BUYER-PROF-002`: Static Help modal & missing Device Security link.
