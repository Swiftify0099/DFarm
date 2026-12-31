# DFarm Super Admin — संपूर्ण Functionality Catalogue (A–M तपशील)

**दस्तऐवज क्रमांक:** Document 2 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**एकूण Documented Functionalities:** **138** (UI + Backend-only / Disabled / Hidden सह)  
**Evidence Status:** सर्व नोंदी **`SOURCE VERIFIED`** (Runtime/DB वर Human Tester द्वारे तपासणे बाकी — `NOT VERIFIED`).  

---

## वाचन सूचना (A ते M साचा)

प्रत्येक महत्त्वाच्या Functionality साठी या दस्तऐवजात खालील सर्व घटक दिले आहेत:
- **A.** Function ID, Name, Module, Route, Component, API, Backend Service, DB Entities
- **B.** का गरजेचे आहे (Business Purpose, समस्या, न चालल्यास परिणाम, अवलंबित्व)
- **C.** कोण वापरू शकते (Backend Permissions व Frontend Visibility)
- **D.** Preconditions
- **E.** Input Fields (मुख्य तपशील; सर्व field-level validations साठी पहा Doc 6)
- **F.** Step-by-Step Operation (UI → Validation → API → Backend → DB → Response)
- **G.** Immediate Effect (तातडीचा बदल)
- **H.** Downstream Effect (इतर modules वर परिणाम)
- **I.** Expected Success Result
- **J.** Failure Behavior
- **K.** Reversibility
- **L.** Verification
- **M.** Common Mistakes

---

## Master Functionality Index (138 IDs)

| Group | ID Range | Count | Module | Route |
|---|---|---|---|---|
| 1. Auth & Public | `SA-AUTH-001` – `SA-AUTH-012` | 12 | Login, Session, Activation, Privacy | `/login`, `/activate`, `/privacy` |
| 2. App Shell | `SA-SHL-001` – `SA-SHL-006` | 6 | Sidebar, Topbar, Mobile Drawer, Error Boundary | All Authenticated |
| 3. Dashboard | `SA-DSH-001` – `SA-DSH-007` | 7 | Central Platform Overview | `/` |
| 4. Dairy Management | `SA-DM-001` – `SA-DM-021` | 21 | Directory, Wizard, Detail, Lifecycle, Config | `/dairies`, `/dairies/:dairyId` |
| 5. Central Store Products | `SA-CS-001` – `SA-CS-012` | 12 | Platform Warehouse Catalogue | `/central-store/products` |
| 6. Central Store Orders | `SA-CO-001` – `SA-CO-010` | 10 | Fulfilment, Coverage, Schedulers | `/central-store/orders` |
| 7. Tenant Database Manager | `SA-DB-001` – `SA-DB-012` | 12 | Physical DB Explorer & Controlled CRUD | `/databases`, `/dairies/:dairyId/database` |
| 8. Admin & Operator Mgmt | `SA-ADM-001` – `SA-ADM-007` | 7 | Dairy Admins & Platform Staff | `/admins` |
| 9. Locations & Discovery | `SA-LOC-001` – `SA-LOC-003` | 3 | GPS Pins & Nearby Eligibility | `/locations` |
| 10. Global Rate Policies | `SA-RP-001` – `SA-RP-004` | 4 | Statutory Rate Floors & Versions | `/policies/rate` |
| 11. Global FAT/SNF Policies | `SA-FS-001` – `SA-FS-004` | 4 | Quality Deduction/Bonus Brackets | `/policies/fat-snf` |
| 12. Hardware Inventory | `SA-HW-001` – `SA-HW-005` | 5 | Central Hardware Pool & Allocation | `/hardware` |
| 13. AMC & Services | `SA-AMC-001` – `SA-AMC-011` | 11 | Plans, Subscriptions, Policies, Audit | `/amc` |
| 14. Monitoring & Alerts | `SA-MON-001` – `SA-MON-002`, `SA-ALT-001` – `SA-ALT-003` | 5 | Health Telemetry & Alert Lifecycle | `/monitoring`, `/alerts` |
| 15. Support Queue & Access | `SA-SUPQ-001` – `SA-SUPQ-005`, `SA-SUPA-001` – `SA-SUPA-004` | 9 | Escalated Helpdesk & Diagnostic Sessions | `/support-queue`, `/support-access` |
| 16. Platform Reports | `SA-RPT-001` – `SA-RPT-003` | 3 | Reports, CSV & JSON Export | `/reports` |
| 17. Audit Logs | `SA-AUD-001` – `SA-AUD-004` | 4 | Immutable Audit Ledger | `/audit` |
| 18. Platform Access | `SA-PA-001` – `SA-PA-002` | 2 | Operators & Permission Matrix | `/platform-access` |
| 19. Platform Settings | `SA-SET-001` | 1 | Infra & Gateway Status (Read-Only) | `/settings` |

---

## 1. Authentication, Session & Public Pages (`SA-AUTH-001` to `SA-AUTH-012`)

### `SA-AUTH-001` — Super Admin OTP Request
- **A.** Module: Auth | Route: `/login` | Component: `apps/dfarm-super-admin/src/features/auth/LoginPage.tsx` | API: `POST /api/v1/auth/super-admin/otp/request` | Service: `RequestAdminOtpUseCase` → `DoveOtpService.sendOtp` (`auth.routes.ts`, `DoveOtpService.ts`) | DB: Read `users`, `organizations`; Write `otp_rate_limits`, `admin_otp_challenges` | Status: `SOURCE VERIFIED`.
- **B.** **का आहे:** Password शिवाय फक्त नोंदणीकृत Super Admin / Platform Operator यांना सुरक्षित 6-digit OTP पाठवण्यासाठी. याशिवाय कोणीही console मध्ये जाऊ शकत नाही.
- **C.** **कोण:** Public endpoint, पण `ensureAdminWhitelisted(phone, 'PLATFORM_ADMIN')` मुळे फक्त `status='ACTIVE'` व `role/user_role ∈ {SUPER_ADMIN, PLATFORM_OPERATOR}` चालतो. Dairy Staff / Farmers ब्लॉक (`401`).
- **D.** **Preconditions:** Control-plane DB मध्ये सक्रिय `SUPER_ADMIN`/`PLATFORM_OPERATOR` account व production मध्ये वैध `DOVE_SMS_AUTHKEY`.
- **E.** **Inputs:** `Provisioned Mobile Number` (`mobile` → body `mobileNumber`, `portal:'dfarm-super-admin'`), Header `X-Client-App: dfarm-super-admin`. Required.
- **F.** **Step-by-Step:** 1. `/login` उघडा. 2. 10-digit मोबाइल टाका. 3. `Send Verification OTP` दाबा. 4. API call `POST /auth/super-admin/otp/request`. 5. IP rate limiter (10/min) → DB whitelist check → HMAC-hashed OTP `admin_otp_challenges` मध्ये व 60s cooldown `otp_rate_limits` मध्ये → Dove SMS dispatch. 6. यश मिळताच Step 2 (OTP input) उघडते.
- **G.** **Immediate Effect:** Step 2 स्क्रीन, हिरवा संदेश, OTP SMS dispatch (5 min TTL).
- **H.** **Downstream:** `SA-AUTH-002` साठी सक्रिय challenge तयार होते.
- **I.** **Expected Success:** HTTP 200 `{ success: true, message, cooldownSeconds: 60, expiresAt }`. Production मध्ये `previewOtp` अजिबात येत नाही.
- **J.** **Failure:** Unregistered/Dairy role → `401`; Cooldown सक्रिय → `400 Please wait Xs`; SMS fail → challenge व cooldown roll back + `502 SMS_DISPATCH_FAILED`; DB बंद → `503`.
- **K.** **Reversibility:** OTP 5 min नंतर आपोआप expire; पुढील request जुनी challenge `is_used=TRUE` करते.
- **L.** **Verification:** Network tab मध्ये `POST /auth/super-admin/otp/request`, `200`, SMS प्राप्त, production response मध्ये `previewOtp` नसल्याची खात्री.
- **M.** **Common Mistakes:** `devOtpHint` दिसला नाही म्हणून bug समजू नका — ते फक्त `NODE_ENV=test` मध्येच येते.

