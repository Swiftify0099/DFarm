# DFarm Super Admin — संपूर्ण Manual Tester Handbook (मुख्य मार्गदर्शिका)

**दस्तऐवज क्रमांक:** Document 1 of 9  
**प्रोजेक्ट / Repository:** `Swiftify0099/DFarm`  
**तपासलेली Branch:** `fix/category-aware-milk-measurement-parity`  
**Commit SHA (HEAD):** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**विश्लेषण प्रकार:** Static Source Code + Migration + Test Spec Analysis (Read-Only)  
**भाषा:** सोपी मराठी + English Technical Terms  
**आवृत्ती तारीख:** 2026-12-31  

> [!IMPORTANT]
> **Evidence Status चा नियम (प्रामाणिकता हमी):**  
> हे Handbook थेट source code वाचून तयार केले आहे. या सत्रात live backend, production database किंवा live browser वर कोणतीही destructive किंवा runtime test चालवलेली नाही. त्यामुळे खालील सर्व कोड-आधारित माहिती **`SOURCE VERIFIED`** आहे. प्रत्यक्ष live प्रणालीत Pass/Fail तपासण्याची जबाबदारी Human Manual Tester ची आहे (`NOT VERIFIED` → Tester execution नंतर `RUNTIME VERIFIED` / `DATABASE VERIFIED`).

---

## या Handbook संचातील सर्व 9 दस्तऐवज

| क्र. | दस्तऐवजाचे नाव | मुख्य उपयोग |
|---|---|---|
| 1 | `SUPER_ADMIN_COMPLETE_MANUAL_TESTER_GUIDE.md` | **मुख्य Handbook** (व्यवसाय, आर्किटेक्चर, सर्व Modules, कार्यपद्धती, Verification, Troubleshooting, Glossary) |
| 2 | `SUPER_ADMIN_FUNCTIONALITY_CATALOGUE.md` | प्रत्येक button, tab, modal, filter, API action चे A ते M पर्यंत संपूर्ण **Master Inventory** (138 IDs) |
| 3 | `SUPER_ADMIN_BUSINESS_WORKFLOW_IMPACT_MAP.md` | End-to-End Business Workflows, Mermaid Diagrams, DB Relationships, Module-to-Module Impact Matrix |
| 4 | `SUPER_ADMIN_COMPLETE_MANUAL_TEST_CASES.md` | सर्व Positive, Negative, Boundary, State Transition, Persistence, Integration, Permission व Regression Test Cases |
| 5 | `SUPER_ADMIN_GORILLA_EXPLORATORY_TEST_PLAN.md` | सर्व modules साठी सुरक्षित **Gorilla Testing** व Exploratory Charters |
| 6 | `SUPER_ADMIN_FORM_FIELD_REFERENCE.md` | प्रत्येक Form, Field, Validation, Default, Error Message, DB Mapping, Dependent Controls (`hasOwnShop` सह) |
| 7 | `SUPER_ADMIN_ROLE_PERMISSION_TEST_GUIDE.md` | Role Matrix (`SUPER_ADMIN` vs `PLATFORM_OPERATOR` vs Dairy/Customer Roles), Frontend vs Backend Auth तपासणी |
| 8 | `SUPER_ADMIN_API_DATABASE_IMPACT_REFERENCE.md` | Frontend Action → API → Service/Repo → DB Table/Columns → Audit → Downstream Map |
| 9 | `SUPER_ADMIN_MANUAL_TEST_EXECUTION_TEMPLATE.md` | Human Tester साठी थेट भरण्याजोगे Execution Sheet, Defect Log, Evidence Tracker व Sign-off Template |

---

## 1. DFarm व्यवसाय आणि Super Admin चा उद्देश (Business Overview)

DFarm ही एक **Multi-Tenant Smart Dairy Management Platform** आहे. अनेक स्वतंत्र दुग्ध व्यवसाय (Dairy Cooperatives / Private Dairies) एकाच प्लॅटफॉर्मवर सुरक्षितपणे चालतात.

**Super Admin Console** (`apps/dfarm-super-admin`) हे DFarm चे **Central Control Plane** आहे. हे ॲप फक्त प्लॅटफॉर्म चालवणाऱ्या अंतर्गत टीमसाठी आहे — कोणत्याही एका डेअरीच्या कर्मचारी किंवा शेतकऱ्यांसाठी नाही.

### Central Database vs Tenant Database (सर्वात महत्त्वाची संकल्पना)

| संकल्पना | Database | काय साठवले जाते? | का वेगळे ठेवले आहे? | Evidence |
|---|---|---|---|---|
| **Control-Plane Database** | `dfarm_central` | Organizations (Dairies), Primary Admin/Staff `users`, `dairy_admin_invitations`, `dairy_database_mappings`, `platform_audit_logs`, `central_hardware_inventory`, `amc_plans`, `amc_subscriptions`, `platform_alerts`, `global_rate_policies`, `global_fat_snf_adjustment_policies`, `support_diagnostic_sessions`, `central_store_*`, `buyer_*`, `dairy_bank_details`, OTP challenges, SSE tickets, revoked tokens | सर्व प्लॅटफॉर्म स्तरावरील governance, billing, auth आणि केंद्रीय व्यवस्थापन एका जागी ठेवण्यासाठी | `SOURCE VERIFIED` (`packages/database/src/catalog.ts`, `supabase/migrations/`) |
| **Tenant Operational Database** | `dfarm_tenant_<code>_<hash>` (प्रत्येक डेअरीसाठी स्वतंत्र physical PostgreSQL DB) | शेतकरी (`customers`), RFID cards, Face biometric templates, Rate charts, Milk collections, Kiosk shift sessions, Double-entry ledger, Monthly bills, Payouts, Feed inventory/sales, Employees/payroll, Dairy store products, Milk tanks, Calibration vault, Support helpdesk tickets | एका डेअरीचा डेटा दुसऱ्या डेअरीला चुकूनही दिसू नये (strict physical isolation) | `SOURCE VERIFIED` (`TenantDatabaseManager.ts`, `TenantDatabaseControlService.ts`, `catalog.ts`) |

> [!NOTE]
> `packages/database/src/catalog.ts` मध्ये एकूण **86 migration entries** आहेत: **19 `CONTROL_PLANE`**, **55 `TENANT_OPERATIONAL`**, **10 `SHARED`**, आणि **1 quarantined** (`031_remove_dairy_admin_7507495615.sql`). म्हणजेच Control-Plane Track मध्ये **29** आणि Tenant Track मध्ये **65** active migrations आहेत (`SOURCE VERIFIED`).  
> **लक्ष द्या (Known UI Gap):** `TenantDatabaseManagerPage.tsx` स्क्रीनवर अजूनही hardcoded `"37 Versioned Migrations"` दाखवले जाते!

---

## 2. तांत्रिक आर्किटेक्चर (Verified Architecture Map)

