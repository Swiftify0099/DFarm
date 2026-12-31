# DFarm Dairy Admin — Business Logic Catalogue (A–M तपशील, सोप्या मराठीत)

**दस्तऐवज क्रमांक:** Document 3 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/category-aware-milk-measurement-parity`  
**Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Application Scope:** `apps/dfarm-dairy-admin` (Dairy Admin Only; Embedded Farmer Portal `MOD-32` वेगळी boundary म्हणून दाखवली आहे; Super Admin-only screens समाविष्ट नाहीत)  
**Discovery Mode:** Read-Only Source Analysis (`SOURCE VERIFIED`). **Runtime Verification:** `0%` (Chrome remote debugging `DevToolsActivePort` अनुपलब्ध असल्याने live browser inspection होऊ शकली नाही). **DB Live Verification:** `0%` (schema/migrations source-verified only).

---
> प्रत्येक `DA-*` functionality साठी A–M प्रमाणित साच्यात सोप्या मराठीत (महत्त्वाच्या English technical terms सह) संपूर्ण विश्लेषण दिले आहे. सर्व नोंदी `SOURCE VERIFIED` आहेत; `Runtime Verification = 0%`.

---

## MOD-01: Public Auth, Activation & Unified Login (`PUBLIC_AUTH`)

### `DA-AUTH-001` — Staff/Admin OTP Request

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:38-73` | API: `POST /api/v1/auth/dairy-admin/otp/request` | Backend: `auth.routes.ts` | DB: `CENTRAL: users, admin_otp_challenges, otp_rate_limits` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy Staff/Admin ना password शिवाय नोंदणीकृत 10-digit mobile number वर OTP पाठवून सुरक्षितपणे portal मध्ये प्रवेश देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Owner, Primary Admin, Dairy Admin, Center Manager, Supervisor, Operator, Accountant, Inventory Manager, Registration Officer | Backend/Route permission: `Public`
- **D. Preconditions:** Super Admin किंवा Dairy Admin ने mobile number सक्रिय staff खाते म्हणून नोंदवलेले असावे; SMS gateway (Dove SMS) उपलब्ध असावे.
- **E. Inputs & Fields:** `mobileNumber (10-digit, required)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. /login उघडा. 2. "Dairy Staff / Admin" tab निवडा. 3. 10-digit mobile number भरा. 4. "Send Authentication OTP" वर क्लिक करा. 5. Backend rate limit व account check करून OTP पाठवते व UI OTP step ला जाते.
- **G. Immediate Effects (तातडीचा परिणाम):** 60s resend countdown सुरू होतो; DB मध्ये hashed OTP challenge तयार होते.
- **H. Downstream Effects (पुढील परिणाम):** यशस्वी OTP पडताळणीनंतर Login (DA-AUTH-002), Tenant Resolution आणि Dashboard सुरू होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** चुकीचा 10-digit number -> inline validation error. नोंदणीकृत नसलेला mobile/rate limit -> 4xx error alert. Offline -> Network error.
- **K. Reversibility:** OTP expire किंवा "Change Mobile Number" ने परत जाता येते.
- **L. Human Verification Method:** Network मध्ये POST /auth/dairy-admin/otp/request = 200 तपासा आणि OTP screen व 60s timer दिसतो का ते पहा.
- **M. Common Tester Mistakes:** Super Admin mobile नंबरने Dairy Admin login करायचा प्रयत्न करणे (ते पोर्टल वेगळे आहे).

### `DA-AUTH-002` — Staff/Admin OTP Verify & Tenant Binding

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:75-109, api/index.ts:402-459` | API: `POST /api/v1/auth/dairy-admin/otp/verify` | Backend: `auth.routes.ts, HmacJwtTokenService.ts` | DB: `CENTRAL: admin_otp_challenges, users, organizations, amc_subscriptions, staff_permission_grants` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** OTP पडताळून वापरकर्त्याची ओळख, Dairy tenant (`dairyId`), role, `centerIds`, permissions व `amcEntitlement` सुरक्षितपणे लोड करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व नोंदणीकृत Dairy Staff / Admin roles | Backend/Route permission: `Public (Valid OTP)`
- **D. Preconditions:** DA-AUTH-001 मधून वैध 6-digit OTP तयार असावा; खाते ACTIVE असावे.
- **E. Inputs & Fields:** `mobileNumber (10-digit), otp (6-digit, required)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. 6-digit OTP भरा. 2. "Verify OTP & Access Dairy" क्लिक करा. 3. Backend OTP तपासून JWT accessToken + refreshToken देते. 4. SUPER_ADMIN/PLATFORM_OPERATOR असल्यास 403 block. 5. AES-GCM encrypted sessionStorage मध्ये session सेव्ह करून `/dashboard` वर redirect.
- **G. Immediate Effects (तातडीचा परिणाम):** AuthContext मध्ये user, permissions, timezone, amcEntitlement सेट होतात व QueryClient cache साफ होते.
- **H. Downstream Effects (पुढील परिणाम):** Sidebar menus, route guards, SSE stream ticket व सर्व Dairy-scoped API calls या token वर चालतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** चुकीचा/expired OTP -> 401/400 error. SUPER_ADMIN/PLATFORM_OPERATOR -> PORTAL_ROLE_FORBIDDEN (403). `dairyId` नसल्यास error.
- **K. Reversibility:** Logout (DA-SHELL-008) ने session revoke होते.
- **L. Human Verification Method:** Login नंतर `/dashboard` उघडते, Header मध्ये बरोबर Dairy name/code दिसतो व `localStorage` मध्ये token नसल्याचे तपासा.
- **M. Common Tester Mistakes:** Refresh केल्यावर token हरवला असे समजणे — तो encrypted sessionStorage मध्ये आहे (plain localStorage मध्ये नाही).

### `DA-AUTH-003` — Farmer Tab OTP Request & Verify

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:167-186, api/index.ts:537-627` | API: `POST /api/v1/auth/customer/request-otp, /verify-otp` | Backend: `auth.routes.ts` | DB: `CENTRAL: customer_otp_challenges, global_customer_identities, customer_dairy_memberships` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एकाच web portal वर शेतकऱ्यांना (Farmer/Producer) स्वतंत्र self-service portal मध्ये प्रवेश देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: FARMER_CUSTOMER (Approved किंवा Pending) | Backend/Route permission: `Public`
- **D. Preconditions:** मोबाईल नंबर किमान एका Dairy मध्ये नोंदणीकृत असावा.
- **E. Inputs & Fields:** `mobileNumber (10-digit), otp (6-digit)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Farmer / Milk Producer" tab निवडा. 2. Mobile भरून OTP मागवा. 3. OTP verify झाल्यावर `/farmer/home` वर redirect. 4. REJECTED/SUSPENDED असल्यास login block होते.
- **G. Immediate Effects (तातडीचा परिणाम):** Staff menus लपतात व फक्त Farmer Self-Service menus दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** Staff-only routes `/dashboard` वगैरे उघडल्यास `/farmer/home` वर redirect होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Unregistered -> UNREGISTERED_FARMER (403). REJECTED/SUSPENDED -> CUSTOMER_MEMBERSHIP_BLOCKED (403).
- **K. Reversibility:** Sign Out ने session बंद होते.
- **L. Human Verification Method:** Farmer login झाल्यावर `/dashboard` उघडण्याचा प्रयत्न केल्यास `/farmer/home` वर redirect झाले पाहिजे.
- **M. Common Tester Mistakes:** Farmer portal ला Dairy Admin feature समजणे — हा embedded Farmer view आहे.

### `DA-AUTH-004` — Unified Sign In OTP Request

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:187-206, api/index.ts:460-476` | API: `POST /api/v1/auth/unified/otp/request` | Backend: `unified-auth.routes.ts` | DB: `CENTRAL: unified_otp_challenges, otp_rate_limits` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एखाद्या व्यक्तीचा एकच mobile number Staff आणि Farmer (किंवा अनेक Dairies) साठी नोंदणीकृत असल्यास एकाच login ने शोधण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Dual-role किंवा multi-dairy वापरकर्ते | Backend/Route permission: `Public`
- **D. Preconditions:** किमान एक सक्रिय खाते संबंधित mobile वर असावे.
- **E. Inputs & Fields:** `mobileNumber (10-digit)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Unified Sign In" tab निवडा. 2. Mobile भरून OTP पाठवा.
- **G. Immediate Effects (तातडीचा परिणाम):** Unified OTP challenge तयार होते व OTP screen उघडते.
- **H. Downstream Effects (पुढील परिणाम):** DA-AUTH-005 व DA-AUTH-006 context selection कडे नेते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Rate limit -> 429; अवैध mobile -> validation error.
- **K. Reversibility:** Change Mobile Number.
- **L. Human Verification Method:** POST /auth/unified/otp/request = 200 तपासा.
- **M. Common Tester Mistakes:** Unified tab वर MILK_BUYER पण web मध्ये उघडेल असे समजणे (ते block केले जाते).

### `DA-AUTH-005` — Unified OTP Verify & Device Registration

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:86-97, api/index.ts:477-513` | API: `POST /api/v1/auth/unified/otp/verify` | Backend: `unified-auth.routes.ts` | DB: `CENTRAL: global_mobile_app_identities, global_mobile_app_devices, global_mobile_app_sessions` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** OTP verify करून वापरकर्त्याच्या सर्व Dairy memberships/roles शोधण्यासाठी आणि web browser installation ID नोंदवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Unified login वापरणारे Staff/Farmer | Backend/Route permission: `Public (Valid OTP)`
- **D. Preconditions:** DA-AUTH-004 मधील OTP वैध असावा.
- **E. Inputs & Fields:** `mobileNumber, otp, deviceInstallation (auto-generated from IndexedDB keystore)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. OTP भरा व verify करा. 2. एकापेक्षा जास्त contexts असल्यास `requiresContextSelection=true` व `proofToken` मिळतो -> CONTEXT step उघडते. 3. एकच context असल्यास थेट session तयार होऊन dashboard/farmer home उघडते.
- **G. Immediate Effects (तातडीचा परिणाम):** Single context -> थेट login; Multi context -> workspace picker दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** MILK_BUYER किंवा SUPER_ADMIN/PLATFORM_OPERATOR असल्यास Portal forbidden error.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** चुकीचा OTP -> 401; Buyer-only -> PORTAL_ROLE_FORBIDDEN (403).
- **K. Reversibility:** Logout किंवा device revoke.
- **L. Human Verification Method:** Multi-role mobile वर picker दिसतो व Buyer badge "Use Mobile App" disabled असतो का ते पहा.
- **M. Common Tester Mistakes:** proofToken हा operational access token असतो असे समजणे (backend ते operational APIs वर block करते).

### `DA-AUTH-006` — Unified Workspace Context Selector

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:111-125, 250-292, api/index.ts:514-536` | API: `POST /api/v1/auth/unified/context/select` | Backend: `unified-auth.routes.ts` | DB: `CENTRAL: global_mobile_app_sessions, users, customer_dairy_memberships` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एकाच mobile वरील वापरकर्त्याला त्याला हव्या असलेल्या Dairy आणि Role (Staff किंवा Farmer) च्या सुरक्षित session मध्ये प्रवेश देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Multiple contexts असणारे वापरकर्ते | Backend/Route permission: `Valid proofToken`
- **D. Preconditions:** DA-AUTH-005 मधून वैध proofToken मिळालेला असावा.
- **E. Inputs & Fields:** `proofToken, contextId, deviceInstallation` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Context list मधून हवी ती Dairy/Role card क्लिक करा. 2. MILK_BUYER cards disabled असतात. 3. API JWT देते व `/dashboard` किंवा `/farmer/home` उघडते.
- **G. Immediate Effects (तातडीचा परिणाम):** निवडलेल्या tenant पुरताच access token जारी होतो.
- **H. Downstream Effects (पुढील परिणाम):** पुढील सर्व API calls त्या एकाच tenant ला बांधिल राहतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Expired proofToken किंवा unauthorized contextId -> 401/403.
- **K. Reversibility:** Logout करून पुन्हा login किंवा दुसरा context निवडणे.
- **L. Human Verification Method:** Staff context निवडल्यावर फक्त त्या Dairy चा डेटा व menus दिसतात का ते तपासा.
- **M. Common Tester Mistakes:** Unapproved/Buyer context वर क्लिक होईल अशी अपेक्षा करणे.

### `DA-AUTH-007` — Resend OTP & Change Mobile

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Login` | Route: `/login` | Component/Ref: `Login.tsx:338-357` | API: `Re-invokes OTP request endpoint` | Backend: `auth.routes.ts / unified-auth.routes.ts` | DB: `CENTRAL: otp_rate_limits` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** SMS न आल्यास cooldown नंतर पुन्हा OTP मागवण्यासाठी किंवा चुकीचा number बदलण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Login करणारा वापरकर्ता | Backend/Route permission: `Public`
- **D. Preconditions:** OTP step वर असावा; Resend साठी 60s timer 0 व्हावा.
- **E. Inputs & Fields:** `None (reuses mobileNumber)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. 60s नंतर "Resend OTP" क्लिक करा किंवा "Change Mobile Number" दाबून परत MOBILE step वर जा.
- **G. Immediate Effects (तातडीचा परिणाम):** नवा OTP पाठवला जातो व timer पुन्हा 60s होतो; Change ने state साफ होते.
- **H. Downstream Effects (पुढील परिणाम):** जुना OTP invalid/replaced (server OTP logic नुसार).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** जास्त प्रयत्नांनंतर server rate limit (429).
- **K. Reversibility:** पुन्हा MOBILE step वर जाता येते.
- **L. Human Verification Method:** 60s आधी Resend button disabled आहे का ते तपासा.
- **M. Common Tester Mistakes:** Timer 0 झाल्याशिवाय Resend चालेल अशी अपेक्षा.