### `SA-AUTH-002` — Super Admin OTP Verify & Session Create
- **A.** Module: Auth | Route: `/login` | Component: `LoginPage.tsx`, `AuthContext.tsx` | API: `POST /api/v1/auth/super-admin/otp/verify` | Service: `VerifyAdminOtpUseCase` → `DoveOtpService.verifyOtp` → `HmacJwtTokenService` | DB: Update `admin_otp_challenges` (`is_used=TRUE`, `used_at`, `attempts`) | Status: `SOURCE VERIFIED`.
- **B.** **का आहे:** OTP timing-safe HMAC तपासून JWT access token व refresh token देऊन सुरक्षित session सुरु करणे.
- **C.** **कोण:** फक्त वैध `PLATFORM_ADMIN` challenge धारक.
- **D.** **Preconditions:** `SA-AUTH-001` यशस्वी व OTP 5 मिनिटांपेक्षा जुना नाही (<5 चुकीचे प्रयत्न).
- **E.** **Inputs:** `6-Digit Verification Code` (`otp`, numeric only, maxLength 6).
- **F.** **Step-by-Step:** 1. OTP टाका. 2. `Verify & Open Console` दाबा. 3. API `POST /auth/super-admin/otp/verify` (20/min/IP). 4. DB transaction + `FOR UPDATE` lock → timing-safe HMAC verify → `is_used=TRUE`. 5. JWT + refreshToken मिळतो → `sessionStorage['dfarm_super_admin_session']` मध्ये जतन (`localStorage` clean). 6. `location.state.from` किंवा `/` वर redirect.
- **G.** **Immediate Effect:** Authenticated shell उघडते व SSE stream सुरु होते.
- **H.** **Downstream:** `AppLayout` (`pending dairies`, `open alerts`), `Topbar` (`active support session`, countdown).
- **I.** **Expected Success:** HTTP 200 `{ success: true, token, refreshToken, user, expiresAt }`; `localStorage` मध्ये token नसावा.
- **J.** **Failure:** चुकीचा OTP → `attempts+1` व error; 5 वेळा चुकल्यास `Maximum OTP verification attempts exceeded`; अपूर्ण payload → `"incomplete Super Admin session payload"`.
- **K.** **Reversibility:** `SA-AUTH-007` (Sign Out) ने token revoke होतो.
- **L.** **Verification:** Refresh (`F5`) केल्यावर session टिकते; `localStorage` रिकामा व `sessionStorage` मध्ये फक्त session दिसतो.
- **M.** **Common Mistakes:** वापरलेला OTP पुन्हा टाकून लॉगिन होईल अशी अपेक्षा करणे — तो `is_used=TRUE` असल्याने नाकारला जातो.

### `SA-AUTH-003` — Change Mobile Number (OTP Step वरून)
- **A.** `/login` (`LoginPage.tsx`), client-side state only, no API.
- **B–E.** चुकीचा नंबर टाकल्यास Step 1 वर परत जाण्यासाठी `Change` बटण.
- **F–M.** `step='mobile'`, `otp=''`, `error=null`. `devOtpHint` व `infoMessage` मात्र state मध्ये clear केले जात नाहीत! (किरकोळ UI nuance).

### `SA-AUTH-004` — Dev OTP Auto-Fill (Test Mode Only)
- **A.** `/login` (`LoginPage.tsx`), no API.
- **B–M.** फक्त backend ने `previewOtp` परत केल्यास (`NODE_ENV=test`) पिवळा बॉक्स व `Auto-Fill` बटण दिसते; production मध्ये कधीही दिसता कामा नये.

### `SA-AUTH-005` — Active Session Restore & Verify
- **A.** `AuthContext.tsx`, `api/client.ts` | API: `GET /api/v1/auth/super-admin/me` | Service: `createAdminMeHandler('PLATFORM_ADMIN')` | DB: Read `users`, `organizations`, `user_center_assignments`, `dairy_centers` | Status: `SOURCE VERIFIED`.
- **B–M.** Page load/refresh वर token expiry तपासून server कडे `me` कॉल होतो. `401/403` असल्यास storage clear होऊन `/login` कडे redirect; तात्पुरत्या network timeout वेळी local unexpired session जपले जाते. तसेच दर `15s` ने local expiry checker चालतो.

### `SA-AUTH-006` — Automatic Access Token Refresh
- **A.** `api/client.ts` (`authorizedSafeFetch`, `refreshSuperAdminAccessToken`) | API: `POST /api/v1/auth/refresh-token` | Service: `RefreshTokenUseCase`.
- **B–M.** कोणत्याही protected call ला `401` आल्यास एकाच shared promise द्वारे refresh token पाठवून नवीन token मिळतो व मूळ request एकदाच पुन्हा चालते (`_retriedAfterRefresh=true`). Refresh `401/403` आल्यास `dfarm:super-admin-auth-expired` event टाकून logout होतो.

### `SA-AUTH-007` — Sign Out / Logout
- **A.** `Sidebar.tsx` → `AuthContext.logout` → `apiClient.logout` | API: `POST /api/v1/auth/logout` | Service: `tokenRevocationService.revokeAsync` | DB: Write `revoked_tokens`.
- **B–M.** Access token व refresh token दोन्ही `revoked_tokens` मध्ये revoke करून session साफ करते. Revocation DB बंद असल्यास `503 REVOCATION_DB_UNAVAILABLE` warning console मध्ये देते पण local session साफ केले जाते. **Verification:** जुन्या JWT ने `GET /super-admin/dashboard/metrics` कॉल केल्यास `401 TOKEN_REVOKED` आले पाहिजे.

### `SA-AUTH-008` — Realtime SSE Ticket & Event Stream
- **A.** `AppLayout.tsx`, `useSuperAdminRealtimeEvents.ts` | API: `POST /api/v1/super-admin/events/ticket` → `GET /api/v1/super-admin/events?ticket=...` | Service: `SseTicketService`, `SuperAdminRealtimePublisher`.
- **B–M.** 30s single-use ticket वापरून EventSource जोडतो (token URL मध्ये कधीही जात नाही). 20s heartbeat, max 200 ring buffer events, exponential backoff (5s → 60s). `ERROR` झाल्यावरच shell queries दर 60s fallback poll करतात.

### `SA-AUTH-009` — Activation Link Token Validation
- **A.** `/activate?token=...&dairyCode=...` | `ActivationPage.tsx` | API: `GET /api/v1/dairies/invitations/validate?token=...&dairyCode=...` | DB: Read `dairy_admin_invitations`, `organizations`, `users`.
- **B–M.** 48 तासांचा SHA-256 hashed token तपासतो. Possible UI states: `validating`, `valid`, `expired`, `consumed`, `revoked`, `invalid`. Lookup फक्त `dairyCode` ने सक्त बंद (`400 MISSING_TOKEN`).

### `SA-AUTH-010` — Activation Mobile OTP Request
- **A.** `/activate` | `ActivationPage.tsx` | API: `POST /api/v1/dairies/invitations/otp/request` (10 req/15min) | DB: Write `otp_rate_limits`, `admin_otp_challenges`.
- **B–M.** Masked mobile वर SMS OTP पाठवतो (`verifiedInvitationId` मुळे admin whitelist bypass करून फक्त त्या आमंत्रणापुरता OTP).

### `SA-AUTH-011` — Primary Admin Account Activation Submit
- **A.** `/activate` | `ActivationPage.tsx` | API: `POST /api/v1/dairies/invitations/activate` (20 req/15min) | DB: Tx update `dairy_admin_invitations='CONSUMED'`, `users.status='ACTIVE'`, `organizations.primary_admin_activated=TRUE`, best-effort mirror to Tenant DB + SSE `DAIRY_ACTIVATED`.
- **B–M.** 6-digit OTP + confirmation checkbox (`I confirm...`) दोन्ही आवश्यक. यशस्वी झाल्यावर 50% Operational Readiness दिसते व Dairy Admin Login ची लिंक (`VITE_DAIRY_ADMIN_URL` किंवा `workers.dev/login`) मिळते.

### `SA-AUTH-012` — Privacy Policy Public View
- **A.** `/privacy`, `/privacy-policy` | `PrivacyPolicyPage.tsx` | No API.
- **B–M.** Google OAuth / Play Store साठी डेटा संकलन, Gmail API (`gmail.send`) वापर व AES-256-GCM माहिती दाखवते; `Console Login` लिंक `/login` वर जाते.

---

## 2. App Shell & Navigation (`SA-SHL-001` to `SA-SHL-006`)

