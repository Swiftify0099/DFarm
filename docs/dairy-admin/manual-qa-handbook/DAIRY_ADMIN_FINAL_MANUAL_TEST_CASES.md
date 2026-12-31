# DFarm Dairy Admin — Final Manual Test Cases (All 179 Functionality IDs)

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Base Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f` *(uncommitted local Prompt 5 bug-fix diffs only; NO commit/push/deploy performed)*  
**Scope:** **DFarm Dairy Admin Only** (`apps/dfarm-dairy-admin`; Embedded Farmer Portal `MOD-32` boundary separately noted; Super Admin-only screens excluded)  
**Safety Statement:** Live remote Supabase (`fecxjzwookyirqbptsqg.supabase.co`) & Render (`dfarm-backend.onrender.com`) were **NOT** written to or attacked. All verification ran strictly on **isolated local `pg-mem` + Express**, **Playwright Fail-Closed Mock Sandbox (`http://localhost:5174`)**, **Vitest**, **`tsc`**, **`oxlint`**, and **Vite production build**.

---
### `MTC-DA-AUTH-001` — Staff/Admin OTP Request (`DA-AUTH-001`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** Dairy Owner, Primary Admin, Dairy Admin, Center Manager, Supervisor, Operator, Accountant, Inventory Manager, Registration Officer
- **BUSINESS PURPOSE:** Dairy Staff/Admin ना password शिवाय नोंदणीकृत 10-digit mobile number वर OTP पाठवून सुरक्षितपणे portal मध्ये प्रवेश देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Super Admin किंवा Dairy Admin ने mobile number सक्रिय staff खाते म्हणून नोंदवलेले असावे; SMS gateway (Dove SMS) उपलब्ध असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. /login उघडा. 2. "Dairy Staff / Admin" tab निवडा. 3. 10-digit mobile number भरा. 4. "Send Authentication OTP" वर क्लिक करा. 5. Backend rate limit व account check करून OTP पाठवते व UI OTP step ला जाते.
- **EXPECTED UI:** 60s resend countdown सुरू होतो; DB मध्ये hashed OTP challenge तयार होते. | **EXPECTED API:** `POST /api/v1/auth/dairy-admin/otp/request` | **EXPECTED DB:** `CENTRAL: users, admin_otp_challenges, otp_rate_limits` | **DOWNSTREAM:** यशस्वी OTP पडताळणीनंतर Login (DA-AUTH-002), Tenant Resolution आणि Dashboard सुरू होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-002` — Staff/Admin OTP Verify & Tenant Binding (`DA-AUTH-002`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** सर्व नोंदणीकृत Dairy Staff / Admin roles
- **BUSINESS PURPOSE:** OTP पडताळून वापरकर्त्याची ओळख, Dairy tenant (`dairyId`), role, `centerIds`, permissions व `amcEntitlement` सुरक्षितपणे लोड करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** DA-AUTH-001 मधून वैध 6-digit OTP तयार असावा; खाते ACTIVE असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. 6-digit OTP भरा. 2. "Verify OTP & Access Dairy" क्लिक करा. 3. Backend OTP तपासून JWT accessToken + refreshToken देते. 4. SUPER_ADMIN/PLATFORM_OPERATOR असल्यास 403 block. 5. AES-GCM encrypted sessionStorage मध्ये session सेव्ह करून `/dashboard` वर redirect.
- **EXPECTED UI:** AuthContext मध्ये user, permissions, timezone, amcEntitlement सेट होतात व QueryClient cache साफ होते. | **EXPECTED API:** `POST /api/v1/auth/dairy-admin/otp/verify` | **EXPECTED DB:** `CENTRAL: admin_otp_challenges, users, organizations, amc_subscriptions, staff_permission_grants` | **DOWNSTREAM:** Sidebar menus, route guards, SSE stream ticket व सर्व Dairy-scoped API calls या token वर चालतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-003` — Farmer Tab OTP Request & Verify (`DA-AUTH-003`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** FARMER_CUSTOMER (Approved किंवा Pending)
- **BUSINESS PURPOSE:** एकाच web portal वर शेतकऱ्यांना (Farmer/Producer) स्वतंत्र self-service portal मध्ये प्रवेश देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** मोबाईल नंबर किमान एका Dairy मध्ये नोंदणीकृत असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Farmer / Milk Producer" tab निवडा. 2. Mobile भरून OTP मागवा. 3. OTP verify झाल्यावर `/farmer/home` वर redirect. 4. REJECTED/SUSPENDED असल्यास login block होते.
- **EXPECTED UI:** Staff menus लपतात व फक्त Farmer Self-Service menus दिसतात. | **EXPECTED API:** `POST /api/v1/auth/customer/request-otp, /verify-otp` | **EXPECTED DB:** `CENTRAL: customer_otp_challenges, global_customer_identities, customer_dairy_memberships` | **DOWNSTREAM:** Staff-only routes `/dashboard` वगैरे उघडल्यास `/farmer/home` वर redirect होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-004` — Unified Sign In OTP Request (`DA-AUTH-004`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** Dual-role किंवा multi-dairy वापरकर्ते
- **BUSINESS PURPOSE:** एखाद्या व्यक्तीचा एकच mobile number Staff आणि Farmer (किंवा अनेक Dairies) साठी नोंदणीकृत असल्यास एकाच login ने शोधण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान एक सक्रिय खाते संबंधित mobile वर असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Unified Sign In" tab निवडा. 2. Mobile भरून OTP पाठवा.
- **EXPECTED UI:** Unified OTP challenge तयार होते व OTP screen उघडते. | **EXPECTED API:** `POST /api/v1/auth/unified/otp/request` | **EXPECTED DB:** `CENTRAL: unified_otp_challenges, otp_rate_limits` | **DOWNSTREAM:** DA-AUTH-005 व DA-AUTH-006 context selection कडे नेते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-013 (PARTIAL)` | **EVIDENCE:** —

### `MTC-DA-AUTH-005` — Unified OTP Verify & Device Registration (`DA-AUTH-005`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** Unified login वापरणारे Staff/Farmer
- **BUSINESS PURPOSE:** OTP verify करून वापरकर्त्याच्या सर्व Dairy memberships/roles शोधण्यासाठी आणि web browser installation ID नोंदवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** DA-AUTH-004 मधील OTP वैध असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. OTP भरा व verify करा. 2. एकापेक्षा जास्त contexts असल्यास `requiresContextSelection=true` व `proofToken` मिळतो -> CONTEXT step उघडते. 3. एकच context असल्यास थेट session तयार होऊन dashboard/farmer home उघडते.
- **EXPECTED UI:** Single context -> थेट login; Multi context -> workspace picker दिसतो. | **EXPECTED API:** `POST /api/v1/auth/unified/otp/verify` | **EXPECTED DB:** `CENTRAL: global_mobile_app_identities, global_mobile_app_devices, global_mobile_app_sessions` | **DOWNSTREAM:** MILK_BUYER किंवा SUPER_ADMIN/PLATFORM_OPERATOR असल्यास Portal forbidden error.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-006` — Unified Workspace Context Selector (`DA-AUTH-006`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** Multiple contexts असणारे वापरकर्ते
- **BUSINESS PURPOSE:** एकाच mobile वरील वापरकर्त्याला त्याला हव्या असलेल्या Dairy आणि Role (Staff किंवा Farmer) च्या सुरक्षित session मध्ये प्रवेश देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** DA-AUTH-005 मधून वैध proofToken मिळालेला असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. Context list मधून हवी ती Dairy/Role card क्लिक करा. 2. MILK_BUYER cards disabled असतात. 3. API JWT देते व `/dashboard` किंवा `/farmer/home` उघडते.
- **EXPECTED UI:** निवडलेल्या tenant पुरताच access token जारी होतो. | **EXPECTED API:** `POST /api/v1/auth/unified/context/select` | **EXPECTED DB:** `CENTRAL: global_mobile_app_sessions, users, customer_dairy_memberships` | **DOWNSTREAM:** पुढील सर्व API calls त्या एकाच tenant ला बांधिल राहतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-007` — Resend OTP & Change Mobile (`DA-AUTH-007`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** Login करणारा वापरकर्ता
- **BUSINESS PURPOSE:** SMS न आल्यास cooldown नंतर पुन्हा OTP मागवण्यासाठी किंवा चुकीचा number बदलण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** OTP step वर असावा; Resend साठी 60s timer 0 व्हावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. 60s नंतर "Resend OTP" क्लिक करा किंवा "Change Mobile Number" दाबून परत MOBILE step वर जा.
- **EXPECTED UI:** नवा OTP पाठवला जातो व timer पुन्हा 60s होतो; Change ने state साफ होते. | **EXPECTED API:** `Re-invokes OTP request endpoint` | **EXPECTED DB:** `CENTRAL: otp_rate_limits` | **DOWNSTREAM:** जुना OTP invalid/replaced (server OTP logic नुसार).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-008` — Primary Admin Invitation Token Validation (`DA-AUTH-008`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** नवीन Primary Dairy Admin
- **BUSINESS PURPOSE:** Super Admin ने नवीन Dairy तयार केल्यावर Primary Dairy Admin च्या email वर आलेल्या activation link ची वैधता तपासण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Super Admin ने Dairy व invitation तयार केलेले असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. `/activate?token=...` उघडा. 2. Mount वर API token hash तपासते. 3. Valid असल्यास Dairy नाव, Code, masked email/mobile दाखवते. 4. Invalid/Expired/Revoked/Consumed साठी वेगळी error screen.
- **EXPECTED UI:** Account summary व OTP पाठवण्याचे button दिसते. | **EXPECTED API:** `GET /api/v1/dairies/invitations/validate?token=...` | **EXPECTED DB:** `CENTRAL: dairy_admin_invitations, organizations, users` | **DOWNSTREAM:** पुढची पायरी DA-AUTH-009 (OTP Request).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-009` — Activation Mobile OTP Request (`DA-AUTH-009`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P0` | **REQUIRED ROLE:** नवीन Primary Dairy Admin
- **BUSINESS PURPOSE:** फक्त email link पुरेसे न मानता registered mobile वर OTP पाठवून 2-factor ownership सिद्ध करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** DA-AUTH-008 वैध (VALID) असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Send Verification Code to Mobile" क्लिक करा. 2. SMS OTP जाते व 6-digit input form उघडतो.
- **EXPECTED UI:** OTP sent state = true; dev mode मध्ये previewOtp दिसू शकते. | **EXPECTED API:** `POST /api/v1/dairies/invitations/otp/request` | **EXPECTED DB:** `CENTRAL: dairy_admin_invitations, admin_otp_challenges, otp_rate_limits` | **DOWNSTREAM:** DA-AUTH-010 activation साठी आवश्यक.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-010` — Confirm & Complete Primary Admin Activation (`DA-AUTH-010`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P1` | **REQUIRED ROLE:** नवीन Primary Dairy Admin
- **BUSINESS PURPOSE:** Primary Dairy Admin खाते कायमस्वरूपी सक्रिय करून त्या Dairy चा मालकी हक्क बांधण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** DA-AUTH-009 मधून वैध 6-digit OTP मिळालेला असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** 1. 6-digit OTP भरा. 2. "Confirm & Activate Primary Admin Account" दाबा. 3. Backend token consumed करते व खाते सक्रिय करते. 4. Success card व "Go to Dairy Admin Login" button दिसते.
- **EXPECTED UI:** Invitation token CONSUMED होतो; पुन्हा वापरता येत नाही. | **EXPECTED API:** `POST /api/v1/dairies/invitations/activate` | **EXPECTED DB:** `CENTRAL: dairy_admin_invitations, users, organizations; TENANT: users` | **DOWNSTREAM:** आता Admin `/login` वरून OTP login करू शकतो व Tenant DB मध्ये user sync होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-AUTH-011` — Staff Email/OTP Invitation Flow (API Only) (`DA-AUTH-011`)
- **MODULE:** `MOD-01` (Public Auth, Activation & Unified Login) | **TEST TYPE:** Permission/Auth | **PRIORITY:** `P2` | **REQUIRED ROLE:** Dairy Admin (invite), नवीन Staff (activate)
- **BUSINESS PURPOSE:** Staff ला email/token आमंत्रणाद्वारे onboard करण्याची सुविधा (Customer App मध्ये staff-invite-activate route आहे, Web Dairy Admin मध्ये नाही).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Valid staff email/mobile व tenant. | **SYNTHETIC DATA:** `DFARM_QA_MOD01_<RUN_ID>_01`
- **EXACT STEPS:** Dairy Admin Web मध्ये UI नाही; API नेच चालते.
- **EXPECTED UI:** staff_invitations record तयार होतो. | **EXPECTED API:** `POST /api/v1/staff/invitations, GET /validate, POST /otp/request, /activate` | **EXPECTED DB:** `CENTRAL: staff_invitations, users` | **DOWNSTREAM:** Activation नंतर staff login करू शकतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LEGAL-001` — View Privacy Policy (`DA-LEGAL-001`)
- **MODULE:** `MOD-02` (Public Legal & Compliance Pages) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** सर्व वापरकर्ते व reviewers
- **BUSINESS PURPOSE:** Google Play Store व OAuth compliance साठी माहिती संकलन, Gmail API वापर व सुरक्षा धोरण दाखवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** कोणतीही नाही. | **SYNTHETIC DATA:** `DFARM_QA_MOD02_<RUN_ID>_01`
- **EXACT STEPS:** 1. /login वरील "Privacy Policy" लिंकवर क्लिक करा किंवा /privacy उघडा.
- **EXPECTED UI:** Static privacy policy व /account-deletion ची लिंक दिसते. | **EXPECTED API:** `None (Static React Page)` | **EXPECTED DB:** `None` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LEGAL-002` — View Account & Data Deletion Policy (`DA-LEGAL-002`)
- **MODULE:** `MOD-02` (Public Legal & Compliance Pages) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** Farmers, Staff, Reviewers
- **BUSINESS PURPOSE:** Google Play Store नियमानुसार Account व Biometric Deletion ची प्रक्रिया सांगण्यासाठी; पण या React page वर थेट OTP submission form नाही (फक्त email व in-app निर्देश आहेत; backend वर HTML page `/account-deletion` व API आहे).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** कोणतीही नाही. | **SYNTHETIC DATA:** `DFARM_QA_MOD02_<RUN_ID>_01`
- **EXACT STEPS:** 1. /account-deletion उघडा. 2. सूचना वाचा.
- **EXPECTED UI:** Static माहिती व `d.farm.expart@gmail.com` email लिंक दिसते. | **EXPECTED API:** `None (Static Info Only — backend /api/v1/public/account-deletion NOT wired)` | **EXPECTED DB:** `None on this React page` | **DOWNSTREAM:** Backend self-service OTP form SPA मध्ये जोडलेला नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-009 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-SHELL-001` — Permission & hasOwnShop Scoped Sidebar Navigation (`DA-SHELL-001`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व authenticated Staff व Farmer
- **BUSINESS PURPOSE:** वापरकर्त्याला फक्त त्याच्या permissions नुसार आणि Dairy च्या `hasOwnShop` setting नुसार योग्य menus दाखवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Valid session. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Login करा. 2. Sidebar मधील sections (Overview, Daily Dairy Ops, Rates/Accounts/Store, Governance) पहा. 3. `hasOwnShop === true` असल्यासच "Dairy Store Products" दिसते; "Buyer Orders & Delivery" आणि "Buyer Management" नेहमी permission नुसार दिसतात.
- **EXPECTED UI:** Pending approvals चा badge count दर 45s ला refresh होतो. | **EXPECTED API:** `GET /customers/pending (badge), GET /dairy-store/access (hasOwnShop)` | **EXPECTED DB:** `CENTRAL: organizations.has_own_shop; TENANT: customer_registration_records` | **DOWNSTREAM:** Direct URL navigation साठी `StaffOnlyRoute` स्वतंत्र तपासणी करते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-002` — AMC Entitlement Status Banner & Refresh (`DA-SHELL-002`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व Staff/Admin
- **BUSINESS PURPOSE:** Dairy चा Annual Maintenance Contract (AMC) संपणार असेल, grace period मध्ये असेल किंवा expired/suspended असेल तर Admin ला लगेच सूचना देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** AMC status in RENEWAL_DUE, GRACE_PERIOD, EXPIRED, SUSPENDED, CANCELLED, NONE. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Banner वरील status व expiry date पहा. 2. "Refresh" क्लिक करून session पुन्हा sync करा.
- **EXPECTED UI:** UI read-only किंवा blocked mode ची सूचना देते. | **EXPECTED API:** `GET /api/v1/auth/dairy-admin/me` | **EXPECTED DB:** `CENTRAL: amc_subscriptions, amc_plans` | **DOWNSTREAM:** Super Admin ने renew केल्यावर Refresh ने banner नाहीसे होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-003` — Offline Fail-Closed Banner & Request Blocker (`DA-SHELL-003`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व वापरकर्ते
- **BUSINESS PURPOSE:** Internet नसताना चुकीच्या किंवा duplicate आर्थिक नोंदी टाळण्यासाठी Web portal fail-closed ठेवणे.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Browser offline. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Network बंद करा. 2. लाल Offline banner दिसते व `authorizedFetch` OFFLINE_ACTION_BLOCKED (503) देऊन calls थांबवते.
- **EXPECTED UI:** सर्व sensitive mutations व queries थांबतात. | **EXPECTED API:** `Blocks all non-public fetches when navigator.onLine === false` | **EXPECTED DB:** `None` | **DOWNSTREAM:** Online आल्यावर आपोआप normal स्थितीत येते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-004` — Center-Unassigned Warning Banner (`DA-SHELL-004`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Center-unassigned staff
- **BUSINESS PURPOSE:** Center-bound staff ला कोणताही active center नेमलेला नसेल तर त्याला स्पष्ट कारण दाखवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** dataScope.scopeStatus === CENTER_UNASSIGNED. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. अशा staff खात्याने login करा. 2. Amber warning banner दिसते.
- **EXPECTED UI:** Metrics/center queries थांबवल्या जातात. | **EXPECTED API:** `Uses AuthContext dataScope` | **EXPECTED DB:** `CENTRAL: user_center_assignments` | **DOWNSTREAM:** Owner ने center assign केल्यावर banner नाहीसे होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-005` — Language Selector (EN / MR / KN) (`DA-SHELL-005`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व वापरकर्ते
- **BUSINESS PURPOSE:** मराठी (mr), इंग्रजी (en) आणि कन्नड (kn) भाषेत काम करणाऱ्या Dairy संचालकांसाठी व शेतकऱ्यांसाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** None. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Header मधील भाषा selector निवडा. 2. Sidebar labels व reports locale बदलतात.
- **EXPECTED UI:** UI labels ताबडतोब निवडलेल्या भाषेत बदलतात. | **EXPECTED API:** `None (localStorage dfarm_unified_lang)` | **EXPECTED DB:** `None` | **DOWNSTREAM:** Reports PDF/Excel/CSV export ला `locale` parameter पाठवला जातो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-006` — Device Sync Pill Indicator (`DA-SHELL-006`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Operator
- **BUSINESS PURPOSE:** कोणत्याही screen वर असताना offline collection devices आहेत का हे त्वरित पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + devices permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Header मध्ये "All Devices Synced" किंवा "N Offline" pill पहा.
- **EXPECTED UI:** Offline count दर 60s ला अद्ययावत होते. | **EXPECTED API:** `GET /api/v1/devices` | **EXPECTED DB:** `TENANT: devices` | **DOWNSTREAM:** Read-only status.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-010 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-SHELL-007` — Notifications Bell & Drawer (`DA-SHELL-007`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Authenticated Staff
- **BUSINESS PURPOSE:** Dairy मधील महत्त्वाच्या सूचना (unread count सह) Header मधून पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + non-empty permissions. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Header Bell वर क्लिक करा. 2. Drawer उघडून notifications यादी दिसते.
- **EXPECTED UI:** Drawer toggle होते. | **EXPECTED API:** `GET /api/v1/notifications` | **EXPECTED DB:** `TENANT: notification_records / customer_notifications` | **DOWNSTREAM:** GAP: `api.notifications.markRead` (`POST /notifications/:id/read`) defined आहे पण UI मध्ये "Mark as Read" button नाही! तसेच रिकाम्या यादीसाठी empty state message नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-019 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-SHELL-008` — Account Dropdown & Sign Out (`DA-SHELL-008`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व authenticated वापरकर्ते
- **BUSINESS PURPOSE:** वापरकर्त्याचे नाव, role व mobile पाहण्यासाठी आणि token revoke करून सुरक्षित Sign Out करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Logged in. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. उजव्या कोपऱ्यातील Profile avatar क्लिक करा. 2. "Sign Out" क्लिक करा. 3. Backend token revoke करते, client memory/sessionStorage/legacy IndexedDB साफ करते.
- **EXPECTED UI:** User state null होते व `/login` उघडते. | **EXPECTED API:** `POST /api/v1/auth/logout` | **EXPECTED DB:** `CENTRAL: revoked_tokens, global_mobile_app_sessions` | **DOWNSTREAM:** जुना JWT वापरून कोणताही API call केल्यास 401 TOKEN_REVOKED.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-009` — Mobile Bottom Quick Navigation Bar (`DA-SHELL-009`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Mobile वापरणारे Staff / Farmer
- **BUSINESS PURPOSE:** Mobile screen वर महत्त्वाचे 5 tabs एका हाताने त्वरित उघडण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Viewport width < 1024px. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. Mobile width वर screen उघडा. 2. खालचे quick tabs (Home, Collect/Register, Stock, Sales, Advances/Reports/Help) वापरा.
- **EXPECTED UI:** संबंधित route उघडते. | **EXPECTED API:** `None` | **EXPECTED DB:** `None` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SHELL-010` — Automatic Access Token Refresh on 401 (`DA-SHELL-010`)
- **MODULE:** `MOD-03` (App Shell, Navigation, Notifications & Session) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** All authenticated sessions
- **BUSINESS PURPOSE:** Access token expire झाल्यावर वापरकर्त्याला अचानक logout न करता single-flight refresh ने session चालू ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Valid refreshToken in encrypted sessionStorage. | **SYNTHETIC DATA:** `DFARM_QA_MOD03_<RUN_ID>_01`
- **EXACT STEPS:** 1. API 401 परत देते. 2. Client एकच in-flight `/auth/refresh-token` call करते. 3. नवा token मिळाल्यास मूळ request retry होते; 401/403 असल्यास `notifyAuthExpired()`.
- **EXPECTED UI:** Seamless continuation किंवा स्वच्छ logout. | **EXPECTED API:** `POST /api/v1/auth/refresh-token` | **EXPECTED DB:** `CENTRAL: revoked_tokens, global_mobile_app_sessions` | **DOWNSTREAM:** QueryClient cache साफ होते (auth expired वर).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-001` — Operational Overview KPI Cards (`DA-DASH-001`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager, Supervisor, Operator (scoped)
- **BUSINESS PURPOSE:** मालकाला व मॅनेजरला आजचे एकूण दूध संकलन, किंमत, गाय/म्हैस विभागणी, active sessions, station health व exceptions एका नजरेत दाखवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + authorized center assignment. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. /dashboard उघडा. 2. KPI cards वर क्लिक करून संबंधित register/ledger/sessions/devices उघडा.
- **EXPECTED UI:** PostgreSQL authoritative totals लोड होतात. | **EXPECTED API:** `GET /api/v1/dairy-admin/metrics, GET /api/v1/dashboard/summary` | **EXPECTED DB:** `TENANT: milk_collections, kiosk_shift_sessions, devices, customers` | **DOWNSTREAM:** 429 rate limit आल्यास polling थांबवून warning alert दाखवते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-018 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-DASH-002` — Multi-Filter Strip & Reset (`DA-DASH-002`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager, Supervisor
- **BUSINESS PURPOSE:** Center, Single Date/Range, Shift, Cow/Buffalo, व Transaction Status नुसार dashboard डेटा अचूक filter करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Centers list लोड झालेली असावी (non-org-wide users साठी dropdown locked). | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. Center/Date/Shift/Milk/Status निवडा. 2. सर्व sections आपोआप refresh होतात. 3. "Reset Filters" ने मूळ स्थिती येते.
- **EXPECTED UI:** React Query key बदलून ताजा डेटा येतो. | **EXPECTED API:** `Passes query params to metrics, centers/metrics, feed, sessions, participation, trends` | **EXPECTED DB:** `TENANT: milk_collections, dairy_centers` | **DOWNSTREAM:** Live SSE connection नव्या `centerId` वर reconnect होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-003` — Realtime SSE Event Stream & Polling Fallback (`DA-DASH-003`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Dairy Admin / Staff
- **BUSINESS PURPOSE:** Kiosk वरून नवे दूध संकलन/session/device event येताच page refresh न करता dashboard आपोआप अद्ययावत करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authenticated session + active org. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. Mount वर short-lived ticket मागवला जातो. 2. EventSource `/events?ticket=...` उघडते. 3. Error आल्यास exponential backoff (2s->60s) व 30s polling fallback. 4. Event आल्यावर deduplicate करून React Query invalidate होते.
- **EXPECTED UI:** LIVE SSE STREAM / CONNECTING / POLLING pill दिसते. | **EXPECTED API:** `POST /api/v1/dairy-admin/events/ticket, GET /api/v1/dairy-admin/events?ticket=...` | **EXPECTED DB:** `CENTRAL: sse_ticket_redemptions; TENANT: dashboard_events_outbox` | **DOWNSTREAM:** Metrics, centers, collections feed, sessions व stations auto-refresh होतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-004` — Customer Delivery Participation & Breakdown Table (`DA-DASH-004`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager, Supervisor
- **BUSINESS PURPOSE:** एकूण मंजूर शेतकऱ्यांपैकी किती शेतकऱ्यांनी आज दूध घातले व किती अजून बाकी आहेत हे ट्रॅक करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Approved active farmers असावेत. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. 5 summary KPI cards पहा. 2. Button दाबून breakdown table उघडा (max 50 rows shown). 3. Tab बदलून Delivered किंवा Not Delivered यादी पहा.
- **EXPECTED UI:** PostgreSQL DISTINCT customer counts व यादी दिसते. | **EXPECTED API:** `GET /api/v1/dairy-admin/participation` | **EXPECTED DB:** `TENANT: customers, milk_collections` | **DOWNSTREAM:** None (Read-only).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-005` — Date-Wise Milk Collection Trends Bar Chart (`DA-DASH-005`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager
- **BUSINESS PURPOSE:** मागील 14 दिवसांतील (किंवा निवडलेल्या range मधील) गाय vs म्हैस संकलनाचा trend आलेखातून पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Collection trends permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. Dashboard scroll करा. 2. Stacked BarChart वर hover करून tooltip पहा.
- **EXPECTED UI:** Recharts bar graph दिसतो. | **EXPECTED API:** `GET /api/v1/reports/collection-trends` | **EXPECTED DB:** `TENANT: milk_collections` | **DOWNSTREAM:** Read-only.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-006` — Centre-Wise Live Overview Cards (`DA-DASH-006`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Multi-center Manager
- **BUSINESS PURPOSE:** अनेक collection centers असल्यास प्रत्येक center ची चालू session, intake, रक्कम, online/offline stations व pending sync एकाच जागी पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान 1 center. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. Centre-Wise Live Overview cards वाचा.
- **EXPECTED UI:** प्रत्येक authorized center चे card दिसते. | **EXPECTED API:** `GET /api/v1/dairy-admin/centers/metrics` | **EXPECTED DB:** `TENANT: dairy_centers, milk_collections, kiosk_shift_sessions, devices` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-007` — Live Collection Activity Feed (PII Redacted) (`DA-DASH-007`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor
- **BUSINESS PURPOSE:** सध्या चालू असलेल्या ताज्या 25 दूध संकलन नोंदी (नाव masked ठेवून) पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized session. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. Table मधील reference, वेळ, masked farmer नाव, FAT/SNF, दर, रक्कम, status, sync state तपासा.
- **EXPECTED UI:** Recent 25 rows दिसतात. | **EXPECTED API:** `GET /api/v1/dairy-admin/collections/feed?limit=25` | **EXPECTED DB:** `TENANT: milk_collections, customers` | **DOWNSTREAM:** SSE COLLECTION_ACCEPTED येताच auto-refresh होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DASH-008` — Session Monitoring Table & Quick Action Buttons (`DA-DASH-008`)
- **MODULE:** `MOD-04` (Dairy Dashboard & Realtime Monitoring) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Operator
- **BUSINESS PURPOSE:** आजच्या सकाळ/संध्याकाळ shift sessions ची स्थिती पाहण्यासाठी आणि वरच्या Refresh/Sessions/Station Health/Approvals बटनांनी जलद नेव्हिगेशनसाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authenticated. | **SYNTHETIC DATA:** `DFARM_QA_MOD04_<RUN_ID>_01`
- **EXACT STEPS:** 1. Session table पहा. 2. Refresh क्लिक करून metrics रिफ्रेश करा किंवा quick buttons ने संबंधित page उघडा.
- **EXPECTED UI:** Navigate किंवा manual refetch. | **EXPECTED API:** `GET /api/v1/dairy-admin/sessions` | **EXPECTED DB:** `TENANT: kiosk_shift_sessions, collection_sessions, devices` | **DOWNSTREAM:** Approvals button वर pending count दिसतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-001` — View Dairy Profile & AMC Summary Card (`DA-PROFILE-001`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Dairy Admin, Owner (इतर staff लाही route खुला आहे पण backend edit block करते)
- **BUSINESS PURPOSE:** Dairy चे अधिकृत नाव, code, फोन, ईमेल आणि AMC status/expiry पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authenticated session. | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Dairy Profile" उघडा. 2. Left card वर माहिती आणि AMC status पहा.
- **EXPECTED UI:** liveEntitlement AuthContext मध्येही sync होते. | **EXPECTED API:** `GET /api/v1/dairies/:id, GET /api/v1/dairies/:id/entitlement` | **EXPECTED DB:** `CENTRAL: organizations, amc_subscriptions` | **DOWNSTREAM:** None (Read-only).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-002` — Update Dairy Name, Phone, Email & Timezone (`DA-PROFILE-002`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Primary Admin, Dairy Owner, Dairy Admin
- **BUSINESS PURPOSE:** Dairy चे नाव, संपर्क तपशील आणि अधिकृत operational timezone (उदा. Asia/Kolkata) central आणि tenant दोन्ही DB मध्ये अद्ययावत करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** वैध IANA timezone. | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** 1. माहिती बदला. 2. "Save Profile & Timezone" क्लिक करा. 3. Session refresh होऊन नवा timezone Header मध्ये दिसतो.
- **EXPECTED UI:** Central व Tenant `organizations` table update होतो. | **EXPECTED API:** `PATCH /api/v1/dairies/:id/config` | **EXPECTED DB:** `CENTRAL & TENANT: organizations` | **DOWNSTREAM:** Shift calculations, dashboard dates व reports मधील date formatting नव्या timezone नुसार चालते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-003` — View & Update SNF Derivation Formula (`DA-PROFILE-003`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin / Owner (MANAGE_SNF_FORMULA)
- **BUSINESS PURPOSE:** CLR (Degree) आणि FAT पासून SNF काढण्याचे Richmond/IS 10083 सूत्र व temperature compensation Dairy नुसार versioned पद्धतीने ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active Dairy session. | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** 1. "SNF Formula Config" tab उघडा. 2. Coefficients बदला; live equation preview पहा. 3. "Publish New SNF Formula Version" क्लिक करा.
- **EXPECTED UI:** नवी version सक्रिय होते व जुनी history मध्ये जतन राहते. | **EXPECTED API:** `GET/PUT /api/v1/settings/snf-formula` | **EXPECTED DB:** `TENANT: snf_formula_configs` | **DOWNSTREAM:** Collection Kiosk व backend SNF derivation हे नवीन सूत्र वापरतात (पुढील handshake नंतर).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-004` — Configure Outward Dairy Milk Sales Rates (`DA-PROFILE-004`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin / Owner (MANAGE_DAIRY_SALES_RATES)
- **BUSINESS PURPOSE:** Dairy ने बाहेर दूध विकताना (Special Debit RFID cards, Retail POS व Buyer Fresh Milk catalog साठी) शेतकरी खरेदी दरापेक्षा वेगळा विक्री दर ठरवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active session. | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Dairy Sales Rates" tab उघडा. 2. Category, Mode, दर व Effective Date भरा. 3. "Activate Dairy Sale Rate" क्लिक करा.
- **EXPECTED UI:** नवा sales rate ACTIVE होतो व उजव्या history मध्ये दिसतो. | **EXPECTED API:** `GET/POST /api/v1/sales/rates` | **EXPECTED DB:** `TENANT: dairy_sales_rate_configs` | **DOWNSTREAM:** CRITICAL: Buyer App मधील Fresh Milk (`DAIRY_MILK`) दर, Dairy Store मधील Read-Only Milk strip आणि Retail/Debit RFID विक्री दर येथूनच येतात! (`hasOwnShop=false` असतानाही हे स्वतंत्रपणे चालते!)
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-005` — Global/Center Measurement Capture & Shift Window Config (`DA-PROFILE-005`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Primary Admin, Owner, Dairy Admin
- **BUSINESS PURPOSE:** FAT (कायम अनिवार्य), SNF आणि Degree (CLR) capture चालू/बंद व validation bounds, तसेच सकाळ-संध्याकाळ shift च्या वेळा Dairy-wide किंवा Center-wise ठरवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authenticated. | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Measurement & Shifts" tab उघडा. 2. Scope (Org-wide किंवा specific Center) निवडा. 3. SNF/CLR toggles, वेळा आणि bounds भरा. 4. "Save Versioned Configuration" क्लिक करा.
- **EXPECTED UI:** नवी version जतन होते. एखादा active rate chart बंद केलेल्या measurement वर अवलंबून असल्यास `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` warning व "Fix in Rate Charts" लिंक येते. | **EXPECTED API:** `GET/PUT /api/v1/dairies/:id/measurement-config` | **EXPECTED DB:** `CENTRAL & TENANT: dairy_measurement_configs, organizations` | **DOWNSTREAM:** Rate Chart builder, Vision OCR bounds, Collection App inputs आणि automatic Shift Scheduler यावर परिणाम होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-006` — Update Dairy Location Coordinates (No UI in Dairy Admin) (`DA-PROFILE-006`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** Dairy Admin / Owner (API level)
- **BUSINESS PURPOSE:** Dairy चे lat/lng व पत्ता अद्ययावत करण्यासाठी (Nearby Dairy discovery साठी). Super Admin मध्ये picker आहे, Dairy Admin मध्ये नाही.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Valid lat/lng (-90..90, -180..180). | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** Dairy Admin UI मध्ये कोणताही location editor नाही.
- **EXPECTED UI:** API द्वारे update होते. | **EXPECTED API:** `PATCH /api/v1/dairies/:id/location` | **EXPECTED DB:** `CENTRAL: organizations (latitude, longitude, address)` | **DOWNSTREAM:** Customer App मधील nearby dairy discovery बदलते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-007` — Dairy Centers / Branches CRUD Management (`DA-PROFILE-007`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Dairy Owner / Admin
- **BUSINESS PURPOSE:** Dairy Admin ला नवीन शाखा/संकलन केंद्र तयार, edit किंवा बंद करण्याची सुविधा.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** N/A | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** Dairy Admin मध्ये Centers management screen नाही.
- **EXPECTED UI:** N/A | **EXPECTED API:** `GET /api/v1/staff/centers (No POST/PATCH center route in Dairy Admin)` | **EXPECTED DB:** `SHARED: dairy_centers` | **DOWNSTREAM:** Center dropdowns Super Admin किंवा DB मधून तयार झालेल्या centers वर अवलंबून राहतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PROFILE-008` — hasOwnShop Visibility & Toggle (Read/Write Gap) (`DA-PROFILE-008`)
- **MODULE:** `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Super Admin / Dairy Owner
- **BUSINESS PURPOSE:** नवीन Dairy तयार करताना `hasOwnShop` boolean सेट होते, पण तयार केल्यानंतर ते बदलण्याची कोणतीही API/UI नाही (Super Admin किंवा Dairy Admin दोन्हीमध्ये नाही).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** N/A | **SYNTHETIC DATA:** `DFARM_QA_MOD05_<RUN_ID>_01`
- **EXACT STEPS:** 1. सध्या फक्त Dairy creation (`POST /api/v1/dairies`) वेळी set होते. 2. Dairy Admin ला `/profile` मध्ये ती स्थिती दिसतही नाही.
- **EXPECTED UI:** Dairy तयार केल्यानंतर कायमस्वरूपी locked राहते. | **EXPECTED API:** `No PATCH endpoint accepts hasOwnShop (blocked in dairy-store.routes.ts:149)` | **EXPECTED DB:** `CENTRAL: organizations.has_own_shop (default FALSE)` | **DOWNSTREAM:** नंतर एखाद्या Dairy ने स्वतःचे दुकान सुरू केल्यास DB migration/manual SQL शिवाय enable करता येणार नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-006 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-FARMER-001` — List, Search & Filter Farmers (`DA-FARMER-001`)
- **MODULE:** `MOD-06` (Farmer / Customer Directory & Dossier) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Supervisor, Operator, Accountant, Registration Officer
- **BUSINESS PURPOSE:** Dairy च्या सर्व नोंदणीकृत शेतकऱ्यांची यादी, milk category, face/RFID स्थिती, एकूण दूध आणि pending balance शोधण्यासाठी व पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** customers:read permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD06_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Farmer Directory" उघडा. 2. Search/Filter वापरा. 3. "Include soft-deleted" toggle करा.
- **EXPECTED UI:** Client-side filtered table दिसते. | **EXPECTED API:** `GET /api/v1/customers?includeDeleted=...` | **EXPECTED DB:** `TENANT: customers, rfid_cards, face_enrollments` | **DOWNSTREAM:** Dossier button ने `/customers/detail/:id` उघडते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-032 (SUSPECTED)` | **EVIDENCE:** —

### `MTC-DA-FARMER-002` — Soft-Delete Farmer with Audit Reason (`DA-FARMER-002`)
- **MODULE:** `MOD-06` (Farmer / Customer Directory & Dossier) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin / Owner (customers:delete)
- **BUSINESS PURPOSE:** जुने आर्थिक व्यवहार, दूध संकलन व बिले न मिटवता (non-destructive) शेतकरी खाते तात्पुरते निष्क्रिय करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** सक्रिय farmer record. | **SYNTHETIC DATA:** `DFARM_QA_MOD06_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वरील Trash icon क्लिक करा. 2. Modal मध्ये कारण लिहा. 3. "Confirm Soft-Delete" दाबा.
- **EXPECTED UI:** Customer soft-deleted होतो व list आणि dashboard summary invalidate होते. | **EXPECTED API:** `POST /api/v1/customers/:id/soft-delete` | **EXPECTED DB:** `TENANT: customers, customer_status_history, audit_logs` | **DOWNSTREAM:** Collection Kiosk मध्ये शेतकरी inactive/blocked दिसतो; ऐतिहासिक ledger/bills सुरक्षित राहतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FARMER-003` — Restore Soft-Deleted Farmer (`DA-FARMER-003`)
- **MODULE:** `MOD-06` (Farmer / Customer Directory & Dossier) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin / Owner
- **BUSINESS PURPOSE:** चुकीने किंवा परत आलेल्या शेतकऱ्याचे soft-deleted खाते पुन्हा ACTIVE करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Include soft-deleted ON; row soft-deleted असावी. | **SYNTHETIC DATA:** `DFARM_QA_MOD06_<RUN_ID>_01`
- **EXACT STEPS:** 1. Deleted row वर "Restore" क्लिक करा. 2. Confirm दाबा.
- **EXPECTED UI:** Status परत ACTIVE होते. | **EXPECTED API:** `POST /api/v1/customers/:id/restore` | **EXPECTED DB:** `TENANT: customers, customer_status_history, audit_logs` | **DOWNSTREAM:** शेतकरी पुन्हा दूध घालण्यास व app वापरण्यास पात्र होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-007 / 031 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-FARMER-004` — Navigate to Pending Approvals (`DA-FARMER-004`)
- **MODULE:** `MOD-06` (Farmer / Customer Directory & Dossier) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff
- **BUSINESS PURPOSE:** Directory मधून थेट प्रलंबित शेतकरी नोंदण्या तपासण्यासाठी shortcut.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** None. | **SYNTHETIC DATA:** `DFARM_QA_MOD06_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Review Pending Approvals" क्लिक करा.
- **EXPECTED UI:** `/customers/approvals` उघडते. | **EXPECTED API:** `None` | **EXPECTED DB:** `None` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FARMER-005` — Farmer 360° Master Dossier (7 Tabs) (`DA-FARMER-005`)
- **MODULE:** `MOD-06` (Farmer / Customer Directory & Dossier) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff (customers:read)
- **BUSINESS PURPOSE:** एका शेतकऱ्याची वैयक्तिक माहिती, बँक तपशील, Face/RFID, दूध इतिहास, खता/लेजर, बिले, पशुखाद्य खरेदी व मिळालेले पेमेंट्स एकाच 360° Dossier मध्ये पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** वैध customerId. | **SYNTHETIC DATA:** `DFARM_QA_MOD06_<RUN_ID>_01`
- **EXACT STEPS:** 1. Directory मधून "Dossier" दाबा. 2. प्रत्येक tab तपासा. 3. "Back to Customer Directory" ने परत या.
- **EXPECTED UI:** प्रत्येक tab मध्ये संबंधित शेतकऱ्याचा filtered डेटा दिसतो. | **EXPECTED API:** `GET /customers/:id, /collections/transactions, /ledger/entries, /bills, /feed/sales, /feed/repayments, /payments` | **EXPECTED DB:** `TENANT: customers, face_enrollments, rfid_cards, milk_collections, ledger_entries, monthly_bills, feed_sales, feed_customer_repayments, customer_payments` | **DOWNSTREAM:** PERFORMANCE NOTE: `allBills` आणि `allPayments` पूर्ण यादी आणून client-side `.filter(b => b.customerId === id)` केले जाते! तसेच 404 आल्यास infinite spinner दाखवू शकते (`if (isLoading || !customer)`!).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FARMER-006` — Suspend, Reactivate & Edit Farmer Profile (No UI) (`DA-FARMER-006`)
- **MODULE:** `MOD-06` (Farmer / Customer Directory & Dossier) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** Admin / Owner
- **BUSINESS PURPOSE:** शेतकऱ्याचे नाव/गाव/दूध प्रकार/बँक बदलण्यासाठी किंवा तात्पुरते suspend/reactivate करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** API client. | **SYNTHETIC DATA:** `DFARM_QA_MOD06_<RUN_ID>_01`
- **EXACT STEPS:** FE `api/index.ts` मध्ये functions आहेत पण कोणत्याही screen मध्ये वापरलेले नाहीत.
- **EXPECTED UI:** UI नसल्याने web वापरकर्त्यास उपलब्ध नाही. | **EXPECTED API:** `POST /customers/:id/suspend, /reactivate; PATCH /customers/:id` | **EXPECTED DB:** `TENANT: customers, customer_status_history` | **DOWNSTREAM:** Gap: Prompt 2/5 साठी नोंद.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-APPROVAL-001` — List Pending Farmer Registrations (`DA-APPROVAL-001`)
- **MODULE:** `MOD-07` (Pending Approvals & Offline Reconciliation) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager
- **BUSINESS PURPOSE:** Customer App किंवा Registration App मधून आलेल्या शेतकरी नोंदणी आपोआप सक्रिय न करता मानवी तपासणीसाठी यादी दाखवणे.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Approve/reconcile permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD07_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Pending Approvals" उघडा. 2. नाव, मोबाईल, गाव, दूध प्रकार, face score व consent स्थिती पहा.
- **EXPECTED UI:** PENDING यादी दिसते. | **EXPECTED API:** `GET /api/v1/customers/pending` | **EXPECTED DB:** `TENANT: customer_registration_records` | **DOWNSTREAM:** DA-APPROVAL-002..004 साठी बेस.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-APPROVAL-002` — Review Registration Dossier Modal (`DA-APPROVAL-002`)
- **MODULE:** `MOD-07` (Pending Approvals & Offline Reconciliation) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin / Manager
- **BUSINESS PURPOSE:** Approve/Reject करण्यापूर्वी उमेदवाराची profile, YuNet/SFace गुणवत्ता, consent timestamp व बँक खाते तपासण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Pending row उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD07_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वरील "Review" क्लिक करा. 2. Profile, Biometric व Bank boxes वाचा.
- **EXPECTED UI:** Detail modal उघडते. | **EXPECTED API:** `Uses row data` | **EXPECTED DB:** `TENANT: customer_registration_records` | **DOWNSTREAM:** Modal मधूनच Approve किंवा Reject करता येते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-APPROVAL-003` — Approve Farmer Registration (`DA-APPROVAL-003`)
- **MODULE:** `MOD-07` (Pending Approvals & Offline Reconciliation) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager
- **BUSINESS PURPOSE:** शेतकऱ्याला अधिकृत Farmer Code देऊन दूध संकलन, ledger आणि Customer App पूर्ण प्रवेश देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** PENDING registration request. | **SYNTHETIC DATA:** `DFARM_QA_MOD07_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Approve" क्लिक करा. 2. ConfirmationModal मध्ये "Confirm & Activate Customer" दाबा.
- **EXPECTED UI:** अधिकृत Customer Code मिळतो; pending badge कमी होतो; directory व dashboard summary refresh होते. | **EXPECTED API:** `POST /api/v1/customers/:requestId/approve` | **EXPECTED DB:** `TENANT: customers, customer_registration_records, face_enrollments, customer_ledger_accounts, audit_logs; CENTRAL: customer_dairy_memberships` | **DOWNSTREAM:** Collection Kiosk, Farmer Directory, Dashboard participation व Farmer App (`isApprovedFarmer`) तात्काळ सक्रिय होतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-APPROVAL-004` — Reject Farmer Registration (Mandatory Reason) (`DA-APPROVAL-004`)
- **MODULE:** `MOD-07` (Pending Approvals & Offline Reconciliation) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager
- **BUSINESS PURPOSE:** अयोग्य/अपूर्ण नोंदण्या स्पष्ट कारणासह नाकारण्यासाठी व audit मध्ये कारण जतन करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** PENDING registration request. | **SYNTHETIC DATA:** `DFARM_QA_MOD07_<RUN_ID>_01`
- **EXACT STEPS:** 1. Review modal मधून "Reject Request" क्लिक करा. 2. कारण भरून "Confirm Rejection" दाबा.
- **EXPECTED UI:** Request REJECTED होते व pending यादीतून जाते. | **EXPECTED API:** `POST /api/v1/customers/:requestId/reject` | **EXPECTED DB:** `TENANT: customer_registration_records, audit_logs; CENTRAL: customer_dairy_memberships` | **DOWNSTREAM:** शेतकऱ्याला login/access block (CUSTOMER_MEMBERSHIP_BLOCKED) होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-APPROVAL-005` — Resolve Offline Provisional Identity Conflict (`DA-APPROVAL-005`)
- **MODULE:** `MOD-07` (Pending Approvals & Offline Reconciliation) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Registration Officer
- **BUSINESS PURPOSE:** Offline kiosk मध्ये तात्पुरता नोंदवलेला शेतकरी आधीच्या नोंदणीकृत शेतकऱ्याशी conflict झाल्यास त्याचे योग्य canonical mapping करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान 1 provisional conflict अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD07_<RUN_ID>_01`
- **EXACT STEPS:** 1. पिवळ्या Conflict card मधील "Resolve Conflict" दाबा. 2. Canonical farmer निवडा. 3. "Confirm Canonical Mapping" दाबा.
- **EXPECTED UI:** Conflict यादीतून नाहीसे होते. | **EXPECTED API:** `GET /customers/reconciliations/conflicts, POST /customers/reconciliations/:id/resolve` | **EXPECTED DB:** `TENANT: customer_offline_reconciliations, customers, milk_collections` | **DOWNSTREAM:** त्या provisional UUID वर अवलंबून असलेले offline milk intakes योग्य शेतकऱ्याला जोडले जातात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BUYER-001` — List, Search & Filter Milk Buyers (`DA-BUYER-001`)
- **MODULE:** `MOD-08` (Milk Buyer Management) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** ताजे दूध आणि उपलब्ध उत्पादने विकत घेणाऱ्या ग्राहकांची (MILK_BUYER) यादी `hasOwnShop` काहीही असो तरी स्वतंत्रपणे पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** customers:buyer_read किंवा manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD08_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Buyer Management" उघडा. 2. Search/Status filter वापरा. 3. "Refresh" क्लिक करा.
- **EXPECTED UI:** Masked mobile सह Buyer table दिसते. | **EXPECTED API:** `GET /api/v1/customers/buyers?search=&status=` | **EXPECTED DB:** `CENTRAL: customer_buyer_memberships, global_customer_identities` | **DOWNSTREAM:** None (Read-only).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BUYER-002` — Register New Milk Buyer (+ Add Buyer) (`DA-BUYER-002`)
- **MODULE:** `MOD-08` (Milk Buyer Management) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** फक्त नाव आणि 10-digit मोबाईल नंबर वापरून या Dairy साठी नवीन Milk Buyer नोंदवण्यासाठी (विद्यमान Farmer/Staff खाते बदलत नाही!).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active Dairy + customers:buyer_manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD08_<RUN_ID>_01`
- **EXACT STEPS:** 1. "+ Add Buyer" दाबा. 2. Full Name व Mobile भरा. 3. "Register Milk Buyer" क्लिक करा.
- **EXPECTED UI:** नवीन buyer (201) किंवा आधीचा असल्यास idempotent duplicate सूचना (200 warning). | **EXPECTED API:** `POST /api/v1/customers/buyers` | **EXPECTED DB:** `CENTRAL: global_customer_identities, customer_buyer_memberships, customer_buyer_membership_audit_events` | **DOWNSTREAM:** हा buyer आता DFarm Customer Mobile App मध्ये Mobile + OTP ने MILK_BUYER म्हणून login करून ताजे दूध (+shop चालू असल्यास इतर उत्पादने) खरेदी करू शकतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BUYER-003` — View Buyer Detail & Audit History Modal (`DA-BUYER-003`)
- **MODULE:** `MOD-08` (Milk Buyer Management) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** Buyer ची OTP verification स्थिती व status बदलांचा संपूर्ण audit इतिहास पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Buyer अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD08_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वरील "View" क्लिक करा. 2. Details व Audit History वाचा.
- **EXPECTED UI:** Detail modal उघडते. | **EXPECTED API:** `GET /api/v1/customers/buyers/:buyerMembershipId` | **EXPECTED DB:** `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events` | **DOWNSTREAM:** Read-only.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BUYER-004` — Suspend Milk Buyer (`DA-BUYER-004`)
- **MODULE:** `MOD-08` (Milk Buyer Management) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** कोणत्याही तक्रार किंवा review साठी Buyer ची MILK_BUYER सेवा तात्पुरती बंद करण्यासाठी (Farmer/Staff access सुरक्षित ठेवून).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Buyer ACTIVE असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD08_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Suspend" क्लिक करा. 2. ऐच्छिक कारण भरा. 3. "Confirm Suspend" दाबा.
- **EXPECTED UI:** Status SUSPENDED होते व BUYER_SUSPENDED audit नोंद होते. | **EXPECTED API:** `POST /api/v1/customers/buyers/:id/suspend` | **EXPECTED DB:** `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events` | **DOWNSTREAM:** Buyer चा सक्रिय mobile session verifyBuyer मधून reject होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BUYER-005` — Reactivate Milk Buyer (`DA-BUYER-005`)
- **MODULE:** `MOD-08` (Milk Buyer Management) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** Suspend किंवा Revoke केलेल्या Buyer ला पुन्हा या Dairy मधून खरेदी करण्याची परवानगी देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Buyer SUSPENDED किंवा REVOKED असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD08_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Reactivate" क्लिक करा. 2. "Confirm Reactivate" दाबा.
- **EXPECTED UI:** Status परत ACTIVE व BUYER_REACTIVATED audit event. | **EXPECTED API:** `POST /api/v1/customers/buyers/:id/reactivate` | **EXPECTED DB:** `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events` | **DOWNSTREAM:** Buyer पुन्हा Customer App मध्ये MILK_BUYER म्हणून login करू शकतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BIO-001` — List Face Biometric Enrollments (`DA-BIO-001`)
- **MODULE:** `MOD-09` (Face Biometrics Lifecycle) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Owner, Manager, Registration Officer, Operator
- **BUSINESS PURPOSE:** शेतकऱ्यांच्या YuNet/SFace face templates ची गुणवत्ता, model version, consent आणि lifecycle स्थिती तपासण्यासाठी (raw photo leak न करता).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD09_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Face Biometrics" उघडा. 2. Quality score (<85% warning) व consent तपासा.
- **EXPECTED UI:** Enrolled templates यादी दिसते. | **EXPECTED API:** `GET /api/v1/identity/face/enrollments` | **EXPECTED DB:** `TENANT: face_enrollments, face_model_versions` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BIO-002` — View Biometric Audit History Modal (`DA-BIO-002`)
- **MODULE:** `MOD-09` (Face Biometrics Lifecycle) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff
- **BUSINESS PURPOSE:** Template कधी enroll/re-enroll/revoke झाला याचा इतिहास पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Record उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD09_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "History" क्लिक करा.
- **EXPECTED UI:** Audit timeline modal उघडते. | **EXPECTED API:** `Uses embedded auditLogs` | **EXPECTED DB:** `TENANT: face_enrollments / audit_logs` | **DOWNSTREAM:** Read-only.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BIO-003` — Request Face Re-Enrollment (`DA-BIO-003`)
- **MODULE:** `MOD-09` (Face Biometrics Lifecycle) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Owner, Manager, Registration Officer
- **BUSINESS PURPOSE:** कमी गुणवत्ता किंवा lighting मुळे kiosk वर ओळख अयशस्वी होत असल्यास शेतकऱ्याला पुन्हा face scan करण्याची विनंती पाठवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Template status === APPROVED. | **SYNTHETIC DATA:** `DFARM_QA_MOD09_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Re-Enroll" क्लिक करा. 2. कारण भरून "Dispatch Re-Enrollment Request" दाबा.
- **EXPECTED UI:** Notification/re-enrollment job तयार होते. | **EXPECTED API:** `POST /api/v1/identity/face/enrollments/:id/re-enroll` | **EXPECTED DB:** `TENANT: face_re_enrollment_jobs, face_enrollments, customer_notifications` | **DOWNSTREAM:** Farmer Mobile App ला update-face prompt मिळतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BIO-004` — Revoke Biometric Template (`DA-BIO-004`)
- **MODULE:** `MOD-09` (Face Biometrics Lifecycle) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Owner, Manager
- **BUSINESS PURPOSE:** तक्रार, identity विवाद किंवा template सुरक्षेच्या कारणावरून face template त्वरित रद्द करून सर्व kiosks मधून काढून टाकण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Template status === APPROVED. | **SYNTHETIC DATA:** `DFARM_QA_MOD09_<RUN_ID>_01`
- **EXACT STEPS:** 1. Ban icon क्लिक करा. 2. कारण भरा. 3. "Confirm Revocation" दाबा.
- **EXPECTED UI:** Status REVOKED होतो. | **EXPECTED API:** `POST /api/v1/identity/face/enrollments/:id/revoke` | **EXPECTED DB:** `TENANT: face_enrollments, biometric_retention_records, audit_logs` | **DOWNSTREAM:** Kiosk वर face scan चालणार नाही; शेतकऱ्याला RFID वापरावे लागेल.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RFID-001` — View Farmer Intake RFID Cards Tab (`DA-RFID-001`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Admin, Manager, Supervisor, Operator, Registration Officer
- **BUSINESS PURPOSE:** शेतकऱ्यांना दिलेली सर्व दूध संकलन RFID smart cards व शेवटचा scan वेळ पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** rfid:manage किंवा rfid:manage_dairy_debit_cards. | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "RFID Card Registry" उघडा. 2. Farmer Intake RFID Cards tab पहा.
- **EXPECTED UI:** Cards list लोड होते. | **EXPECTED API:** `GET /api/v1/rfid` | **EXPECTED DB:** `TENANT: rfid_cards, rfid_card_assignments, customers` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RFID-002` — Assign Farmer Intake RFID Card (`DA-RFID-002`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Owner, Admin, Manager, Operator (intended)
- **BUSINESS PURPOSE:** नवीन RFID card UID एका शेतकऱ्याशी जोडण्यासाठी (दूध संकलन ओळखीसाठी).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** CRITICAL BUG: `RfidManagement.tsx:24` checks `hasPermission('MANAGE_RFID')`, जे `packages/shared-types/src/permissions.ts` व `PermissionService.ts` मध्ये अस्तित्वातच नाही व `rfid:manage` ला aliased ही नाही! | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** 1. सध्या "Assign Farmer Card" button सर्वच roles (PRIMARY_DAIRY_ADMIN सह!) साठी लपलेले राहते! 2. Fix झाल्यावर Modal उघडून UID आणि Farmer निवडावा लागेल.
- **EXPECTED UI:** सध्या UI वरून वापरता येत नाही. | **EXPECTED API:** `POST /api/v1/rfid/assign` | **EXPECTED DB:** `TENANT: rfid_cards, rfid_card_assignments, rfid_card_audit_logs` | **DOWNSTREAM:** Backend API कार्यरत आहे (`POST /rfid/assign`), पण UI bug मुळे blocked.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-001 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-RFID-003` — Unassign Farmer RFID Card (`DA-RFID-003`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Admin / Operator (intended)
- **BUSINESS PURPOSE:** शेतकऱ्याकडील RFID card काढून दुसऱ्यासाठी मोकळे करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Same `MANAGE_RFID` bug as DA-RFID-002. | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** Bug मुळे "Unassign" button लपलेले असते.
- **EXPECTED UI:** UI मधून inaccessible. | **EXPECTED API:** `POST /api/v1/rfid/unassign` | **EXPECTED DB:** `TENANT: rfid_cards, rfid_card_assignments, rfid_card_audit_logs` | **DOWNSTREAM:** Backend API ready आहे.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-001 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-RFID-004` — Mark Farmer RFID Card Lost (`DA-RFID-004`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Admin / Operator (intended)
- **BUSINESS PURPOSE:** हरवलेले किंवा खराब झालेले RFID card त्वरित LOST करून kiosk वर गैरवापर रोखण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Same `MANAGE_RFID` bug as DA-RFID-002. | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** Bug मुळे "Mark Lost" button लपलेले असते.
- **EXPECTED UI:** UI मधून inaccessible. | **EXPECTED API:** `POST /api/v1/rfid/mark-lost` | **EXPECTED DB:** `TENANT: rfid_cards, rfid_card_audit_logs` | **DOWNSTREAM:** Kiosk block होण्यासाठी critical security action पण UI bug मुळे बंद.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-001 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-RFID-005` — View & Issue Dairy Milk Debit RFID Cards (`DA-RFID-005`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Admin / Owner (intended)
- **BUSINESS PURPOSE:** दूध विक्रीसाठी खास `DAIRY_MILK_DEBIT` RFID कार्डे जारी करून center scope, daily liter cap व linked customer debit सेट करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Tab उघडणे व यादी पाहणे चालते; पण "Issue Dairy Debit Card" button `canManageRfid` (`MANAGE_RFID`) मुळे लपलेले! | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Dairy Milk Debit RFID Cards" tab उघडा. 2. यादी दिसते; Issue button bug मुळे लपलेले.
- **EXPECTED UI:** Read-only list दिसते. | **EXPECTED API:** `GET /api/v1/rfid/dairy-debit, POST /api/v1/rfid/dairy-debit` | **EXPECTED DB:** `TENANT: rfid_cards, rfid_card_audit_logs` | **DOWNSTREAM:** Collection kiosk मध्ये या कार्डाने दूध विक्री (debit) नोंद होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-001 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-RFID-006` — Revoke / Reactivate Dairy Debit RFID Card (`DA-RFID-006`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Owner, Admin, Center Manager
- **BUSINESS PURPOSE:** विशेष Dairy Milk Debit कार्ड तात्पुरते बंद किंवा पुन्हा सुरू करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Debit card अस्तित्वात असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** 1. DEBIT tab मधील Revoke/Reactivate दाबा. 2. कारण भरा व confirm करा.
- **EXPECTED UI:** Card status अद्ययावत होते. | **EXPECTED API:** `PATCH/POST /api/v1/rfid/dairy-debit/:cardId/status` | **EXPECTED DB:** `TENANT: rfid_cards, rfid_card_audit_logs` | **DOWNSTREAM:** Revoked कार्डने kiosk वर दूध विक्री होत नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RFID-007` — RFID Audit Trail Tab (`DA-RFID-007`)
- **MODULE:** `MOD-10` (RFID Card Registry & Dairy Debit Cards) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Admin, Manager
- **BUSINESS PURPOSE:** सर्व RFID card assign/unassign/lost/debit बदल कोणी व का केले हे तपासण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized. | **SYNTHETIC DATA:** `DFARM_QA_MOD10_<RUN_ID>_01`
- **EXACT STEPS:** 1. "RFID Audit Trail" tab क्लिक करा.
- **EXPECTED UI:** Immutable audit table दिसते. | **EXPECTED API:** `GET /api/v1/rfid/audit` | **EXPECTED DB:** `TENANT: rfid_card_audit_logs` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LIVECOL-001` — Quick Farmer Search & RFID Auto-Select (`DA-LIVECOL-001`)
- **MODULE:** `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Operator, Supervisor, Admin, Owner
- **BUSINESS PURPOSE:** Counter वर कोड, नाव, मोबाईल किंवा RFID UID टाकून शेतकरी झटपट निवडण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + collections:intake. | **SYNTHETIC DATA:** `DFARM_QA_MOD11_<RUN_ID>_01`
- **EXACT STEPS:** 1. Search मध्ये F-101/नाव/RFID टाका. 2. Exact RFID match असल्यास dropdown आपोआप निवडले जाते व method RFID_TAG होते.
- **EXPECTED UI:** customerId सेट होते. | **EXPECTED API:** `GET /api/v1/customers` | **EXPECTED DB:** `TENANT: customers, rfid_cards` | **DOWNSTREAM:** Collection save करण्यासाठी आवश्यक.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-020 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-LIVECOL-002` — Live Server Rate Preview (`DA-LIVECOL-002`)
- **MODULE:** `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Operator, Admin
- **BUSINESS PURPOSE:** नोंद सेव्ह करण्यापूर्वी active rate chart नुसार ₹/L दर व एकूण देय रक्कम server कडून अचूक मोजून दाखवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + qty > 0 + fat 1.0–15.0 + active rate chart. | **SYNTHETIC DATA:** `DFARM_QA_MOD11_<RUN_ID>_01`
- **EXACT STEPS:** 1. Cow/Buffalo निवडा. 2. Qty व FAT (+SNF/CLR) भरा. 3. 300ms debounce नंतर server preview दिसते.
- **EXPECTED UI:** ₹/L दर व Payable रक्कम व axesMode दिसतो. | **EXPECTED API:** `POST /api/v1/rate-charts/preview` | **EXPECTED DB:** `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | **DOWNSTREAM:** Save करताना backend पुन्हा स्वतः rate मोजते (client trust नाही).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LIVECOL-003` — Submit Milk Collection & Post to Ledger (`DA-LIVECOL-003`)
- **MODULE:** `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Operator, Supervisor, Center Manager, Admin, Owner
- **BUSINESS PURPOSE:** शेतकऱ्याचे दूध थेट web counter वरून idempotency की सह नोंदवून त्यांच्या खात्यात (ledger) तात्काळ credit जमा करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + active farmer + active rate chart + compatible measurement config. | **SYNTHETIC DATA:** `DFARM_QA_MOD11_<RUN_ID>_01`
- **EXACT STEPS:** 1. Form भरा. 2. "Save Milk Collection & Post to Ledger" क्लिक करा. 3. Backend atomic transaction मध्ये rate मोजून milk_collections + ledger credit नोंदवते.
- **EXPECTED UI:** Receipt क्रमांक व नवीन ledger balance alert मध्ये दिसतो; form साफ होते. | **EXPECTED API:** `POST /api/v1/collections/intake` | **EXPECTED DB:** `TENANT: milk_collections, collection_weight_readings, collection_quality_readings, ledger_transactions, ledger_entries, customer_ledger_accounts, dashboard_events_outbox` | **DOWNSTREAM:** Milk Collection Register, Farmer Portal, Dashboard SSE feed, Reports, Billing व Milk Tank receipt यांवर परिणाम होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-028 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-LIVECOL-004` — ESP32 BLE GATT Gateway Pairing & Raw Frame Parser (`DA-LIVECOL-004`)
- **MODULE:** `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Operator / Admin (Chrome Android/Desktop)
- **BUSINESS PURPOSE:** EKOMILK Ultra किंवा MILKANA KAM98-2A मशीनमधून MAX3232 + ESP32 BLE द्वारे आलेले ASCII/Hex reading आपोआप FAT/SNF/CLR मध्ये भरण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Web Bluetooth support असलेला Chrome browser + ESP32 BLE device. | **SYNTHETIC DATA:** `DFARM_QA_MOD11_<RUN_ID>_01`
- **EXACT STEPS:** 1. "AMCU / BLE Diagnostics" tab उघडा. 2. "Pair ESP32 BLE Gateway" किंवा manual sample frame देऊन "Capture & Parse Frame" क्लिक करा.
- **EXPECTED UI:** Decoded FAT/SNF/CLR आपोआप Collection form मध्ये भरले जाते व Hex raw buffer मध्ये दिसते. | **EXPECTED API:** `Web Bluetooth API (Nordic UART 6e400001...)` | **EXPECTED DB:** `In-memory React state only (last 25 frames)` | **DOWNSTREAM:** Save करताना `rawAnalyzerFrame` व `fatSource: MACHINE` provenance पाठवले जाते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LIVECOL-005` — Digital Scale Stability & Tare Guard Test (`DA-LIVECOL-005`)
- **MODULE:** `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Operator / Admin
- **BUSINESS PURPOSE:** वजनकाट्याचे unstable किंवा tare-adjusted reading तपासून फक्त स्थिर net weight स्वीकारण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** None. | **SYNTHETIC DATA:** `DFARM_QA_MOD11_<RUN_ID>_01`
- **EXACT STEPS:** 1. Tare आणि sample frame भरा. 2. "Validate & Apply Scale Frame" क्लिक करा.
- **EXPECTED UI:** Valid असल्यास Counter मधील weight field भरले जाते. | **EXPECTED API:** `Client-side shared parser parseScaleFrameWithGuards` | **EXPECTED DB:** `In-memory buffer` | **DOWNSTREAM:** Provenance `weightSource: MACHINE` सेट होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LIVECOL-006` — Calibration Policy & App Software Offsets (`DA-LIVECOL-006`)
- **MODULE:** `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Admin / Operator
- **BUSINESS PURPOSE:** मशीनच्या EEPROM ला धक्का न लावता App स्तरावर FAT/SNF तात्पुरते offset लावण्यासाठी आणि unverified hardware calibration protocols ब्लॉक ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** None. | **SYNTHETIC DATA:** `DFARM_QA_MOD11_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Calibration Policy" tab उघडा. 2. Capability status व blocker reasons वाचा. 3. App Software Offset सेट करा.
- **EXPECTED UI:** Counter form मध्ये warning banner दिसते. | **EXPECTED API:** `Client-side state (applied at DA-LIVECOL-003 submit)` | **EXPECTED DB:** `None (Session memory only — NOT persisted!)` | **DOWNSTREAM:** Collection save करताना offset लागू होते (पण Rate Preview मध्ये होत नाही — BUG/GAP!).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-014 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-SESSION-001` — List Shift Collection Sessions (`DA-SESSION-001`)
- **MODULE:** `MOD-12` (Collection Sessions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor, Operator
- **BUSINESS PURPOSE:** सर्व सकाळ व संध्याकाळ shift sessions ची नोंद, एकूण लिटर, रक्कम व LIVE/CLOSED स्थिती पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD12_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Collection Sessions" उघडा.
- **EXPECTED UI:** Sessions table लोड होते. | **EXPECTED API:** `GET /api/v1/collections/sessions` | **EXPECTED DB:** `TENANT: collection_sessions / kiosk_shift_sessions, devices` | **DOWNSTREAM:** Reconcile किंवा Close actions.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SESSION-002` — Reconcile Session Detail Modal (`DA-SESSION-002`)
- **MODULE:** `MOD-12` (Collection Sessions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Supervisor
- **BUSINESS PURPOSE:** एका shift मधील एकूण लिटर, रक्कम, avg FAT/SNF, operator, device व cloud sync status पडताळण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Session row उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD12_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Reconcile" दाबा.
- **EXPECTED UI:** Modal मध्ये तपशील दिसतात. | **EXPECTED API:** `Uses loaded row` | **EXPECTED DB:** `TENANT: collection_sessions` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SESSION-003` — Close Open Collection Session (`DA-SESSION-003`)
- **MODULE:** `MOD-12` (Collection Sessions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Operator
- **BUSINESS PURPOSE:** चालू shift चे totals final करून ते shift lock करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Session status === OPEN. | **SYNTHETIC DATA:** `DFARM_QA_MOD12_<RUN_ID>_01`
- **EXACT STEPS:** 1. OPEN row वरील "Close" दाबा. 2. "Finalize & Close Shift" confirm करा.
- **EXPECTED UI:** Status CLOSED होते व Dashboard summary invalidate होते. | **EXPECTED API:** `POST /api/v1/collections/sessions/:id/close` | **EXPECTED DB:** `TENANT: collection_sessions / kiosk_shift_sessions, dashboard_events_outbox` | **DOWNSTREAM:** Kiosk ला त्या shift वर नवीन intake थांबते व SSE SESSION_CLOSED event जाते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SESSION-004` — Manual Open Collection Session (Not in Web Admin) (`DA-SESSION-004`)
- **MODULE:** `MOD-12` (Collection Sessions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Dairy Admin / Operator
- **BUSINESS PURPOSE:** Web Dairy Admin मधून स्वतः नवीन morning/evening session उघडण्याची सुविधा नाही (Collection App व ShiftSessionScheduler वर अवलंबून).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** N/A | **SYNTHETIC DATA:** `DFARM_QA_MOD12_<RUN_ID>_01`
- **EXACT STEPS:** N/A
- **EXPECTED UI:** N/A | **EXPECTED API:** `Backend kiosk/scheduler handles session open` | **EXPECTED DB:** `TENANT: kiosk_shift_sessions` | **DOWNSTREAM:** N/A
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-022 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-COLLREG-001` — List, Search & Filter Farmer Milk Intakes (`DA-COLLREG-001`)
- **MODULE:** `MOD-13` (Milk Collection & Dairy Sales Register) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor, Operator, Accountant
- **BUSINESS PURPOSE:** सर्व शेतकरी दूध संकलनाच्या सविस्तर नोंदी (measurement provenance व दर chart version सह) शोधण्यासाठी व तपासण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD13_<RUN_ID>_01`
- **EXACT STEPS:** 1. Register उघडा. 2. Farmer Procurement tab मध्ये search/filter वापरा.
- **EXPECTED UI:** Filtered transactions यादी दिसते. | **EXPECTED API:** `GET /api/v1/collections/transactions` | **EXPECTED DB:** `TENANT: milk_collections, customers` | **DOWNSTREAM:** Receipt व Adjust actions.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-COLLREG-002` — View Intake Receipt Modal (Provenance & Timestamps) (`DA-COLLREG-002`)
- **MODULE:** `MOD-13` (Milk Collection & Dairy Sales Register) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Supervisor, Accountant
- **BUSINESS PURPOSE:** एखाद्या नोंदीची संपूर्ण तांत्रिक माहिती (deviceCapturedAt vs serverReceivedAt, manual override, adjustment diff) पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Transaction उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD13_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Receipt" दाबा.
- **EXPECTED UI:** Receipt modal उघडते. | **EXPECTED API:** `Uses loaded row` | **EXPECTED DB:** `TENANT: milk_collections, collection_adjustments` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-COLLREG-003` — Non-Destructive Collection Weight Adjustment (`DA-COLLREG-003`)
- **MODULE:** `MOD-13` (Milk Collection & Dairy Sales Register) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager, Supervisor (collections:adjust)
- **BUSINESS PURPOSE:** मूळ नोंद नष्ट न करता वजन दुरुस्त करणे आणि आपोआप शेतकऱ्याच्या लेजरमध्ये adjusting credit/debit पोस्ट करणे.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active transaction. | **SYNTHETIC DATA:** `DFARM_QA_MOD13_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Adjust" दाबा. 2. Corrected weight व कारण भरा. 3. "Apply Audited Correction" दाबा.
- **EXPECTED UI:** Audited diff जतन होतो; transactions, ledger व dashboard invalidate होतात. | **EXPECTED API:** `POST /api/v1/collections/transactions/:id/adjust` | **EXPECTED DB:** `TENANT: milk_collections, collection_adjustments, ledger_transactions, ledger_entries, audit_logs` | **DOWNSTREAM:** Customer Ledger balance, Billing totals व Reports यावर तात्काळ परिणाम.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-COLLREG-004` — View Dairy Sales / RFID Debit Tab (`DA-COLLREG-004`)
- **MODULE:** `MOD-13` (Milk Collection & Dairy Sales Register) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** Special Dairy Debit RFID कार्डाद्वारे झालेल्या दूध विक्रीची नोंद शेतकरी संकलनापासून पूर्णपणे वेगळी पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active session. | **SYNTHETIC DATA:** `DFARM_QA_MOD13_<RUN_ID>_01`
- **EXACT STEPS:** 1. Tab बदलून Dairy Sales यादी पहा.
- **EXPECTED UI:** RFID debit विक्रीची यादी दिसते. | **EXPECTED API:** `GET /api/v1/sales` | **EXPECTED DB:** `TENANT: dairy_milk_sales, dairy_sales_ledger_entries` | **DOWNSTREAM:** None (Read-only).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-QUAL-001` — Fat/SNF Line Chart & Sensor Readings Table (`DA-QUAL-001`)
- **MODULE:** `MOD-14` (Quality Analytics (HIDDEN ROUTE)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Supervisor (via direct URL only)
- **BUSINESS PURPOSE:** Lactometer व ultrasonic analyzer कडून आलेल्या Fat/SNF/CLR आणि adulteration sensor चा trend पाहण्यासाठी; पण याचे link Sidebar मध्ये नसल्याने ते सामान्य वापरकर्त्यांसाठी लपलेले आहे.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Direct navigation to `/quality/analytics`. | **SYNTHETIC DATA:** `DFARM_QA_MOD14_<RUN_ID>_01`
- **EXACT STEPS:** 1. Address bar मध्ये `/quality/analytics` टाका. 2. Line chart व readings table पहा. 3. Category filter वापरा.
- **EXPECTED UI:** Real quality readings व LineChart दिसतो. | **EXPECTED API:** `GET /api/v1/collections/quality/readings` | **EXPECTED DB:** `TENANT: collection_quality_readings, milk_collections` | **DOWNSTREAM:** None (Read-only).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-008 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-RATE-001` — List Existing Rate Charts & Active Cow/Buffalo Overview (`DA-RATE-001`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व Staff (view), Maker/Checker/Publisher (actions)
- **BUSINESS PURPOSE:** Cow व Buffalo साठी सध्या कोणता दर तक्ता (axesMode: FAT_ONLY / FAT_SNF / FAT_SNF_DEGREE) ACTIVE, DRAFT, SUBMITTED किंवा APPROVED आहे हे पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** VIEW_RATE_CHARTS permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Milk Rate Charts" उघडा. 2. Mode A "Existing Rate Charts" मध्ये active Cow/Buffalo cards आणि यादी पहा.
- **EXPECTED UI:** Active, draft, submitted व archived charts दिसतात. | **EXPECTED API:** `GET /api/v1/rate-charts, GET /api/v1/staff/centers, GET /api/v1/dairies/:id/measurement-config` | **EXPECTED DB:** `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | **DOWNSTREAM:** Measurement config शी mismatch असल्यास Quick-Fix banner दिसते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-029 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-RATE-002` — Inspect Persisted Rate Matrix Modal (`DA-RATE-002`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Viewers / Checkers / Publishers
- **BUSINESS PURPOSE:** Save झालेल्या rate chart चे प्रत्येक FAT/SNF/CLR cell मधले अचूक ₹/L दर पडताळण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Rate chart अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Card किंवा row वरून Inspect modal उघडा.
- **EXPECTED UI:** Matrix grid लोड होते. | **EXPECTED API:** `GET /api/v1/rate-charts/:versionId/cells` | **EXPECTED DB:** `TENANT: rate_chart_cells` | **DOWNSTREAM:** Read-only.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RATE-003` — Create / Edit Draft Rate Chart (Manual Grid or Formula) (`DA-RATE-003`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker (Admin, Owner, Manager, Supervisor)
- **BUSINESS PURPOSE:** नवीन दर तक्ता (Grid किंवा Linear Formula) DRAFT म्हणून तयार करून submit करण्याआधी तपासण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** CREATE_RATE_CHART / EDIT_RATE_CHART permission; compatible axes. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Mode B "Manual Matrix" किंवा row वरील "Edit Draft" उघडा. 2. Axis आणि प्रकार निवडा. 3. "Pre-fill Grid" किंवा manual values भरा. 4. Save Draft.
- **EXPECTED UI:** DRAFT version जतन होते. | **EXPECTED API:** `POST /api/v1/rate-charts/draft, PUT /api/v1/rate-charts/:versionId/draft` | **EXPECTED DB:** `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | **DOWNSTREAM:** Collection ला लगेच लागू होत नाही (Submit->Approve->Publish आवश्यक).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RATE-004` — Vision OCR Rate Chart Upload, Crop & Extract (Async Job) (`DA-RATE-004`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker (Admin, Owner, Manager)
- **BUSINESS PURPOSE:** छापील दर पत्रकाचा फोटो किंवा PDF अपलोड करून AI Vision OCR ने FAT/SNF/CLR matrix आपोआप काढून human review नंतर draft बनवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Backend VISION_OCR_* env configured (Gemini / OpenAI-compatible provider). | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Mode C "Vision OCR Import" उघडा. 2. File निवडा (garaj aslyas crop करा). 3. Extraction सुरू करा; progress/cancel उपलब्ध. 4. Extracted 2D Matrix/Flagged list तपासून confirm करा व draft सेव्ह करा.
- **EXPECTED UI:** Async OCR job तयार होऊन cells review screen येते. | **EXPECTED API:** `POST /api/v1/rate-charts/ocr-jobs, GET /ocr-jobs/:id, POST /ocr-jobs/:id/cancel` | **EXPECTED DB:** `TENANT: rate_chart_ocr_jobs` | **DOWNSTREAM:** Confirm नंतर Draft तयार होतो (थेट publish होत नाही!).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-025 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-RATE-005` — Automatic Rate Chart Builder (Presets) (`DA-RATE-005`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker
- **BUSINESS PURPOSE:** Cow / Buffalo preset वापरून base rate, step increments व bounds ने शेकडो matrix cells काही सेकंदात तयार करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** CREATE_RATE_CHART. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Mode D "Automatic Rate Chart Builder" उघडा. 2. Preset लोड करा. 3. Parameters भरून preview व Draft save करा.
- **EXPECTED UI:** Auto-calculated draft तयार होते. | **EXPECTED API:** `POST /api/v1/rate-charts/draft` | **EXPECTED DB:** `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | **DOWNSTREAM:** Maker-checker workflow द्वारे submit/approve/publish.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RATE-006` — Submit, Approve & Publish Rate Chart (Maker-Checker) (`DA-RATE-006`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker (submit), Checker (approve), Publisher (publish)
- **BUSINESS PURPOSE:** दर बदलासारख्या अत्यंत संवेदनशील आर्थिक क्रियेवर Maker-Checker नियंत्रण ठेवून फक्त मंजूर व सुसंगत दर तक्ताच live करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Draft complete; measurement config शी सुसंगत. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Draft वर "Submit" दाबा -> SUBMITTED. 2. दुसरा Checker "Approve" दाबा -> APPROVED. 3. Publisher "Publish" दाबून confirm करा -> ACTIVE.
- **EXPECTED UI:** पूर्वीचा त्याच scope चा ACTIVE chart archive होतो; नवा ACTIVE होतो. | **EXPECTED API:** `POST /rate-charts/:vId/submit, /approve, /activate` | **EXPECTED DB:** `TENANT: rate_charts, rate_chart_versions, audit_logs` | **DOWNSTREAM:** Collection Kiosk, Live Collection Counter आणि Billing preview ताबडतोब नवीन दर वापरतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RATE-007` — Deactivate Chart & Quick-Fix Mismatch Tools (`DA-RATE-007`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Publisher / Admin / Owner
- **BUSINESS PURPOSE:** जुना किंवा measurement config शी न जुळणारा center override rate chart बंद करण्यासाठी किंवा एका क्लिकवर compatible chart/formula/capture settings दुरुस्त करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Chart mismatch किंवा active chart. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Mismatch banner मधील Quick-Fix button वापरा किंवा row वर Deactivate करा.
- **EXPECTED UI:** Chart deactivated किंवा measurement config enable + chart published. | **EXPECTED API:** `POST /rate-charts/:chartId/deactivate, PUT /dairies/:id/measurement-config` | **EXPECTED DB:** `TENANT: rate_charts, dairy_measurement_configs` | **DOWNSTREAM:** त्या category चे collection पुन्हा सुसंगत होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-RATE-008` — Live Rate Calculator Preview (`DA-RATE-008`)
- **MODULE:** `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff / Admin
- **BUSINESS PURPOSE:** कोणत्याही FAT/SNF/CLR व लिटर साठी active rate chart कोणता दर देतो याची चाचणी करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active rate chart. | **SYNTHETIC DATA:** `DFARM_QA_MOD15_<RUN_ID>_01`
- **EXACT STEPS:** 1. Preview inputs भरा. 2. Server rate calculation तपासा.
- **EXPECTED UI:** ₹/L दर, एकूण रक्कम व matched cell/axes दिसते. | **EXPECTED API:** `POST /api/v1/rate-charts/preview` | **EXPECTED DB:** `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | **DOWNSTREAM:** None (Read-only).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-001` — List Retail Milk Sales & Revenue KPIs (`DA-SALES-001`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor, Operator, Accountant
- **BUSINESS PURPOSE:** किरकोळ दूध विक्रीची बिले, एकूण महसूल व पेमेंट प्रकार पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Milk Sales & Bulk Dispatch" उघडा. 2. 3 KPI cards व Retail POS Sales tab पहा.
- **EXPECTED UI:** Sales यादी दिसते. | **EXPECTED API:** `GET /api/v1/sales/retail, GET /sales/rates` | **EXPECTED DB:** `TENANT: retail_milk_sales, retail_milk_sale_items, retail_milk_sale_payments` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-002` — Record Retail Milk Sale (POS / Credit Ledger) (`DA-SALES-002`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Operator, Supervisor, Manager, Admin, Owner
- **BUSINESS PURPOSE:** काउंटरवरून रोख, ऑनलाईन, बँक किंवा शेतकऱ्याच्या उधारीवर (CREDIT_LEDGER) दूध विक्री नोंदवून tank stock व cash book आपोआप अद्ययावत करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active sales rate (किंवा manual rate). CREDIT_LEDGER साठी farmer निवडावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "New Retail Sale" दाबा. 2. तपशील व mode निवडा (ऐच्छिक Source Tank). 3. "Save Sale" क्लिक करा.
- **EXPECTED UI:** Invoice code (`RMS-...`) तयार होते. | **EXPECTED API:** `POST /api/v1/sales/retail` | **EXPECTED DB:** `TENANT: retail_milk_sales, retail_milk_sale_items, retail_milk_sale_payments, ledger_entries (if CREDIT_LEDGER), dairy_cash_bank_entries, milk_inventory_movements (if sourceTankId)` | **DOWNSTREAM:** Cash/Bank Book, Farmer Ledger (CREDIT_LEDGER), Milk Tank Stock (sourceTankId दिले असल्यास) आणि Reports (P&L) अद्ययावत होतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-003` — Process Retail Milk Return & Refund (`DA-SALES-003`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Owner, Manager, Accountant
- **BUSINESS PURPOSE:** किरकोळ दूध परत आल्यास bill delete न करता refund (Cash किंवा Ledger Credit) व return audit करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Sale status !== RETURNED. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Return" क्लिक करा. 2. Return लिटर व कारण भरा. 3. "Process Return" दाबा.
- **EXPECTED UI:** Sale status RETURNED/adjusted होते. | **EXPECTED API:** `POST /api/v1/sales/retail/:id/return` | **EXPECTED DB:** `TENANT: retail_milk_sale_returns, retail_milk_sales, ledger_entries, dairy_cash_bank_entries` | **DOWNSTREAM:** Farmer ledger credit किंवा Cash Book outflow.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-004` — List & Register Bulk Milk Plant / Union Buyer (`DA-SALES-004`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager
- **BUSINESS PURPOSE:** संकलित दूध ज्या Milk Plant, Union किंवा मोठ्या ग्राहकाला टँकरने पाठवले जाते त्यांची नोंद ठेवण्यासाठी (हे Customer App मधील retail MILK_BUYER पेक्षा पूर्णपणे वेगळे!).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** dispatch:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Add Bulk Buyer" दाबा. 2. नाव/प्रकार/फोन/दर भरा. 3. Save Buyer.
- **EXPECTED UI:** नवा plant/union कार्ड दिसते. | **EXPECTED API:** `GET/POST /api/v1/sales/bulk-buyers` | **EXPECTED DB:** `TENANT: bulk_milk_buyers, bulk_milk_buyer_rate_agreements` | **DOWNSTREAM:** Bulk Dispatch dropdown मध्ये दिसतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-005` — Create Bulk Tanker Dispatch Challan (`DA-SALES-005`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor
- **BUSINESS PURPOSE:** Plant/Union कडे टँकर पाठवताना चालान (Challan), गाडी नंबर, ड्रायव्हर, लिटर व दर नोंदवून tank मधून stock वजा करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान 1 bulk buyer. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "New Tanker Dispatch" दाबा. 2. तपशील भरा. 3. "Issue Challan" क्लिक करा.
- **EXPECTED UI:** Challan क्रमांक तयार होतो (status: DISPATCHED). | **EXPECTED API:** `POST /api/v1/sales/bulk-dispatch` | **EXPECTED DB:** `TENANT: bulk_milk_dispatches, bulk_dispatch_status_history, milk_inventory_movements (optional)` | **DOWNSTREAM:** Milk Tank Inventory (sourceTankId), Bulk Receivable KPI व Print Challan.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-006` — Record Plant Acceptance & Shortage Reconciliation (`DA-SALES-006`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Owner, Manager
- **BUSINESS PURPOSE:** Plant वर पोहोचल्यावर प्रत्यक्षात स्वीकारलेले लिटर, नाकारलेले (sour/rejected) लिटर व quality deduction नोंदवून खरी देय रक्कम काढण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Dispatch status === DISPATCHED. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Accept" क्लिक करा. 2. Qty आणि deduction भरा. 3. "Save Acceptance" दाबा.
- **EXPECTED UI:** Shortage आपोआप मोजले जाते व netReceivable अद्ययावत होते. | **EXPECTED API:** `POST /api/v1/sales/bulk-dispatch/:id/receive` | **EXPECTED DB:** `TENANT: bulk_milk_dispatches, bulk_dispatch_status_history` | **DOWNSTREAM:** P&L आणि Bulk Pending Settlement अद्ययावत.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-007` — Settle Bulk Dispatch Payment (`DA-SALES-007`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** Plant/Union कडून टँकरचे पैसे मिळाल्यावर (आंशिक किंवा पूर्ण) त्याची नोंद करून Cash/Bank Book मध्ये जमा करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** outstandingReceivableAmount > 0. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Settle" क्लिक करा. 2. रक्कम, channel व संदर्भ भरा. 3. "Confirm Receipt" दाबा.
- **EXPECTED UI:** Due कमी होते व SETTLED badge येते. | **EXPECTED API:** `POST /api/v1/sales/bulk-dispatch/:id/settle` | **EXPECTED DB:** `TENANT: bulk_dispatch_settlements, bulk_milk_dispatches, dairy_cash_bank_entries` | **DOWNSTREAM:** Cash & Bank Book मध्ये inflow entry पडते व P&L update होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-008` — Print / Export Dispatch Challan (A4/PDF/Excel) (`DA-SALES-008`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff
- **BUSINESS PURPOSE:** टँकर चालकासाठी आणि प्लांटसाठी अधिकृत छापील चालान व PDF/Excel तयार करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Dispatch उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Challan" क्लिक करा. 2. DocumentPrintModal मधून Print/PDF/Excel घ्या.
- **EXPECTED UI:** Print modal उघडते. | **EXPECTED API:** `GET /api/v1/reports/milk-sales?format=pdf|xlsx` | **EXPECTED DB:** `TENANT: bulk_milk_dispatches` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-009` — Register Milk Tank / VAT & Inspect Balances (`DA-SALES-009`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Inventory Manager
- **BUSINESS PURPOSE:** Chilling Vat/Silo प्रमाणे KG किंवा LITERS स्वतंत्र ठेवून दुधाचा अचूक stock, held stock व WAC खर्च ट्रॅक करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान 1 center. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Tank & Batch Inventory" tab उघडा. 2. "Add Tank" क्लिक करून नोंद करा. 3. Reconciliation badge पहा.
- **EXPECTED UI:** Tank तयार होते व reconciliation badge हिरवा/लाल दिसतो. | **EXPECTED API:** `GET/POST /api/v1/milk-inventory/tanks, GET /reconciliation` | **EXPECTED DB:** `TENANT: milk_tanks, milk_batches, milk_inventory_movements` | **DOWNSTREAM:** Retail Sale आणि Bulk Dispatch मध्ये sourceTank dropdown मध्ये दिसतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-010` — Receive Verified Collections into Tank Batch (`DA-SALES-010`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Operator
- **BUSINESS PURPOSE:** शेतकऱ्यांकडून घेतलेले verified दूध त्या दिवसाच्या shift प्रमाणे traceable batch करून chilling tank मध्ये घेण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Tank तयार असावा + unallocated collections असाव्यात. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Receive Collection" दाबा. 2. Tank, तारीख, शिफ्ट, तापमान निवडा. 3. Confirm.
- **EXPECTED UI:** नवा traceable batch तयार होतो व tank balance वाढतो. | **EXPECTED API:** `POST /api/v1/milk-inventory/tanks/:id/receive` | **EXPECTED DB:** `TENANT: milk_batches, milk_collection_batch_allocations, milk_inventory_movements, milk_tanks` | **DOWNSTREAM:** Milk inventory WAC cost व P&L valuation अद्ययावत होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-011` — Atomic Tank-to-Tank Transfer (`DA-SALES-011`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager
- **BUSINESS PURPOSE:** एका vat/silo मधून दुसऱ्यामध्ये दूध हलवताना दोन्ही बाजूंनी अचूक व atomic stock transfer करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान 2 tanks (same unit). | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Transfer" दाबा. 2. Source, Destination, Qty, Reason भरा. 3. "Transfer Stock".
- **EXPECTED UI:** Source कमी व Destination तेवढ्याच प्रमाणात वाढतो. | **EXPECTED API:** `POST /api/v1/milk-inventory/transfers` | **EXPECTED DB:** `TENANT: milk_tanks, milk_inventory_movements` | **DOWNSTREAM:** Reconciliation balanced राहते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-012` — Wastage, Quality Hold / Release / Reject (`DA-SALES-012`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager
- **BUSINESS PURPOSE:** सांडलेले दूध (wastage), खराब/संशयास्पद दुधाला Quality Hold वर ठेवणे किंवा तपासणीनंतर Release/Reject करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Tank व stock उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Wastage / Hold" दाबा. 2. Action, Qty व Reason भरा. 3. Submit.
- **EXPECTED UI:** Held किंवा usable quantity बदलते. | **EXPECTED API:** `POST /api/v1/milk-inventory/wastage-quality` | **EXPECTED DB:** `TENANT: milk_tanks, milk_batches, milk_inventory_movements` | **DOWNSTREAM:** Hold केलेले दूध dispatch/sale ला वापरता येत नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-013` — Physical Closing Stock Verification (`DA-SALES-013`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager
- **BUSINESS PURPOSE:** दिवसाअखेर प्रत्यक्ष dipstick मोजमाप आणि system book stock मधील फरक (variance) तपासण्यासाठी व नोंदवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Tank उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Physical Verify" दाबा. 2. Dipstick reading भरा. 3. "Record Verification".
- **EXPECTED UI:** Variance alert मध्ये दिसतो व movement जतन होते. | **EXPECTED API:** `POST /api/v1/milk-inventory/verify` | **EXPECTED DB:** `TENANT: milk_tanks, milk_inventory_movements` | **DOWNSTREAM:** Reconciliation अद्ययावत.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SALES-014` — Reverse Tank Movement (Compensating Entry) (`DA-SALES-014`)
- **MODULE:** `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager
- **BUSINESS PURPOSE:** चुकीची tank entry delete न करता विरुद्ध (compensating) entry टाकून stock व audit बरोबर ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Movement आधीच reversed नसावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD16_<RUN_ID>_01`
- **EXACT STEPS:** 1. Immutable Stock Movements मधील "Reverse" दाबा.
- **EXPECTED UI:** Compensating entry पडून मूळ row "Reversed" होते. | **EXPECTED API:** `POST /api/v1/milk-inventory/movements/:id/reverse` | **EXPECTED DB:** `TENANT: milk_inventory_movements, milk_tanks` | **DOWNSTREAM:** Tank balance परत पूर्ववत होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-001` — List, Search, Filter Advances & Summary KPIs (`DA-ADV-001`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor, Accountant
- **BUSINESS PURPOSE:** शेतकऱ्यांनी घेतलेली उचल/कर्जे, मंजुरी बाकी, सक्रिय उचल, एकूण बाकी व वसूल रक्कम पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Advances & Loans" उघडा. 2. KPI cards व filter वापरा.
- **EXPECTED UI:** Filtered advances यादी दिसते. | **EXPECTED API:** `GET /api/v1/ledger/advances, GET /ledger/advances/report` | **EXPECTED DB:** `TENANT: customer_advances, customer_advance_recoveries` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-002` — Create Farmer Advance Request (`DA-ADV-002`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor, Operator
- **BUSINESS PURPOSE:** शेतकऱ्याच्या विनंतीनुसार नवीन उचल (PENDING_APPROVAL) नोंदवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active farmer. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. "New Advance Request" दाबा. 2. तपशील भरा. 3. "Submit Request".
- **EXPECTED UI:** Advance number (`ADV-...`) तयार होतो, status PENDING_APPROVAL. | **EXPECTED API:** `POST /api/v1/ledger/advances/request` | **EXPECTED DB:** `TENANT: customer_advances` | **DOWNSTREAM:** अजून ledger debit होत नाही (Disburse केल्यावर होतो).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-003` — Approve Advance (Maker-Checker / Solo Owner Override) (`DA-ADV-003`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor
- **BUSINESS PURPOSE:** उचल देण्यापूर्वी supervisor/owner ची मंजुरी घेण्यासाठी; एकट्या owner साठी audited override कारणासह.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Status === PENDING_APPROVAL. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Approve" किंवा "Manage" दाबा. 2. स्वतःची request असल्यास Override Reason भरा. 3. "Approve Only" किंवा "Approve & Disburse Cash".
- **EXPECTED UI:** Status APPROVED (किंवा ACTIVE if disbursed). | **EXPECTED API:** `POST /api/v1/ledger/advances/:id/approve` | **EXPECTED DB:** `TENANT: customer_advances, ledger_entries (if disburseImmediately), audit_logs` | **DOWNSTREAM:** Disburse असल्यास ledger debit व Cash Book outflow.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-004` — Reject Advance Request (`DA-ADV-004`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Supervisor
- **BUSINESS PURPOSE:** अयोग्य उचल विनंती कारणासह नाकारण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Status === PENDING_APPROVAL. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Reject" दाबा. 2. Native browser prompt मध्ये कारण भरा.
- **EXPECTED UI:** Status REJECTED. | **EXPECTED API:** `POST /api/v1/ledger/advances/:id/reject` | **EXPECTED DB:** `TENANT: customer_advances, audit_logs` | **DOWNSTREAM:** Ledger वर कोणताही परिणाम नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-005` — Disburse Approved Advance (`DA-ADV-005`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** मंजूर उचल प्रत्यक्ष Cash/Bank/UPI/Cheque ने देऊन शेतकऱ्याच्या लेजरला debit टाकण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Status === APPROVED. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Disburse" दाबा. 2. Channel व reference भरा. 3. "Confirm Disbursement".
- **EXPECTED UI:** Status ACTIVE व principal debit होतो. | **EXPECTED API:** `POST /api/v1/ledger/advances/:id/disburse` | **EXPECTED DB:** `TENANT: customer_advances, ledger_transactions, ledger_entries, dairy_cash_bank_entries` | **DOWNSTREAM:** Farmer Ledger balance कमी होते; Cash & Bank Book outflow; पुढे Bill मधून auto-recovery.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-006` — Record Partial / Full Manual Recovery & View History (`DA-ADV-006`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** बिलातून कपातीव्यतिरिक्त शेतकऱ्याने रोख/ऑनलाईन परतफेड केली असल्यास over-recovery रोखून जमा करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Status === ACTIVE. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Manage" दाबा. 2. Amount व Mode भरा. 3. "Post Recovery Payment". 4. खालील timeline मध्ये इतिहास पहा.
- **EXPECTED UI:** Outstanding कमी होते; 0 झाल्यास FULLY_RECOVERED. | **EXPECTED API:** `POST /api/v1/ledger/advances/:id/recover, GET /ledger/advances/:id` | **EXPECTED DB:** `TENANT: customer_advance_recoveries, customer_advances, ledger_entries, dairy_cash_bank_entries` | **DOWNSTREAM:** Farmer Ledger credit व Cash/Bank Book inflow.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ADV-007` — Print Advance Voucher Statement (PDF/A4) (`DA-ADV-007`)
- **MODULE:** `MOD-17` (Farmer Advances & Loan Recovery) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff
- **BUSINESS PURPOSE:** शेतकऱ्याला सहीसाठी उचल पावती व शिल्लक तपशील छापून देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Advance detail उघडे. | **SYNTHETIC DATA:** `DFARM_QA_MOD17_<RUN_ID>_01`
- **EXACT STEPS:** 1. Manage modal मधून "Print Voucher" दाबा. 2. PDF डाउनलोड किंवा A4 Print.
- **EXPECTED UI:** DocumentPrintModal उघडते. | **EXPECTED API:** `GET /api/v1/reports/farmer-documents?type=ADVANCE_STATEMENT&format=pdf` | **EXPECTED DB:** `TENANT: customer_advances` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BONUS-001` — View Schemes, Allocations, Periods, Failures & Expense Summary (4 Tabs) (`DA-BONUS-001`)
- **MODULE:** `MOD-18` (Annual Bonus & Incentives) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** वार्षिक बोनस, दिवाळी/उत्सव प्रोत्साहन योजना, प्रत्येक शेतकऱ्याचे वाटप, बंद केलेली वर्षे, posting failures व केंद्रवार खर्च पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD18_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Annual Bonus" उघडा. 2. 4 tabs तपासत जा.
- **EXPECTED UI:** Bonus आकडेवारी लोड होते. | **EXPECTED API:** `GET /bonus/periods, /bonus/schemes, /bonus/reports/summary, /bonus/failures, /bonus/schemes/:id` | **EXPECTED DB:** `TENANT: annual_bonus_schemes, annual_bonus_periods, annual_bonus_allocations, annual_bonus_posting_failures` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BONUS-002` — Create, Close & Reopen Bonus Cycle Periods (`DA-BONUS-002`)
- **MODULE:** `MOD-18` (Annual Bonus & Incentives) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager
- **BUSINESS PURPOSE:** आर्थिक वर्ष/सहामाही/तिमाही bonus cycle ठरवून हिशोब पूर्ण झाल्यावर lock करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Bonus permissions. | **SYNTHETIC DATA:** `DFARM_QA_MOD18_<RUN_ID>_01`
- **EXACT STEPS:** 1. "New Cycle" दाबा -> Create Period. 2. Periods tab वरून Close किंवा Reopen (कारणासह).
- **EXPECTED UI:** Period OPEN किंवा CLOSED होतो. | **EXPECTED API:** `POST /bonus/periods, /:id/close, /:id/reopen` | **EXPECTED DB:** `TENANT: annual_bonus_periods, annual_bonus_audit_logs` | **DOWNSTREAM:** CLOSED period मध्ये नवीन schemes/postings नियंत्रित होतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BONUS-003` — Create / Edit Draft Bonus Scheme (3-Step Wizard) (`DA-BONUS-003`)
- **MODULE:** `MOD-18` (Annual Bonus & Incentives) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker (Owner, Admin, Manager, Accountant)
- **BUSINESS PURPOSE:** Fixed, Per-Liter, Quality-Based किंवा Hybrid बोनस नियम आणि पात्रता (किमान लिटर/दिवस/FAT/SNF) 3-step wizard ने तयार करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active bonus cycle किंवा custom dates. | **SYNTHETIC DATA:** `DFARM_QA_MOD18_<RUN_ID>_01`
- **EXACT STEPS:** 1. "New Bonus Scheme" दाबा. 2. 3 steps पूर्ण करा. 3. Save/Create.
- **EXPECTED UI:** Draft scheme तयार होते. | **EXPECTED API:** `POST /bonus/schemes, PUT /bonus/schemes/:id` | **EXPECTED DB:** `TENANT: annual_bonus_schemes, annual_bonus_eligibility_rules` | **DOWNSTREAM:** Recalculate (DA-BONUS-004) साठी तयार.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BONUS-004` — Recalculate Preview & Create New Scheme Version (`DA-BONUS-004`)
- **MODULE:** `MOD-18` (Annual Bonus & Incentives) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker
- **BUSINESS PURPOSE:** Verified दूध संकलनावरून प्रत्येक शेतकऱ्याचा बोनस snapshot सह मोजण्यासाठी किंवा बदल करायचा असल्यास नवीन version तयार करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Scheme DRAFT/CALCULATED. | **SYNTHETIC DATA:** `DFARM_QA_MOD18_<RUN_ID>_01`
- **EXACT STEPS:** 1. Scheme उघडून Recalculate क्लिक करा. 2. प्रत्येक शेतकऱ्याचे वाटप तपासा.
- **EXPECTED UI:** Allocations व reproducible snapshots तयार होतात. | **EXPECTED API:** `POST /bonus/schemes/:id/recalculate, POST /bonus/schemes/:id/version` | **EXPECTED DB:** `TENANT: annual_bonus_allocations, annual_bonus_calculation_snapshots, annual_bonus_schemes` | **DOWNSTREAM:** Ledger वर अजून credit होत नाही.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BONUS-005` — Verify Allocation Snapshot, Adjust & Reverse Single Allocation (`DA-BONUS-005`)
- **MODULE:** `MOD-18` (Annual Bonus & Incentives) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Owner, Manager, Accountant
- **BUSINESS PURPOSE:** एखाद्या शेतकऱ्याच्या बोनसची अचूक गणना पुन्हा सिद्ध करण्यासाठी (audit), मॅन्युअल adjustment किंवा चुकीचे posting reverse करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Allocation अस्तित्वात असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD18_<RUN_ID>_01`
- **EXACT STEPS:** 1. Allocation row वर "Snapshot" दाबून replay audit पहा. 2. "Adjust" किंवा "Reverse" वापरा.
- **EXPECTED UI:** Adjusted amount किंवा reversed status. | **EXPECTED API:** `GET /bonus/allocations/:id/verify-snapshot, PUT /adjust, POST /reverse` | **EXPECTED DB:** `TENANT: annual_bonus_calculation_snapshots, annual_bonus_allocations, annual_bonus_audit_logs` | **DOWNSTREAM:** Posting केलेला असल्यास ledger वर compensating `ANNUAL_BONUS_REVERSAL_DEBIT` पडते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BONUS-006` — Review → Approve → Post to Ledger / Reject / Cancel / Reverse Scheme (`DA-BONUS-006`)
- **MODULE:** `MOD-18` (Annual Bonus & Incentives) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Checker/Owner (approve), Accountant/Owner (post)
- **BUSINESS PURPOSE:** बोनस थेट शेतकऱ्यांच्या खात्यात जमा होण्यापूर्वी multi-stage maker-checker मंजुरी व idempotent posting सुनिश्चित करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Calculated scheme. | **SYNTHETIC DATA:** `DFARM_QA_MOD18_<RUN_ID>_01`
- **EXACT STEPS:** 1. Review -> 2. Approve -> 3. Post to Ledger. किंवा Reject / Cancel / Reverse Scheme.
- **EXPECTED UI:** Status बदलते व Post केल्यावर `ANNUAL_BONUS_CREDIT` प्रत्येक पात्र शेतकऱ्याला जमा होते. | **EXPECTED API:** `POST /bonus/schemes/:id/review, /approve, /post, /reject, /cancel, /reverse` | **EXPECTED DB:** `TENANT: annual_bonus_approvals, annual_bonus_schemes, annual_bonus_idempotency_records, ledger_entries, annual_bonus_audit_logs` | **DOWNSTREAM:** Farmer Portal Bonus tab, Customer Ledger, Reports व P&L.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LEDGER-001` — View Combined / Per-Farmer Double-Entry Ledger (`DA-LEDGER-001`)
- **MODULE:** `MOD-19` (Customer Account Ledger (Khata)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant, Supervisor, Operator
- **BUSINESS PURPOSE:** प्रत्येक शेतकऱ्याच्या खात्यातील सर्व दूध credits, खाद्य/उचल/रिटेल debits व running balance एका अखंड double-entry लेजरमध्ये पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** ledger:read. | **SYNTHETIC DATA:** `DFARM_QA_MOD19_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Customer Ledger" उघडा. 2. Farmer निवडा.
- **EXPECTED UI:** Immutable debit/credit entries व running balance दिसते. | **EXPECTED API:** `GET /api/v1/ledger/entries?customerId=...` | **EXPECTED DB:** `TENANT: ledger_entries, ledger_transactions, customer_ledger_accounts` | **DOWNSTREAM:** Read-only.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-LEDGER-002` — Post Authorized Ledger Adjustment (Credit/Debit) (`DA-LEDGER-002`)
- **MODULE:** `MOD-19` (Customer Account Ledger (Khata)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant (ledger:adjustment)
- **BUSINESS PURPOSE:** विशेष बक्षिसे, दंड किंवा हिशोब दुरुस्तीसाठी कारणासह अधिकृत credit किंवा debit नोंद करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active farmer. | **SYNTHETIC DATA:** `DFARM_QA_MOD19_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Authorized Adjustment" दाबा. 2. तपशील भरा. 3. "Commit Audited Adjustment".
- **EXPECTED UI:** नवीन entry पडून running balance बदलतो. | **EXPECTED API:** `POST /api/v1/ledger/adjustment` | **EXPECTED DB:** `TENANT: ledger_transactions, ledger_entries, customer_adjustments, customer_ledger_accounts, audit_logs` | **DOWNSTREAM:** Billing, Payable Customers (Payment Register) व Farmer Portal balance अद्ययावत होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BILL-001` — List Milk Bills & Payment States (`DA-BILL-001`)
- **MODULE:** `MOD-20` (Milk Bills & Settlement Statements) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** सर्व generated बिले, त्यांचे दूध लिटर, पशुखाद्य कपात, निव्वळ देय, भरलेली रक्कम आणि बिल/पेमेंट स्थिती पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** billing:read. | **SYNTHETIC DATA:** `DFARM_QA_MOD20_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Milk Bills & Statements" उघडा.
- **EXPECTED UI:** Bills table दिसते. | **EXPECTED API:** `GET /api/v1/bills` | **EXPECTED DB:** `TENANT: monthly_bills, billing_periods` | **DOWNSTREAM:** Statement modal व PDF.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BILL-002` — Generate Single Farmer Settlement Bill (`DA-BILL-002`)
- **MODULE:** `MOD-20` (Milk Bills & Settlement Statements) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant (billing:manage)
- **BUSINESS PURPOSE:** निवडलेल्या कालावधीचे (Daily/10-Day/15-Day/Monthly/Custom) दूध, पशुखाद्य कपात व उचल वसुली मोजून अधिकृत बिल तयार करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active farmer; त्या कालावधीत overlapping active bill नसावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD20_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Generate Fortnightly Bill" दाबा. 2. Farmer, cycle type व तारखा निवडा. 3. "Generate & Lock Cycle".
- **EXPECTED UI:** बिल क्रमांक तयार होतो; `advances` cache invalidate होते. | **EXPECTED API:** `POST /api/v1/bills/generate` | **EXPECTED DB:** `TENANT: billing_periods, monthly_bills, monthly_bill_items, customer_advance_recoveries, ledger_entries` | **DOWNSTREAM:** Payment Register मधील Payable Customers आणि Farmer Portal Bills मध्ये दिसते; चालू उचल आपोआप वसूल होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-023 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-BILL-003` — View Itemized Statement & Download PDF (`DA-BILL-003`)
- **MODULE:** `MOD-20` (Milk Bills & Settlement Statements) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Manager, Accountant
- **BUSINESS PURPOSE:** बिलामध्ये तारीखवार दूध, FAT/SNF, दर, feed debit आणि advance recovery या प्रत्येक ओळीचा तपशील पाहून PDF छापण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Bill अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD20_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Statement" दाबा. 2. Line items तपासा. 3. "Print / PDF" क्लिक करा.
- **EXPECTED UI:** Authenticated blob PDF उघडते/डाउनलोड होते. | **EXPECTED API:** `GET /api/v1/bills/:id, GET /api/v1/bills/:id/pdf` | **EXPECTED DB:** `TENANT: monthly_bills, monthly_bill_items` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-BILL-004` — Cancel Unpaid Bill (Non-Destructive Reversal) (`DA-BILL-004`)
- **MODULE:** `MOD-20` (Milk Bills & Settlement Statements) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant (UI unguarded!)
- **BUSINESS PURPOSE:** चुकीचे तयार झालेले व अद्याप पैसे न दिलेले बिल audit इतिहास न मिटवता रद्द करून त्या कालावधीचे नवे बिल तयार करण्याची सोय देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** billStatus !== CANCELLED AND amountPaid <= 0. | **SYNTHETIC DATA:** `DFARM_QA_MOD20_<RUN_ID>_01`
- **EXACT STEPS:** 1. Statement modal मध्ये "Cancel Bill" दाबा. 2. कारण भरून "Confirm Cancellation".
- **EXPECTED UI:** Bill CANCELLED होते व advance recovery परत उलटली जाते. | **EXPECTED API:** `POST /api/v1/bills/:id/cancel` | **EXPECTED DB:** `TENANT: monthly_bills, customer_advance_recoveries, ledger_entries, audit_logs` | **DOWNSTREAM:** त्या कालावधीसाठी परत bill generate करता येते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PAY-001` — Payment Overview KPIs, Register & Payable Customers (`DA-PAY-001`)
- **MODULE:** `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant, Manager
- **BUSINESS PURPOSE:** एकूण देय, दिलेले, प्रलंबित, failed व unreconciled पेमेंट्स तसेच ज्या शेतकऱ्यांना पैसे देणे बाकी आहे त्यांची अचूक यादी पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD21_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Payment Register" उघडा. 2. Tab 1 KPIs व Tab 2 मधील "Pay Customer" यादी पहा.
- **EXPECTED UI:** PostgreSQL authoritative payout आकडे दिसतात. | **EXPECTED API:** `GET /payments/overview, /payments, /payments/payable-customers` | **EXPECTED DB:** `TENANT: customer_payouts, customer_payments, payment_batches, monthly_bills` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PAY-002` — Record Single Farmer Payout (Bill Allocation & Idempotency) (`DA-PAY-002`)
- **MODULE:** `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker / Accountant / Owner
- **BUSINESS PURPOSE:** एका शेतकऱ्याचे देणे रोख/बँक/UPI/चेकने देऊन विशिष्ट जुन्या बिलांवर (oldest-first auto allocation) नोंद करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Eligible payable farmer. | **SYNTHETIC DATA:** `DFARM_QA_MOD21_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Record Single Payout" किंवा "Pay Customer" क्लिक करा. 2. Amount व bill allocation तपासा. 3. Submit.
- **EXPECTED UI:** Payment SUBMITTED (किंवा solo-owner confirm वर SETTLED). | **EXPECTED API:** `POST /api/v1/payments` | **EXPECTED DB:** `TENANT: customer_payouts, payment_bill_allocations, monthly_bills, ledger_entries` | **DOWNSTREAM:** Approve/Settle नंतर Farmer Ledger debit, Bills paid & Cash/Bank Book outflow.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PAY-003` — Approve & Settle Single Payout (Receipt PDF) (`DA-PAY-003`)
- **MODULE:** `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Checker / Owner / Admin
- **BUSINESS PURPOSE:** Maker ने तयार केलेला payout Checker ने मंजूर करून खऱ्या बँक UTR ने settle करणे व पावती PDF काढण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Status === SUBMITTED (approve) किंवा APPROVED (settle). | **SYNTHETIC DATA:** `DFARM_QA_MOD21_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Approve" दाबा. 2. "Settle" दाबून UTR भरा. 3. "Receipt" -> PDF Voucher.
- **EXPECTED UI:** Status SETTLED. | **EXPECTED API:** `POST /payments/payouts/:id/approve, /confirm, GET /payments/:id/voucher.pdf` | **EXPECTED DB:** `TENANT: customer_payouts, payment_approvals, ledger_entries, monthly_bills` | **DOWNSTREAM:** Ledger balance व bill remainingPayable कमी होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PAY-004` — Settlement Preview, Create Batch & Approve/Reject Batch (`DA-PAY-004`)
- **MODULE:** `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Maker (create), Checker (approve/reject)
- **BUSINESS PURPOSE:** अनेक शेतकऱ्यांचे पंधरवडा/मासिक पगार एकाच Union Bank NEFT/RTGS batch मध्ये एकत्र मोजून Maker-Checker ने मंजूर करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Date range मधील eligible farmers. | **SYNTHETIC DATA:** `DFARM_QA_MOD21_<RUN_ID>_01`
- **EXACT STEPS:** 1. Tab 3 मध्ये "Calculate Payables Preview" दाबा. 2. Batch तयार करा. 3. Tab 4 मध्ये Inspect करून Approve किंवा Reject करा.
- **EXPECTED UI:** Batch DRAFT/PENDING_APPROVAL -> APPROVED. | **EXPECTED API:** `POST /payments/settlement-preview, /payments/batches, GET /batches/:id, POST /approve, /reject` | **EXPECTED DB:** `TENANT: payment_batches, payment_batch_items, payment_settlement_snapshots, payment_approvals` | **DOWNSTREAM:** Union Bank file export (DA-PAY-005) साठी पात्र.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PAY-005` — Union Bank File Export, Mark Submitted & UTR Reconciliation (`DA-PAY-005`)
- **MODULE:** `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant
- **BUSINESS PURPOSE:** Union Bank of India CAPS/Corporate NEFT/RTGS CSV फाईल काढून, बँकेला दिल्याची नोंद व बँक statement मधील UTR जुळवून (reconcile) घेण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Approved batch. | **SYNTHETIC DATA:** `DFARM_QA_MOD21_<RUN_ID>_01`
- **EXACT STEPS:** 1. Tab 5 मधून Union Bank file generate व download करा. 2. Tab 6 मध्ये "Mark Submitted" करा व bank response text पेस्ट करून reconcile करा.
- **EXPECTED UI:** FILE_READY / FILE_EXPORTED (SHA-256 hash सह) -> SUBMITTED -> RECONCILED/SETTLED. | **EXPECTED API:** `POST /payments/batches/:id/submit-union-bank, /mark-submitted, /reconcile-union-bank` | **EXPECTED DB:** `TENANT: bank_submissions, payment_reconciliation_records, payment_batches, payment_batch_items, customer_payouts` | **DOWNSTREAM:** प्रत्यक्ष Union Bank Live API integration (automated SFTP/API payout) उपलब्ध नसून file export + manual statement paste आधारित आहे.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-PAY-006` — Beneficiary Bank Edit, History & Item Status Inquiry (No UI) (`DA-PAY-006`)
- **MODULE:** `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | **TEST TYPE:** Integration/Persistence | **PRIORITY:** `P2` | **REQUIRED ROLE:** Owner / Accountant
- **BUSINESS PURPOSE:** शेतकऱ्याचे बँक खाते सुरक्षितपणे अद्ययावत करण्यासाठी व audit इतिहास पाहण्यासाठी backend APIs आहेत पण UI जोडलेला नाही.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** N/A | **SYNTHETIC DATA:** `DFARM_QA_MOD21_<RUN_ID>_01`
- **EXACT STEPS:** UI screen नाही.
- **EXPECTED UI:** N/A | **EXPECTED API:** `PUT /payments/beneficiaries/:id, GET /history, GET /payments/items/:id/status-inquiry, POST /review, GET /export` | **EXPECTED DB:** `TENANT: customers (bank_account_number encrypted), beneficiary_audit_logs` | **DOWNSTREAM:** N/A
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-CASHBOOK-001` — View Consolidated Cash & Bank Book + KPIs (`DA-CASHBOOK-001`)
- **MODULE:** `MOD-22` (Cash & Bank Book) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Owner, Admin, Accountant
- **BUSINESS PURPOSE:** सर्व दूध विक्री, टँकर settlement, पशुखाद्य, उचल, खर्च व पेमेंट्स यांमधील एकूण रोख (Cash) व बँक (Bank/UPI) शिल्लक एकाच ठिकाणी पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD22_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Cash & Bank Book" उघडा. 2. Date range निवडा.
- **EXPECTED UI:** 4 KPI cards व unified inflows/outflows table दिसते. | **EXPECTED API:** `GET /api/v1/reports/cash-bank-book?fromDate=&toDate=` | **EXPECTED DB:** `TENANT: dairy_cash_bank_entries, retail_milk_sales, bulk_dispatch_settlements, feed_cash_bank_ledger, customer_advances, customer_payouts, dairy_operating_expenses` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-027 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-CASHBOOK-002` — Add Manual Treasury Cash/Bank Entry (`DA-CASHBOOK-002`)
- **MODULE:** `MOD-22` (Cash & Bank Book) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant
- **BUSINESS PURPOSE:** Opening cash float, बँक deposit किंवा इतर treasury व्यवहार नोंदवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** accounts:cashbook_manage किंवा billing:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD22_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Manual Cash/Bank Entry" दाबा. 2. तपशील भरा. 3. "Save Entry".
- **EXPECTED UI:** Net Cash/Bank KPIs अद्ययावत होतात. | **EXPECTED API:** `POST /api/v1/reports/cash-bank-book` | **EXPECTED DB:** `TENANT: dairy_cash_bank_entries` | **DOWNSTREAM:** Reports व P&L.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-CASHBOOK-003` — Export Cash & Bank Book (PDF / Excel / CSV / A4 Print) (`DA-CASHBOOK-003`)
- **MODULE:** `MOD-22` (Cash & Bank Book) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant
- **BUSINESS PURPOSE:** लेखापरीक्षणासाठी व संचालक मंडळासाठी localized PDF/Excel/CSV आणि A4 print काढण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online. | **SYNTHETIC DATA:** `DFARM_QA_MOD22_<RUN_ID>_01`
- **EXACT STEPS:** 1. Date range निवडा. 2. हवे ते export बटन दाबा.
- **EXPECTED UI:** File download किंवा browser print. | **EXPECTED API:** `GET /api/v1/reports/cash-bank-book?format=pdf|xlsx|csv&locale=...` | **EXPECTED DB:** `TENANT: dairy_cash_bank_entries` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FEED-001` — View Feed Catalog, Stock, Purchases, Suppliers, Sales, Dues, Cash Ledger, Returns & Movements (`DA-FEED-001`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Inventory Manager, Accountant, Operator
- **BUSINESS PURPOSE:** पशुखाद्य व्यवसायाचा संपूर्ण lifecycle (खरेदी, पुरवठादार उधारी, शेतकरी विक्री, दूध लेजर कपात, रोख परतफेड, returns व stock valuation) पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. IndexedDB cache (`dairyIndexedDb`) tenant-scoped. | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Feed & Stock Inventory" उघडा. 2. 8 tabs फिरून आकडे पहा. 3. "Sync" ने refresh आणि "Export CSV" ने डाउनलोड.
- **EXPECTED UI:** Tenant-scoped डेटा व financial KPIs दिसतात. | **EXPECTED API:** `GET /feed/products, /categories, /movements, /sales, /suppliers, /purchases, /returns, /customer-outstanding, /cash-ledger, /financial-summary` | **EXPECTED DB:** `TENANT: feed_products, feed_categories, center_product_inventory, stock_movements, feed_sales, feed_suppliers, feed_purchases, feed_returns, feed_customer_repayments, feed_cash_bank_ledger` | **DOWNSTREAM:** Cattle Feed पूर्णपणे Dairy Store Products (`/dairy-store/products`) पासून वेगळे आहे!
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-004 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-FEED-002` — Add Feed Product & Opening Stock / Restock (`DA-FEED-002`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Inventory Manager, Center Manager
- **BUSINESS PURPOSE:** नवीन पशुखाद्य (उदा. सरकी पेंड, सुग्रास) नोंदवून विक्री दर, खरेदी दर, किमान stock alert व restock करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** feed:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Add Feed Product" दाबा व save करा. 2. Row वरून "Restock" modal वापरून stock वाढवा.
- **EXPECTED UI:** IndexedDB व PostgreSQL मध्ये product/stock अद्ययावत होते. | **EXPECTED API:** `POST /feed/products, POST /feed/stock` | **EXPECTED DB:** `TENANT: feed_products, center_product_inventory, stock_movements` | **DOWNSTREAM:** Low stock असल्यास `PlatformSchedulerCoordinator` sweep मध्ये alert मोजला जातो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FEED-003` — Record Customer Feed Sale (Ledger Debit / Cash / Online) (`DA-FEED-003`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Operator, Supervisor, Manager, Inventory Manager, Admin, Owner
- **BUSINESS PURPOSE:** शेतकऱ्याला पशुखाद्य रोख, ऑनलाईन किंवा त्याच्या दुधाच्या बिलातून कपातीसाठी (LEDGER_DEBIT) विकण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active farmer + पुरेसा stock. | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Record Customer Sale" दाबा. 2. Farmer, Product, Qty व Mode निवडा. 3. "Confirm Sale".
- **EXPECTED UI:** Stock आपोआप कमी होतो; IndexedDB atomically update होते. | **EXPECTED API:** `POST /api/v1/feed/sales` | **EXPECTED DB:** `TENANT: feed_sales, feed_sale_items, stock_movements, ledger_entries (LEDGER_DEBIT), feed_cash_bank_ledger (CASH/ONLINE)` | **DOWNSTREAM:** LEDGER_DEBIT असल्यास Farmer Ledger debit + पुढच्या Milk Bill मध्ये feed deduction; CASH/ONLINE असल्यास Feed Cash Ledger inflow.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FEED-004` — Suppliers & Procurement Purchase Invoices + Pay Supplier (`DA-FEED-004`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Inventory Manager, Accountant
- **BUSINESS PURPOSE:** पशुखाद्य पुरवठादाराकडून आलेल्या खरेदी बिलांची, उधारीची (payables), Weighted Avg Cost (WAC) आणि पुरवठादाराच्या पेमेंटची नोंद ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** feed:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** 1. Suppliers tab -> Add Feed Supplier. 2. Purchases tab -> Record Supplier Purchase. 3. Pay Supplier.
- **EXPECTED UI:** Stock वाढतो, WAC अद्ययावत होतो, payables track होतात. | **EXPECTED API:** `POST /feed/suppliers, /feed/purchases, /feed/supplier-payments` | **EXPECTED DB:** `TENANT: feed_suppliers, feed_purchases, feed_purchase_items, feed_supplier_payments, stock_movements, feed_cash_bank_ledger` | **DOWNSTREAM:** COGS, Gross Profit, P&L आणि Cash/Bank Book.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FEED-005` — Direct Customer Feed Repayment & Treasury Entry (`DA-FEED-005`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** शेतकऱ्याने पशुखाद्याचे पैसे बिलाशिवाय थेट रोख/UPI ने दिले तर जमा करण्यासाठी व feed store चे स्वतंत्र float/expense नोंदवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Customer dues किंवा treasury entry. | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** 1. Repayments tab -> Record Repayment. 2. Cash Ledger tab -> Add Float / Expense.
- **EXPECTED UI:** Customer outstanding कमी होते; Feed cash book अद्ययावत. | **EXPECTED API:** `POST /feed/repayments, POST /feed/cash-ledger/entry` | **EXPECTED DB:** `TENANT: feed_customer_repayments, ledger_entries, feed_cash_bank_ledger` | **DOWNSTREAM:** Customer Detail Tab 6 व Ledger.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FEED-006` — Process Customer Feed Return (`DA-FEED-006`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Inventory Manager, Manager
- **BUSINESS PURPOSE:** पशुखाद्य परत आल्यास condition (SALEABLE/DAMAGED) नुसार stock मध्ये परत घेण्यासाठी किंवा write-off करून पैसे परत/credit करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Completed sale with returnableQuantity > 0. | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sales tab मधून sale वर Return दाबा. 2. तपशील भरून "Confirm Return".
- **EXPECTED UI:** Return नोंद; SALEABLE असल्यास stock परत वाढतो. | **EXPECTED API:** `POST /api/v1/feed/sales/:id/return` | **EXPECTED DB:** `TENANT: feed_returns, feed_sales, stock_movements, ledger_entries` | **DOWNSTREAM:** Ledger credit किंवा cash refund.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FEED-007` — Feed Category Create, Product Edit, Manual Stock Adjust & Reconciliation (No UI) (`DA-FEED-007`)
- **MODULE:** `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** Inventory Manager / Admin
- **BUSINESS PURPOSE:** Feed category तयार करणे, product edit करणे, नुकसान/audit adjustment करणे व reconciliation पाहण्यासाठी APIs आहेत पण UI नाही.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** N/A | **SYNTHETIC DATA:** `DFARM_QA_MOD23_<RUN_ID>_01`
- **EXACT STEPS:** UI नाही.
- **EXPECTED UI:** N/A | **EXPECTED API:** `POST /feed/categories, PATCH /feed/products/:id, GET /feed/supplier-payments, POST /feed/adjustments, GET /feed/reconciliation` | **EXPECTED DB:** `TENANT: feed_categories, feed_products, inventory_adjustments` | **DOWNSTREAM:** N/A
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-001` — Read-Only Fresh Dairy Milk Offerings Strip (`DA-STORE-001`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** `hasOwnShop` ON किंवा OFF काहीही असो, ताजे Cow/Buffalo (व Mixed) दूध नेहमी Dairy चेच उत्पादन राहील व त्याचा दर/stock approved sources मधूनच येईल हे स्पष्ट दाखवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active Dairy session (works for BOTH hasOwnShop=true and hasOwnShop=false!). | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** 1. `/dairy-store/products` उघडा. 2. वरच्या Read-Only Projection strip मध्ये Cow/Buffalo दर व stock पहा.
- **EXPECTED UI:** Read-only milk cards दिसतात. | **EXPECTED API:** `GET /api/v1/dairy-store/milk-offerings` | **EXPECTED DB:** `TENANT: dairy_sales_rate_configs, milk_tanks` | **DOWNSTREAM:** Buyer App ला `DAIRY_MILK` म्हणून हेच दिसते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-002` — List, Search & Filter Dairy Store Products + KPIs (`DA-STORE-002`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** तूप, पनीर, दही, लोणी इत्यादी Dairy च्या स्वतःच्या अतिरिक्त उत्पादनांची यादी व stock स्थिती पाहण्यासाठी (`hasOwnShop=true` असेल तरच).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** hasOwnShop === true AND dairyStatus === ACTIVE. | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Dairy Store Products" उघडा. 2. Search/Filter वापरा.
- **EXPECTED UI:** 4 KPI cards व product table दिसते. | **EXPECTED API:** `GET /dairy-store/access, GET /dairy-store/products` | **EXPECTED DB:** `CENTRAL: organizations.has_own_shop; TENANT: dairy_store_products, dairy_store_categories` | **DOWNSTREAM:** Buyer App मध्ये `DAIRY_STORE` विभागात दिसतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-003` — Create / Edit Dairy Store Product (+ Image) (`DA-STORE-003`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** Dairy च्या स्वतःच्या दुकानातील अतिरिक्त उत्पादने (ownership `DAIRY_STORE` locked) तयार व संपादित करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** hasOwnShop=true, dairy_store:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Add Product" किंवा Edit दाबा. 2. तपशील व image भरा. 3. "Create Product" / "Save Changes".
- **EXPECTED UI:** Optimistic version सह product सेव्ह व OPENING_STOCK movement नोंद होते. | **EXPECTED API:** `POST /dairy-store/products, PATCH /dairy-store/products/:id, POST /image` | **EXPECTED DB:** `TENANT: dairy_store_products, dairy_store_stock_movements` | **DOWNSTREAM:** Customer App मधील Buyer Catalog मध्ये लगेच दिसू लागते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-004` — Update Product Selling Price (`DA-STORE-004`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** दूध दरांना धक्का न लावता फक्त त्या shop product ची विक्री किंमत optimistic locking ने बदलण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Product अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** 1. ₹ icon क्लिक करा. 2. नवी किंमत भरा. 3. "Update Price".
- **EXPECTED UI:** Version +1 होऊन नवी किंमत सेव्ह होते. | **EXPECTED API:** `PATCH /dairy-store/products/:id/price` | **EXPECTED DB:** `TENANT: dairy_store_products` | **DOWNSTREAM:** Buyer catalog आणि cart refresh मध्ये नवी किंमत दिसते (आधीच्या orders वर परिणाम नाही).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-005` — Atomic Stock Adjustment & Movement History (`DA-STORE-005`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** Negative stock व concurrent overwrite रोखून append-only stock movement ledger जपत साठा कमी-जास्त करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Product अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** 1. Package icon दाबा -> mode व qty भरा -> Apply. 2. History icon ने ledger पहा.
- **EXPECTED UI:** Stock बदलतो; 0 झाल्यास auto OUT_OF_STOCK, >0 झाल्यावर auto AVAILABLE. | **EXPECTED API:** `PATCH /dairy-store/products/:id/stock, GET /movements` | **EXPECTED DB:** `TENANT: dairy_store_products, dairy_store_stock_movements` | **DOWNSTREAM:** Buyer ordering stock reservation या stock वर चालते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-006` — Change Availability, Activate/Deactivate & Standalone Image Upload (`DA-STORE-006`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** उत्पादन delete न करता सुरक्षितपणे hide/archive करण्यासाठी व signed URL ने सुरक्षित फोटो upload करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Product अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** 1. Availability बदला किंवा Activate/Deactivate दाबा किंवा Image modal ने फोटो upload करा.
- **EXPECTED UI:** Buyer catalog मधून लपते/दिसते; image साठी HMAC-signed URL तयार होतो. | **EXPECTED API:** `PATCH /availability, PATCH /status, POST /image` | **EXPECTED DB:** `TENANT: dairy_store_products; Disk/Object Storage: ProductImageStorage` | **DOWNSTREAM:** Customer App मध्ये फक्त active + visible उत्पादने दिसतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STORE-007` — Custom Dairy Store Category Creation (No UI) (`DA-STORE-007`)
- **MODULE:** `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** Dairy Admin
- **BUSINESS PURPOSE:** Default categories व्यतिरिक्त Dairy स्वतःची custom shop category तयार करू शकण्याची सुविधा.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** hasOwnShop=true. | **SYNTHETIC DATA:** `DFARM_QA_MOD24_<RUN_ID>_01`
- **EXACT STEPS:** UI मध्ये "Add Category" button/modal नाही.
- **EXPECTED UI:** N/A | **EXPECTED API:** `GET/POST /api/v1/dairy-store/categories` | **EXPECTED DB:** `TENANT: dairy_store_categories` | **DOWNSTREAM:** N/A
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ORDER-001` — List & Filter Dairy Buyer Orders (`DA-ORDER-001`)
- **MODULE:** `MOD-25` (Buyer Orders & Delivery Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** या Dairy कडे आलेल्या Fresh Milk व Dairy Store ऑर्डर्स (Central Store ऑर्डर्सशिवाय) पाहण्यासाठी व status नुसार filter करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** dairy_orders:read/manage (works even if hasOwnShop=false!). | **SYNTHETIC DATA:** `DFARM_QA_MOD25_<RUN_ID>_01`
- **EXACT STEPS:** 1. Sidebar मधून "Buyer Orders & Delivery" उघडा. 2. Status dropdown वापरा.
- **EXPECTED UI:** फक्त या Dairy च्याच orders दिसतात. | **EXPECTED API:** `GET /api/v1/dairy-store/orders?status=` | **EXPECTED DB:** `CENTRAL: buyer_seller_orders, buyer_order_items` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ORDER-002` — Order Detail, Items & Status Timeline Modal (`DA-ORDER-002`)
- **MODULE:** `MOD-25` (Buyer Orders & Delivery Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** ऑर्डरचा पत्ता, items (`DAIRY_MILK` / `DAIRY_STORE`), आणि संपूर्ण status history पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Order उपलब्ध. | **SYNTHETIC DATA:** `DFARM_QA_MOD25_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "View" क्लिक करा.
- **EXPECTED UI:** Timeline modal उघडते. | **EXPECTED API:** `Uses loaded order detail` | **EXPECTED DB:** `CENTRAL: buyer_seller_orders, buyer_order_items, buyer_order_status_history` | **DOWNSTREAM:** COD व Cancel actions.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ORDER-003` — Order Fulfilment Transitions (Accept → Prepare → Ready → Out → Deliver / Reject / Cancel) (`DA-ORDER-003`)
- **MODULE:** `MOD-25` (Buyer Orders & Delivery Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** Order lifecycle सुरक्षित state machine नुसार पुढे नेण्यासाठी आणि stock reservation commit/release करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** dairy_orders:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD25_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row किंवा modal मधून पुढची status action क्लिक करा. 2. Reject/Cancel असल्यास कारण भरा.
- **EXPECTED UI:** Order status बदलतो व timeline मध्ये actor/reason नोंद होते. | **EXPECTED API:** `POST /api/v1/dairy-store/orders/:orderId/status` | **EXPECTED DB:** `CENTRAL: buyer_seller_orders, buyer_order_status_history, buyer_inventory_reservations, buyer_notification_outbox` | **DOWNSTREAM:** Buyer ला notification outbox मधून सूचना; Reject/Cancel झाल्यावर reserved stock release.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-015 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-ORDER-004` — Confirm Cash-on-Delivery (COD) Collected (`DA-ORDER-004`)
- **MODULE:** `MOD-25` (Buyer Orders & Delivery Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** COD ऑर्डरची रक्कम प्रत्यक्षात हातात आल्याची खात्री नोंदवून payment status `COD_COLLECTED` करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** paymentMethod === COD AND paymentStatus !== COD_COLLECTED. | **SYNTHETIC DATA:** `DFARM_QA_MOD25_<RUN_ID>_01`
- **EXACT STEPS:** 1. Detail modal उघडा. 2. "Confirm COD Collected" दाबा.
- **EXPECTED UI:** paymentStatus `COD_COLLECTED` होते. | **EXPECTED API:** `POST /api/v1/dairy-store/orders/:orderId/cod-collected` | **EXPECTED DB:** `CENTRAL: buyer_seller_orders (cod_collected_at, cod_collected_by, payment_status)` | **DOWNSTREAM:** Cash reconciliation साठी पुरावा.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-ORDER-005` — Configure PIN-Based Delivery Coverage & Payment Policy (`DA-ORDER-005`)
- **MODULE:** `MOD-25` (Buyer Orders & Delivery Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** कोणत्या 6-digit PIN codes वर delivery द्यायची, COD/Online/Subscriptions चालू ठेवायचे का, delivery charge व tax % ठरवण्यासाठी (Dairy discovery radius पेक्षा वेगळे; default fail-closed = FALSE!).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** dairy_orders:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD25_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Delivery Coverage Policy" दाबा. 2. PINs व toggles सेट करा. 3. "Save Policy".
- **EXPECTED UI:** Coverage banner अद्ययावत होते. | **EXPECTED API:** `GET/PUT /api/v1/dairy-store/delivery-policy` | **EXPECTED DB:** `CENTRAL: buyer_seller_delivery_policies` | **DOWNSTREAM:** Customer App checkout वर फक्त या PIN codes साठीच ही Dairy deliverable म्हणून दिसते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-011 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-ORDER-006` — Initiate Order Refund & View Order Notifications (No UI) (`DA-ORDER-006`)
- **MODULE:** `MOD-25` (Buyer Orders & Delivery Policy) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P2` | **REQUIRED ROLE:** Owner, Dairy Admin
- **BUSINESS PURPOSE:** Online paid ऑर्डर रद्द झाल्यावर refund सुरू करण्यासाठी व ऑर्डर notification inbox पाहण्यासाठी API आहे पण UI नाही.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** N/A | **SYNTHETIC DATA:** `DFARM_QA_MOD25_<RUN_ID>_01`
- **EXACT STEPS:** UI नाही.
- **EXPECTED UI:** N/A | **EXPECTED API:** `POST /dairy-store/orders/:orderId/refund, GET /dairy-store/notifications` | **EXPECTED DB:** `CENTRAL: buyer_refunds, buyer_notification_outbox` | **DOWNSTREAM:** N/A
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DEV-001` — Live Station Telemetry, KPI Cards & Filters (`DA-DEV-001`)
- **MODULE:** `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Operator
- **BUSINESS PURPOSE:** सर्व Collection Kiosks आणि ESP32 BLE bridges चे Online (<3m), Degraded, Offline (>15m), Blocked व Pending Sync queue live पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD26_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Devices & Hardware" उघडा. 2. KPI cards वर क्लिक करून filter करा.
- **EXPECTED UI:** Live SSE किंवा 15s polling द्वारे यादी दिसते. | **EXPECTED API:** `GET /dairy-admin/stations, SSE /dairy-admin/events` | **EXPECTED DB:** `TENANT: devices, device_sync_state` | **DOWNSTREAM:** Header offline count याच्याशी निगडीत.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DEV-002` — Register / Re-authorize Station or ESP32 BLE Bridge (`DA-DEV-002`)
- **MODULE:** `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager (devices:manage)
- **BUSINESS PURPOSE:** नवीन Collection Kiosk साठी one-time cryptographic token जारी करण्यासाठी किंवा ESP32 BLE Bridge (`DFARM-ESP32-*`) ला केंद्राशी authorize करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** किमान 1 active center. | **SYNTHETIC DATA:** `DFARM_QA_MOD26_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Register Device / ESP32" किंवा row वरील "Re-authorize" क्लिक करा. 2. तपशील भरा. 3. Submit. 4. One-time token copy करा (पुन्हा दिसत नाही!).
- **EXPECTED UI:** Device नोंद होते व hashed token DB मध्ये जतन होते. | **EXPECTED API:** `POST /api/v1/devices/register` | **EXPECTED DB:** `TENANT: devices, audit_logs` | **DOWNSTREAM:** Collection App ला station commissioning साठी आणि ESP32 BLE readings स्वीकारण्यासाठी अनिवार्य.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DEV-003` — Block / Unblock Collection Station (`DA-DEV-003`)
- **MODULE:** `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P0` | **REQUIRED ROLE:** Owner, Admin, Center Manager
- **BUSINESS PURPOSE:** चोरी झालेला किंवा संशयास्पद kiosk त्वरित block करून त्यावरून दूध संकलन/sync थांबवण्यासाठी किंवा पुन्हा सुरू करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Station नोंदलेले असावे. | **SYNTHETIC DATA:** `DFARM_QA_MOD26_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Block" किंवा "Unblock" दाबा. 2. Confirm करा.
- **EXPECTED UI:** Status BLOCKED होते व SSE `DEVICE_BLOCKED` broadcast होते. | **EXPECTED API:** `POST /dairy-admin/stations/:id/block, /unblock` | **EXPECTED DB:** `TENANT: devices, audit_logs, dashboard_events_outbox` | **DOWNSTREAM:** Blocked device ला collection व sync नाकारले जाते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-005 / DA-SEC-001 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-DEV-004` — EKOMILK BLE Calibration Config, Encrypted Passcode Vault & Dev Mode (`DA-DEV-004`)
- **MODULE:** `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner / Primary Admin
- **BUSINESS PURPOSE:** EKOMILK मशीनचे calibration passcodes AES-256-GCM ने सुरक्षित vault मध्ये ठेवण्यासाठी, per-device ticket key provision व Developer Mode attestation नियंत्रित करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** CALIBRATION_VAULT_KEY_HEX / DATA_ENCRYPTION_KEY_HEX; Web Bluetooth साठी Chrome. | **SYNTHETIC DATA:** `DFARM_QA_MOD26_<RUN_ID>_01`
- **EXACT STEPS:** 1. `/devices` खाली EKOMILK panel उघडा. 2. BLE Connect / Refresh करा. 3. Encrypted passcodes save करा व ticket key provision करा.
- **EXPECTED UI:** Passcodes encrypt होऊन जतन होतात (plaintext कधीच परत येत नाही!). | **EXPECTED API:** `GET /calibration/config, /audit; PUT /passcodes; POST /ticket-key, /developer-mode` | **EXPECTED DB:** `TENANT: device_calibration_configs, device_calibration_audit_logs` | **DOWNSTREAM:** Signed calibration ticket साठी आवश्यक.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-DEV-005` — EKOMILK Adjustment Request/Confirm, Signed Ticket & Execution Result (`DA-DEV-005`)
- **MODULE:** `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner / Admin
- **BUSINESS PURPOSE:** प्रत्यक्ष EKOMILK analyzer वर सुरक्षित, audited व monotonic ticket क्रमांकासह ±0.10 FAT/SNF keypad calibration करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** BLE connected + device key verified + ticket key provisioned. | **SYNTHETIC DATA:** `DFARM_QA_MOD26_<RUN_ID>_01`
- **EXACT STEPS:** 1. Request adjustment. 2. Confirm. 3. Issue ticket & Run Calibration via BLE GATT.
- **EXPECTED UI:** Execution ticket तयार होऊन BLE वर पाठवले जाते व निकाल log होतो. | **EXPECTED API:** `POST /adjustment/request, /confirm, /tickets, /execution-result` | **EXPECTED DB:** `TENANT: device_calibration_execution_tickets, device_calibration_audit_logs` | **DOWNSTREAM:** Audit trail मध्ये प्रत्येक step नोंद होतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-REPORT-001` — Owner Financial & Collection Reports (13 Reports) (`DA-REPORT-001`)
- **MODULE:** `MOD-27` (Reports Hub & Operating Expenses) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant, Center Manager (scoped)
- **BUSINESS PURPOSE:** मालकाला सर्व १३ अधिकृत व्यवसाय व आर्थिक अहवाल (दैनिक, शिफ्ट, मासिक/वार्षिक, केंद्र कामगिरी, शेतकरी संकलन, नफा-तोटा P&L, देय बिले, कॅश/बँक, थकबाकी, उचल, बोनस, दूध विक्री, पशुखाद्य) देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD27_<RUN_ID>_01`
- **EXACT STEPS:** 1. Reports Hub उघडा. 2. डावीकडून अहवाल निवडा. 3. Filters सेट करा.
- **EXPECTED UI:** PostgreSQL verified रिपोर्ट व summary cards दिसतात. | **EXPECTED API:** `GET /reports/{collections,shift-summary,period-collection,center-performance,farmer-collection,profit-loss,billing-obligations,cash-bank-book,farmer-outstanding,advances,bonus,milk-sales,feed}` | **EXPECTED DB:** `TENANT: सर्व operational/financial tables` | **DOWNSTREAM:** KG आणि Liters वेगळे दाखवले जातात (mixed-unit guard!).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-REPORT-002` — Staff & Operations Reports (6 Reports) (`DA-REPORT-002`)
- **MODULE:** `MOD-27` (Reports Hub & Operating Expenses) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Auditor
- **BUSINESS PURPOSE:** कर्मचाऱ्यांची हालचाल, उपकरण आरोग्य, प्रलंबित मंजुरी, दर तक्ते, नोंदणी यादी व audit इतिहास एकाच केंद्रात पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD27_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Staff & Center Operations" गटातील 6 अहवाल तपासा.
- **EXPECTED UI:** Server-verified report डेटा. | **EXPECTED API:** `GET /reports/{staff-activity,device-health,pending-approvals,rate-charts,registration-directory,audit-history}` | **EXPECTED DB:** `TENANT: audit_logs, devices, customer_registration_records, rate_charts, customers` | **DOWNSTREAM:** Exports साठी सज्ज.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-REPORT-003` — Farmer Statements & Document Generator (8 Doc Types) (`DA-REPORT-003`)
- **MODULE:** `MOD-27` (Reports Hub & Operating Expenses) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Admin, Accountant, Manager
- **BUSINESS PURPOSE:** कोणत्याही शेतकऱ्याचे 8 अधिकृत कागदपत्रे (Account Statement, Milk Collection, Monthly Bill, Payment Receipt, Advance Statement, Advance Recovery, Annual Bonus, Outstanding Balance) छापून देण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online + farmer निवडलेला. | **SYNTHETIC DATA:** `DFARM_QA_MOD27_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Farmer Statements & Documents" निवडा. 2. Farmer व doc type निवडा. 3. Preview/PDF/Excel/CSV.
- **EXPECTED UI:** Document तयार होतो (masked bank/Aadhaar/PAN). | **EXPECTED API:** `GET /reports/farmer-documents?type=...&customerId=...&format=...` | **EXPECTED DB:** `TENANT: customers, milk_collections, ledger_entries, monthly_bills, customer_payments, customer_advances, annual_bonus_allocations` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-REPORT-004` — Localized Export Engine (PDF / Excel XLSX / CSV / A4 Print Preview) (`DA-REPORT-004`)
- **MODULE:** `MOD-27` (Reports Hub & Operating Expenses) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Authorized Staff
- **BUSINESS PURPOSE:** मराठी/इंग्रजी/कन्नड भाषेत व्यावसायिक A4 Print, PDF, Excel (formula-safe) व CSV exports काढण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online. | **SYNTHETIC DATA:** `DFARM_QA_MOD27_<RUN_ID>_01`
- **EXACT STEPS:** 1. Report निवडा. 2. हवे ते format क्लिक करा.
- **EXPECTED UI:** Authenticated blob डाउनलोड किंवा DocumentPrintModal उघडतो. | **EXPECTED API:** `GET <reportEndpoint>?format=pdf|xlsx|csv&locale=en|mr|kn` | **EXPECTED DB:** `TENANT (read)` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-REPORT-005` — Record Operating Expense (for P&L) (`DA-REPORT-005`)
- **MODULE:** `MOD-27` (Reports Hub & Operating Expenses) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant, Center Manager
- **BUSINESS PURPOSE:** वीज बिल, भाडे, वाहतूक, रसायन/maintenance सारखे Dairy चे दैनंदिन खर्च नोंदवून खरा नफा-तोटा (P&L) काढण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online. | **SYNTHETIC DATA:** `DFARM_QA_MOD27_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Record Expense" दाबा. 2. तपशील भरा. 3. "Save Expense".
- **EXPECTED UI:** खर्च जतन होतो व P&L update होते. | **EXPECTED API:** `POST /api/v1/reports/operating-expenses` | **EXPECTED DB:** `TENANT: dairy_operating_expenses, dairy_cash_bank_entries` | **DOWNSTREAM:** Cash & Bank Book outflow व P&L net profit कमी होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STAFF-001` — List Staff Members & Effective Permissions (`DA-STAFF-001`)
- **MODULE:** `MOD-28` (Staff & Granular Permissions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Primary Admin, Dairy Admin, Center Manager (read)
- **BUSINESS PURPOSE:** Dairy चे सर्व staff खाते, भूमिका, नेमलेले center व effective permissions पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD28_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Staff & Permissions" उघडा.
- **EXPECTED UI:** Staff यादी दिसते (Primary Admin row protected). | **EXPECTED API:** `GET /staff, GET /staff/centers, GET /staff/permissions/catalog` | **EXPECTED DB:** `CENTRAL/SHARED: users, user_center_assignments, dairy_centers, staff_permission_grants` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STAFF-002` — Onboard New Staff / Collection Operator (`DA-STAFF-002`)
- **MODULE:** `MOD-28` (Staff & Granular Permissions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Primary Admin, Dairy Admin
- **BUSINESS PURPOSE:** नवीन Collection Operator, Supervisor, Center Manager, Registration Officer, Accountant, Inventory Manager किंवा Delegated Dairy Admin तयार करून center शी बांधण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** MANAGE_STAFF / dairy:manage_staff. | **SYNTHETIC DATA:** `DFARM_QA_MOD28_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Onboard Operator" दाबा. 2. तपशील भरा. 3. "Confirm & Onboard".
- **EXPECTED UI:** Staff खाते तयार होऊन Collection App व Dairy Admin मध्ये login पात्र होते. | **EXPECTED API:** `POST /api/v1/staff` | **EXPECTED DB:** `CENTRAL & TENANT: users, user_center_assignments` | **DOWNSTREAM:** नवा operator त्या center च्या डेटापुरताच मर्यादित (center-scoped) राहतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STAFF-003` — Suspend / Activate Staff Access (`DA-STAFF-003`)
- **MODULE:** `MOD-28` (Staff & Granular Permissions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Primary Admin, Dairy Admin
- **BUSINESS PURPOSE:** काम सोडलेल्या किंवा संशयास्पद staff चा प्रवेश त्वरित बंद करण्यासाठी (जुना इतिहास न मिटवता).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Target !== PRIMARY_DAIRY_ADMIN. | **SYNTHETIC DATA:** `DFARM_QA_MOD28_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वरील "Suspend" किंवा "Activate" दाबा (confirmation modal नाही — थेट call!).
- **EXPECTED UI:** Status तात्काळ बदलतो. | **EXPECTED API:** `PATCH /api/v1/staff/:id/status` | **EXPECTED DB:** `CENTRAL & TENANT: users, revoked_tokens` | **DOWNSTREAM:** Suspended staff चे पुढचे सर्व API calls `accountAuthorityService.verifyStaff` मधून 401/403 block होतात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STAFF-004` — Grant / Revoke Granular Permission Overrides (with Expiry) (`DA-STAFF-004`)
- **MODULE:** `MOD-28` (Staff & Granular Permissions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Primary Admin (आणि delegated admin)
- **BUSINESS PURPOSE:** रोल बदलण्याऐवजी विशिष्ट staff ला एखादी अतिरिक्त permission तात्पुरती/कायमची देणे (GRANT) किंवा काढून घेणे (REVOKE) — उदा. Rate Chart Checker.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Target staff !== PRIMARY_DAIRY_ADMIN / FARMER / BUYER. | **SYNTHETIC DATA:** `DFARM_QA_MOD28_<RUN_ID>_01`
- **EXACT STEPS:** 1. Row वर "Permissions" क्लिक करा. 2. Capability, GRANT/REVOKE, कारण व optional expiry भरा. 3. "Apply Permission Override".
- **EXPECTED UI:** Effective permissions लगेच अद्ययावत होतात. | **EXPECTED API:** `GET /staff/:id/permissions, POST /staff/:id/permissions` | **EXPECTED DB:** `SHARED: staff_permission_grants, staff_permission_audit_logs` | **DOWNSTREAM:** पुढील API request वर `authenticate.ts` DB मधून ताज्या permissions लोड करून लागू करते!
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-STAFF-005` — View Permission Audit Trail Modal (`DA-STAFF-005`)
- **MODULE:** `MOD-28` (Staff & Granular Permissions) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Auditor
- **BUSINESS PURPOSE:** कोणी, कोणाला, कधी आणि का permission दिली/काढली याचा immutable इतिहास पाहण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized. | **SYNTHETIC DATA:** `DFARM_QA_MOD28_<RUN_ID>_01`
- **EXACT STEPS:** 1. Top button "Permission Audit" दाबा.
- **EXPECTED UI:** Modal मध्ये शेवटच्या 200 नोंदी दिसतात. | **EXPECTED API:** `GET /api/v1/staff/permissions/audit` | **EXPECTED DB:** `SHARED: staff_permission_audit_logs` | **DOWNSTREAM:** Read-only.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-HR-001` — List, Create, Edit & Archive Employees (`DA-HR-001`)
- **MODULE:** `MOD-29` (HR: Employees, Attendance & Payroll) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager, Accountant
- **BUSINESS PURPOSE:** Dairy मधील सर्व कामगार (App login नसलेले कर्मचारीही, उदा. क्लीनर, ड्रायव्हर) यांचा HR डेटा जतन करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authorized permission. | **SYNTHETIC DATA:** `DFARM_QA_MOD29_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Employees & Salary" उघडा. 2. "Add Employee" / Edit / Archive वापरा.
- **EXPECTED UI:** Employee नोंद तयार/अद्ययावत/archived होते. | **EXPECTED API:** `GET/POST /employees, GET/PUT /employees/:id, DELETE /employees/:id` | **EXPECTED DB:** `TENANT: employees` | **DOWNSTREAM:** Attendance व Payroll runs साठी आवश्यक.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-HR-002` — Assign Employee Center, Salary Structure & History (`DA-HR-002`)
- **MODULE:** `MOD-29` (HR: Employees, Attendance & Payroll) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant
- **BUSINESS PURPOSE:** कर्मचाऱ्याचा विभाग/center नेमण्यासाठी आणि Monthly/Daily/Hourly पगार रचना (history सह) ठरवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Employee अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD29_<RUN_ID>_01`
- **EXACT STEPS:** 1. Employee वर "Profile" दाबा. 2. Tab "Profile & Centers" -> Assign Center. 3. Tab "Salary Structure & History" -> Save.
- **EXPECTED UI:** सक्रिय salary structure जतन होते व जुनी history राहते. | **EXPECTED API:** `POST /employees/:id/centers, GET/POST /employees/:id/salary` | **EXPECTED DB:** `TENANT: employee_center_assignments, employee_salary_structures` | **DOWNSTREAM:** Payroll calculation या पगार रचनेवरून चालते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-HR-003` — Employee Advances Request & Approve/Reject (`DA-HR-003`)
- **MODULE:** `MOD-29` (HR: Employees, Attendance & Payroll) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager
- **BUSINESS PURPOSE:** शेतकऱ्यांच्या उचलपेक्षा वेगळी कर्मचाऱ्यांची पगार उचल व त्याची परतफेड track करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Employee अस्तित्वात असावा. | **SYNTHETIC DATA:** `DFARM_QA_MOD29_<RUN_ID>_01`
- **EXACT STEPS:** 1. Tab "Advances & Recovery" -> Submit Request -> Approve/Reject.
- **EXPECTED UI:** Advance APPROVED/ACTIVE होतो. | **EXPECTED API:** `GET/POST /employees/:id/advances, POST /approve` | **EXPECTED DB:** `TENANT: employee_advances, employee_advance_repayments` | **DOWNSTREAM:** Payroll calculation मध्ये कपात होते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-HR-004` — Work Shifts, Daily Attendance, Authorized Correction & Audit Trail (`DA-HR-004`)
- **MODULE:** `MOD-29` (HR: Employees, Attendance & Payroll) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager
- **BUSINESS PURPOSE:** कर्मचाऱ्यांच्या शिफ्ट्स, दैनंदिन हजेरी (Present/Absent/Half-Day/Leave/Holiday/Week-Off) व दुरुस्तीचा audit इतिहास ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active employee. | **SYNTHETIC DATA:** `DFARM_QA_MOD29_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Attendance & Leave" उघडा. 2. Add Shift / Mark Attendance / Correction / Audit icon.
- **EXPECTED UI:** हजेरी जतन होते व Employee Summary Report अद्ययावत होते. | **EXPECTED API:** `GET/POST /attendance/shifts, GET/POST /attendance, PUT /attendance/:id, GET /audits, GET /report` | **EXPECTED DB:** `TENANT: employee_shifts, employee_attendance, employee_attendance_audits` | **DOWNSTREAM:** Payroll run हजेरीवरून दिवसांचा पगार मोजते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-HR-005` — Leave Requests Submit & Approve/Reject (`DA-HR-005`)
- **MODULE:** `MOD-29` (HR: Employees, Attendance & Payroll) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Manager
- **BUSINESS PURPOSE:** Casual/Sick/Earned/Unpaid/Maternity/Emergency रजा अर्ज नोंदवून मंजूर/नाकारण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active employee. | **SYNTHETIC DATA:** `DFARM_QA_MOD29_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Leave Requests" tab -> Submit Leave -> Approve/Reject.
- **EXPECTED UI:** Status APPROVED/REJECTED होतो. | **EXPECTED API:** `GET/POST /attendance/leaves, PUT /attendance/leaves/:id` | **EXPECTED DB:** `TENANT: employee_leaves` | **DOWNSTREAM:** Attendance व Payroll unpaid leave कपात.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-HR-006` — Initiate → Calculate → Approve → Finalize Payroll Run & Payslips (`DA-HR-006`)
- **MODULE:** `MOD-29` (HR: Employees, Attendance & Payroll) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Accountant
- **BUSINESS PURPOSE:** कर्मचाऱ्यांचा संपूर्ण मासिक पगार (हजेरी, रजा व advance कपात धरून) तयार, मंजूर, final, payslip print आणि Bank/Cash/UPI/Cheque disbursement करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active employees + salary structure + attendance. | **SYNTHETIC DATA:** `DFARM_QA_MOD29_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Initiate Payroll Run" -> Create Draft. 2. Calculate -> Inspect -> Approve/Reject -> Finalize. 3. "Payslip" (A4 print) व "Disburse Employee Salary". 4. "Disbursement History" tab पहा.
- **EXPECTED UI:** Run DRAFT -> CALCULATED -> APPROVED -> FINALIZED -> PAID. | **EXPECTED API:** `GET/POST /payroll, POST /calculate, /approve, /finalize, GET /:id, GET /audits, POST /payroll/payments, GET /payments` | **EXPECTED DB:** `TENANT: payroll_runs, employee_payslips, employee_salary_payments, payroll_audit_logs` | **DOWNSTREAM:** Employee advance recovery व Payroll Audit Log.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-026 (OPEN)` | **EVIDENCE:** —

### `MTC-DA-AUDIT-001` — List, Search & Filter Immutable Dairy Audit Logs (`DA-AUDIT-001`)
- **MODULE:** `MOD-30` (Audit Trail & Governance Log) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Center Manager, Accountant
- **BUSINESS PURPOSE:** नोंदणी मंजुरी, वजन दुरुस्ती, दर तक्ता activation, ledger बदल, बिले, पेमेंट्स आणि biometric/device घटनांचा न बदलता येणारा इतिहास तपासण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** audit:read. | **SYNTHETIC DATA:** `DFARM_QA_MOD30_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Audit Trail" उघडा. 2. Search किंवा action dropdown वापरा.
- **EXPECTED UI:** Filtered immutable logs दिसतात (zero biometric leakage). | **EXPECTED API:** `GET /api/v1/audit` | **EXPECTED DB:** `TENANT: audit_logs` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `DA-BUG-003 (FIXED)` | **EVIDENCE:** —

### `MTC-DA-AUDIT-002` — Export Audit History (PDF / Excel / CSV / A4 Print) (`DA-AUDIT-002`)
- **MODULE:** `MOD-30` (Audit Trail & Governance Log) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Auditor
- **BUSINESS PURPOSE:** शासकीय/सहकारी audit साठी छापील पुरावा काढण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Online. | **SYNTHETIC DATA:** `DFARM_QA_MOD30_<RUN_ID>_01`
- **EXACT STEPS:** 1. Top export buttons क्लिक करा.
- **EXPECTED UI:** File download किंवा print. | **EXPECTED API:** `GET /api/v1/reports/audit-history?format=pdf|xlsx|csv&locale=...` | **EXPECTED DB:** `TENANT: audit_logs` | **DOWNSTREAM:** None.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SUPPORT-001` — List, Filter Tickets & Raise Support Ticket (+ Attachment) (`DA-SUPPORT-001`)
- **MODULE:** `MOD-31` (Support & Helpdesk) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** सर्व authenticated Staff व Farmer (Farmers फक्त स्वतःची tickets पाहतात!)
- **BUSINESS PURPOSE:** शेतकरी, staff किंवा admin ला hardware/billing/ledger/sync/app समस्यांवर attachments सह तिकीट नोंदवून सोडवता येण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Authenticated session. | **SYNTHETIC DATA:** `DFARM_QA_MOD31_<RUN_ID>_01`
- **EXACT STEPS:** 1. "Support & Helpdesk" उघडा. 2. "Raise Support Ticket" भरा व submit करा. 3. Quick filters वापरा.
- **EXPECTED UI:** Ticket OPEN होते व SLA clock सुरू होते. | **EXPECTED API:** `GET/POST /support/tickets, POST /support/tickets/:id/attachments` | **EXPECTED DB:** `TENANT: dairy_support_tickets, dairy_support_ticket_attachments, dairy_support_ticket_history` | **DOWNSTREAM:** Notifications log व SLA breach monitoring (`PlatformSchedulerCoordinator`).
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SUPPORT-002` — Ticket Conversation, Internal Notes, Attachments & Audit History (`DA-SUPPORT-002`)
- **MODULE:** `MOD-31` (Support & Helpdesk) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Ticket owner / helpdesk staff
- **BUSINESS PURPOSE:** शेतकरी व support staff मधील संवाद, खाजगी internal staff notes (farmer ला लपलेल्या) व इतिहास ठेवण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Ticket निवडलेले. | **SYNTHETIC DATA:** `DFARM_QA_MOD31_<RUN_ID>_01`
- **EXACT STEPS:** 1. Ticket उघडा. 2. Conversation / Immutable Audit History tabs पहा. 3. Reply पाठवा.
- **EXPECTED UI:** Append-only comment जोडला जातो. | **EXPECTED API:** `GET /support/tickets/:id, POST /comments, GET /attachments/:attId/download` | **EXPECTED DB:** `TENANT: dairy_support_ticket_comments, dairy_support_ticket_history, dairy_support_ticket_attachments` | **DOWNSTREAM:** Notification dedupe log.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SUPPORT-003` — Workflow Transitions: Assign, Wait, Resume, Escalate (Internal/Platform), Resolve, Reject, Close, Reopen (`DA-SUPPORT-003`)
- **MODULE:** `MOD-31` (Support & Helpdesk) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Staff (helpdesk:manage), Admin/Owner (Platform escalation), Farmer (Close/Reopen own)
- **BUSINESS PURPOSE:** समस्येचे पूर्ण lifecycle चालवण्यासाठी आणि अवघड समस्या Super Admin / Platform कडे escalate करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Active ticket. | **SYNTHETIC DATA:** `DFARM_QA_MOD31_<RUN_ID>_01`
- **EXACT STEPS:** 1. Assign to Me / Waiting for Customer / Resume / Escalate / Resolve / Reject / Close / Reopen वापरा.
- **EXPECTED UI:** Status बदलतो; SLA pause/resume होते. | **EXPECTED API:** `PATCH /support/tickets/:id, POST /reopen, POST /close` | **EXPECTED DB:** `TENANT: dairy_support_tickets, dairy_support_ticket_history` | **DOWNSTREAM:** Platform escalation Super Admin queue मध्ये दिसते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-SUPPORT-004` — Knowledge Base (FAQ) Publish & SLA Policies / Breach Scan (`DA-SUPPORT-004`)
- **MODULE:** `MOD-31` (Support & Helpdesk) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** Owner, Admin, Helpdesk Manager
- **BUSINESS PURPOSE:** वारंवार विचारले जाणारे प्रश्न (FAQ) प्रकाशित करण्यासाठी आणि LOW/MEDIUM/HIGH/CRITICAL साठी SLA response/resolution वेळ ठरवून breach scan करण्यासाठी.
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** helpdesk:manage. | **SYNTHETIC DATA:** `DFARM_QA_MOD31_<RUN_ID>_01`
- **EXACT STEPS:** 1. FAQ tab -> Publish KB Article. 2. SLA tab -> Edit Policy किंवा Scan Now.
- **EXPECTED UI:** KB प्रकाशित व SLA breach counts अद्ययावत. | **EXPECTED API:** `GET/POST /support/kb, GET/PUT /support/sla, POST /support/sla/evaluate, GET /support/reports/sla` | **EXPECTED DB:** `TENANT: dairy_kb_articles, dairy_support_sla_configs, dairy_support_sla_breach_events` | **DOWNSTREAM:** Scheduler दर 5 मिनिटांनी SLA sweep चालवतो.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

### `MTC-DA-FARMERP-001` — Farmer Home, Milk Diary, Khata/Advances, Bills, Bonus & Docs (Out-of-Admin Role) (`DA-FARMERP-001`)
- **MODULE:** `MOD-32` (Embedded Farmer Self-Service Portal (NON-ADMIN BOUNDARY)) | **TEST TYPE:** Functional/Validation | **PRIORITY:** `P1` | **REQUIRED ROLE:** FARMER_CUSTOMER
- **BUSINESS PURPOSE:** एकाच web deployment मध्ये शेतकऱ्यांसाठी स्वतंत्र self-service portal (Dairy Admin मोजणीत मिसळायचे नाही — Cross-role boundary!).
- **ENVIRONMENT:** Staging / Local Isolated | **PRECONDITIONS:** Approved farmer membership (Pending असल्यास फक्त approval status व /support दिसते). | **SYNTHETIC DATA:** `DFARM_QA_MOD32_<RUN_ID>_01`
- **EXACT STEPS:** 1. Farmer tab ने login करा. 2. My Milk Diary, Khata, Bills, Bonus व Docs पहा.
- **EXPECTED UI:** फक्त स्वतःचाच tenant-scoped डेटा दिसतो. | **EXPECTED API:** `GET /collections/transactions, /ledger/summary, /ledger/entries, /ledger/advances, /bills, /bonus/my, /reports/farmer-documents; POST /ledger/advances/request` | **EXPECTED DB:** `TENANT: self records only` | **DOWNSTREAM:** Farmer advance request Dairy Admin `/advances` मध्ये PENDING_APPROVAL म्हणून दिसते.
- **ACTUAL RESULT:** _(Human tester to record)_ | **STATUS:** `NOT RUN` | **BUG ID:** `—` | **EVIDENCE:** —

