# DFarm Dairy Admin — Disabled, Incomplete, Broken & Missing Features Register

**दस्तऐवज क्रमांक:** Document 7 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Note:** Prompt 1 हा **Read-Only Discovery** टप्पा असल्याने कोणताही bug येथे दुरुस्त केलेला नाही. सर्व नोंदी Prompt 2–5 साठी अधिकृत Gap Register आहेत.

---

## 1. Summary of Non-Standard Functionality Statuses (21 Items from 179 Total)

| Status Category | Count | IDs |
|---|---|---|
| `DISABLED UNINTENTIONALLY` | **3** | `DA-RFID-002`, `DA-RFID-003`, `DA-RFID-004` |
| `INACCESSIBLE` | **1** | `DA-QUAL-001` |
| `NOT IMPLEMENTED` | **2** | `DA-PROFILE-007`, `DA-SESSION-004` |
| `NEEDS BUSINESS CONFIRMATION` | **1** | `DA-PROFILE-008` |
| `BACKEND ONLY` | **7** | `DA-AUTH-011`, `DA-PROFILE-006`, `DA-FARMER-006`, `DA-PAY-006`, `DA-FEED-007`, `DA-STORE-007`, `DA-ORDER-006` |
| `PARTIALLY IMPLEMENTED` | **7** | `DA-LEGAL-002`, `DA-SHELL-007`, `DA-RFID-005`, `DA-LIVECOL-004`, `DA-LIVECOL-005`, `DA-LIVECOL-006`, `DA-PAY-005` |
| **Total Non-Standard Items** | **21** | *(उर्वरित 158 = 156 `IMPLEMENTED – NEEDS RUNTIME VERIFICATION` + 2 `FULLY IMPLEMENTED – SOURCE VERIFIED`)* |

---

## 2. Critical & High-Priority Functional Gaps