| ID | Feature | Component / Route | Behavior & Purpose | Verification / Notes |
|---|---|---|---|---|
| `SA-SHL-001` | Sidebar Navigation & Live Badges | `Sidebar.tsx` | 17 navigation links; `Dairy Management` वर pending badge (`draft_onboarding`), `Monitoring` वर `open` alerts count | **Known Gap:** नवीन डेअरी `status='ACTIVE'` ने तयार होते म्हणून pending badge 0 दाखवतो! |
| `SA-SHL-002` | Mobile Drawer Menu Toggle | `Topbar.tsx`, `AppLayout.tsx` | `< lg` स्क्रीनवर Hamburger (`Toggle navigation menu`) उघडते; link क्लिक किंवा backdrop क्लिकने बंद | 390px व 768px वर तपासा |
| `SA-SHL-003` | Session Countdown Timer | `Topbar.tsx` | `Xh Ym` countdown दर 60s ने update होतो; expiry नंतर `Expired` | `md+` स्क्रीनवर दिसते |
| `SA-SHL-004` | Active Support Session Pulse Banner | `Topbar.tsx` | कोणाचाही active support session असल्यास लाल pulsing banner दिसतो; क्लिक → `/support-access` | SSE मुळे ताबडतोब दिसावा/नाहीसा व्हावा |
| `SA-SHL-005` | Topbar Alerts Bell Badge & Link | `Topbar.tsx` | Open alerts संख्या लाल badge; क्लिक → `/alerts` | Sidebar मध्ये `/alerts` ची वेगळी लिंक नाही |
| `SA-SHL-006` | Route Error Boundary & Catch-All | `App.tsx` | Crash झाल्यास `"Something went wrong"` + `Return to Dashboard`; चुकीच्या URL वर `/` ला redirect | `/invalid-xyz` उघडून तपासा |

---

## 3. Dashboard (`SA-DSH-001` to `SA-DSH-007`)

### `SA-DSH-001` — 8 KPI Metric Cards
- **A.** `/` | `DashboardPage.tsx` | API: `GET /api/v1/super-admin/dashboard/metrics` | Repo: `getDashboardMetrics()` | DB: `organizations`, `users`, `dairy_admin_invitations`, `central_hardware_inventory`, `amc_subscriptions`, `global_rate_policies`, `global_rate_policy_versions`, `global_fat_snf_adjustment_policies`, `global_fat_snf_adjustment_policy_versions`, `support_diagnostic_sessions`, `platform_alerts`.
- **B–H.** Cards आणि click destinations: (1) Total Registered Dairies → `/dairies`, (2) Onboarding Pipeline → `/dairies?status=draft_onboarding`, (3) Total Hardware Inventory → `/hardware`, (4) Platform Sync Health → `/alerts`, (5) Active AMC Care Contracts → `/amc`, (6) Global Policies → `/policies/rate`, (7) Diagnostic Support → `/support-access`, (8) Primary Dairy Admins → `/admins`.
- **I–M.** **Note:** DB बंद असल्यास `"—"` किंवा `"UNAVAILABLE"` दिसते (खोटे 0 नाही). `active_amc` फक्त `status='ACTIVE'` मोजते (date expiry तपासत नाही).

### `SA-DSH-002` — Dairy Onboarding Growth Area Chart
- **A.** `/` | `DashboardPage.tsx` | API: `GET /api/v1/super-admin/dashboard/analytics` (`monthlyOnboardingTrend`).
- **B–M.** शेवटच्या 12 महिन्यांतील नवीन व active डेअरी दाखवते (`DF-PLATFORM` वगळून). डेटा नसल्यास `"No dairy onboarding history yet"` empty state.

### `SA-DSH-003` — Geographic Presence Bar Chart
- **A.** `/` | `DashboardPage.tsx` | API: `GET /api/v1/super-admin/dashboard/analytics` (`geographicDistribution`).
- **B–M.** राज्यानुसार डेअरी संख्या (`UNSPECIFIED` fallback जर state रिकामा असेल).

### `SA-DSH-004` — Recent Dairy Onboarding List
- **A.** `/` | `DashboardPage.tsx` | API: `GET /api/v1/dairies` | शेवटच्या 4 डेअरी; row क्लिक → `/dairies/:id`, `View All` → `/dairies`.

### `SA-DSH-005` — Recent Administrative Actions Audit Feed
- **A.** `/` | `DashboardPage.tsx` | API: `GET /api/v1/super-admin/audit` | शेवटच्या 4 audit नोंदी; `All Logs` → `/audit`.

### `SA-DSH-006` — Create New Dairy Quick Action
- **A.** `/` | `DashboardPage.tsx` → `CreateDairyModal` (`SA-DM-002` ते `004`). `onSuccess` ने `refetchDairies()` आणि `refetchMetrics()` होते आणि modal Step 3 वरच उघडा राहतो (`SA-BUG-022`).

### `SA-DSH-007` — Dashboard DatabaseErrorBanner & Retry All
- **A.** `/` | `DatabaseErrorBanner.tsx` | 5 queries पैकी कोणतीही fail झाल्यास कोड, PG category, missing column, migration hint सह banner व `Retry` बटण.

---

## 4. Dairy Management (`SA-DM-001` to `SA-DM-021`)

### `SA-DM-001` — Dairy Directory List, Search & Filters
- **A.** `/dairies` | `DairyListPage.tsx` | API: `GET /api/v1/dairies?search=...&status=...&state=...` | Backend: `dairies.routes.ts` (`queryDairyDirectory`) | DB: Read `organizations`, `users`, `dairy_database_mappings`.
- **B.** सर्व multi-tenant डेअरी शोधणे, त्यांचे lifecycle व tenant DB provisioning आरोग्य एकत्र पाहणे.
- **C.** `SUPER_ADMIN` व `PLATFORM_OPERATOR` (`authorizeRoles`).
- **D–E.** `search` (500ms debounce — नाव, कोड, admin नाव, mobile, district, state), `statusFilter` (`all`, `active`, `draft_onboarding`, `suspended`), `stateFilter` (आतापर्यंत दिसलेली राज्ये `knownStates` मध्ये जपून ठेवतो).
- **F–I.** URL `?status=draft_onboarding` वाचतो. Table मध्ये Name, Code, ID slice, Lifecycle badge, DB Name/Provisioning Status/Error tooltip, Location, Primary Admin, Hardware (`0/0`), Sync Health (`unknown`), Registered date.
- **J–M.** **Note:** DB filter/search सध्या backend मध्ये पूर्ण rows आणून JS मध्ये filter करतो. Row click → `/dairies/:id`, पण **Name** click → `/databases?dairyId=...`.

### `SA-DM-002` — Create New Dairy Wizard — Step 1 (Business Info, Map, Capture/Shift, `hasOwnShop`)
- **A.** Modal (Dashboard / `/dairies`) | `CreateDairyModal.tsx` + `DairyLocationPicker.tsx` | Zod schema `createDairySchema`.
- **B.** नवीन डेअरीचा पत्ता, GPS स्थान, ईमेल, दुधाचे मापन नियम (Fat/SNF/CLR), shift वेळा व स्वतःचे दुकान आहे का (`hasOwnShop`) हे अचूक नोंदवणे.
- **C.** `SUPER_ADMIN` (UI मध्ये `PLATFORM_OPERATOR` लाही बटण दिसते, पण submit वर `403`).
- **D.** किमान एक वैध Super Admin session; नकाशासाठी `VITE_GOOGLE_MAPS_API_KEY` ऐच्छिक.
- **E.** सर्व fields Doc 6 मध्ये. महत्त्वाचे: `name` (3–80), `businessPhone`, `businessEmail` (lowercase, required), `addressLine1` (min 5), `district` (min 2), `state` (default Maharashtra), `pincode` (`^[1-9][0-9]{5}$`), `latitude`/`longitude` (default Pune `18.5204303, 73.8567437`), `dairyTimezone` (`Asia/Kolkata`), `morningShiftStartHour` (0–22, default 5), `morningShiftEndHour` (1–23, default 14 — close नंतर 13!), `mcState` (Fat locked ON; SNF & Degree toggles), `hasOwnShop` (`YES`/`NO` required, no default!).
- **F–J.** `Next: Assign Primary Admin` वर `trigger([...])` चालते; कोणतीही चूक असल्यास Step 2 ला जात नाही.
- **K–M.** Close केल्यावर form reset होतो, पण `morningShiftEndHour` 13 आणि `snfRequired` false असा reset bug आहे (`SOURCE VERIFIED`).