```mermaid
flowchart TD
    UI["React 19 + Vite + TanStack Query<br/>apps/dfarm-super-admin/src"] -->|"fetch + Bearer JWT<br/>(sessionStorage)"| API["Express API Gateway<br/>/api/v1 (services/backend/src/app.ts)"]
    UI -.->|"POST /super-admin/events/ticket<br/>GET /super-admin/events (SSE)"| SSE["SuperAdminRealtimePublisher<br/>(In-memory Ring Buffer: 200 events)"]
    API --> MW["Middleware:<br/>authenticate / optionalAuthenticate<br/>requirePlatformStaffRole / requireSuperAdminRole<br/>authorizePermission / authorizeRoles"]
    MW --> RT["Routers:<br/>auth, dairies, super-admin,<br/>tenant-database, central-store, central-orders"]
    RT --> SVC["Services / Repositories:<br/>PostgresSuperAdminRepository<br/>TenantDatabaseControlService<br/>TenantDatabaseManager<br/>CentralStoreService / BuyerOrderService<br/>AmcEntitlementService / SupportHelpdeskService<br/>DairyMeasurementConfigService"]
    SVC --> CDB[("Control-Plane DB<br/>dfarm_central")]
    SVC --> TDB[("Isolated Tenant DBs<br/>dfarm_tenant_*")]
    SVC --> EXT["External Gateways:<br/>Dove SMS / Email (Brevo/Gmail/Resend/SMTP)<br/>Google Maps JS API / Razorpay HMAC / Supabase Storage"]
```

### महत्त्वाच्या तांत्रिक नोंदी (`SOURCE VERIFIED`)

1. **API Base URLResolution** (`apps/dfarm-super-admin/src/api/client.ts`):
   - `VITE_API_BASE_URL` किंवा `VITE_API_URL` वापरतो (शेवटी `/api/v1` नसेल तर जोडतो).
   - `DEV` मोडमध्ये fallback: `http://localhost:4000/api/v1`.
   - Production fallback: `https://dfarm-backend.onrender.com/api/v1`.
   - `VITE_APP_ENV=staging` असताना production backend URL ब्लॉक करून `STAGING_ISOLATION_VIOLATION` error देतो.
2. **Session Storage सुरक्षा** (`api/client.ts`):
   - Session `sessionStorage` (`dfarm_super_admin_session`) आणि memory मध्ये साठवले जाते; जुन्या `localStorage` मधील token सुरक्षितपणे हलवून `localStorage` साफ केले जाते.
   - `401` आल्यास `authorizedSafeFetch` आपोआप `POST /api/v1/auth/refresh-token` ने एकाच in-flight promise मधून token refresh करण्याचा प्रयत्न करतो. Refresh `401/403` आल्यास `dfarm:super-admin-auth-expired` event टाकून logout करतो.
3. **Realtime SSE Stream** (`useSuperAdminRealtimeEvents.ts` + `SuperAdminRealtimePublisher.ts`):
   - Token URL मध्ये न पाठवता आधी `POST /super-admin/events/ticket` द्वारे 30 सेकंदांचा single-use ticket घेतला जातो.
   - Events: `SUPPORT_SESSION_CREATED/REVOKED/EXPIRED`, `ALERT_CREATED/ACKNOWLEDGED/RESOLVED`, `DAIRY_CREATED/ACTIVATED/SUSPENDED/REACTIVATED/UPDATED/DEPROVISIONED`, `RESYNC_REQUIRED`.
   - Stream बिघडल्यास (`ERROR`) फक्त तेव्हाच UI `60s` च्या fallback polling वर जाते.
4. **Rate Limiting** (`services/backend/src/middleware/rate-limit.ts` व `auth.routes.ts`):
   - Global `/api/v1`: env `RATE_LIMIT_MAX_REQUESTS` / `RATE_LIMIT_WINDOW_MS` (test मध्ये 10000).
   - OTP Request: 10 req/min/IP (`NODE_ENV=test` मध्ये 200).
   - OTP Verify: 20 req/min/IP (`NODE_ENV=test` मध्ये 200).
   - Invitation OTP Request: 10 req/15min; Invitation Activate: 20 req/15min.
5. **Frontend Timeout** (`api/client.ts`):
   - नेहमीच्या requests साठी `15s` (test मध्ये `400ms`).
   - `createDairy` साठी `60s`; `resendInvitation` / `directActivatePrimaryAdmin` साठी `25s`.

---

## 3. सर्व Modules आणि Routes चा संपूर्ण नकाशा

### 3.1 Public Routes (लॉगिनशिवाय उघडणारी पाने)

| Route | Component | उद्देश | Sidebar मध्ये? | Evidence |
|---|---|---|---|---|
| `/login` | `LoginPage.tsx` | Provisioned Super Admin / Platform Operator साठी OTP Login | नाही | `SOURCE VERIFIED` |
| `/activate` | `ActivationPage.tsx` | नवीन डेअरीच्या Primary Dairy Admin साठी Email Link + Mobile OTP Activation | नाही | `SOURCE VERIFIED` |
| `/privacy`, `/privacy-policy` | `PrivacyPolicyPage.tsx` | Privacy Policy (Google OAuth / Play Store compliance) | नाही | `SOURCE VERIFIED` |

### 3.2 Authenticated Sidebar Modules (एकूण 17 Menu Items)

