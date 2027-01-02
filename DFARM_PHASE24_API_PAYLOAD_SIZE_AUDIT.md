# DFARM – PHASE 24: API PAYLOAD SIZE & DATA TRANSFER AUDIT

**Evidence Basis:** **100% static source inspection.** Byte sizes are **`NOT MEASURED`** (no live HAR capture).

---

## 1. Transport-Level Compression, Memory & Caching Gaps (`P24-BE-011`)

| Layer | Current State | Impact | Recommendation (Preserve Compatibility) |
| --- | --- | --- | --- |
| **HTTP Compression (`gzip`/`brotli`)** | **NONE** (`compression` absent from `services/backend/package.json` & `app.ts`) | Every JSON list, report, rate chart matrix, and 128-D face embedding array transfers uncompressed (often 5×–10× larger over mobile networks!) | Add `compression` middleware (or verify Render/Cloudflare edge compression — note SSE `text/event-stream` must remain uncompressed / `x-no-compression`!) |
| **`rawBody` Memory Doubling (`app.ts:32-52`)** | `verify: (req, _res, buf) => { req.rawBody = buf }` attached to **ALL** JSON parsers (`1mb` & `16mb`) | Doubles peak heap allocation on every POST/PUT/PATCH (only `whatsapp-webhook.controller.ts:32` reads `req.rawBody`!) | Attach `rawBody` verify hook **only** on webhook routes (`/api/v1/webhooks/whatsapp`, `/api/v1/webhooks/buyer-payments`) |
| **Conditional Requests (`ETag` / `304`)** | Implemented **only** on `GET /api/v1/rates/sync` (`rate.routes.ts:214-291`) | Clients re-download unchanged `/rate-charts`, `/staff/centers`, `/measurement-config`, `/buyer/catalog/home` | Add SHA-256 weak/strong ETag + `304` on mostly-static config endpoints |
| **JSON Body Limit (`16mb`)** | Set on 8 route prefixes (`/rate-charts`, `/dairy-store`, `/platform/central-store`, `/support`, `/collections`, `/sync`, `/customers`, `/identification`) | High memory spike from base64 image uploads (~5 MB image → ~6.7 MB JSON body) in `CentralStoreProductsPage.tsx:114` & `DairyStoreProducts` | Move image/attachment uploads to `multipart/form-data` or presigned object storage URLs in a later phase |

---

## 2. Largest Unbounded / Over-Fetched Responses (Static)

