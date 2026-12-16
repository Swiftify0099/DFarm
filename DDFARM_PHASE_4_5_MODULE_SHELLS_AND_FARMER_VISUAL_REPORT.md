# DDFarm — Phase 4.5: Module Screen Shells & Farmer Visual Pass Report

**Repository:** `Swiftify0099/DFarm`  
**Target App:** `apps/dfarm-customer-app` (`com.dfarm.customer`)  
**Branch:** `feat/unified-dairy-operations-platform`  
**HEAD:** `50d2306344a4444891d4cd7d9a7a4f9b91f49aaa` (`feat: implement phase 4.4.1 center scope and role home API isolation`)  
**Git Safety:** No `commit`, `push`, `merge`, `rebase`, `reset`, `stash`, or `clean` performed. All prior uncommitted Gate 4.2.1, 4.2.1.1, 4.3, 4.3.1, 4.3.1.2, 4.4, 4.4.1, and 4.4.2 changes remain preserved intact.  
**Scope Boundaries:** Zero backend API changes, zero database/Supabase migration changes, zero sibling app (`collection-pwa`, `dairy-admin`, `super-admin`) changes, zero Android/iOS package identifier changes, zero business write workflows, zero Phase 5 offline SQLite/outbox or hardware integrations.

---

## 1. Worktree Status & File Inventory

### Preserved Uncommitted Work in Worktree
- All Gate 4.4.2 backend files under `services/backend/` (and rebuilt `services/backend/dist/`) remain completely untouched by Phase 4.5.
- `apps/dfarm-customer-app/app.json` and `apps/dfarm-customer-app/android/app/build.gradle` remain `com.dfarm.customer`.

### Phase 4.5 Files Created
| File | Purpose | Link |
| :--- | :--- | :--- |
| `src/features/dashboard/useStaffModuleData.ts` | Permission-gated and `resolveStaffDataScope`-enforced read-only query hook (`resolveStaffModuleQueryGates`, `useStaffModuleData`), mixed-unit safeguards, SKU `baseUnit` preservation, safe phone masking (`maskPhoneNumberSafe`), and client-side center rate-chart filtering (`parseRateChartsPayload`). | [useStaffModuleData.ts](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/features/dashboard/useStaffModuleData.ts) |
| `src/components/StaffModuleShells.tsx` | Shared Forest Green + Ivory read-only screen shells (`StaffModuleShellView`, `ModuleScopeRestrictedCard`, `ModuleLoadingCard`, `ModuleErrorCard`, `ModuleReadOnlyFooter`) for all 11 dynamic staff module destinations. | [StaffModuleShells.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/StaffModuleShells.tsx) |
| `src/test/phase4-5-module-shells-and-farmer-pass.test.tsx` | Phase 4.5 unit/component/security/translation regression test suite (6 comprehensive test specs). | [phase4-5-module-shells-and-farmer-pass.test.tsx](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/test/phase4-5-module-shells-and-farmer-pass.test.tsx) |
| `DDFARM_PHASE_4_5_MODULE_SHELLS_AND_FARMER_VISUAL_REPORT.md` | This Gate 4.5 verification report. | [DDFARM_PHASE_4_5_MODULE_SHELLS_AND_FARMER_VISUAL_REPORT.md](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/DDFARM_PHASE_4_5_MODULE_SHELLS_AND_FARMER_VISUAL_REPORT.md) |