### `SA-DM-003` — Create New Dairy Wizard — Step 2 (Primary Admin & Provisioning Submit)
- **A.** `CreateDairyModal.tsx` | API: `POST /api/v1/dairies` (timeout 60s) | Service: `tenantDbManager.provisionTenantDatabase`, `dairyMeasurementConfigService`, `emailService.sendActivationInvitation`, `superAdminRepo.logAudit`, `superAdminRealtimePublisher.broadcast` | DB: Write `organizations`, `dairy_centers` (`C-01`), `users` (`INACTIVE`), `user_center_assignments`, `dairy_admin_invitations` (SHA-256 token hash), `dairy_measurement_configs` (control + tenant DB), `dairy_database_mappings`, `platform_audit_logs` (`DAIRY_CREATED`), + Physical Tenant DB निर्मिती & 65 migrations.
- **B.** एकाच व्यवहारात डेअरी, Main Center, Primary Admin, आमंत्रण token आणि isolated tenant database तयार करणे.
- **C.** फक्त `SUPER_ADMIN`.
- **D.** Step 1 valid; नाव व admin mobile/email अद्वितीय (unique).
- **E.** `primaryAdminName` (UI min 3, backend min 2), `primaryAdminMobile` (`^[6-9]\d{9}$`).
- **F.** `Provision Dairy & Dispatch Invite` → duplicate name/admin check (`409` असल्यास `"Open Existing Dairy in Directory"` बटण) → control-plane Tx commit → tenant DB provisioning + optional bank details → फक्त provisioning `ACTIVE` असेल तरच activation email dispatch (`SA-BUG-018`) → tenant DB मध्ये `measurementConfig` sync → `DAIRY_CREATED` audit → SSE `DAIRY_CREATED` → Step 3.
- **G–I.** नवीन डेअरी `status='ACTIVE'`, `primary_admin_activated=FALSE`, readiness `25%`.
- **J.** Duplicate → `409`; invalid `hasOwnShop` → `400 SHOP_CONFIG_REQUIRED`; provisioning fail → control-plane record राहतो पण `provisioningStatus='FAILED'` व email deferred; retry साठी `SA-DM-007`.
- **K.** पूर्ण rollback नाही — हटवण्यासाठी `SA-DM-010` (Deprovision).
- **L.** `/dairies`, `/admins`, `/audit`, `/databases?dairyId=...`, `/locations` तपासा.
- **M.** Double-click protection (`if (mutation.isPending) return`) आहे, तरी Gorilla Test मध्ये तपासा.

### `SA-DM-004` — Create New Dairy Wizard — Step 3 (Result Summary)
- **A.** `CreateDairyModal.tsx` (no API).
- **B–M.** Dairy Code (`DF-<DIST>-<4 digits>`), Admin Email/Mobile, Email Delivery Status (FAILED असल्यास SMTP/provider error दाखवते), Tenant DB Status (`ACTIVE`/`READY`/`FAILED`/`PENDING`), `hasOwnShop`, 48h expiry, आणि `token=` असल्यासच Copy URL बॉक्स दाखवते (production मध्ये token hash केलेला असल्याने फक्त सुरक्षा संदेश दिसतो).

### `SA-DM-005` — Row Action: Open Tenant Database Manager
- **A.** `/dairies` | Business name किंवा Database icon → `/databases?dairyId={id}`.

### `SA-DM-006` — Row Action: View Dairy Detail Page
- **A.** `/dairies` | Row click किंवा Eye icon → `/dairies/{id}` | API: `GET /dairies/:id`, `GET /super-admin/admins?dairyId=...`, `GET /super-admin/audit?dairyId=...`, `GET /dairies/:id/entitlement`, `GET /dairies/:id/measurement-config`.

### `SA-DM-007` — Retry Tenant Database Provisioning & Center Sync
- **A.** `/dairies` (Activity icon when `FAILED`/`RETRY_REQUIRED`/`PENDING`) व `/dairies/:id` banner | API: `POST /api/v1/dairies/:id/retry-provisioning` | Backend: `tenantDbManager.provisionTenantDatabase({ verifyFoundationIfActive: true })` → `syncTenantFoundationData(..., { trigger: 'RETRY_PROVISIONING' })`.
- **B.** आधी अपयशी राहिलेले tenant DB provisioning किंवा Main Center sync सुरक्षितपणे पूर्ण करणे.
- **C.** फक्त `SUPER_ADMIN` (`PLATFORM_OPERATOR` → `403`).
- **D–M.** Idempotent आहे; यशस्वी झाल्यावर `provisioningStatus='ACTIVE'` व synced center count संदेश दिसतो. Email आपोआप पुन्हा जात नाही — वेगळे `Resend Email` किंवा `Direct Activate` करावे!

### `SA-DM-008` — Suspend Dairy Tenant
- **A.** `/dairies` व `/dairies/:id` | `SuspendDairyModal.tsx` | API: `POST /api/v1/dairies/:id/suspend` | DB: Update `organizations.status='SUSPENDED'`, Insert `platform_audit_logs` (`DAIRY_SUSPENDED`), SSE `DAIRY_SUSPENDED`.
- **B.** नियमभंग किंवा आपत्कालीन कारणासाठी डेअरी तात्पुरती थांबवणे (डेटा सुरक्षित ठेवून).
- **C.** फक्त `SUPER_ADMIN`. `DF-PLATFORM` ब्लॉक (`403 PLATFORM_ORG_FORBIDDEN`).
- **E.** `reason` (mandatory, min 10 chars, textarea).
- **G–H.** Dairy Admin लॉगिन ब्लॉक (`auth.routes.ts` व `DoveOtpService`), `/dairies/nearby` मधून बाहेर (`isActive=false`), AMC entitlement `SUSPENDED` → Collection व Admin `BLOCKED`.
- **J–M.** **KNOWN BUG (`SOURCE VERIFIED`):** `organizations.suspension_reason`/`suspended_at` अपडेट होत नाहीत; त्यामुळे Detail पेजवरील लाल बॅनरवर `—` आणि `""` दिसते. कारण फक्त Audit Logs मध्ये दिसते!
- **K.** Reversible — `SA-DM-009` (Reactivate).

### `SA-DM-009` — Reactivate Dairy Tenant
- **A.** `/dairies` व `/dairies/:id` | `ReactivateDairyModal.tsx` | API: `POST /api/v1/dairies/:id/reactivate` | DB: `organizations.status='ACTIVE'`, audit `DAIRY_REACTIVATED`, SSE `DAIRY_REACTIVATED`.
- **C.** फक्त `SUPER_ADMIN`; `DF-PLATFORM` ब्लॉक (`403`).
- **E.** `note` → `reason` (optional; default `'Super Admin operational review cleared tenant for active service'`).
- **H.** Admin login, `/dairies/nearby` (pin असल्यास), व AMC entitlement पुन्हा सामान्य होते (जर AMC स्वतः `SUSPENDED` नसेल तर).

### `SA-DM-010` — Permanently Delete & Deprovision Dairy
- **A.** `/dairies` व `/dairies/:id` | `DeleteDairyModal.tsx` | API: `DELETE /api/v1/dairies/:id/deprovision` (तसेच alias `DELETE /api/v1/dairies/:id`) | Backend: `tenantDbManager.deprovisionTenantDatabase` | DB: Active pool बंद → physical `DROP DATABASE` (active connections असल्यास नकार) → Delete `customer_dairy_memberships`, `dairy_database_mappings`, `users` → Update `organizations.status='INACTIVE'`, `code='DEL_<hex>'` → SSE `DAIRY_DEPROVISIONED`.
- **C.** फक्त `SUPER_ADMIN`; `DF-PLATFORM` ब्लॉक (`403 PLATFORM_ORG_FORBIDDEN`).
- **E.** `confirmDairyCode` (exact case-insensitive match required; `400 CONFIRMATION_CODE_REQUIRED`/`MISMATCH`), `reason` (optional — **Note:** backend route सध्या `reason` audit मध्ये साठवत नाही!).
- **H.** Global farmer identities (`global_customer_identities`) व इतर डेअरींचे memberships **सुरक्षित** राहतात.
- **K.** **कायमस्वरूपी / IRREVERSIBLE!** Live डेअरीवर कधीही वापरू नका.

### `SA-DM-011` — Dairy Detail: Overview Tab & Operational Readiness
- **A.** `/dairies/:dairyId` (`overview` tab) | Business profile, address, contact, coordinates, Operational Readiness (`25%` किंवा `50%` — hardware व staff trained नेहमी `false` आहेत!), आणि `AMC Subscription` live status (`GET /dairies/:id/entitlement`). `Activate AMC` बटण → `/amc?dairyId=...&action=assign`.

### `SA-DM-012` — Dairy Detail: Inline Edit Pin & Save Location
- **A.** `/dairies/:dairyId` (`overview` tab) | `DairyLocationPicker.tsx` | API: `PATCH /api/v1/dairies/:id/location` | DB: Update `organizations` व `dairy_centers` (control DB) + best-effort Tenant DB `dairy_centers` + SSE `DAIRY_UPDATED`.
- **C.** `SUPER_ADMIN` (किंवा स्वतःच्या डेअरीचा Dairy Admin).
- **M.** Audit log `platform_audit_logs` मध्ये लिहिले जात नाही!

