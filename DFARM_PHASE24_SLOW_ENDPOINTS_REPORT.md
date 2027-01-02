# DFARM – PHASE 24: SLOW ENDPOINTS & BOTTLENECK REPORT

> [!IMPORTANT]
> **Measured Latency Status: `NOT MEASURED`.** Local backend (`:4000`) and isolated PostgreSQL staging are not running, and production (`https://dfarm-backend.onrender.com`) / live Supabase are strictly off-limits for synthetic traffic or `EXPLAIN ANALYZE`. All findings below are **static code-level query-complexity, I/O, and blocking estimates**, never fabricated p50/p95/p99 latencies.

---

## 1. Highest-Risk Slow Endpoints (Ranked by Static Server Work)

| Rank | Endpoint(s) | File:Line | Static DB / CPU Cost | Primary Bottleneck | Est. Load Class |
| --- | --- | --- | --- | --- | --- |
| 1 | `POST /api/v1/bills/generate`, `POST /api/v1/billing/periods/:periodId/generate` | `modules/billing/billing.service.ts:439-755` | **O(farmers × items)** — 1 tx per farmer + row-by-row INSERT/UPDATE loops (**~30,000+ round-trips** for 500 farmers × 60 collections) | Non-batched loop writes + missing `monthly_bills (customer_id, billing_period_id)` index | **P1 — Severe** |
| 2 | `GET /api/v1/buyer/checkouts` | `BuyerOrderService.ts:1072-1081` | **`1 + N × (2 + 3M)`** — for 50 checkouts × 2 seller orders = **401 SQL queries** (+ unindexed `buyer_refunds`, `buyer_payment_allocations`) | Nested sequential N+1 `getBuyerCheckoutDetail` + `hydrateSellerOrder` | **P0 — Critical** |
| 3 | `GET /api/v1/dairy-store/orders`, `GET /api/v1/platform/central-store/orders` | `BuyerOrderService.ts:1100-1130` | **`1 + 3N`** (`LIMIT 100`) = **301 concurrent SQL queries** via `Promise.all` | Unbounded fan-out saturates central pool **`max: 15`** | **P0 — Critical** |
| 4 | `POST /api/v1/collections/sync/bulk` (and `/bulk`, `/sync/bulk`) | `BulkCollectionSyncUseCase.ts:52,163-468` | **O(N)** up to 100 items × ~5–10 uncached lookups = **~500–1,000+ queries/batch** | No per-batch memoization of device/customer/measurementConfig/rate chart | **P1 — Severe** |
| 5 | `GET /api/v1/dairy-admin/centers/metrics` | `dairy-admin.routes.ts:593-775` | **`1 + 4N`** sequential queries (**101 queries** for 25 centers) | Per-center loop (`colRes`, `exRes`, `sessRes`, `stnRes`); `exRes` ignores filters | **P1 — High** |
| 6 | `POST /api/v1/identity/face/match` & `GET /api/v1/identity/face/templates` | `identity.routes.ts:69-84,538-549`, `BiometricInferenceService.ts:514` | **O(N) synchronous AES-256-GCM decrypt** of all templates + `Jimp.read` + ONNX inference on event loop | Event-loop blocking CPU + **amplified by Collection App 600ms storm (`P24-COL-001`)** | **P0/P1 — High CPU** |
| 7 | `GET /api/v1/dashboard/metrics` & `/api/v1/dashboard/summary` | `dashboard.routes.ts:18-524`, `CustomerParticipationService.ts:100-119` | **~20–25 sequential queries** across control + tenant DBs + unbounded customer fetch | Zero `Promise.all`, dup `organizations` & `serverTime`, fetches all approved customers even when `includeCustomers: false` | **P1 — High** |
| 8 | `GET /api/v1/buyer/catalog/search`, `/products/:ownership/:id`, `POST /api/v1/buyer/cart/refresh` | `BuyerCatalogService.ts:320-494`, `DairyStoreService.ts:249-380` | **Full table `SELECT *` (no `LIMIT`)** across central + tenant + milk tables; JS `.filter()`/`.find()`; `syncCentralCategoriesToTenant` writes on read! | Unbounded scan + write amplification on read path | **P1 — High** |
| 9 | `POST /api/v1/rate-charts/ocr-jobs` / `/ocr-extract` | `PdfPageRenderer.ts:246`, `OcrExtractionJobService.ts` | `@napi-rs/canvas` + `pdfjs-dist` + external LLM API + 16 MB JSON body | Heavy CPU + external latency (async job; SSE fallback polls every `1500ms`!) | **P2 — Heavy Async** |
| 10 | `GET /api/v1/reports/*` (PDF/XLSX exports) | `ReportSpreadsheetExporter.ts:328`, `ReportPdfGenerator.ts:200`, `reports.routes.ts` | `zlib.deflateRawSync`, `pdfkit`, 9 `COUNT(*)` sites, loop at `L2518`, missing indexes on `milk_collections` | Event-loop blocking sync compression + large aggregations | **P2 — Event Loop** |
| 11 | `GET /api/v1/super-admin/dashboard/metrics` | `PostgresSuperAdminRepository.ts:137-220` | **8 sequential** `COUNT(*)` / subquery round-trips | Could be 1 combined SQL query or `Promise.all` | **P2 — Medium** |
| 12 | `GET /api/v1/dairies/:id/database/*` & `/super-admin/tenants/:id/database/*` | `dairies.routes.ts:2835`, `super-admin.routes.ts:148,989`, `tenant-database.routes.ts:12` | **8–12 central DB queries in middleware alone** (double auth) | Duplicate `authenticate` + `::text` casts | **P1 — High** |
| 13 | `POST /api/v1/webhooks/buyer-payments` | `buyer-payment-webhook.routes.ts:19`, `BuyerPaymentService.ts` | Unindexed `provider_order_ref` & `checkout_id` lookups under lock | Seq scans extending row-lock hold time | **P1 — High (Scale)** |
| 14 | `GET /api/v1/health/ready` | `health.service.ts:34-101` | 1 PG `SELECT 1` + 1 Supabase REST HEAD + `getSafeHealthStatus()` | External Supabase HTTP round-trip on every readiness probe | **P2 — Medium** |
| 15 | Sync file I/O endpoints (`POST /dairy-store/products/:id/image`, `POST /support/tickets/:id/attachments`, billing statements) | `ProductImageStorage.ts:183,205`, `SupportAttachmentStorage.ts:133,234,255`, `durable-statement-storage.ts:32,117` | `fs.writeFileSync` / `fs.readFileSync` up to 5 MB (~6.7 MB base64 JSON) | Blocks Node.js event loop for all concurrent requests | **P2 — Event Loop** |