| क्र. | Sidebar नाव | Route | Component | मुख्य व्यवसाय उद्देश |
|---|---|---|---|---|
| 1 | Dashboard | `/` | `DashboardPage.tsx` | संपूर्ण प्लॅटफॉर्मचे KPIs, onboarding trend, geographic spread व ताज्या नोंदी एकाच ठिकाणी पाहणे |
| 2 | Dairy Management | `/dairies` | `DairyListPage.tsx` | डेअरी tenants तयार करणे, शोधणे, DB आरोग्य पाहणे, suspend/reactivate/delete करणे |
| 3 | DFarm Central Store | `/central-store/products` | `CentralStoreProductsPage.tsx` | DFarm मालकीच्या केंद्रीय उत्पादनांची यादी, किंमत, स्टॉक, visibility व images व्यवस्थापित करणे |
| 4 | Central Store Orders | `/central-store/orders` | `CentralOrdersPage.tsx` | Central Store चे buyer orders fulfill करणे, COD confirm, delivery coverage policy व schedulers चालवणे |
| 5 | Tenant Database Manager | `/databases` | `TenantDatabaseManagerPage.tsx` | निवडलेल्या डेअरीच्या physical PostgreSQL DB मधील tables, schema, records, migrations तपासणे व controlled CRUD करणे |
| 6 | Admin & Operator Management | `/admins` | `AdminListPage.tsx` | Primary Dairy Admins आणि Platform Operators यांची यादी, resend invite व नवीन operator तयार करणे |
| 7 | Dairy Locations & Discovery | `/locations` | `DairyLocationsPage.tsx` | Customer App nearby discovery साठी डेअरींचे GPS coordinates व्यवस्थापित करणे |
| 8 | Global Rate Policies | `/policies/rate` | `GlobalRatePoliciesPage.tsx` | फेडरेशन स्तरावरील Cow/Buffalo किमान दर धोरणे व त्यांची SHA-256 sealed versions बनवणे |
| 9 | Global FAT/SNF Policies | `/policies/fat-snf` | `GlobalFatSnfPoliciesPage.tsx` | दुधाच्या FAT/SNF गुणवत्तेनुसार deduction/bonus brackets चे global धोरण व versions व्यवस्थापित करणे |
| 10 | Hardware Inventory & Allocation | `/hardware` | `HardwareInventoryPage.tsx` | Analyzer, Scale, RFID, Kiosk, Printer, Camera रजिस्टर करणे व डेअरीला allocate/unassign करणे |
| 11 | AMC & Service Management | `/amc` | `AmcManagementPage.tsx` | AMC Plans, Dairy subscriptions, Razorpay/manual activation, grace/expiry policy, suspend/reactivate/close व audit |
| 12 | Platform Monitoring & Alerts | `/monitoring` | `MonitoringPage.tsx` | Control-plane DB, API, SMS, Email यांसारख्या services ची स्थिती दर 10 सेकंदांनी पाहणे |
| 13 | Support Helpdesk Queue | `/support-queue` | `PlatformSupportQueuePage.tsx` | डेअरींनी platform कडे escalate केलेली tickets पाहणे, reply, team routing व resolve करणे |
| 14 | Diagnostic Support Access | `/support-access` | `SupportAccessPage.tsx` | विशिष्ट तिकिटासाठी मर्यादित वेळेचे (15/30/60 मि.) audited diagnostic support session सुरु/रद्द करणे |
| 15 | Platform Reports | `/reports` | `ReportsPage.tsx` | Dairy growth, lifecycle, admin compliance, audit इत्यादी aggregate reports तयार व CSV/JSON export करणे |
| 16 | Audit Logs | `/audit` | `AuditLogsPage.tsx` | Immutable append-only `platform_audit_logs` तपासणे, filter करणे व JSON export करणे |
| 17 | Platform Settings | `/settings` | `PlatformSettingsPage.tsx` | प्लॅटफॉर्म ओळख, DB cluster, SMS, Email, Razorpay boundary व सुरक्षा धोरणांची read-only स्थिती पाहणे |

### 3.3 Nested / Hidden Authenticated Routes (Sidebar मध्ये थेट नसलेली पाने)

| Route | Component | कसे उघडता येते? | विशेष नोंद | Evidence |
|---|---|---|---|---|
| `/dairies/:dairyId` | `DairyDetailPage.tsx` | Dairy row वर किंवा Eye icon वर क्लिक करून | 5 tabs: Overview, Primary Admin, Hardware & Sync, Config, Audit History | `SOURCE VERIFIED` |
| `/dairies/:dairyId/database` | `TenantDatabaseManagerPage.tsx` | फक्त थेट URL ने | **गंभीर BUG:** Component `useSearchParams().get('dairyId')` वाचतो, `useParams().dairyId` नाही! त्यामुळे path param दुर्लक्षित होऊन पहिली डेअरी निवडली जाते. | `SOURCE VERIFIED` |
| `/alerts` | `AlertsPage.tsx` | Topbar Bell icon किंवा Dashboard "Platform Sync Health" कार्ड | Sidebar मधील "Platform Monitoring & Alerts" लिंक `/monitoring` वर जाते, `/alerts` वर नाही! | `SOURCE VERIFIED` |
| `/platform-access` | `PlatformAccessPage.tsx` | AdminListPage मधील "Permission Matrix" बटण किंवा थेट URL | Read-only operator list व 14 permission capabilities दाखवते | `SOURCE VERIFIED` |
| `*` (Fallback) | `<Navigate to="/" />` | कोणत्याही चुकीच्या URL वर | Dashboard कडे redirect करते (लॉगिन नसेल तर `/login`) | `SOURCE VERIFIED` |

---

## 4. Safe Test Data & Operational Safety Rules (अत्यंत महत्त्वाचे)

> [!CAUTION]
> **Live/Production डेटावर पुढील कृती सक्त मनाई आहेत:**  
> 1. खऱ्या ग्राहकाची/डेअरीची `Delete Dairy` (Physical `DROP DATABASE`) किंवा `Suspend Dairy`.  
> 2. खऱ्या `central_store_products` ची किंमत किंवा स्टॉक बदलणे.  
> 3. खऱ्या `amc_subscriptions` बंद/सस्पेंड करणे किंवा खोटा Razorpay payment ID वापरणे.  
> 4. खऱ्या mobile नंबरवर वारंवार SMS OTP किंवा ईमेल पाठवून quota/block लावणे.  
> 5. `Tenant Database Manager` मध्ये खऱ्या financial/operational rows वर Insert/Update/Delete करणे.

### Synthetic Test Data Naming Convention (Run Marker)
प्रत्येक manual test session साठी हा एकमेव marker वापरा:

```text
DFARM_QA_MANUAL_<YYYYMMDD>_<MODULE>_<UNIQUE_ID>
```

उदाहरणे:
- **QA Dairy Name:** `DFARM_QA_MANUAL_20261231_DM_01`
- **QA Admin Email:** तुमच्या QA mailbox चे alias (उदा. `qa+dfarm_20261231@yourdomain.test`)
- **QA Mobile:** Team ने नेमलेला test mobile (या दस्तऐवजात कोणताही खरा password/OTP/JWT/secret दिलेला नाही!)
- **QA Central Product SKU:** `DFARM-QA-20261231-GHEE-01`
- **QA Hardware Serial:** `QA-MA-20261231-001`
- **QA AMC Plan:** `DFARM_QA_MANUAL_20261231_AMC_PLAN_01`
- **QA Policy Code:** `GRP-QA-20261231-01` / `FS-QA-20261231-01`

### Test Data Cleanup नियम
1. फक्त तुम्ही स्वतः तयार केलेल्या आणि `DFARM_QA_MANUAL_` marker असलेल्या synthetic records चीच यादी (Exact UUID, Dairy Code, SKU, Serial) Execution Template मध्ये नोंदवा.
2. मालकी (ownership) बद्दल जराही शंका असल्यास record delete करू नका.
3. QA Dairy हटवण्यासाठी फक्त approved `Delete Dairy` modal वापरा (code टाईप करून); manual SQL वापरू नका.
4. Central Store, Hardware, AMC, Policies मधील records **deactivate / close / unassign** करून ठेवा (अनेक tables मध्ये hard-delete API नाही आणि ते audit-safe आहे).

---

## 5. प्रत्येक Module चे संक्षिप्त व्यवसाय मार्गदर्शन (Module-by-Module Manual Guide)