### `SA-DM-013` — Activation Modal: Status & Link View
- **A.** `/dairies/:dairyId` → `DairyActivationModal.tsx`. Tokens hashed असल्याने mount वर कोणताही raw link मागितला जात नाही (`SA-BUG-014`). `latestInvitation.deliveryStatus` (`FAILED`/`ACCEPTED`/`DELIVERED`) दाखवते.

### `SA-DM-014` — Activation Modal: Direct Activate (Root Override)
- **A.** `DairyActivationModal.tsx` | API: `POST /api/v1/dairies/:id/activate-admin` | DB: Tx update `users.status='ACTIVE'`, `organizations.primary_admin_activated=TRUE`, `dairy_admin_invitations.status='CONSUMED'`, best-effort Tenant DB user mirror, audit `PRIMARY_ADMIN_ACTIVATED_BY_SUPER_ADMIN`, SSE `DAIRY_ACTIVATED`.
- **B–M.** Email/SMTP बंद असतानाही Super Admin ला Primary Admin तात्काळ active करून देण्यासाठी (`SUPER_ADMIN` only). Operational Readiness `25%` → `50%`.

### `SA-DM-015` — Activation Modal: Instant 1-Click & Mobile OTP Verify *(KNOWN DEFECT)*
- **A.** `DairyActivationModal.tsx` → `requestActivationOtp` / `activatePrimaryAdmin`.
- **B–M.** `rawToken` नेहमी `''` राहतो (कारण tokens hashed आहेत आणि `resend` नंतरही `rawToken` रिकामाच ठेवतो). त्यामुळे हे दोन्ही बटण `"Activation tokens are emailed exclusively..."` असा error देतात — tester ने हे known design/UX gap म्हणून नोंदवावे.

### `SA-DM-016` — Resend Activation Invitation Email
- **A.** `/dairies/:dairyId` (`admin` tab + Activation Modal) | API: `POST /api/v1/dairies/invitations/resend` (timeout 25s) | DB: Tx revoke old `PENDING/DELIVERED` invitations → insert new SHA-256 token (48h) → email dispatch → update `delivery_status`.
- **C.** फक्त `SUPER_ADMIN`. जुनी लिंक ताबडतोब `REVOKED` होते (`SA-AUTH-009` मध्ये `Superseded Invitation Link` दिसेल).

### `SA-DM-017` — Dairy Detail: Hardware & Sync Telemetry Tab
- **A.** `/dairies/:dairyId` (`hardware` tab).
- **M.** **KNOWN PLACEHOLDER:** `mapOrganizationRowToDairyDto` नेहमी `registeredDevicesCount: 0`, `onlineDevicesCount: 0`, `firmwareVersionsSummary: 'UNKNOWN'`, `syncHealth.status: 'unknown'` परत करतो! प्रत्यक्षात hardware allocation इथे reflect होत नाही.

### `SA-DM-018` — Dairy Detail: Tenant Configuration Tab
- **A.** `/dairies/:dairyId` (`config` tab) | API: `PATCH /api/v1/dairies/:id/config` (`GET /dairies/:id/measurement-config` लोड करण्यासाठी) | DB: Update `organizations` (`timezone`, `morning_shift_start_hour`, `morning_shift_end_hour`), mirror Tenant DB, upsert `dairy_measurement_configs`.
- **M.** **MAJOR SOURCE VERIFIED GAP:** `Locale`, `Allow Self Registration`, `Offline Sync Grace Period Hours`, `Automatic Fat Testing`, `SMS Alerts`, `BMC Chilling Center Sync` हे UI मध्ये बदलता येतात पण `apiClient.updateDairyConfig` ते पाठवतच नाही आणि backend ही दुर्लक्षित करतो! तसेच `platform_audit_logs` मध्ये audit नोंद होत नाही (जरी UI संदेश "updated and audited" म्हणतो!).

### `SA-DM-019` — Dairy Detail: Audit History Tab
- **A.** `/dairies/:dairyId` (`audit` tab) | API: `GET /api/v1/super-admin/audit?dairyId={id}`. त्या डेअरीशी संबंधित audit नोंदी दाखवते.

### `SA-DM-020` — Transfer Admin Button *(DISABLED / NOT IMPLEMENTED)*
- **A.** `/dairies/:dairyId` व `/admins` | `TransferAdminModal.tsx`. `disabled` (`SA-BUG-015`). `apiClient.transferPrimaryAdmin` नेहमी error throw करतो: `"Primary administrator transfer endpoint is not enabled on the backend."`

### `SA-DM-021` — Backend-Only Dairy APIs (No UI Trigger)
- `POST /api/v1/dairies/:id/sync-foundation` (`SUPER_ADMIN` only; `apiClient.syncTenantFoundation` वापरले जात नाही).
- `GET /api/v1/dairies/tenant-databases` (in-memory/DB mappings सूची).
- `GET/PUT /api/v1/super-admin/dairies/:id/bank-details` (encrypted bank details API; `CreateDairyModal` type मध्ये असूनही UI form नाही).

---

## 5. DFarm Central Store Products (`SA-CS-001` to `SA-CS-012`)

- **Common Preconditions:** `SUPER_ADMIN` (write) किंवा `PLATFORM_OPERATOR` (read-only). Tables (`084_central_store_products.sql`): `central_store_inventory_locations`, `central_store_categories`, `central_store_products`, `central_store_stock_movements`, `central_store_audit_events`. Strictly `ownership_type='DFARM_STORE'` (कोणत्याही body मध्ये `organizationId`/`dairyId` पाठवल्यास `403 FORGED_ORGANIZATION_REJECTED`).

| ID | Feature | API / Action | Key Behavior & Validation | Downstream / Audit / Notes |
|---|---|---|---|---|
| `SA-CS-001` | List, KPIs & Filters | `GET /platform/central-store/products` | Search, Category, Availability, Visibility filters; KPIs: Total, Active, Low Stock, Out of Stock | Tenant Dairy Store पासून पूर्णपणे वेगळे |
| `SA-CS-002` | Refresh List | Refetch query | ताजा डेटा व stock version आणतो | Stale version टाळण्यास उपयुक्त |
| `SA-CS-003` | Create Central Product | `POST /platform/central-store/products` (+ optional `/image`) | SKU unique (uppercase), price ≥ 0, unit ∈ 8 enums, openingStock ≥ 0 (0+AVAILABLE → auto `OUT_OF_STOCK`), `version=1` | `OPENING_STOCK` movement + `CENTRAL_PRODUCT_CREATED` audit; Buyer catalogue मध्ये `VISIBLE+ACTIVE` असल्यास दिसते |
| `SA-CS-004` | Edit Product Metadata | `PATCH /platform/central-store/products/:id` | Name, desc, category, unit, packSize, lowStockThreshold, `expectedVersion`; SKU disabled | `CONCURRENT_UPDATE_CONFLICT` (409) जर जुनी version असेल; price/stock येथे नाहीत |
| `SA-CS-005` | Update Selling Price | `PATCH /platform/central-store/products/:id/price` | `sellingPrice ≥ 0`, `expectedVersion` | `version+1` + audit; Buyer checkout quote ला नवीन price दिसेल (priceChanged warning) |
| `SA-CS-006` | Adjust Central Stock | `PATCH /platform/central-store/products/:id/stock` | Modes: `DELTA_ADD`, `DELTA_SUB` (`-qty`), `SET`; negative stock blocked; `expectedVersion` | `0` झाल्यास auto `OUT_OF_STOCK`, `>0` झाल्यास `OUT_OF_STOCK` → `AVAILABLE`; movement log (`STOCK_IN/OUT/SET_STOCK/ADJUSTMENT`) |
| `SA-CS-007` | Availability Dropdown | `PATCH /platform/central-store/products/:id/availability` | `AVAILABLE` / `OUT_OF_STOCK` / `UNAVAILABLE` (inline select) | Buyer checkout availability बदलते |
| `SA-CS-008` | Toggle Buyer Visibility | `PATCH /platform/central-store/products/:id/visibility` | `VISIBLE` ↔ `HIDDEN` | `HIDDEN` उत्पादन buyer catalogue मध्ये दिसत नाही |
| `SA-CS-009` | Activate / Deactivate | `PATCH /platform/central-store/products/:id/status` | `isActive` toggle (archive/restore — no hard delete) | Inactive उत्पादन buyer साठी बंद |
| `SA-CS-010` | Upload Product Image | `POST /platform/central-store/products/:id/image` | JPEG/PNG/WEBP ≤ 5 MB, magic bytes check, SHA-256 checksum; Supabase/local storage | Signed URL द्वारे `/platform/central-store/images/:productId?token=...` सर्व्ह होते |
| `SA-CS-011` | Stock Movement History | `GET /platform/central-store/products/:id/movements` | Type, Delta, Before→After, `vX→vY`, Reason | Append-only audit table |
| `SA-CS-012` | Create Category *(Backend-Only)* | `POST /platform/central-store/categories` | `centralStoreApi.createCategory` आहे, पण UI मध्ये कोणतेही बटण/modal नाही | `NOT IMPLEMENTED` (UI) |