### Phase 4.5 Files Modified
| Area | Files Modified | Change Summary |
| :--- | :--- | :--- |
| **Permissions & Route Guard** | `src/features/auth/unified/permissions.ts`, `src/features/auth/unified/routeGuard.ts`, `src/app/_layout.tsx` | Added verified read-only permission helpers (`canReadCollectionTransactions`, `canReadStaffBills`, `canReadBonusSummary`, `canReadRetailSalesSummary`, `canReadBulkDispatchSummary`, `canReadRateCharts`, `canReadCollectionsReport`, `canReadProfitLossReport`, `canReadSupportAnalytics`) and `ORG_WIDE_RESTRICTED_REPORTS`; resolved dynamic Expo Router segment `/(staff)/module/[moduleId]` cleanly from `pathname` in `_layout.tsx` and ignored literal `'[moduleId]'` segment in `routeGuard.ts`. |
| **Staff Navigation & Screens** | `src/app/(staff)/_layout.tsx`, `src/app/(staff)/module/[moduleId].tsx`, `src/app/(staff)/analytics.tsx`, `src/app/(staff)/support.tsx` | Replaced `<Tabs>` `href: null` with `tabBarItemStyle: { display: 'none' }, tabBarButton: () => null` on hidden staff routes (`security`, `support`, `module/[moduleId]`) so deep links and command-tile routes do not bounce back to `/`; wired `StaffModuleShellView` across `[moduleId].tsx`; built scope-enforced read-only `analytics.tsx` Reports & Analytics shell; gated SLA analytics query on `(staff)/support.tsx`. |
| **Trilingual EN/MR/KN Dictionary** | `src/features/i18n/useCustomerLanguage.ts` | Added 73 complete EN/MR/KN translation keys covering all 13 modules, read-only badges, center-scope restriction notices, and staff helpdesk strings. |
| **Farmer Portal Visual Pass & Modal Guard** | `src/app/(main)/_layout.tsx`, `index.tsx`, `collection.tsx`, `ledger.tsx`, `bills.tsx`, `profile/index.tsx`, `profile/update-face.tsx`, `profile/diagnostics.tsx`, `security/devices.tsx`, `support.tsx`, `src/components/DairySwitchModal.tsx` | Applied consistent Forest Green (`#173F33`) + Ivory (`#F7F5EB`) + Paper (`#FFFEFA`) + Brass (`#C6A66A`) + Sage (`#DDE9DC`) design tokens; eliminated all legacy warm-orange/peach literals (`#F7D6C1`, `#FFF7ED`, `#FFEDD5`, `#FFE9D6`, `#FFF9F5`, `#FED7AA`, `#1E293B`, `variant="orange"`); increased bottom tab height (`ios: 88`, `android/web: 74`, `paddingTop: 6`) to prevent label clipping; fixed narrow-screen wrap/flex overlap in `collection.tsx` (`shiftPourLeft` inner wrapper) and `profile/index.tsx` (`bioTitleRow` badge spacing); guarded `(Array.isArray(memberships) ? memberships : [])` in `DairySwitchModal.tsx`. |

---

## 2. All 13 Staff Module Shells Implemented

All 13 `STAFF_MODULES` use existing canonical routes without duplicate route trees and remain strictly read-only (`phaseStatus: 'GATE_4_5_SHELL'` on the 12 new/upgraded shells, `IMPLEMENTED` on `support` Inbox):

