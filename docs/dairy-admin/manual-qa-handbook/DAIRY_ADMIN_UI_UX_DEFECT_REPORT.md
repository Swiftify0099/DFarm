# DFarm Dairy Admin — UI/UX, Responsive & Accessibility Report

**दस्तऐवज क्रमांक:** Prompt 2 Report 5 of 10 (DFarm Dairy Admin Industrial QA — AI Testing & Playwright Automation)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**QA Target:** `local` (`http://localhost:5174`, **Fail-Closed Mock Sandbox**; `DFARM_QA_ALLOW_LIVE=false`, `DFARM_QA_ALLOW_LIVE_WRITES=false`, `DFARM_QA_ALLOW_EXTERNAL_ACTIONS=false`)  
**Safety Notice:** Vite proxy defaults to `https://dfarm-backend.onrender.com` (live production) while local backend port `4000` is down. **ALL** `/api/v1/**` calls were strictly intercepted by Playwright `page.route()` mocks (**0 external leaks across 283 recorded requests**). **Live Backend/DB execution = `BLOCKED`** for Prompt 3.

---
## 1. Responsive Overflow Matrix (18 Checks — `scrollWidth - clientWidth`)
- **Total Checked:** **18** (3 viewports × 6 key routes) | **Horizontal Overflows (`> 0px`):** **0**

| Viewport | Route | scrollWidth | clientWidth | Overflow (px) |
|---|---|---|---|---|
| `desktop` | `/dashboard` | 1440 | 1440 | **0** |
| `desktop` | `/customers/directory` | 1440 | 1440 | **0** |
| `desktop` | `/collection/live` | 1440 | 1440 | **0** |
| `desktop` | `/billing` | 1440 | 1440 | **0** |
| `desktop` | `/dairy-store/products` | 1440 | 1440 | **0** |
| `desktop` | `/dairy-store/orders` | 1440 | 1440 | **0** |
| `tablet` | `/dashboard` | 768 | 768 | **0** |
| `tablet` | `/customers/directory` | 768 | 768 | **0** |
| `tablet` | `/collection/live` | 768 | 768 | **0** |
| `tablet` | `/billing` | 768 | 768 | **0** |
| `tablet` | `/dairy-store/products` | 768 | 768 | **0** |
| `tablet` | `/dairy-store/orders` | 768 | 768 | **0** |
| `mobile` | `/dashboard` | 390 | 390 | **0** |
| `mobile` | `/customers/directory` | 390 | 390 | **0** |
| `mobile` | `/collection/live` | 390 | 390 | **0** |
| `mobile` | `/billing` | 390 | 390 | **0** |
| `mobile` | `/dairy-store/products` | 390 | 390 | **0** |
| `mobile` | `/dairy-store/orders` | 390 | 390 | **0** |

## 2. Visual, UX & Accessibility Defects Observed (Screenshot-Verified)
1. **`DA-BUG-013` (MEDIUM, Desktop & Mobile):** `Login.tsx` truncates tab labels (`"Dairy Staff / A..."`, `"Farmer / Milk ..."`) at `1440×900`; Mobile `390×844` header truncates Dairy name to a single `"("` sliver (`01-unified-context-picker.png`, `04-mobile-_dashboard.png`).
2. **`DA-BUG-018` (LOW):** `Dashboard.tsx:691` uses `DollarSign` (`$`) icon next to INR `₹21,866`!
3. **`DA-BUG-020` (LOW):** `LiveCollectionCounter` SNF label wraps to 2 lines pushing input box down out of alignment with Qty/FAT/CLR; raw markdown backticks shown in user copy (`02-live-collection.png`).
4. **`DA-BUG-019` (LOW):** Empty Notifications drawer renders blank box (`02-notifications-drawer-empty.png`).
5. **`DA-BUG-010` (MEDIUM):** Header says `"All Devices Synced"` and Dashboard says `"All collection stations operational"` when `0` devices exist.
6. **`DA-BUG-021` (LOW, A11y):** **19 unlabeled visible inputs** & **1 unnamed visible button** across 10 routes: `/support` (4 inputs), `/rate-charts` (3), `/hr/employees` (3), `/customers/directory` (2 + 1 btn), `/collection/register` (2), `/dashboard` (1), `/customers/buyers` (1), `/quality/analytics` (1), `/advances` (1), `/devices` (1).
7. **Theme Inconsistency (Source + Visual):** Older pages/spinners/buttons mix legacy orange (`#FF6A00`) with heritage green (`#173F33`).
8. **Console Key Warnings (`DA-BUG-012`):** Missing React `key` prop warnings in `DairyStoreProducts`, `ClayTable`, `ClaySelect`.
9. **Note on `fixed bottom-0` Mobile Nav:** Mobile quick-nav bar renders properly pinned in interactive viewport (appears mid-scroll only in full-page stitched screenshot — NOT counted as a bug!).