---

## 6. Central Store Orders (`SA-CO-001` to `SA-CO-010`)

- **Tables (`086_buyer_orders_payments_subscriptions.sql`):** `buyer_seller_delivery_policies`, `buyer_checkouts`, `buyer_seller_orders`, `buyer_order_items`, `buyer_order_status_history`, `buyer_inventory_reservations`, `buyer_payment_transactions`, `buyer_payment_allocations`, `buyer_refunds`, `buyer_subscriptions`, `buyer_subscription_executions`, `buyer_notification_outbox`. Strictly `seller_type='DFARM_STORE'` (`organization_id IS NULL`).

| ID | Feature | API / Action | Key Behavior & Validation | Downstream / Audit / Notes |
|---|---|---|---|---|
| `SA-CO-001` | Orders List & Coverage Summary | `GET /platform/central-store/orders`, `GET /delivery-policy` | Status filter (9 options); coverage banner (`Disabled` fail-closed default) | फक्त `DFARM_STORE` orders दिसतात (Dairy orders कधीही नाहीत) |
| `SA-CO-002` | Refresh Orders | Refetch | ताज्या orders आणते | — |
| `SA-CO-003` | Order Detail Modal | Local hydrated row (API `GET /orders/:id` ही उपलब्ध) | Address snapshot, items, timeline, COD button | Timeline मध्ये प्रत्येक actor/status बदल दिसतो |
| `SA-CO-004` | Transition Order Status | `POST /platform/central-store/orders/:id/status` | `PLACED→ACCEPTED→PREPARING→READY_FOR_DISPATCH→OUT_FOR_DELIVERY→DELIVERED` | `buyer_order_status_history`, parent `buyer_checkouts` recompute (`COMPLETED` सर्व deliver झाल्यावर), `buyer_notification_outbox` (`BUYER`) |
| `SA-CO-005` | Reject Order Modal | `POST /platform/central-store/orders/:id/status` (`REJECTED`) | फक्त `PLACED` वर दिसते; `reason` min 3 chars | Stock reservations idempotently release होतात; checkout `CANCELLED`/`PARTIALLY_CANCELLED`! UI मध्ये `CANCEL` बटण नाही |
| `SA-CO-006` | Confirm COD Collected | `POST /platform/central-store/orders/:id/cod-collected` | `paymentMethod==='COD'` आणि `paymentStatus!=='COD_COLLECTED'` | `payment_status='COD_COLLECTED'`, `buyer_payment_allocations.allocation_status='PAID'`, timeline entry |
| `SA-CO-007` | Delivery Coverage Policy Modal | `PUT /platform/central-store/delivery-policy` | `deliveryEnabled`, comma-separated 6-digit PINs, `codEnabled`, `onlinePaymentEnabled`, `deliveryCharge≥0`, `taxRatePercent 0–100` | **Note:** `slots`, `freeDeliveryMinOrder`, `subscriptionsEnabled` UI मधून editable नाहीत! (Save केल्यावर default/reset होऊ शकतात का ते तपासा — **महत्त्वाची Test Case!**) |
| `SA-CO-008` | Release Expired Reservations | `POST /platform/central-store/scheduler/release-expired` | `PENDING_PAYMENT` व expired `RESERVED` stock परत करतो | `buyer_inventory_reservations` → `RELEASED`, stock restore, order `CANCELLED` |
| `SA-CO-009` | Run Subscription Scheduler | `POST /platform/central-store/scheduler/run-subscriptions` | Due subscriptions साठी आजचे orders बनवतो (`ordersCreated`, `skipped`, `failed`) | `buyer_subscription_executions` मध्ये idempotent unique `(subscription_id, scheduled_date)` |
| `SA-CO-010` | Backend-Only APIs | `POST /orders/:id/refund`, `GET /notifications`, `GET /scheduler/status` | UI मध्ये दिसत नाहीत | `NOT IMPLEMENTED` (UI) |

---

## 7. Tenant Database Manager (`SA-DB-001` to `SA-DB-012`)

| ID | Feature | API / Component | Behavior / Restrictions | Known Gaps / Notes |
|---|---|---|---|---|
| `SA-DB-001` | Target Dairy Selector & Status Bar | `/databases?dairyId=...` (`GET /dairies`) | Physical DB name, code, lifecycle, provisioning status/error, health | **BUG:** `/dairies/:dairyId/database` path param वाचला जात नाही! |
| `SA-DB-002` | Verify Connection | `POST /super-admin/tenants/:id/database/actions/verify-connection` | `SELECT 1`, latency ms, server time | Both roles allowed |
| `SA-DB-003` | Validate Schema Compliance | `POST .../actions/validate-schema` | 18 hardcoded `expectedTables` तपासतो | `appliedMigrations` फक्त subtraction आहे (`schema_migrations` वाचत नाही) |
| `SA-DB-004` | Reconcile Registry Mapping | `POST .../actions/reconcile-mapping` (`SUPER_ADMIN`) | `last_verified_at=NOW()` update करतो | **Gap:** `provisioning_status` बदलत नाही (no-op `CASE`) |
| `SA-DB-005` | Database Overview Tab | `GET .../overview` | Tables, views, rows, indexes, version, size | `totalSequences: 0`, fallback `"PostgreSQL 16.2"` |
| `SA-DB-006` | All Tables Catalog Tab | `GET .../tables` | Search + Category A/B/C/D filters; click → Explorer | Unknown tables fail-closed `READ_ONLY` (`SA-BUG-009`) |
| `SA-DB-007` | Schema & Records Explorer | `GET .../tables/:t/schema`, `GET .../records` | Columns (PK/NULL/NOT NULL), switcher, page/limit (10–100) | **Gap:** `search` फक्त चालू page वर JS filter; Sort UI नाही |
| `SA-DB-008` | View Record Detail Modal | Local row (API `GET .../records/:rid` उपलब्ध) | Sensitive columns masked (`[REDACTED_BIOMETRIC_VECTOR_128D]`, `[REDACTED_TOKEN_SECRET]`, `XXXXXX1234`) | Safe inspection |
| `SA-DB-009` | Controlled Insert Record Modal | `POST .../tables/:t/records` (`SUPER_ADMIN`) | JSON payload + mandatory reason; C/D blocked | **Governance Gap:** Category B वरही backend insert नाकारत नाही! |
| `SA-DB-010` | Controlled Update Record Modal | `PUT .../tables/:t/records/:rid` (`SUPER_ADMIN`) | JSON updates + mandatory reason; C/D blocked; before/after audit | `updated_at=NOW()` गृहीत धरतो (column नसल्यास error) |
| `SA-DB-011` | Controlled Delete Record Modal | `DELETE .../tables/:t/records/:rid` (`SUPER_ADMIN`) | `is_deleted=true` → `status='INACTIVE'` → hard `DELETE` (A फक्त); C/D blocked | Audit मध्ये `CONTROLLED_RECORD_SOFT_DELETE`/`DELETE` |
| `SA-DB-012` | Migration Track & Manifest Tab | `GET .../migrations` | `TENANT_OPERATIONAL_MIGRATIONS` सूची (वास्तविक 65) | **BUG:** UI label `"37 Versioned Migrations"` hardcoded; status फक्त `customers` टेबलवर ठरतो! |

---