> प्रत्येक बटनाची, field ची आणि API ची A–M तपशीलवार यादी `SUPER_ADMIN_FUNCTIONALITY_CATALOGUE.md` (Document 2) मध्ये दिली आहे.

### 5.1 Authentication & Primary Admin Activation (`/login`, `/activate`, `/privacy`)
- **का तयार केले:** Public registration पूर्ण बंद ठेवून फक्त `users` टेबलमध्ये `ACTIVE` असलेल्या `SUPER_ADMIN` / `PLATFORM_OPERATOR` यांनाच 2-step SMS OTP प्रवेश देणे. नवीन डेअरीच्या Primary Admin ला Email Token + Mobile OTP द्वारे 2FA activation देणे.
- **मुख्य तपासणी:**
  - `/login` वर चुकीचा/unregistered/Dairy Admin नंबर दिल्यास backend `401` देईल (`PORTAL_ROLE_FORBIDDEN` किंवा `Unauthorized`).
  - `60s` OTP cooldown आणि `5` चुकीच्या प्रयत्नांनंतर challenge बंद होतो (`DoveOtpService.ts`).
  - Session `24 hours` चालतो (`verifyOtp` fallback) आणि Topbar मध्ये countdown दिसतो.
  - `/activate?token=...&dairyCode=...` उघडल्यावर token ची वैधता (48 तास), `CONSUMED`, `REVOKED`, `EXPIRED`, `INVALID` स्थिती तपासली जाते. Token SHA-256 hash स्वरूपात साठवलेला असतो.
  - `ActivationPage` मधील "Proceed to Dairy Admin Login" लिंक `resolveDairyAdminPortalUrl` वापरून `VITE_DAIRY_ADMIN_URL` किंवा `https://dfarm.pankajye5656.workers.dev/login` वर जाते.
- **Common Mistakes:** `NODE_ENV=test` शिवाय `devOtpHint` दिसणार नाही — हे bug नसून security feature आहे! तसेच `DFARM` मधील `Dairy Admin` अकाउंटने Super Admin लॉगिन होत नाही (आणि उलटही नाही).

### 5.2 Dashboard (`/`)
- **का तयार केले:** Super Admin लॉगिन झाल्याबरोबर प्लॅटफॉर्मची ताबडतोब तब्येत (health), डेअरी संख्या, pending onboarding, hardware stock, AMC, policies, support sessions, alerts आणि ताज्या audit नोंदी दाखवण्यासाठी.
- **मुख्य तपासणी:** 8 KPI कार्ड्सवर क्लिक केल्यावर संबंधित पेज उघडते. API/DB fail झाल्यास `DatabaseErrorBanner` दिसतो व `Retry` बटनाने सर्व 5 queries पुन्हा चालतात.
- **Known Code Discrepancies (`SOURCE VERIFIED`):**
  - Sidebar वरील pending dairies badge `status=draft_onboarding` शोधतो, पण नवीन डेअरी `status='ACTIVE'` + `primary_admin_activated=FALSE` म्हणून तयार होते! त्यामुळे Dashboard वर "Onboarding Pipeline" > 0 दिसताना Sidebar badge शून्य दिसू शकतो.
  - `getGlobalAnalytics()` मधील `syncLatencyTrend` नेहमी `[]` (रिकामे) असते.
  - `activeAmcSubscriptions` फक्त `status='ACTIVE'` मोजते; `expiry_date < CURRENT_DATE` असलेला पण `ACTIVE` status ठेवलेला contract `Active` व `Expired` दोन्ही कार्ड्समध्ये मोजला जाऊ शकतो!

### 5.3 Dairy Management (`/dairies` आणि `/dairies/:dairyId`)
- **का तयार केले:** DFarm मधील प्रत्येक नवीन डेअरीची संपूर्ण नोंदणी, isolated tenant database provisioning, Main Center निर्मिती, Primary Admin आमंत्रण, लोकेशन, मापन नियम (Fat/SNF/CLR), shift वेळ, `hasOwnShop` निवड, आणि संपूर्ण जीवनचक्र (activate, suspend, reactivate, permanent deprovision) हाताळण्यासाठी.
- **अत्यंत महत्त्वाच्या Verified गोष्टी / Bugs:**
  1. **Row vs Name click:** `/dairies` टेबलमध्ये **Dairy Business Name** वर क्लिक केल्यास `/databases?dairyId=...` उघडते, तर इतर जागी (row click) `/dairies/:dairyId` उघडते!
  2. **`hasOwnShop` (`CreateDairyModal`):** Step 1 मध्ये `YES` किंवा `NO` निवडणे बंधनकारक आहे (default `undefined`). हे फक्त अतिरिक्त शॉप उत्पादने (curd, paneer, ghee) ठरवते — **Cow व Buffalo दुधाची विक्री नेहमी सुरू राहते.**
  3. **Reset Bug (`CreateDairyModal.handleClose`):** पहिल्यांदा modal उघडताना `morningShiftEndHour=14` आणि `snfRequired=true` असते, पण बंद करून पुन्हा उघडल्यावर `13` आणि `false` होते!
  4. **Email Gating (`SA-BUG-018`):** Tenant DB provisioning `ACTIVE` झाल्याशिवाय activation email पाठवले जात नाही (`Activation email deferred until tenant database provisioning succeeds.`).
  5. **Activation Modal Caveat (`DairyActivationModal.tsx`):** `Instant 1-Click Activate` आणि `Verify via Mobile OTP` बटने `rawToken` वर अवलंबून आहेत, पण `rawToken` DB मध्ये hashed असल्याने नेहमी रिकामा (`''`) असतो! त्यामुळे Super Admin कन्सोलमधून तातडीने सक्रिय करण्यासाठी **`Direct Activate (Root Override)`** हे बटण काम करते (`POST /dairies/:id/activate-admin`).
  6. **Suspend Reason न दिसणे (`dairies.routes.ts`):** `POST /dairies/:id/suspend` फक्त `organizations.status = 'SUSPENDED'` करते; `suspension_reason` आणि `suspended_at` कॉलम update करत नाही (फक्त audit log मध्ये `reason` लिहिते)! त्यामुळे `DairyDetailPage` च्या लाल बॅनरवर `Suspended on —` आणि `""` दिसू शकते.
  7. **Tenant Config Save Gap (`api/client.ts` & `dairies.routes.ts`):** `Tenant Configuration` tab मध्ये `Locale`, `Allow Self Registration`, `Offline Sync Grace Period`, आणि 3 Feature Flag checkboxes दिसतात, **पण `apiClient.updateDairyConfig` हे फक्त `timezone`, `morningShiftStartHour`, `morningShiftEndHour`, `measurementConfig` पाठवतो!** इतर बदल जतन (persist) होत नाहीत व `platform_audit_logs` मध्येही नोंद जात नाही (जरी UI "audited" म्हणत असले तरी!).
  8. **Transfer Admin Disabled:** `SA-BUG-015` मुळे `Transfer Admin` बटण disable आहे व `apiClient.transferPrimaryAdmin` थेट error देतो.
  9. **Deprovision Safety:** `Delete Dairy` साठी exact `confirmDairyCode` टाकणे अनिवार्य आहे. `DF-PLATFORM` (`00000000-0000-0000-0000-000000000001`) कधीही suspend/reactivate/deprovision होत नाही (`403 PLATFORM_ORG_FORBIDDEN`). तसेच `deprovisionTenantDatabase` चालू connections असल्यास `DROP DATABASE` नाकारतो व `DEPROVISION_FAILED` नोंदवतो. `global_customer_identities` व इतर डेअरींचे memberships सुरक्षित राहतात.