---

## 2. Deployment / Cold-Start Factor

- **`render.yaml`:** Render **free-tier** web service (`singapore`, Node `22.14.0`, `PORT=10000`, `healthCheckPath: /health/live`).
- Prior Phase 23.4 observations noted cold-start wakeups on Render free tier can exceed the Customer App's **`45s`** Axios timeout (`api-client.ts`) and Super Admin's **`15s`** `safeFetch` timeout (`client.ts:157`).
- Geographic RTT factor: Render `singapore` ↔ Supabase pooler `ap-northeast-2` (Seoul) adds cross-region RTT to **every single sequential DB query** (amplifying the 4–12 middleware queries and N+1 loops dramatically!).
  - *Illustration (not a measured latency):* If cross-region DB RTT is ~50–90 ms per sequential query, **8 sequential middleware queries alone = 400–720 ms** before handler logic even begins, and **401 sequential queries** on `/buyer/checkouts` would take **20–36 seconds**!

---

## 3. Loop-Await Hotspots Beyond Checkout/Billing

Static scan flagged additional sequential DB `await` loops inside:
- `RetailAndBulkMilkSalesService.ts`: lines `926, 1227, 1316, 1464, 1492, 2183, 2228` (7 loops)
- `AnnualBonusService.ts`: lines `1112, 1272, 1491, 2369, 2672` (5 loops)
- `batch.service.ts`: lines `458, 502, 1080` (3 loops)
- `MilkInventoryService.ts`: lines `458, 670` (2 loops)
- `payout.service.ts`: line `1170`
- `reports.routes.ts`: line `2518`
- `NotificationService.ts`: ~20–25 separate `withStrictOrgIdTransaction` calls per `enqueueNotification()` + sequential external FCM/WhatsApp HTTP calls (8s timeout each).

---

## 4. Measured vs Recommended Benchmark Next Step

To obtain real `p50 / p75 / p95 / p99` timings (isolated staging only — **never production**):
1. Spin up local PostgreSQL 17 container with migrations `001`–`090` + synthetic seed (e.g., 500 farmers, 25 centers, 50 checkouts × 2 seller orders, 100 dairy orders).
2. Run backend with `pg_stat_statements` + per-request SQL query counter middleware in staging.
3. Capture baseline timings for the 15 endpoints above before/after each Phase 25 fix PR.