## 8. Admin & Operator Management (`SA-ADM-001` to `SA-ADM-007`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-ADM-001` | Primary Dairy Admins List, Search & Filter | `GET /super-admin/admins` | 500ms debounce search, status filter (`all`, `active`, `pending_verification`, `disabled`) | Backend `'disabled'` कधीही परत करत नाही |
| `SA-ADM-002` | Resend Invitation Code | `POST /dairies/invitations/resend` (`SUPER_ADMIN`) | फक्त `unverified` वर दिसते | `PLATFORM_OPERATOR` ला बटण दिसते पण backend `403` |
| `SA-ADM-003` | Transfer Button | Disabled (`TransferAdminModal.tsx`) | `SA-BUG-015` मुळे disabled | Backend endpoint नाही |
| `SA-ADM-004` | Test-Only Delete/Purge Admin | `DELETE /dairies/purge/phone/:phone` | फक्त `import.meta.env.MODE === 'test'` आणि `NODE_ENV === 'test'` | Production मध्ये लपलेले व `403` |
| `SA-ADM-005` | Permission Matrix Shortcut | Navigate → `/platform-access` | Dairy Admins tab असताना header मध्ये दिसते | — |
| `SA-ADM-006` | Platform Staff & Operators Tab | `GET /super-admin/users` | Client-side search (name/email/mobile/roleTitle) | `search` state दोन्ही tabs मध्ये shared |
| `SA-ADM-007` | Provision Platform Operator Modal | `POST /super-admin/users` (`SUPER_ADMIN`) | Full name ≥ 3, valid email, `^[6-9]\d{9}$`, role `PLATFORM_OPERATOR`/`SUPER_ADMIN` | Audit `PLATFORM_USER_CREATED`; `409` duplicate |

---

## 9. Dairy Locations & Discovery (`SA-LOC-001` to `SA-LOC-003`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-LOC-001` | Locations Directory, KPIs & Filters | `GET /dairies` | Total, Pinned, Discovery Eligible (`active` + coords), Needs Verification; search + state | `GET /dairies/nearby` rule समजावून सांगते |
| `SA-LOC-002` | Adjust Location Pin Modal | `PATCH /dairies/:id/location` | Places Autocomplete (New), drag/click pin, GPS Geolocation, किंवा manual lat/lng (API key नसताना) | **Gap:** `platform_audit_logs` मध्ये नोंद होत नाही; `pendingLocation` शिवाय Save disabled |
| `SA-LOC-003` | Open Dairy Profile | Navigate → `/dairies/:id` | संबंधित डेअरी detail पेज उघडते | — |

---

## 10. Global Rate Policies (`SA-RP-001` to `SA-RP-004`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-RP-001` | Rate Policies List, Filter & Expand | `GET /super-admin/policies/rate` | Search + Type filter; expand करून version history, SHA-256 checksum | — |
| `SA-RP-002` | Create Global Rate Policy | `POST /super-admin/policies/rate` (`SUPER_ADMIN`) | `policyCode` (uppercase unique), `name`, `policyType`, `description` | **CRITICAL BUG:** UI मधील `STATUTORY_MINIMUM` `033` CHECK constraint मध्ये नाही → error! |
| `SA-RP-003` | Draft Rate Policy Version | `POST .../policies/rate/:id/versions` (`SUPER_ADMIN`) | `effectiveFrom` required, `effectiveTo ≥ effectiveFrom`, Cow/Buffalo fat/snf/rate ≥ 0 | SHA-256 checksum तयार होते; `status='DRAFT'` |
| `SA-RP-004` | Publish Rate Policy Version | `POST .../versions/:vId/publish` (`SUPER_ADMIN`) | `status='PUBLISHED'`, immutable notice | **Gap:** Backend `AND status='DRAFT'` check करत नाही; duplicate publish overwrite करू शकतो |

---

## 11. Global FAT/SNF Policies (`SA-FS-001` to `SA-FS-004`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-FS-001` | FAT/SNF Policies List, Search & Expand | `GET /super-admin/policies/fat-snf` | Expand करून FAT/SNF brackets table व SHA-256 checksum | — |
| `SA-FS-002` | Create FAT/SNF Policy | `POST /super-admin/policies/fat-snf` (`SUPER_ADMIN`) | `policyCode` (uppercase unique), `name`, `description` | Audit `GLOBAL_FAT_SNF_POLICY_CREATED` |
| `SA-FS-003` | Draft FAT/SNF Version (Bracket Builder) | `POST .../policies/fat-snf/:id/versions` (`SUPER_ADMIN`) | Add/remove brackets; `min<max`, `0..100`, non-negative, no overlap (`<`), `milkCategory`, `roundingPolicy` | **Gap:** SNF editor मध्ये `bonusPerPoint` input नाही |
| `SA-FS-004` | Publish FAT/SNF Version | `POST .../versions/:vId/publish` (`SUPER_ADMIN`) | `status='PUBLISHED'` | **Gap:** `AND status='DRAFT'` check नाही |

---

## 12. Hardware Inventory & Allocation (`SA-HW-001` to `SA-HW-005`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-HW-001` | Inventory List, KPIs, Search & Filters | `GET /super-admin/hardware` | KPIs (Total, Allocated, Available, Maint/Faulty); Search + Category + Status | `dairyFilter` UI मध्ये नाही |
| `SA-HW-002` | Register Hardware Unit | `POST /super-admin/hardware` (`SUPER_ADMIN`) | `serialNumber` unique uppercase, category (6 enums), manufacturer, model, warranty | `409` duplicate serial; audit `HARDWARE_REGISTERED` |
| `SA-HW-003` | Allocate Device to Dairy | `POST /super-admin/hardware/:id/assign` (`SUPER_ADMIN`) | फक्त `AVAILABLE` device → `ACTIVE` dairy | `hardware_assignment_history` + audit `HARDWARE_ASSIGNED` |
| `SA-HW-004` | Unassign / Return Device | `POST /super-admin/hardware/:id/unassign` (`SUPER_ADMIN`) | फक्त `ASSIGNED` वर UI बटण; → `AVAILABLE`, `assigned_dairy_id=NULL` | History `UNASSIGNED` + audit `HARDWARE_UNASSIGNED` |
| `SA-HW-005` | Update Operational Status | `PATCH /super-admin/hardware/:id/status` (`SUPER_ADMIN`) | `AVAILABLE`/`ASSIGNED`/`MAINTENANCE`/`FAULTY`/`RETIRED` | UI ब्लॉक करते unallocated → `ASSIGNED`, **पण backend मध्ये हे guard नाही!** |

---

## 13. AMC & Service Management (`SA-AMC-001` to `SA-AMC-011`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-AMC-001` | AMC KPIs, Plans & Subscriptions | `GET /amc/plans`, `GET /amc/subscriptions` | Only `is_active=TRUE` plans; status filter (8 options) + search; `?dairyId=&action=assign` auto-opens Assign modal | Realized Revenue फक्त `PAID` मोजतो |
| `SA-AMC-002` | Create AMC Plan | `POST /amc/plans` (`SUPER_ADMIN`) | Name trimmed unique (case-insensitive, inactive सह!), duration > 0, price ≥ 0, grace/warning 0–365, expiry policies | `409 AMC_PLAN_NAME_EXISTS` मध्ये form values टिकतात व existing plan info दिसते |
| `SA-AMC-003` | Assign AMC Contract | `POST /amc/subscriptions` (`SUPER_ADMIN`) | Start date + plan duration → expiry date; `activateImmediately` default `true` | `order_amc_<random>` स्थानीयरीत्या तयार होते (Razorpay API कॉल नाही) |
| `SA-AMC-004` | Activate Now (Direct/Offline) | `POST /amc/subscriptions/:id/activate` (`SUPER_ADMIN`) | `UNPAID`/`PENDING_PAYMENT` → `ACTIVE` + `PAID` | Audit in both `platform_audit_logs` & `amc_policy_audit_logs` |
| `SA-AMC-005` | Verify Razorpay HMAC / Offline | `POST /amc/subscriptions/:id/verify-payment` (`SUPER_ADMIN`) | Timing-safe HMAC `order_id|payment_id` with `RAZORPAY_KEY_SECRET` | Key नसेल तर `503 RAZORPAY_CONFIG_MISSING` |
| `SA-AMC-006` | Policy Override Modal | `PATCH /amc/subscriptions/:id/policy` (`SUPER_ADMIN`) | Grace, warning, collection/admin expiry policy, expiry date override | फक्त `amc_policy_audit_logs` मध्ये लिहिते! |
| `SA-AMC-007` | Suspend AMC Subscription | `POST /amc/subscriptions/:id/suspend` (`SUPER_ADMIN`) | Reason ≥ 3 chars; entitlement `SUSPENDED` → Collection/Admin `BLOCKED` | फक्त `amc_policy_audit_logs`! UI button `primary` आहे (`danger` नाही) |
| `SA-AMC-008` | Reactivate AMC Subscription | `POST /amc/subscriptions/:id/reactivate` (`SUPER_ADMIN`) | Optional extended expiry date | फक्त `amc_policy_audit_logs` |
| `SA-AMC-009` | Close / Terminate AMC | `POST /amc/subscriptions/:id/close` (`SUPER_ADMIN`) | Reason ≥ 3 chars → `CANCELLED` | फक्त `amc_policy_audit_logs` |
| `SA-AMC-010` | AMC Audit Trail Modal | `GET /amc/audit` | `amc_policy_audit_logs` (max 200) | मुख्य `/audit` पेक्षा वेगळे ledger |
| `SA-AMC-011` | Update Plan Policy *(Backend-Only)* | `PATCH /amc/plans/:id/policy` (`SUPER_ADMIN`) | `apiClient.updateAmcPlanPolicy` आहे पण UI बटण नाही | `NOT IMPLEMENTED` (UI) |