| # | Module ID | Canonical Route | Required Permissions (`anyOf`) | UI & Data Behavior |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `milk-collection` | `/(staff)/module/milk-collection` | `collections:intake`, `collections:create_milk_intake`, `collections:read`, `collections:adjust`, `collections:view_all`, `collections:view_session`, `sessions:manage`, `sessions:open`, `sessions:active` | Active shift card + recent collection entries with row-level `kg`/`L` display, mixed-unit quantity guard, hardware status note (no fake Bluetooth/scale indicator), and Scan shortcut only when `canAccessStaffTab(perms, 'scan')` is true. |
| 2 | `farmers` | `/(staff)/module/farmers` | `customers:read`, `customers:register_provisional`, `customers:reconcile`, `customers:approve`, `customers:update` | Farmer directory list with search filter (`GET /customers`) and masked phones (`maskPhoneNumberSafe`), plus org-wide pending approvals queue (`GET /customers/pending`) strictly gated so center-scoped staff do not call the unscoped pending queue. |
| 3 | `biometrics-rfid` | `/(staff)/module/biometrics-rfid` | `biometrics:manage`, `rfid:manage`, `rfid:manage_dairy_debit_cards`, `customers:identify_face`, `customers:identify_rfid` | On-device face engine readiness check (`GET /identity/face/readiness`) and permission-guarded link to Farmers Directory; no enrollment/RFID writes in Gate 4.5. |
| 4 | `billing-payments` | `/(staff)/module/billing-payments` | `billing:read`, `billing:manage`, `payouts:maker`, `payouts:approve` | Cycle bills overview + Payout Batch pipeline separating Pending Approval from Submitted/Settled (`GET /bills`, `GET /payments/batches`) restricted to `isOrganizationWide`. |
| 5 | `advances` | `/(staff)/module/advances` | `advances:read`, `advances:request`, `advances:approve`, `advances:disburse`, `advances:recover` | Read-only Advances disbursed, recovered & active receivable summary plus advance records (`GET /ledger/advances/report`, `GET /ledger/advances`) gated to `isOrganizationWide`; zero approve/disburse/recover writes. |
| 6 | `ledger` | `/(staff)/module/ledger` | `ledger:adjustment`, `accounts:cashbook_read`, `accounts:cashbook_manage`, `expenses:manage`, `billing:read` | Read-only Net Cash Position & Net Bank Position overview (`GET /reports/cash-bank-book`) gated to `isOrganizationWide`; zero journal/adjustment writes. |
| 7 | `bonus-incentives` | `/(staff)/module/bonus-incentives` | `bonus:read`, `bonus:manage`, `bonus:approve`, `bonus:post` | Read-only Bonus allocation & posted summary + period cycles (`GET /bonus/summary`, `GET /bonus/periods`) gated to `isOrganizationWide`; zero create/approve/post actions. |
| 8 | `stock-inventory` | `/(staff)/module/stock-inventory` | `feed:manage` | SKU inventory list preserving each item's native `baseUnit` (`BAG`, `KG`, `L`, etc.) via `GET /feed/products` (`?centerId=` for center-bound users) — never sums heterogeneous units — plus org-wide `GET /feed/financial-summary`. |
| 9 | `retail-dispatch` | `/(staff)/module/retail-dispatch` | `sales:read`, `sales:retail`, `sales:return`, `sales:milk_debit`, `dispatch:read`, `dispatch:manage`, `dispatch:settle`, `feed:sale`, `feed:sell` | Retail milk sales and Bulk tanker dispatch monetary summaries (`GET /sales/retail/summary`, `GET /sales/bulk-dispatch/summary`) gated to `isOrganizationWide`, with `resolveQuantityUnitConsistency` protecting mixed units. |
| 10 | `rate-charts` | `/(staff)/module/rate-charts` | `VIEW_RATE_CHARTS`, `rate_charts:read`, `rate_charts:manage`, `CREATE_RATE_CHART`, `EDIT_RATE_CHART`, `SUBMIT_RATE_CHART`, `APPROVE_RATE_CHART`, `PUBLISH_RATE_CHART` | Active Cow & Buffalo rate chart configurations (`GET /rate-charts`), filtered cleanly by `parseRateChartsPayload` so center-scoped users see only org-default (`centerId: null`) + their verified center charts. |
| 11 | `reports` | `/(staff)/analytics` | `reports:dairy_read`, `reports:read`, `audit:read` | Read-only Analytics & Reports hub showing `GET /dashboard/metrics`, `GET /reports/collections` (mixed-unit protected), and `GET /reports/profit-loss` for `isOrganizationWide` callers, plus an explicit notice for the 4 org-wide restricted reports. Center-scoped staff see honest restricted cards with zero unauthorized calls. |
| 12 | `support` | `/(staff)/support` | `helpdesk:read`, `helpdesk:create`, `helpdesk:manage` | Existing staff support ticket inbox & filter queue (`GET /support/tickets`) with permission-gated SLA analytics snapshot (`GET /support/reports/sla` only when `canReadSupportAnalytics(perms)` holds) wrapped in unified Forest + Ivory shell. |
| 13 | `settings` | `/(staff)/module/settings` | `dairy:read_staff`, `dairy:manage_staff`, `MANAGE_STAFF`, `MANAGE_RATE_CHART_PERMISSIONS`, `MANAGE_DAIRY_SALES_RATES`, `MANAGE_SNF_FORMULA`, `settings:manage`, `dairy:manage_config`, `devices:manage` | Center/scope display, trilingual EN/MR/KN language switcher (`setLocale`), server-issued effective permission inventory display, and link to personal device security (`/(staff)/security`). |

---

## 3. Farmer Portal Visual Pass

Preserved 100% of Farmer `(main)` workflows, TanStack Query keys, offline/SSE realtime sync (`Auto Sync` / `Live Sync`), approval/pending onboarding redirects, actor isolation, and localization across all 10 routes:

1. [`(main)/_layout.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/_layout.tsx) — Updated bottom tab bar palette (`DFARM_COLORS.paper`, active `DFARM_COLORS.forest`, subtle Sage active indicator, removed `href: null` tab-hide redirect bug via `tabBarButton: () => null`, adjusted tab height `ios: 88 / default: 74` + `paddingTop: 6`).
2. [`(main)/index.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/index.tsx) — Restyled enrollment banner (`brassPale` + `forest` CTA), Hero Shift Card, Khata Ledger Balance (`success` / `error`), Monthly Performance grid, quick actions, and dairy switcher pill in Forest Green + Ivory.
3. [`(main)/collection.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/collection.tsx) — Restyled Dairy Book / List views, Morning (`brassPale`/`brassBorder`) & Evening (`infoBg`/`infoBorder`) shift blocks, period filters, PDF/Print bar, and added `flex: 1, minWidth: 0` wrapping in `shiftPourLeft` so rate text and `#RCPT-...` never collide on 390px viewports.
4. [`(main)/ledger.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/ledger.tsx) — Restyled Khata/Advances/Bonus segmented tabs, balance hero card, credit/debit breakdown, and advance progress bars in Forest + Ivory tokens.
5. [`(main)/bills.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/bills.tsx) — Restyled billing cycle cards, paid/unpaid badges, net payable highlights, and PDF/receipt detail modal in Forest + Ivory tokens.
6. [`(main)/profile/index.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/profile/index.tsx) — Restyled Farmer identity card, Dairy Memberships card (fixed header `flex: 1, minWidth: 0` wrapping so `1 Registered` badge never clips on 390px screens), Biometrics & Bank cards (`brass` badge instead of `'orange'`), Support & Security cards, and Language selector.
7. [`(main)/profile/update-face.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/profile/update-face.tsx) — Applied Forest/Ivory/Brass/Success tokens preserving 5-sample biometric capture flow.
8. [`(main)/profile/diagnostics.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/profile/diagnostics.tsx) — Applied Forest/Ivory tokens across YuNet + SFace INT8 camera diagnostics UI.
9. [`(main)/security/devices.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/security/devices.tsx) — Preserved personal device management screen over `DFARM_COLORS.ivory`.
10. [`(main)/support.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/app/(main)/support.tsx) — Restyled Farmer Helpdesk & Support Center, status filter pills, ticket cards, and FAQ/create modals cleanly.
11. [`DairySwitchModal.tsx`](file:///c:/Users/panka/.gemini/antigravity/worktrees/DFarm/dfarm_customer_app_init/apps/dfarm-customer-app/src/components/DairySwitchModal.tsx) — Aligned modal sheet to Forest/Ivory/Sage/Brass and added `Array.isArray(memberships)` defensive array guard.

---

## 4. API Scope Checks & Intentionally Restricted Report Endpoints

- **Single authority:** `session.permissions` plus `resolveStaffDataScope(session)` (`isOrganizationWide` vs verified `centerId`).
- **Four documented backend report routes intentionally blocked from center-scoped invocation** (zero API calls permitted outside verified org-wide callers):
  1. `GET /api/v1/reports/milk-sales`
  2. `GET /api/v1/reports/farmer-outstanding`
  3. `GET /api/v1/reports/staff-activity`
  4. `GET /api/v1/reports/device-health`
- **Additional organization-wide-only endpoints guarded in `resolveStaffModuleQueryGates`** (zero calls from center-scoped `CENTER_MANAGER`, `SUPERVISOR`, `COLLECTION_OPERATOR`, `REGISTRATION_OFFICER`, or center-pinned custom roles):
  - `/reports/collections`, `/reports/profit-loss`, `/dashboard/metrics`
  - `/bills`, `/payments/batches`, `/ledger/advances/report`, `/ledger/advances`, `/reports/cash-bank-book`
  - `/bonus/periods`, `/bonus/summary`, `/customers/pending`
  - `/sales/retail/summary`, `/sales/bulk-dispatch/summary`, `/feed/financial-summary`, `/support/reports/sla`
- **Mixed measurement-unit guard preserved (Gate 4.3.1.2):** `parseRetailSalesSummaryPayload`, `parseBulkDispatchSummaryPayload`, `parseCollectionsReportPayload`, and `parseActiveSessionPayload` use `resolveQuantityUnitConsistency` and refuse numeric combined milk totals (`Mixed units — total unavailable`) whenever uniform KG or LITERS proof is absent. Individual verified rows (`formatTransactionRowQuantity`) render their explicit `kg` or `L` unit.

---

## 5. Localization & Accessibility Verification

- **EN / MR / KN Parity:** Added 73 trilingual translation keys (`modShell*`, `modMilk*`, `modFarmers*`, `modBilling*`, `modAdvances*`, `modLedger*`, `modBonus*`, `modStock*`, `modDispatch*`, `modReports*`, `modRates*`, `modIdentity*`, `modSettings*`, `staffSupport*`). Every key in `getTranslationDictionaries()` is verified non-empty in English, Marathi (`mr`), and Kannada (`kn`) by Jest.
- **Accessibility & Touch Targets:** All module cards, search inputs (`ClayInput`), retry buttons, language switcher buttons, back navigation buttons, and ticket filters expose explicit labels and minimum 44px+ touch targets with zero horizontal overflow at `390x844` and `840x1024`.

---

## 6. Verification Commands & Exact Results

> Note: Automated Jest and Playwright checks use mocked REST responses to deterministically test permission matrices, center-scope query gating, mixed-unit responses, and viewport layout across all 22 scenarios. Live backend integration and physical Android device testing remain separate post-review verification steps.

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| **Expo TypeScript Check** | `npm run typecheck --workspace=apps/dfarm-customer-app` | **PASS (Exit 0)** | `tsc --noEmit` reported `0` errors. |
| **Complete Expo Jest Suite** | `npx jest --verbose` (`apps/dfarm-customer-app`) | **PASS (13/13 Suites, 62/62 Tests, 6.967 s)** | Covers Phase 4.5 module shells & Farmer pass (`6/6`), Gate 4.4.1 center-scope (`6/6`), Phase 4.4 role homes (`10/10`), Gate 4.3.1.2/4.3 Owner Dashboard (`4/4`), Gate 4.2.1/4.2.1.1 actor & registration isolation (`9/9`), Phase 4.2 permissions/routeGuard (`7/7`), Phase 4.1 tokens/Clay (`4/4`), plus Auth/Ledger/Operations/Devices suites. Note: Jest logged standard teardown exit warning (`force exited`) from React Query/timer mocks with zero test failures. |
| **Expo Web Production Export** | `npx expo export --platform web --output-dir ...\expo-web-export-45 --clear` | **PASS (Exit 0)** | Bundled `1111` modules across `39` web bundles and `20` assets cleanly (`28.5 s`). |
| **Expo Android Hermes Export** | `npx expo export --platform android --output-dir ...\expo-android-export-45 --clear` | **PASS (Exit 0)** | Bundled `1458` modules into `_expo/static/js/android/entry-2dfbc9261b73e6229871b6d772353f88.hbc` (`4 MB`) + `28` assets cleanly (`34.8 s`). |
| **Playwright Visual & API Telemetry QA** | `node ...\verify_gate45_visual.js` | **PASS (22/22 Scenarios, Exit 0)** | `0` `pageErrors`, `0` `consoleErrors`, `horizontalOverflow: false` on all 22 renders (`390x844` & `840x1024`), single `/api/v1/` paths (zero `/api/v1/api/v1/`), and `0` restricted calls from `CENTER_MANAGER` on `/analytics`. |

---

## 7. Visual Screenshot Gallery

All 23 Playwright artifacts (plus verified re-captures of all 22 scenarios in the final run) are saved in the session artifact directory:

### Staff Module Screen Shells (`(staff)/module/[moduleId]`, `/analytics`, `/support`)
| Screen | Viewport & Role | Visual Artifact |
| :--- | :--- | :--- |
| 1. Milk Collection (`milk-collection`) | `390x844` · Owner | `gate45_mod_milk_collection_390x844.png` |
| 2. Farmers Directory & Pending (`farmers`) | `390x844` · Owner | `gate45_mod_farmers_390x844.png` |
| 3. Billing & Payments (`billing-payments`) | `390x844` · Owner | `gate45_mod_billing_payments_390x844.png` |
| 4. Advances (`advances`) | `390x844` · Owner | `gate45_mod_advances_390x844.png` |
| 5. Ledger & Cash Book (`ledger`) | `390x844` · Owner | `gate45_mod_ledger_390x844.png` |
| 6. Bonus & Incentives (`bonus-incentives`) | `390x844` · Owner | `gate45_mod_bonus_incentives_390x844.png` |
| 7. Stock & Inventory (`stock-inventory`) | `840x1024` · Owner | `gate45_mod_stock_inventory_840x1024.png` |
| 8. Retail & Bulk Dispatch (`retail-dispatch`) | `390x844` · Owner | `gate45_mod_retail_dispatch_390x844.png` |
| 9a. Reports & Analytics (`/analytics`) | `840x1024` · Owner | `gate45_mod_reports_owner_840x1024.png` |
| 9b. Reports Restricted State (`/analytics`) | `390x844` · `CENTER_MANAGER` | `gate45_mod_reports_center_restricted_390x844.png` |
| 10. Rate Charts (`rate-charts`) | `390x844` · Owner | `gate45_mod_rate_charts_390x844.png` |
| 11. Face & RFID Identity (`biometrics-rfid`) | `390x844` · Owner | `gate45_mod_biometrics_rfid_390x844.png` |
| 12. Support Helpdesk (`/support`) | `390x844` · Owner (navigated via Command Tile) | `gate45_mod_support_390x844.png` |
| 13. Settings — Marathi (`settings`) | `390x844` · Owner (`mr` locale) | `gate45_mod_settings_mr_390x844.png` |

### Farmer Portal `(main)/` Visual Pass
| Screen | Viewport | Visual Artifact |
| :--- | :--- | :--- |
| Farmer Home (`/(main)`) | `390x844` Mobile | `gate45_farmer_home_390x844.png` |
| Farmer Home (`/(main)`) | `840x1024` Tablet/Wide | `gate45_farmer_home_840x1024.png` |
| Milk Dairy Book (`/collection`) | `390x844` Mobile | `gate45_farmer_collection_390x844.png` |
| Customer Khata Ledger (`/ledger`) | `390x844` Mobile | `gate45_farmer_ledger_390x844.png` |
| Bills & Statements (`/bills`) | `390x844` Mobile | `gate45_farmer_bills_390x844.png` |
| Profile & Memberships (`/profile`) | `390x844` Mobile | `gate45_farmer_profile_390x844.png` |
| Helpdesk & Support (`/support`) | `390x844` Mobile | `gate45_farmer_support_390x844.png` |
| Face Diagnostics (`/profile/diagnostics`) | `390x844` Mobile | `gate45_farmer_diagnostics_390x844.png` |

![Milk Collection Shell](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_mod_milk_collection_390x844.png)
![Reports Owner Wide](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_mod_reports_owner_840x1024.png)
![Reports Center Restricted](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_mod_reports_center_restricted_390x844.png)
![Stock Inventory Wide](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_mod_stock_inventory_840x1024.png)
![Settings Marathi](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_mod_settings_mr_390x844.png)
![Farmer Home Mobile](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_farmer_home_390x844.png)
![Farmer Home Wide](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_farmer_home_840x1024.png)
![Farmer Milk Book](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_farmer_collection_390x844.png)
![Farmer Profile](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_farmer_profile_390x844.png)
![Staff Support Helpdesk](file:///C:/Users/panka/.gemini/antigravity/brain/c54024ed-f8a1-49b2-b52a-66c0b0e59cb9/gate45_mod_support_390x844.png)

---

## 8. Known Limitations & Remaining Phase Boundaries

1. **Backend Center-Filtering Gaps (Intentionally Restricted in Frontend):** `/api/v1/reports/milk-sales`, `/api/v1/reports/farmer-outstanding`, `/api/v1/reports/staff-activity`, `/api/v1/reports/device-health`, plus org-wide `/bills`, `/payments/batches`, `/ledger/advances*`, `/reports/cash-bank-book`, `/bonus/*`, `/sales/*`, and `/feed/financial-summary` remain blocked for center-scoped staff until server-side center-scoped read endpoints are explicitly authorized/implemented.
2. **Read-Only Gate 4.5 Boundary:** Operational write mutations (intake recording, bill generation, payout settlement, advance disbursement, ledger voucher entry, stock purchase/sale, rate-chart draft/publish, biometric/RFID card writes), Phase 5 SQLite/outbox offline synchronization, and Bluetooth/EKOMILK/scale/printer hardware plugins are intentionally not implemented.
3. **Physical Device & Live Backend QA:** Verified on Chromium Web (`390x844` and `840x1024`) with mocked APIs plus Hermes Android `.hbc` production bundle compilation; live API integration and on-device Android camera/hardware testing require separate physical-device QA once Gate 4.5 is approved.
4. **Playwright Headless SSE Note:** Headless mock fulfillment for `/customers/events` closes immediately after the mock payload, causing `useCustomerRealtimeSync` fallback polling to trigger extra Farmer home/collection refetches in headless screenshots; a persistent real backend SSE stream keeps the socket open.