### 5.4 DFarm Central Store (`/central-store/products`)
- **का तयार केले:** ज्या डेअरींचे स्वतःचे शॉप नाही (`hasOwnShop=false`) किंवा थेट DFarm च्या central warehouse (`DFARM_CENTRAL_WAREHOUSE`) मधून ghee/paneer/butter विकायचे आहे, त्यासाठी platform-owned product catalogue. हे tenant `dairy_store_products` पेक्षा पूर्णपणे वेगळे आहे (`ownership_type = 'DFARM_STORE'`).
- **मुख्य तपासणी:**
  - SKU नेहमी uppercase होतो आणि unique असतो.
  - `openingStock = 0` आणि `availabilityStatus = 'AVAILABLE'` दिल्यास backend आपोआप `'OUT_OF_STOCK'` करतो.
  - `adjustStock` आणि `updateProduct`/`updatePrice` हे `expectedVersion` (optimistic locking) तपासतात — दोन tabs मधून एकाच वेळी बदलल्यास `409 CONCURRENT_STOCK_CONFLICT` येतो!
  - Stock कधीही negative होऊ शकत नाही (`NEGATIVE_STOCK_NOT_ALLOWED`).
  - Image upload फक्त `JPEG/PNG/WEBP` (≤ 5 MB) आणि **magic bytes** तपासणीसह होते (SVG/HTML/JS ब्लॉक).
  - UI मध्ये Category तयार करण्याचे बटण नाही (`centralStoreApi.createCategory` फक्त API मध्ये उपलब्ध आहे).
  - `PLATFORM_OPERATOR` ला read-only बॅनर दिसतो; write actions लपवलेली आहेत आणि backend ही `403` ने रोखतो.

### 5.5 Central Store Orders (`/central-store/orders`)
- **का तयार केले:** Milk Buyers च्या ऑर्डर्सपैकी `seller_type='DFARM_STORE'` (`organization_id IS NULL`) असलेल्या ऑर्डर्सचे fulfilment, delivery coverage policy (PIN code-based, fail-closed default `deliveryEnabled=false`), COD confirmation आणि subscription/reservation schedulers.
- **Valid Order State Machine** (`packages/shared-types/src/orders.ts`):
  - `PENDING_PAYMENT` → `PLACED` | `CANCELLED`
  - `PLACED` → `ACCEPTED` | `REJECTED` | `CANCELLED`
  - `ACCEPTED` → `PREPARING` | `CANCELLED`
  - `PREPARING` → `READY_FOR_DISPATCH` | `CANCELLED`
  - `READY_FOR_DISPATCH` → `OUT_FOR_DELIVERY`
  - `OUT_FOR_DELIVERY` → `DELIVERED`
  - `DELIVERED`, `CANCELLED`, `REJECTED` = Final (कोणताही पुढचा बदल नाही)
- **Known UI Gaps (`SOURCE VERIFIED`):**
  - UI फक्त `PLACED` वर `Reject` दाखवतो; `CANCEL` बटण कोणताही status असताना UI मध्ये नाही (जरी backend allow करतो).
  - `Delivery Slots`, `Free Delivery Min Order`, `Subscriptions Enabled`, `Refund`, आणि `Notifications` हे backend APIs मध्ये आहेत, पण `CentralOrdersPage` UI मध्ये controls नाहीत.
  - `canManage` मध्ये `platform:admin` ऐवजी `central_orders:manage || dairies:manage || admins:manage` तपासले आहे (SUPER_ADMIN ला तिन्ही आहेत).

### 5.6 Tenant Database Manager (`/databases` आणि `/dairies/:dairyId/database`)
- **का तयार केले:** Super Admin ला प्रत्येक डेअरीच्या स्वतंत्र physical PostgreSQL database ची तब्येत, table list, column schema, masked records आणि नियंत्रित दुरुस्ती (Category A/B वर) करण्यासाठी.
- **4 Data Classification Categories:**
  - **Category A (Operational — `CONTROLLED_CRUD` / `READ_ONLY`):** `rate_charts`, `rate_chart_slabs`, `feed_products`, `feed_inventory`, `notification_templates`, `device_sync_queues`, `organizations`, इ.
  - **Category B (Lifecycle — `LIFECYCLE_ACTION_ONLY`):** `customers`, `milk_collections`, `collection_transactions`, `devices`, `dairy_centers`, `users`, इ. (टीप: UI मध्ये Edit/Insert/Delete बटणे Category B साठीही enabled आहेत आणि backend `CATEGORY_B` ला पूर्ण रोखत नाही — फक्त C व D ला रोखतो! हे मोठे Security/Governance निरीक्षण आहे — tester ने लक्षात ठेवावे!)
  - **Category C (Immutable Financial — `IMMUTABLE_FINANCIAL`):** `customer_ledger_entries`, `ledger_transactions`, `journal_entries`, `farmer_bills`, `customer_payouts`, `feed_sales`, इ. — UI व Backend दोन्हीकडे Insert/Update/Delete ब्लॉक.
  - **Category D (Security Protected — `SECURITY_PROTECTED` / unknown tables fail-closed `READ_ONLY`):** `face_biometric_templates`, `auth_tokens`, `otp_challenges`, `customer_bank_beneficiaries`, आणि यादीत नसलेले कोणतेही नवीन tables!
- **Known Bugs / Caveats (`SOURCE VERIFIED`):**
  1. `/dairies/:dairyId/database` path param वाचला जात नाही (`searchParams.get('dairyId')` वापरतो).
  2. `recordSearch` हे फक्त **चालू page वरील records वर JS filter** लावते — संपूर्ण टेबलवर SQL search नाही!
  3. `Migration Track` tab मधील `APPLIED`/`PENDING` status फक्त `customers` टेबल आहे की नाही यावरून ठरतो — `schema_migrations` वाचून नाही! आणि UI मध्ये `"37 Versioned Migrations"` hardcoded आहे (वास्तविक `TENANT_OPERATIONAL_MIGRATIONS.length = 65`).
  4. `reconcile-mapping` फक्त `last_verified_at = NOW()` करतो (`provisioning_status` बदलत नाही — no-op `CASE`!).
  5. `Cluster Engine` fallback hardcoded `"PostgreSQL 16.2"` आहे (तसेच दुसरीकडे `"PostgreSQL 16"`).
  6. `recordsSortBy` / `recordsSortOrder` साठी UI मध्ये कोणतेही sort controls नाहीत.