---

## 14. Monitoring & Alerts (`SA-MON-001`–`002`, `SA-ALT-001`–`003`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-MON-001` | Telemetry Overview (`/monitoring`) | `GET /super-admin/health` (auto-poll 10s + Refresh) | DB ping latency + hardware assigned/total + SMS/Email config status | `syncMetrics` व `onlineHardwareUnits` नेहमी `null` (`—` / `Not Collected`) |
| `SA-MON-002` | Subsystem Endpoints & Incidents | `GET /super-admin/health` | 5 component cards; `activeIncidents` | `activeIncidents` नेहमी `[]` |
| `SA-ALT-001` | Alerts Stream & Filters (`/alerts`) | `GET /super-admin/alerts?severity=&status=` | Critical/Warning/Info & Open/Ack/Resolved | Sidebar मध्ये थेट लिंक नाही (Topbar Bell वरून) |
| `SA-ALT-002` | Acknowledge Alert | `POST /super-admin/alerts/:id/acknowledge` | `OPEN` → `ACKNOWLEDGED`; SSE `ALERT_ACKNOWLEDGED` | `PLATFORM_OPERATOR` साठीही audit `SUPER_ADMIN` नोंदवते (Bug!) |
| `SA-ALT-003` | Resolve Alert Modal | `POST /super-admin/alerts/:id/resolve` | Notes ≥ 5 chars; `RESOLVED`; SSE `ALERT_RESOLVED` | `resolutionNotes` DB मध्ये `platform_alerts` टेबलवर जतन होत नाही (refresh नंतर गायब!) |

---

## 15. Support Queue & Diagnostic Access (`SA-SUPQ-001`–`005`, `SA-SUPA-001`–`004`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-SUPQ-001` | Escalated Queue & Filters | `GET /super-admin/support-tickets` | सर्व active tenant DBs मधून `escalation_target='PLATFORM'` तिकिटे एकत्र करते | Farmer PII redacted; `INTERNAL_DAIRY` नोट्स लपवलेल्या |
| `SA-SUPQ-002` | Ticket Detail Viewer | `GET /super-admin/support-tickets/:orgId/:ticketId` | Description, escalation reason, `PUBLIC`/`PLATFORM_SHARED` messages, attachments | Non-escalated ticket → `404` |
| `SA-SUPQ-003` | Reply / Request Additional Info | `POST .../reply` | `shareWithDairyOnly` (`PLATFORM_SHARED`), `requestAdditionalInfo` (`INFO_REQUESTED`) | Both `SUPER_ADMIN` & `PLATFORM_OPERATOR` allowed |
| `SA-SUPQ-004` | Escalate Within Platform Team | `POST .../escalate` | `L1_SUPPORT`, `L2_HARDWARE`, `L2_BILLING_SYNC`, `L3_ENGINEERING`; reason ≥ 5 chars | `escalation_level + 1`, `ESCALATED_TEAM` |
| `SA-SUPQ-005` | Resolve Platform Ticket | `POST .../resolve` | Note ≥ 5 chars; `status='RESOLVED'`, `platform_queue_status='RESOLVED'` | Public message + Farmer notification outbox |
| `SA-SUPA-001` | Active Support Session Card | `GET /super-admin/support/active` | Countdown timer (1s tick) + expiry वर एकदा invalidate | Topbar pulsing banner शी SSE sync |
| `SA-SUPA-002` | Request Diagnostic Session | `POST /super-admin/support/sessions` (`SUPER_ADMIN`) | Dairy, optional ticket ref, scope, 15/30/60 min, justification ≥ 15 chars | **CRITICAL BUG:** UI scopes (`read_only_diagnostics` इ.) ≠ DB CHECK (`READ_ONLY`, `OPERATIONAL_DIAGNOSTIC`, `EMERGENCY_SUPPORT`)! |
| `SA-SUPA-003` | Revoke Active Session | `POST /super-admin/support/sessions/:id/revoke` (`SUPER_ADMIN`) | `is_revoked=TRUE`, audit `SUPPORT_SESSION_REVOKED`, SSE `SUPPORT_SESSION_REVOKED` | Expiry timer रद्द केला जातो |
| `SA-SUPA-004` | Support Session Audit History | `GET /super-admin/support/sessions` | सर्व active / expired / revoked sessions यादी | Fallback DB error असल्यास empty/mem cache |

---

## 16. Platform Reports (`SA-RPT-001` to `SA-RPT-003`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-RPT-001` | Generate Platform Report | `POST /super-admin/reports/generate` | 5 options: `dairy_growth`, `dairy_lifecycle`, `admin_compliance`, `sync_health`, `audit_trail` + start/end dates | **BUG:** `sync_health` Admin Compliance दाखवतो; `audit_trail`/`admin_compliance`/`sync_health` date filters दुर्लक्षित करतात! |
| `SA-RPT-002` | Export CSV | Client Blob download | `escapeCsvCell`: `= + - @ \t \r` पुढे `'` लावते (Formula Injection protection `SA-BUG-012b`) | रिकाम्या data वर disabled |
| `SA-RPT-003` | Export JSON | Client data-URI download | संपूर्ण `reportResult` JSON डाउनलोड | रिकाम्या data वर disabled |

---

## 17. Audit Logs (`SA-AUD-001` to `SA-AUD-004`)

| ID | Feature | API / Action | Key Behavior & Validation | Notes / Gaps |
|---|---|---|---|---|
| `SA-AUD-001` | Audit Ledger List & Filters | `GET /super-admin/audit` | `search`, `action` (8 options), `entityType` (6 options) | Max 100 / default 50 rows (pagination UI नाही!) |
| `SA-AUD-002` | Inspect Audit Payload Modal | Local row | Event ID, Actor, Target, UTC Timestamp, IP, User Agent, Reason, JSON Metadata | **Note:** `userAgent` backend देत नाही (रिकामे दिसेल) |
| `SA-AUD-003` | Export Audit JSON | Client data-URI download | चालू filtered rows डाउनलोड | Empty array वरही button enabled आहे! |
| `SA-AUD-004` | Direct Write Block *(Backend)* | `POST /super-admin/audit` | कोणीही (SUPER_ADMIN सुद्धा) थेट audit लिहू शकत नाही → `403 AUDIT_DIRECT_WRITE_FORBIDDEN` | Security invariant |

---

## 18. Platform Access (`SA-PA-001` to `SA-PA-002`) — Hidden Route `/platform-access`

| ID | Feature | API / Action | Key Behavior | Notes |
|---|---|---|---|---|
| `SA-PA-001` | Provisioned Platform Operators | `GET /super-admin/users` | सर्व `SUPER_ADMIN` / `PLATFORM_OPERATOR` ची माहिती व last login | Read-only (edit/suspend/revoke UI नाही) |
| `SA-PA-002` | Permission Capability Matrix | Client check against `user.permissions` | 14 platform capability tokens पैकी कोणाकडे कोणते आहेत ते दाखवते | Notice `central_store:*`, `central_orders:*`, `hardware:*`, `amc:*`, `policies:*` यादीत नाहीत |

---

## 19. Platform Settings (`SA-SET-001`)

- **`SA-SET-001`** — `/settings` | `PlatformSettingsPage.tsx` | API: `GET /api/v1/super-admin/settings` | DB: `SELECT 1` + `process.env` flags (secrets कधीही परत येत नाहीत!).
- **6 Cards:** Platform Identity & Regional Baseline, PostgreSQL Tenant DB Cluster, SMS & OTP Dispatch Provider (hardcoded `Operational` badge bug!), Transactional Email Gateway (Brevo/Gmail/Resend/SMTP/Standby — Render Free Tier SMTP warning), Razorpay Scope & Farmer Payout Boundary, Security Guardrails.
- **Note:** Backend `whatsappService` व `fcmNotification` status ही पाठवतो, पण UI ते दाखवत नाही!