### `DA-AUTH-008` — Primary Admin Invitation Token Validation

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `ActivationPage` | Route: `/activate?token=...` | Component/Ref: `ActivationPage.tsx:56-120, api/index.ts:3452-3464` | API: `GET /api/v1/dairies/invitations/validate?token=...` | Backend: `dairies.routes.ts:540` | DB: `CENTRAL: dairy_admin_invitations, organizations, users` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Super Admin ने नवीन Dairy तयार केल्यावर Primary Dairy Admin च्या email वर आलेल्या activation link ची वैधता तपासण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: नवीन Primary Dairy Admin | Backend/Route permission: `Public (Signed single-use token)`
- **D. Preconditions:** Super Admin ने Dairy व invitation तयार केलेले असावे.
- **E. Inputs & Fields:** `token / code / dairyCode query param` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. `/activate?token=...` उघडा. 2. Mount वर API token hash तपासते. 3. Valid असल्यास Dairy नाव, Code, masked email/mobile दाखवते. 4. Invalid/Expired/Revoked/Consumed साठी वेगळी error screen.
- **G. Immediate Effects (तातडीचा परिणाम):** Account summary व OTP पाठवण्याचे button दिसते.
- **H. Downstream Effects (पुढील परिणाम):** पुढची पायरी DA-AUTH-009 (OTP Request).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** ALREADY_CONSUMED, INVITATION_REVOKED, EXPIRED, INVALID_TOKEN, NETWORK_ERROR.
- **K. Reversibility:** Read-only check; नवीन link Super Admin कडून पाठवावी लागते.
- **L. Human Verification Method:** Valid/Expired/Empty token सह वेगवेगळी अवस्था दिसते का ते पहा.
- **M. Common Tester Mistakes:** UI जुन्या orange (#FF6A00) theme मध्ये आहे — functional bug नाही पण visual inconsistency.

### `DA-AUTH-009` — Activation Mobile OTP Request

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `ActivationPage` | Route: `/activate` | Component/Ref: `ActivationPage.tsx:122-142, api/index.ts:3465-3476` | API: `POST /api/v1/dairies/invitations/otp/request` | Backend: `dairies.routes.ts:613` | DB: `CENTRAL: dairy_admin_invitations, admin_otp_challenges, otp_rate_limits` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** फक्त email link पुरेसे न मानता registered mobile वर OTP पाठवून 2-factor ownership सिद्ध करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: नवीन Primary Dairy Admin | Backend/Route permission: `Public (Valid invitation token)`
- **D. Preconditions:** DA-AUTH-008 वैध (VALID) असावे.
- **E. Inputs & Fields:** `token` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Send Verification Code to Mobile" क्लिक करा. 2. SMS OTP जाते व 6-digit input form उघडतो.
- **G. Immediate Effects (तातडीचा परिणाम):** OTP sent state = true; dev mode मध्ये previewOtp दिसू शकते.
- **H. Downstream Effects (पुढील परिणाम):** DA-AUTH-010 activation साठी आवश्यक.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Rate limit किंवा expired token -> inline danger alert.
- **K. Reversibility:** Resend Code उपलब्ध.
- **L. Human Verification Method:** POST /dairies/invitations/otp/request response व masked mobile display तपासा.
- **M. Common Tester Mistakes:** ईमेलवर OTP येईल अशी समजूत (OTP SMS ने mobile वर येतो).

### `DA-AUTH-010` — Confirm & Complete Primary Admin Activation

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `ActivationPage` | Route: `/activate` | Component/Ref: `ActivationPage.tsx:144-166, api/index.ts:3477-3489` | API: `POST /api/v1/dairies/invitations/activate` | Backend: `dairies.routes.ts:659` | DB: `CENTRAL: dairy_admin_invitations, users, organizations; TENANT: users` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Primary Dairy Admin खाते कायमस्वरूपी सक्रिय करून त्या Dairy चा मालकी हक्क बांधण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: नवीन Primary Dairy Admin | Backend/Route permission: `Public (Valid token + OTP)`
- **D. Preconditions:** DA-AUTH-009 मधून वैध 6-digit OTP मिळालेला असावा.
- **E. Inputs & Fields:** `token, otp (6-digit), confirmed (true)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. 6-digit OTP भरा. 2. "Confirm & Activate Primary Admin Account" दाबा. 3. Backend token consumed करते व खाते सक्रिय करते. 4. Success card व "Go to Dairy Admin Login" button दिसते.
- **G. Immediate Effects (तातडीचा परिणाम):** Invitation token CONSUMED होतो; पुन्हा वापरता येत नाही.
- **H. Downstream Effects (पुढील परिणाम):** आता Admin `/login` वरून OTP login करू शकतो व Tenant DB मध्ये user sync होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** चुकीचा OTP/expired token -> inline error.
- **K. Reversibility:** Irreversible (single-use token consume).
- **L. Human Verification Method:** Activation नंतर तीच link पुन्हा उघडल्यास "Account Already Activated" दिसले पाहिजे.
- **M. Common Tester Mistakes:** Activation केल्यावर auto-login होईल अशी अपेक्षा (User ला /login वर जाऊन login करावे लागते).

### `DA-AUTH-011` — Staff Email/OTP Invitation Flow (API Only)

- **A. Function Identity:** Module: `MOD-01` (Public Auth, Activation & Unified Login) | Screen: `Backend Only` | Route: `N/A (No UI)` | Component/Ref: `None in StaffManagement.tsx` | API: `POST /api/v1/staff/invitations, GET /validate, POST /otp/request, /activate` | Backend: `staff.routes.ts:646-900` | DB: `CENTRAL: staff_invitations, users` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** Staff ला email/token आमंत्रणाद्वारे onboard करण्याची सुविधा (Customer App मध्ये staff-invite-activate route आहे, Web Dairy Admin मध्ये नाही).
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Admin (invite), नवीन Staff (activate) | Backend/Route permission: `dairy:manage_staff / Public token`
- **D. Preconditions:** Valid staff email/mobile व tenant.
- **E. Inputs & Fields:** `Staff details / invitation token / OTP` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** Dairy Admin Web मध्ये UI नाही; API नेच चालते.
- **G. Immediate Effects (तातडीचा परिणाम):** staff_invitations record तयार होतो.
- **H. Downstream Effects (पुढील परिणाम):** Activation नंतर staff login करू शकतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A in Web UI.
- **K. Reversibility:** Revoke/re-issue.
- **L. Human Verification Method:** API endpoints `staff.routes.ts:646-859` तपासा.
- **M. Common Tester Mistakes:** StaffManagement मधील "Onboard Operator" हाच invite flow आहे असे समजणे (तो थेट POST /staff करतो).

---

## MOD-02: Public Legal & Compliance Pages (`PUBLIC_LEGAL`)

### `DA-LEGAL-001` — View Privacy Policy

- **A. Function Identity:** Module: `MOD-02` (Public Legal & Compliance Pages) | Screen: `PrivacyPolicyPage` | Route: `/privacy, /privacy-policy` | Component/Ref: `PrivacyPolicyPage.tsx:1-67` | API: `None (Static React Page)` | Backend: `None (backend also serves HTML at /privacy)` | DB: `None` | Status: `FULLY IMPLEMENTED – SOURCE VERIFIED`
- **B. Business Purpose (का आहे):** Google Play Store व OAuth compliance साठी माहिती संकलन, Gmail API वापर व सुरक्षा धोरण दाखवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व वापरकर्ते व reviewers | Backend/Route permission: `Public`
- **D. Preconditions:** कोणतीही नाही.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. /login वरील "Privacy Policy" लिंकवर क्लिक करा किंवा /privacy उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Static privacy policy व /account-deletion ची लिंक दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** N/A (Read-only).
- **L. Human Verification Method:** दोन्ही aliases `/privacy` व `/privacy-policy` एकच page उघडतात का ते पहा.
- **M. Common Tester Mistakes:** Dynamic CMS मधून येते असे समजणे.

### `DA-LEGAL-002` — View Account & Data Deletion Policy

- **A. Function Identity:** Module: `MOD-02` (Public Legal & Compliance Pages) | Screen: `AccountDeletionPage` | Route: `/account-deletion, /delete-account` | Component/Ref: `AccountDeletionPage.tsx:1-64` | API: `None (Static Info Only — backend /api/v1/public/account-deletion NOT wired)` | Backend: `publicDeletion.routes.ts (Backend only for web SPA)` | DB: `None on this React page` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** Google Play Store नियमानुसार Account व Biometric Deletion ची प्रक्रिया सांगण्यासाठी; पण या React page वर थेट OTP submission form नाही (फक्त email व in-app निर्देश आहेत; backend वर HTML page `/account-deletion` व API आहे).
- **C. Users & Permissions:** कोण वापरू शकते: Farmers, Staff, Reviewers | Backend/Route permission: `Public`
- **D. Preconditions:** कोणतीही नाही.
- **E. Inputs & Fields:** `None on React SPA` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. /account-deletion उघडा. 2. सूचना वाचा.
- **G. Immediate Effects (तातडीचा परिणाम):** Static माहिती व `d.farm.expart@gmail.com` email लिंक दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Backend self-service OTP form SPA मध्ये जोडलेला नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Users React page वरून थेट deletion request submit करू शकत नाहीत.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** React page vs backend `app.ts:78` (`/account-deletion` HTML) मधील फरक तपासा.
- **M. Common Tester Mistakes:** ह्या page वर form आहे असे समजणे (form फक्त backend-served HTML वर आहे).

---

## MOD-03: App Shell, Navigation, Notifications & Session (`SHELL`)

### `DA-SHELL-001` — Permission & hasOwnShop Scoped Sidebar Navigation

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `Sidebar` | Route: `All protected routes` | Component/Ref: `Sidebar.tsx:73-269` | API: `GET /customers/pending (badge), GET /dairy-store/access (hasOwnShop)` | Backend: `customers.routes.ts, dairy-store.routes.ts:193` | DB: `CENTRAL: organizations.has_own_shop; TENANT: customer_registration_records` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** वापरकर्त्याला फक्त त्याच्या permissions नुसार आणि Dairy च्या `hasOwnShop` setting नुसार योग्य menus दाखवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व authenticated Staff व Farmer | Backend/Route permission: `Role + Permission filtered`
- **D. Preconditions:** Valid session.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Login करा. 2. Sidebar मधील sections (Overview, Daily Dairy Ops, Rates/Accounts/Store, Governance) पहा. 3. `hasOwnShop === true` असल्यासच "Dairy Store Products" दिसते; "Buyer Orders & Delivery" आणि "Buyer Management" नेहमी permission नुसार दिसतात.
- **G. Immediate Effects (तातडीचा परिणाम):** Pending approvals चा badge count दर 45s ला refresh होतो.
- **H. Downstream Effects (पुढील परिणाम):** Direct URL navigation साठी `StaffOnlyRoute` स्वतंत्र तपासणी करते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** `dairyStoreAccess` API fail झाल्यास `Dairy Store Products` लपते (fail-closed).
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** `hasOwnShop=false` असताना Dairy Store लपते पण Buyer Management व Buyer Orders दिसतात का ते पहा.
- **M. Common Tester Mistakes:** Sidebar मध्ये नाही म्हणजे backend API बंद आहे असे समजणे.

### `DA-SHELL-002` — AMC Entitlement Status Banner & Refresh

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `AdminLayout` | Route: `All protected routes` | Component/Ref: `AdminLayout.tsx:103-179` | API: `GET /api/v1/auth/dairy-admin/me` | Backend: `auth.routes.ts, AmcEntitlementService.ts` | DB: `CENTRAL: amc_subscriptions, amc_plans` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy चा Annual Maintenance Contract (AMC) संपणार असेल, grace period मध्ये असेल किंवा expired/suspended असेल तर Admin ला लगेच सूचना देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व Staff/Admin | Backend/Route permission: `Authenticated`
- **D. Preconditions:** AMC status in RENEWAL_DUE, GRACE_PERIOD, EXPIRED, SUSPENDED, CANCELLED, NONE.
- **E. Inputs & Fields:** `Refresh button click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Banner वरील status व expiry date पहा. 2. "Refresh" क्लिक करून session पुन्हा sync करा.
- **G. Immediate Effects (तातडीचा परिणाम):** UI read-only किंवा blocked mode ची सूचना देते.
- **H. Downstream Effects (पुढील परिणाम):** Super Admin ने renew केल्यावर Refresh ने banner नाहीसे होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Token invalid झाल्यास logout होते.
- **K. Reversibility:** Super Admin कडून AMC renewal.
- **L. Human Verification Method:** EXPIRED/GRACE_PERIOD मध्ये योग्य रंग (rose/amber) आणि Refresh कार्य तपासा.
- **M. Common Tester Mistakes:** हा banner client-sideच write block करतो असे समजणे — server enforcement वेगळी तपासावी लागेल.

### `DA-SHELL-003` — Offline Fail-Closed Banner & Request Blocker

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `AdminLayout` | Route: `All protected routes` | Component/Ref: `AdminLayout.tsx:125-136, api/client.ts:825-835` | API: `Blocks all non-public fetches when navigator.onLine === false` | Backend: `Client-side guard` | DB: `None` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Internet नसताना चुकीच्या किंवा duplicate आर्थिक नोंदी टाळण्यासाठी Web portal fail-closed ठेवणे.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व वापरकर्ते | Backend/Route permission: `Authenticated`
- **D. Preconditions:** Browser offline.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Network बंद करा. 2. लाल Offline banner दिसते व `authorizedFetch` OFFLINE_ACTION_BLOCKED (503) देऊन calls थांबवते.
- **G. Immediate Effects (तातडीचा परिणाम):** सर्व sensitive mutations व queries थांबतात.
- **H. Downstream Effects (पुढील परिणाम):** Online आल्यावर आपोआप normal स्थितीत येते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** User ला offline मध्ये milk collection करायचे असल्यास dedicated Collection PWA वापरावे लागेल.
- **K. Reversibility:** Network reconnect.
- **L. Human Verification Method:** DevTools Offline करून Banner आणि Header "Offline (Fail-Closed)" pill तपासा.
- **M. Common Tester Mistakes:** Web portal मध्ये offline milk collection queue आहे असे समजणे (ते फक्त Collection PWA मध्ये आहे).

### `DA-SHELL-004` — Center-Unassigned Warning Banner

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `AdminLayout` | Route: `All protected routes` | Component/Ref: `AdminLayout.tsx:137-145` | API: `Uses AuthContext dataScope` | Backend: `centerScope.ts` | DB: `CENTRAL: user_center_assignments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Center-bound staff ला कोणताही active center नेमलेला नसेल तर त्याला स्पष्ट कारण दाखवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Center-unassigned staff | Backend/Route permission: `Staff without center assignment & not org-wide`
- **D. Preconditions:** dataScope.scopeStatus === CENTER_UNASSIGNED.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. अशा staff खात्याने login करा. 2. Amber warning banner दिसते.
- **G. Immediate Effects (तातडीचा परिणाम):** Metrics/center queries थांबवल्या जातात.
- **H. Downstream Effects (पुढील परिणाम):** Owner ने center assign केल्यावर banner नाहीसे होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** Owner assigns active center.
- **L. Human Verification Method:** dataScope logic आणि banner display तपासा.
- **M. Common Tester Mistakes:** Bug समजून report करणे — हे fail-closed सुरक्षा धोरण आहे.

### `DA-SHELL-005` — Language Selector (EN / MR / KN)

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `Header` | Route: `All pages incl. /login` | Component/Ref: `Header.tsx:111, I18nContext.tsx:1-563` | API: `None (localStorage dfarm_unified_lang)` | Backend: `ReportLocalization.ts (for exports)` | DB: `None` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मराठी (mr), इंग्रजी (en) आणि कन्नड (kn) भाषेत काम करणाऱ्या Dairy संचालकांसाठी व शेतकऱ्यांसाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व वापरकर्ते | Backend/Route permission: `Public / Authenticated`
- **D. Preconditions:** None.
- **E. Inputs & Fields:** `Language dropdown (en, mr, kn)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Header मधील भाषा selector निवडा. 2. Sidebar labels व reports locale बदलतात.
- **G. Immediate Effects (तातडीचा परिणाम):** UI labels ताबडतोब निवडलेल्या भाषेत बदलतात.
- **H. Downstream Effects (पुढील परिणाम):** Reports PDF/Excel/CSV export ला `locale` parameter पाठवला जातो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** काही hardcoded इंग्रजी strings भाषांतरित नसतील (partial i18n).
- **K. Reversibility:** भाषा परत बदलता येते.
- **L. Human Verification Method:** EN -> MR -> KN बदलून Sidebar व Reports titles तपासा.
- **M. Common Tester Mistakes:** संपूर्ण app 100% मराठी आहे असे समजणे (काही pages अजून English hardcoded आहेत).

### `DA-SHELL-006` — Device Sync Pill Indicator

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `Header` | Route: `All staff routes` | Component/Ref: `Header.tsx:41-55, 113-134` | API: `GET /api/v1/devices` | Backend: `devices.routes.ts` | DB: `TENANT: devices` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कोणत्याही screen वर असताना offline collection devices आहेत का हे त्वरित पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Operator | Backend/Route permission: `devices:read OR devices:manage OR collections:intake`
- **D. Preconditions:** Online + devices permission.
- **E. Inputs & Fields:** `None (auto-poll 60s)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Header मध्ये "All Devices Synced" किंवा "N Offline" pill पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Offline count दर 60s ला अद्ययावत होते.
- **H. Downstream Effects (पुढील परिणाम):** Read-only status.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Device API fail झाल्यास silent empty list.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Offline device असताना count योग्य दिसतो का ते पहा.
- **M. Common Tester Mistakes:** Zero devices असतानाही "All Devices Synced" दाखवते (misleading copy!).

### `DA-SHELL-007` — Notifications Bell & Drawer

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `Header` | Route: `All staff routes` | Component/Ref: `Header.tsx:33-39, 137-170` | API: `GET /api/v1/notifications` | Backend: `notifications.routes.ts:8` | DB: `TENANT: notification_records / customer_notifications` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** Dairy मधील महत्त्वाच्या सूचना (unread count सह) Header मधून पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Authenticated Staff | Backend/Route permission: `Any authenticated staff with permissions.length > 0`
- **D. Preconditions:** Online + non-empty permissions.
- **E. Inputs & Fields:** `Bell icon click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Header Bell वर क्लिक करा. 2. Drawer उघडून notifications यादी दिसते.
- **G. Immediate Effects (तातडीचा परिणाम):** Drawer toggle होते.
- **H. Downstream Effects (पुढील परिणाम):** GAP: `api.notifications.markRead` (`POST /notifications/:id/read`) defined आहे पण UI मध्ये "Mark as Read" button नाही! तसेच रिकाम्या यादीसाठी empty state message नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Unread count कायम तसाच राहतो कारण UI मध्ये mark-read control नाही.
- **K. Reversibility:** Drawer बंद करण्यासाठी पुन्हा bell क्लिक.
- **L. Human Verification Method:** Bell उघडून empty state व mark-read button नसल्याचे तपासा.
- **M. Common Tester Mistakes:** सूचना वाचल्यावर unread badge कमी होईल असे समजणे.

### `DA-SHELL-008` — Account Dropdown & Sign Out

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `Header` | Route: `All protected routes` | Component/Ref: `Header.tsx:173-214, AuthContext.tsx:249-255, api/index.ts:825-849` | API: `POST /api/v1/auth/logout` | Backend: `auth.routes.ts` | DB: `CENTRAL: revoked_tokens, global_mobile_app_sessions` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** वापरकर्त्याचे नाव, role व mobile पाहण्यासाठी आणि token revoke करून सुरक्षित Sign Out करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व authenticated वापरकर्ते | Backend/Route permission: `Authenticated`
- **D. Preconditions:** Logged in.
- **E. Inputs & Fields:** `Account menu click -> Sign Out click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. उजव्या कोपऱ्यातील Profile avatar क्लिक करा. 2. "Sign Out" क्लिक करा. 3. Backend token revoke करते, client memory/sessionStorage/legacy IndexedDB साफ करते.
- **G. Immediate Effects (तातडीचा परिणाम):** User state null होते व `/login` उघडते.
- **H. Downstream Effects (पुढील परिणाम):** जुना JWT वापरून कोणताही API call केल्यास 401 TOKEN_REVOKED.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Network error आला तरी client-side session साफ होतो.
- **K. Reversibility:** पुन्हा OTP login करावे लागते.
- **L. Human Verification Method:** Sign Out नंतर browser Back button दाबल्यास protected page उघडू नये.
- **M. Common Tester Mistakes:** Sign Out फक्त localStorage साफ करते असे समजणे (ते server revocation करते).

### `DA-SHELL-009` — Mobile Bottom Quick Navigation Bar

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `AdminLayout` | Route: `Mobile viewport (< lg)` | Component/Ref: `AdminLayout.tsx:36-79, 185-204` | API: `None` | Backend: `None` | DB: `None` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Mobile screen वर महत्त्वाचे 5 tabs एका हाताने त्वरित उघडण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Mobile वापरणारे Staff / Farmer | Backend/Route permission: `Role + Permission filtered (max 5 tabs)`
- **D. Preconditions:** Viewport width < 1024px.
- **E. Inputs & Fields:** `Tab click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Mobile width वर screen उघडा. 2. खालचे quick tabs (Home, Collect/Register, Stock, Sales, Advances/Reports/Help) वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** संबंधित route उघडते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** None.
- **L. Human Verification Method:** 390x844 viewport वर tabs overlap न होता दिसतात का ते पहा.
- **M. Common Tester Mistakes:** Desktop वर हे दिसेल अशी अपेक्षा.

### `DA-SHELL-010` — Automatic Access Token Refresh on 401

- **A. Function Identity:** Module: `MOD-03` (App Shell, Navigation, Notifications & Session) | Screen: `AuthClient` | Route: `Global API Interceptor` | Component/Ref: `api/client.ts:766-875` | API: `POST /api/v1/auth/refresh-token` | Backend: `auth.routes.ts` | DB: `CENTRAL: revoked_tokens, global_mobile_app_sessions` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Access token expire झाल्यावर वापरकर्त्याला अचानक logout न करता single-flight refresh ने session चालू ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: All authenticated sessions | Backend/Route permission: `Valid refreshToken`
- **D. Preconditions:** Valid refreshToken in encrypted sessionStorage.
- **E. Inputs & Fields:** `Automatic on HTTP 401` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. API 401 परत देते. 2. Client एकच in-flight `/auth/refresh-token` call करते. 3. नवा token मिळाल्यास मूळ request retry होते; 401/403 असल्यास `notifyAuthExpired()`.
- **G. Immediate Effects (तातडीचा परिणाम):** Seamless continuation किंवा स्वच्छ logout.
- **H. Downstream Effects (पुढील परिणाम):** QueryClient cache साफ होते (auth expired वर).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Refresh token revoked असल्यास `/login` वर redirect.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Unit test `auth-401-recovery.test.tsx` तपासा.
- **M. Common Tester Mistakes:** Concurrent 401 वर अनेक refresh calls होतील अशी भीती (promise dedupe आहे).

---

## MOD-04: Dairy Dashboard & Realtime Monitoring (`DAIRY_ADMIN_OPS`)

### `DA-DASH-001` — Operational Overview KPI Cards

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:139-160, 622-725` | API: `GET /api/v1/dairy-admin/metrics, GET /api/v1/dashboard/summary` | Backend: `dairy-admin.routes.ts:308, dashboard.routes.ts:348` | DB: `TENANT: milk_collections, kiosk_shift_sessions, devices, customers` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मालकाला व मॅनेजरला आजचे एकूण दूध संकलन, किंमत, गाय/म्हैस विभागणी, active sessions, station health व exceptions एका नजरेत दाखवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager, Supervisor, Operator (scoped) | Backend/Route permission: `VIEW_DASHBOARD / collections:read / collections:view_all / collections:view_session / reports:dairy_read / VIEW_REPORTS`
- **D. Preconditions:** Online + authorized center assignment.
- **E. Inputs & Fields:** `Filters from DA-DASH-002` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. /dashboard उघडा. 2. KPI cards वर क्लिक करून संबंधित register/ledger/sessions/devices उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** PostgreSQL authoritative totals लोड होतात.
- **H. Downstream Effects (पुढील परिणाम):** 429 rate limit आल्यास polling थांबवून warning alert दाखवते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** 503 tenant DB unavailable -> error alert; zero fallback mock नाही.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Milk collection केल्यावर Dashboard totals जुळतात का ते तपासा.
- **M. Common Tester Mistakes:** Web UI cache ला authority मानणे — authority PostgreSQL आहे.

### `DA-DASH-002` — Multi-Filter Strip & Reset

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:534-614` | API: `Passes query params to metrics, centers/metrics, feed, sessions, participation, trends` | Backend: `dairy-admin.routes.ts` | DB: `TENANT: milk_collections, dairy_centers` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Center, Single Date/Range, Shift, Cow/Buffalo, व Transaction Status नुसार dashboard डेटा अचूक filter करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager, Supervisor | Backend/Route permission: `Authenticated Staff (center-bound locked)`
- **D. Preconditions:** Centers list लोड झालेली असावी (non-org-wide users साठी dropdown locked).
- **E. Inputs & Fields:** `centerId, dateMode (SINGLE/RANGE), businessDate / fromDate / toDate, shift, milkCategory, transactionStatus` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Center/Date/Shift/Milk/Status निवडा. 2. सर्व sections आपोआप refresh होतात. 3. "Reset Filters" ने मूळ स्थिती येते.
- **G. Immediate Effects (तातडीचा परिणाम):** React Query key बदलून ताजा डेटा येतो.
- **H. Downstream Effects (पुढील परिणाम):** Live SSE connection नव्या `centerId` वर reconnect होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Center-bound staff दुसरा centerId पाठवल्यास backend 403 CROSS_CENTER_ACCESS_DENIED.
- **K. Reversibility:** Reset Filters.
- **L. Human Verification Method:** COW filter लावल्यावर फक्त Cow liters दिसतात का व Reset ने सर्व परत येते का ते पहा.
- **M. Common Tester Mistakes:** Date Range निवडल्यावर Session Monitoring बदलते असे समजणे (Sessions नेहमी Single `selectedDate` वापरते!).

### `DA-DASH-003` — Realtime SSE Event Stream & Polling Fallback

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:120-127, useDairyAdminRealtimeEvents.ts:1-304` | API: `POST /api/v1/dairy-admin/events/ticket, GET /api/v1/dairy-admin/events?ticket=...` | Backend: `dairy-admin.routes.ts:215, 255` | DB: `CENTRAL: sse_ticket_redemptions; TENANT: dashboard_events_outbox` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Kiosk वरून नवे दूध संकलन/session/device event येताच page refresh न करता dashboard आपोआप अद्ययावत करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Admin / Staff | Backend/Route permission: `Dairy Staff roles (no query JWT)`
- **D. Preconditions:** Authenticated session + active org.
- **E. Inputs & Fields:** `Automatic (ticket-based SSE)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Mount वर short-lived ticket मागवला जातो. 2. EventSource `/events?ticket=...` उघडते. 3. Error आल्यास exponential backoff (2s->60s) व 30s polling fallback. 4. Event आल्यावर deduplicate करून React Query invalidate होते.
- **G. Immediate Effects (तातडीचा परिणाम):** LIVE SSE STREAM / CONNECTING / POLLING pill दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Metrics, centers, collections feed, sessions व stations auto-refresh होतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** 401/403 -> ERROR state (retry थांबते). 429 -> Retry-After प्रमाणे backoff.
- **K. Reversibility:** Unmount वर connection बंद होते.
- **L. Human Verification Method:** URL मध्ये access token जात नसून फक्त short-lived ticket जात असल्याचे Network tab मध्ये तपासा.
- **M. Common Tester Mistakes:** Event payload थेट totals मध्ये जोडला जातो असे समजणे (तो फक्त query invalidate करतो).

### `DA-DASH-004` — Customer Delivery Participation & Breakdown Table

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:200-210, 728-850` | API: `GET /api/v1/dairy-admin/participation` | Backend: `dairy-admin.routes.ts:1388` | DB: `TENANT: customers, milk_collections` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एकूण मंजूर शेतकऱ्यांपैकी किती शेतकऱ्यांनी आज दूध घातले व किती अजून बाकी आहेत हे ट्रॅक करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager, Supervisor | Backend/Route permission: `Same as DA-DASH-001`
- **D. Preconditions:** Approved active farmers असावेत.
- **E. Inputs & Fields:** `"View Delivered / Pending Farmers" toggle, tabs (ALL / DELIVERED / NOT_DELIVERED)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. 5 summary KPI cards पहा. 2. Button दाबून breakdown table उघडा (max 50 rows shown). 3. Tab बदलून Delivered किंवा Not Delivered यादी पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** PostgreSQL DISTINCT customer counts व यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None (Read-only).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list किंवा API error.
- **K. Reversibility:** Hide Customer Breakdown.
- **L. Human Verification Method:** Delivered + Not Delivered == Approved Active Customers हे जुळते का ते पहा.
- **M. Common Tester Mistakes:** Table मध्ये 50 पेक्षा जास्त शेतकरी असतील तर सर्व दिसतील असे समजणे (`.slice(0, 50)` hard cap आहे, pagination नाही!).

### `DA-DASH-005` — Date-Wise Milk Collection Trends Bar Chart

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:222-235, 853-888` | API: `GET /api/v1/reports/collection-trends` | Backend: `reports.routes.ts` | DB: `TENANT: milk_collections` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मागील 14 दिवसांतील (किंवा निवडलेल्या range मधील) गाय vs म्हैस संकलनाचा trend आलेखातून पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager | Backend/Route permission: `reports:dairy_read / reports:read / collections:view_all / billing:read`
- **D. Preconditions:** Collection trends permission.
- **E. Inputs & Fields:** `centerId, optional fromDate/toDate (RANGE mode)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Dashboard scroll करा. 2. Stacked BarChart वर hover करून tooltip पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Recharts bar graph दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** Read-only.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** डेटा नसल्यास "No collection trend points recorded".
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Range mode मध्ये तारखा बदलल्यावर chart update होतो का ते पहा.
- **M. Common Tester Mistakes:** KG आणि Liters वेगळे दाखवायचा नियम तपासा — येथे key फक्त `cowLiters`/`buffaloLiters` आहे.

### `DA-DASH-006` — Centre-Wise Live Overview Cards

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:162-171, 891-978` | API: `GET /api/v1/dairy-admin/centers/metrics` | Backend: `dairy-admin.routes.ts:592` | DB: `TENANT: dairy_centers, milk_collections, kiosk_shift_sessions, devices` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** अनेक collection centers असल्यास प्रत्येक center ची चालू session, intake, रक्कम, online/offline stations व pending sync एकाच जागी पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Multi-center Manager | Backend/Route permission: `Same as DA-DASH-001`
- **D. Preconditions:** किमान 1 center.
- **E. Inputs & Fields:** `Filter strip` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Centre-Wise Live Overview cards वाचा.
- **G. Immediate Effects (तातडीचा परिणाम):** प्रत्येक authorized center चे card दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** No centers -> empty state card.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Center-bound staff ला इतर center चे card दिसू नये.
- **M. Common Tester Mistakes:** Card वर क्लिक करून center filter होईल अशी अपेक्षा (cards clickable नाहीत).

### `DA-DASH-007` — Live Collection Activity Feed (PII Redacted)

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:173-184, 981-998` | API: `GET /api/v1/dairy-admin/collections/feed?limit=25` | Backend: `dairy-admin.routes.ts:780` | DB: `TENANT: milk_collections, customers` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सध्या चालू असलेल्या ताज्या 25 दूध संकलन नोंदी (नाव masked ठेवून) पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor | Backend/Route permission: `Same as DA-DASH-001`
- **D. Preconditions:** Authorized session.
- **E. Inputs & Fields:** `Filter strip` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Table मधील reference, वेळ, masked farmer नाव, FAT/SNF, दर, रक्कम, status, sync state तपासा.
- **G. Immediate Effects (तातडीचा परिणाम):** Recent 25 rows दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** SSE COLLECTION_ACCEPTED येताच auto-refresh होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** रिकामे असल्यास empty message.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Farmer चे पूर्ण नाव/मोबाईल leak न होता masked दिसते का ते तपासा.
- **M. Common Tester Mistakes:** हा संपूर्ण Register आहे असे समजणे (हा फक्त top 25 feed आहे).

### `DA-DASH-008` — Session Monitoring Table & Quick Action Buttons

- **A. Function Identity:** Module: `MOD-04` (Dairy Dashboard & Realtime Monitoring) | Screen: `Dashboard` | Route: `/dashboard` | Component/Ref: `Dashboard.tsx:186-198, 495-531, 1001-1020` | API: `GET /api/v1/dairy-admin/sessions` | Backend: `dairy-admin.routes.ts:962` | DB: `TENANT: kiosk_shift_sessions, collection_sessions, devices` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** आजच्या सकाळ/संध्याकाळ shift sessions ची स्थिती पाहण्यासाठी आणि वरच्या Refresh/Sessions/Station Health/Approvals बटनांनी जलद नेव्हिगेशनसाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Operator | Backend/Route permission: `Same as DA-DASH-001`
- **D. Preconditions:** Authenticated.
- **E. Inputs & Fields:** `Refresh, Sessions, Station Health, Approvals button clicks` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Session table पहा. 2. Refresh क्लिक करून metrics रिफ्रेश करा किंवा quick buttons ने संबंधित page उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Navigate किंवा manual refetch.
- **H. Downstream Effects (पुढील परिणाम):** Approvals button वर pending count दिसतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Sessions नसल्यास empty message.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** चारही quick buttons योग्य route (`/collection/sessions`, `/devices`, `/customers/approvals`) उघडतात का ते पहा.
- **M. Common Tester Mistakes:** Refresh बटन दाबल्यावर सर्व 6 queries refresh होतील अशी समजूत (ते फक्त `refetchMetrics()` करते!).

---

## MOD-05: Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements (`DAIRY_ADMIN_OPS`)

### `DA-PROFILE-001` — View Dairy Profile & AMC Summary Card

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `DairyProfile (PROFILE tab)` | Route: `/profile` | Component/Ref: `DairyProfile.tsx:160-176, 300-340` | API: `GET /api/v1/dairies/:id, GET /api/v1/dairies/:id/entitlement` | Backend: `dairies.routes.ts:1203, 1276` | DB: `CENTRAL: organizations, amc_subscriptions` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy चे अधिकृत नाव, code, फोन, ईमेल आणि AMC status/expiry पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Admin, Owner (इतर staff लाही route खुला आहे पण backend edit block करते) | Backend/Route permission: `Authenticated Staff (no extra permission check on /profile route!)`
- **D. Preconditions:** Authenticated session.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Dairy Profile" उघडा. 2. Left card वर माहिती आणि AMC status पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** liveEntitlement AuthContext मध्येही sync होते.
- **H. Downstream Effects (पुढील परिणाम):** None (Read-only).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** API fail झाल्यास AuthContext मधील cached नाव दिसते.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Profile मध्ये `hasOwnShop` setting कुठेही दाखवलेली नसल्याची नोंद घ्या (gap!).
- **M. Common Tester Mistakes:** `hasOwnShop` येथून बदलता येते असे समजणे — तशी कोणतीही सुविधा नाही.

### `DA-PROFILE-002` — Update Dairy Name, Phone, Email & Timezone

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `DairyProfile (PROFILE tab)` | Route: `/profile` | Component/Ref: `DairyProfile.tsx:222-241, 342-366` | API: `PATCH /api/v1/dairies/:id/config` | Backend: `dairies.routes.ts:1294` | DB: `CENTRAL & TENANT: organizations` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy चे नाव, संपर्क तपशील आणि अधिकृत operational timezone (उदा. Asia/Kolkata) central आणि tenant दोन्ही DB मध्ये अद्ययावत करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Primary Admin, Dairy Owner, Dairy Admin | Backend/Route permission: `Backend: SUPER_ADMIN, DAIRY_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER`
- **D. Preconditions:** वैध IANA timezone.
- **E. Inputs & Fields:** `name (required), businessPhone, businessEmail, timezone (select)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. माहिती बदला. 2. "Save Profile & Timezone" क्लिक करा. 3. Session refresh होऊन नवा timezone Header मध्ये दिसतो.
- **G. Immediate Effects (तातडीचा परिणाम):** Central व Tenant `organizations` table update होतो.
- **H. Downstream Effects (पुढील परिणाम):** Shift calculations, dashboard dates व reports मधील date formatting नव्या timezone नुसार चालते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Operator/Accountant ने submit केल्यास backend 403 देते (UI मध्ये button लपवलेले नाही!). Invalid timezone -> 400.
- **K. Reversibility:** पुन्हा edit करून बदलता येते.
- **L. Human Verification Method:** Save झाल्यावर Header मध्ये timezone बदलला का आणि page reload नंतर राहतो का ते पहा.
- **M. Common Tester Mistakes:** UI button दिसते म्हणजे सर्व staff edit करू शकतात असे समजणे (backend role check 403 देईल).

### `DA-PROFILE-003` — View & Update SNF Derivation Formula

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `DairyProfile (SNF tab)` | Route: `/profile?tab=SNF` | Component/Ref: `DairyProfile.tsx:178-183, 243-263, 370-430` | API: `GET/PUT /api/v1/settings/snf-formula` | Backend: `dairy-sales.routes.ts (snfFormulaRoutes)` | DB: `TENANT: snf_formula_configs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** CLR (Degree) आणि FAT पासून SNF काढण्याचे Richmond/IS 10083 सूत्र व temperature compensation Dairy नुसार versioned पद्धतीने ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Owner (MANAGE_SNF_FORMULA) | Backend/Route permission: `Backend: MANAGE_SNF_FORMULA`
- **D. Preconditions:** Active Dairy session.
- **E. Inputs & Fields:** `formulaName, clrDivisor, fatCoefficient, constantOffset, minValidClr, maxValidClr, referenceTempC, tempCorrectionPerC, enableTempCorrection` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "SNF Formula Config" tab उघडा. 2. Coefficients बदला; live equation preview पहा. 3. "Publish New SNF Formula Version" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** नवी version सक्रिय होते व जुनी history मध्ये जतन राहते.
- **H. Downstream Effects (पुढील परिणाम):** Collection Kiosk व backend SNF derivation हे नवीन सूत्र वापरतात (पुढील handshake नंतर).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अवैध coefficients किंवा permission नसल्यास 4xx error.
- **K. Reversibility:** नवीन version प्रकाशित करून जुने coefficients परत लावता येतात.
- **L. Human Verification Method:** Publish केल्यावर उजवीकडील "Formula Version History" मध्ये नवी आवृत्ती ACTIVE दिसली पाहिजे.
- **M. Common Tester Mistakes:** यामुळे जुन्या milk collections चे SNF बदलेल असे समजणे (जुन्या नोंदी immutable आहेत).

### `DA-PROFILE-004` — Configure Outward Dairy Milk Sales Rates

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `DairyProfile (SALES_RATES tab)` | Route: `/profile?tab=SALES_RATES` | Component/Ref: `DairyProfile.tsx:184-188, 265-281, 433-496` | API: `GET/POST /api/v1/sales/rates` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: dairy_sales_rate_configs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy ने बाहेर दूध विकताना (Special Debit RFID cards, Retail POS व Buyer Fresh Milk catalog साठी) शेतकरी खरेदी दरापेक्षा वेगळा विक्री दर ठरवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Owner (MANAGE_DAIRY_SALES_RATES) | Backend/Route permission: `Backend: MANAGE_DAIRY_SALES_RATES`
- **D. Preconditions:** Active session.
- **E. Inputs & Fields:** `milkCategory (COW/BUFFALO), pricingMode (FLAT_PER_LITER/QUALITY_FORMULA), ratePerLiter, effectiveFrom` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Dairy Sales Rates" tab उघडा. 2. Category, Mode, दर व Effective Date भरा. 3. "Activate Dairy Sale Rate" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** नवा sales rate ACTIVE होतो व उजव्या history मध्ये दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** CRITICAL: Buyer App मधील Fresh Milk (`DAIRY_MILK`) दर, Dairy Store मधील Read-Only Milk strip आणि Retail/Debit RFID विक्री दर येथूनच येतात! (`hasOwnShop=false` असतानाही हे स्वतंत्रपणे चालते!)
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** दर 0/negative किंवा permission नसल्यास error.
- **K. Reversibility:** नवीन दर प्रकाशित करून बदलता येते.
- **L. Human Verification Method:** Cow Milk दर set केल्यावर `/dairy-store/products` मधील Read-Only Milk strip मध्ये तो दर दिसतो का ते पहा.
- **M. Common Tester Mistakes:** हा शेतकऱ्यांचा खरेदी Rate Chart आहे असे समजणे (हे विक्रीचे दर आहेत).

### `DA-PROFILE-005` — Global/Center Measurement Capture & Shift Window Config

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `DairyProfile (MEASUREMENTS tab)` | Route: `/profile?tab=MEASUREMENTS` | Component/Ref: `DairyProfile.tsx:66-158, 499-725` | API: `GET/PUT /api/v1/dairies/:id/measurement-config` | Backend: `dairies.routes.ts:1453, 1493, DairyMeasurementConfigService.ts` | DB: `CENTRAL & TENANT: dairy_measurement_configs, organizations` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** FAT (कायम अनिवार्य), SNF आणि Degree (CLR) capture चालू/बंद व validation bounds, तसेच सकाळ-संध्याकाळ shift च्या वेळा Dairy-wide किंवा Center-wise ठरवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Primary Admin, Owner, Dairy Admin | Backend/Route permission: `Backend: SUPER_ADMIN, DAIRY_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER`
- **D. Preconditions:** Authenticated.
- **E. Inputs & Fields:** `centerId (optional override), snfEnabled, snfRequired, degreeEnabled, degreeRequired, morningShiftStartHour/EndHour, eveningShiftStartHour/EndHour, fatMin/Max, snfMin/Max, degreeMin/Max` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Measurement & Shifts" tab उघडा. 2. Scope (Org-wide किंवा specific Center) निवडा. 3. SNF/CLR toggles, वेळा आणि bounds भरा. 4. "Save Versioned Configuration" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** नवी version जतन होते. एखादा active rate chart बंद केलेल्या measurement वर अवलंबून असल्यास `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` warning व "Fix in Rate Charts" लिंक येते.
- **H. Downstream Effects (पुढील परिणाम):** Rate Chart builder, Vision OCR bounds, Collection App inputs आणि automatic Shift Scheduler यावर परिणाम होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** FAT बंद करता येत नाही (UI disabled + backend guard). Invalid shift hours -> 400.
- **K. Reversibility:** नवीन version जतन करून बदलता येते; जुनी history राहते.
- **L. Human Verification Method:** SNF बंद करताना जर active FAT_SNF rate chart असेल तर conflict warning दिसते का ते पहा.
- **M. Common Tester Mistakes:** Global config ने pricing axes ठरतात असे समजणे (Pricing axes प्रत्येक category च्या active rate chart ने स्वतंत्रपणे ठरतात).

### `DA-PROFILE-006` — Update Dairy Location Coordinates (No UI in Dairy Admin)

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `Backend Only / Gap` | Route: `N/A (No UI in Dairy Admin)` | Component/Ref: `None in DairyProfile.tsx` | API: `PATCH /api/v1/dairies/:id/location` | Backend: `dairies.routes.ts:2285` | DB: `CENTRAL: organizations (latitude, longitude, address)` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** Dairy चे lat/lng व पत्ता अद्ययावत करण्यासाठी (Nearby Dairy discovery साठी). Super Admin मध्ये picker आहे, Dairy Admin मध्ये नाही.
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Admin / Owner (API level) | Backend/Route permission: `SUPER_ADMIN, DAIRY_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER`
- **D. Preconditions:** Valid lat/lng (-90..90, -180..180).
- **E. Inputs & Fields:** `latitude, longitude, formattedAddress, district, state, pincode, villageLocality` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** Dairy Admin UI मध्ये कोणताही location editor नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** API द्वारे update होते.
- **H. Downstream Effects (पुढील परिणाम):** Customer App मधील nearby dairy discovery बदलते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अवैध lat/lng -> 400.
- **K. Reversibility:** पुन्हा PATCH करून बदलता येते.
- **L. Human Verification Method:** DairyProfile.tsx मध्ये location fields नसल्याचे तपासा.
- **M. Common Tester Mistakes:** Dairy Profile मध्ये map/pincode edit आहे असे समजणे.

### `DA-PROFILE-007` — Dairy Centers / Branches CRUD Management

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `Missing Feature` | Route: `N/A (No UI in Dairy Admin)` | Component/Ref: `Read-only api.centers.getAll() only` | API: `GET /api/v1/staff/centers (No POST/PATCH center route in Dairy Admin)` | Backend: `staff.routes.ts:236` | DB: `SHARED: dairy_centers` | Status: `NOT IMPLEMENTED`
- **B. Business Purpose (का आहे):** Dairy Admin ला नवीन शाखा/संकलन केंद्र तयार, edit किंवा बंद करण्याची सुविधा.
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Owner / Admin | Backend/Route permission: `Read-only for Dairy Admin`
- **D. Preconditions:** N/A
- **E. Inputs & Fields:** `N/A` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** Dairy Admin मध्ये Centers management screen नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** N/A
- **H. Downstream Effects (पुढील परिणाम):** Center dropdowns Super Admin किंवा DB मधून तयार झालेल्या centers वर अवलंबून राहतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A
- **K. Reversibility:** N/A
- **L. Human Verification Method:** Sidebar आणि App.tsx मध्ये `/centers` route नसल्याचे तपासा.
- **M. Common Tester Mistakes:** Dairy Admin नवीन branch उघडू शकतो असे समजणे.

### `DA-PROFILE-008` — hasOwnShop Visibility & Toggle (Read/Write Gap)

- **A. Function Identity:** Module: `MOD-05` (Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements) | Screen: `Gap` | Route: `/profile (missing)` | Component/Ref: `Missing from DairyProfile.tsx; read only via /dairy-store/access` | API: `No PATCH endpoint accepts hasOwnShop (blocked in dairy-store.routes.ts:149)` | Backend: `dairies.routes.ts:1900, 1294; dairy-store.routes.ts:149` | DB: `CENTRAL: organizations.has_own_shop (default FALSE)` | Status: `NEEDS BUSINESS CONFIRMATION`
- **B. Business Purpose (का आहे):** नवीन Dairy तयार करताना `hasOwnShop` boolean सेट होते, पण तयार केल्यानंतर ते बदलण्याची कोणतीही API/UI नाही (Super Admin किंवा Dairy Admin दोन्हीमध्ये नाही).
- **C. Users & Permissions:** कोण वापरू शकते: Super Admin / Dairy Owner | Backend/Route permission: `Super Admin at creation time ONLY`
- **D. Preconditions:** N/A
- **E. Inputs & Fields:** `N/A` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. सध्या फक्त Dairy creation (`POST /api/v1/dairies`) वेळी set होते. 2. Dairy Admin ला `/profile` मध्ये ती स्थिती दिसतही नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** Dairy तयार केल्यानंतर कायमस्वरूपी locked राहते.
- **H. Downstream Effects (पुढील परिणाम):** नंतर एखाद्या Dairy ने स्वतःचे दुकान सुरू केल्यास DB migration/manual SQL शिवाय enable करता येणार नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Client ने `hasOwnShop` पाठवले तर `FORGED_SHOP_FLAG_REJECTED` (403).
- **K. Reversibility:** UI/API ने बदलता येत नाही.
- **L. Human Verification Method:** DA-STORE व Section 9 analysis पहा.
- **M. Common Tester Mistakes:** `hasOwnShop=false` असल्यास Fresh Milk विक्री बंद होते असे समजणे — तसे नाही!

---

## MOD-06: Farmer / Customer Directory & Dossier (`DAIRY_ADMIN_OPS`)

### `DA-FARMER-001` — List, Search & Filter Farmers

- **A. Function Identity:** Module: `MOD-06` (Farmer / Customer Directory & Dossier) | Screen: `CustomerDirectory` | Route: `/customers/directory` | Component/Ref: `CustomerDirectory.tsx:31-93` | API: `GET /api/v1/customers?includeDeleted=...` | Backend: `customers.routes.ts` | DB: `TENANT: customers, rfid_cards, face_enrollments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy च्या सर्व नोंदणीकृत शेतकऱ्यांची यादी, milk category, face/RFID स्थिती, एकूण दूध आणि pending balance शोधण्यासाठी व पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Supervisor, Operator, Accountant, Registration Officer | Backend/Route permission: `customers:read`
- **D. Preconditions:** customers:read permission.
- **E. Inputs & Fields:** `searchTerm (name/code/phone/village), statusFilter (ALL/ACTIVE/SUSPENDED/DELETED), milkFilter (ALL/COW/BUFFALO), showDeleted checkbox` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Farmer Directory" उघडा. 2. Search/Filter वापरा. 3. "Include soft-deleted" toggle करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Client-side filtered table दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Dossier button ने `/customers/detail/:id` उघडते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** डेटा नसल्यास empty message.
- **K. Reversibility:** Filters clear करून मूळ यादी.
- **L. Human Verification Method:** Search, Status, Milk व includeDeleted तपासा.
- **M. Common Tester Mistakes:** या page वर "+ Add Farmer" button आहे असे समजणे (नवीन farmer फक्त Customer App/Kiosk मधून येतो व Approvals मध्ये approve होतो).

### `DA-FARMER-002` — Soft-Delete Farmer with Audit Reason

- **A. Function Identity:** Module: `MOD-06` (Farmer / Customer Directory & Dossier) | Screen: `CustomerDirectory` | Route: `/customers/directory` | Component/Ref: `CustomerDirectory.tsx:46-59, 313-331` | API: `POST /api/v1/customers/:id/soft-delete` | Backend: `customers.routes.ts` | DB: `TENANT: customers, customer_status_history, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** जुने आर्थिक व्यवहार, दूध संकलन व बिले न मिटवता (non-destructive) शेतकरी खाते तात्पुरते निष्क्रिय करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Owner (customers:delete) | Backend/Route permission: `customers:delete (NOTE: UI button NOT hidden by permission!)`
- **D. Preconditions:** सक्रिय farmer record.
- **E. Inputs & Fields:** `Mandatory deletion reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वरील Trash icon क्लिक करा. 2. Modal मध्ये कारण लिहा. 3. "Confirm Soft-Delete" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Customer soft-deleted होतो व list आणि dashboard summary invalidate होते.
- **H. Downstream Effects (पुढील परिणाम):** Collection Kiosk मध्ये शेतकरी inactive/blocked दिसतो; ऐतिहासिक ledger/bills सुरक्षित राहतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास backend 403.
- **K. Reversibility:** DA-FARMER-003 (Restore) ने परत सक्रिय करता येते.
- **L. Human Verification Method:** "Include soft-deleted" ON करून deleted row दिसते का व reason audit मध्ये आहे का ते पहा.
- **M. Common Tester Mistakes:** Soft-delete ने ledger/bills delete होतील असे समजणे.

### `DA-FARMER-003` — Restore Soft-Deleted Farmer

- **A. Function Identity:** Module: `MOD-06` (Farmer / Customer Directory & Dossier) | Screen: `CustomerDirectory` | Route: `/customers/directory` | Component/Ref: `CustomerDirectory.tsx:62-74, 333-346` | API: `POST /api/v1/customers/:id/restore` | Backend: `customers.routes.ts` | DB: `TENANT: customers, customer_status_history, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** चुकीने किंवा परत आलेल्या शेतकऱ्याचे soft-deleted खाते पुन्हा ACTIVE करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Owner | Backend/Route permission: `customers:delete / customers:update (UI button unguarded)`
- **D. Preconditions:** Include soft-deleted ON; row soft-deleted असावी.
- **E. Inputs & Fields:** `Confirmation` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Deleted row वर "Restore" क्लिक करा. 2. Confirm दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status परत ACTIVE होते.
- **H. Downstream Effects (पुढील परिणाम):** शेतकरी पुन्हा दूध घालण्यास व app वापरण्यास पात्र होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास 403.
- **K. Reversibility:** पुन्हा soft-delete करता येते.
- **L. Human Verification Method:** Restore नंतर default ACTIVE filter मध्ये शेतकरी दिसला पाहिजे.
- **M. Common Tester Mistakes:** जुन्या milk collections परत कराव्या लागतील अशी समजूत.

### `DA-FARMER-004` — Navigate to Pending Approvals

- **A. Function Identity:** Module: `MOD-06` (Farmer / Customer Directory & Dossier) | Screen: `CustomerDirectory` | Route: `/customers/directory` | Component/Ref: `CustomerDirectory.tsx:229-236` | API: `None` | Backend: `None` | DB: `None` | Status: `FULLY IMPLEMENTED – SOURCE VERIFIED`
- **B. Business Purpose (का आहे):** Directory मधून थेट प्रलंबित शेतकरी नोंदण्या तपासण्यासाठी shortcut.
- **C. Users & Permissions:** कोण वापरू शकते: Staff | Backend/Route permission: `customers:read`
- **D. Preconditions:** None.
- **E. Inputs & Fields:** `Button click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Review Pending Approvals" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** `/customers/approvals` उघडते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Approve permission नसल्यास RestrictedAccessView दिसू शकते.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Route navigation तपासा.
- **M. Common Tester Mistakes:** हे Add Farmer modal उघडेल असे समजणे.

### `DA-FARMER-005` — Farmer 360° Master Dossier (7 Tabs)

- **A. Function Identity:** Module: `MOD-06` (Farmer / Customer Directory & Dossier) | Screen: `CustomerDetail` | Route: `/customers/detail/:id` | Component/Ref: `CustomerDetail.tsx:39-483` | API: `GET /customers/:id, /collections/transactions, /ledger/entries, /bills, /feed/sales, /feed/repayments, /payments` | Backend: `Multiple routes` | DB: `TENANT: customers, face_enrollments, rfid_cards, milk_collections, ledger_entries, monthly_bills, feed_sales, feed_customer_repayments, customer_payments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एका शेतकऱ्याची वैयक्तिक माहिती, बँक तपशील, Face/RFID, दूध इतिहास, खता/लेजर, बिले, पशुखाद्य खरेदी व मिळालेले पेमेंट्स एकाच 360° Dossier मध्ये पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Staff (customers:read) | Backend/Route permission: `customers:read`
- **D. Preconditions:** वैध customerId.
- **E. Inputs & Fields:** `7 tabs: profile, biometrics, collections, ledger, bills, feed, payments` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Directory मधून "Dossier" दाबा. 2. प्रत्येक tab तपासा. 3. "Back to Customer Directory" ने परत या.
- **G. Immediate Effects (तातडीचा परिणाम):** प्रत्येक tab मध्ये संबंधित शेतकऱ्याचा filtered डेटा दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** PERFORMANCE NOTE: `allBills` आणि `allPayments` पूर्ण यादी आणून client-side `.filter(b => b.customerId === id)` केले जाते! तसेच 404 आल्यास infinite spinner दाखवू शकते (`if (isLoading || !customer)`!).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Invalid ID किंवा deleted/missing customer -> कायम "Loading customer master record..." spinner राहू शकतो (BUG candidate!).
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Tab 1–7 मधील आकडे इतर modules (Ledger/Billing/Feed) शी जुळतात का ते पहा.
- **M. Common Tester Mistakes:** ह्या page वरून farmer profile/bank edit करता येईल असे समजणे (edit UI नाही!).

### `DA-FARMER-006` — Suspend, Reactivate & Edit Farmer Profile (No UI)

- **A. Function Identity:** Module: `MOD-06` (Farmer / Customer Directory & Dossier) | Screen: `Backend/API Only` | Route: `N/A (No UI)` | Component/Ref: `api/index.ts:1071-1089 (unused in UI!)` | API: `POST /customers/:id/suspend, /reactivate; PATCH /customers/:id` | Backend: `customers.routes.ts` | DB: `TENANT: customers, customer_status_history` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** शेतकऱ्याचे नाव/गाव/दूध प्रकार/बँक बदलण्यासाठी किंवा तात्पुरते suspend/reactivate करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Owner | Backend/Route permission: `customers:update`
- **D. Preconditions:** API client.
- **E. Inputs & Fields:** `Profile fields / suspend reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** FE `api/index.ts` मध्ये functions आहेत पण कोणत्याही screen मध्ये वापरलेले नाहीत.
- **G. Immediate Effects (तातडीचा परिणाम):** UI नसल्याने web वापरकर्त्यास उपलब्ध नाही.
- **H. Downstream Effects (पुढील परिणाम):** Gap: Prompt 2/5 साठी नोंद.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Check `api/index.ts:1071-1089`.
- **M. Common Tester Mistakes:** Directory मधून farmer suspend/edit करता येते असे समजणे.

---

## MOD-07: Pending Approvals & Offline Reconciliation (`DAIRY_ADMIN_OPS`)

### `DA-APPROVAL-001` — List Pending Farmer Registrations

- **A. Function Identity:** Module: `MOD-07` (Pending Approvals & Offline Reconciliation) | Screen: `PendingApprovals` | Route: `/customers/approvals` | Component/Ref: `PendingApprovals.tsx:31-35, 111-228` | API: `GET /api/v1/customers/pending` | Backend: `customers.routes.ts` | DB: `TENANT: customer_registration_records` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Customer App किंवा Registration App मधून आलेल्या शेतकरी नोंदणी आपोआप सक्रिय न करता मानवी तपासणीसाठी यादी दाखवणे.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager | Backend/Route permission: `customers:approve OR customers:reconcile`
- **D. Preconditions:** Approve/reconcile permission.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Pending Approvals" उघडा. 2. नाव, मोबाईल, गाव, दूध प्रकार, face score व consent स्थिती पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** PENDING यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** DA-APPROVAL-002..004 साठी बेस.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** रिकामी असल्यास empty state.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Sidebar मधील badge संख्या आणि टेबल rows जुळतात का ते पहा.
- **M. Common Tester Mistakes:** Filter/search बार आहे असे समजणे (नाही!).

### `DA-APPROVAL-002` — Review Registration Dossier Modal

- **A. Function Identity:** Module: `MOD-07` (Pending Approvals & Offline Reconciliation) | Screen: `PendingApprovals` | Route: `/customers/approvals` | Component/Ref: `PendingApprovals.tsx:188-198, 294-441` | API: `Uses row data` | Backend: `N/A` | DB: `TENANT: customer_registration_records` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Approve/Reject करण्यापूर्वी उमेदवाराची profile, YuNet/SFace गुणवत्ता, consent timestamp व बँक खाते तपासण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Manager | Backend/Route permission: `customers:approve`
- **D. Preconditions:** Pending row उपलब्ध.
- **E. Inputs & Fields:** `"Review" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वरील "Review" क्लिक करा. 2. Profile, Biometric व Bank boxes वाचा.
- **G. Immediate Effects (तातडीचा परिणाम):** Detail modal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** Modal मधूनच Approve किंवा Reject करता येते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Face template नसल्यास "Not Enrolled" दिसते.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Raw face photo कुठेही दाखवले जात नसल्याचे तपासा (privacy rule).
- **M. Common Tester Mistakes:** Applicant चा चेहरा फोटो दिसेल अशी अपेक्षा.

### `DA-APPROVAL-003` — Approve Farmer Registration

- **A. Function Identity:** Module: `MOD-07` (Pending Approvals & Offline Reconciliation) | Screen: `PendingApprovals` | Route: `/customers/approvals` | Component/Ref: `PendingApprovals.tsx:66-85, 444-459` | API: `POST /api/v1/customers/:requestId/approve` | Backend: `customers.routes.ts` | DB: `TENANT: customers, customer_registration_records, face_enrollments, customer_ledger_accounts, audit_logs; CENTRAL: customer_dairy_memberships` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्याला अधिकृत Farmer Code देऊन दूध संकलन, ledger आणि Customer App पूर्ण प्रवेश देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager | Backend/Route permission: `customers:approve`
- **D. Preconditions:** PENDING registration request.
- **E. Inputs & Fields:** `Confirmation` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Approve" क्लिक करा. 2. ConfirmationModal मध्ये "Confirm & Activate Customer" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** अधिकृत Customer Code मिळतो; pending badge कमी होतो; directory व dashboard summary refresh होते.
- **H. Downstream Effects (पुढील परिणाम):** Collection Kiosk, Farmer Directory, Dashboard participation व Farmer App (`isApprovedFarmer`) तात्काळ सक्रिय होतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Duplicate mobile/conflict -> backend error alert.
- **K. Reversibility:** Approved झाल्यावर soft-delete करू शकतो.
- **L. Human Verification Method:** Approval नंतर शेतकरी `/customers/directory` आणि Kiosk sync मध्ये ACTIVE दिसतो का ते पहा.
- **M. Common Tester Mistakes:** Approve केल्यावर फक्त Web मध्येच दिसते असे समजणे — Central membership पण update होते.

### `DA-APPROVAL-004` — Reject Farmer Registration (Mandatory Reason)

- **A. Function Identity:** Module: `MOD-07` (Pending Approvals & Offline Reconciliation) | Screen: `PendingApprovals` | Route: `/customers/approvals` | Component/Ref: `PendingApprovals.tsx:88-107, 461-479` | API: `POST /api/v1/customers/:requestId/reject` | Backend: `customers.routes.ts` | DB: `TENANT: customer_registration_records, audit_logs; CENTRAL: customer_dairy_memberships` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** अयोग्य/अपूर्ण नोंदण्या स्पष्ट कारणासह नाकारण्यासाठी व audit मध्ये कारण जतन करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager | Backend/Route permission: `customers:approve / customers:reject`
- **D. Preconditions:** PENDING registration request.
- **E. Inputs & Fields:** `Mandatory rejection reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Review modal मधून "Reject Request" क्लिक करा. 2. कारण भरून "Confirm Rejection" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Request REJECTED होते व pending यादीतून जाते.
- **H. Downstream Effects (पुढील परिणाम):** शेतकऱ्याला login/access block (CUSTOMER_MEMBERSHIP_BLOCKED) होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** कारण रिकामे असल्यास confirm disable/error.
- **K. Reversibility:** पुन्हा नोंदणी करावी लागेल.
- **L. Human Verification Method:** Audit log मध्ये `CUSTOMER_REGISTRATION_REJECTED` कारणांसह दिसले पाहिजे.
- **M. Common Tester Mistakes:** Table row वर थेट Reject button आहे असे समजणे (ते फक्त Review modal मध्ये आहे).

### `DA-APPROVAL-005` — Resolve Offline Provisional Identity Conflict

- **A. Function Identity:** Module: `MOD-07` (Pending Approvals & Offline Reconciliation) | Screen: `PendingApprovals` | Route: `/customers/approvals` | Component/Ref: `PendingApprovals.tsx:37-62, 245-287, 481-522` | API: `GET /customers/reconciliations/conflicts, POST /customers/reconciliations/:id/resolve` | Backend: `customers.routes.ts, ReconcileProvisionalCustomerUseCase.ts` | DB: `TENANT: customer_offline_reconciliations, customers, milk_collections` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Offline kiosk मध्ये तात्पुरता नोंदवलेला शेतकरी आधीच्या नोंदणीकृत शेतकऱ्याशी conflict झाल्यास त्याचे योग्य canonical mapping करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Registration Officer | Backend/Route permission: `customers:reconcile / customers:approve`
- **D. Preconditions:** किमान 1 provisional conflict अस्तित्वात असावा.
- **E. Inputs & Fields:** `resolvedCustomerId (select from canonical farmers)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. पिवळ्या Conflict card मधील "Resolve Conflict" दाबा. 2. Canonical farmer निवडा. 3. "Confirm Canonical Mapping" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Conflict यादीतून नाहीसे होते.
- **H. Downstream Effects (पुढील परिणाम):** त्या provisional UUID वर अवलंबून असलेले offline milk intakes योग्य शेतकऱ्याला जोडले जातात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Farmer न निवडल्यास submit disabled.
- **K. Reversibility:** Audited reconciliation.
- **L. Human Verification Method:** Conflict resolve केल्यावर संबंधित milk collections योग्य Farmer Dossier मध्ये दिसतात का ते पहा.
- **M. Common Tester Mistakes:** नेहमीच पिवळा section दिसेल अशी अपेक्षा (conflicts > 0 असल्यासच दिसतो).

---

## MOD-08: Milk Buyer Management (`DAIRY_ADMIN_OPS`)

### `DA-BUYER-001` — List, Search & Filter Milk Buyers

- **A. Function Identity:** Module: `MOD-08` (Milk Buyer Management) | Screen: `BuyerManagement` | Route: `/customers/buyers` | Component/Ref: `BuyerManagement.tsx:86-90, 290-325` | API: `GET /api/v1/customers/buyers?search=&status=` | Backend: `dairy-buyers.routes.ts:196` | DB: `CENTRAL: customer_buyer_memberships, global_customer_identities` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** ताजे दूध आणि उपलब्ध उत्पादने विकत घेणाऱ्या ग्राहकांची (MILK_BUYER) यादी `hasOwnShop` काहीही असो तरी स्वतंत्रपणे पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `customers:buyer_read OR customers:buyer_manage`
- **D. Preconditions:** customers:buyer_read किंवा manage.
- **E. Inputs & Fields:** `searchTerm (name/mobile), statusFilter (ALL/ACTIVE/SUSPENDED/REVOKED)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Buyer Management" उघडा. 2. Search/Status filter वापरा. 3. "Refresh" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Masked mobile सह Buyer table दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None (Read-only).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** CROSS_DAIRY_FORBIDDEN (403) if forged orgId.
- **K. Reversibility:** Reset filter.
- **L. Human Verification Method:** `hasOwnShop=false` असतानाही "Buyer Management" menu दिसतो व ताजे दूध buyers व्यवस्थापित होतात का ते पहा.
- **M. Common Tester Mistakes:** Farmer आणि Buyer एकच यादी आहे असे समजणे (ते पूर्णपणे वेगळे आहेत; एकाच मोबाईलवर दोन्ही roles असू शकतात).

### `DA-BUYER-002` — Register New Milk Buyer (+ Add Buyer)

- **A. Function Identity:** Module: `MOD-08` (Milk Buyer Management) | Screen: `BuyerManagement` | Route: `/customers/buyers` | Component/Ref: `BuyerManagement.tsx:99-121, 143-159, 327-390` | API: `POST /api/v1/customers/buyers` | Backend: `dairy-buyers.routes.ts:144` | DB: `CENTRAL: global_customer_identities, customer_buyer_memberships, customer_buyer_membership_audit_events` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** फक्त नाव आणि 10-digit मोबाईल नंबर वापरून या Dairy साठी नवीन Milk Buyer नोंदवण्यासाठी (विद्यमान Farmer/Staff खाते बदलत नाही!).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `customers:buyer_manage`
- **D. Preconditions:** Active Dairy + customers:buyer_manage.
- **E. Inputs & Fields:** `fullName (min 2 chars, required), mobileNumber (10-digit Indian starting 6-9, required)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "+ Add Buyer" दाबा. 2. Full Name व Mobile भरा. 3. "Register Milk Buyer" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** नवीन buyer (201) किंवा आधीचा असल्यास idempotent duplicate सूचना (200 warning).
- **H. Downstream Effects (पुढील परिणाम):** हा buyer आता DFarm Customer Mobile App मध्ये Mobile + OTP ने MILK_BUYER म्हणून login करून ताजे दूध (+shop चालू असल्यास इतर उत्पादने) खरेदी करू शकतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अवैध mobile -> inline error. Role injection -> 403 ROLE_INJECTION_FORBIDDEN. Suspended dairy -> 403 ORG_SUSPENDED.
- **K. Reversibility:** Suspend (DA-BUYER-004) करता येते.
- **L. Human Verification Method:** Duplicate mobile टाकल्यावर duplicate warning येते आणि आधीच्या Farmer/Staff भूमिकेला धक्का लागत नाही का ते पहा.
- **M. Common Tester Mistakes:** Buyer ला Dairy Admin web मध्ये login मिळेल असे समजणे (web मध्ये MILK_BUYER blocked आहे).

### `DA-BUYER-003` — View Buyer Detail & Audit History Modal

- **A. Function Identity:** Module: `MOD-08` (Milk Buyer Management) | Screen: `BuyerManagement` | Route: `/customers/buyers` | Component/Ref: `BuyerManagement.tsx:92-97, 392-458` | API: `GET /api/v1/customers/buyers/:buyerMembershipId` | Backend: `dairy-buyers.routes.ts:221` | DB: `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Buyer ची OTP verification स्थिती व status बदलांचा संपूर्ण audit इतिहास पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `customers:buyer_read / manage`
- **D. Preconditions:** Buyer अस्तित्वात असावा.
- **E. Inputs & Fields:** `"View" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वरील "View" क्लिक करा. 2. Details व Audit History वाचा.
- **G. Immediate Effects (तातडीचा परिणाम):** Detail modal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** Read-only.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** दुसऱ्या Dairy चा buyerId -> 403 CROSS_DAIRY_FORBIDDEN.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Mobile नंबर masked (`+91 ******XXXX`) दिसतो का ते तपासा.
- **M. Common Tester Mistakes:** येथे buyer चा delivery address किंवा orders दिसतील असे समजणे.

### `DA-BUYER-004` — Suspend Milk Buyer

- **A. Function Identity:** Module: `MOD-08` (Milk Buyer Management) | Screen: `BuyerManagement` | Route: `/customers/buyers` | Component/Ref: `BuyerManagement.tsx:123-141, 460-515` | API: `POST /api/v1/customers/buyers/:id/suspend` | Backend: `dairy-buyers.routes.ts:258` | DB: `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कोणत्याही तक्रार किंवा review साठी Buyer ची MILK_BUYER सेवा तात्पुरती बंद करण्यासाठी (Farmer/Staff access सुरक्षित ठेवून).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `customers:buyer_manage`
- **D. Preconditions:** Buyer ACTIVE असावा.
- **E. Inputs & Fields:** `Optional reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Suspend" क्लिक करा. 2. ऐच्छिक कारण भरा. 3. "Confirm Suspend" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status SUSPENDED होते व BUYER_SUSPENDED audit नोंद होते.
- **H. Downstream Effects (पुढील परिणाम):** Buyer चा सक्रिय mobile session verifyBuyer मधून reject होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Cross-dairy -> 403.
- **K. Reversibility:** Reactivate (DA-BUYER-005).
- **L. Human Verification Method:** Audit modal मध्ये BUYER_SUSPENDED event दिसतो का ते पहा.
- **M. Common Tester Mistakes:** Suspend मुळे त्याच मोबाईलवरील Farmer खातेही बंद होईल अशी समजूत (होत नाही!).

### `DA-BUYER-005` — Reactivate Milk Buyer

- **A. Function Identity:** Module: `MOD-08` (Milk Buyer Management) | Screen: `BuyerManagement` | Route: `/customers/buyers` | Component/Ref: `BuyerManagement.tsx:123-141, 229-241` | API: `POST /api/v1/customers/buyers/:id/reactivate` | Backend: `dairy-buyers.routes.ts:302` | DB: `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Suspend किंवा Revoke केलेल्या Buyer ला पुन्हा या Dairy मधून खरेदी करण्याची परवानगी देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `customers:buyer_manage`
- **D. Preconditions:** Buyer SUSPENDED किंवा REVOKED असावा.
- **E. Inputs & Fields:** `Optional reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Reactivate" क्लिक करा. 2. "Confirm Reactivate" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status परत ACTIVE व BUYER_REACTIVATED audit event.
- **H. Downstream Effects (पुढील परिणाम):** Buyer पुन्हा Customer App मध्ये MILK_BUYER म्हणून login करू शकतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Cross-dairy -> 403.
- **K. Reversibility:** पुन्हा suspend करता येते.
- **L. Human Verification Method:** Status ACTIVE व audit entry तपासा.
- **M. Common Tester Mistakes:** नवीन buyer record तयार होईल अशी समजूत.

---

## MOD-09: Face Biometrics Lifecycle (`DAIRY_ADMIN_OPS`)

### `DA-BIO-001` — List Face Biometric Enrollments

- **A. Function Identity:** Module: `MOD-09` (Face Biometrics Lifecycle) | Screen: `FaceEnrollmentList` | Route: `/biometrics/face-enrollment` | Component/Ref: `FaceEnrollmentList.tsx:29-33, 62-177` | API: `GET /api/v1/identity/face/enrollments` | Backend: `biometric.routes.ts` | DB: `TENANT: face_enrollments, face_model_versions` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्यांच्या YuNet/SFace face templates ची गुणवत्ता, model version, consent आणि lifecycle स्थिती तपासण्यासाठी (raw photo leak न करता).
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Owner, Manager, Registration Officer, Operator | Backend/Route permission: `biometrics:manage OR customers:identify_face`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Face Biometrics" उघडा. 2. Quality score (<85% warning) व consent तपासा.
- **G. Immediate Effects (तातडीचा परिणाम):** Enrolled templates यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** API response मध्ये raw image किंवा embedding array नसल्याची खात्री करा.
- **M. Common Tester Mistakes:** Admin चेहरा फोटो पाहू शकतो अशी समजूत.

### `DA-BIO-002` — View Biometric Audit History Modal

- **A. Function Identity:** Module: `MOD-09` (Face Biometrics Lifecycle) | Screen: `FaceEnrollmentList` | Route: `/biometrics/face-enrollment` | Component/Ref: `FaceEnrollmentList.tsx:131-140, 224-243` | API: `Uses embedded auditLogs` | Backend: `biometric.routes.ts` | DB: `TENANT: face_enrollments / audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Template कधी enroll/re-enroll/revoke झाला याचा इतिहास पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Staff | Backend/Route permission: `biometrics:manage OR customers:identify_face`
- **D. Preconditions:** Record उपलब्ध.
- **E. Inputs & Fields:** `"History" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "History" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Audit timeline modal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** Read-only.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** सर्व events timestamps सह दिसतात का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-BIO-003` — Request Face Re-Enrollment

- **A. Function Identity:** Module: `MOD-09` (Face Biometrics Lifecycle) | Screen: `FaceEnrollmentList` | Route: `/biometrics/face-enrollment` | Component/Ref: `FaceEnrollmentList.tsx:36-47, 245-261` | API: `POST /api/v1/identity/face/enrollments/:id/re-enroll` | Backend: `biometric.routes.ts` | DB: `TENANT: face_re_enrollment_jobs, face_enrollments, customer_notifications` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कमी गुणवत्ता किंवा lighting मुळे kiosk वर ओळख अयशस्वी होत असल्यास शेतकऱ्याला पुन्हा face scan करण्याची विनंती पाठवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Owner, Manager, Registration Officer | Backend/Route permission: `biometrics:manage`
- **D. Preconditions:** Template status === APPROVED.
- **E. Inputs & Fields:** `Mandatory reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Re-Enroll" क्लिक करा. 2. कारण भरून "Dispatch Re-Enrollment Request" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Notification/re-enrollment job तयार होते.
- **H. Downstream Effects (पुढील परिणाम):** Farmer Mobile App ला update-face prompt मिळतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास 403 (UI button unguarded!).
- **K. Reversibility:** New scan नंतर status परत APPROVED.
- **L. Human Verification Method:** Customer App मध्ये re-enrollment prompt दिसतो का ते तपासा.
- **M. Common Tester Mistakes:** ह्या button ने web camera सुरू होईल अशी समजूत.

### `DA-BIO-004` — Revoke Biometric Template

- **A. Function Identity:** Module: `MOD-09` (Face Biometrics Lifecycle) | Screen: `FaceEnrollmentList` | Route: `/biometrics/face-enrollment` | Component/Ref: `FaceEnrollmentList.tsx:50-61, 263-279` | API: `POST /api/v1/identity/face/enrollments/:id/revoke` | Backend: `biometric.routes.ts` | DB: `TENANT: face_enrollments, biometric_retention_records, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** तक्रार, identity विवाद किंवा template सुरक्षेच्या कारणावरून face template त्वरित रद्द करून सर्व kiosks मधून काढून टाकण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Owner, Manager | Backend/Route permission: `biometrics:manage`
- **D. Preconditions:** Template status === APPROVED.
- **E. Inputs & Fields:** `Mandatory reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Ban icon क्लिक करा. 2. कारण भरा. 3. "Confirm Revocation" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status REVOKED होतो.
- **H. Downstream Effects (पुढील परिणाम):** Kiosk वर face scan चालणार नाही; शेतकऱ्याला RFID वापरावे लागेल.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास 403.
- **K. Reversibility:** नवीन face enrollment करावे लागते.
- **L. Human Verification Method:** Status REVOKED आणि History modal मध्ये नोंद तपासा.
- **M. Common Tester Mistakes:** शेतकऱ्याचे संपूर्ण खाते बंद होते असे समजणे (फक्त face template रद्द होते).

---

## MOD-10: RFID Card Registry & Dairy Debit Cards (`DAIRY_ADMIN_OPS`)

### `DA-RFID-001` — View Farmer Intake RFID Cards Tab

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:46-49, 439-449` | API: `GET /api/v1/rfid` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_cards, rfid_card_assignments, customers` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्यांना दिलेली सर्व दूध संकलन RFID smart cards व शेवटचा scan वेळ पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Supervisor, Operator, Registration Officer | Backend/Route permission: `rfid:manage OR rfid:manage_dairy_debit_cards`
- **D. Preconditions:** rfid:manage किंवा rfid:manage_dairy_debit_cards.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "RFID Card Registry" उघडा. 2. Farmer Intake RFID Cards tab पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Cards list लोड होते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Table मध्ये card UID, assigned farmer व last scanned दिसतात का ते पहा.
- **M. Common Tester Mistakes:** Desktop USB RFID reader ऑटो चालेल असे समजणे (banner नुसार Manual Entry Mode आहे).

### `DA-RFID-002` — Assign Farmer Intake RFID Card

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:24, 344-354, 474-518` | API: `POST /api/v1/rfid/assign` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_cards, rfid_card_assignments, rfid_card_audit_logs` | Status: `DISABLED UNINTENTIONALLY`
- **B. Business Purpose (का आहे):** नवीन RFID card UID एका शेतकऱ्याशी जोडण्यासाठी (दूध संकलन ओळखीसाठी).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Operator (intended) | Backend/Route permission: `BROKEN UI CHECK: MANAGE_RFID (Missing in PermissionService & shared-types!)`
- **D. Preconditions:** CRITICAL BUG: `RfidManagement.tsx:24` checks `hasPermission('MANAGE_RFID')`, जे `packages/shared-types/src/permissions.ts` व `PermissionService.ts` मध्ये अस्तित्वातच नाही व `rfid:manage` ला aliased ही नाही!
- **E. Inputs & Fields:** `cardUid (4–64 alphanumeric), customerId` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. सध्या "Assign Farmer Card" button सर्वच roles (PRIMARY_DAIRY_ADMIN सह!) साठी लपलेले राहते! 2. Fix झाल्यावर Modal उघडून UID आणि Farmer निवडावा लागेल.
- **G. Immediate Effects (तातडीचा परिणाम):** सध्या UI वरून वापरता येत नाही.
- **H. Downstream Effects (पुढील परिणाम):** Backend API कार्यरत आहे (`POST /rfid/assign`), पण UI bug मुळे blocked.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Token नसलेले `MANAGE_RFID` कधीच pass होत नाही; override देण्याचा प्रयत्नही PermissionService नाकारेल (no colon, not in catalog).
- **K. Reversibility:** Unassign / Mark Lost (त्याच bug ने प्रभावित!).
- **L. Human Verification Method:** Primary Dairy Admin ने `/rfid/cards` उघडल्यास "Assign Farmer Card" button दिसत नाही का हे तपासा.
- **M. Common Tester Mistakes:** Admin कडे permission नसेल असे समजणे — हा `MANAGE_RFID` vs `rfid:manage` key mismatch bug आहे!

### `DA-RFID-003` — Unassign Farmer RFID Card

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:24, 209-216` | API: `POST /api/v1/rfid/unassign` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_cards, rfid_card_assignments, rfid_card_audit_logs` | Status: `DISABLED UNINTENTIONALLY`
- **B. Business Purpose (का आहे):** शेतकऱ्याकडील RFID card काढून दुसऱ्यासाठी मोकळे करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Operator (intended) | Backend/Route permission: `BROKEN UI CHECK: MANAGE_RFID`
- **D. Preconditions:** Same `MANAGE_RFID` bug as DA-RFID-002.
- **E. Inputs & Fields:** `cardUid, customerId` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** Bug मुळे "Unassign" button लपलेले असते.
- **G. Immediate Effects (तातडीचा परिणाम):** UI मधून inaccessible.
- **H. Downstream Effects (पुढील परिणाम):** Backend API ready आहे.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Hidden by broken permission token.
- **K. Reversibility:** Re-assign.
- **L. Human Verification Method:** Row action मध्ये Unassign दिसत नसल्याचे verify करा.
- **M. Common Tester Mistakes:** फक्त inactive cards आहेत म्हणून button लपले आहे असे समजणे.

### `DA-RFID-004` — Mark Farmer RFID Card Lost

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:24, 217-227, 606-622` | API: `POST /api/v1/rfid/mark-lost` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_cards, rfid_card_audit_logs` | Status: `DISABLED UNINTENTIONALLY`
- **B. Business Purpose (का आहे):** हरवलेले किंवा खराब झालेले RFID card त्वरित LOST करून kiosk वर गैरवापर रोखण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Operator (intended) | Backend/Route permission: `BROKEN UI CHECK: MANAGE_RFID`
- **D. Preconditions:** Same `MANAGE_RFID` bug as DA-RFID-002.
- **E. Inputs & Fields:** `cardUid, mandatory loss reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** Bug मुळे "Mark Lost" button लपलेले असते.
- **G. Immediate Effects (तातडीचा परिणाम):** UI मधून inaccessible.
- **H. Downstream Effects (पुढील परिणाम):** Kiosk block होण्यासाठी critical security action पण UI bug मुळे बंद.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Hidden by broken permission token.
- **K. Reversibility:** नवीन replacement card issue करावे लागते.
- **L. Human Verification Method:** Row action तपासा.
- **M. Common Tester Mistakes:** None.

### `DA-RFID-005` — View & Issue Dairy Milk Debit RFID Cards

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:24, 51-55, 355-365, 520-604` | API: `GET /api/v1/rfid/dairy-debit, POST /api/v1/rfid/dairy-debit` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_cards, rfid_card_audit_logs` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** दूध विक्रीसाठी खास `DAIRY_MILK_DEBIT` RFID कार्डे जारी करून center scope, daily liter cap व linked customer debit सेट करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Owner (intended) | Backend/Route permission: `BROKEN UI CHECK for Issue: MANAGE_RFID (Read works!)`
- **D. Preconditions:** Tab उघडणे व यादी पाहणे चालते; पण "Issue Dairy Debit Card" button `canManageRfid` (`MANAGE_RFID`) मुळे लपलेले!
- **E. Inputs & Fields:** `cardUid, issuedLabel, holderName, assignedCenterId, maxDailyLiters, linkedCustomerId` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Dairy Milk Debit RFID Cards" tab उघडा. 2. यादी दिसते; Issue button bug मुळे लपलेले.
- **G. Immediate Effects (तातडीचा परिणाम):** Read-only list दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Collection kiosk मध्ये या कार्डाने दूध विक्री (debit) नोंद होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Issue button inaccessible due to `MANAGE_RFID` mismatch.
- **K. Reversibility:** Revoke / Reactivate.
- **L. Human Verification Method:** Tab उघडून List दिसते का व Issue button गायब आहे का ते पहा.
- **M. Common Tester Mistakes:** Revoke/Reactivate बटनांना मात्र `canManageRfid` guard लावलेले नाही (inconsistent!).

### `DA-RFID-006` — Revoke / Reactivate Dairy Debit RFID Card

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:290-318, 624-644` | API: `PATCH/POST /api/v1/rfid/dairy-debit/:cardId/status` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_cards, rfid_card_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** विशेष Dairy Milk Debit कार्ड तात्पुरते बंद किंवा पुन्हा सुरू करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager | Backend/Route permission: `Backend: rfid:manage_dairy_debit_cards (UI unguarded!)`
- **D. Preconditions:** Debit card अस्तित्वात असावे.
- **E. Inputs & Fields:** `status (REVOKED/ACTIVE), mandatory audit reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. DEBIT tab मधील Revoke/Reactivate दाबा. 2. कारण भरा व confirm करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Card status अद्ययावत होते.
- **H. Downstream Effects (पुढील परिणाम):** Revoked कार्डने kiosk वर दूध विक्री होत नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास backend 403.
- **K. Reversibility:** Reactivate/Revoke toggle.
- **L. Human Verification Method:** Reason भरल्यावर audit tab मध्ये नोंद येते का ते पहा.
- **M. Common Tester Mistakes:** UI मध्ये `BLOCKED`/`LOST` निवडण्याचा dropdown नाही (फक्त REVOKED/ACTIVE).

### `DA-RFID-007` — RFID Audit Trail Tab

- **A. Function Identity:** Module: `MOD-10` (RFID Card Registry & Dairy Debit Cards) | Screen: `RfidManagement` | Route: `/rfid/cards` | Component/Ref: `RfidManagement.tsx:57-61, 463-472` | API: `GET /api/v1/rfid/audit` | Backend: `rfid.routes.ts` | DB: `TENANT: rfid_card_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सर्व RFID card assign/unassign/lost/debit बदल कोणी व का केले हे तपासण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager | Backend/Route permission: `rfid:manage / read`
- **D. Preconditions:** Authorized.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "RFID Audit Trail" tab क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Immutable audit table दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Timestamp, UID, action व reason कॉलम तपासा.
- **M. Common Tester Mistakes:** None.

---

## MOD-11: Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy (`DAIRY_ADMIN_OPS`)

### `DA-LIVECOL-001` — Quick Farmer Search & RFID Auto-Select

- **A. Function Identity:** Module: `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | Screen: `LiveCollectionCounter` | Route: `/collection/live` | Component/Ref: `LiveCollectionCounter.tsx:136-147, 290-313` | API: `GET /api/v1/customers` | Backend: `customers.routes.ts` | DB: `TENANT: customers, rfid_cards` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Counter वर कोड, नाव, मोबाईल किंवा RFID UID टाकून शेतकरी झटपट निवडण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator, Supervisor, Admin, Owner | Backend/Route permission: `collections:intake`
- **D. Preconditions:** Online + collections:intake.
- **E. Inputs & Fields:** `searchCode text / dropdown selection` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Search मध्ये F-101/नाव/RFID टाका. 2. Exact RFID match असल्यास dropdown आपोआप निवडले जाते व method RFID_TAG होते.
- **G. Immediate Effects (तातडीचा परिणाम):** customerId सेट होते.
- **H. Downstream Effects (पुढील परिणाम):** Collection save करण्यासाठी आवश्यक.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Matches नसल्यास dropdown रिकामे.
- **K. Reversibility:** दुसरा शेतकरी निवडता येतो.
- **L. Human Verification Method:** Exact RFID UID टाइप करून auto-select तपासा.
- **M. Common Tester Mistakes:** Search बदलल्याने `idMethod` आपोआप MANUAL_SEARCH ला reset होईल असे समजणे (होत नाही).

### `DA-LIVECOL-002` — Live Server Rate Preview

- **A. Function Identity:** Module: `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | Screen: `LiveCollectionCounter` | Route: `/collection/live` | Component/Ref: `LiveCollectionCounter.tsx:93-134, 369-384` | API: `POST /api/v1/rate-charts/preview` | Backend: `rate-charts.routes.ts` | DB: `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** नोंद सेव्ह करण्यापूर्वी active rate chart नुसार ₹/L दर व एकूण देय रक्कम server कडून अचूक मोजून दाखवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator, Admin | Backend/Route permission: `collections:intake`
- **D. Preconditions:** Online + qty > 0 + fat 1.0–15.0 + active rate chart.
- **E. Inputs & Fields:** `milkCategory, fat, snf (optional), degreeValue/clr (optional), volume, centerId` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Cow/Buffalo निवडा. 2. Qty व FAT (+SNF/CLR) भरा. 3. 300ms debounce नंतर server preview दिसते.
- **G. Immediate Effects (तातडीचा परिणाम):** ₹/L दर व Payable रक्कम व axesMode दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** Save करताना backend पुन्हा स्वतः rate मोजते (client trust नाही).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Rate chart नसल्यास किंवा axes mismatch असल्यास amber error संदेश.
- **K. Reversibility:** Values बदलताच परत मोजते.
- **L. Human Verification Method:** Network मध्ये POST /rate-charts/preview response UI शी जुळतो का ते पहा.
- **M. Common Tester Mistakes:** Rate preview मध्ये `fatOffset`/`snfOffset` software offset वापरले जात नाही — पण save करताना वापरले जाते!! (DISCREPANCY!)

### `DA-LIVECOL-003` — Submit Milk Collection & Post to Ledger

- **A. Function Identity:** Module: `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | Screen: `LiveCollectionCounter` | Route: `/collection/live` | Component/Ref: `LiveCollectionCounter.tsx:151-196, 336-394` | API: `POST /api/v1/collections/intake` | Backend: `collections.routes.ts, MilkIntakeUseCases.ts` | DB: `TENANT: milk_collections, collection_weight_readings, collection_quality_readings, ledger_transactions, ledger_entries, customer_ledger_accounts, dashboard_events_outbox` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्याचे दूध थेट web counter वरून idempotency की सह नोंदवून त्यांच्या खात्यात (ledger) तात्काळ credit जमा करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator, Supervisor, Center Manager, Admin, Owner | Backend/Route permission: `collections:intake`
- **D. Preconditions:** Online + active farmer + active rate chart + compatible measurement config.
- **E. Inputs & Fields:** `customerId, milkCategory, weightLiters (>=0.1), fatPercentage (1.5–15), snfPercentage?, clrDensity?, identificationMethod, provenance, idempotencyKey` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Form भरा. 2. "Save Milk Collection & Post to Ledger" क्लिक करा. 3. Backend atomic transaction मध्ये rate मोजून milk_collections + ledger credit नोंदवते.
- **G. Immediate Effects (तातडीचा परिणाम):** Receipt क्रमांक व नवीन ledger balance alert मध्ये दिसतो; form साफ होते.
- **H. Downstream Effects (पुढील परिणाम):** Milk Collection Register, Farmer Portal, Dashboard SSE feed, Reports, Billing व Milk Tank receipt यांवर परिणाम होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Offline -> fail-closed (no localStorage queue!). Active rate chart नसल्यास 4xx. Duplicate idempotency -> safe replay.
- **K. Reversibility:** थेट delete नाही; Register मधून non-destructive Adjustment (DA-COLLREG-003) करावे लागते.
- **L. Human Verification Method:** Save नंतर Register, Ledger आणि Dashboard वर तीच रक्कम दिसते का ते तपासा.
- **M. Common Tester Mistakes:** Idempotency key मध्ये random UUID असल्याने double-submit कधी कधी वेगळी key बनवू शकतो — काळजीपूर्वक तपासा (Prompt 3!).

### `DA-LIVECOL-004` — ESP32 BLE GATT Gateway Pairing & Raw Frame Parser

- **A. Function Identity:** Module: `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | Screen: `LiveCollectionCounter (HARDWARE tab)` | Route: `/collection/live` | Component/Ref: `LiveCollectionCounter.tsx:198-262, 415-485` | API: `Web Bluetooth API (Nordic UART 6e400001...)` | Backend: `Shared parser @dfarm/shared-types` | DB: `In-memory React state only (last 25 frames)` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** EKOMILK Ultra किंवा MILKANA KAM98-2A मशीनमधून MAX3232 + ESP32 BLE द्वारे आलेले ASCII/Hex reading आपोआप FAT/SNF/CLR मध्ये भरण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator / Admin (Chrome Android/Desktop) | Backend/Route permission: `collections:intake`
- **D. Preconditions:** Web Bluetooth support असलेला Chrome browser + ESP32 BLE device.
- **E. Inputs & Fields:** `BLE pair button, analyzerModel (EKOMILK_ULTRA/MILKANA_KAM98_2A/GENERIC_ASCII), baudRate, sampleFrameInput` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "AMCU / BLE Diagnostics" tab उघडा. 2. "Pair ESP32 BLE Gateway" किंवा manual sample frame देऊन "Capture & Parse Frame" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Decoded FAT/SNF/CLR आपोआप Collection form मध्ये भरले जाते व Hex raw buffer मध्ये दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Save करताना `rawAnalyzerFrame` व `fatSource: MACHINE` provenance पाठवले जाते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Web Bluetooth नसलेल्या browser मध्ये UNSUPPORTED error. Parsers UI warning नुसार EXPERIMENTAL / unverified on physical hardware.
- **K. Reversibility:** Disconnect / reload.
- **L. Human Verification Method:** Manual sample frame `FAT=04.50 SNF=08.60 CLR=29.2` parse करून Counter form मध्ये values आल्या का ते पहा.
- **M. Common Tester Mistakes:** Raw RS232 ला थेट ESP32 GPIO जोडायचा प्रयत्न करणे (MAX3232 level shifter अनिवार्य!).

### `DA-LIVECOL-005` — Digital Scale Stability & Tare Guard Test

- **A. Function Identity:** Module: `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | Screen: `LiveCollectionCounter (HARDWARE tab)` | Route: `/collection/live` | Component/Ref: `LiveCollectionCounter.tsx:218-231, 470-485` | API: `Client-side shared parser parseScaleFrameWithGuards` | Backend: `scaleAdapter.ts` | DB: `In-memory buffer` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** वजनकाट्याचे unstable किंवा tare-adjusted reading तपासून फक्त स्थिर net weight स्वीकारण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator / Admin | Backend/Route permission: `collections:intake`
- **D. Preconditions:** None.
- **E. Inputs & Fields:** `tareWeight, scaleSampleInput (e.g. ST,GS,+0012.50,KG)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Tare आणि sample frame भरा. 2. "Validate & Apply Scale Frame" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Valid असल्यास Counter मधील weight field भरले जाते.
- **H. Downstream Effects (पुढील परिणाम):** Provenance `weightSource: MACHINE` सेट होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Unstable/malformed frame -> warning alert.
- **K. Reversibility:** Edit weight manually.
- **L. Human Verification Method:** Sample frame ने net weight = raw - tare येते का ते पहा.
- **M. Common Tester Mistakes:** हे प्रत्यक्ष USB/RS232 serial scale शी आपोआप जोडलेले आहे असे समजणे (web मध्ये sample test input आहे; प्रत्यक्ष BLE/hardware collection app मध्ये आहे).

### `DA-LIVECOL-006` — Calibration Policy & App Software Offsets

- **A. Function Identity:** Module: `MOD-11` (Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy) | Screen: `LiveCollectionCounter (CALIBRATION tab)` | Route: `/collection/live` | Component/Ref: `LiveCollectionCounter.tsx:501-521` | API: `Client-side state (applied at DA-LIVECOL-003 submit)` | Backend: `hardware/amcuAdapter.ts capabilities` | DB: `None (Session memory only — NOT persisted!)` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** मशीनच्या EEPROM ला धक्का न लावता App स्तरावर FAT/SNF तात्पुरते offset लावण्यासाठी आणि unverified hardware calibration protocols ब्लॉक ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin / Operator | Backend/Route permission: `collections:intake`
- **D. Preconditions:** None.
- **E. Inputs & Fields:** `fatOffset, snfOffset` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Calibration Policy" tab उघडा. 2. Capability status व blocker reasons वाचा. 3. App Software Offset सेट करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Counter form मध्ये warning banner दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Collection save करताना offset लागू होते (पण Rate Preview मध्ये होत नाही — BUG/GAP!).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Page refresh केल्यावर offset 0 होतो (not persisted, not audited separately!).
- **K. Reversibility:** 0 वर reset करा.
- **L. Human Verification Method:** Offset सेट करून save करताना effectiveFat बदलते का ते तपासा.
- **M. Common Tester Mistakes:** यामुळे प्रत्यक्ष EKOMILK मशीन calibrate होते असे समजणे (त्यासाठी `/devices` मधील EkomilkCalibrationPanel आहे).

---

## MOD-12: Collection Sessions (`DAIRY_ADMIN_OPS`)

### `DA-SESSION-001` — List Shift Collection Sessions

- **A. Function Identity:** Module: `MOD-12` (Collection Sessions) | Screen: `CollectionSessions` | Route: `/collection/sessions` | Component/Ref: `CollectionSessions.tsx:28-31, 175-184` | API: `GET /api/v1/collections/sessions` | Backend: `collections.routes.ts` | DB: `TENANT: collection_sessions / kiosk_shift_sessions, devices` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सर्व सकाळ व संध्याकाळ shift sessions ची नोंद, एकूण लिटर, रक्कम व LIVE/CLOSED स्थिती पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor, Operator | Backend/Route permission: `sessions:manage OR collections:read OR collections:intake`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `None (no filters/search)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Collection Sessions" उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Sessions table लोड होते.
- **H. Downstream Effects (पुढील परिणाम):** Reconcile किंवा Close actions.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty state.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Dashboard मधील session संख्या व येथे जुळते का ते पहा.
- **M. Common Tester Mistakes:** येथून नवीन Shift Session उघडता येईल असे समजणे (Open Session button नाही — ते Kiosk/Scheduler करते).

### `DA-SESSION-002` — Reconcile Session Detail Modal

- **A. Function Identity:** Module: `MOD-12` (Collection Sessions) | Screen: `CollectionSessions` | Route: `/collection/sessions` | Component/Ref: `CollectionSessions.tsx:125-134, 187-247` | API: `Uses loaded row` | Backend: `N/A` | DB: `TENANT: collection_sessions` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एका shift मधील एकूण लिटर, रक्कम, avg FAT/SNF, operator, device व cloud sync status पडताळण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Supervisor | Backend/Route permission: `sessions:manage / collections:read`
- **D. Preconditions:** Session row उपलब्ध.
- **E. Inputs & Fields:** `"Reconcile" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Reconcile" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Modal मध्ये तपशील दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** Close Dossier.
- **L. Human Verification Method:** Avg FAT/SNF आणि Cow+Buffalo = Total जुळते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SESSION-003` — Close Open Collection Session

- **A. Function Identity:** Module: `MOD-12` (Collection Sessions) | Screen: `CollectionSessions` | Route: `/collection/sessions` | Component/Ref: `CollectionSessions.tsx:34-48, 250-264` | API: `POST /api/v1/collections/sessions/:id/close` | Backend: `collections.routes.ts, ShiftSessionUseCases.ts` | DB: `TENANT: collection_sessions / kiosk_shift_sessions, dashboard_events_outbox` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** चालू shift चे totals final करून ते shift lock करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Operator | Backend/Route permission: `Backend: sessions:manage / sessions:close (UI unguarded!)`
- **D. Preconditions:** Session status === OPEN.
- **E. Inputs & Fields:** `Confirmation` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. OPEN row वरील "Close" दाबा. 2. "Finalize & Close Shift" confirm करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status CLOSED होते व Dashboard summary invalidate होते.
- **H. Downstream Effects (पुढील परिणाम):** Kiosk ला त्या shift वर नवीन intake थांबते व SSE SESSION_CLOSED event जाते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** आधीच closed किंवा permission नसल्यास error.
- **K. Reversibility:** UI मध्ये reopen button नाही.
- **L. Human Verification Method:** Close नंतर badge "CLOSED" होते का ते पहा.
- **M. Common Tester Mistakes:** Close केल्यावर पुन्हा edit/reopen करता येते असे समजणे.

### `DA-SESSION-004` — Manual Open Collection Session (Not in Web Admin)

- **A. Function Identity:** Module: `MOD-12` (Collection Sessions) | Screen: `Missing Feature` | Route: `N/A` | Component/Ref: `Absent in CollectionSessions.tsx` | API: `Backend kiosk/scheduler handles session open` | Backend: `ShiftSessionScheduler.ts` | DB: `TENANT: kiosk_shift_sessions` | Status: `NOT IMPLEMENTED`
- **B. Business Purpose (का आहे):** Web Dairy Admin मधून स्वतः नवीन morning/evening session उघडण्याची सुविधा नाही (Collection App व ShiftSessionScheduler वर अवलंबून).
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Admin / Operator | Backend/Route permission: `sessions:open`
- **D. Preconditions:** N/A
- **E. Inputs & Fields:** `N/A` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** N/A
- **G. Immediate Effects (तातडीचा परिणाम):** N/A
- **H. Downstream Effects (पुढील परिणाम):** N/A
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A
- **K. Reversibility:** N/A
- **L. Human Verification Method:** CollectionSessions.tsx मध्ये Open button नसल्याचे तपासा.
- **M. Common Tester Mistakes:** None.

---

## MOD-13: Milk Collection & Dairy Sales Register (`DAIRY_ADMIN_OPS`)

### `DA-COLLREG-001` — List, Search & Filter Farmer Milk Intakes

- **A. Function Identity:** Module: `MOD-13` (Milk Collection & Dairy Sales Register) | Screen: `MilkCollectionRegister` | Route: `/collection/register` | Component/Ref: `MilkCollectionRegister.tsx:52-56, 84-96, 315-353` | API: `GET /api/v1/collections/transactions` | Backend: `collections.routes.ts` | DB: `TENANT: milk_collections, customers` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सर्व शेतकरी दूध संकलनाच्या सविस्तर नोंदी (measurement provenance व दर chart version सह) शोधण्यासाठी व तपासण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor, Operator, Accountant | Backend/Route permission: `collections:read OR collections:intake OR collections:view_all`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `searchCustomer, categoryFilter (ALL/COW/BUFFALO), shiftFilter (ALL/MORNING/EVENING)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Register उघडा. 2. Farmer Procurement tab मध्ये search/filter वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Filtered transactions यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Receipt व Adjust actions.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Src: M/M/M (Machine vs Manual provenance) आणि null values `—` म्हणून दिसतात का ते पहा.
- **M. Common Tester Mistakes:** Export CSV/PDF बटन इथे आहे असे समजणे (ते `/reports` मध्ये आहे).

### `DA-COLLREG-002` — View Intake Receipt Modal (Provenance & Timestamps)

- **A. Function Identity:** Module: `MOD-13` (Milk Collection & Dairy Sales Register) | Screen: `MilkCollectionRegister` | Route: `/collection/register` | Component/Ref: `MilkCollectionRegister.tsx:180-189, 381-482` | API: `Uses loaded row` | Backend: `N/A` | DB: `TENANT: milk_collections, collection_adjustments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एखाद्या नोंदीची संपूर्ण तांत्रिक माहिती (deviceCapturedAt vs serverReceivedAt, manual override, adjustment diff) पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Supervisor, Accountant | Backend/Route permission: `collections:read`
- **D. Preconditions:** Transaction उपलब्ध.
- **E. Inputs & Fields:** `"Receipt" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Receipt" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Receipt modal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Manual override किंवा adjustment असल्यास amber box दिसतो का ते पहा.
- **M. Common Tester Mistakes:** इथून थेट प्रिंट PDF निघेल असे समजणे (Print button नाही!).

### `DA-COLLREG-003` — Non-Destructive Collection Weight Adjustment

- **A. Function Identity:** Module: `MOD-13` (Milk Collection & Dairy Sales Register) | Screen: `MilkCollectionRegister` | Route: `/collection/register` | Component/Ref: `MilkCollectionRegister.tsx:64-82, 485-535` | API: `POST /api/v1/collections/transactions/:id/adjust` | Backend: `collections.routes.ts` | DB: `TENANT: milk_collections, collection_adjustments, ledger_transactions, ledger_entries, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मूळ नोंद नष्ट न करता वजन दुरुस्त करणे आणि आपोआप शेतकऱ्याच्या लेजरमध्ये adjusting credit/debit पोस्ट करणे.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager, Supervisor (collections:adjust) | Backend/Route permission: `Backend: collections:adjust (UI button unguarded!)`
- **D. Preconditions:** Active transaction.
- **E. Inputs & Fields:** `newWeight (>0), adjustReason (min 5 chars, mandatory)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Adjust" दाबा. 2. Corrected weight व कारण भरा. 3. "Apply Audited Correction" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Audited diff जतन होतो; transactions, ledger व dashboard invalidate होतात.
- **H. Downstream Effects (पुढील परिणाम):** Customer Ledger balance, Billing totals व Reports यावर तात्काळ परिणाम.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Reason < 5 chars -> error; permission नसल्यास backend 403.
- **K. Reversibility:** पुन्हा नवीन adjustment करता येते (जुने कायम audit मध्ये राहतात).
- **L. Human Verification Method:** Adjust केल्यावर Ledger मध्ये नवीन difference entry आली का आणि मूळ वजन Receipt modal मध्ये जतन आहे का ते पहा.
- **M. Common Tester Mistakes:** येथे FAT/SNF पण बदलता येते असे समजणे (UI मध्ये फक्त Weight बदलता येते!).

### `DA-COLLREG-004` — View Dairy Sales / RFID Debit Tab

- **A. Function Identity:** Module: `MOD-13` (Milk Collection & Dairy Sales Register) | Screen: `MilkCollectionRegister` | Route: `/collection/register` | Component/Ref: `MilkCollectionRegister.tsx:58-62, 207-263, 286-294, 368-378` | API: `GET /api/v1/sales` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: dairy_milk_sales, dairy_sales_ledger_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Special Dairy Debit RFID कार्डाद्वारे झालेल्या दूध विक्रीची नोंद शेतकरी संकलनापासून पूर्णपणे वेगळी पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `sales:read / collections:read`
- **D. Preconditions:** Active session.
- **E. Inputs & Fields:** `"Dairy Sales / RFID Debit" tab` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Tab बदलून Dairy Sales यादी पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** RFID debit विक्रीची यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None (Read-only).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Milk Procurement totals मध्ये या विक्रीचे लिटर मिसळले जात नाहीत याची खात्री करा.
- **M. Common Tester Mistakes:** Search/category/shift filters ह्या tab वर पण चालतात असे समजणे (ते फक्त INTAKE tab ला लागू होतात!).

---

## MOD-14: Quality Analytics (HIDDEN ROUTE) (`DAIRY_ADMIN_OPS`)

### `DA-QUAL-001` — Fat/SNF Line Chart & Sensor Readings Table

- **A. Function Identity:** Module: `MOD-14` (Quality Analytics (HIDDEN ROUTE)) | Screen: `QualityAnalytics (Hidden)` | Route: `/quality/analytics` | Component/Ref: `QualityAnalytics.tsx:28-210, App.tsx:266` | API: `GET /api/v1/collections/quality/readings` | Backend: `collections.routes.ts` | DB: `TENANT: collection_quality_readings, milk_collections` | Status: `INACCESSIBLE`
- **B. Business Purpose (का आहे):** Lactometer व ultrasonic analyzer कडून आलेल्या Fat/SNF/CLR आणि adulteration sensor चा trend पाहण्यासाठी; पण याचे link Sidebar मध्ये नसल्याने ते सामान्य वापरकर्त्यांसाठी लपलेले आहे.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Supervisor (via direct URL only) | Backend/Route permission: `collections:read OR collections:view_all OR reports:dairy_read`
- **D. Preconditions:** Direct navigation to `/quality/analytics`.
- **E. Inputs & Fields:** `filterCat (ALL / COW / BUFFALO)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Address bar मध्ये `/quality/analytics` टाका. 2. Line chart व readings table पहा. 3. Category filter वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Real quality readings व LineChart दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** None (Read-only).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Table filter होतो पण `chartData` filter होत नाही (MINOR BUG: Line 43 uses `readings`, not `filteredReadings`!). तसेच YAxis domain hardcoded `[3.0, 10.0]` आहे (CLR वेगळा plot होत नाही).
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Sidebar मध्ये link नाही पण direct URL ने page उघडते का ते पहा.
- **M. Common Tester Mistakes:** Sidebar मध्ये दिसत नाही म्हणून code नाही असे समजणे.

---

## MOD-15: Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder (`DAIRY_ADMIN_OPS`)

### `DA-RATE-001` — List Existing Rate Charts & Active Cow/Buffalo Overview

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement (EXISTING)` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:450-470, 2260, 2450-2530` | API: `GET /api/v1/rate-charts, GET /api/v1/staff/centers, GET /api/v1/dairies/:id/measurement-config` | Backend: `rate-charts.routes.ts` | DB: `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Cow व Buffalo साठी सध्या कोणता दर तक्ता (axesMode: FAT_ONLY / FAT_SNF / FAT_SNF_DEGREE) ACTIVE, DRAFT, SUBMITTED किंवा APPROVED आहे हे पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व Staff (view), Maker/Checker/Publisher (actions) | Backend/Route permission: `VIEW_RATE_CHARTS / rate_charts:read / rate_charts:manage`
- **D. Preconditions:** VIEW_RATE_CHARTS permission.
- **E. Inputs & Fields:** `Mode switch tabs (A/B/C/D), Inspect Matrix click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Milk Rate Charts" उघडा. 2. Mode A "Existing Rate Charts" मध्ये active Cow/Buffalo cards आणि यादी पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Active, draft, submitted व archived charts दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** Measurement config शी mismatch असल्यास Quick-Fix banner दिसते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** 503/403 error handling.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Cow आणि Buffalo चे axes स्वतंत्रपणे दाखवले जातात का ते पहा.
- **M. Common Tester Mistakes:** दोन्ही Cow व Buffalo साठी एकच pricing axis असायला हवा अशी समजूत (स्वतंत्र असू शकतात!).

### `DA-RATE-002` — Inspect Persisted Rate Matrix Modal

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:633, 2469, 2514, 4427` | API: `GET /api/v1/rate-charts/:versionId/cells` | Backend: `rate-charts.routes.ts` | DB: `TENANT: rate_chart_cells` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Save झालेल्या rate chart चे प्रत्येक FAT/SNF/CLR cell मधले अचूक ₹/L दर पडताळण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Viewers / Checkers / Publishers | Backend/Route permission: `VIEW_RATE_CHARTS`
- **D. Preconditions:** Rate chart अस्तित्वात असावा.
- **E. Inputs & Fields:** `"Inspect" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Card किंवा row वरून Inspect modal उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Matrix grid लोड होते.
- **H. Downstream Effects (पुढील परिणाम):** Read-only.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Cells नसल्यास formula info दाखवते.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Preview दर (DA-RATE-008) या cell दराशी जुळतो का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-RATE-003` — Create / Edit Draft Rate Chart (Manual Grid or Formula)

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement (MANUAL_MATRIX)` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:915, 947, 2165, 2270, 2638-2835` | API: `POST /api/v1/rate-charts/draft, PUT /api/v1/rate-charts/:versionId/draft` | Backend: `rate-charts.routes.ts` | DB: `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** नवीन दर तक्ता (Grid किंवा Linear Formula) DRAFT म्हणून तयार करून submit करण्याआधी तपासण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker (Admin, Owner, Manager, Supervisor) | Backend/Route permission: `CREATE_RATE_CHART / EDIT_RATE_CHART`
- **D. Preconditions:** CREATE_RATE_CHART / EDIT_RATE_CHART permission; compatible axes.
- **E. Inputs & Fields:** `milkCategory, centerId (optional), axesMode (FAT_ONLY/FAT_SNF/FAT_SNF_DEGREE), creationType (MATRIX/FORMULA), effectiveDate, cells/formula params` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Mode B "Manual Matrix" किंवा row वरील "Edit Draft" उघडा. 2. Axis आणि प्रकार निवडा. 3. "Pre-fill Grid" किंवा manual values भरा. 4. Save Draft.
- **G. Immediate Effects (तातडीचा परिणाम):** DRAFT version जतन होते.
- **H. Downstream Effects (पुढील परिणाम):** Collection ला लगेच लागू होत नाही (Submit->Approve->Publish आवश्यक).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Axes conflict असल्यास compatible fallback suggestion.
- **K. Reversibility:** Edit Draft पुन्हा करता येते.
- **L. Human Verification Method:** Save नंतर Draft status मध्ये row येते का आणि Edit Draft ने values परत दिसतात का ते पहा.
- **M. Common Tester Mistakes:** Draft save करताच live collection ला दर लागू होईल अशी समजूत.

### `DA-RATE-004` — Vision OCR Rate Chart Upload, Crop & Extract (Async Job)

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement (VISION_OCR)` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:1604, 1906, 2281, 2960-3740` | API: `POST /api/v1/rate-charts/ocr-jobs, GET /ocr-jobs/:id, POST /ocr-jobs/:id/cancel` | Backend: `rate-charts.routes.ts, OcrExtractionJobService.ts` | DB: `TENANT: rate_chart_ocr_jobs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** छापील दर पत्रकाचा फोटो किंवा PDF अपलोड करून AI Vision OCR ने FAT/SNF/CLR matrix आपोआप काढून human review नंतर draft बनवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker (Admin, Owner, Manager) | Backend/Route permission: `CREATE_RATE_CHART`
- **D. Preconditions:** Backend VISION_OCR_* env configured (Gemini / OpenAI-compatible provider).
- **E. Inputs & Fields:** `Image/PDF file, optional crop coordinates, category/axesMode (AUTO or explicit)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Mode C "Vision OCR Import" उघडा. 2. File निवडा (garaj aslyas crop करा). 3. Extraction सुरू करा; progress/cancel उपलब्ध. 4. Extracted 2D Matrix/Flagged list तपासून confirm करा व draft सेव्ह करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Async OCR job तयार होऊन cells review screen येते.
- **H. Downstream Effects (पुढील परिणाम):** Confirm नंतर Draft तयार होतो (थेट publish होत नाही!).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** 401 provider auth, 402 quota exceeded, 503 retryable, timeout, corrupt file, invalid schema — सर्व वेगवेगळे classified error codes (`classifyOcrError`).
- **K. Reversibility:** Cancel OCR Job किंवा Retry किंवा Manual Matrix.
- **L. Human Verification Method:** Error messages, Crop & Re-run, Matrix/List toggle व Show/Hide Source Image तपासा.
- **M. Common Tester Mistakes:** OCR वरून आलेला दर तपासून न पाहता publish होईल असे समजणे.

### `DA-RATE-005` — Automatic Rate Chart Builder (Presets)

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement (AUTO_BUILDER)` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:2289, 4061-4120+` | API: `POST /api/v1/rate-charts/draft` | Backend: `rate-charts.routes.ts, rateChartBuilder.ts` | DB: `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Cow / Buffalo preset वापरून base rate, step increments व bounds ने शेकडो matrix cells काही सेकंदात तयार करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker | Backend/Route permission: `CREATE_RATE_CHART`
- **D. Preconditions:** CREATE_RATE_CHART.
- **E. Inputs & Fields:** `Preset (COW/BUFFALO), min/max Fat/SNF/Degree, base rate, step increments` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Mode D "Automatic Rate Chart Builder" उघडा. 2. Preset लोड करा. 3. Parameters भरून preview व Draft save करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Auto-calculated draft तयार होते.
- **H. Downstream Effects (पुढील परिणाम):** Maker-checker workflow द्वारे submit/approve/publish.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Validation errors on inverted min/max.
- **K. Reversibility:** Cancel / Edit Draft.
- **L. Human Verification Method:** Linear calculation गणितीदृष्ट्या जुळते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-RATE-006` — Submit, Approve & Publish Rate Chart (Maker-Checker)

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:1147-1165, 2171-2209, 4572` | API: `POST /rate-charts/:vId/submit, /approve, /activate` | Backend: `rate-charts.routes.ts` | DB: `TENANT: rate_charts, rate_chart_versions, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** दर बदलासारख्या अत्यंत संवेदनशील आर्थिक क्रियेवर Maker-Checker नियंत्रण ठेवून फक्त मंजूर व सुसंगत दर तक्ताच live करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker (submit), Checker (approve), Publisher (publish) | Backend/Route permission: `SUBMIT_RATE_CHART, APPROVE_RATE_CHART, PUBLISH_RATE_CHART`
- **D. Preconditions:** Draft complete; measurement config शी सुसंगत.
- **E. Inputs & Fields:** `Confirmation modal for Publish` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Draft वर "Submit" दाबा -> SUBMITTED. 2. दुसरा Checker "Approve" दाबा -> APPROVED. 3. Publisher "Publish" दाबून confirm करा -> ACTIVE.
- **G. Immediate Effects (तातडीचा परिणाम):** पूर्वीचा त्याच scope चा ACTIVE chart archive होतो; नवा ACTIVE होतो.
- **H. Downstream Effects (पुढील परिणाम):** Collection Kiosk, Live Collection Counter आणि Billing preview ताबडतोब नवीन दर वापरतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Measurement mismatch असल्यास publish block होते व Quick-Fix "Enable Capture & Publish" button देते.
- **K. Reversibility:** Deactivate (DA-RATE-007) किंवा नवीन version बनवणे.
- **L. Human Verification Method:** Submit/Approve/Publish workflow व incompatible chart publish block तपासा.
- **M. Common Tester Mistakes:** Maker स्वतःच Approve करू शकतो का हे Prompt 4 मध्ये तपासा (self-approval restriction!).

### `DA-RATE-007` — Deactivate Chart & Quick-Fix Mismatch Tools

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:1214, 1257, 2209, 2312, 2368, 2377, 2420` | API: `POST /rate-charts/:chartId/deactivate, PUT /dairies/:id/measurement-config` | Backend: `rate-charts.routes.ts, dairies.routes.ts` | DB: `TENANT: rate_charts, dairy_measurement_configs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** जुना किंवा measurement config शी न जुळणारा center override rate chart बंद करण्यासाठी किंवा एका क्लिकवर compatible chart/formula/capture settings दुरुस्त करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Publisher / Admin / Owner | Backend/Route permission: `PUBLISH_RATE_CHART / MANAGE_SNF_FORMULA / settings:manage`
- **D. Preconditions:** Chart mismatch किंवा active chart.
- **E. Inputs & Fields:** `Quick-fix button click / Deactivate click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Mismatch banner मधील Quick-Fix button वापरा किंवा row वर Deactivate करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Chart deactivated किंवा measurement config enable + chart published.
- **H. Downstream Effects (पुढील परिणाम):** त्या category चे collection पुन्हा सुसंगत होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास 403.
- **K. Reversibility:** नवीन draft publish करणे.
- **L. Human Verification Method:** `rate-axes-mismatch-remediation.test.tsx` तपासा.
- **M. Common Tester Mistakes:** Deactivate केल्याने जुने milk collections बदलेल अशी समजूत.

### `DA-RATE-008` — Live Rate Calculator Preview

- **A. Function Identity:** Module: `MOD-15` (Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder) | Screen: `RateChartManagement` | Route: `/rate-charts` | Component/Ref: `RateChartManagement.tsx:2043` | API: `POST /api/v1/rate-charts/preview` | Backend: `rate-charts.routes.ts` | DB: `TENANT: rate_charts, rate_chart_versions, rate_chart_cells` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कोणत्याही FAT/SNF/CLR व लिटर साठी active rate chart कोणता दर देतो याची चाचणी करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Staff / Admin | Backend/Route permission: `VIEW_RATE_CHARTS`
- **D. Preconditions:** Active rate chart.
- **E. Inputs & Fields:** `milkCategory, fat, snf, degreeValue, volume, centerId` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Preview inputs भरा. 2. Server rate calculation तपासा.
- **G. Immediate Effects (तातडीचा परिणाम):** ₹/L दर, एकूण रक्कम व matched cell/axes दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None (Read-only).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Range बाहेरचे reading -> server error.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Excel/छापील तक्त्याशी 3-4 boundary values जुळवून पहा.
- **M. Common Tester Mistakes:** None.

---

## MOD-16: Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory (`DAIRY_ADMIN_OPS`)

### `DA-SALES-001` — List Retail Milk Sales & Revenue KPIs

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (RETAIL)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:73-76, 333-355` | API: `GET /api/v1/sales/retail, GET /sales/rates` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: retail_milk_sales, retail_milk_sale_items, retail_milk_sale_payments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** किरकोळ दूध विक्रीची बिले, एकूण महसूल व पेमेंट प्रकार पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor, Operator, Accountant | Backend/Route permission: `sales:read OR sales:retail OR sales:milk_debit`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Milk Sales & Bulk Dispatch" उघडा. 2. 3 KPI cards व Retail POS Sales tab पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Sales यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** KPI sum आणि table rows जुळतात का ते पहा.
- **M. Common Tester Mistakes:** `hasOwnShop=false` असतानाही हे page नेहमी चालू राहते (फक्त shop products बंद होतात).

### `DA-SALES-002` — Record Retail Milk Sale (POS / Credit Ledger)

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (RETAIL)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:101-125, 396-455` | API: `POST /api/v1/sales/retail` | Backend: `dairy-sales.routes.ts, RetailAndBulkMilkSalesService.ts` | DB: `TENANT: retail_milk_sales, retail_milk_sale_items, retail_milk_sale_payments, ledger_entries (if CREDIT_LEDGER), dairy_cash_bank_entries, milk_inventory_movements (if sourceTankId)` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** काउंटरवरून रोख, ऑनलाईन, बँक किंवा शेतकऱ्याच्या उधारीवर (CREDIT_LEDGER) दूध विक्री नोंदवून tank stock व cash book आपोआप अद्ययावत करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator, Supervisor, Manager, Admin, Owner | Backend/Route permission: `sales:retail`
- **D. Preconditions:** Active sales rate (किंवा manual rate). CREDIT_LEDGER साठी farmer निवडावा.
- **E. Inputs & Fields:** `milkCategory, quantityLiters, ratePerLiter?, paymentMode, customerId/buyerName, paymentReference?, sourceTankId?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "New Retail Sale" दाबा. 2. तपशील व mode निवडा (ऐच्छिक Source Tank). 3. "Save Sale" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Invoice code (`RMS-...`) तयार होते.
- **H. Downstream Effects (पुढील परिणाम):** Cash/Bank Book, Farmer Ledger (CREDIT_LEDGER), Milk Tank Stock (sourceTankId दिले असल्यास) आणि Reports (P&L) अद्ययावत होतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Tank मध्ये अपुरा stock किंवा missing farmer -> error.
- **K. Reversibility:** Return (DA-SALES-003).
- **L. Human Verification Method:** CREDIT_LEDGER विक्री केल्यावर संबंधित शेतकऱ्याच्या Ledger मध्ये debit आला का ते पहा.
- **M. Common Tester Mistakes:** Rate रिकामे ठेवल्यास error येईल असे समजणे — active sales rate आपोआप वापरला जातो!

### `DA-SALES-003` — Process Retail Milk Return & Refund

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (RETAIL)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:127-143, 458-470` | API: `POST /api/v1/sales/retail/:id/return` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: retail_milk_sale_returns, retail_milk_sales, ledger_entries, dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** किरकोळ दूध परत आल्यास bill delete न करता refund (Cash किंवा Ledger Credit) व return audit करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Owner, Manager, Accountant | Backend/Route permission: `sales:return`
- **D. Preconditions:** Sale status !== RETURNED.
- **E. Inputs & Fields:** `returnQuantityLiters, reason, refundMode (auto from sale paymentMode)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Return" क्लिक करा. 2. Return लिटर व कारण भरा. 3. "Process Return" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Sale status RETURNED/adjusted होते.
- **H. Downstream Effects (पुढील परिणाम):** Farmer ledger credit किंवा Cash Book outflow.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** जास्त quantity -> backend error.
- **K. Reversibility:** Non-destructive audit record.
- **L. Human Verification Method:** Return नंतर एकूण net revenue कमी होतो का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SALES-004` — List & Register Bulk Milk Plant / Union Buyer

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (BUYERS)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:83-86, 145-160, 473-496` | API: `GET/POST /api/v1/sales/bulk-buyers` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: bulk_milk_buyers, bulk_milk_buyer_rate_agreements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** संकलित दूध ज्या Milk Plant, Union किंवा मोठ्या ग्राहकाला टँकरने पाठवले जाते त्यांची नोंद ठेवण्यासाठी (हे Customer App मधील retail MILK_BUYER पेक्षा पूर्णपणे वेगळे!).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager | Backend/Route permission: `dispatch:read / dispatch:manage`
- **D. Preconditions:** dispatch:manage.
- **E. Inputs & Fields:** `name, buyerType (MILK_PLANT/MILK_UNION/BULK_BUYER/INSTITUTIONAL), phoneNumber?, defaultCowRate?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Add Bulk Buyer" दाबा. 2. नाव/प्रकार/फोन/दर भरा. 3. Save Buyer.
- **G. Immediate Effects (तातडीचा परिणाम):** नवा plant/union कार्ड दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Bulk Dispatch dropdown मध्ये दिसतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Validation error.
- **K. Reversibility:** Edit/deactivate UI नाही.
- **L. Human Verification Method:** Plants & Unions tab मध्ये नवीन नोंद दिसते का ते पहा.
- **M. Common Tester Mistakes:** Bulk Milk Buyer म्हणजे `/customers/buyers` मधील MILK_BUYER असे समजणे — दोन्ही पूर्णपणे वेगळ्या tables आहेत!

### `DA-SALES-005` — Create Bulk Tanker Dispatch Challan

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (BULK)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:162-182, 499-528` | API: `POST /api/v1/sales/bulk-dispatch` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: bulk_milk_dispatches, bulk_dispatch_status_history, milk_inventory_movements (optional)` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Plant/Union कडे टँकर पाठवताना चालान (Challan), गाडी नंबर, ड्रायव्हर, लिटर व दर नोंदवून tank मधून stock वजा करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor | Backend/Route permission: `dispatch:manage`
- **D. Preconditions:** किमान 1 bulk buyer.
- **E. Inputs & Fields:** `buyerId, milkCategory (COW/BUFFALO/MIXED), dispatchedQuantityLiters, ratePerLiter, tankerNumber?, driverName?, sourceTankId?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "New Tanker Dispatch" दाबा. 2. तपशील भरा. 3. "Issue Challan" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Challan क्रमांक तयार होतो (status: DISPATCHED).
- **H. Downstream Effects (पुढील परिणाम):** Milk Tank Inventory (sourceTankId), Bulk Receivable KPI व Print Challan.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Missing buyer/qty/rate -> error.
- **K. Reversibility:** Acceptance/settlement पुढील पायऱ्या.
- **L. Human Verification Method:** Source tank निवडल्यावर tank balance कमी झाला का ते पहा.
- **M. Common Tester Mistakes:** Default Buffalo rate भरण्यासाठी Bulk Buyer form मध्ये field नाही.

### `DA-SALES-006` — Record Plant Acceptance & Shortage Reconciliation

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (BULK)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:184-198, 531-543` | API: `POST /api/v1/sales/bulk-dispatch/:id/receive` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: bulk_milk_dispatches, bulk_dispatch_status_history` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Plant वर पोहोचल्यावर प्रत्यक्षात स्वीकारलेले लिटर, नाकारलेले (sour/rejected) लिटर व quality deduction नोंदवून खरी देय रक्कम काढण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Owner, Manager | Backend/Route permission: `dispatch:manage`
- **D. Preconditions:** Dispatch status === DISPATCHED.
- **E. Inputs & Fields:** `acceptedQuantityLiters, rejectedQuantityLiters, deductionAdjustmentAmount` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Accept" क्लिक करा. 2. Qty आणि deduction भरा. 3. "Save Acceptance" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Shortage आपोआप मोजले जाते व netReceivable अद्ययावत होते.
- **H. Downstream Effects (पुढील परिणाम):** P&L आणि Bulk Pending Settlement अद्ययावत.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Quantity conservation उल्लंघन (acc+rej > disp) -> backend error.
- **K. Reversibility:** State machine locked.
- **L. Human Verification Method:** Shortage = dispatched - accepted - rejected हे जुळते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SALES-007` — Settle Bulk Dispatch Payment

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (BULK)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:200-215, 545-566` | API: `POST /api/v1/sales/bulk-dispatch/:id/settle` | Backend: `dairy-sales.routes.ts` | DB: `TENANT: bulk_dispatch_settlements, bulk_milk_dispatches, dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Plant/Union कडून टँकरचे पैसे मिळाल्यावर (आंशिक किंवा पूर्ण) त्याची नोंद करून Cash/Bank Book मध्ये जमा करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `dispatch:settle`
- **D. Preconditions:** outstandingReceivableAmount > 0.
- **E. Inputs & Fields:** `amount, paymentChannel (BANK_TRANSFER/UPI/CASH/CHEQUE), paymentReference` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Settle" क्लिक करा. 2. रक्कम, channel व संदर्भ भरा. 3. "Confirm Receipt" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Due कमी होते व SETTLED badge येते.
- **H. Downstream Effects (पुढील परिणाम):** Cash & Bank Book मध्ये inflow entry पडते व P&L update होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Overpayment -> backend error.
- **K. Reversibility:** Audited ledger record.
- **L. Human Verification Method:** Settle केल्यावर `/cash-bank-book` मध्ये inflow entry दिसते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SALES-008` — Print / Export Dispatch Challan (A4/PDF/Excel)

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkSalesAndDispatch (BULK)` | Route: `/milk-sales` | Component/Ref: `MilkSalesAndDispatch.tsx:217-263, 568-578` | API: `GET /api/v1/reports/milk-sales?format=pdf|xlsx` | Backend: `reports.routes.ts` | DB: `TENANT: bulk_milk_dispatches` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** टँकर चालकासाठी आणि प्लांटसाठी अधिकृत छापील चालान व PDF/Excel तयार करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Staff | Backend/Route permission: `dispatch:read / reports:dairy_read`
- **D. Preconditions:** Dispatch उपलब्ध.
- **E. Inputs & Fields:** `"Challan" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Challan" क्लिक करा. 2. DocumentPrintModal मधून Print/PDF/Excel घ्या.
- **G. Immediate Effects (तातडीचा परिणाम):** Print modal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** PDF/Excel backend error.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Challan क्रमांक, tanker व आकडे अचूक आहेत का ते पहा.
- **M. Common Tester Mistakes:** PDF/Excel हे एका challan चे नसून संपूर्ण `/reports/milk-sales` डाउनलोड करते.

### `DA-SALES-009` — Register Milk Tank / VAT & Inspect Balances

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkTankInventoryTab` | Route: `/milk-sales (Tank Tab)` | Component/Ref: `MilkTankInventoryTab.tsx:54-110, 224-289` | API: `GET/POST /api/v1/milk-inventory/tanks, GET /reconciliation` | Backend: `milk-inventory.routes.ts, MilkInventoryService.ts` | DB: `TENANT: milk_tanks, milk_batches, milk_inventory_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Chilling Vat/Silo प्रमाणे KG किंवा LITERS स्वतंत्र ठेवून दुधाचा अचूक stock, held stock व WAC खर्च ट्रॅक करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Inventory Manager | Backend/Route permission: `sales/dispatch/inventory`
- **D. Preconditions:** किमान 1 center.
- **E. Inputs & Fields:** `centerId, tankCode, tankName, milkCategory, measurementUnit (LITERS/KG), capacityQuantity` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Tank & Batch Inventory" tab उघडा. 2. "Add Tank" क्लिक करून नोंद करा. 3. Reconciliation badge पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Tank तयार होते व reconciliation badge हिरवा/लाल दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** Retail Sale आणि Bulk Dispatch मध्ये sourceTank dropdown मध्ये दिसतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Duplicate tankCode -> error.
- **K. Reversibility:** Inspect करून filter.
- **L. Human Verification Method:** LITERS आणि KG टँक एकत्र बेरीज होत नाहीत याची खात्री करा.
- **M. Common Tester Mistakes:** None.

### `DA-SALES-010` — Receive Verified Collections into Tank Batch

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkTankInventoryTab` | Route: `/milk-sales (Tank Tab)` | Component/Ref: `MilkTankInventoryTab.tsx:112-128, 291-304` | API: `POST /api/v1/milk-inventory/tanks/:id/receive` | Backend: `milk-inventory.routes.ts` | DB: `TENANT: milk_batches, milk_collection_batch_allocations, milk_inventory_movements, milk_tanks` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्यांकडून घेतलेले verified दूध त्या दिवसाच्या shift प्रमाणे traceable batch करून chilling tank मध्ये घेण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Operator | Backend/Route permission: `dispatch:manage / inventory`
- **D. Preconditions:** Tank तयार असावा + unallocated collections असाव्यात.
- **E. Inputs & Fields:** `targetTankId, businessDate, shiftType, temperatureCelsius` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Receive Collection" दाबा. 2. Tank, तारीख, शिफ्ट, तापमान निवडा. 3. Confirm.
- **G. Immediate Effects (तातडीचा परिणाम):** नवा traceable batch तयार होतो व tank balance वाढतो.
- **H. Downstream Effects (पुढील परिणाम):** Milk inventory WAC cost व P&L valuation अद्ययावत होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Unit mismatch किंवा आधीच allocated -> 4xx.
- **K. Reversibility:** Reverse Movement (DA-SALES-014).
- **L. Human Verification Method:** Batches व Movements table मध्ये नवीन entry दिसते का ते पहा.
- **M. Common Tester Mistakes:** Collection सेव्ह करताच tank मध्ये आपोआप जमा होते असे समजणे (हा explicit batch receipt step आहे).

### `DA-SALES-011` — Atomic Tank-to-Tank Transfer

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkTankInventoryTab` | Route: `/milk-sales (Tank Tab)` | Component/Ref: `MilkTankInventoryTab.tsx:130-143, 306-318` | API: `POST /api/v1/milk-inventory/transfers` | Backend: `milk-inventory.routes.ts` | DB: `TENANT: milk_tanks, milk_inventory_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एका vat/silo मधून दुसऱ्यामध्ये दूध हलवताना दोन्ही बाजूंनी अचूक व atomic stock transfer करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager | Backend/Route permission: `dispatch:manage`
- **D. Preconditions:** किमान 2 tanks (same unit).
- **E. Inputs & Fields:** `sourceTankId, destinationTankId, quantity, reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Transfer" दाबा. 2. Source, Destination, Qty, Reason भरा. 3. "Transfer Stock".
- **G. Immediate Effects (तातडीचा परिणाम):** Source कमी व Destination तेवढ्याच प्रमाणात वाढतो.
- **H. Downstream Effects (पुढील परिणाम):** Reconciliation balanced राहते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Same tank/unit mismatch/insufficient stock -> error.
- **K. Reversibility:** Reverse movement किंवा उलट transfer.
- **L. Human Verification Method:** एकूण बेरीज बदलत नाही याची खात्री करा.
- **M. Common Tester Mistakes:** KG ते LITERS थेट transfer होईल अशी समजूत.

### `DA-SALES-012` — Wastage, Quality Hold / Release / Reject

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkTankInventoryTab` | Route: `/milk-sales (Tank Tab)` | Component/Ref: `MilkTankInventoryTab.tsx:145-160, 320-332` | API: `POST /api/v1/milk-inventory/wastage-quality` | Backend: `milk-inventory.routes.ts` | DB: `TENANT: milk_tanks, milk_batches, milk_inventory_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सांडलेले दूध (wastage), खराब/संशयास्पद दुधाला Quality Hold वर ठेवणे किंवा तपासणीनंतर Release/Reject करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager | Backend/Route permission: `dispatch:manage`
- **D. Preconditions:** Tank व stock उपलब्ध.
- **E. Inputs & Fields:** `tankId, actionType (WASTAGE_LOSS/QUALITY_HOLD/QUALITY_RELEASE/QUALITY_REJECT), quantity, mandatory reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Wastage / Hold" दाबा. 2. Action, Qty व Reason भरा. 3. Submit.
- **G. Immediate Effects (तातडीचा परिणाम):** Held किंवा usable quantity बदलते.
- **H. Downstream Effects (पुढील परिणाम):** Hold केलेले दूध dispatch/sale ला वापरता येत नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Quantity > available -> error.
- **K. Reversibility:** QUALITY_RELEASE किंवा Reverse Movement.
- **L. Human Verification Method:** Tank मध्ये "Held: X • Usable: Y" योग्य दिसते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SALES-013` — Physical Closing Stock Verification

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkTankInventoryTab` | Route: `/milk-sales (Tank Tab)` | Component/Ref: `MilkTankInventoryTab.tsx:162-178, 334-345` | API: `POST /api/v1/milk-inventory/verify` | Backend: `milk-inventory.routes.ts` | DB: `TENANT: milk_tanks, milk_inventory_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** दिवसाअखेर प्रत्यक्ष dipstick मोजमाप आणि system book stock मधील फरक (variance) तपासण्यासाठी व नोंदवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager | Backend/Route permission: `dispatch:manage`
- **D. Preconditions:** Tank उपलब्ध.
- **E. Inputs & Fields:** `tankId, physicalObservedQuantity, reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Physical Verify" दाबा. 2. Dipstick reading भरा. 3. "Record Verification".
- **G. Immediate Effects (तातडीचा परिणाम):** Variance alert मध्ये दिसतो व movement जतन होते.
- **H. Downstream Effects (पुढील परिणाम):** Reconciliation अद्ययावत.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Negative reading -> error.
- **K. Reversibility:** Reverse Movement.
- **L. Human Verification Method:** Variance = physical - book येते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SALES-014` — Reverse Tank Movement (Compensating Entry)

- **A. Function Identity:** Module: `MOD-16` (Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory) | Screen: `MilkTankInventoryTab` | Route: `/milk-sales (Tank Tab)` | Component/Ref: `MilkTankInventoryTab.tsx:180-189, 226-237` | API: `POST /api/v1/milk-inventory/movements/:id/reverse` | Backend: `milk-inventory.routes.ts` | DB: `TENANT: milk_inventory_movements, milk_tanks` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** चुकीची tank entry delete न करता विरुद्ध (compensating) entry टाकून stock व audit बरोबर ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager | Backend/Route permission: `dispatch:manage`
- **D. Preconditions:** Movement आधीच reversed नसावे.
- **E. Inputs & Fields:** `"Reverse" button (hardcoded reason "Operator audit reversal"!)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Immutable Stock Movements मधील "Reverse" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Compensating entry पडून मूळ row "Reversed" होते.
- **H. Downstream Effects (पुढील परिणाम):** Tank balance परत पूर्ववत होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** आधीच reversed किंवा वापरलेला stock -> error.
- **K. Reversibility:** Immutable reversal.
- **L. Human Verification Method:** Reversal नंतर tank reconciliation हिरवे राहते का ते पहा.
- **M. Common Tester Mistakes:** User ला custom reason विचारला जात नाही (hardcoded string वापरली आहे — minor UX gap!).

---

## MOD-17: Farmer Advances & Loan Recovery (`DAIRY_ADMIN_OPS`)

### `DA-ADV-001` — List, Search, Filter Advances & Summary KPIs

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:59-70, 355-408` | API: `GET /api/v1/ledger/advances, GET /ledger/advances/report` | Backend: `ledger.routes.ts, AdvanceService.ts` | DB: `TENANT: customer_advances, customer_advance_recoveries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्यांनी घेतलेली उचल/कर्जे, मंजुरी बाकी, सक्रिय उचल, एकूण बाकी व वसूल रक्कम पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor, Accountant | Backend/Route permission: `advances:read OR advances:disburse OR advances:approve OR billing:manage`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `search, statusFilter (ALL/PENDING_APPROVAL/APPROVED/ACTIVE/FULLY_RECOVERED/REJECTED)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Advances & Loans" उघडा. 2. KPI cards व filter वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Filtered advances यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** KPI totals table rows शी जुळतात का ते पहा.
- **M. Common Tester Mistakes:** Frontend ला role-based fallback आहे (lines 50-58) — permission revoke केल्यावरही button दिसू शकते (backend 403 देईल).

### `DA-ADV-002` — Create Farmer Advance Request

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:86-103, 410-463` | API: `POST /api/v1/ledger/advances/request` | Backend: `ledger.routes.ts, AdvanceService.ts` | DB: `TENANT: customer_advances` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्याच्या विनंतीनुसार नवीन उचल (PENDING_APPROVAL) नोंदवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor, Operator | Backend/Route permission: `advances:request / staff`
- **D. Preconditions:** Active farmer.
- **E. Inputs & Fields:** `customerId, requestedAmount (>=1), recoveryType (MONTHLY_BILL_DEDUCTION/INSTALLMENTS/MANUAL), reason (mandatory)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "New Advance Request" दाबा. 2. तपशील भरा. 3. "Submit Request".
- **G. Immediate Effects (तातडीचा परिणाम):** Advance number (`ADV-...`) तयार होतो, status PENDING_APPROVAL.
- **H. Downstream Effects (पुढील परिणाम):** अजून ledger debit होत नाही (Disburse केल्यावर होतो).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Validation error.
- **K. Reversibility:** Reject करता येते.
- **L. Human Verification Method:** Request नंतर शेतकऱ्याचा ledger balance बदललेला नसावा.
- **M. Common Tester Mistakes:** Request करताच पैसे ledger मध्ये debit होतील अशी समजूत.

### `DA-ADV-003` — Approve Advance (Maker-Checker / Solo Owner Override)

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:105-128, 281-297, 483-536` | API: `POST /api/v1/ledger/advances/:id/approve` | Backend: `ledger.routes.ts, AdvanceService.ts` | DB: `TENANT: customer_advances, ledger_entries (if disburseImmediately), audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** उचल देण्यापूर्वी supervisor/owner ची मंजुरी घेण्यासाठी; एकट्या owner साठी audited override कारणासह.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor | Backend/Route permission: `advances:approve`
- **D. Preconditions:** Status === PENDING_APPROVAL.
- **E. Inputs & Fields:** `disburseImmediately (bool), disbursementChannel, makerCheckerOverrideReason (min 5 chars if self-request)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Approve" किंवा "Manage" दाबा. 2. स्वतःची request असल्यास Override Reason भरा. 3. "Approve Only" किंवा "Approve & Disburse Cash".
- **G. Immediate Effects (तातडीचा परिणाम):** Status APPROVED (किंवा ACTIVE if disbursed).
- **H. Downstream Effects (पुढील परिणाम):** Disburse असल्यास ledger debit व Cash Book outflow.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Self-approval बिना override reason -> backend 403/400.
- **K. Reversibility:** Reject आधीच्या पायरीवर; Disburse नंतर recover करावे लागते.
- **L. Human Verification Method:** दुसऱ्या user ने approve केल्यावर आणि स्वतः approve करताना override मागितले जाते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-ADV-004` — Reject Advance Request

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:130-138, 298-309, 537-550` | API: `POST /api/v1/ledger/advances/:id/reject` | Backend: `ledger.routes.ts, AdvanceService.ts` | DB: `TENANT: customer_advances, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** अयोग्य उचल विनंती कारणासह नाकारण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Supervisor | Backend/Route permission: `advances:approve`
- **D. Preconditions:** Status === PENDING_APPROVAL.
- **E. Inputs & Fields:** `reason (min 3 chars via browser window.prompt!)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Reject" दाबा. 2. Native browser prompt मध्ये कारण भरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status REJECTED.
- **H. Downstream Effects (पुढील परिणाम):** Ledger वर कोणताही परिणाम नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** UX GAP: `window.prompt()` वापरले आहे (mobile/automated browser वर अस्थिर; ClayModal हवे).
- **K. Reversibility:** पुन्हा नवीन request करावी लागते.
- **L. Human Verification Method:** Status REJECTED झाल्याचे तपासा.
- **M. Common Tester Mistakes:** None.

### `DA-ADV-005` — Disburse Approved Advance

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:140-152, 553-582` | API: `POST /api/v1/ledger/advances/:id/disburse` | Backend: `ledger.routes.ts, AdvanceService.ts` | DB: `TENANT: customer_advances, ledger_transactions, ledger_entries, dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मंजूर उचल प्रत्यक्ष Cash/Bank/UPI/Cheque ने देऊन शेतकऱ्याच्या लेजरला debit टाकण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `advances:disburse`
- **D. Preconditions:** Status === APPROVED.
- **E. Inputs & Fields:** `disbursementChannel (CASH/BANK_TRANSFER/UPI/CHEQUE), disbursementReference?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Disburse" दाबा. 2. Channel व reference भरा. 3. "Confirm Disbursement".
- **G. Immediate Effects (तातडीचा परिणाम):** Status ACTIVE व principal debit होतो.
- **H. Downstream Effects (पुढील परिणाम):** Farmer Ledger balance कमी होते; Cash & Bank Book outflow; पुढे Bill मधून auto-recovery.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Double disbursement -> idempotency key (`ADV-DISB-${id}`) संरक्षित.
- **K. Reversibility:** Recovery नेच बंद होते.
- **L. Human Verification Method:** Disburse नंतर Ledger मध्ये `ADVANCE_DEBIT` दिसला पाहिजे.
- **M. Common Tester Mistakes:** None.

### `DA-ADV-006` — Record Partial / Full Manual Recovery & View History

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:154-169, 584-644` | API: `POST /api/v1/ledger/advances/:id/recover, GET /ledger/advances/:id` | Backend: `ledger.routes.ts, AdvanceService.ts` | DB: `TENANT: customer_advance_recoveries, customer_advances, ledger_entries, dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** बिलातून कपातीव्यतिरिक्त शेतकऱ्याने रोख/ऑनलाईन परतफेड केली असल्यास over-recovery रोखून जमा करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `advances:recover`
- **D. Preconditions:** Status === ACTIVE.
- **E. Inputs & Fields:** `amount (<= outstanding), recoveryMode (MANUAL_CASH/MANUAL_ONLINE), referenceNumber?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Manage" दाबा. 2. Amount व Mode भरा. 3. "Post Recovery Payment". 4. खालील timeline मध्ये इतिहास पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Outstanding कमी होते; 0 झाल्यास FULLY_RECOVERED.
- **H. Downstream Effects (पुढील परिणाम):** Farmer Ledger credit व Cash/Bank Book inflow.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** रक्कम बाकीपेक्षा जास्त -> blocked.
- **K. Reversibility:** Audited ledger record.
- **L. Human Verification Method:** पूर्ण परतफेडीवर status FULLY_RECOVERED होतो का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-ADV-007` — Print Advance Voucher Statement (PDF/A4)

- **A. Function Identity:** Module: `MOD-17` (Farmer Advances & Loan Recovery) | Screen: `AdvancesManagement` | Route: `/advances` | Component/Ref: `AdvancesManagement.tsx:171-225, 646-699` | API: `GET /api/v1/reports/farmer-documents?type=ADVANCE_STATEMENT&format=pdf` | Backend: `reports.routes.ts` | DB: `TENANT: customer_advances` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्याला सहीसाठी उचल पावती व शिल्लक तपशील छापून देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Staff | Backend/Route permission: `advances:read`
- **D. Preconditions:** Advance detail उघडे.
- **E. Inputs & Fields:** `"Print Voucher" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Manage modal मधून "Print Voucher" दाबा. 2. PDF डाउनलोड किंवा A4 Print.
- **G. Immediate Effects (तातडीचा परिणाम):** DocumentPrintModal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** PDF API error.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Principal/Recovered/Outstanding जुळतात का ते पहा.
- **M. Common Tester Mistakes:** None.

---

## MOD-18: Annual Bonus & Incentives (`DAIRY_ADMIN_OPS`)

### `DA-BONUS-001` — View Schemes, Allocations, Periods, Failures & Expense Summary (4 Tabs)

- **A. Function Identity:** Module: `MOD-18` (Annual Bonus & Incentives) | Screen: `AnnualBonusManagement` | Route: `/bonus` | Component/Ref: `AnnualBonusManagement.tsx:151-176, 640-1150` | API: `GET /bonus/periods, /bonus/schemes, /bonus/reports/summary, /bonus/failures, /bonus/schemes/:id` | Backend: `bonus.routes.ts, AnnualBonusService.ts` | DB: `TENANT: annual_bonus_schemes, annual_bonus_periods, annual_bonus_allocations, annual_bonus_posting_failures` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** वार्षिक बोनस, दिवाळी/उत्सव प्रोत्साहन योजना, प्रत्येक शेतकऱ्याचे वाटप, बंद केलेली वर्षे, posting failures व केंद्रवार खर्च पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `bonus:read OR bonus:manage OR bonus:approve OR billing:manage`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `4 tabs: schemes, periods, failures, summary` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Annual Bonus" उघडा. 2. 4 tabs तपासत जा.
- **G. Immediate Effects (तातडीचा परिणाम):** Bonus आकडेवारी लोड होते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** चारही tabs डेटा आणि badges योग्य दाखवतात का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-BONUS-002` — Create, Close & Reopen Bonus Cycle Periods

- **A. Function Identity:** Module: `MOD-18` (Annual Bonus & Incentives) | Screen: `AnnualBonusManagement` | Route: `/bonus` | Component/Ref: `AnnualBonusManagement.tsx:327-351, 645, 1109-1150, 1507-1565` | API: `POST /bonus/periods, /:id/close, /:id/reopen` | Backend: `bonus.routes.ts` | DB: `TENANT: annual_bonus_periods, annual_bonus_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** आर्थिक वर्ष/सहामाही/तिमाही bonus cycle ठरवून हिशोब पूर्ण झाल्यावर lock करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager | Backend/Route permission: `bonus:manage / bonus:approve`
- **D. Preconditions:** Bonus permissions.
- **E. Inputs & Fields:** `Period name, type, start/end dates; Close/Reopen reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "New Cycle" दाबा -> Create Period. 2. Periods tab वरून Close किंवा Reopen (कारणासह).
- **G. Immediate Effects (तातडीचा परिणाम):** Period OPEN किंवा CLOSED होतो.
- **H. Downstream Effects (पुढील परिणाम):** CLOSED period मध्ये नवीन schemes/postings नियंत्रित होतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Overlapping period -> error.
- **K. Reversibility:** Reopen (audited reason).
- **L. Human Verification Method:** Closed period मध्ये बदल नाकारला जातो का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-BONUS-003` — Create / Edit Draft Bonus Scheme (3-Step Wizard)

- **A. Function Identity:** Module: `MOD-18` (Annual Bonus & Incentives) | Screen: `AnnualBonusManagement` | Route: `/bonus` | Component/Ref: `AnnualBonusManagement.tsx:299-304, 652, 867, 1281-1500` | API: `POST /bonus/schemes, PUT /bonus/schemes/:id` | Backend: `bonus.routes.ts, BonusCalculationEngine.ts` | DB: `TENANT: annual_bonus_schemes, annual_bonus_eligibility_rules` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Fixed, Per-Liter, Quality-Based किंवा Hybrid बोनस नियम आणि पात्रता (किमान लिटर/दिवस/FAT/SNF) 3-step wizard ने तयार करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker (Owner, Admin, Manager, Accountant) | Backend/Route permission: `bonus:manage`
- **D. Preconditions:** Active bonus cycle किंवा custom dates.
- **E. Inputs & Fields:** `3 steps: Name/FY/Period/Model, Rates/Quality Gates/Missing policy, Eligibility Rules (minLiters, minDays, category)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "New Bonus Scheme" दाबा. 2. 3 steps पूर्ण करा. 3. Save/Create.
- **G. Immediate Effects (तातडीचा परिणाम):** Draft scheme तयार होते.
- **H. Downstream Effects (पुढील परिणाम):** Recalculate (DA-BONUS-004) साठी तयार.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अवैध dates/negative rates -> error.
- **K. Reversibility:** Edit Config / Create New Version / Cancel.
- **L. Human Verification Method:** सर्व 4 models (FIXED_AMOUNT, PER_LITER, QUALITY_BASED, HYBRID) तयार होतात का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-BONUS-004` — Recalculate Preview & Create New Scheme Version

- **A. Function Identity:** Module: `MOD-18` (Annual Bonus & Incentives) | Screen: `AnnualBonusManagement` | Route: `/bonus` | Component/Ref: `AnnualBonusManagement.tsx:374-375, 875, 975` | API: `POST /bonus/schemes/:id/recalculate, POST /bonus/schemes/:id/version` | Backend: `bonus.routes.ts, BonusCalculationEngine.ts` | DB: `TENANT: annual_bonus_allocations, annual_bonus_calculation_snapshots, annual_bonus_schemes` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Verified दूध संकलनावरून प्रत्येक शेतकऱ्याचा बोनस snapshot सह मोजण्यासाठी किंवा बदल करायचा असल्यास नवीन version तयार करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker | Backend/Route permission: `bonus:manage`
- **D. Preconditions:** Scheme DRAFT/CALCULATED.
- **E. Inputs & Fields:** `Button click` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Scheme उघडून Recalculate क्लिक करा. 2. प्रत्येक शेतकऱ्याचे वाटप तपासा.
- **G. Immediate Effects (तातडीचा परिणाम):** Allocations व reproducible snapshots तयार होतात.
- **H. Downstream Effects (पुढील परिणाम):** Ledger वर अजून credit होत नाही.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Missing measurement policy नुसार अपूर्ण नोंदी flag होतात.
- **K. Reversibility:** Create New Version.
- **L. Human Verification Method:** Snapshot verify (DA-BONUS-005) ने गणित पुन्हा तंतोतंत येते का ते पहा.
- **M. Common Tester Mistakes:** Recalculate मुळे ledger मध्ये पैसे जमा होतील असे समजणे.

### `DA-BONUS-005` — Verify Allocation Snapshot, Adjust & Reverse Single Allocation

- **A. Function Identity:** Module: `MOD-18` (Annual Bonus & Incentives) | Screen: `AnnualBonusManagement` | Route: `/bonus` | Component/Ref: `AnnualBonusManagement.tsx:421-449, 589-620, 1655` | API: `GET /bonus/allocations/:id/verify-snapshot, PUT /adjust, POST /reverse` | Backend: `bonus.routes.ts` | DB: `TENANT: annual_bonus_calculation_snapshots, annual_bonus_allocations, annual_bonus_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एखाद्या शेतकऱ्याच्या बोनसची अचूक गणना पुन्हा सिद्ध करण्यासाठी (audit), मॅन्युअल adjustment किंवा चुकीचे posting reverse करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Owner, Manager, Accountant | Backend/Route permission: `bonus:manage / bonus:approve`
- **D. Preconditions:** Allocation अस्तित्वात असावे.
- **E. Inputs & Fields:** `adjustDelta + reason / reverse reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Allocation row वर "Snapshot" दाबून replay audit पहा. 2. "Adjust" किंवा "Reverse" वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Adjusted amount किंवा reversed status.
- **H. Downstream Effects (पुढील परिणाम):** Posting केलेला असल्यास ledger वर compensating `ANNUAL_BONUS_REVERSAL_DEBIT` पडते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Reason शिवाय submit block.
- **K. Reversibility:** Audit trail immutable.
- **L. Human Verification Method:** Snapshot modal मधील formula व ledger जुळते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-BONUS-006` — Review → Approve → Post to Ledger / Reject / Cancel / Reverse Scheme

- **A. Function Identity:** Module: `MOD-18` (Annual Bonus & Incentives) | Screen: `AnnualBonusManagement` | Route: `/bonus` | Component/Ref: `AnnualBonusManagement.tsx:376, 403-418, 884-965, 1576` | API: `POST /bonus/schemes/:id/review, /approve, /post, /reject, /cancel, /reverse` | Backend: `bonus.routes.ts, AnnualBonusService.ts` | DB: `TENANT: annual_bonus_approvals, annual_bonus_schemes, annual_bonus_idempotency_records, ledger_entries, annual_bonus_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** बोनस थेट शेतकऱ्यांच्या खात्यात जमा होण्यापूर्वी multi-stage maker-checker मंजुरी व idempotent posting सुनिश्चित करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Checker/Owner (approve), Accountant/Owner (post) | Backend/Route permission: `bonus:approve, bonus:post`
- **D. Preconditions:** Calculated scheme.
- **E. Inputs & Fields:** `Reason (+ override reason if solo owner)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Review -> 2. Approve -> 3. Post to Ledger. किंवा Reject / Cancel / Reverse Scheme.
- **G. Immediate Effects (तातडीचा परिणाम):** Status बदलते व Post केल्यावर `ANNUAL_BONUS_CREDIT` प्रत्येक पात्र शेतकऱ्याला जमा होते.
- **H. Downstream Effects (पुढील परिणाम):** Farmer Portal Bonus tab, Customer Ledger, Reports व P&L.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Failed allocations Failures tab मध्ये दिसतात.
- **K. Reversibility:** Reverse Scheme (compensating debit).
- **L. Human Verification Method:** Post नंतर Farmer Portal मधील Bonus tab मध्ये रक्कम व PDF दिसते का ते पहा.
- **M. Common Tester Mistakes:** Approve करताच पैसे जमा होतील असे समजणे (स्वतंत्र Post step आहे!).

---

## MOD-19: Customer Account Ledger (Khata) (`DAIRY_ADMIN_OPS`)

### `DA-LEDGER-001` — View Combined / Per-Farmer Double-Entry Ledger

- **A. Function Identity:** Module: `MOD-19` (Customer Account Ledger (Khata)) | Screen: `CustomerLedgerView` | Route: `/ledger` | Component/Ref: `CustomerLedgerView.tsx:37-45, 200-221` | API: `GET /api/v1/ledger/entries?customerId=...` | Backend: `ledger.routes.ts` | DB: `TENANT: ledger_entries, ledger_transactions, customer_ledger_accounts` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** प्रत्येक शेतकऱ्याच्या खात्यातील सर्व दूध credits, खाद्य/उचल/रिटेल debits व running balance एका अखंड double-entry लेजरमध्ये पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant, Supervisor, Operator | Backend/Route permission: `ledger:read OR billing:manage`
- **D. Preconditions:** ledger:read.
- **E. Inputs & Fields:** `selectedCustomerId (ALL किंवा specific farmer)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Customer Ledger" उघडा. 2. Farmer निवडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Immutable debit/credit entries व running balance दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Read-only.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Credit - Debit = Running Balance गणित तपासा.
- **M. Common Tester Mistakes:** इथे entries edit/delete करता येतात असे समजणे (immutability DB triggers ने lock आहे).

### `DA-LEDGER-002` — Post Authorized Ledger Adjustment (Credit/Debit)

- **A. Function Identity:** Module: `MOD-19` (Customer Account Ledger (Khata)) | Screen: `CustomerLedgerView` | Route: `/ledger` | Component/Ref: `CustomerLedgerView.tsx:48-65, 224-315` | API: `POST /api/v1/ledger/adjustment` | Backend: `ledger.routes.ts` | DB: `TENANT: ledger_transactions, ledger_entries, customer_adjustments, customer_ledger_accounts, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** विशेष बक्षिसे, दंड किंवा हिशोब दुरुस्तीसाठी कारणासह अधिकृत credit किंवा debit नोंद करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant (ledger:adjustment) | Backend/Route permission: `Backend: ledger:adjustment (UI button unguarded!)`
- **D. Preconditions:** Active farmer.
- **E. Inputs & Fields:** `customerId, type (CREDIT/DEBIT), amount (>0), description, reason (min 5 chars)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Authorized Adjustment" दाबा. 2. तपशील भरा. 3. "Commit Audited Adjustment".
- **G. Immediate Effects (तातडीचा परिणाम):** नवीन entry पडून running balance बदलतो.
- **H. Downstream Effects (पुढील परिणाम):** Billing, Payable Customers (Payment Register) व Farmer Portal balance अद्ययावत होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Amount <= 0 किंवा reason < 5 -> inline error; permission नसल्यास backend 403.
- **K. Reversibility:** विरुद्ध adjustment entry टाकावी लागते.
- **L. Human Verification Method:** Adjustment नंतर Payable Balance आणि Audit Log दोन्ही तपासा.
- **M. Common Tester Mistakes:** कोणताही staff हे button वापरू शकतो असे समजणे (backend ledger:adjustment check करतो).

---

## MOD-20: Milk Bills & Settlement Statements (`DAIRY_ADMIN_OPS`)

### `DA-BILL-001` — List Milk Bills & Payment States

- **A. Function Identity:** Module: `MOD-20` (Milk Bills & Settlement Statements) | Screen: `BillingManagement` | Route: `/billing` | Component/Ref: `BillingManagement.tsx:46-49, 250-260` | API: `GET /api/v1/bills` | Backend: `bills.routes.ts` | DB: `TENANT: monthly_bills, billing_periods` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सर्व generated बिले, त्यांचे दूध लिटर, पशुखाद्य कपात, निव्वळ देय, भरलेली रक्कम आणि बिल/पेमेंट स्थिती पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `billing:read OR billing:manage`
- **D. Preconditions:** billing:read.
- **E. Inputs & Fields:** `None (no search/filter bar!)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Milk Bills & Statements" उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Bills table दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Statement modal व PDF.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Net - Paid = Due जुळते का ते पहा.
- **M. Common Tester Mistakes:** Search किंवा status filter इथे आहे असे समजणे (नाही!).

### `DA-BILL-002` — Generate Single Farmer Settlement Bill

- **A. Function Identity:** Module: `MOD-20` (Milk Bills & Settlement Statements) | Screen: `BillingManagement` | Route: `/billing` | Component/Ref: `BillingManagement.tsx:57-83, 429-515` | API: `POST /api/v1/bills/generate` | Backend: `bills.routes.ts` | DB: `TENANT: billing_periods, monthly_bills, monthly_bill_items, customer_advance_recoveries, ledger_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** निवडलेल्या कालावधीचे (Daily/10-Day/15-Day/Monthly/Custom) दूध, पशुखाद्य कपात व उचल वसुली मोजून अधिकृत बिल तयार करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant (billing:manage) | Backend/Route permission: `billing:manage`
- **D. Preconditions:** Active farmer; त्या कालावधीत overlapping active bill नसावे.
- **E. Inputs & Fields:** `customerId, cycleType, periodStart, periodEnd, cycleName, applyAdvanceRecovery (bool)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Generate Fortnightly Bill" दाबा. 2. Farmer, cycle type व तारखा निवडा. 3. "Generate & Lock Cycle".
- **G. Immediate Effects (तातडीचा परिणाम):** बिल क्रमांक तयार होतो; `advances` cache invalidate होते.
- **H. Downstream Effects (पुढील परिणाम):** Payment Register मधील Payable Customers आणि Farmer Portal Bills मध्ये दिसते; चालू उचल आपोआप वसूल होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Overlapping period -> duplicate bill rejection error.
- **K. Reversibility:** Unpaid असल्यास Cancel Bill (DA-BILL-004).
- **L. Human Verification Method:** NOTE: Default dates hardcoded `2026-11-01` ते `2026-11-15` आहेत (minor UX defect!).
- **M. Common Tester Mistakes:** एकाच क्लिकवर सर्व शेतकऱ्यांचे Bulk Bill जनरेट होईल असे समजणे (हे फक्त एका शेतकऱ्याचे bill करते!).

### `DA-BILL-003` — View Itemized Statement & Download PDF

- **A. Function Identity:** Module: `MOD-20` (Milk Bills & Settlement Statements) | Screen: `BillingManagement` | Route: `/billing` | Component/Ref: `BillingManagement.tsx:29-33, 263-427` | API: `GET /api/v1/bills/:id, GET /api/v1/bills/:id/pdf` | Backend: `bills.routes.ts` | DB: `TENANT: monthly_bills, monthly_bill_items` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** बिलामध्ये तारीखवार दूध, FAT/SNF, दर, feed debit आणि advance recovery या प्रत्येक ओळीचा तपशील पाहून PDF छापण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Manager, Accountant | Backend/Route permission: `billing:read`
- **D. Preconditions:** Bill अस्तित्वात असावा.
- **E. Inputs & Fields:** `"Statement" -> "Print / PDF"` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Statement" दाबा. 2. Line items तपासा. 3. "Print / PDF" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Authenticated blob PDF उघडते/डाउनलोड होते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** PDF generation error -> danger alert.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** सर्व line items ची बेरीज Net Payable शी जुळते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-BILL-004` — Cancel Unpaid Bill (Non-Destructive Reversal)

- **A. Function Identity:** Module: `MOD-20` (Milk Bills & Settlement Statements) | Screen: `BillingManagement` | Route: `/billing` | Component/Ref: `BillingManagement.tsx:85-98, 391-403, 517-549` | API: `POST /api/v1/bills/:id/cancel` | Backend: `bills.routes.ts` | DB: `TENANT: monthly_bills, customer_advance_recoveries, ledger_entries, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** चुकीचे तयार झालेले व अद्याप पैसे न दिलेले बिल audit इतिहास न मिटवता रद्द करून त्या कालावधीचे नवे बिल तयार करण्याची सोय देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant (UI unguarded!) | Backend/Route permission: `billing:manage`
- **D. Preconditions:** billStatus !== CANCELLED AND amountPaid <= 0.
- **E. Inputs & Fields:** `Mandatory cancellation reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Statement modal मध्ये "Cancel Bill" दाबा. 2. कारण भरून "Confirm Cancellation".
- **G. Immediate Effects (तातडीचा परिणाम):** Bill CANCELLED होते व advance recovery परत उलटली जाते.
- **H. Downstream Effects (पुढील परिणाम):** त्या कालावधीसाठी परत bill generate करता येते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** आंशिक/पूर्ण पैसे भरलेले बिल रद्द करता येत नाही.
- **K. Reversibility:** Regenerate new bill.
- **L. Human Verification Method:** Cancel नंतर त्याच तारखांचे नवे बिल तयार होते का ते तपासा.
- **M. Common Tester Mistakes:** None.

---

## MOD-21: Payment Register, Settlement Batches & Union Bank Payout (`DAIRY_ADMIN_OPS`)

### `DA-PAY-001` — Payment Overview KPIs, Register & Payable Customers

- **A. Function Identity:** Module: `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | Screen: `PaymentRegister (Tab 1 & 2)` | Route: `/payments` | Component/Ref: `PaymentRegister.tsx:114-150, 483-680` | API: `GET /payments/overview, /payments, /payments/payable-customers` | Backend: `payments.routes.ts` | DB: `TENANT: customer_payouts, customer_payments, payment_batches, monthly_bills` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एकूण देय, दिलेले, प्रलंबित, failed व unreconciled पेमेंट्स तसेच ज्या शेतकऱ्यांना पैसे देणे बाकी आहे त्यांची अचूक यादी पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant, Manager | Backend/Route permission: `billing:read OR payouts:maker OR payouts:approve`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `Tabs: 1. Payment Overview, 2. Payable Customers` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Payment Register" उघडा. 2. Tab 1 KPIs व Tab 2 मधील "Pay Customer" यादी पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** PostgreSQL authoritative payout आकडे दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** 5 KPI cards आणि Union Bank Partner badge तपासा.
- **M. Common Tester Mistakes:** Beneficiary bank account इथून बदलता येते असे समजणे (`updateBeneficiaryBank` API unused आहे!).

### `DA-PAY-002` — Record Single Farmer Payout (Bill Allocation & Idempotency)

- **A. Function Identity:** Module: `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | Screen: `PaymentRegister` | Route: `/payments` | Component/Ref: `PaymentRegister.tsx:174-245, 518, 674, 1256-1460` | API: `POST /api/v1/payments` | Backend: `payments.routes.ts` | DB: `TENANT: customer_payouts, payment_bill_allocations, monthly_bills, ledger_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एका शेतकऱ्याचे देणे रोख/बँक/UPI/चेकने देऊन विशिष्ट जुन्या बिलांवर (oldest-first auto allocation) नोंद करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker / Accountant / Owner | Backend/Route permission: `payouts:maker / billing:manage`
- **D. Preconditions:** Eligible payable farmer.
- **E. Inputs & Fields:** `customerId, amount, paymentMethod, transactionReference?, notes?, billAllocationsMap, confirmImmediateIntent, idempotencyKey` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Record Single Payout" किंवा "Pay Customer" क्लिक करा. 2. Amount व bill allocation तपासा. 3. Submit.
- **G. Immediate Effects (तातडीचा परिणाम):** Payment SUBMITTED (किंवा solo-owner confirm वर SETTLED).
- **H. Downstream Effects (पुढील परिणाम):** Approve/Settle नंतर Farmer Ledger debit, Bills paid & Cash/Bank Book outflow.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Self-approve ब्लॉक (दुसरा checker असल्यास).
- **K. Reversibility:** Maker-checker reject/reverse (API).
- **L. Human Verification Method:** Double-submit केल्यावर duplicate payout होत नसल्याचे तपासा.
- **M. Common Tester Mistakes:** Bank account mask नसलेल्या farmer ला NEFT करता येईल असे समजणे.

### `DA-PAY-003` — Approve & Settle Single Payout (Receipt PDF)

- **A. Function Identity:** Module: `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | Screen: `PaymentRegister` | Route: `/payments` | Component/Ref: `PaymentRegister.tsx:227-245, 440-476, 1199-1250` | API: `POST /payments/payouts/:id/approve, /confirm, GET /payments/:id/voucher.pdf` | Backend: `payments.routes.ts` | DB: `TENANT: customer_payouts, payment_approvals, ledger_entries, monthly_bills` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Maker ने तयार केलेला payout Checker ने मंजूर करून खऱ्या बँक UTR ने settle करणे व पावती PDF काढण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Checker / Owner / Admin | Backend/Route permission: `payouts:approve`
- **D. Preconditions:** Status === SUBMITTED (approve) किंवा APPROVED (settle).
- **E. Inputs & Fields:** `Approve click; Settle: genuine UTR (via native browser prompt()!)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Approve" दाबा. 2. "Settle" दाबून UTR भरा. 3. "Receipt" -> PDF Voucher.
- **G. Immediate Effects (तातडीचा परिणाम):** Status SETTLED.
- **H. Downstream Effects (पुढील परिणाम):** Ledger balance व bill remainingPayable कमी होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** UX GAP: Settle साठी native `prompt()` वापरले आहे.
- **K. Reversibility:** Immutable ledger.
- **L. Human Verification Method:** Self-approval disabled असताना दुसऱ्या user ने approve करून UTR भरून पावती डाउनलोड होते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-PAY-004` — Settlement Preview, Create Batch & Approve/Reject Batch

- **A. Function Identity:** Module: `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | Screen: `PaymentRegister (Tab 3 & 4)` | Route: `/payments` | Component/Ref: `PaymentRegister.tsx:250-270, 357, 744, 916-970` | API: `POST /payments/settlement-preview, /payments/batches, GET /batches/:id, POST /approve, /reject` | Backend: `payments.routes.ts` | DB: `TENANT: payment_batches, payment_batch_items, payment_settlement_snapshots, payment_approvals` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** अनेक शेतकऱ्यांचे पंधरवडा/मासिक पगार एकाच Union Bank NEFT/RTGS batch मध्ये एकत्र मोजून Maker-Checker ने मंजूर करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Maker (create), Checker (approve/reject) | Backend/Route permission: `payouts:maker, payouts:approve`
- **D. Preconditions:** Date range मधील eligible farmers.
- **E. Inputs & Fields:** `centerId?, periodStart, periodEnd, excludeUnverified` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Tab 3 मध्ये "Calculate Payables Preview" दाबा. 2. Batch तयार करा. 3. Tab 4 मध्ये Inspect करून Approve किंवा Reject करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Batch DRAFT/PENDING_APPROVAL -> APPROVED.
- **H. Downstream Effects (पुढील परिणाम):** Union Bank file export (DA-PAY-005) साठी पात्र.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Bank details नसलेले शेतकरी warnings मध्ये दिसतात.
- **K. Reversibility:** Reject batch.
- **L. Human Verification Method:** Batch sum आणि preview sum तंतोतंत जुळतो का ते पहा.
- **M. Common Tester Mistakes:** Preview करताच batch तयार होते असे समजणे.

### `DA-PAY-005` — Union Bank File Export, Mark Submitted & UTR Reconciliation

- **A. Function Identity:** Module: `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | Screen: `PaymentRegister (Tab 5 & 6)` | Route: `/payments` | Component/Ref: `PaymentRegister.tsx:281-345, 1065, 1117` | API: `POST /payments/batches/:id/submit-union-bank, /mark-submitted, /reconcile-union-bank` | Backend: `payments.routes.ts, BankFileService.ts, UnionBankFileSerializer.ts` | DB: `TENANT: bank_submissions, payment_reconciliation_records, payment_batches, payment_batch_items, customer_payouts` | Status: `PARTIALLY IMPLEMENTED`
- **B. Business Purpose (का आहे):** Union Bank of India CAPS/Corporate NEFT/RTGS CSV फाईल काढून, बँकेला दिल्याची नोंद व बँक statement मधील UTR जुळवून (reconcile) घेण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant | Backend/Route permission: `payouts:approve / billing:manage`
- **D. Preconditions:** Approved batch.
- **E. Inputs & Fields:** `Batch selection, reconciliation statement text` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Tab 5 मधून Union Bank file generate व download करा. 2. Tab 6 मध्ये "Mark Submitted" करा व bank response text पेस्ट करून reconcile करा.
- **G. Immediate Effects (तातडीचा परिणाम):** FILE_READY / FILE_EXPORTED (SHA-256 hash सह) -> SUBMITTED -> RECONCILED/SETTLED.
- **H. Downstream Effects (पुढील परिणाम):** प्रत्यक्ष Union Bank Live API integration (automated SFTP/API payout) उपलब्ध नसून file export + manual statement paste आधारित आहे.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Duplicate reference -> reconciliation mismatch flagged.
- **K. Reversibility:** Audited reconciliation.
- **L. Human Verification Method:** Downloaded file hash आणि idempotent replay तपासा.
- **M. Common Tester Mistakes:** बटण दाबल्यावर थेट बँकेतून शेतकऱ्यांच्या खात्यात पैसे ट्रान्सफर होतात असे समजणे (ते CSV/file upload आधारित आहे!).

### `DA-PAY-006` — Beneficiary Bank Edit, History & Item Status Inquiry (No UI)

- **A. Function Identity:** Module: `MOD-21` (Payment Register, Settlement Batches & Union Bank Payout) | Screen: `Backend/API Only` | Route: `N/A (No UI)` | Component/Ref: `api/index.ts:2632-2695 (unused in UI)` | API: `PUT /payments/beneficiaries/:id, GET /history, GET /payments/items/:id/status-inquiry, POST /review, GET /export` | Backend: `payments.routes.ts` | DB: `TENANT: customers (bank_account_number encrypted), beneficiary_audit_logs` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** शेतकऱ्याचे बँक खाते सुरक्षितपणे अद्ययावत करण्यासाठी व audit इतिहास पाहण्यासाठी backend APIs आहेत पण UI जोडलेला नाही.
- **C. Users & Permissions:** कोण वापरू शकते: Owner / Accountant | Backend/Route permission: `billing:manage / payouts:approve`
- **D. Preconditions:** N/A
- **E. Inputs & Fields:** `N/A` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** UI screen नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** N/A
- **H. Downstream Effects (पुढील परिणाम):** N/A
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A
- **K. Reversibility:** N/A
- **L. Human Verification Method:** Check `api/index.ts:2632-2695`.
- **M. Common Tester Mistakes:** PaymentRegister मधून bank account बदलता येते असे समजणे.

---

## MOD-22: Cash & Bank Book (`DAIRY_ADMIN_OPS`)

### `DA-CASHBOOK-001` — View Consolidated Cash & Bank Book + KPIs

- **A. Function Identity:** Module: `MOD-22` (Cash & Bank Book) | Screen: `CashBankBook` | Route: `/cash-bank-book` | Component/Ref: `CashBankBook.tsx:38-42, 136-152` | API: `GET /api/v1/reports/cash-bank-book?fromDate=&toDate=` | Backend: `reports.routes.ts` | DB: `TENANT: dairy_cash_bank_entries, retail_milk_sales, bulk_dispatch_settlements, feed_cash_bank_ledger, customer_advances, customer_payouts, dairy_operating_expenses` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सर्व दूध विक्री, टँकर settlement, पशुखाद्य, उचल, खर्च व पेमेंट्स यांमधील एकूण रोख (Cash) व बँक (Bank/UPI) शिल्लक एकाच ठिकाणी पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant | Backend/Route permission: `accounts:cashbook_read OR reports:dairy_read OR billing:read`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `fromDate, toDate` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Cash & Bank Book" उघडा. 2. Date range निवडा.
- **G. Immediate Effects (तातडीचा परिणाम):** 4 KPI cards व unified inflows/outflows table दिसते.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty range.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Retail cash sale केल्यावर Cash inflow वाढतो का ते पहा.
- **M. Common Tester Mistakes:** Feed Cash Ledger आणि हा Cash Book पूर्णपणे एकच आहेत असे समजणे (Feed ला वेगळा tab पण आहे).

### `DA-CASHBOOK-002` — Add Manual Treasury Cash/Bank Entry

- **A. Function Identity:** Module: `MOD-22` (Cash & Bank Book) | Screen: `CashBankBook` | Route: `/cash-bank-book` | Component/Ref: `CashBankBook.tsx:35, 44-63, 154-169` | API: `POST /api/v1/reports/cash-bank-book` | Backend: `reports.routes.ts` | DB: `TENANT: dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Opening cash float, बँक deposit किंवा इतर treasury व्यवहार नोंदवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant | Backend/Route permission: `accounts:cashbook_manage OR billing:manage`
- **D. Preconditions:** accounts:cashbook_manage किंवा billing:manage.
- **E. Inputs & Fields:** `direction (INFLOW/OUTFLOW), channel (CASH/BANK_TRANSFER/UPI/CHEQUE), amount (>0), counterparty?, ref?, description` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Manual Cash/Bank Entry" दाबा. 2. तपशील भरा. 3. "Save Entry".
- **G. Immediate Effects (तातडीचा परिणाम):** Net Cash/Bank KPIs अद्ययावत होतात.
- **H. Downstream Effects (पुढील परिणाम):** Reports व P&L.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Permission नसल्यास button लपलेले + backend 403.
- **K. Reversibility:** विरुद्ध manual entry टाकावी लागते.
- **L. Human Verification Method:** Entry नंतर table मध्ये नवीन ओळ येते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-CASHBOOK-003` — Export Cash & Bank Book (PDF / Excel / CSV / A4 Print)

- **A. Function Identity:** Module: `MOD-22` (Cash & Bank Book) | Screen: `CashBankBook` | Route: `/cash-bank-book` | Component/Ref: `CashBankBook.tsx:96-127` | API: `GET /api/v1/reports/cash-bank-book?format=pdf|xlsx|csv&locale=...` | Backend: `reports.routes.ts` | DB: `TENANT: dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** लेखापरीक्षणासाठी व संचालक मंडळासाठी localized PDF/Excel/CSV आणि A4 print काढण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant | Backend/Route permission: `accounts:cashbook_read / reports:dairy_read`
- **D. Preconditions:** Online.
- **E. Inputs & Fields:** `PDF, Excel, CSV, Print A4 buttons` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Date range निवडा. 2. हवे ते export बटन दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** File download किंवा browser print.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Server export error.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** मराठी (`mr`) भाषेत PDF शीर्षक येते का ते पहा.
- **M. Common Tester Mistakes:** None.

---

## MOD-23: Feed & Stock Inventory (incl. /feed/sales alias) (`DAIRY_ADMIN_OPS`)

### `DA-FEED-001` — View Feed Catalog, Stock, Purchases, Suppliers, Sales, Dues, Cash Ledger, Returns & Movements

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `FeedInventory (8 Tabs)` | Route: `/feed/inventory, /feed/sales` | Component/Ref: `FeedInventory.tsx:172-258, 545-553, 1048` | API: `GET /feed/products, /categories, /movements, /sales, /suppliers, /purchases, /returns, /customer-outstanding, /cash-ledger, /financial-summary` | Backend: `feed.routes.ts, FeedAccountingService.ts` | DB: `TENANT: feed_products, feed_categories, center_product_inventory, stock_movements, feed_sales, feed_suppliers, feed_purchases, feed_returns, feed_customer_repayments, feed_cash_bank_ledger` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** पशुखाद्य व्यवसायाचा संपूर्ण lifecycle (खरेदी, पुरवठादार उधारी, शेतकरी विक्री, दूध लेजर कपात, रोख परतफेड, returns व stock valuation) पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Inventory Manager, Accountant, Operator | Backend/Route permission: `feed:manage OR feed:sale OR feed:read`
- **D. Preconditions:** Authorized permission. IndexedDB cache (`dairyIndexedDb`) tenant-scoped.
- **E. Inputs & Fields:** `8 tabs: products, purchases, suppliers, sales, repayments, cashLedger, returns, movements + Sync + Export CSV` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Feed & Stock Inventory" उघडा. 2. 8 tabs फिरून आकडे पहा. 3. "Sync" ने refresh आणि "Export CSV" ने डाउनलोड.
- **G. Immediate Effects (तातडीचा परिणाम):** Tenant-scoped डेटा व financial KPIs दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** Cattle Feed पूर्णपणे Dairy Store Products (`/dairy-store/products`) पासून वेगळे आहे!
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Offline असताना stale cached feed दिसू शकते पण write बंद.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Feed आणि Dairy Store वेगळ्या tables वापरतात हे तपासा.
- **M. Common Tester Mistakes:** `/feed/sales` हा वेगळा screen आहे असे समजणे (तो तोच `FeedInventory` render करतो — आणि default tab सुद्धा `products` उघडतो!).

### `DA-FEED-002` — Add Feed Product & Opening Stock / Restock

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `FeedInventory` | Route: `/feed/inventory` | Component/Ref: `FeedInventory.tsx:343, 384, 875, 1147-1435` | API: `POST /feed/products, POST /feed/stock` | Backend: `feed.routes.ts` | DB: `TENANT: feed_products, center_product_inventory, stock_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** नवीन पशुखाद्य (उदा. सरकी पेंड, सुग्रास) नोंदवून विक्री दर, खरेदी दर, किमान stock alert व restock करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Inventory Manager, Center Manager | Backend/Route permission: `feed:manage`
- **D. Preconditions:** feed:manage.
- **E. Inputs & Fields:** `Product: name, sku, category, unit, packSize, purchaseRate, sellingRate, tax, HSN, minStockAlertLevel; Restock: quantity, cost, notes` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Add Feed Product" दाबा व save करा. 2. Row वरून "Restock" modal वापरून stock वाढवा.
- **G. Immediate Effects (तातडीचा परिणाम):** IndexedDB व PostgreSQL मध्ये product/stock अद्ययावत होते.
- **H. Downstream Effects (पुढील परिणाम):** Low stock असल्यास `PlatformSchedulerCoordinator` sweep मध्ये alert मोजला जातो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Duplicate SKU -> error.
- **K. Reversibility:** Edit/Adjustment UI नाही (`feed.updateProduct` व `feed.recordAdjustment` API unused आहेत!).
- **L. Human Verification Method:** Restock नंतर Movements tab मध्ये नवीन stock IN ओळ येते का ते पहा.
- **M. Common Tester Mistakes:** येथे product edit करता येते असे समजणे (UI मध्ये Edit Product button नाही!).

### `DA-FEED-003` — Record Customer Feed Sale (Ledger Debit / Cash / Online)

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `FeedInventory` | Route: `/feed/inventory` | Component/Ref: `FeedInventory.tsx:416, 883, 1438-1640` | API: `POST /api/v1/feed/sales` | Backend: `feed.routes.ts, FeedAccountingService.ts` | DB: `TENANT: feed_sales, feed_sale_items, stock_movements, ledger_entries (LEDGER_DEBIT), feed_cash_bank_ledger (CASH/ONLINE)` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्याला पशुखाद्य रोख, ऑनलाईन किंवा त्याच्या दुधाच्या बिलातून कपातीसाठी (LEDGER_DEBIT) विकण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Operator, Supervisor, Manager, Inventory Manager, Admin, Owner | Backend/Route permission: `feed:sale / feed:manage`
- **D. Preconditions:** Active farmer + पुरेसा stock.
- **E. Inputs & Fields:** `customerId, productId, quantity, paymentMode (LEDGER_DEBIT/CASH/ONLINE), reference, notes` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Record Customer Sale" दाबा. 2. Farmer, Product, Qty व Mode निवडा. 3. "Confirm Sale".
- **G. Immediate Effects (तातडीचा परिणाम):** Stock आपोआप कमी होतो; IndexedDB atomically update होते.
- **H. Downstream Effects (पुढील परिणाम):** LEDGER_DEBIT असल्यास Farmer Ledger debit + पुढच्या Milk Bill मध्ये feed deduction; CASH/ONLINE असल्यास Feed Cash Ledger inflow.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अपुरा stock -> error.
- **K. Reversibility:** Process Return (DA-FEED-006).
- **L. Human Verification Method:** LEDGER_DEBIT विक्रीनंतर Customer Detail Tab 6 आणि Customer Ledger तपासा.
- **M. Common Tester Mistakes:** None.

### `DA-FEED-004` — Suppliers & Procurement Purchase Invoices + Pay Supplier

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `FeedInventory / FeedAccountingTabs` | Route: `/feed/inventory` | Component/Ref: `FeedInventory.tsx:468, 482, 496, 1646-1800` | API: `POST /feed/suppliers, /feed/purchases, /feed/supplier-payments` | Backend: `feed.routes.ts` | DB: `TENANT: feed_suppliers, feed_purchases, feed_purchase_items, feed_supplier_payments, stock_movements, feed_cash_bank_ledger` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** पशुखाद्य पुरवठादाराकडून आलेल्या खरेदी बिलांची, उधारीची (payables), Weighted Avg Cost (WAC) आणि पुरवठादाराच्या पेमेंटची नोंद ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Inventory Manager, Accountant | Backend/Route permission: `feed:manage`
- **D. Preconditions:** feed:manage.
- **E. Inputs & Fields:** `Supplier: name, phone, GST/address; Purchase: supplierId, items, qty, unitCost, paidAmount, mode; Payment: amount, mode, ref` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Suppliers tab -> Add Feed Supplier. 2. Purchases tab -> Record Supplier Purchase. 3. Pay Supplier.
- **G. Immediate Effects (तातडीचा परिणाम):** Stock वाढतो, WAC अद्ययावत होतो, payables track होतात.
- **H. Downstream Effects (पुढील परिणाम):** COGS, Gross Profit, P&L आणि Cash/Bank Book.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Overpayment -> error.
- **K. Reversibility:** Audited entries.
- **L. Human Verification Method:** Purchase नंतर stock व payable दोन्ही बरोबर बदलतात का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-FEED-005` — Direct Customer Feed Repayment & Treasury Entry

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `FeedInventory / FeedAccountingTabs` | Route: `/feed/inventory` | Component/Ref: `FeedInventory.tsx:508, 533, 1801-1848, 1900-1950` | API: `POST /feed/repayments, POST /feed/cash-ledger/entry` | Backend: `feed.routes.ts` | DB: `TENANT: feed_customer_repayments, ledger_entries, feed_cash_bank_ledger` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्याने पशुखाद्याचे पैसे बिलाशिवाय थेट रोख/UPI ने दिले तर जमा करण्यासाठी व feed store चे स्वतंत्र float/expense नोंदवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `feed:sale / feed:manage`
- **D. Preconditions:** Customer dues किंवा treasury entry.
- **E. Inputs & Fields:** `Repayment: customerId, amount, mode, ref; CashEntry: direction, channel, amount, reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Repayments tab -> Record Repayment. 2. Cash Ledger tab -> Add Float / Expense.
- **G. Immediate Effects (तातडीचा परिणाम):** Customer outstanding कमी होते; Feed cash book अद्ययावत.
- **H. Downstream Effects (पुढील परिणाम):** Customer Detail Tab 6 व Ledger.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Validation errors.
- **K. Reversibility:** Audited ledger.
- **L. Human Verification Method:** Repayment नंतर customer outstanding कमी झाला का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-FEED-006` — Process Customer Feed Return

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `FeedInventory` | Route: `/feed/inventory` | Component/Ref: `FeedInventory.tsx:520, 1849-1899` | API: `POST /api/v1/feed/sales/:id/return` | Backend: `feed.routes.ts` | DB: `TENANT: feed_returns, feed_sales, stock_movements, ledger_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** पशुखाद्य परत आल्यास condition (SALEABLE/DAMAGED) नुसार stock मध्ये परत घेण्यासाठी किंवा write-off करून पैसे परत/credit करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Inventory Manager, Manager | Backend/Route permission: `feed:manage`
- **D. Preconditions:** Completed sale with returnableQuantity > 0.
- **E. Inputs & Fields:** `quantity, condition (SALEABLE/DAMAGED), reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sales tab मधून sale वर Return दाबा. 2. तपशील भरून "Confirm Return".
- **G. Immediate Effects (तातडीचा परिणाम):** Return नोंद; SALEABLE असल्यास stock परत वाढतो.
- **H. Downstream Effects (पुढील परिणाम):** Ledger credit किंवा cash refund.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Return qty > sold qty -> error.
- **K. Reversibility:** Immutable audit.
- **L. Human Verification Method:** DAMAGED return मुळे saleable stock वाढत नसल्याची खात्री करा.
- **M. Common Tester Mistakes:** None.

### `DA-FEED-007` — Feed Category Create, Product Edit, Manual Stock Adjust & Reconciliation (No UI)

- **A. Function Identity:** Module: `MOD-23` (Feed & Stock Inventory (incl. /feed/sales alias)) | Screen: `Backend/API Only` | Route: `N/A (No UI)` | Component/Ref: `api/index.ts:2140, 2184, 2374, 2489, 2502 (unused)` | API: `POST /feed/categories, PATCH /feed/products/:id, GET /feed/supplier-payments, POST /feed/adjustments, GET /feed/reconciliation` | Backend: `feed.routes.ts` | DB: `TENANT: feed_categories, feed_products, inventory_adjustments` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** Feed category तयार करणे, product edit करणे, नुकसान/audit adjustment करणे व reconciliation पाहण्यासाठी APIs आहेत पण UI नाही.
- **C. Users & Permissions:** कोण वापरू शकते: Inventory Manager / Admin | Backend/Route permission: `feed:manage`
- **D. Preconditions:** N/A
- **E. Inputs & Fields:** `N/A` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** UI नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** N/A
- **H. Downstream Effects (पुढील परिणाम):** N/A
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A
- **K. Reversibility:** N/A
- **L. Human Verification Method:** Check unused methods in `api/index.ts`.
- **M. Common Tester Mistakes:** None.

---

## MOD-24: Dairy Store Products (hasOwnShop Gated) (`DAIRY_ADMIN_OPS`)

### `DA-STORE-001` — Read-Only Fresh Dairy Milk Offerings Strip

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `DairyStoreProducts` | Route: `/dairy-store/products` | Component/Ref: `DairyStoreProducts.tsx:136-140, 438-466` | API: `GET /api/v1/dairy-store/milk-offerings` | Backend: `dairy-store.routes.ts:215, DairyStoreService.ts:226` | DB: `TENANT: dairy_sales_rate_configs, milk_tanks` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** `hasOwnShop` ON किंवा OFF काहीही असो, ताजे Cow/Buffalo (व Mixed) दूध नेहमी Dairy चेच उत्पादन राहील व त्याचा दर/stock approved sources मधूनच येईल हे स्पष्ट दाखवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_store:read/manage OR sales:read/retail/milk_debit`
- **D. Preconditions:** Active Dairy session (works for BOTH hasOwnShop=true and hasOwnShop=false!).
- **E. Inputs & Fields:** `None` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. `/dairy-store/products` उघडा. 2. वरच्या Read-Only Projection strip मध्ये Cow/Buffalo दर व stock पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Read-only milk cards दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** Buyer App ला `DAIRY_MILK` म्हणून हेच दिसते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** दर सेट नसल्यास "Rate not configured".
- **K. Reversibility:** बदल `/profile?tab=SALES_RATES` व `/milk-sales` मधूनच.
- **L. Human Verification Method:** `hasOwnShop=false` असतानाही direct URL वर ही strip दिसते का व खाली warning alert येतो का ते पहा.
- **M. Common Tester Mistakes:** ह्या दुधाचे दर इथून बदलता येतील असे समजणे.

### `DA-STORE-002` — List, Search & Filter Dairy Store Products + KPIs

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `DairyStoreProducts` | Route: `/dairy-store/products` | Component/Ref: `DairyStoreProducts.tsx:142-151, 468-540` | API: `GET /dairy-store/access, GET /dairy-store/products` | Backend: `dairy-store.routes.ts:193, 261` | DB: `CENTRAL: organizations.has_own_shop; TENANT: dairy_store_products, dairy_store_categories` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** तूप, पनीर, दही, लोणी इत्यादी Dairy च्या स्वतःच्या अतिरिक्त उत्पादनांची यादी व stock स्थिती पाहण्यासाठी (`hasOwnShop=true` असेल तरच).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_store:read/manage + hasOwnShop=true + ACTIVE dairy`
- **D. Preconditions:** hasOwnShop === true AND dairyStatus === ACTIVE.
- **E. Inputs & Fields:** `search, categoryFilter, availabilityFilter` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Dairy Store Products" उघडा. 2. Search/Filter वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** 4 KPI cards व product table दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Buyer App मध्ये `DAIRY_STORE` विभागात दिसतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** hasOwnShop=false -> warning alert व API 403 DAIRY_SHOP_NOT_ENABLED.
- **K. Reversibility:** Reset filters.
- **L. Human Verification Method:** Feed आणि Milk Tank पासून पूर्णपणे स्वतंत्र डेटा असल्याचे तपासा.
- **M. Common Tester Mistakes:** Cattle Feed येथे दिसेल असे समजणे.

### `DA-STORE-003` — Create / Edit Dairy Store Product (+ Image)

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `DairyStoreProducts` | Route: `/dairy-store/products` | Component/Ref: `DairyStoreProducts.tsx:163-227, 687-824` | API: `POST /dairy-store/products, PATCH /dairy-store/products/:id, POST /image` | Backend: `dairy-store.routes.ts:286, 320, 419` | DB: `TENANT: dairy_store_products, dairy_store_stock_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy च्या स्वतःच्या दुकानातील अतिरिक्त उत्पादने (ownership `DAIRY_STORE` locked) तयार व संपादित करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_store:manage + hasOwnShop=true`
- **D. Preconditions:** hasOwnShop=true, dairy_store:manage.
- **E. Inputs & Fields:** `name, sku (immutable after create), categoryId, unit, sellingPrice, packSize, openingStock, lowStockThreshold, availabilityStatus, description, image (JPEG/PNG/WEBP <=5MB)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Add Product" किंवा Edit दाबा. 2. तपशील व image भरा. 3. "Create Product" / "Save Changes".
- **G. Immediate Effects (तातडीचा परिणाम):** Optimistic version सह product सेव्ह व OPENING_STOCK movement नोंद होते.
- **H. Downstream Effects (पुढील परिणाम):** Customer App मधील Buyer Catalog मध्ये लगेच दिसू लागते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Client ने forged `hasOwnShop`/`ownershipType`/`sellerType`/`centralInventoryId` पाठवले तर 403.
- **K. Reversibility:** Edit किंवा Deactivate (DA-STORE-006).
- **L. Human Verification Method:** Duplicate SKU व negative price/stock नाकारले जातात का ते पहा.
- **M. Common Tester Mistakes:** Central Store उत्पादने इथून edit करता येतील अशी समजूत.

### `DA-STORE-004` — Update Product Selling Price

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `DairyStoreProducts` | Route: `/dairy-store/products` | Component/Ref: `DairyStoreProducts.tsx:229-248, 827-860` | API: `PATCH /dairy-store/products/:id/price` | Backend: `dairy-store.routes.ts:339` | DB: `TENANT: dairy_store_products` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** दूध दरांना धक्का न लावता फक्त त्या shop product ची विक्री किंमत optimistic locking ने बदलण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_store:manage + hasOwnShop=true`
- **D. Preconditions:** Product अस्तित्वात असावा.
- **E. Inputs & Fields:** `sellingPrice (>=0), expectedVersion` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. ₹ icon क्लिक करा. 2. नवी किंमत भरा. 3. "Update Price".
- **G. Immediate Effects (तातडीचा परिणाम):** Version +1 होऊन नवी किंमत सेव्ह होते.
- **H. Downstream Effects (पुढील परिणाम):** Buyer catalog आणि cart refresh मध्ये नवी किंमत दिसते (आधीच्या orders वर परिणाम नाही).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Concurrent update असल्यास 409 CONCURRENT_UPDATE_CONFLICT.
- **K. Reversibility:** पुन्हा किंमत बदलता येते.
- **L. Human Verification Method:** जुन्या milk procurement/sales दरांवर कोणताही परिणाम होत नाही हे तपासा.
- **M. Common Tester Mistakes:** None.

### `DA-STORE-005` — Atomic Stock Adjustment & Movement History

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `DairyStoreProducts` | Route: `/dairy-store/products` | Component/Ref: `DairyStoreProducts.tsx:250-276, 862-990` | API: `PATCH /dairy-store/products/:id/stock, GET /movements` | Backend: `dairy-store.routes.ts:359, 440` | DB: `TENANT: dairy_store_products, dairy_store_stock_movements` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Negative stock व concurrent overwrite रोखून append-only stock movement ledger जपत साठा कमी-जास्त करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_store:manage (adjust), read (history)`
- **D. Preconditions:** Product अस्तित्वात असावा.
- **E. Inputs & Fields:** `mode (DELTA_ADD/DELTA_SUB/SET), quantity (>=0), expectedVersion, reason` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Package icon दाबा -> mode व qty भरा -> Apply. 2. History icon ने ledger पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Stock बदलतो; 0 झाल्यास auto OUT_OF_STOCK, >0 झाल्यावर auto AVAILABLE.
- **H. Downstream Effects (पुढील परिणाम):** Buyer ordering stock reservation या stock वर चालते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Negative stock -> 400; stale version -> 409.
- **K. Reversibility:** उलट DELTA देऊन समायोजन.
- **L. Human Verification Method:** Stock 0 होताच availability OUT_OF_STOCK होते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-STORE-006` — Change Availability, Activate/Deactivate & Standalone Image Upload

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `DairyStoreProducts` | Route: `/dairy-store/products` | Component/Ref: `DairyStoreProducts.tsx:278-323, 595-665, 902-934` | API: `PATCH /availability, PATCH /status, POST /image` | Backend: `dairy-store.routes.ts:381, 400, 419` | DB: `TENANT: dairy_store_products; Disk/Object Storage: ProductImageStorage` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** उत्पादन delete न करता सुरक्षितपणे hide/archive करण्यासाठी व signed URL ने सुरक्षित फोटो upload करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_store:manage`
- **D. Preconditions:** Product अस्तित्वात असावा.
- **E. Inputs & Fields:** `availabilityStatus dropdown, Activate/Deactivate toggle, Image file (JPEG/PNG/WEBP <=5MB)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Availability बदला किंवा Activate/Deactivate दाबा किंवा Image modal ने फोटो upload करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Buyer catalog मधून लपते/दिसते; image साठी HMAC-signed URL तयार होतो.
- **H. Downstream Effects (पुढील परिणाम):** Customer App मध्ये फक्त active + visible उत्पादने दिसतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** 5MB पेक्षा मोठा किंवा चुकीचा mime type -> rejected.
- **K. Reversibility:** Reactivate / Change availability.
- **L. Human Verification Method:** Signed image URL मध्ये Bearer न देताही <img> लोड होते का व tampered token 403 देते का ते पहा.
- **M. Common Tester Mistakes:** Base64 थेट DB मध्ये सेव्ह होतो अशी समजूत (फक्त storage key + SHA-256 metadata DB मध्ये आहे!).

### `DA-STORE-007` — Custom Dairy Store Category Creation (No UI)

- **A. Function Identity:** Module: `MOD-24` (Dairy Store Products (hasOwnShop Gated)) | Screen: `Backend/API Only` | Route: `N/A (No UI)` | Component/Ref: `api/index.ts:4785, 4789 (unused)` | API: `GET/POST /api/v1/dairy-store/categories` | Backend: `dairy-store.routes.ts:229, 242` | DB: `TENANT: dairy_store_categories` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** Default categories व्यतिरिक्त Dairy स्वतःची custom shop category तयार करू शकण्याची सुविधा.
- **C. Users & Permissions:** कोण वापरू शकते: Dairy Admin | Backend/Route permission: `dairy_store:manage`
- **D. Preconditions:** hasOwnShop=true.
- **E. Inputs & Fields:** `name, description, sortOrder` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** UI मध्ये "Add Category" button/modal नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** N/A
- **H. Downstream Effects (पुढील परिणाम):** N/A
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A
- **K. Reversibility:** N/A
- **L. Human Verification Method:** DairyStoreProducts.tsx मध्ये फक्त filter/select आहेत, create नाही.
- **M. Common Tester Mistakes:** None.

---

## MOD-25: Buyer Orders & Delivery Policy (`DAIRY_ADMIN_OPS`)

### `DA-ORDER-001` — List & Filter Dairy Buyer Orders

- **A. Function Identity:** Module: `MOD-25` (Buyer Orders & Delivery Policy) | Screen: `DairyOrdersPage` | Route: `/dairy-store/orders` | Component/Ref: `DairyOrdersPage.tsx:66-70, 185-270` | API: `GET /api/v1/dairy-store/orders?status=` | Backend: `dairy-orders.routes.ts:127` | DB: `CENTRAL: buyer_seller_orders, buyer_order_items` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** या Dairy कडे आलेल्या Fresh Milk व Dairy Store ऑर्डर्स (Central Store ऑर्डर्सशिवाय) पाहण्यासाठी व status नुसार filter करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_orders:read OR dairy_orders:manage`
- **D. Preconditions:** dairy_orders:read/manage (works even if hasOwnShop=false!).
- **E. Inputs & Fields:** `statusFilter (ALL/PLACED/ACCEPTED/PREPARING/READY_FOR_DISPATCH/OUT_FOR_DELIVERY/DELIVERED/CANCELLED/REJECTED)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Sidebar मधून "Buyer Orders & Delivery" उघडा. 2. Status dropdown वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** फक्त या Dairy च्याच orders दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** CROSS_TENANT_FORBIDDEN (403) if forged org.
- **K. Reversibility:** Reset filter.
- **L. Human Verification Method:** Central Store (`DFARM_STORE`) orders इथे दिसत नाहीत याची खात्री करा.
- **M. Common Tester Mistakes:** `hasOwnShop=false` असेल तर Buyer Orders बंद असतील अशी समजूत (ताजे दूध orders साठी हे चालू राहते!).

### `DA-ORDER-002` — Order Detail, Items & Status Timeline Modal

- **A. Function Identity:** Module: `MOD-25` (Buyer Orders & Delivery Policy) | Screen: `DairyOrdersPage` | Route: `/dairy-store/orders` | Component/Ref: `DairyOrdersPage.tsx:273-325` | API: `Uses loaded order detail` | Backend: `dairy-orders.routes.ts:143` | DB: `CENTRAL: buyer_seller_orders, buyer_order_items, buyer_order_status_history` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** ऑर्डरचा पत्ता, items (`DAIRY_MILK` / `DAIRY_STORE`), आणि संपूर्ण status history पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_orders:read/manage`
- **D. Preconditions:** Order उपलब्ध.
- **E. Inputs & Fields:** `"View" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "View" क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Timeline modal उघडते.
- **H. Downstream Effects (पुढील परिणाम):** COD व Cancel actions.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** None.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** Items मध्ये sourceType स्पष्ट दिसते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-ORDER-003` — Order Fulfilment Transitions (Accept → Prepare → Ready → Out → Deliver / Reject / Cancel)

- **A. Function Identity:** Module: `MOD-25` (Buyer Orders & Delivery Policy) | Screen: `DairyOrdersPage` | Route: `/dairy-store/orders` | Component/Ref: `DairyOrdersPage.tsx:29-42, 83-98, 240-262, 328-355` | API: `POST /api/v1/dairy-store/orders/:orderId/status` | Backend: `dairy-orders.routes.ts:159, BuyerOrderService.ts` | DB: `CENTRAL: buyer_seller_orders, buyer_order_status_history, buyer_inventory_reservations, buyer_notification_outbox` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Order lifecycle सुरक्षित state machine नुसार पुढे नेण्यासाठी आणि stock reservation commit/release करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_orders:manage`
- **D. Preconditions:** dairy_orders:manage.
- **E. Inputs & Fields:** `Action click; Reject/Cancel साठी required reason (>=3 chars). NOTE: `assigneeName` state आहे पण UI input नाही (dead state!).` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row किंवा modal मधून पुढची status action क्लिक करा. 2. Reject/Cancel असल्यास कारण भरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Order status बदलतो व timeline मध्ये actor/reason नोंद होते.
- **H. Downstream Effects (पुढील परिणाम):** Buyer ला notification outbox मधून सूचना; Reject/Cancel झाल्यावर reserved stock release.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Invalid transition -> backend error.
- **K. Reversibility:** Terminal states (DELIVERED/CANCELLED/REJECTED) बदलता येत नाहीत.
- **L. Human Verification Method:** PLACED -> ACCEPTED -> PREPARING -> READY_FOR_DISPATCH -> OUT_FOR_DELIVERY -> DELIVERED प्रवाह तपासा.
- **M. Common Tester Mistakes:** Delivery boy चे नाव भरण्यासाठी field दिसेल अशी समजूत (`assigneeName` UI मध्ये rendered नाही).

### `DA-ORDER-004` — Confirm Cash-on-Delivery (COD) Collected

- **A. Function Identity:** Module: `MOD-25` (Buyer Orders & Delivery Policy) | Screen: `DairyOrdersPage` | Route: `/dairy-store/orders` | Component/Ref: `DairyOrdersPage.tsx:100-108, 309-313` | API: `POST /api/v1/dairy-store/orders/:orderId/cod-collected` | Backend: `dairy-orders.routes.ts:183` | DB: `CENTRAL: buyer_seller_orders (cod_collected_at, cod_collected_by, payment_status)` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** COD ऑर्डरची रक्कम प्रत्यक्षात हातात आल्याची खात्री नोंदवून payment status `COD_COLLECTED` करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_orders:manage`
- **D. Preconditions:** paymentMethod === COD AND paymentStatus !== COD_COLLECTED.
- **E. Inputs & Fields:** `"Confirm COD Collected" button (inside detail modal)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Detail modal उघडा. 2. "Confirm COD Collected" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** paymentStatus `COD_COLLECTED` होते.
- **H. Downstream Effects (पुढील परिणाम):** Cash reconciliation साठी पुरावा.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Online order -> inapplicable.
- **K. Reversibility:** Immutable.
- **L. Human Verification Method:** Collect केल्यावर badge हिरवा होते का ते पहा.
- **M. Common Tester Mistakes:** हे Dairy Cash & Bank Book मध्ये आपोआप entry टाकते असे समजणे — तपासून पहा (control-plane `buyer_seller_orders` vs tenant `dairy_cash_bank_entries`!).

### `DA-ORDER-005` — Configure PIN-Based Delivery Coverage & Payment Policy

- **A. Function Identity:** Module: `MOD-25` (Buyer Orders & Delivery Policy) | Screen: `DairyOrdersPage` | Route: `/dairy-store/orders` | Component/Ref: `DairyOrdersPage.tsx:72-76, 110-143, 358-401` | API: `GET/PUT /api/v1/dairy-store/delivery-policy` | Backend: `dairy-orders.routes.ts:89, 104` | DB: `CENTRAL: buyer_seller_delivery_policies` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कोणत्या 6-digit PIN codes वर delivery द्यायची, COD/Online/Subscriptions चालू ठेवायचे का, delivery charge व tax % ठरवण्यासाठी (Dairy discovery radius पेक्षा वेगळे; default fail-closed = FALSE!).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_orders:manage`
- **D. Preconditions:** dairy_orders:manage.
- **E. Inputs & Fields:** `deliveryEnabled, serviceablePinCodes (CSV), codEnabled, onlinePaymentEnabled, subscriptionsEnabled, deliveryCharge, taxRatePercent` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Delivery Coverage Policy" दाबा. 2. PINs व toggles सेट करा. 3. "Save Policy".
- **G. Immediate Effects (तातडीचा परिणाम):** Coverage banner अद्ययावत होते.
- **H. Downstream Effects (पुढील परिणाम):** Customer App checkout वर फक्त या PIN codes साठीच ही Dairy deliverable म्हणून दिसते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अवैध PIN किंवा charge < 0 -> backend error.
- **K. Reversibility:** deliveryEnabled बंद करून थांबवता येते.
- **L. Human Verification Method:** न नोंदवलेल्या PIN code वर buyer checkout block होते का ते पहा.
- **M. Common Tester Mistakes:** Delivery slots (`slots` JSON) व `freeDeliveryMinOrder` UI मध्ये नाहीत (backend मध्ये आहेत — partial policy form!).

### `DA-ORDER-006` — Initiate Order Refund & View Order Notifications (No UI)

- **A. Function Identity:** Module: `MOD-25` (Buyer Orders & Delivery Policy) | Screen: `Backend/API Only` | Route: `N/A (No UI)` | Component/Ref: `api/index.ts:4958, 4968 (unused in UI)` | API: `POST /dairy-store/orders/:orderId/refund, GET /dairy-store/notifications` | Backend: `dairy-orders.routes.ts:202, 224` | DB: `CENTRAL: buyer_refunds, buyer_notification_outbox` | Status: `BACKEND ONLY`
- **B. Business Purpose (का आहे):** Online paid ऑर्डर रद्द झाल्यावर refund सुरू करण्यासाठी व ऑर्डर notification inbox पाहण्यासाठी API आहे पण UI नाही.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Dairy Admin | Backend/Route permission: `dairy_orders:manage / read`
- **D. Preconditions:** N/A
- **E. Inputs & Fields:** `N/A` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** UI नाही.
- **G. Immediate Effects (तातडीचा परिणाम):** N/A
- **H. Downstream Effects (पुढील परिणाम):** N/A
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** N/A
- **K. Reversibility:** N/A
- **L. Human Verification Method:** Check `dairy-orders.routes.ts:202, 224`.
- **M. Common Tester Mistakes:** None.

---

## MOD-26: Devices, Station Monitoring & EKOMILK Calibration Panel (`DAIRY_ADMIN_OPS`)

### `DA-DEV-001` — Live Station Telemetry, KPI Cards & Filters

- **A. Function Identity:** Module: `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | Screen: `DeviceManagement` | Route: `/devices` | Component/Ref: `DeviceManagement.tsx:79-108, 439-515` | API: `GET /dairy-admin/stations, SSE /dairy-admin/events` | Backend: `dairy-admin.routes.ts:1041` | DB: `TENANT: devices, device_sync_state` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** सर्व Collection Kiosks आणि ESP32 BLE bridges चे Online (<3m), Degraded, Offline (>15m), Blocked व Pending Sync queue live पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Operator | Backend/Route permission: `devices:read OR devices:manage OR collections:intake`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `centerId dropdown, statusFilter tabs (ALL/ONLINE/DEGRADED/OFFLINE/BLOCKED), Refresh` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Devices & Hardware" उघडा. 2. KPI cards वर क्लिक करून filter करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Live SSE किंवा 15s polling द्वारे यादी दिसते.
- **H. Downstream Effects (पुढील परिणाम):** Header offline count याच्याशी निगडीत.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Heartbeat वेळ आणि relative timestamp अचूक दिसतात का ते पहा.
- **M. Common Tester Mistakes:** Super Admin चे AMC/Hardware Inventory इथे दिसेल अशी समजूत (ते Super Admin मध्ये आहे).

### `DA-DEV-002` — Register / Re-authorize Station or ESP32 BLE Bridge

- **A. Function Identity:** Module: `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | Screen: `DeviceManagement` | Route: `/devices` | Component/Ref: `DeviceManagement.tsx:144-199, 535-695` | API: `POST /api/v1/devices/register` | Backend: `devices.routes.ts` | DB: `TENANT: devices, audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** नवीन Collection Kiosk साठी one-time cryptographic token जारी करण्यासाठी किंवा ESP32 BLE Bridge (`DFARM-ESP32-*`) ला केंद्राशी authorize करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager (devices:manage) | Backend/Route permission: `Backend: devices:manage (UI button unguarded!)`
- **D. Preconditions:** किमान 1 active center.
- **E. Inputs & Fields:** `deviceIdentifier (3–100 chars), centerId, deviceType (COUNTER_TERMINAL/REGISTRATION_TABLET/MOBILE_COLLECTOR), appVersion?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Register Device / ESP32" किंवा row वरील "Re-authorize" क्लिक करा. 2. तपशील भरा. 3. Submit. 4. One-time token copy करा (पुन्हा दिसत नाही!).
- **G. Immediate Effects (तातडीचा परिणाम):** Device नोंद होते व hashed token DB मध्ये जतन होते.
- **H. Downstream Effects (पुढील परिणाम):** Collection App ला station commissioning साठी आणि ESP32 BLE readings स्वीकारण्यासाठी अनिवार्य.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Operator ने submit केल्यास backend 403.
- **K. Reversibility:** Block किंवा Re-authorize करून token बदलता येते.
- **L. Human Verification Method:** Token फक्त एकदाच (password input + copy) दिसतो का ते पहा.
- **M. Common Tester Mistakes:** ESP32 firmware मध्ये token paste करावा लागेल असे समजणे (नाही!).

### `DA-DEV-003` — Block / Unblock Collection Station

- **A. Function Identity:** Module: `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | Screen: `DeviceManagement` | Route: `/devices` | Component/Ref: `DeviceManagement.tsx:110-142, 697-735` | API: `POST /dairy-admin/stations/:id/block, /unblock` | Backend: `dairy-admin.routes.ts:1149, 1260` | DB: `TENANT: devices, audit_logs, dashboard_events_outbox` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** चोरी झालेला किंवा संशयास्पद kiosk त्वरित block करून त्यावरून दूध संकलन/sync थांबवण्यासाठी किंवा पुन्हा सुरू करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager | Backend/Route permission: `Backend hardcoded roles: PRIMARY_DAIRY_ADMIN, DAIRY_ADMIN, SUPER_ADMIN, DAIRY_OWNER, CENTER_MANAGER (NOT permission-key checked!)`
- **D. Preconditions:** Station नोंदलेले असावे.
- **E. Inputs & Fields:** `Block: optional reason via ConfirmationModal; Unblock: confirm` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Block" किंवा "Unblock" दाबा. 2. Confirm करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status BLOCKED होते व SSE `DEVICE_BLOCKED` broadcast होते.
- **H. Downstream Effects (पुढील परिणाम):** Blocked device ला collection व sync नाकारले जाते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** SECURITY NOTE: Backend role list वापरते (`devices:manage` override ignore होतो!) आणि CENTER_MANAGER check मध्ये `centerId` null/multi असल्यास gap होऊ शकते (Prompt 4 मध्ये test करा!).
- **K. Reversibility:** Unblock / Block toggle.
- **L. Human Verification Method:** Block झाल्यावर station status लाल BLOCKED होते का ते पहा.
- **M. Common Tester Mistakes:** Permission revoke केल्यावरही Dairy Admin block करू शकतो हे माहित नसणे.

### `DA-DEV-004` — EKOMILK BLE Calibration Config, Encrypted Passcode Vault & Dev Mode

- **A. Function Identity:** Module: `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | Screen: `EkomilkCalibrationPanel` | Route: `/devices` | Component/Ref: `EkomilkCalibrationPanel.tsx:254-534, 987-1608` | API: `GET /calibration/config, /audit; PUT /passcodes; POST /ticket-key, /developer-mode` | Backend: `devices.routes.ts, DeviceCalibrationService.ts, DeviceCalibrationSecretVault.ts` | DB: `TENANT: device_calibration_configs, device_calibration_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** EKOMILK मशीनचे calibration passcodes AES-256-GCM ने सुरक्षित vault मध्ये ठेवण्यासाठी, per-device ticket key provision व Developer Mode attestation नियंत्रित करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner / Primary Admin | Backend/Route permission: `Owner / Admin (devices:manage)`
- **D. Preconditions:** CALIBRATION_VAULT_KEY_HEX / DATA_ENCRYPTION_KEY_HEX; Web Bluetooth साठी Chrome.
- **E. Inputs & Fields:** `BLE connect/verify key, passcodes, devMode note` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. `/devices` खाली EKOMILK panel उघडा. 2. BLE Connect / Refresh करा. 3. Encrypted passcodes save करा व ticket key provision करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Passcodes encrypt होऊन जतन होतात (plaintext कधीच परत येत नाही!).
- **H. Downstream Effects (पुढील परिणाम):** Signed calibration ticket साठी आवश्यक.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Hardware नसल्यास BLE connect होणार नाही.
- **K. Reversibility:** Passcodes update किंवा ticket key revoke (API only).
- **L. Human Verification Method:** Audit logs मध्ये कुठेही passcode secret leak होत नाही का ते पहा.
- **M. Common Tester Mistakes:** येथे passcode वाचता येईल असे समजणे (write-only vault).

### `DA-DEV-005` — EKOMILK Adjustment Request/Confirm, Signed Ticket & Execution Result

- **A. Function Identity:** Module: `MOD-26` (Devices, Station Monitoring & EKOMILK Calibration Panel) | Screen: `EkomilkCalibrationPanel` | Route: `/devices` | Component/Ref: `EkomilkCalibrationPanel.tsx:559-746, 1180-1695` | API: `POST /adjustment/request, /confirm, /tickets, /execution-result` | Backend: `devices.routes.ts, DeviceCalibrationService.ts` | DB: `TENANT: device_calibration_execution_tickets, device_calibration_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** प्रत्यक्ष EKOMILK analyzer वर सुरक्षित, audited व monotonic ticket क्रमांकासह ±0.10 FAT/SNF keypad calibration करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner / Admin | Backend/Route permission: `Owner / Admin (devices:manage)`
- **D. Preconditions:** BLE connected + device key verified + ticket key provisioned.
- **E. Inputs & Fields:** `Request +0.10 / -0.10 adjustment, confirm, Run Calibration / Abort` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Request adjustment. 2. Confirm. 3. Issue ticket & Run Calibration via BLE GATT.
- **G. Immediate Effects (तातडीचा परिणाम):** Execution ticket तयार होऊन BLE वर पाठवले जाते व निकाल log होतो.
- **H. Downstream Effects (पुढील परिणाम):** Audit trail मध्ये प्रत्येक step नोंद होतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Physical machine verify झाले नसल्यास runtime unverified.
- **K. Reversibility:** Abort / विरुद्ध adjustment.
- **L. Human Verification Method:** `ekomilk-calibration-admin.test.tsx` तपासा.
- **M. Common Tester Mistakes:** हे सर्व analyzers (उदा. MILKANA) वर चालेल असे समजणे.

---

## MOD-27: Reports Hub & Operating Expenses (`DAIRY_ADMIN_OPS`)

### `DA-REPORT-001` — Owner Financial & Collection Reports (13 Reports)

- **A. Function Identity:** Module: `MOD-27` (Reports Hub & Operating Expenses) | Screen: `ReportsHub (Owner)` | Route: `/reports` | Component/Ref: `ReportsHub.tsx:120-250, 364-396` | API: `GET /reports/{collections,shift-summary,period-collection,center-performance,farmer-collection,profit-loss,billing-obligations,cash-bank-book,farmer-outstanding,advances,bonus,milk-sales,feed}` | Backend: `reports.routes.ts, ReportingService.ts` | DB: `TENANT: सर्व operational/financial tables` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मालकाला सर्व १३ अधिकृत व्यवसाय व आर्थिक अहवाल (दैनिक, शिफ्ट, मासिक/वार्षिक, केंद्र कामगिरी, शेतकरी संकलन, नफा-तोटा P&L, देय बिले, कॅश/बँक, थकबाकी, उचल, बोनस, दूध विक्री, पशुखाद्य) देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant, Center Manager (scoped) | Backend/Route permission: `reports:dairy_read OR module-specific read (cash-bank-book requires org-wide!)`
- **D. Preconditions:** Online + authorized permission.
- **E. Inputs & Fields:** `fromDate, toDate, centerId, granularity (daily/monthly/yearly), shiftFilter` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Reports Hub उघडा. 2. डावीकडून अहवाल निवडा. 3. Filters सेट करा.
- **G. Immediate Effects (तातडीचा परिणाम):** PostgreSQL verified रिपोर्ट व summary cards दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** KG आणि Liters वेगळे दाखवले जातात (mixed-unit guard!).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Cash-bank-book center-scoped staff साठी लपलेले.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** सर्व 13 reports लोड होतात व P&L आकडे Cash Book/Sales/Feed शी जुळतात का ते पहा.
- **M. Common Tester Mistakes:** सर्व 13 reports एकाच permission ने चालतील असे समजणे.

### `DA-REPORT-002` — Staff & Operations Reports (6 Reports)

- **A. Function Identity:** Module: `MOD-27` (Reports Hub & Operating Expenses) | Screen: `ReportsHub (Operations)` | Route: `/reports` | Component/Ref: `ReportsHub.tsx:251-305, 400-410` | API: `GET /reports/{staff-activity,device-health,pending-approvals,rate-charts,registration-directory,audit-history}` | Backend: `reports.routes.ts` | DB: `TENANT: audit_logs, devices, customer_registration_records, rate_charts, customers` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कर्मचाऱ्यांची हालचाल, उपकरण आरोग्य, प्रलंबित मंजुरी, दर तक्ते, नोंदणी यादी व audit इतिहास एकाच केंद्रात पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Auditor | Backend/Route permission: `reports:dairy_read OR module-specific read`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `Date/center filters` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Staff & Center Operations" गटातील 6 अहवाल तपासा.
- **G. Immediate Effects (तातडीचा परिणाम):** Server-verified report डेटा.
- **H. Downstream Effects (पुढील परिणाम):** Exports साठी सज्ज.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** NOTE: Catalog `pending-approvals` मध्ये `rate_charts:approve` key आहे जी catalog मध्ये नाही (`APPROVE_RATE_CHART` आहे!).
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** प्रत्येक report मध्ये PII masked असल्याची खात्री करा.
- **M. Common Tester Mistakes:** None.

### `DA-REPORT-003` — Farmer Statements & Document Generator (8 Doc Types)

- **A. Function Identity:** Module: `MOD-27` (Reports Hub & Operating Expenses) | Screen: `ReportsHub (Farmer Docs)` | Route: `/reports` | Component/Ref: `ReportsHub.tsx:66-76, 306-318, 412, 468` | API: `GET /reports/farmer-documents?type=...&customerId=...&format=...` | Backend: `reports.routes.ts, FarmerDocumentService.ts` | DB: `TENANT: customers, milk_collections, ledger_entries, monthly_bills, customer_payments, customer_advances, annual_bonus_allocations` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कोणत्याही शेतकऱ्याचे 8 अधिकृत कागदपत्रे (Account Statement, Milk Collection, Monthly Bill, Payment Receipt, Advance Statement, Advance Recovery, Annual Bonus, Outstanding Balance) छापून देण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Admin, Accountant, Manager | Backend/Route permission: `reports:dairy_read / customers:read / billing:read / ledger:read`
- **D. Preconditions:** Online + farmer निवडलेला.
- **E. Inputs & Fields:** `selectedFarmerId, selectedFarmerDocType, dates, locale` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Farmer Statements & Documents" निवडा. 2. Farmer व doc type निवडा. 3. Preview/PDF/Excel/CSV.
- **G. Immediate Effects (तातडीचा परिणाम):** Document तयार होतो (masked bank/Aadhaar/PAN).
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Farmer न निवडल्यास error.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** PDF मध्ये Aadhaar/PAN/full bank masked असल्याची खात्री करा.
- **M. Common Tester Mistakes:** None.

### `DA-REPORT-004` — Localized Export Engine (PDF / Excel XLSX / CSV / A4 Print Preview)

- **A. Function Identity:** Module: `MOD-27` (Reports Hub & Operating Expenses) | Screen: `ReportsHub` | Route: `/reports` | Component/Ref: `ReportsHub.tsx:460-500, 885-920, DocumentPrintModal.tsx` | API: `GET <reportEndpoint>?format=pdf|xlsx|csv&locale=en|mr|kn` | Backend: `ReportPdfGenerator.ts, ReportSpreadsheetExporter.ts, ReportLocalization.ts` | DB: `TENANT (read)` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** मराठी/इंग्रजी/कन्नड भाषेत व्यावसायिक A4 Print, PDF, Excel (formula-safe) व CSV exports काढण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Authorized Staff | Backend/Route permission: `Same as active report`
- **D. Preconditions:** Online.
- **E. Inputs & Fields:** `PDF, Excel, CSV, A4 Preview buttons` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Report निवडा. 2. हवे ते format क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** Authenticated blob डाउनलोड किंवा DocumentPrintModal उघडतो.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Server export timeout किंवा 403.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Excel मध्ये formula injection (`=`, `+`, `-`, `@`) sanitized आहे का ते Prompt 4 मध्ये तपासा.
- **M. Common Tester Mistakes:** None.

### `DA-REPORT-005` — Record Operating Expense (for P&L)

- **A. Function Identity:** Module: `MOD-27` (Reports Hub & Operating Expenses) | Screen: `ReportsHub` | Route: `/reports` | Component/Ref: `ReportsHub.tsx:442, 878, 1337-1395` | API: `POST /api/v1/reports/operating-expenses` | Backend: `reports.routes.ts` | DB: `TENANT: dairy_operating_expenses, dairy_cash_bank_entries` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** वीज बिल, भाडे, वाहतूक, रसायन/maintenance सारखे Dairy चे दैनंदिन खर्च नोंदवून खरा नफा-तोटा (P&L) काढण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant, Center Manager | Backend/Route permission: `expenses:manage / billing:manage`
- **D. Preconditions:** Online.
- **E. Inputs & Fields:** `category (ELECTRICITY etc.), amount (>0), description, paymentMode` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Record Expense" दाबा. 2. तपशील भरा. 3. "Save Expense".
- **G. Immediate Effects (तातडीचा परिणाम):** खर्च जतन होतो व P&L update होते.
- **H. Downstream Effects (पुढील परिणाम):** Cash & Bank Book outflow व P&L net profit कमी होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** GAP: `reports.getOperatingExpenses` व `reports.reverseOperatingExpense` APIs unused आहेत — खर्च reverse/list करायला स्वतंत्र UI नाही!
- **K. Reversibility:** UI मधून reverse करता येत नाही (API only!).
- **L. Human Verification Method:** Expense नंतर P&L मध्ये expense वाढलेला व profit कमी झालेला दिसला पाहिजे.
- **M. Common Tester Mistakes:** None.

---

## MOD-28: Staff & Granular Permissions (`DAIRY_ADMIN_OPS`)

### `DA-STAFF-001` — List Staff Members & Effective Permissions

- **A. Function Identity:** Module: `MOD-28` (Staff & Granular Permissions) | Screen: `StaffManagement` | Route: `/staff` | Component/Ref: `StaffManagement.tsx:35-51, 160-290` | API: `GET /staff, GET /staff/centers, GET /staff/permissions/catalog` | Backend: `staff.routes.ts:104, 136, 236` | DB: `CENTRAL/SHARED: users, user_center_assignments, dairy_centers, staff_permission_grants` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy चे सर्व staff खाते, भूमिका, नेमलेले center व effective permissions पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Primary Admin, Dairy Admin, Center Manager (read) | Backend/Route permission: `dairy:read_staff OR dairy:manage_staff OR MANAGE_STAFF`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `Refresh button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Staff & Permissions" उघडा.
- **G. Immediate Effects (तातडीचा परिणाम):** Staff यादी दिसते (Primary Admin row protected).
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** Primary Admin row वर Suspend/Permissions लपलेले आहेत का ते पहा.
- **M. Common Tester Mistakes:** इथे salary किंवा attendance दिसेल अशी समजूत (ते `/hr/*` मध्ये आहे!).

### `DA-STAFF-002` — Onboard New Staff / Collection Operator

- **A. Function Identity:** Module: `MOD-28` (Staff & Granular Permissions) | Screen: `StaffManagement` | Route: `/staff` | Component/Ref: `StaffManagement.tsx:107-158, 355-495` | API: `POST /api/v1/staff` | Backend: `staff.routes.ts:358` | DB: `CENTRAL & TENANT: users, user_center_assignments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** नवीन Collection Operator, Supervisor, Center Manager, Registration Officer, Accountant, Inventory Manager किंवा Delegated Dairy Admin तयार करून center शी बांधण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Primary Admin, Dairy Admin | Backend/Route permission: `MANAGE_STAFF (aliased to dairy:manage_staff)`
- **D. Preconditions:** MANAGE_STAFF / dairy:manage_staff.
- **E. Inputs & Fields:** `fullName (>=2), mobileNumber (10-digit), role (7 options), centerId, counterName, email?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Onboard Operator" दाबा. 2. तपशील भरा. 3. "Confirm & Onboard".
- **G. Immediate Effects (तातडीचा परिणाम):** Staff खाते तयार होऊन Collection App व Dairy Admin मध्ये login पात्र होते.
- **H. Downstream Effects (पुढील परिणाम):** नवा operator त्या center च्या डेटापुरताच मर्यादित (center-scoped) राहतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Duplicate mobile किंवा invalid phone -> error.
- **K. Reversibility:** Suspend (DA-STAFF-003).
- **L. Human Verification Method:** नव्या मोबाईलने Collection App / Dairy Admin मध्ये login करून फक्त त्याचेच menus/center दिसतात का ते पहा.
- **M. Common Tester Mistakes:** येथे center assignment नंतर edit करता येते असे समजणे (UI मध्ये फक्त onboarding वेळी देता येते; HR Employee मध्ये वेगळे center assignment आहे!).

### `DA-STAFF-003` — Suspend / Activate Staff Access

- **A. Function Identity:** Module: `MOD-28` (Staff & Granular Permissions) | Screen: `StaffManagement` | Route: `/staff` | Component/Ref: `StaffManagement.tsx:135-143, 250-270` | API: `PATCH /api/v1/staff/:id/status` | Backend: `staff.routes.ts:1143` | DB: `CENTRAL & TENANT: users, revoked_tokens` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** काम सोडलेल्या किंवा संशयास्पद staff चा प्रवेश त्वरित बंद करण्यासाठी (जुना इतिहास न मिटवता).
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Primary Admin, Dairy Admin | Backend/Route permission: `MANAGE_STAFF`
- **D. Preconditions:** Target !== PRIMARY_DAIRY_ADMIN.
- **E. Inputs & Fields:** `Suspend / Activate button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वरील "Suspend" किंवा "Activate" दाबा (confirmation modal नाही — थेट call!).
- **G. Immediate Effects (तातडीचा परिणाम):** Status तात्काळ बदलतो.
- **H. Downstream Effects (पुढील परिणाम):** Suspended staff चे पुढचे सर्व API calls `accountAuthorityService.verifyStaff` मधून 401/403 block होतात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Primary Admin suspend -> blocked.
- **K. Reversibility:** Activate ने परत सुरू.
- **L. Human Verification Method:** Suspend केल्यावर त्या staff चा चालू session reject होतो का ते Prompt 4 मध्ये तपासा.
- **M. Common Tester Mistakes:** Confirm modal नसल्याने चुकून एका क्लिकवर suspend होऊ शकते (UX gap!).

### `DA-STAFF-004` — Grant / Revoke Granular Permission Overrides (with Expiry)

- **A. Function Identity:** Module: `MOD-28` (Staff & Granular Permissions) | Screen: `StaffManagement` | Route: `/staff` | Component/Ref: `StaffManagement.tsx:73-105, 500-630` | API: `GET /staff/:id/permissions, POST /staff/:id/permissions` | Backend: `staff.routes.ts:263, 304, PermissionService.ts` | DB: `SHARED: staff_permission_grants, staff_permission_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** रोल बदलण्याऐवजी विशिष्ट staff ला एखादी अतिरिक्त permission तात्पुरती/कायमची देणे (GRANT) किंवा काढून घेणे (REVOKE) — उदा. Rate Chart Checker.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Primary Admin (आणि delegated admin) | Backend/Route permission: `MANAGE_RATE_CHART_PERMISSIONS OR MANAGE_STAFF`
- **D. Preconditions:** Target staff !== PRIMARY_DAIRY_ADMIN / FARMER / BUYER.
- **E. Inputs & Fields:** `permissionKey (from catalog), grantType (GRANT/REVOKE), reason (min 5 chars), expiresAt?` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Row वर "Permissions" क्लिक करा. 2. Capability, GRANT/REVOKE, कारण व optional expiry भरा. 3. "Apply Permission Override".
- **G. Immediate Effects (तातडीचा परिणाम):** Effective permissions लगेच अद्ययावत होतात.
- **H. Downstream Effects (पुढील परिणाम):** पुढील API request वर `authenticate.ts` DB मधून ताज्या permissions लोड करून लागू करते!
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Primary Admin कडून `MANAGE_RATE_CHART_PERMISSIONS` revoke -> 403 PROTECTED_PRIMARY_ADMIN.
- **K. Reversibility:** विरुद्ध override (GRANT <-> REVOKE).
- **L. Human Verification Method:** REVOKE नंतर तो staff संबंधित API call करू शकत नाही हे तपासा.
- **M. Common Tester Mistakes:** `MANAGE_RFID` catalog मध्ये नाही म्हणून ती override देता येत नाही!

### `DA-STAFF-005` — View Permission Audit Trail Modal

- **A. Function Identity:** Module: `MOD-28` (Staff & Granular Permissions) | Screen: `StaffManagement` | Route: `/staff` | Component/Ref: `StaffManagement.tsx:79-83, 632-678` | API: `GET /api/v1/staff/permissions/audit` | Backend: `staff.routes.ts:116` | DB: `SHARED: staff_permission_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कोणी, कोणाला, कधी आणि का permission दिली/काढली याचा immutable इतिहास पाहण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Auditor | Backend/Route permission: `dairy:read_staff / audit:read / MANAGE_RATE_CHART_PERMISSIONS`
- **D. Preconditions:** Authorized.
- **E. Inputs & Fields:** `"Permission Audit" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Top button "Permission Audit" दाबा.
- **G. Immediate Effects (तातडीचा परिणाम):** Modal मध्ये शेवटच्या 200 नोंदी दिसतात.
- **H. Downstream Effects (पुढील परिणाम):** Read-only.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Empty list.
- **K. Reversibility:** Close.
- **L. Human Verification Method:** DA-STAFF-004 नंतर लगेच नवीन ओळ येथे दिसली पाहिजे.
- **M. Common Tester Mistakes:** None.

---

## MOD-29: HR: Employees, Attendance & Payroll (`DAIRY_ADMIN_OPS`)

### `DA-HR-001` — List, Create, Edit & Archive Employees

- **A. Function Identity:** Module: `MOD-29` (HR: Employees, Attendance & Payroll) | Screen: `EmployeesDirectory` | Route: `/hr/employees` | Component/Ref: `EmployeesDirectory.tsx:163-343, 553-825, 1182` | API: `GET/POST /employees, GET/PUT /employees/:id, DELETE /employees/:id` | Backend: `employee.routes.ts` | DB: `TENANT: employees` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Dairy मधील सर्व कामगार (App login नसलेले कर्मचारीही, उदा. क्लीनर, ड्रायव्हर) यांचा HR डेटा जतन करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager, Accountant | Backend/Route permission: `dairy:read_staff / dairy:manage_staff / accounts:cashbook_read / collections:adjust`
- **D. Preconditions:** Authorized permission.
- **E. Inputs & Fields:** `Employee profile fields (name, phone, type, status, joining date, bank/docs etc.)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Employees & Salary" उघडा. 2. "Add Employee" / Edit / Archive वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Employee नोंद तयार/अद्ययावत/archived होते.
- **H. Downstream Effects (पुढील परिणाम):** Attendance व Payroll runs साठी आवश्यक.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Validation error.
- **K. Reversibility:** Edit profile.
- **L. Human Verification Method:** Employee आणि App Login Staff (`/staff`) दोन्ही स्वतंत्रपणे व्यवस्थापित होतात याची खात्री करा.
- **M. Common Tester Mistakes:** Add Employee केल्यावर आपोआप त्याला App OTP login मिळेल अशी समजूत (login साठी `/staff` वापरा!).

### `DA-HR-002` — Assign Employee Center, Salary Structure & History

- **A. Function Identity:** Module: `MOD-29` (HR: Employees, Attendance & Payroll) | Screen: `EmployeesDirectory` | Route: `/hr/employees` | Component/Ref: `EmployeesDirectory.tsx:180, 364, 391, 898, 1033` | API: `POST /employees/:id/centers, GET/POST /employees/:id/salary` | Backend: `employee.routes.ts` | DB: `TENANT: employee_center_assignments, employee_salary_structures` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कर्मचाऱ्याचा विभाग/center नेमण्यासाठी आणि Monthly/Daily/Hourly पगार रचना (history सह) ठरवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant | Backend/Route permission: `dairy:manage_staff / accounts:cashbook_read`
- **D. Preconditions:** Employee अस्तित्वात असावा.
- **E. Inputs & Fields:** `centerId; Salary basis, basic, allowances, deductions, effective date` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Employee वर "Profile" दाबा. 2. Tab "Profile & Centers" -> Assign Center. 3. Tab "Salary Structure & History" -> Save.
- **G. Immediate Effects (तातडीचा परिणाम):** सक्रिय salary structure जतन होते व जुनी history राहते.
- **H. Downstream Effects (पुढील परिणाम):** Payroll calculation या पगार रचनेवरून चालते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Negative salary -> error.
- **K. Reversibility:** नवीन effective salary structure.
- **L. Human Verification Method:** Save नंतर history मध्ये जुनी आणि नवीन दोन्ही नोंदी दिसतात का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-HR-003` — Employee Advances Request & Approve/Reject

- **A. Function Identity:** Module: `MOD-29` (HR: Employees, Attendance & Payroll) | Screen: `EmployeesDirectory` | Route: `/hr/employees` | Component/Ref: `EmployeesDirectory.tsx:186, 413, 432, 1124-1165` | API: `GET/POST /employees/:id/advances, POST /approve` | Backend: `employee.routes.ts` | DB: `TENANT: employee_advances, employee_advance_repayments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकऱ्यांच्या उचलपेक्षा वेगळी कर्मचाऱ्यांची पगार उचल व त्याची परतफेड track करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager | Backend/Route permission: `dairy:manage_staff / billing:manage`
- **D. Preconditions:** Employee अस्तित्वात असावा.
- **E. Inputs & Fields:** `Amount, reason, recovery plan; Approve/Reject` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Tab "Advances & Recovery" -> Submit Request -> Approve/Reject.
- **G. Immediate Effects (तातडीचा परिणाम):** Advance APPROVED/ACTIVE होतो.
- **H. Downstream Effects (पुढील परिणाम):** Payroll calculation मध्ये कपात होते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Validation errors.
- **K. Reversibility:** Reject.
- **L. Human Verification Method:** Farmer advances मध्ये कर्मचारी advance मिसळत नाहीत याची खात्री करा.
- **M. Common Tester Mistakes:** None.

### `DA-HR-004` — Work Shifts, Daily Attendance, Authorized Correction & Audit Trail

- **A. Function Identity:** Module: `MOD-29` (HR: Employees, Attendance & Payroll) | Screen: `AttendanceManagement` | Route: `/hr/attendance` | Component/Ref: `AttendanceManagement.tsx:127-266, 385, 468-825` | API: `GET/POST /attendance/shifts, GET/POST /attendance, PUT /attendance/:id, GET /audits, GET /report` | Backend: `attendance.routes.ts` | DB: `TENANT: employee_shifts, employee_attendance, employee_attendance_audits` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कर्मचाऱ्यांच्या शिफ्ट्स, दैनंदिन हजेरी (Present/Absent/Half-Day/Leave/Holiday/Week-Off) व दुरुस्तीचा audit इतिहास ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager | Backend/Route permission: `dairy:read/manage_staff / accounts:cashbook_read / collections:adjust`
- **D. Preconditions:** Active employee.
- **E. Inputs & Fields:** `Shift form, Mark attendance form, Correction reason, Date/employee filters` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Attendance & Leave" उघडा. 2. Add Shift / Mark Attendance / Correction / Audit icon.
- **G. Immediate Effects (तातडीचा परिणाम):** हजेरी जतन होते व Employee Summary Report अद्ययावत होते.
- **H. Downstream Effects (पुढील परिणाम):** Payroll run हजेरीवरून दिवसांचा पगार मोजते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Duplicate attendance -> correction वापरावे.
- **K. Reversibility:** Authorized Correction (audited).
- **L. Human Verification Method:** Correction केल्यावर Audit Trail modal मध्ये जुनी व नवीन स्थिती दिसते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-HR-005` — Leave Requests Submit & Approve/Reject

- **A. Function Identity:** Module: `MOD-29` (HR: Employees, Attendance & Payroll) | Screen: `AttendanceManagement` | Route: `/hr/attendance` | Component/Ref: `AttendanceManagement.tsx:167, 287, 307, 434-445, 828-880` | API: `GET/POST /attendance/leaves, PUT /attendance/leaves/:id` | Backend: `attendance.routes.ts` | DB: `TENANT: employee_leaves` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** Casual/Sick/Earned/Unpaid/Maternity/Emergency रजा अर्ज नोंदवून मंजूर/नाकारण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Manager | Backend/Route permission: `dairy:manage_staff / collections:adjust`
- **D. Preconditions:** Active employee.
- **E. Inputs & Fields:** `employeeId, leaveType, startDate, endDate, reason; Approve/Reject` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Leave Requests" tab -> Submit Leave -> Approve/Reject.
- **G. Immediate Effects (तातडीचा परिणाम):** Status APPROVED/REJECTED होतो.
- **H. Downstream Effects (पुढील परिणाम):** Attendance व Payroll unpaid leave कपात.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Overlapping/invalid dates -> error.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Leave मंजूर झाल्यावर हजेरी सारांशात परिणाम तपासा.
- **M. Common Tester Mistakes:** None.

### `DA-HR-006` — Initiate → Calculate → Approve → Finalize Payroll Run & Payslips

- **A. Function Identity:** Module: `MOD-29` (HR: Employees, Attendance & Payroll) | Screen: `PayrollManagement` | Route: `/hr/payroll` | Component/Ref: `PayrollManagement.tsx:100-204, 274-815` | API: `GET/POST /payroll, POST /calculate, /approve, /finalize, GET /:id, GET /audits, POST /payroll/payments, GET /payments` | Backend: `payroll.routes.ts` | DB: `TENANT: payroll_runs, employee_payslips, employee_salary_payments, payroll_audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** कर्मचाऱ्यांचा संपूर्ण मासिक पगार (हजेरी, रजा व advance कपात धरून) तयार, मंजूर, final, payslip print आणि Bank/Cash/UPI/Cheque disbursement करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Accountant | Backend/Route permission: `dairy:read/manage_staff / accounts:cashbook_read / billing:manage`
- **D. Preconditions:** Active employees + salary structure + attendance.
- **E. Inputs & Fields:** `Period month/year/center; Disbursement: paymentMethod, reference, date` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Initiate Payroll Run" -> Create Draft. 2. Calculate -> Inspect -> Approve/Reject -> Finalize. 3. "Payslip" (A4 print) व "Disburse Employee Salary". 4. "Disbursement History" tab पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** Run DRAFT -> CALCULATED -> APPROVED -> FINALIZED -> PAID.
- **H. Downstream Effects (पुढील परिणाम):** Employee advance recovery व Payroll Audit Log.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** GAP: `hr.getPayslip` API unused (modal row डेटा वापरतो).
- **K. Reversibility:** Finalized run lock होते.
- **L. Human Verification Method:** Print A4 payslip व Disbursement History तपासा.
- **M. Common Tester Mistakes:** Payroll मध्ये शेतकऱ्यांचे दूध बिल मिसळले जाईल अशी समजूत (पूर्ण वेगळे module!).

---

## MOD-30: Audit Trail & Governance Log (`DAIRY_ADMIN_OPS`)

### `DA-AUDIT-001` — List, Search & Filter Immutable Dairy Audit Logs

- **A. Function Identity:** Module: `MOD-30` (Audit Trail & Governance Log) | Screen: `AuditLogViewer` | Route: `/audit` | Component/Ref: `AuditLogViewer.tsx:21-38, 150-192` | API: `GET /api/v1/audit` | Backend: `audit.routes.ts:9` | DB: `TENANT: audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** नोंदणी मंजुरी, वजन दुरुस्ती, दर तक्ता activation, ledger बदल, बिले, पेमेंट्स आणि biometric/device घटनांचा न बदलता येणारा इतिहास तपासण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Center Manager, Accountant | Backend/Route permission: `audit:read`
- **D. Preconditions:** audit:read.
- **E. Inputs & Fields:** `searchTerm, actionFilter (8 hardcoded options)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Audit Trail" उघडा. 2. Search किंवा action dropdown वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Filtered immutable logs दिसतात (zero biometric leakage).
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** NOTE: Action filter dropdown मध्ये फक्त 8 जुने actions आहेत (Advances/Bonus/Buyers/Store/Orders/Support actions dropdown मध्ये नाहीत — All निवडावे लागते!).
- **K. Reversibility:** Read-only.
- **L. Human Verification Method:** इतर module मध्ये बदल केल्यावर येथे timestamp व reason सह नोंद येते का ते पहा.
- **M. Common Tester Mistakes:** Audit logs इथून delete करता येतील अशी समजूत.

### `DA-AUDIT-002` — Export Audit History (PDF / Excel / CSV / A4 Print)

- **A. Function Identity:** Module: `MOD-30` (Audit Trail & Governance Log) | Screen: `AuditLogViewer` | Route: `/audit` | Component/Ref: `AuditLogViewer.tsx:100-137` | API: `GET /api/v1/reports/audit-history?format=pdf|xlsx|csv&locale=...` | Backend: `reports.routes.ts` | DB: `TENANT: audit_logs` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शासकीय/सहकारी audit साठी छापील पुरावा काढण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Auditor | Backend/Route permission: `audit:read / reports:dairy_read`
- **D. Preconditions:** Online.
- **E. Inputs & Fields:** `PDF, Excel, CSV, Print A4 buttons` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Top export buttons क्लिक करा.
- **G. Immediate Effects (तातडीचा परिणाम):** File download किंवा print.
- **H. Downstream Effects (पुढील परिणाम):** None.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Export error.
- **K. Reversibility:** N/A.
- **L. Human Verification Method:** Export मध्ये raw embeddings/passwords नसल्याची खात्री करा.
- **M. Common Tester Mistakes:** None.

---

## MOD-31: Support & Helpdesk (`DAIRY_ADMIN_OPS`)

### `DA-SUPPORT-001` — List, Filter Tickets & Raise Support Ticket (+ Attachment)

- **A. Function Identity:** Module: `MOD-31` (Support & Helpdesk) | Screen: `SupportHelpdesk` | Route: `/support` | Component/Ref: `SupportHelpdesk.tsx:151-225, 352-415, 951-998` | API: `GET/POST /support/tickets, POST /support/tickets/:id/attachments` | Backend: `support.routes.ts, SupportHelpdeskService.ts` | DB: `TENANT: dairy_support_tickets, dairy_support_ticket_attachments, dairy_support_ticket_history` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकरी, staff किंवा admin ला hardware/billing/ledger/sync/app समस्यांवर attachments सह तिकीट नोंदवून सोडवता येण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: सर्व authenticated Staff व Farmer (Farmers फक्त स्वतःची tickets पाहतात!) | Backend/Route permission: `helpdesk:read / create`
- **D. Preconditions:** Authenticated session.
- **E. Inputs & Fields:** `Category (10 types), Priority (LOW/MEDIUM/HIGH/CRITICAL), Subject, Description, optional attachment` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. "Support & Helpdesk" उघडा. 2. "Raise Support Ticket" भरा व submit करा. 3. Quick filters वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Ticket OPEN होते व SLA clock सुरू होते.
- **H. Downstream Effects (पुढील परिणाम):** Notifications log व SLA breach monitoring (`PlatformSchedulerCoordinator`).
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** अवैध file type/size -> attachment error.
- **K. Reversibility:** Close / Reopen.
- **L. Human Verification Method:** Farmer ने ticket काढल्यावर Staff queue मध्ये दिसते का व दुसरा Farmer ते पाहू शकत नाही का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SUPPORT-002` — Ticket Conversation, Internal Notes, Attachments & Audit History

- **A. Function Identity:** Module: `MOD-31` (Support & Helpdesk) | Screen: `SupportHelpdesk` | Route: `/support` | Component/Ref: `SupportHelpdesk.tsx:183, 240, 722-820` | API: `GET /support/tickets/:id, POST /comments, GET /attachments/:attId/download` | Backend: `support.routes.ts, SupportAttachmentStorage.ts` | DB: `TENANT: dairy_support_ticket_comments, dairy_support_ticket_history, dairy_support_ticket_attachments` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** शेतकरी व support staff मधील संवाद, खाजगी internal staff notes (farmer ला लपलेल्या) व इतिहास ठेवण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Ticket owner / helpdesk staff | Backend/Route permission: `helpdesk:read / manage`
- **D. Preconditions:** Ticket निवडलेले.
- **E. Inputs & Fields:** `Reply message, internal note toggle, attachment download` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Ticket उघडा. 2. Conversation / Immutable Audit History tabs पहा. 3. Reply पाठवा.
- **G. Immediate Effects (तातडीचा परिणाम):** Append-only comment जोडला जातो.
- **H. Downstream Effects (पुढील परिणाम):** Notification dedupe log.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Internal note farmer ला कधीही दिसू नये (Prompt 4 security test!).
- **K. Reversibility:** Immutable comments.
- **L. Human Verification Method:** Attachment download auth token सह काम करते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SUPPORT-003` — Workflow Transitions: Assign, Wait, Resume, Escalate (Internal/Platform), Resolve, Reject, Close, Reopen

- **A. Function Identity:** Module: `MOD-31` (Support & Helpdesk) | Screen: `SupportHelpdesk` | Route: `/support` | Component/Ref: `SupportHelpdesk.tsx:273-275, 582-665, 1000-1055` | API: `PATCH /support/tickets/:id, POST /reopen, POST /close` | Backend: `support.routes.ts` | DB: `TENANT: dairy_support_tickets, dairy_support_ticket_history` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** समस्येचे पूर्ण lifecycle चालवण्यासाठी आणि अवघड समस्या Super Admin / Platform कडे escalate करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Staff (helpdesk:manage), Admin/Owner (Platform escalation), Farmer (Close/Reopen own) | Backend/Route permission: `helpdesk:manage (Farmer फक्त स्वतःचे Close/Reopen करू शकतो)`
- **D. Preconditions:** Active ticket.
- **E. Inputs & Fields:** `Action button + reason modal (Resolve/Reject/Reopen/Escalate)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Assign to Me / Waiting for Customer / Resume / Escalate / Resolve / Reject / Close / Reopen वापरा.
- **G. Immediate Effects (तातडीचा परिणाम):** Status बदलतो; SLA pause/resume होते.
- **H. Downstream Effects (पुढील परिणाम):** Platform escalation Super Admin queue मध्ये दिसते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Invalid transition -> error.
- **K. Reversibility:** Reopen.
- **L. Human Verification Method:** WAITING_FOR_CUSTOMER वर SLA clock थांबते का ते पहा.
- **M. Common Tester Mistakes:** None.

### `DA-SUPPORT-004` — Knowledge Base (FAQ) Publish & SLA Policies / Breach Scan

- **A. Function Identity:** Module: `MOD-31` (Support & Helpdesk) | Screen: `SupportHelpdesk (FAQ & SLA tabs)` | Route: `/support` | Component/Ref: `SupportHelpdesk.tsx:178, 189-195, 287-322, 860-895, 1057-1090` | API: `GET/POST /support/kb, GET/PUT /support/sla, POST /support/sla/evaluate, GET /support/reports/sla` | Backend: `support.routes.ts` | DB: `TENANT: dairy_kb_articles, dairy_support_sla_configs, dairy_support_sla_breach_events` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** वारंवार विचारले जाणारे प्रश्न (FAQ) प्रकाशित करण्यासाठी आणि LOW/MEDIUM/HIGH/CRITICAL साठी SLA response/resolution वेळ ठरवून breach scan करण्यासाठी.
- **C. Users & Permissions:** कोण वापरू शकते: Owner, Admin, Helpdesk Manager | Backend/Route permission: `helpdesk:manage`
- **D. Preconditions:** helpdesk:manage.
- **E. Inputs & Fields:** `KB article form; SLA edit modal; "Scan SLA Breaches Now" button` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. FAQ tab -> Publish KB Article. 2. SLA tab -> Edit Policy किंवा Scan Now.
- **G. Immediate Effects (तातडीचा परिणाम):** KB प्रकाशित व SLA breach counts अद्ययावत.
- **H. Downstream Effects (पुढील परिणाम):** Scheduler दर 5 मिनिटांनी SLA sweep चालवतो.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** GAP: `support.listNotifications` API defined आहे पण UI मध्ये वापरलेले नाही.
- **K. Reversibility:** Update SLA policy.
- **L. Human Verification Method:** SLA breach scan नंतर analytics अद्ययावत होतात का ते पहा.
- **M. Common Tester Mistakes:** None.

---

## MOD-32: Embedded Farmer Self-Service Portal (NON-ADMIN BOUNDARY) (`EMBEDDED_FARMER_PORTAL`)

### `DA-FARMERP-001` — Farmer Home, Milk Diary, Khata/Advances, Bills, Bonus & Docs (Out-of-Admin Role)

- **A. Function Identity:** Module: `MOD-32` (Embedded Farmer Self-Service Portal (NON-ADMIN BOUNDARY)) | Screen: `FarmerPortal` | Route: `/farmer/*` | Component/Ref: `FarmerPortal.tsx:1-529, App.tsx:246-252` | API: `GET /collections/transactions, /ledger/summary, /ledger/entries, /ledger/advances, /bills, /bonus/my, /reports/farmer-documents; POST /ledger/advances/request` | Backend: `Multiple (self-scoped)` | DB: `TENANT: self records only` | Status: `IMPLEMENTED – NEEDS RUNTIME VERIFICATION`
- **B. Business Purpose (का आहे):** एकाच web deployment मध्ये शेतकऱ्यांसाठी स्वतंत्र self-service portal (Dairy Admin मोजणीत मिसळायचे नाही — Cross-role boundary!).
- **C. Users & Permissions:** कोण वापरू शकते: FARMER_CUSTOMER | Backend/Route permission: `FARMER_CUSTOMER (Pending restricted to /farmer/home + /support)`
- **D. Preconditions:** Approved farmer membership (Pending असल्यास फक्त approval status व /support दिसते).
- **E. Inputs & Fields:** `5 routes, Request Advance modal, 8 Farmer doc PDF/Excel/CSV exports, Dairy switcher dropdown (Header)` *(सविस्तर validation नियमांसाठी पहा Document 10: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md`)*
- **F. Step-by-Step Operation:** 1. Farmer tab ने login करा. 2. My Milk Diary, Khata, Bills, Bonus व Docs पहा.
- **G. Immediate Effects (तातडीचा परिणाम):** फक्त स्वतःचाच tenant-scoped डेटा दिसतो.
- **H. Downstream Effects (पुढील परिणाम):** Farmer advance request Dairy Admin `/advances` मध्ये PENDING_APPROVAL म्हणून दिसते.
- **I. Expected Success Result:** संबंधित API/DB operation यशस्वी होऊन UI अद्ययावत होते, immediate व downstream परिणाम वर नमूद केल्याप्रमाणे दिसतात (Live verification Prompt 2/3 मध्ये बाकी).
- **J. Failure Behavior:** Pending farmer ला सर्व आर्थिक tabs बंद (locked). Offline -> fail-closed.
- **K. Reversibility:** Read-only except Advance request.
- **L. Human Verification Method:** Farmer session ने कोणतेही Dairy Admin URL उघडल्यास `/farmer/home` redirect होते का ते पहा.
- **M. Common Tester Mistakes:** याला Dairy Admin operational feature मोजणे (हे Farmer self-service app आहे).