### 5.7 Admin & Operator Management (`/admins` आणि `/platform-access`)
- **का तयार केले:** सर्व डेअरींचे Primary Dairy Admins आणि केंद्रीय Platform Staff (`SUPER_ADMIN`, `PLATFORM_OPERATOR`) यांची यादी पाहण्यासाठी, प्रलंबित आमंत्रणे पुन्हा पाठवण्यासाठी, आणि नवीन Platform Operator तयार करण्यासाठी.
- **मुख्य तपासणी / Gaps:**
  - `Delete` (purge) बटण फक्त `import.meta.env.MODE === 'test'` मध्ये दिसते व backend `NODE_ENV !== 'test'` ला `403` देतो.
  - `Transfer` बटण disabled (`SA-BUG-015`).
  - `statusFilter` मधील `"Disabled Only"` साठी backend `getAllDairyAdmins()` कधीही `'disabled'` map करत नाही (फक्त `'active'` किंवा `'pending_verification'`).
  - `search` state दोन्ही tabs मध्ये सामायिक आहे.
  - `Resend Code` बटण `PLATFORM_OPERATOR` लाही दिसते, पण backend `403` ने रोखतो.

### 5.8 Dairy Locations & Discovery (`/locations`)
- **का तयार केले:** Customer App मधील `/api/v1/dairies/nearby` शोधासाठी डेअरींचे खरे GPS अक्षांश-रेखांश (latitude/longitude) व्यवस्थापित करणे.
- **Discovery Eligibility नियम:** फक्त `status === 'active'` आणि valid `latitude`/`longitude` असलेल्या डेअरी `Discovery Active` दिसतात.
- **Google Maps नसेल तेव्हा:** `VITE_GOOGLE_MAPS_API_KEY` नसल्यास "Interactive Map Offline" कार्ड व **Manual Lat/Lng input** तसेच `Detect GPS Coordinates` बटण दिसते.
- **Known Gap:** `PATCH /dairies/:id/location` हे `platform_audit_logs` मध्ये नोंदवत नाही!

### 5.9 Global Rate Policies (`/policies/rate`) आणि Global FAT/SNF Policies (`/policies/fat-snf`)
- **का तयार केले:** संपूर्ण फेडरेशनसाठी किमान दुध दर (floor policy) आणि FAT/SNF quality deduction/bonus brackets ची आवृत्तीबद्ध (versioned) व SHA-256 sealed धोरणे ठरवणे.
- **Known Gaps (`SOURCE VERIFIED`):**
  - `GlobalRatePoliciesPage` मध्ये `STATUTORY_MINIMUM` dropdown पर्याय आहे, **पण `033` SQL constraint `chk_global_rate_policy_type` मध्ये फक्त `STANDARD_BASE`, `SEASONAL_INCENTIVE`, `QUALITY_PREMIUM`, `INTER_DAIRY_BENCHMARK` आहेत!** `STATUTORY_MINIMUM` निवडून तयार केल्यास DB CHECK constraint error (`503`/`DATABASE_UNAVAILABLE`) येऊ शकतो! (अत्यंत महत्त्वाचा शोध — Manual Test Case मध्ये समाविष्ट!)
  - `publishGlobalRatePolicyVersion` व `publishGlobalFatSnfPolicyVersion` मध्ये `AND status = 'DRAFT'` SQL check नाही; पुन्हा publish केल्यास `published_at`/`published_by` overwrite होऊ शकतो.
  - `GlobalFatSnfPoliciesPage` च्या SNF bracket editor मध्ये `bonusPerPoint` input फील्ड नाही (फक्त Min, Max, Deduction आहेत).
  - Policy edit/deactivate/delete किंवा विशिष्ट डेअरीला assign करण्याची UI नाही.

### 5.10 Hardware Inventory & Allocation (`/hardware`)
- **का तयार केले:** केंद्रीय स्तरावर Milk Analyzer, Weighing Scale, RFID Reader, Kiosk, Printer, Camera रजिस्टर करणे, डेअरीला देणे (`ASSIGNED`), परत घेणे (`AVAILABLE`), आणि स्थिती (`MAINTENANCE`, `FAULTY`, `RETIRED`) बदलणे.
- **Known Gaps (`SOURCE VERIFIED`):**
  - `assignHardware` फक्त `ACTIVE` डेअरीला आणि `AVAILABLE` device ला परवानगी देतो.
  - `dairyFilter` state आहे पण UI मध्ये Dairy filter dropdown नाही.
  - `hardware_assignment_history` पाहण्याची UI नाही.
  - `updateHardwareStatus` UI मधून `AVAILABLE` ला `ASSIGNED` करण्यापासून रोखते, पण backend `updateHardwareStatus` मध्ये ते guard नाही (API द्वारे थेट `ASSIGNED` करता येऊ शकते!).
  - `MAINTENANCE`/`FAULTY`/`RETIRED` device साठी `Unassign` बटण UI मध्ये दिसत नाही — आधी `AVAILABLE` करावे लागते.

### 5.11 AMC & Service Management (`/amc`)
- **का तयार केले:** प्लॅटफॉर्म SaaS व हार्डवेअर देखभाल करार (Annual Maintenance Contract), grace period, renewal warning आणि expiry नंतर Collection / Dairy Admin ॲपचे वर्तन (`ALLOW_WITH_WARNING` / `READ_ONLY` / `BLOCK`) नियंत्रित करणे.
- **महत्त्वाची सीमा (Razorpay Boundary):** Razorpay फक्त SaaS/AMC billing साठी आहे — शेतकऱ्यांच्या दुधाच्या payout साठी सक्त मनाई आहे!
- **Known Findings (`SOURCE VERIFIED`):**
  - Duplicate plan name (`case-insensitive`, inactive plans सह!) दिल्यास `409 AMC_PLAN_NAME_EXISTS` आणि form values टिकून राहतात (`existingPlanId`, `existingPlanName`, `isActive` दाखवते).
  - `createAmcSubscription` स्थानिकरित्या `order_amc_<random>` तयार करते (Razorpay Orders API कॉल करत नाही).
  - `verifyAmcPayment` ला `RAZORPAY_KEY_SECRET` लागतो (production मध्ये नसल्यास `503 RAZORPAY_CONFIG_MISSING`).
  - `Suspend`, `Reactivate`, `Close`, `Policy Override` हे `amc_policy_audit_logs` मध्ये लिहितात (मुख्य `Audit Logs` पेजमध्ये नाही — **`AMC Audit`** modal मध्ये दिसतात!).
  - `PATCH /amc/plans/:id/policy` API आहे पण UI मध्ये plan edit बटण नाही.

