# Dairy Admin Duplicate Menu, Route & Functionality Audit

**Classification:** `SOURCE VERIFIED` | `TEST VERIFIED (Vitest menu/permission tests)`

## Inventory of Inspected Entries

| Menu / Module / Route | Component / Handler | Role / Permission | Classification | Recommendation |
|---|---|---|---|---|
| Sidebar: `Feed & Stock Inventory` -> `/feed/inventory` | `FeedInventory.tsx` (default `products` tab) | `feed:manage`, `feed:sale`, `feed:read` | **PRIMARY** | Keep. Only Feed entry in `Sidebar.tsx`. |
| Route: `/feed/sales` | `FeedInventory.tsx` (opens `sales` tab via `location.pathname.includes('/feed/sales')`) | `feed:sale`, `feed:manage` | **INTENTIONAL ROUTE ALIAS** | Keep — allows deep-linking directly to the Sales tab without duplicating Sidebar menus. |
| Mobile Bottom Nav (`AdminLayout.tsx`, `lg:hidden`) | Links to `/dashboard`, `/collection/live` or `/register`, `/feed/inventory`, `/milk-sales`, `/advances`/`/reports` (max 5) | Permission-filtered | **INTENTIONAL RESPONSIVE NAV** | Keep — never remove responsive mobile navigation. |
| Sidebar: `Buyer Management` -> `/customers/buyers` | `BuyerManagement.tsx` (`/api/v1/customers/buyers`) | `customers:buyer_read`, `customers:buyer_manage` | **DISTINCT (Consumer B2C `MILK_BUYER`)** | Keep — rename label/tooltip if helpful to clarify "Consumer Milk Buyers". |
| `/milk-sales` -> `Plants & Unions` tab | `MilkSalesAndDispatch.tsx` (`/api/v1/sales/bulk-buyers`) | `dispatch:read`, `dispatch:manage`, `sales:read` | **DISTINCT (Bulk Tanker Buyers)** | Keep — separate entity & DB tables from B2C buyers. |
| `services/backend/src/presentation/routes/dashboard.routes.ts` | Mounted at `/api/v1/dashboard` | `reports:dairy_read`, `dairy:read_staff`, `collections:view_all`, `billing:read` | **PRIMARY** | Keep (upgraded in Phase 22). |
| `services/backend/src/modules/dashboard/dashboard.{routes,controller,service}.ts` | **NOT MOUNTED** anywhere in `app.ts` / `routes/index.ts` | N/A (dead code) | **UNWANTED DUPLICATE (DEAD)** | Do **not** mount. Contains broken SQL (`cla.account_type`, `balance_amount`, UTC date, silent catch -> `0`). Candidate for removal in a dedicated cleanup PR. |
| `services/backend/src/presentation/routes/index.ts`: `/collections` AND `/collection` | `collectionRoutes` | Same auth | **INTENTIONAL API ALIAS** | Keep — Customer App uses `/api/v1/collection/history`. |
| `services/backend/src/presentation/routes/dairy-sales.routes.ts`: `/retail/:saleId/payments` AND `/pay` | `handleRetailPayment` | Same auth | **INTENTIONAL API ALIAS** | Keep for client compatibility. |

## Verification
- `buyer-menu-and-permissions.test.tsx`: **9/9 PASS** (role permissions, `hasOwnShop` independence, Marathi label rendering).
- Zero legitimate routes or responsive navigation entries were deleted.