| Gap ID | Functionality ID(s) | Priority | Status | Source Evidence | Problem / Missing Part | Business Impact | Future Test Required |
|---|---|---|---|---|---|---|---|
| `GAP-01` | `DA-RFID-002`, `DA-RFID-003`, `DA-RFID-004`, `DA-RFID-005` | **P0 / HIGH** | `DISABLED UNINTENTIONALLY` / `PARTIALLY IMPLEMENTED` | `RfidManagement.tsx:24, 344-365`; `packages/shared-types/src/permissions.ts`; `PermissionService.ts` | `const canManageRfid = hasPermission('MANAGE_RFID')` — हा token permission catalog, aliases किंवा legacy compat tokens कुठेच नाही! परिणामी **Owner / Primary Admin सह सर्व roles साठी** Assign, Unassign, Mark Lost आणि Issue Dairy Debit Card बटणे लपतात. (उलट Revoke/Reactivate वर guard च नाही — विसंगती). Backend वर मात्र `rfid:manage` आणि `rfid:manage_dairy_debit_cards` कार्यरत आहेत. | Dairy Admin web वरून नवीन शेतकरी किंवा विक्रीसाठी RFID कार्ड देता/बंद करता येत नाही. | Prompt 2: Owner login ने `/rfid/cards` उघडून buttons गायब असल्याचे reproduce करा. |
| `GAP-02` | `DA-PROFILE-008` | **P0 / HIGH** | `NEEDS BUSINESS CONFIRMATION` | `dairies.routes.ts:1294, 1900-1972`; `dairy-store.routes.ts:149`; `DairyProfile.tsx` | `hasOwnShop` फक्त Dairy तयार करताना सेट होतो. त्यानंतर वाचण्याचा (profile मध्ये) किंवा बदलण्याचा कोणताही UI किंवा API endpoint नाही. | Dairy सुरू झाल्यावर दुकान नंतर चालू/बंद करायचे असल्यास business workflow अडकतो. | Prompt 2/3: `hasOwnShop=true` आणि `false` दोन्ही Dairies साठी Fresh Milk vs Dairy Store वर्तन तपासा. |
| `GAP-03` | `DA-QUAL-001` | **P1 / MEDIUM** | `INACCESSIBLE` | `App.tsx:280`; `Sidebar.tsx`; `QualityAnalytics.tsx:43` | `/quality/analytics` route नोंदलेला आहे पण `Sidebar.tsx` मध्ये link नाही. तसेच `chartData` मध्ये `filteredReadings` ऐवजी `readings` वापरले आहेत आणि `YAxis domain={[3.0, 10.0]}` मुळे CLR values (25–30) clip होतात! | Dairy Admin ला ही स्क्रीन कधीच सापडत नाही; थेट URL ने उघडल्यास चुकीचा chart दिसतो. | Prompt 2: `/quality/analytics` direct navigation + filter test + CLR scale check. |
| `GAP-04` | `DA-AUTH-011` | **P2 / MEDIUM** | `BACKEND ONLY` | `staff.routes.ts:646-859`; `StaffManagement.tsx` | Staff email/OTP invitation endpoints backend वर आहेत पण Dairy Admin UI मध्ये नाहीत (फक्त direct staff create उपलब्ध; invite activate फक्त Customer App मध्ये). | Self-service onboarding link पाठवून staff activate करता येत नाही. | Prompt 3: API-level test for invitation lifecycle. |
| `GAP-05` | `DA-PROFILE-006` | **P2 / LOW** | `BACKEND ONLY` | `dairies.routes.ts:2285`; `DairyProfile.tsx` | `PATCH /api/v1/dairies/:id/location` API उपलब्ध आहे पण `DairyProfile.tsx` मध्ये GPS coordinate edit UI नाही. | Nearby discovery साठी Dairy Admin स्वतःचे location update करू शकत नाही. | Prompt 3: API permission & validation check. |
| `GAP-06` | `DA-PROFILE-007` | **P1 / MEDIUM** | `NOT IMPLEMENTED` | `staff.routes.ts:236` (GET only) | Dairy Centers / Branches तयार करणे, संपादित करणे किंवा बंद करणे यासाठी Dairy Admin UI व API नाही. | बहु-केंद्र (multi-center) Dairy ला नवीन केंद्र जोडण्यासाठी Super Admin किंवा DB वर अवलंबून राहावे लागते. | Confirm business intent with product owner. |
| `GAP-07` | `DA-SESSION-004` | **P2 / LOW** | `NOT IMPLEMENTED` | `CollectionSessions.tsx` | Web Admin मध्ये स्वतःहून नवीन Collection Session उघडण्याचे बटण नाही (फक्त Close उपलब्ध; Open kiosk/scheduler करते). | एखादे केंद्र वेळेबाहेर सुरू करायचे असल्यास web admin मधून शक्य नाही. | Confirm whether intentional (kiosk-only). |
| `GAP-08` | `DA-FARMER-006` | **P1 / MEDIUM** | `BACKEND ONLY` | `api/index.ts:1071-1089` (unused) | `customers.suspend`, `customers.reactivate`, `customers.updateProfile` हे तीनही API methods `api/index.ts` मध्ये आहेत पण UI मध्ये वापरलेले नाहीत. | Dairy Admin शेतकऱ्याचे profile edit किंवा तात्पुरते suspend करू शकत नाही (फक्त delete/restore आहे). | Prompt 3: API tests + business confirmation. |
| `GAP-09` | `DA-LEGAL-002` | **P1 / MEDIUM** | `PARTIALLY IMPLEMENTED` | `AccountDeletionPage.tsx:1-64`; `publicDeletion.routes.ts` | React SPA `/account-deletion` ही फक्त static माहिती देते — OTP-verified deletion request form जोडलेला नाही (तो फक्त backend-served HTML वर आहे). | Play Store / DPDP compliance साठी SPA URL दिल्यास वापरकर्त्याला थेट विनंती करता येणार नाही. | Prompt 2: SPA page vs backend HTML comparison. |
| `GAP-10` | `DA-SHELL-007` | **P2 / LOW** | `PARTIALLY IMPLEMENTED` | `Header.tsx:33-39, 137-170`; `api/index.ts:3156` (unused) | Notifications drawer मध्ये empty state नाही आणि `notifications.markRead` button जोडलेला नाही. | वाचलेल्या सूचना कायम unread राहतात. | Prompt 2: Empty & mark-read UX verification. |
| `GAP-11` | `DA-PAY-005`, `DA-PAY-006` | **P1 / MEDIUM** | `PARTIALLY IMPLEMENTED` / `BACKEND ONLY` | `PaymentRegister.tsx:281-345`; `api/index.ts:2632-2695` | Union Bank integration हे थेट SFTP/API नसून CSV/CAPS file export + manual statement paste आहे; UTR entry `window.prompt()` ने होते; beneficiary bank edit/history/status inquiry ला UI नाही. | Manual steps मुळे human error व automated browser test मध्ये अडथळे. | Prompt 2/3: Export + manual UTR reconcile + reversal tests. |
| `GAP-12` | `DA-FEED-007` | **P2 / MEDIUM** | `BACKEND ONLY` | `api/index.ts:2140, 2184, 2374, 2489, 2502` | Feed category create, product edit, supplier payments list, manual stock adjustment आणि reconciliation APIs ला UI नाही. | चुकीची किंमत/नाव किंवा stock तफावत UI मधून दुरुस्त करता येत नाही. | Prompt 3: API tests. |
| `GAP-13` | `DA-STORE-007` | **P2 / LOW** | `BACKEND ONLY` | `api/index.ts:4785, 4789` | Custom Dairy Store categories list/create ला UI नाही (फक्त default categories वापरल्या जातात). | नवीन store category जोडता येत नाही. | Prompt 3: API test with `hasOwnShop=true/false`. |
| `GAP-14` | `DA-ORDER-006` | **P1 / MEDIUM** | `BACKEND ONLY` | `api/index.ts:4958, 4968`; `DairyOrdersPage.tsx:52` | Order refund आणि order notifications UI नाही. तसेच `assigneeName` state आहे पण input field नाही; delivery policy modal मध्ये `slots` व `freeDeliveryMinOrder` नाहीत. | Online-paid रद्द झालेल्या orders चा refund Dairy Admin web मधून देता येत नाही. | Prompt 2/3: Order cancel & refund API check. |
| `GAP-15` | `DA-LIVECOL-004`, `005`, `006` | **P1 / MEDIUM** | `PARTIALLY IMPLEMENTED` | `LiveCollectionCounter.tsx:198-262, 415-521` | BLE/Scale parsing फक्त browser Web Bluetooth वर चालते; `fatOffset`/`snfOffset` software offsets **server Rate Preview (`DA-LIVECOL-002`) मध्ये लागू होत नाहीत** (फक्त submit वेळी होतात!) आणि ते persist होत नाहीत. | Preview दर व प्रत्यक्ष saved दर वेगळे येऊ शकतात! | Prompt 2: Offset लावून Preview vs Submit compare करा. |