| App / Endpoint | Location | Issue | Compatibility-Safe Fix |
| --- | --- | --- | --- |
| **Collection App** — `GET /identity/face/templates` | `HardwareContext.tsx:1127-1198`, `identity.routes.ts:69-84` | **Unpaginated** full dump of all farmers' 128-D float embeddings on every cold load | Add incremental `sinceVersion` / cursor sync + optional float32 base64 encoding (keep JSON compat flag) |
| **Collection App** — `GET /customers/directory-sync` | `client.ts:767-790` | Paginated (`250`/page), **but ignores `metaBefore` delta cursor** — re-downloads entire directory every cold load | Pass `since`/`version` cursor when local DB populated |
| **Collection App** — `GET /rate-charts`, `/devices`, `/rfid/dairy-debit`, `/sales/rates` | `HardwareContext.tsx:819-826,1962` | **Unpaginated** full downloads on cold load (all historical/draft charts fetched solely for Settings tab!) | Lazy-load full `/rate-charts` only on Settings tab; paginate `/devices` & `/rfid/dairy-debit` |
| **Customer App** — `GET /bills?includeItems=true` | `(main)/index.tsx`, `useBills.ts:15` | **Unbounded** bills + nested line items on Farmer Home solely to render `bills[0]` | Add `limit=1` / summary endpoint or pass `includeItems=false` on Home |
| **Customer App** — `GET /collection/history?pageSize=200&limit=200` | `useCollection.ts:27` | 200 rows fetched on Home to render Today + top 3 recent; duplicate `pageSize`/`limit` params | Request `pageSize=20` or dedicated today+recent slice for Home |
| **Customer App** — `GET /ledger/entries?pageSize=30` | `(main)/index.tsx:62` | Fetched on Home where result is **never rendered** | Gate via `includeEntries: false` |
| **Customer App** — `GET /buyer/checkouts` | `order-success.tsx:60`, `orders.tsx:81` | Up to 50 nested checkouts with hydrated seller orders, items, refunds & payments | Add `GET /buyer/checkouts/by-ref/:checkoutRef`; add pagination on Orders screen |
| **Customer App / Dairy Admin** — `GET /customers` | `ReportsHubView.tsx:547` (slices to 20!), `CustomerDirectory` + 9 dropdowns | **Unbounded** full farmer list (even in dropdown pickers!) | Server-side search (`limit=20`) + pagination for directory |
| **Dairy Admin** — `GET /bills`, `GET /payments` | `CustomerDetail.tsx:66-70,90-94` | Fetches **entire dairy's** bills & payments, filters by `customerId` in JS | Add/pass `?customerId=` server filter |
| **Dairy Admin** — `GET /dairy-admin/participation` | `Dashboard.tsx:203,928` | Unbounded JSON when expanded, UI silently runs `.slice(0, 50)` | Add server-side `limit`/`offset` |
| **Dairy Admin** — `GET /notifications`, `/collections/transactions`, `/ledger/entries`, `/feed/*`, `/sales*`, `/milk-inventory/*`, `/audit`, `/payroll*`, `/support/*` | 20+ modules (no pagination UI) | Completely **unbounded** payloads (and `/notifications` polled every 60s!) | Add cursor/offset pagination + `limit` defaults (`25`–`50`) |
| **Super Admin** — `GET /dairies`, `GET /super-admin/audit` | `DashboardPage.tsx:77,88` | Full unpaginated arrays downloaded just to render `.slice(0, 4)` | Pass `?limit=4` (or embed top 4 inside `/dashboard/metrics`) |
| **Super Admin** — `GET /dairies?status=draft_onboarding`, `GET /super-admin/alerts?status=open` | `AppLayout.tsx:22,29` | Full arrays downloaded on every route solely for `.length` badge count | Dedicated lightweight count endpoint or reuse `/dashboard/metrics` counts |
| **Super Admin** — 15+ list endpoints | `DairyListPage`, `AdminListPage`, `AlertsPage`, `HardwareInventoryPage`, `AmcManagementPage`, `CentralStoreProductsPage`, `CentralOrdersPage`, etc. | Unpaginated despite `ClayTable` supporting pagination | Wire `page`/`pageSize` end-to-end |
| **Backend** — `GET /dashboard/metrics` & `/summary` | `dashboard.routes.ts` | Returns **both** structured nested objects **and** flattened legacy top-level aliases (duplicate bytes) | Deprecate legacy aliases after client migration (keep backward compat in Phase 25) |
| **Backend** — `BuyerCatalogService.ts:320-494` | `/buyer/catalog/search`, `/products/:ownership/:id`, `/cart/refresh` | `SELECT *` full store tables (incl. unused columns) | Explicit column projections + SQL `WHERE id = ANY($1)` / `ILIKE` / `LIMIT` |
| **All Apps** — Redundant Request Headers | `api-client.ts`, `collection/client.ts`, `dairy-admin/client.ts`, `super-admin/client.ts` | 3 identical tenant headers (`X-Dairy-Id`, `X-Dairy-Tenant-Id`, `X-Organization-Id`) + `Content-Type: application/json` on `GET`/`DELETE` | Keep backend accepting all 3 for compat; standardize clients on 1 canonical header (`X-Dairy-Tenant-Id`) + omit `Content-Type` on bodyless requests |

*(Backward compatibility note: Do **not** remove legacy response fields or header aliases until all deployed client bundles — especially old Android APKs and cached PWAs — are confirmed migrated.)*
