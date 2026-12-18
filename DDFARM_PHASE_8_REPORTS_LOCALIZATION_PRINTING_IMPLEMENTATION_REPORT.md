# DDFarm Phase 8 — Advanced Reports, Localization & Printing Implementation Report

**Repository:** `Swiftify0099/DFarm`  
**Branch:** `feat/unified-dairy-operations-platform`  
**Base Verified HEAD:** `f4fa0697c7d80863217a500969c447015007f952` *(unchanged — zero commits/pushes)*  
**Report Generated:** `2026-12-18 09:55 IST` (`2026-12-18T04:25:00Z`)  
**Previous Phase Report Preserved:** `DDFARM_PHASE_7_WEB_INTEGRATION_IMPLEMENTATION_REPORT.md`  
**Final Verdict:** **`CONDITIONAL PASS`**

> **Verdict Rationale:** All Phase 8 deliverables — authoritative Owner & Operations reports (Gates 8.1–8.2), all 8 Farmer Statements & Documents with PII masking (Gate 8.3), Unicode A4 Portrait/Landscape PDF generation with visually verified Marathi Devanagari & Kannada rendering (`C:\Windows\Fonts\Nirmala.ttc`, Gate 8.4), zero-dependency OOXML multi-sheet Excel (`.xlsx`) & UTF-8 BOM formula-safe CSV exports (Gate 8.5), Chromium-verified CSS `@media print` A4/mobile document print layouts without blank pages or clipped tables (Gate 8.6), 100% EN/MR/KN localization parity across Backend (`123` keys), Dairy Admin Web (`112` keys), and Expo Customer Mobile/Web (`1,189` keys) (Gate 8.7), strict `KG` vs `LITERS` & paid/unpaid/cancelled accuracy (Gate 8.8), and RBAC/SQL center-isolation/offline/storage boundary enforcement (Gate 8.9) — compiled cleanly and passed **all post-final-edit automated suites** (**178/178** backend tests across **28** files, **45/45** Dairy Admin Vitest, **105/105** Expo Customer Jest, **41/41** Collection PWA Vitest with `0`-byte diff, **4/4** Super Admin Vitest, Expo Web & Android Hermes production bundles, and real Chromium Playwright E2E print/export verification).  
> The verdict is **`CONDITIONAL PASS`** rather than unconditional `PASS` because: (1) local Docker Desktop PostgreSQL engine (`docker-desktop` WSL2 state `Stopped`, `dockerDesktopLinuxEngine` named pipe absent, `DATABASE_URL`/`TEST_POSTGRES_URL` unset, and no local `psql`) was unavailable in this sandbox, so backend suites executed against live Express HTTP + **`pg-mem`** rather than live PostgreSQL 17.12 RLS; (2) native iOS/Android physical `expo-file-system` preview rendering was verified via Jest mocks and Android Hermes compilation rather than a physical device; and (3) Linux Noto Sans Indic font fallbacks (`NotoSansDevanagari-*`, `NotoSansKannada-*`) are wired for container deployment while Windows `Nirmala.ttc` was visually rendered and inspected in this sandbox.

---

## 1. Initial Git State

- **Initial verified workspace baseline (recorded in Phase 7.1):**
  - Repository: `Swiftify0099/DFarm`
  - Branch: `feat/unified-dairy-operations-platform`
  - Verified HEAD: `f4fa0697c7d80863217a500969c447015007f952`
  - Initial workspace changes: `71` tracked modified files | `5` untracked files | `apps/dfarm-collection-app` diff: `0` bytes
  - All Phase 7 modified files, all `5` existing untracked files, and `DDFARM_PHASE_7_WEB_INTEGRATION_IMPLEMENTATION_REPORT.md` were preserved untouched.

---

## 2. Report Inventory (Gate 8.0)

Before implementing Phase 8, an audit of `services/backend/src/presentation/routes/reports.routes.ts`, legacy `modules/reports` (excluded in `tsconfig.json`), existing PDF generators (`bills.routes.ts`, `payments.routes.ts`, `bonus.routes.ts`, `AnnualBonusService.ts`, `milk-diary-pdf.generator.ts`), `apps/dfarm-dairy-admin`, and `apps/dfarm-customer-app` identified gaps in center scoping (`reports.routes.ts`), Unicode Indic fonts (`PDFKit` Helvetica fallback), client-side `.csv` workarounds, truncated Web reports, and missing `.xlsx` / `.pdf` / Print A4 flows. Post-Phase 8 status:

| Report / Document | Backend API | Web UI (`dfarm-dairy-admin`) | Mobile/Web (`dfarm-customer-app`) | Export (PDF / XLSX / CSV / Print) | Post-Phase 8 Status |
|---|---|---|---|---|---|
| Daily Collection Register | `/api/v1/reports/collections` (SQL center-scoped, KG vs L) | `ReportsHub` (`daily-collection`) | `Analytics` (`parseCollectionsReportPayload`) + Milk Diary | PDF, XLSX, CSV, A4 Print (EN/MR/KN) | **Complete** |
| Shift Summary (Morning / Evening / Kiosk) | `/api/v1/reports/shift-summary` | `ReportsHub` (`shift-summary`) | `Analytics` (`repShiftSummaryName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Period Collection (Daily / Monthly / Yearly) | `/api/v1/reports/period-collection` | `ReportsHub` (`period-collection`) | `Analytics` (`repPeriodSummaryName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Center-Wise Collection & Performance | `/api/v1/reports/center-performance` | `ReportsHub` (`center-performance`) | `Analytics` (`repCenterPerfName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Farmer-Wise Collection & FAT/SNF/Unit Breakdown | `/api/v1/reports/farmer-collection` | `ReportsHub` (`farmer-collection`) | `Analytics` (`repFarmerCollName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Dairy Income, Expenditure & P&L | `/api/v1/reports/profit-loss` (SQL center-scoped, explicit `PARTIAL` completeness) | `ReportsHub` (`profit-loss` + OpEx modal + Partial Banner) | `Analytics` (`parseProfitLossPayload`) | PDF, XLSX, CSV, A4 Print | **Complete** *(marks `PARTIAL` if OpEx/COGS absent — never fabricates expenses)* |
| Billing Obligations & Monthly Bill Status | `/api/v1/reports/billing-obligations` (Paid/Unpaid/Cancelled) | `ReportsHub` (`billing-obligations`) + `BillingManagement` | `(main)/bills` (PDF & Print per bill) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Cash & Bank Book Movement | `/api/v1/reports/cash-bank-book` (Org-wide, parameterized SQL) | `CashBankBook` + `ReportsHub` (`cash-bank-book`, `requireOrgWide`) | Gated by `ORG_WIDE_RESTRICTED_REPORTS` | PDF, XLSX, CSV, A4 Print | **Complete** *(Restricted by org-wide permission on center-bound staff)* |
| Farmer Outstanding Balance Summary | `/api/v1/reports/farmer-outstanding` | `ReportsHub` (`farmer-outstanding`) | `(staff)/analytics` (`restrictedReports`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Advances & Recoveries Register | `/api/v1/reports/advances` (center-scoped) | `AdvancesManagement` + `ReportsHub` (`advances`) | `(main)/ledger` + `FARMER_DOCUMENT` | PDF, XLSX, CSV, A4 Print | **Complete** |
| Annual Bonus Analytics & Statements | `/api/v1/reports/bonus` & `/api/v1/bonus/my/:id/pdf` | `ReportsHub` (`#21` Period/Center/Failure/Reversed) + `FarmerPortal` | `(main)/ledger` (`BONUS` tab + PDF) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Retail Sales & Bulk Plant Dispatch | `/api/v1/reports/milk-sales` | `MilkSalesAndDispatch` + `ReportsHub` (`milk-sales-dispatch`) | `(staff)/analytics` (`restrictedReports`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Feed Inventory Valuation & Sales/Stock Movements | `/api/v1/reports/feed` (uses `stock_movements` + WAC) | `ReportsHub` (`feed-inventory`) | Online module shell | PDF, XLSX, CSV, A4 Print | **Complete** |
| Staff Activity, Device Health & Sync Status | `/api/v1/reports/staff-activity`, `/reports/device-health` | `ReportsHub` (`staff-activity`, `device-health`) | `(staff)/analytics` (`restrictedReports`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Pending Approvals Queue | `/api/v1/reports/pending-approvals` | `ReportsHub` (`pending-approvals`) | `Analytics` (`repPendingApprName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Rate Charts & Published Version History | `/api/v1/reports/rate-charts` | `ReportsHub` (`rate-charts`) | `Analytics` (`repRateChartsName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Farmer Registration Directory (PII-Masked) | `/api/v1/reports/registration-directory` | `ReportsHub` (`registration-directory`) | `Analytics` (`repRegDirName`) | PDF, XLSX, CSV, A4 Print | **Complete** |
| Security & Export Audit History | `/api/v1/reports/audit-history` | `AuditLogViewer` + `ReportsHub` (`audit-history`) | Org/Audit permission gated | PDF, XLSX, CSV, A4 Print | **Complete** |
| Official Farmer Statements & Docs (8 Types) | `/api/v1/reports/farmer-documents/:docType` | `FarmerPortal` + `ReportsHub` (`FARMER_DOCS`) | `(main)/ledger` Modal + `(main)/bills` Modal | PDF, XLSX, CSV, A4 Print | **Complete** |

---

## 3. Implemented Reports (Gates 8.1 & 8.2)

### Owner, Business & Operations Reports (`/api/v1/reports/*`)
Implemented in `ReportingService.ts`, `ReportDocumentAdapters.ts`, and `presentation/routes/reports.routes.ts` (every route enforces `authorizeCenterScopedReportRequest` + `?format=json|pdf|xlsx|csv&locale=en|mr|kn` + `Cache-Control: no-store` + non-PII `audit_logs` on export):
- **Dairy Performance:** Daily Collection (`/collections`), Morning/Evening & Kiosk Shift Summary (`/shift-summary`), Period Collection (`/period-collection?granularity=daily|monthly|yearly`), Center-Wise Performance (`/center-performance`), Farmer-Wise Collection with Cow/Buffalo & FAT/SNF/Unit breakdown (`/farmer-collection`).
- **Business Performance:** Profit & Loss with completeness tracking (`/profit-loss`), Billing Obligations & Monthly Bill Status (`/billing-obligations`), Org-Wide Cash & Bank Book (`/cash-bank-book`), Farmer Outstanding Balances (`/farmer-outstanding`), Advances & Recoveries (`/advances`), Annual Bonus Analytics (`/bonus`), Retail & Bulk Milk Dispatch (`/milk-sales`), Feed Inventory Valuation & Movements (`/feed`).
- **Operations & Governance:** Staff Activity (`/staff-activity`), Device Health & Sync Status (`/device-health`), Pending Approvals (`/pending-approvals`), Rate Charts Version History (`/rate-charts`), Masked Farmer Directory (`/registration-directory`), Audit History (`/audit-history`).

*(Staff/center-specific report filtering and SQL isolation controls are detailed in Section 11.)*

---

## 4. API & Database Contracts

During Phase 8 integration testing against `pg-mem` and migration SQL verification (`supabase/migrations/*.sql`), the following schema contracts were verified and aligned cleanly:
- **`milk_collections`:** Uses `business_date`, `shift_type`, `measurement_unit` (`'KG' | 'LITERS'`), `clr_density`, `rate_chart_version_id`. Never adds `KG` + `LITERS`; excludes & counts unknown units (`unknownUnitCount`).
- **`billing_periods`:** Joined on `bp.id = mb.billing_period_id` using **`bp.period_name`** *(fixed from an initial `bp.name` mismatch caught during test verification)*.
- **`monthly_bills` & `customer_payouts`:** Excludes `CANCELLED` bills from remaining payable totals (`CASE WHEN ... > 0 THEN ... ELSE 0 END` replacing `GREATEST` for `pg-mem` + PG compatibility); `customer_payouts` includes `linked_bill_id` (`059`) and masked `bank_account_mask`.
- **`customers`:** Selects `c.bank_ifsc_code AS bank_ifsc`, `c.bank_account_mask`, `c.bank_verification_status`, and resolves farmer identity via `c.id = $2 OR c.global_customer_id = $2` *(omits `c.auth_user_id` absent in offline DDL and excludes encrypted Aadhaar/biometric columns)*.
- **`customer_ledger_accounts` & `ledger_transactions`:** Reads `current_balance, updated_at` from `customer_ledger_accounts` (`009`) and computes authoritative credit/debit/milk/payout/advance subtotals directly from `ledger_transactions` (`transaction_type`, `direction`, `reference_entity`, `reference_id`).
- **`annual_bonus_allocations` / `schemes` / `periods`:** Uses `LEFT JOIN annual_bonus_periods abp ON abp.id = abs.period_id` with `COALESCE(abp.financial_year, abs.financial_year)` (`064`, `070`).
- **`audit_logs`:** On Farmer self-service exports, `user_id` (`REFERENCES users(id)`) is stored cleanly as `NULL` with `entity_id = customerId` and non-PII `metadata` (`docType`, `format`, `locale`, `actorRole`, `referenceNumber`), preventing FK failures in PostgreSQL and `pg-mem`.
- **`/reports/cash-bank-book`:** Parameterized `$1`, `$2`, `$3` SQL date filters replacing previous string interpolation.

---

## 5. Farmer Document Types (Gate 8.3)

Served uniformly by `/api/v1/reports/farmer-documents/:docType` (`?format=json|pdf|xlsx|csv&locale=en|mr|kn&fromDate=...&toDate=...&recordId=...`) and integrated into:
- **Dairy Admin Web:** `FarmerPortal.tsx` (approved farmers only; `PENDING_APPROVAL` farmers stay restricted) + `ReportsHub.tsx` (`FARMER_DOCS` section).
- **Expo Customer Mobile/Web:** `(main)/ledger.tsx` ("Official Farmer Statements" modal with `PDF`, `Excel`, `CSV`, `Print` actions per document) + `(main)/bills.tsx` (bill detail `PDF` & `Print` buttons).

| # | Document Type | Canonical Contents | Security & Precision Guarantees |
|---|---|---|---|
| 1 | `ACCOUNT_STATEMENT` | Current balance, credit/debit ledger entries, milk/payout/advance subtotals | Masked mobile (`******XXXX`), zero Aadhaar/PAN |
| 2 | `MILK_COLLECTION` | Date, shift, cow/buffalo, separate `quantityKg` & `quantityLiters`, FAT/SNF/CLR, rate chart version, status | `KG` & `LITERS` never combined; reversed excluded |
| 3 | `MONTHLY_BILL` | Bill number, period, gross milk, deductions, advance debit, net payable, paid, remaining due | Paid/Unpaid/Cancelled distinct; Cancelled excluded from due |
| 4 | `PAYMENT_RECEIPT` | Voucher ref, settlement date, payment channel, masked bank/IFSC, amount, status | Paid (`SETTLED`) vs Pending separated |
| 5 | `ADVANCE_STATEMENT` | Reference, date, recovery mode, principal, recovered, outstanding, status | Active/Recovered totals verified against DB |
| 6 | `ADVANCE_RECOVERY` | Recovery date, advance ref, voucher ref, mode, recovered amount, remaining balance | Matches `customer_advance_recoveries` |
| 7 | `ANNUAL_BONUS` | FY, scheme code/name, liters, active days, fixed/volume/quality components, final bonus | Reversed allocations excluded from total earned |
| 8 | `OUTSTANDING_BALANCE` | Ledger balance, unpaid bills due, active advance outstanding reconciliation | Authoritative live balances; zero cached storage |

Additional upgraded PDF generators sharing `ReportPdfGenerator.ts` (`PDFKit` + Unicode Indic fonts + `Cache-Control: no-store`):
- `GET /api/v1/bills/:id/pdf` (removed 40-item cap via `LIMIT 2000`, enforces Farmer self-only & Center scope)
- `GET /api/v1/payments/payouts/:id/receipt?format=pdf`
- `GET /api/v1/bonus/my/:allocationId/pdf` (`AnnualBonusService.ts` + `bonus.routes.ts`)
- `GET /api/v1/collection/export/pdf` (`milk-diary-pdf.generator.ts`, preserves `locale` propagation in `milk-diary-export.ts`).

---

## 6. PDF Generation & Page Rendering Evidence (Gate 8.4)

`ReportPdfGenerator.ts` uses `PDFKit` in-memory buffering (`buildPdfReportBuffer`) supporting A4 Portrait & A4 Landscape, Forest Green (`#173F33`) & Brass Gold (`#C6A66A`) dynamic-height letterhead banners on Ivory (`#F7F5EB`/`#FFFEFA`), repeating table headers across pages, zebra rows, numeric alignment, dedicated totals block, privacy/unit notes, and localized page numbering (`Page X of Y` / `पृष्ठ X पैकी Y` / `ಪುಟ X / Y`).

- **Font Resolution & Visual Defect Caught:**
  - Resolves `C:\Windows\Fonts\Nirmala.ttc` (`NirmalaUI` / `NirmalaUI-Bold`) on Windows (with `DFARM_PDF_FONT_PATH` override, macOS `Kohinoor.ttc`, and Linux `NotoSansDevanagari-*` / `NotoSansKannada-*` / `FreeSans` fallbacks).
  - Real Chromium `PdfJsCanvasPageRenderer` PNG inspection on 55-row multi-page Marathi and Kannada PDFs initially caught subtitle text touching the bottom edge of a fixed `86pt` banner; replaced with dynamic height calculation (`heightOfString` on title + wrapped subtitle) and re-rendered.
- **Post-Fix Visual Inspection Evidence (Chromium `pdf.js` 2x scale PNGs):**
  - `phase8_mr.pdf`: `49,793` bytes, **2 pages** (`phase8_mr_p1.png`, `phase8_mr_p2.png`) — Marathi Devanagari conjuncts (`सह्याद्री दूध संघ`, `दूध संकलन विवरणपत्र`, `शेतकरी नाव`), `₹`, repeating Page 2 dark-green table header, `एकूण / सारांश` totals row, and `पृष्ठ 1 पैकी 2` / `पृष्ठ 2 पैकी 2` rendered with **zero missing glyph squares and zero clipping**.
  - `phase8_kn.pdf`: `55,787` bytes, **2 pages** (`phase8_kn_p1.png`, `phase8_kn_p2.png`) — Kannada ligatures (`ನಂದಿನಿ ಹಾಲು ಒಕ್ಕೂಟ`, `ಹಾಲು ಸಂಗ್ರಹಣೆ ವಿವರಣೆ ಪತ್ರ`, `ಒಟ್ಟು / ಸಾರಾಂಶ`, `ಪುಟ 1 / 2` / `ಪುಟ 2 / 2`) rendered cleanly across both pages with **zero clipping and zero missing glyph squares**.

---

## 7. Excel (`.xlsx`) & CSV Export Evidence (Gate 8.5)

Implemented in `ReportSpreadsheetExporter.ts` (zero third-party native dependencies):
- **OOXML `.xlsx` (`buildXlsxReportBuffer`):** Valid PKZIP container verified by local ZIP decompression in `phase8-reports-exports-security.test.mjs`:
  - Multiple logically separated worksheets (`xl/workbook.xml`, sanitized <=31-char sheet names, `[Content_Types].xml`, `xl/styles.xml`).
  - Numeric values written as numeric cells (`t="n"`) with INR format (`₹#,##,##0.00`), dates converted to IST 1900 Excel serial dates (`s="6"`), frozen header rows (`<pane ySplit="..." state="frozen"/>`), computed column widths.
  - Verified live downloads: `5,147` bytes in standalone multi-unit fixture and `3,417` bytes in live Playwright Chromium (`PK\u0003\u0004...` magic bytes).
- **CSV (`buildCsvReportBuffer` & OWASP Injection Prevention):**
  - Prepends UTF-8 BOM (`\uFEFF`) so Microsoft Excel opens Marathi Devanagari and Kannada reliably without garbled mojibake.
  - `sanitizeFormulaString` prefixes untrusted values starting with `=`, `+`, `-`, `@`, `\t`, or `\r` (with leading whitespace stripping check) with `'`, both in CSV cells (`"'=CMD..."`) and XML-escaped inline OOXML strings (`&apos;=CMD|&quot;/C calc&quot;!A0`), verified against `farmerA2` (`=CMD|"/C calc"!A0`) via live HTTP `?format=xlsx` and `?format=csv`.

---

## 8. Print Layouts & Real Browser Results (Gate 8.6)

- **CSS `@media print` (`apps/dfarm-dairy-admin/src/index.css`) & Portal (`DocumentPrintModal.tsx`):**
  - Supports A4 Portrait and A4 Landscape (`@page { size: A4 portrait; margin: 12mm 14mm; }` and `@page dfarm-landscape`), `#dfarm-print-portal` portal printing, hidden navigation/sidebars/buttons (`.dfarm-no-print`, `aside`, `nav`, `header.sticky`, `button`), `thead { display: table-header-group }`, `tr { break-inside: avoid }`, clean contrast for B&W printing.
  - Eliminated legacy `window.open('') + win.document.write(...)` XSS-prone popups in `AdvancesManagement.tsx` and `MilkSalesAndDispatch.tsx`, migrating both to `<DocumentPrintModal>`.
  - Mobile web uses authenticated Blob tab/print (`mode: 'print'`), while native iOS/Android uses ephemeral `Paths.cache` preview in `report-export.service.ts` (Bluetooth thermal printing intentionally deferred to Phase 9).
- **Print Bug Caught & Fixed via Real Chromium `page.pdf()`:**
  - Initial Playwright `page.pdf()` emulation produced **3 pages with a completely blank Page 1** and split the 2-row table's `<tfoot>` onto Page 3 because `#root` preceded `#dfarm-print-portal` before `@page dfarm-landscape`, and `.dfarm-modal-sheet` kept `display: flex` + `overflow-y-auto`.
  - Fixed `@media print` in `index.css` (`body.dfarm-printing-modal > *:not(#dfarm-print-portal) { display: none !important; }`, block flow on `.dfarm-modal-sheet` and `.dfarm-print-sheet`, `tfoot { display: table-row-group !important; }`), rebuilt `dfarm-dairy-admin`, and re-verified `phase8_chromium_print_p1.png`: **1 clean A4 Landscape page (`80,832` bytes)** rendering Forest Green letterhead, Devanagari labels, separated `15.500 L` & `12.250 KG`, and totals row together with hidden navigation.

---

## 9. EN / MR / KN Localization Audit (Gate 8.7)

| Layer / App | Dictionary Location | Verified Key Count | EN/MR/KN Parity | Placeholder & Quality Checks |
|---|---|---|---|---|
| **Backend Reports & Farmer Docs** | `services/backend/src/application/services/reporting/ReportLocalization.ts` (`REPORT_STRINGS`) | **123** keys (`en`/`mr`/`kn`) + status & unit formatters (`Asia/Kolkata` IST) | **100%** (`mrMatchesEn=true`, `knMatchesEn=true`) | Verified via `check_i18n_counts.mjs` & multi-locale PDF/CSV integration tests |
| **Dairy Admin Web** | `apps/dfarm-dairy-admin/src/i18n/I18nContext.tsx` (`DAIRY_ADMIN_TRANSLATIONS`) | **112** keys (`49` Phase 7 preserved + `63` Phase 8) + INR/Date/DateTime/Status helpers | **100%** (`en`=`mr`=`kn` sorted key equality, zero empty strings, exact `{...}` parity) | Verified in `phase8-reports-printing-i18n.test.tsx` & live Playwright Chromium selector switching |
| **Expo Customer Mobile & Web** | `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts` (`MESSAGES`) | **1,189** keys (`1,166` Phase 6 preserved + `23` Phase 8 `rep*` keys) | **100%** + zero duplicate keys + Indic script purity + `EXPECTED_ALLOWED_LATIN_TOKENS` AST compliance | Verified in `phase4-6-localization-parity.test.ts` & `phase8-mobile-reports-parity.test.ts` |
| **Collection PWA & Super Admin** | `apps/dfarm-collection-app`, `apps/dfarm-super-admin` | Untouched English kiosk/platform chrome *(0 bytes diff on Collection PWA)* | N/A *(preserved untouched per Git/v4 safety mandate)* | Both test suites pass cleanly (`41/41` & `4/4`) |

---

## 10. Financial & Quantity Accuracy (Gate 8.8)

- **Unit Isolation:** `KG` and `LITERS` are strictly queried, totaled, and displayed in separate columns (`quantityKg` / `quantityLiters`, `totalKg` / `totalLiters`) across Backend (`ReportingService.ts`, `FarmerDocumentService.ts`, `reports.routes.ts`), Dairy Admin (`ReportsHub.tsx`, `DocumentPrintModal.tsx`), and Expo Customer (`useStaffModuleData.ts`). Unknown/unexpected units (tested with `'CAN'`) are never coerced into liters (`unknownUnitCount` flagged cleanly).
- **Bill & Payment Truth:** Cancelled bills (`BILL-P8-CANC`) are excluded from Net Payable and Remaining Due aggregates (`1100` net, `600` due verified in backend tests); Settled (`PAID`/`SETTLED`), Partial (`PARTIALLY_PAID`), and Unpaid balances match DB rows without double-counting payouts.
- **P&L Honesty:** `buildDairyProfitLossReport` surfaces explicit `completenessStatus = 'PARTIAL'` warnings and `incompleteReasons` rather than inventing overhead expenses or feed COGS, separating farmer settlement cashflows from operating expenses (`audit-problems-1-to-4-ui.test.tsx` verified).

---

## 11. Role & Center Authorization

Backend SQL (`centerScope.ts` + `ReportingService.ts` + `FarmerDocumentService.ts`) enforces role permissions, tenant scope, and active center assignments regardless of UI state:
- **Owner / Primary Admin (`PRIMARY_DAIRY_ADMIN`, `DAIRY_OWNER`, unpinned org-wide admin):** Organization-wide access + optional `?centerId=` drilldown across all authorized centers, including Cash/Bank Book & P&L.
- **Center Manager / Supervisor:** Restricted in SQL (`center_id IN (...)`) to DB-verified active `user_center_assignments`; denied org-wide Cash/Bank Book (`requireOrgWide`) and denied cross-center queries (`403 CROSS_CENTER_ACCESS_DENIED`).
- **Accountant:** Permitted billing obligations, advances, farmer outstanding, ledger, and P&L within authorized center/org permissions; denied unauthorized device/rate management controls.
- **Inventory Manager:** Feed inventory valuation, WAC costs, purchases, and `stock_movements` / sales within assigned center/org permissions.
- **Collection Operator:** Permitted `/shift-summary`, `/rate-charts`, `/collections` for assigned center; denied (`403`) `/billing-obligations`, `/audit-history`, `/cash-bank-book`, `/profit-loss`.
- **Registration Officer:** Permitted `/registration-directory` and `/pending-approvals` (PII-masked) within assigned center; denied (`403`) financial billing/P&L endpoints.
- **Revoked Assignment & Cross-Tenant:** Staff holding an unexpired JWT after `user_center_assignments` removal fail closed (`403 CENTER_ASSIGNMENT_REQUIRED`); cross-organization requests are rejected (`phase4-7` + `phase8` backend suites pass `100%`).
- **Farmer Ownership:** Authenticated approved farmers may access only their own 8 statements/documents; `PENDING_APPROVAL` farmers receive `403 PENDING_FARMER_DOCUMENT_RESTRICTED`.

---

## 12. Offline & Sensitive Data Boundaries (Gate 8.9)

- **PII Protection & Non-Logging:** Farmers' Aadhaar, PAN, biometric templates, and full bank account numbers are never queried or serialized (`987654321012` confirmed absent from all 8 document responses and `audit_logs` in automated tests).
- **Web & Mobile Boundaries:** Zero sensitive reports persisted in `localStorage`, public Service Worker `CacheStorage` (`cacheCount: 0` verified in Playwright), or unencrypted IndexedDB; all 14 `PHASE6_DISABLED_BUSINESS_ENTITIES` remain blocked offline (`phase7-web-storage-security.test.ts` & `phase8-mobile-reports-parity.test.ts` fail-closed tests pass); all downloads stream in-memory with `Cache-Control: no-store, no-cache, must-revalidate, private`, and native exports are gated behind `useBusinessOnlineStatus()`.

---

## 13. Exact Files Added & Modified

*(All Phase 7 modified/untracked files were preserved; only the reporting/localization/printing files and fixes below were added or updated in Phase 8.)*

### Added in Phase 8
- `services/backend/src/application/services/reporting/ReportTypes.ts`
- `services/backend/src/application/services/reporting/ReportLocalization.ts`
- `services/backend/src/application/services/reporting/ReportSpreadsheetExporter.ts`
- `services/backend/src/application/services/reporting/ReportPdfGenerator.ts`
- `services/backend/src/application/services/reporting/FarmerDocumentService.ts`
- `services/backend/src/application/services/reporting/ReportingService.ts`
- `services/backend/src/application/services/reporting/ReportDocumentAdapters.ts`
- `services/backend/dist/application/services/reporting/*` *(compiled TS output)*
- `services/backend/tests/phase8-reports-exports-security.test.mjs`
- `apps/dfarm-dairy-admin/src/components/common/DocumentPrintModal.tsx`
- `apps/dfarm-dairy-admin/src/test/phase8-reports-printing-i18n.test.tsx`
- `apps/dfarm-customer-app/src/services/report-export.service.ts`
- `apps/dfarm-customer-app/src/test/phase8-mobile-reports-parity.test.ts`
- `DDFARM_PHASE_8_REPORTS_LOCALIZATION_PRINTING_IMPLEMENTATION_REPORT.md` *(this Phase 8 report)*

### Modified in Phase 8
- `services/backend/src/presentation/routes/reports.routes.ts`
- `services/backend/src/presentation/routes/bills.routes.ts`
- `services/backend/src/presentation/routes/payments.routes.ts`
- `services/backend/src/presentation/routes/bonus.routes.ts`
- `services/backend/src/presentation/routes/collections.routes.ts`
- `services/backend/src/application/services/AnnualBonusService.ts`
- `services/backend/src/modules/collections/milk-diary-pdf.generator.ts`
- `services/backend/tests/phase4-7-reports-center-isolation.test.mjs` *(explicit `'LITERS'`/`'PER_LITER'` unit in `seedCenterProcurement` aligned with `total_liters` test expectation)*
- `services/backend/dist/*` *(matching compiled build artifacts)*
- `apps/dfarm-dairy-admin/src/index.css`
- `apps/dfarm-dairy-admin/src/i18n/I18nContext.tsx`
- `apps/dfarm-dairy-admin/src/api/index.ts`
- `apps/dfarm-dairy-admin/src/pages/reports/ReportsHub.tsx`
- `apps/dfarm-dairy-admin/src/pages/farmer/FarmerPortal.tsx`
- `apps/dfarm-dairy-admin/src/pages/accounts/CashBankBook.tsx`
- `apps/dfarm-dairy-admin/src/pages/audit/AuditLogViewer.tsx`
- `apps/dfarm-dairy-admin/src/pages/advances/AdvancesManagement.tsx`
- `apps/dfarm-dairy-admin/src/pages/sales/MilkSalesAndDispatch.tsx`
- `apps/dfarm-customer-app/src/features/i18n/useCustomerLanguage.ts`
- `apps/dfarm-customer-app/src/features/dashboard/useStaffModuleData.ts`
- `apps/dfarm-customer-app/src/services/milk-diary-export.ts`
- `apps/dfarm-customer-app/src/app/(main)/bills.tsx`
- `apps/dfarm-customer-app/src/app/(main)/ledger.tsx`
- `apps/dfarm-customer-app/src/app/(staff)/analytics.tsx`

---

## 14. Exact Test Commands & Observed Results

*(Every suite and bundle build listed below executed cleanly after all corresponding workspace source edits were complete.)*

| Check | Exact Command | Runtime / DB Mode | Result |
|---|---|---|---|
| Backend TypeScript Build | `npm run build --workspace=services/backend` *(after `build:backend`)* | Node v22.20 / `tsc` | **PASS** (exit `0`) |
| Full Backend Suite (**28** files) | `node --test services/backend/tests/*.test.mjs` *(at `~09:45 IST` open Morning shift)* | Live Express HTTP + `pg-mem` | **28/28 files, 32/32 suites, 178/178 passed, 0 failed, 0 skipped** (`152.6s`) |
| Dairy Admin Production Build | `npm run build:dairy-admin` | `tsc -b && vite build` (`v8.3.8`) | **PASS** (`2.60s`, `2,588` modules, `jsAssets=90`) |
| Dairy Admin Vitest (Sequential) | `npx vitest run --fileParallelism=false` *(in `apps/dfarm-dairy-admin`)* | JSDOM + React Testing Library | **14/14 files, 45/45 passed, 0 failed, 0 skipped** (`76.37s`) |
| Super Admin Vitest | `npx vitest run` *(in `apps/dfarm-super-admin`)* | JSDOM + React Testing Library | **2/2 files, 4/4 passed, 0 failed, 0 skipped** (`5.48s`) |
| Collection PWA Vitest (Sequential) | `npx vitest run --fileParallelism=false` *(in `apps/dfarm-collection-app`)* | Fake-IDB / JSDOM | **11/11 files, 41/41 passed, 0 failed, 0 skipped** (`46.63s`, `0` bytes diff) |
| Expo Customer TypeScript Check | `npm --workspace=apps/dfarm-customer-app run typecheck` | `tsc --noEmit` | **PASS** (exit `0`) |
| Expo Customer Jest Suite | `npx jest --runInBand` *(in `apps/dfarm-customer-app`)* | Node/Jest + mocks | **22/22 suites, 105/105 passed, 0 failed, 0 skipped** (`19.09s`) |
| Expo Web Production Export | `npx expo export --platform web` *(in `apps/dfarm-customer-app`)* | Metro Bundler | **PASS** (`1,143` modules, `39` web bundles, exit `0`) |
| Expo Android Hermes Export | `npx expo export --platform android` *(in `apps/dfarm-customer-app`)* | Metro + Hermes | **PASS** (`1,518` modules, `entry-86614a0c5e782a15b681ea4d4743443b.hbc`, `4.7MB`, exit `0`) |
| Chromium PDF Indic Visual Render | `node .../scratch/verify_pdf_render.mjs` | PDFKit + `Nirmala.ttc` + `PdfJsCanvasPageRenderer` | **PASS** (`mr` `49,793B`/2p, `kn` `55,787B`/2p, PKZIP `5,147B`, BOM+CSV formula guard `true`) |
| Real Chromium Playwright Print & Export E2E | `node .../scratch/phase8-playwright-print.mjs` | Chromium `1181` + built `dfarm-dairy-admin/dist` + live Express (`pg-mem`) | **PASS** (`loginPassed`, `reportsLoaded`, `unitSeparationVisible`, `enMrKnSwitchPassed`, `printModalOpened`, `printMediaCssHiddenSidebar`, `1`-page A4 PDF `80,832B`, PDF `39,104B` / XLSX `3,417B` / CSV `1,532B` verified, `storageZeroLeaks=true`, `consoleErrors=[]`) |
| Real PostgreSQL 17.12 Local Check | `npx --no-install supabase status` & `wsl -l -v` | Local Host Check | **Unavailable in sandbox** (`docker-desktop Stopped`, pipe absent, `DATABASE_URL` unset) |

---

## 15. Defects Found & Fixed

1. **`@media print` Blank Leading Page & Clipped `<tfoot>` in Chromium:** Fixed `#root` sibling hiding (`body.dfarm-printing-modal > *:not(#dfarm-print-portal)`) and block-flow overrides inside `apps/dfarm-dairy-admin/src/index.css` so landscape A4 prints render on Page 1 cleanly without blank pages or orphan totals.
2. **PDF Banner Subtitle Clipping:** Replaced fixed `86pt` banner height in `ReportPdfGenerator.ts` (`drawMainHeader`) with dynamic `heightOfString` calculation so multi-line Marathi & Kannada subtitles clear the bottom accent border cleanly.
3. **Database Column Mismatches in Reporting Queries:** Fixed `bp.period_name` (from `bp.name`), `c.bank_ifsc_code AS bank_ifsc`, `(c.id = $2 OR c.global_customer_id = $2)` (removing non-existent `c.auth_user_id`), computed credit/debit/milk/payout/advance subtotals directly from `ledger_transactions` (removing non-existent columns on `customer_ledger_accounts`), replaced PG-only `GREATEST(...)` with portable `CASE WHEN`, fixed `LEFT JOIN annual_bonus_periods`, and stored `userId = null` with `entityId = customerId` when auditing Farmer self-service downloads.
4. **Dairy Admin `ReportsHub` Payload Unwrapping & `isOnline` Compatibility:** Fixed `api.reports` response unwrapping (`raw?.data ?? raw`) for `cash-bank-book`, `farmer-outstanding`, `advances`, `annual-bonus`, `milk-sales-dispatch`, `staff-activity`, and `device-health`; restored the Partial P&L notice and Report `#21` Annual Bonus breakdown selector; and normalized `isOnline !== false` in `ReportsHub.tsx`.
5. **Phase 4.7 Test Seed Unit Mismatch:** Added explicit `'LITERS'`/`'PER_LITER'` to `seedCenterProcurement` in `phase4-7-reports-center-isolation.test.mjs` so Gate 8.8's strict `/reports/staff-activity` unit separation (`KG` never treated as `LITERS`) passes cleanly with authentic `LITERS` test rows.
6. **Expo Customer Report Type Guard:** Aligned `parseCollectionsReportPayload` & `CollectionsReportReadSummary` in `useStaffModuleData.ts` (`'kg'` literal, strict `'UNIFORM_KG' | 'UNIFORM_LITERS' | 'MIXED' | 'UNKNOWN'`, and exposed separated `totalKg` / `totalLiters` / `unknownUnitCount`).
7. **Legacy XSS-Risk `document.write()` Print Popups:** Replaced raw HTML popup writers in `AdvancesManagement.tsx` and `MilkSalesAndDispatch.tsx` with `<DocumentPrintModal>`.

---

## 16. Missing Functionality & Limitations

- **PostgreSQL 17.12 Local Execution (`docker-desktop` Stopped):** Local `docker-desktop` is stopped (`dockerDesktopLinuxEngine` pipe absent, `DATABASE_URL` unset, no local `psql`), so backend HTTP/SQL integration suites ran against live Express + **`pg-mem`** rather than live PostgreSQL 17.12 RLS.
- **Physical Native Device Runtime Preview:** Expo Android Hermes production compilation succeeded (`4.7MB` `.hbc`), and native `Paths.cache` PDF/Excel opening was verified in Jest mocks rather than on a physical Android/iOS device.
- **Linux Container Noto Indic Fonts:** Unicode rendering was visually verified via `C:\Windows\Fonts\Nirmala.ttc` on Windows; Linux production containers require `fonts-noto-core` / `NotoSansDevanagari-*` + `NotoSansKannada-*` (wired into `ReportPdfGenerator.ts` resolution paths) to be smoke-tested on deployment.
- **Daily Collection On-Screen Preview Columns:** When `/reports/collections?format=json` is previewed on screen in `ReportsHub.tsx`, the table uses the client column definitions from `ReportsHub.tsx` while unit columns (`unit.LITERS`/`unit.KG`), numbers, dates, totals, and all downloaded PDF/Excel/CSV files are 100% localized in EN/MR/KN via backend `adaptCollectionsToDocument`.

---

## 17. Phase 9 Readiness

- **Phase 9 Deferred Scope Cleanly Isolated:** Direct Bluetooth thermal ESC/POS printer pairing and offline collection receipt printing remain intentionally deferred to **Phase 9**; mobile browser/system printing (`report-export.service.ts`) is operational without modifying Collection PWA IndexedDB `v4` or SQLCipher/WebCrypto offline boundaries.
- **Pre-Cutover Gate for Phase 9 / Production:** Before staging or production rollout, start PostgreSQL 17.12 to run `npm run db:validate` + backend tests with `REQUIRE_REAL_POSTGRES=1`, verify Linux Noto Indic font paths in container PDF generation, and run a physical Android/iOS device smoke test on native document export preview.

---

## 18. Final Git Status

- **Branch:** `feat/unified-dairy-operations-platform` *(unchanged)*
- **HEAD:** `f4fa0697c7d80863217a500969c447015007f952` *(unchanged)*
- **`git status --short` totals (after creating this report):** `modified=108` (`M`), `untracked=13` (`??`, including `DDFARM_PHASE_7_WEB_INTEGRATION_IMPLEMENTATION_REPORT.md` preserved untouched + `DDFARM_PHASE_8_REPORTS_LOCALIZATION_PRINTING_IMPLEMENTATION_REPORT.md`), `other=0`, **`total=121`**.
- **`apps/dfarm-collection-app` Git diff:** `0` bytes (`COLLECTION_DIFF_BYTES=0`).

---

## 19. Explicit No-Commit / No-Push Confirmation

- Zero `git add`, `git commit`, `git push`, `git reset`, `git stash`, or branch switch commands were executed (`HEAD` remains `f4fa0697c7d80863217a500969c447015007f952`).
- Zero staging or production deployments (Render, Supabase, Cloudflare) were executed.
- Phase 9 was **not** started.