### 5.12 Platform Monitoring (`/monitoring`) आणि Platform Alerts (`/alerts`)
- **का तयार केले:** `/monitoring` दर 10 सेकंदांनी control-plane DB latency व SMS/Email config तपासते. `/alerts` मध्ये `open` → `acknowledged` → `resolved` alert lifecycle चालतो.
- **Known Findings (`SOURCE VERIFIED`):**
  - `/monitoring` वरील `syncMetrics` (Synced Records, Pending Queue, Mean Latency, Active Nodes) आणि `onlineHardwareUnits` सर्व **`null`** येतात (`—` / `Not Collected`). `activeIncidents` नेहमी `[]`.
  - `/alerts` वर alert resolve करताना दिलेले `resolutionNotes` फक्त `platform_audit_logs.details` व SSE मध्ये जाते; `platform_alerts` टेबलमध्ये ते column नाही! त्यामुळे page refresh केल्यावर "Resolution Notes" दिसणार नाहीत!
  - `PLATFORM_OPERATOR` ने alert ack/resolve केल्यास `logAudit()` `actorRole: 'SUPER_ADMIN'` असे चुकीचे नोंदवतो!

### 5.13 Support Helpdesk Queue (`/support-queue`) आणि Diagnostic Support Access (`/support-access`)
- **का तयार केले:** दोन पूर्णपणे वेगळ्या सुरक्षा प्रणाली:
  - **Support Queue (071):** डेअरींनी `escalation_target = 'PLATFORM'` केलेली तिकिटे सोडवणे. Farmer ची वैयक्तिक माहिती redacted (`Dairy Farmer Producer (Redacted)`) राहते आणि डेअरीच्या `INTERNAL_DAIRY` नोट्स लपवल्या जातात.
  - **Diagnostic Support Access (033):** एखाद्या डेअरीच्या तांत्रिक अडचणीसाठी `15 / 30 / 60` मिनिटांचे audited session सुरु करणे.
- **गंभीर Mismatch (`SOURCE VERIFIED`):**
  - **`SupportAccessPage.tsx` dropdown values** आहेत: `read_only_diagnostics`, `sync_repair`, `config_audit`.
  - **पण `033_central_platform_policies_and_support.sql` मधील CHECK constraint** `chk_support_scope` फक्त **`'READ_ONLY'`, `'OPERATIONAL_DIAGNOSTIC'`, `'EMERGENCY_SUPPORT'`** स्वीकारतो!!
  - त्यामुळे real PostgreSQL (ज्यावर migration 033 आहे) मध्ये UI मधून Support Session तयार करताना CHECK constraint violation (`503 DATABASE_UNAVAILABLE`) येईल! (हा **P0/P1** दर्जाचा source-verified शोध आहे — runtime ला तातडीने तपासा!)
- **आणखी एक gap:** `SupportAccessPage` मध्ये `PLATFORM_OPERATOR` लाही Request/Revoke फॉर्म दिसतो, पण backend `requireSuperAdminRole` ने `403` देतो.

### 5.14 Platform Reports (`/reports`)
- **का तयार केले:** Aggregate platform reports तयार करून **CSV** (formula-injection safe: `=`, `+`, `-`, `@`, `\t`, `\r` आधी `'` लावतो) किंवा **JSON** मध्ये डाउनलोड करणे.
- **Known Gaps (`SOURCE VERIFIED`):**
  - `sync_health` रिपोर्ट निवडल्यास backend `else` शाखेतून **Primary Dairy Admins** डेटा परत करतो (खरे sync telemetry नाही)!
  - `audit_trail`, `admin_compliance`, `sync_health` रिपोर्ट्स `startDate` आणि `endDate` filters दुर्लक्षित करतात! (फक्त `dairy_growth` आणि `dairy_lifecycle` तारखेनुसार filter करतात.)

### 5.15 Audit Logs (`/audit`) आणि Platform Settings (`/settings`)
- **Audit Logs:** `platform_audit_logs` मधून filter (`action`, `entityType`, `search`), payload inspector modal, व JSON export. थेट API ने audit लिहिणे (`POST /super-admin/audit`) सक्त बंद (`403 AUDIT_DIRECT_WRITE_FORBIDDEN`). लक्षात ठेवा: backend `limit` कमाल `100` (default `50`) आहे! त्यामुळे UI मधील count 50/100 वर मर्यादित दिसेल आणि `total` count नाही.
- **Platform Settings:** Read-only infrastructure व gateway status view. कोणतीही secret/password/API key स्क्रीनवर दाखवली जात नाही किंवा बदलता येत नाही. लक्षात ठेवा: `smsGateway` व `emailService` कार्डवरील badge hardcoded `"Operational"`/`"Active"` दाखवतो (`smsGateway` मध्ये `settings.smsGateway.status` तपासलाच जात नाही!).

---

## 6. Verification Checklist (मानवी Tester ने काय तपासावे?)

प्रत्येक कृतीनंतर खालील **5-Point Verification** करा:
1. **UI Confirmation:** अपेक्षित toast/banner, नवीन badge/status, बरोबर संख्या.
2. **Persistence Check:** `F5` (Hard Refresh) करा व लॉगआउट करून पुन्हा लॉगिन केल्यावरही तोच डेटा दिसतो का?
3. **Cross-Module Impact Check:** `SUPER_ADMIN_BUSINESS_WORKFLOW_IMPACT_MAP.md` नुसार संबंधित दुसऱ्या menus (Dashboard, Audit Logs, AMC Audit, Dairy Detail, Locations, Database Manager) वर अपेक्षित बदल दिसतो का?
4. **DevTools Network / Console Check:** योग्य HTTP method/status (`200/201`, error साठी `400/401/403/404/409/503`), response payload मध्ये secrets/OTP/passwords नाहीत ना, आणि zero unexpected JS console errors!
5. **Approved Read-Only Verification:** Backend API (`GET`) किंवा मंजूर read-only तपासणीद्वारे सेंट्रल व टेनंट नोंदींची खात्री करा (अनिर्बंध SQL चालवू नका).

---

## 7. Troubleshooting Guide (समस्या आणि तपासणी तक्ता)

