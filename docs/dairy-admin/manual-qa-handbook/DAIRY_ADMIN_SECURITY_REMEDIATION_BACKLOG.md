# DFarm Dairy Admin — Prioritized Security Remediation Backlog (For Prompt 5)

**दस्तऐवज क्रमांक:** Prompt 4 Report 7 of 8 | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Note:** No product code was edited in Prompt 4. Fix items in strict priority order in Prompt 5!

| Priority | IDs | Area | Fix Required | Regression Test |
|---|---|---|---|---|
| **P0 (Fix First)** | `DA-SEC-001` / `DA-BUG-005` | `dairy-admin.routes.ts:1149,1192,1260` | Replace hardcoded `allowedAdminRoles` with `authorizePermission('devices:manage')`; enforce `resolveStaffCenterScope()` checking full `centerIds` (fail-closed if empty!). | `SEC-RBAC-07` (`403/403` for empty & cross-center `CENTER_MANAGER`) |
| **P0** | `DA-SEC-003` / `DA-BUG-001` | `RfidManagement.tsx:24` | Replace non-existent `MANAGE_RFID` with `rfid:manage` / `rfid:manage_dairy_debit_cards`; guard Revoke/Reactivate buttons consistently. | Playwright `/rfid/cards` + `rfid` RBAC tests |
| **P0** | `DA-SEC-004` / `DA-BUG-002`, `003`, `004` | `App.tsx`, `AdminLayout.tsx`, `AuditLogViewer.tsx`, `FeedInventory.tsx` | Add global React `ErrorBoundary` + null-safe string/number guards on `/audit` & `/feed/*`. | Playwright blank-screen crash tests |
| **P1** | `DA-SEC-002` | `package.json` (`zod`, `axios`, transitives) | Upgrade direct deps `zod` & `axios` safely; audit lockfile for transitive fixes (`cross-spawn`, `ws`, `js-yaml`). | Full Vitest + backend test suite + `npm audit --omit=dev` |
| **P1** | `DA-SEC-010` / `DA-BUG-015`, `026`, `027` | `BuyerOrderService.ts`, `payroll.service.ts`, `reports.routes.ts` | Fix ₹800 manual advance recovery Cash Book bug (`600 !== 1400`); add transactional `dairy_cash_bank_entries` mirrors for COD confirm & Payroll disburse. | `unified-dairy-operations.test.mjs:572` + cross-DB mirror tests |
| **P1** | `DA-BUG-014` | `LiveCollectionCounter.tsx` | Apply `fatOffset`/`snfOffset` identically in Server Rate Preview and Submit payload (or clearly forbid unapplied preview). | `GOR-UI-01` offset parity check |
| **P2** | `DA-SEC-005` / `DA-BUG-006` | `dairies.routes.ts:1294`, `DairyProfile.tsx` | Reject silent unknown fields (`400`) on `PATCH /:id/config` and/or add Super Admin audited `hasOwnShop` toggle endpoint + read-only indicator in Dairy Profile. | `P3-CFG-001` + `hasOwnShop` true/false Fresh Milk test |
| **P2** | `DA-SEC-006`, `007`, `014` | `AdvancesManagement.tsx`, `App.tsx`, `ReportsHub.tsx` | Remove role fallbacks; align 17 non-canonical FE permission tokens to backend catalog; add FE guards on unguarded buttons. | Custom `REVOKE` override Playwright + API matrix |
| **P2** | `DA-SEC-008`, `009`, `011` | `rate-limit.ts`, `app.ts:32`, `cors.ts:55` | Narrow `16mb` JSON limit to OCR routes; restrict CORS dev bypass strictly to `development`/`test` (not `staging`); plan shared rate-limit store for scaled prod. | Header, CORS & payload-size regression tests |
| **P3** | `DA-SEC-012`, `013` | `AccountDeletionPage.tsx`, Render Prod Env | Wire SPA `/account-deletion` to OTP API + verify `d.farm.expart@gmail.com` typo; confirm Render prod env `ALLOW_TEST_PREVIEW_OTP=false`. | Manual compliance check + Playwright `/account-deletion` |
