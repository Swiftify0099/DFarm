# DFarm Dairy Admin — Updated Consolidated AI Bug Sheet (P2 + P3 = 32 Entries)

**दस्तऐवज क्रमांक:** Prompt 3 Report 8 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
## Summary
- **Total Entries:** **32** (**27** `CONFIRMED`, **3** `SUSPECTED`, **2** `BASELINE ISSUE`)
- **By Severity:** **CRITICAL: 1** | **HIGH: 7** | **MEDIUM: 15** | **LOW: 9**
- **Prompt 3 Upgrades:** `DA-BUG-005` (**CRITICAL**), `DA-BUG-014` (**HIGH**), `DA-BUG-015` (**HIGH**), `DA-BUG-023` (**MEDIUM**) upgraded from `SUSPECTED` → `CONFIRMED`!
- **7 New Entries in Prompt 3:** `DA-BUG-026`–`DA-BUG-032`.

| Bug ID | Func ID | Mod | Severity | Status | Description & Root Evidence | Source File(s) |
|---|---|---|---|---|---|---|
| `DA-BUG-001` | `DA-RFID-002..005` | `MOD-10` | **HIGH** | `CONFIRMED (P2+P3)` | UI blocks Assign/Unassign/Mark Lost/Debit Issue via non-existent MANAGE_RFID; P3 proved backend rfid:manage works (200/200/200) | `RfidManagement.tsx:24; permissions.ts` |
| `DA-BUG-002` | `DA-SHELL-001..010` | `MOD-03` | **HIGH** | `CONFIRMED (P2)` | No global React ErrorBoundary in App.tsx or AdminLayout.tsx; any render throw blanks entire shell | `App.tsx; AdminLayout.tsx` |
| `DA-BUG-003` | `DA-AUDIT-001` | `MOD-30` | **HIGH** | `CONFIRMED (P2)` | /audit blank screen crash on missing actorRole (.replace()) + unguarded .toLowerCase() + 8 hardcoded action filters | `AuditLogViewer.tsx:29-31, 58` |
| `DA-BUG-004` | `DA-FEED-001` | `MOD-23` | **HIGH** | `CONFIRMED (P2)` | /feed/inventory & /feed/sales blank screen crash on empty /feed/summary (.toFixed(2)) | `FeedInventory.tsx:900-942` |
| `DA-BUG-005` | `DA-DEV-003` | `MOD-26` | **CRITICAL** | `CONFIRMED (P3!)` | Upgraded from SUSPECTED to CONFIRMED! CENTER_MANAGER with empty centerId blocked Center A2 station (HTTP 200, db.is_blocked=true) | `dairy-admin.routes.ts:1149, 1192, 1260` |
| `DA-BUG-006` | `DA-PROFILE-008` | `MOD-05` | **MEDIUM** | `CONFIRMED (P2+P3)` | PATCH /dairies/:id/config returned 200 while silently ignoring hasOwnShop; no UI toggle post-creation | `dairies.routes.ts:1294; DairyProfile.tsx` |
| `DA-BUG-007` | `DA-FARMER-003` | `MOD-06` | **MEDIUM** | `CONFIRMED (P2)` | CustomerDetail infinite spinner on HTTP 404 (if (isLoading \|\| !customer) ignores isError) | `CustomerDetail.tsx` |
| `DA-BUG-008` | `DA-QUAL-001` | `MOD-14` | **MEDIUM** | `CONFIRMED (P2)` | /quality/analytics hidden orphan route (no sidebar link); chartData uses unfiltered readings & YAxis [3,10] clips CLR | `App.tsx:280; QualityAnalytics.tsx:43` |
| `DA-BUG-009` | `DA-LEGAL-002` | `MOD-02` | **MEDIUM** | `CONFIRMED (P2)` | React SPA /account-deletion is static info only (no OTP form); contact email d.farm.expart@gmail.com ("expart" typo) | `AccountDeletionPage.tsx:1-64` |
| `DA-BUG-010` | `DA-SHELL-006` | `MOD-03` | **MEDIUM** | `CONFIRMED (P2)` | Header shows "All Devices Synced" & Dashboard "All collection stations operational" when 0 devices exist | `Header.tsx; Dashboard.tsx:711` |
| `DA-BUG-011` | `DA-ORDER-005` | `MOD-25` | **MEDIUM** | `CONFIRMED (P2)` | Delivery Policy modal omits slots & freeDeliveryMinOrder; assigneeName state has no UI input | `DairyOrdersPage.tsx:52` |
| `DA-BUG-012` | `DA-STORE-001` | `MOD-24` | **MEDIUM** | `CONFIRMED (P2)` | React missing unique "key" prop console errors in DairyStoreProducts, ClayTable, ClaySelect | `DairyStoreProducts.tsx; ClayTable; ClaySelect` |
| `DA-BUG-013` | `DA-AUTH-004, DA-SHELL-001` | `MOD-01, MOD-03` | **MEDIUM** | `CONFIRMED (P2)` | Desktop /login tabs truncated; mobile 390×844 header truncates Dairy name to "(" | `Login.tsx; Header.tsx` |
| `DA-BUG-014` | `DA-LIVECOL-006` | `MOD-11` | **HIGH** | `CONFIRMED (P3!)` | Upgraded from SUSPECTED to CONFIRMED! With +0.5 FAT offset, Rate Preview sent fat=4 while Submit sent fatPercentage=4.5! | `LiveCollectionCounter.tsx:501-521` |
| `DA-BUG-015` | `DA-ORDER-003` | `MOD-25` | **HIGH** | `CONFIRMED (P3!)` | Upgraded from SUSPECTED to CONFIRMED! BuyerOrderService.confirmCodCollection updates Central DB only; NEVER mirrors COD inflow to Tenant dairy_cash_bank_entries | `BuyerOrderService.ts:1094-1131` |
| `DA-BUG-016` | `DA-ADV-001` | `MOD-17` | **MEDIUM** | `SUSPECTED` | Advances UI keeps role-based fallback alongside hasPermission() (verify live in Prompt 4) | `AdvancesManagement.tsx:50-58` |
| `DA-BUG-017` | `DA-SHELL-001` | `MOD-03` | **MEDIUM** | `SUSPECTED` | 17 legacy/non-canonical permission tokens in App.tsx/ReportsHub.tsx (verify override drift in Prompt 4) | `App.tsx; ReportsHub.tsx` |
| `DA-BUG-018` | `DA-DASH-001` | `MOD-04` | **LOW** | `CONFIRMED (P2)` | Dashboard INR Collection Value card renders DollarSign ($) icon next to ₹ | `Dashboard.tsx:27, 691` |
| `DA-BUG-019` | `DA-SHELL-007` | `MOD-03` | **LOW** | `CONFIRMED (P2)` | Empty Notifications drawer blank; api.notifications.markRead unused | `Header.tsx:167-182; api/index.ts:3156` |
| `DA-BUG-020` | `DA-LIVECOL-001` | `MOD-11` | **LOW** | `CONFIRMED (P2)` | SNF label wraps pushing input lower; literal markdown backticks shown in UI copy | `LiveCollectionCounter.tsx` |
| `DA-BUG-021` | `MOD-04..MOD-31` | `Multiple` | **LOW** | `CONFIRMED (P2)` | 19 unlabeled visible inputs + 1 unnamed visible button across 10 routes | `Multiple pages` |
| `DA-BUG-022` | `DA-SESSION-004` | `MOD-12` | **LOW** | `CONFIRMED (P2)` | No manual Open Collection Session button in web admin | `CollectionSessions.tsx` |
| `DA-BUG-023` | `DA-BILL-002` | `MOD-20` | **MEDIUM** | `CONFIRMED (P3!)` | Upgraded from SUSPECTED to CONFIRMED! Generate Fortnightly Bill modal defaults to hardcoded 01-11-2026..15-11-2026 ("Early November 2026") on 2026-12-31 | `BillingManagement.tsx` |
| `DA-BUG-024` | `DA-FEED-001, DA-AUDIT-001` | `MOD-23, MOD-30` | **LOW** | `CONFIRMED (P2)` | /feed/sales alias opens default Products tab; Audit dropdown has 8 legacy hardcoded actions | `App.tsx; AuditLogViewer.tsx` |
| `DA-BUG-025` | `DA-RATE-004` | `MOD-15` | **LOW** | `BASELINE ISSUE (P2)` | Vitest ocr-network-and-upload.test.tsx:322 positional selector drift (selects[1] is now ocrTargetAxesMode) | `ocr-network-and-upload.test.tsx:279,322` |
| `DA-BUG-026` | `DA-HR-006` | `MOD-29` | **MEDIUM** | `CONFIRMED (P3!)` | NEW: Payroll salary disbursement writes to employee_salary_payments only; NEVER mirrors outflow to dairy_cash_bank_entries (Cash & Bank Book gap) | `payroll.service.ts:559-680` |
| `DA-BUG-027` | `DA-CASHBOOK-001` | `MOD-22` | **HIGH** | `CONFIRMED (P3!)` | NEW: unified-dairy-operations.test.mjs:572 FAIL — Cash & Bank Book totalCashIn returned 600 instead of 1400 (₹800 manual advance recovery cash inflow missing!) | `reports.routes.ts:1455; AdvanceService.ts:1215` |
| `DA-BUG-028` | `DA-LIVECOL-003` | `MOD-11` | **LOW** | `CONFIRMED (P3!)` | NEW: Gorilla GOR-UI-02 — double-click Save Milk Collection dispatched 2 POST requests (button not disabled during isPending; backend protected by createStableIdempotencyKey) | `LiveCollectionCounter.tsx:360, 416` |
| `DA-BUG-029` | `DA-RATE-001` | `MOD-15` | **MEDIUM** | `CONFIRMED (P3!)` | NEW: rate-chart-schema-42703.test.mjs FAIL — Error: column "rc.axes_mode" does not exist on pre-059 tenant DB (backward-compat regression) | `rate-chart-schema-42703.test.mjs` |
| `DA-BUG-030` | `DA-RATE-004` | `MOD-15` | **LOW** | `BASELINE ISSUE (P3!)` | NEW: three-critical-bugs-regression.test.mjs — unresolved promise ("Promise resolution is still pending but the event loop has already resolved") in Vision OCR 402 test | `three-critical-bugs-regression.test.mjs:510,628` |
| `DA-BUG-031` | `DA-FARMER-003` | `MOD-06` | **MEDIUM** | `CONFIRMED (P3!)` | NEW: Gorilla GOR-UI-06 — when API returns empty array [] for invalid customer ID, CustomerDetail renders fake fallback "C-101 \| COW Milk \| +91 \| ₹0" instead of Not Found | `CustomerDetail.tsx` |
| `DA-BUG-032` | `DA-FARMER-001` | `MOD-06` | **MEDIUM** | `SUSPECTED (P3!)` | NEW: POST /api/v1/customers/register returned create=201 AND dup=201 for identical mobile number (verify whether idempotent upsert returning same ID or duplicate row created) | `customers.routes.ts:680` |