| दिसणारी समस्या | संभाव्य कारण (Confirmed vs Possible) | Tester ने काय तपासावे | अपेक्षित परिणाम | Capture करण्याचा Evidence |
|---|---|---|---|---|
| OTP येत नाही / `SMS_DISPATCH_FAILED` (502) | **Confirmed (`DoveSmsService`):** `DOVE_SMS_AUTHKEY` नसणे/placeholder किंवा Dove gateway timeout | `/settings` मध्ये SMS status, backend logs (secret शिवाय) | Clear error banner व cooldown roll back | Screenshot, Network status, timestamp |
| `Please wait Xs before requesting a new OTP` | **Confirmed:** 60s durable PostgreSQL cooldown (`otp_rate_limits`) | 60 सेकंद थांबून पुन्हा प्रयत्न करा | Cooldown नंतर नवीन OTP पाठवला जातो | Screenshot + वेळ नोंद |
| नवीन डेअरी तयार झाली पण Email गेला नाही | **Confirmed (`dairies.routes.ts` / `EmailService.ts`):** Tenant DB fail असल्यास email deferred (`SA-BUG-018`), किंवा Render Free Tier वर SMTP blocked (port 25/465/587) | Step 3 मधील `Tenant DB & Center Setup` व `Invitation Delivery` तपासा | DB `ACTIVE` असेल तर Brevo/Gmail/Resend ने email जाईल; अन्यथा Direct Activate (Root Override) उपलब्ध | Step 3 screenshot, `/settings` email card |
| `Support Session` तयार करताना 503/Error | **Confirmed Code Mismatch:** UI scope (`read_only_diagnostics`) vs DB CHECK (`READ_ONLY`) | Network request payload व response error पहा | **Defect Report करा!** | Request JSON, Response JSON, Screenshot |
| `GLOBAL_RATE_POLICY` `STATUTORY_MINIMUM` fail | **Confirmed Code Mismatch:** UI option `033` DB constraint मध्ये नाही | Network payload व response error पहा | **Defect Report करा!** | Request/Response JSON |
| `/dairies/:id/database` उघडल्यावर दुसरीच डेअरी दिसते | **Confirmed Bug:** `TenantDatabaseManagerPage.tsx` `useSearchParams` वाचतो, `useParams` नाही | URL `?dairyId=` जोडल्यावर बरोबर डेअरी दिसते का ते पहा | बरोबर डेअरी निवडली गेली पाहिजे | URL + Screenshot |
| Dairy `Config` मधील Locale / Feature Flags save केल्यावर परत बदलतात | **Confirmed Bug:** `apiClient.updateDairyConfig` हे fields पाठवत नाही व backend ignore करतो | DevTools Network `PATCH /dairies/:id/config` payload तपासा | फक्त timezone, shift hours व measurementConfig save होतात | Request Payload + Refresh screenshot |
| Suspend केल्यावर बॅनरमध्ये कारण/तारीख रिकामी (`—`) | **Confirmed Bug:** `organizations.suspension_reason`/`suspended_at` update होत नाही | Audit Logs मध्ये `DAIRY_SUSPENDED` तपासा | Audit मध्ये reason दिसेल पण detail banner वर नाही | Detail banner + Audit modal screenshot |
| `401` अचानक आला व लॉगिन पेज उघडले | **Confirmed (`authorizedSafeFetch`):** Token + refreshToken expire/revoked | `sessionStorage` मधील token काळ किंवा logout दुसऱ्या tab मध्ये झाला का पहा | स्वच्छ redirect `/login` वर | Network `401` + `/auth/refresh-token` response |
| `403 Forbidden` (UI बटण दिसूनही) | **Confirmed:** `PLATFORM_OPERATOR` साठी काही UI बटणे दिसतात पण backend `requireSuperAdminRole` ने रोखतो | Logged-in user चा role तपासा (`PLATFORM_OPERATOR` vs `SUPER_ADMIN`) | Backend ने 403 द्यायलाच हवे; UI gap म्हणून नोंदवा | Screenshot + Role + Network 403 |
| `Request timed out after 15s` | **Possible:** Render cold start, slow DB, किंवा नेटवर्क खंड | एकदा रिफ्रेश करून यादीत record तयार झाला आहे का ते तपासा (retry करण्याआधी!) | Duplicate record टाळावा | Screenshot + DevTools timing |
| `STAGING_ISOLATION_VIOLATION` | **Confirmed:** Staging build मध्ये production backend URL वापरला गेला | Environment config (`VITE_APP_ENV`, `VITE_API_BASE_URL`) तपासा | Staging फक्त staging backend लाच जोडले पाहिजे | Console error screenshot |

---

## 8. शब्दावली (Glossary — सोप्या भाषेत)

- **Tenant (टेनंट):** DFarm वापरणारी प्रत्येक स्वतंत्र डेअरी (तिचे स्वतःचे isolated PostgreSQL database असते).
- **Control-Plane (`dfarm_central`):** प्लॅटफॉर्म स्तरावरील मुख्य डेटाबेस (सर्व डेअरींची यादी, Super Admin users, AMC, Hardware, Policies, Central Store).
- **Primary Dairy Admin:** एका डेअरीचा मुख्य मालक/अॅडमिन (प्रत्येक डेअरीला एका वेळी एकच active `PRIMARY_DAIRY_ADMIN` असावा हा नियम `uidx_primary_dairy_admin_active` ने enforced).
- **Provisioning / Deprovisioning:** नवीन डेअरीसाठी physical database तयार करून migrations व Main Center sync करणे = Provisioning; डेअरी कायमची बंद करून physical DB काढून टाकणे = Deprovisioning.
- **Optimistic Locking (`version` / `expectedVersion`):** दोन लोकांनी एकाच वेळी एकच product किंवा स्टॉक बदलण्याचा प्रयत्न केला तर जुना डेटा overwrite होऊ नये म्हणून आवृत्ती क्रमांक तपासण्याची पद्धत.
- **Immutable Ledger / Append-Only:** ज्या नोंदी एकदा लिहिल्या की कधीही बदलता किंवा पुसता येत नाहीत (उदा. `platform_audit_logs`, financial tables).
- **SHA-256 Checksum:** Published policy किंवा token ची छेडछाड (tampering) झाली आहे का हे ओळखणारा cryptographic fingerprint.
- **Maker-Checker:** एक व्यक्ती तयार करते, दुसरी तपासते/मंजूर करते (rate charts, bonus इत्यादींमध्ये).
- **Fail-Closed:** माहिती अपूर्ण, शंकास्पद किंवा DB बंद असेल तर प्रवेश/सेवा सुरक्षितपणे नाकारणे (allow न करणे).
- **SSE (Server-Sent Events):** सर्व्हरकडून ब्राउझरकडे सतत polling न करता थेट live updates पाठवणारी एकतर्फी सुरक्षित कनेक्शन पद्धत.
- **DLT Template:** भारतात SMS OTP पाठवण्यासाठी सरकारी पोर्टलवर मंजूर असलेला अचूक मेसेज नमुना.
- **Gorilla Testing:** सामान्य सरळ टेस्ट सोडून वेड्यावाकड्या/असामान्य कृती (double-click, बैक-फॉरवर्ड, दोन tabs, अचानक refresh, नेटवर्क कट) करून सिस्टीमची मजबुती तपासणे.
- **Redacted / Masked:** संवेदनशील माहिती (बँक खाते, biometric vector, token, शेतकऱ्याचा मोबाईल) लपवून किंवा `XXXX-1234` स्वरूपात दाखवणे.
- **`hasOwnShop`:** डेअरी स्वतःचे अतिरिक्त दुकान (दही, पनीर, तूप) चालवते का ते ठरवणारा flag — दुधाच्या विक्रीवर याचा कोणताही परिणाम होत नाही.