---

## 3. Code-Level Security, UX & Consistency Gaps (Found During Source Audit)

| # | Location | Severity | Finding (Do Not Fix in Prompt 1) |
|---|---|---|---|
| 1 | `dairy-admin.routes.ts:1149, 1260` | **HIGH (Prompt 4)** | `POST /stations/:id/block` व `/unblock` मध्ये `authorizePermission('devices:manage')` ऐवजी hardcoded `allowedAdminRoles` वापरले आहेत; तसेच `CENTER_MANAGER` check (`req.user.centerId && currentDev.center_id !== req.user.centerId`) रिकामा `centerId` किंवा multi-center `centerIds` असल्यास तपासणी टाळू शकतो! |
| 2 | `AdvancesManagement.tsx:50-58` | **MEDIUM (Prompt 4)** | Pure permission gating ऐवजी frontend वर role-based fallback आहे (permission revoke केली तरी बटण दिसू शकते; backend 403 देईल). |
| 3 | `App.tsx` & `ReportsHub.tsx` | **MEDIUM** | अनेक frontend permission tokens backend canonical catalog पेक्षा वेगळे आहेत: `rate_charts:approve` (should be `APPROVE_RATE_CHART`), `reports:read` (फक्त `PLATFORM_OPERATOR` कडे), `payments:read`, `customers:register`, `APPROVE_REGISTRATIONS`, `GENERATE_BILLS`, `MANAGE_COLLECTIONS`, `MANAGE_DEVICES`, `MANAGE_FACE_ENROLLMENT`, `MANAGE_FEED_INVENTORY`, `MANAGE_RATE_CHARTS`, `RECONCILE_PAYMENTS`, `RECORD_FEED_SALES`, `VIEW_AUDIT_LOGS`, `VIEW_DASHBOARD`, `VIEW_LEDGER`, `VIEW_REPORTS`. |
| 4 | Multiple pages (Frontend unguarded buttons) | **MEDIUM (Prompt 4)** | Soft-delete/Restore farmer, Face Re-enroll/Revoke, Close session, Adjust collection, Revoke/Reactivate Dairy Debit card, Cancel bill, Ledger Adjustment, Register device, Profile edit या बटणांवर frontend permission guard नाही — केवळ backend 403 वर अवलंबून. |
| 5 | `BillingManagement.tsx` | **MEDIUM** | Default cycle dates hardcoded आहेत (`2026-11-01` ते `2026-11-15`); search/filter bar नाही; फक्त एकेका शेतकऱ्याचे बिल काढता येते (bulk bill run नाही). |
| 6 | `Dashboard.tsx` | **LOW** | Participation table `.slice(0, 50)` वर मर्यादित (pagination नाही); `Refresh` बटण फक्त `refetchMetrics()` कॉल करते; Date Range mode Session Monitoring ला लागत नाही. |
| 7 | `CustomerDetail.tsx` | **MEDIUM** | सर्व bills व payments fetch करून client-side filter करते; `if (isLoading || !customer)` मुळे 404 आल्यास infinite spinner अडकतो! |
| 8 | `AdvancesManagement.tsx`, `PaymentRegister.tsx` | **LOW** | Native browser `window.prompt()` वापरले आहे (reject reason आणि UTR entry साठी). |
| 9 | `StaffManagement.tsx` | **LOW** | Suspend/Activate action कोणतेही ConfirmationModal न विचारता थेट चालते. |
| 10 | `AuditLogViewer.tsx` | **LOW** | Action dropdown मध्ये फक्त 8 जुने पर्याय hardcoded (Advances, Bonus, Buyers, Store, Orders, Support actions गाळलेले). |
| 11 | `Header.tsx` | **LOW** | 0 डिव्हाइस असतानाही `"All Devices Synced"` दाखवते. |
| 12 | `MilkTankInventoryTab.tsx` | **LOW** | Reverse movement मध्ये `"Operator audit reversal"` हे कारण hardcoded आहे. |
| 13 | `LiveCollectionCounter.tsx` | **LOW** | Search text बदलल्यावर `idMethod` reset होत नाही. |
| 14 | `FeedInventory` (`/feed/sales` route) | **LOW** | `/feed/sales` hidden alias route हा `FeedInventory.tsx` उघडतो पण default `products` tab च उघडतो (`sales` tab नाही). |
| 15 | `ActivationPage.tsx` & legacy pages | **LOW** | UI theme inconsistency: जुना orange (`#FF6A00`) आणि नवीन heritage green (`#173F33`) यांचे मिश्रण. |
| 16 | `DairyOrdersPage.tsx` | **MEDIUM (Prompt 3)** | Control-plane `buyer_seller_orders` वरील COD collection confirmation हे Tenant DB च्या `dairy_cash_bank_entries` मध्ये mirror होते का याची खात्री source मध्ये नाही. |

---

## 4. Unused Frontend API Methods Reference
एकूण **39** unused methods `apps/dfarm-dairy-admin/src/api/index.ts` मध्ये आहेत — त्यांची संपूर्ण यादी Document 4 (`DAIRY_ADMIN_ROUTE_COMPONENT_API_MATRIX.md` Section 3) मध्ये दिलेली आहे.

## 5. Missing Automated Test Infrastructure
- **Playwright E2E tests for `apps/dfarm-dairy-admin`:** **0 files** (`apps/dfarm-super-admin/e2e/` मध्ये 7 `.spec.ts` आहेत, पण Dairy Admin मध्ये नाहीत; फक्त 7 जुने `e2e-screenshots/` आहेत).
- **`DA-*` IDs without linked automated test file:** **55 / 178** Dairy Admin+Public+Shell items (`69.1%` linked; `30.9%` unlinked).
`,Overwrite:true,Path: