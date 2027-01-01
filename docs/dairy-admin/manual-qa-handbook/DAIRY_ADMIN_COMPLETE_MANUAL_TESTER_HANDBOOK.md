# DFarm Dairy Admin — संपूर्ण Human Manual Tester Handbook (23 प्रकरणे, मराठी + English Technical Terms)

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Base Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f` *(uncommitted local Prompt 5 bug-fix diffs only; NO commit/push/deploy performed)*  
**Scope:** **DFarm Dairy Admin Only** (`apps/dfarm-dairy-admin`; Embedded Farmer Portal `MOD-32` boundary separately noted; Super Admin-only screens excluded)  
**Safety Statement:** Live remote Supabase (`fecxjzwookyirqbptsqg.supabase.co`) & Render (`dfarm-backend.onrender.com`) were **NOT** written to or attacked. All verification ran strictly on **isolated local `pg-mem` + Express**, **Playwright Fail-Closed Mock Sandbox (`http://localhost:5174`)**, **Vitest**, **`tsc`**, **`oxlint`**, and **Vite production build**.

---
> **हा Handbook कोणत्याही नवीन Human Manual Tester ला developer च्या मदतीशिवाय संपूर्ण DFarm Dairy Admin समजून घेऊन test करण्यासाठी तयार केला आहे.** सर्व `179` `DA-*` functionalities यात समाविष्ट आहेत.
>
> **अद्यतन नोंद (Final Remediation Verification):**
> - `/account-deletion` (`DA-LEGAL-002` / `DA-BUG-009`): आता static नाही; OTP request/verify, consent आणि request status lookup सह interactive self-service flow उपलब्ध आहे (contact email: `d.farm.expart@gmail.com` — `render.yaml` नुसार).
> - `DairyProfile` (`DA-PROFILE-008` / `DA-BUG-006`): `hasOwnShop` फक्त **Read-Only indicator** म्हणून दिसते; Dairy Admin तो बदलू शकत नाही (`PATCH /dairies/:id/config` वर `400 HAS_OWN_SHOP_IMMUTABLE`).
> - `DairyOrdersPage` (`DA-ORDER-005` / `DA-BUG-011`): Delivery Policy modal मध्ये आता `Free Delivery Min Order`, dynamic `Delivery Time Slots` editor आणि Order Detail मध्ये `deliveryAssigneeName` जोडले आहे.
> - **Cash & Bank Book Reconciliation:** Buyer Order COD confirm (`DA-BUG-015`), Payroll Salary Disbursement (`DA-BUG-026`) आणि Advance Recovery (`DA-BUG-027`, timezone-safe `entry_date`) आता योग्य व idempotent प्रकारे Cash & Bank Book मध्ये नोंदवले जातात.
> - **Live Collection (`DA-BUG-028`):** Save button वर synchronous `useRef` double-submit guard जोडला आहे (एक click/dblclick = एक POST).
> - **Manual Session Open (`DA-BUG-022`) व Centers CRUD (`DA-PROFILE-007`):** Design नुसार अनुक्रमे Kiosk/Auto-Shift Scheduler आणि Super Admin कडेच आहेत.
> - **Login व Mobile Header (`DA-BUG-013`):** 360px/390px/768px/1440px वर पूर्ण वाचण्यायोग्य व phone icon overlap दूर केला आहे.

## प्रकरण अनुक्रमणिका (23 Chapters)
- Chapter 1. Dairy Admin Overview & Scope
- Chapter 2. Login, Navigation & Application Structure
- Chapter 3. Complete Module & Functionality Explanation (All 179 IDs)
- Chapter 4. Dairy Business Workflow (End-to-End Map)
- Chapter 5. Farmer, Buyer & Staff Management
- Chapter 6. Milk Collection & Rate Calculation
- Chapter 7. FAT / SNF / Degree Measurement Configuration
- Chapter 8. Fresh Milk & Own-Shop (`hasOwnShop`) Functionality
- Chapter 9. Products, Buyer Orders & Tank/Feed Inventory
- Chapter 10. Advances, Loans, Bills, Ledgers, Payouts & Annual Bonus
- Chapter 11. Hardware, AMCU, Analyzer, Weighing Scale & AMC
- Chapter 12. Reports, Notifications & Audit Trail
- Chapter 13. All Forms & Field-Level Validation
- Chapter 14. User Roles & Permissions
- Chapter 15. API & Database Impact Explanation (Central vs Tenant DB)
- Chapter 16. Downstream Module Impact Guide
- Chapter 17. Common Errors & Troubleshooting
- Chapter 18. Positive, Negative & Boundary Testing Guide
- Chapter 19. Gorilla & Exploratory Testing Guide
- Chapter 20. Regression Testing Checklist
- Chapter 21. Synthetic Test Data & Safety Instructions
- Chapter 22. Glossary of Dairy & Technical Terms
- Chapter 23. Tester Evidence & Bug Reporting Instructions

---

## Chapter 1: Dairy Admin Overview
- **Application:** `apps/dfarm-dairy-admin` (React 19 + Vite + TypeScript + Tailwind + React Query; `i18n`: English / मराठी / ಕನ್ನಡ).
- **उद्देश:** एका विशिष्ट डेअरीचा (Single Tenant) संपूर्ण दैनंदिन व्यवसाय चालवण्यासाठी — शेतकरी नोंदणी, दूध संकलन, दर पत्रक, टँक साठा, किरकोळ/मोठ्या विक्री, उचल, बिलिंग, पेमेंट, बोनस, पशुखाद्य, दुकान उत्पादने, ग्राहक ऑर्डर्स, कर्मचारी पगार, हार्डवेअर, सपोर्ट व ऑडिट.
- **Database Architecture:** Central Control-Plane DB (**51** tables) + प्रति डेअरी स्वतंत्र Tenant PostgreSQL DB (**145** tables) + **11** Shared tables (**207** एकूण). त्यामुळे एका डेअरीचा डेटा दुसऱ्या डेअरीला दिसत नाही.
- **Scope Boundary:** Super Admin-only screens (`apps/dfarm-super-admin`) यात नाहीत. `MOD-32` (`/farmer/*`) ही embedded Farmer Self-Service portal boundary आहे.

## Chapter 2: Login, Navigation & Application Structure
- Public routes: `/login` (Staff / Farmer / Unified OTP tabs), `/activate`, `/privacy`, `/account-deletion`.
- Protected Shell (`AdminLayout`): Sidebar (role/permission & `hasOwnShop` आधारित), Header (Tenant नाव/कोड, timezone, Language Selector, Device Sync Status, Notifications Bell, Account Menu → Sign Out), Mobile Bottom Nav, Offline Fail-Closed Banner, AMC Banner, आणि **Global `ErrorBoundary`** (Prompt 5 मध्ये जोडले!).
- Tokens सुरक्षितपणे **AES-GCM encrypted `sessionStorage`** मध्ये ठेवले जातात — plain `localStorage` मध्ये नाहीत.

## Chapter 3: Complete Module & Functionality Explanation (All 179 Functionality IDs)
> प्रत्येक `DA-*` ID साठी: ते काय आहे, का बनवले, कोण वापरते, पूर्वअटी, इनपुट्स, पायरी-दर-पायरी वापर, API/Backend/DB, तात्काळ व पुढील परिणाम, चुकीचा इनपुट/परवानगी नसताना/नेटवर्क बंद असताना काय होते, पूर्ववत करता येते का, आणि स्वतंत्र पडताळणी कशी करावी.

### MOD-01: Public Auth, Activation & Unified Login (`/login, /activate`)
#### `DA-AUTH-001` — Staff/Admin OTP Request (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy Staff/Admin ना password शिवाय नोंदणीकृत 10-digit mobile number वर OTP पाठवून सुरक्षितपणे portal मध्ये प्रवेश देण्यासाठी.
- **कोण वापरू शकते:** Dairy Owner, Primary Admin, Dairy Admin, Center Manager, Supervisor, Operator, Accountant, Inventory Manager, Registration Officer | **Permission:** `Public` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** Super Admin किंवा Dairy Admin ने mobile number सक्रिय staff खाते म्हणून नोंदवलेले असावे; SMS gateway (Dove SMS) उपलब्ध असावे.
- **आवश्यक Inputs:** `mobileNumber (10-digit, required)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. /login उघडा. 2. "Dairy Staff / Admin" tab निवडा. 3. 10-digit mobile number भरा. 4. "Send Authentication OTP" वर क्लिक करा. 5. Backend rate limit व account check करून OTP पाठवते व UI OTP step ला जाते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/dairy-admin/otp/request` → `auth.routes.ts` → `CENTRAL: users, admin_otp_challenges, otp_rate_limits`
- **तात्काळ UI/Data परिणाम:** 60s resend countdown सुरू होतो; DB मध्ये hashed OTP challenge तयार होते.
- **पुढील (Downstream) परिणाम:** यशस्वी OTP पडताळणीनंतर Login (DA-AUTH-002), Tenant Resolution आणि Dashboard सुरू होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** चुकीचा 10-digit number -> inline validation error. नोंदणीकृत नसलेला mobile/rate limit -> 4xx error alert. Offline -> Network error.
- **पूर्ववत करता येते का (Reversibility):** OTP expire किंवा "Change Mobile Number" ने परत जाता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Network मध्ये POST /auth/dairy-admin/otp/request = 200 तपासा आणि OTP screen व 60s timer दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** Super Admin mobile नंबरने Dairy Admin login करायचा प्रयत्न करणे (ते पोर्टल वेगळे आहे).

#### `DA-AUTH-002` — Staff/Admin OTP Verify & Tenant Binding (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** OTP पडताळून वापरकर्त्याची ओळख, Dairy tenant (`dairyId`), role, `centerIds`, permissions व `amcEntitlement` सुरक्षितपणे लोड करण्यासाठी.
- **कोण वापरू शकते:** सर्व नोंदणीकृत Dairy Staff / Admin roles | **Permission:** `Public (Valid OTP)` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** DA-AUTH-001 मधून वैध 6-digit OTP तयार असावा; खाते ACTIVE असावे.
- **आवश्यक Inputs:** `mobileNumber (10-digit), otp (6-digit, required)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. 6-digit OTP भरा. 2. "Verify OTP & Access Dairy" क्लिक करा. 3. Backend OTP तपासून JWT accessToken + refreshToken देते. 4. SUPER_ADMIN/PLATFORM_OPERATOR असल्यास 403 block. 5. AES-GCM encrypted sessionStorage मध्ये session सेव्ह करून `/dashboard` वर redirect.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/dairy-admin/otp/verify` → `auth.routes.ts, HmacJwtTokenService.ts` → `CENTRAL: admin_otp_challenges, users, organizations, amc_subscriptions, staff_permission_grants`
- **तात्काळ UI/Data परिणाम:** AuthContext मध्ये user, permissions, timezone, amcEntitlement सेट होतात व QueryClient cache साफ होते.
- **पुढील (Downstream) परिणाम:** Sidebar menus, route guards, SSE stream ticket व सर्व Dairy-scoped API calls या token वर चालतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** चुकीचा/expired OTP -> 401/400 error. SUPER_ADMIN/PLATFORM_OPERATOR -> PORTAL_ROLE_FORBIDDEN (403). `dairyId` नसल्यास error.
- **पूर्ववत करता येते का (Reversibility):** Logout (DA-SHELL-011) ने session revoke होते.
- **स्वतंत्र पडताळणी (How to Verify):** Login नंतर `/dashboard` उघडते, Header मध्ये बरोबर Dairy name/code दिसतो व `localStorage` मध्ये token नसल्याचे तपासा.
- **Tester च्या सामान्य चुका:** Refresh केल्यावर token हरवला असे समजणे — तो encrypted sessionStorage मध्ये आहे (plain localStorage मध्ये नाही).

#### `DA-AUTH-003` — Farmer Tab OTP Request & Verify (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एकाच web portal वर शेतकऱ्यांना (Farmer/Producer) स्वतंत्र self-service portal मध्ये प्रवेश देण्यासाठी.
- **कोण वापरू शकते:** FARMER_CUSTOMER (Approved किंवा Pending) | **Permission:** `Public` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** मोबाईल नंबर किमान एका Dairy मध्ये नोंदणीकृत असावा.
- **आवश्यक Inputs:** `mobileNumber (10-digit), otp (6-digit)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Farmer / Milk Producer" tab निवडा. 2. Mobile भरून OTP मागवा. 3. OTP verify झाल्यावर `/farmer/home` वर redirect. 4. REJECTED/SUSPENDED असल्यास login block होते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/customer/request-otp, /verify-otp` → `auth.routes.ts` → `CENTRAL: customer_otp_challenges, global_customer_identities, customer_dairy_memberships`
- **तात्काळ UI/Data परिणाम:** Staff menus लपतात व फक्त Farmer Self-Service menus दिसतात.
- **पुढील (Downstream) परिणाम:** Staff-only routes `/dashboard` वगैरे उघडल्यास `/farmer/home` वर redirect होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Unregistered -> UNREGISTERED_FARMER (403). REJECTED/SUSPENDED -> CUSTOMER_MEMBERSHIP_BLOCKED (403).
- **पूर्ववत करता येते का (Reversibility):** Sign Out ने session बंद होते.
- **स्वतंत्र पडताळणी (How to Verify):** Farmer login झाल्यावर `/dashboard` उघडण्याचा प्रयत्न केल्यास `/farmer/home` वर redirect झाले पाहिजे.
- **Tester च्या सामान्य चुका:** Farmer portal ला Dairy Admin feature समजणे — हा embedded Farmer view आहे.

#### `DA-AUTH-004` — Unified Sign In OTP Request (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एखाद्या व्यक्तीचा एकच mobile number Staff आणि Farmer (किंवा अनेक Dairies) साठी नोंदणीकृत असल्यास एकाच login ने शोधण्यासाठी.
- **कोण वापरू शकते:** Dual-role किंवा multi-dairy वापरकर्ते | **Permission:** `Public` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** किमान एक सक्रिय खाते संबंधित mobile वर असावे.
- **आवश्यक Inputs:** `mobileNumber (10-digit)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Unified Sign In" tab निवडा. 2. Mobile भरून OTP पाठवा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/unified/otp/request` → `unified-auth.routes.ts` → `CENTRAL: unified_otp_challenges, otp_rate_limits`
- **तात्काळ UI/Data परिणाम:** Unified OTP challenge तयार होते व OTP screen उघडते.
- **पुढील (Downstream) परिणाम:** DA-AUTH-005 व DA-AUTH-006 context selection कडे नेते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Rate limit -> 429; अवैध mobile -> validation error.
- **पूर्ववत करता येते का (Reversibility):** Change Mobile Number.
- **स्वतंत्र पडताळणी (How to Verify):** POST /auth/unified/otp/request = 200 तपासा.
- **Tester च्या सामान्य चुका:** Unified tab वर MILK_BUYER पण web मध्ये उघडेल असे समजणे (ते block केले जाते).

#### `DA-AUTH-005` — Unified OTP Verify & Device Registration (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** OTP verify करून वापरकर्त्याच्या सर्व Dairy memberships/roles शोधण्यासाठी आणि web browser installation ID नोंदवण्यासाठी.
- **कोण वापरू शकते:** Unified login वापरणारे Staff/Farmer | **Permission:** `Public (Valid OTP)` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** DA-AUTH-004 मधील OTP वैध असावा.
- **आवश्यक Inputs:** `mobileNumber, otp, deviceInstallation (auto-generated from IndexedDB keystore)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. OTP भरा व verify करा. 2. एकापेक्षा जास्त contexts असल्यास `requiresContextSelection=true` व `proofToken` मिळतो -> CONTEXT step उघडते. 3. एकच context असल्यास थेट session तयार होऊन dashboard/farmer home उघडते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/unified/otp/verify` → `unified-auth.routes.ts` → `CENTRAL: global_mobile_app_identities, global_mobile_app_devices, global_mobile_app_sessions`
- **तात्काळ UI/Data परिणाम:** Single context -> थेट login; Multi context -> workspace picker दिसतो.
- **पुढील (Downstream) परिणाम:** MILK_BUYER किंवा SUPER_ADMIN/PLATFORM_OPERATOR असल्यास Portal forbidden error.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** चुकीचा OTP -> 401; Buyer-only -> PORTAL_ROLE_FORBIDDEN (403).
- **पूर्ववत करता येते का (Reversibility):** Logout किंवा device revoke.
- **स्वतंत्र पडताळणी (How to Verify):** Multi-role mobile वर picker दिसतो व Buyer badge "Use Mobile App" disabled असतो का ते पहा.
- **Tester च्या सामान्य चुका:** proofToken हा operational access token असतो असे समजणे (backend ते operational APIs वर block करते).

#### `DA-AUTH-006` — Unified Workspace Context Selector (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एकाच mobile वरील वापरकर्त्याला त्याला हव्या असलेल्या Dairy आणि Role (Staff किंवा Farmer) च्या सुरक्षित session मध्ये प्रवेश देण्यासाठी.
- **कोण वापरू शकते:** Multiple contexts असणारे वापरकर्ते | **Permission:** `Valid proofToken` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** DA-AUTH-005 मधून वैध proofToken मिळालेला असावा.
- **आवश्यक Inputs:** `proofToken, contextId, deviceInstallation`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Context list मधून हवी ती Dairy/Role card क्लिक करा. 2. MILK_BUYER cards disabled असतात. 3. API JWT देते व `/dashboard` किंवा `/farmer/home` उघडते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/unified/context/select` → `unified-auth.routes.ts` → `CENTRAL: global_mobile_app_sessions, users, customer_dairy_memberships`
- **तात्काळ UI/Data परिणाम:** निवडलेल्या tenant पुरताच access token जारी होतो.
- **पुढील (Downstream) परिणाम:** पुढील सर्व API calls त्या एकाच tenant ला बांधिल राहतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Expired proofToken किंवा unauthorized contextId -> 401/403.
- **पूर्ववत करता येते का (Reversibility):** Logout करून पुन्हा login किंवा दुसरा context निवडणे.
- **स्वतंत्र पडताळणी (How to Verify):** Staff context निवडल्यावर फक्त त्या Dairy चा डेटा व menus दिसतात का ते तपासा.
- **Tester च्या सामान्य चुका:** Unapproved/Buyer context वर क्लिक होईल अशी अपेक्षा करणे.

#### `DA-AUTH-007` — Resend OTP & Change Mobile (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** SMS न आल्यास cooldown नंतर पुन्हा OTP मागवण्यासाठी किंवा चुकीचा number बदलण्यासाठी.
- **कोण वापरू शकते:** Login करणारा वापरकर्ता | **Permission:** `Public` | **Route:** `/login`
- **पूर्वअटी (Preconditions):** OTP step वर असावा; Resend साठी 60s timer 0 व्हावा.
- **आवश्यक Inputs:** `None (reuses mobileNumber)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. 60s नंतर "Resend OTP" क्लिक करा किंवा "Change Mobile Number" दाबून परत MOBILE step वर जा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Re-invokes OTP request endpoint` → `auth.routes.ts / unified-auth.routes.ts` → `CENTRAL: otp_rate_limits`
- **तात्काळ UI/Data परिणाम:** नवा OTP पाठवला जातो व timer पुन्हा 60s होतो; Change ने state साफ होते.
- **पुढील (Downstream) परिणाम:** जुना OTP invalid/replaced (server OTP logic नुसार).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** जास्त प्रयत्नांनंतर server rate limit (429).
- **पूर्ववत करता येते का (Reversibility):** पुन्हा MOBILE step वर जाता येते.
- **स्वतंत्र पडताळणी (How to Verify):** 60s आधी Resend button disabled आहे का ते तपासा.
- **Tester च्या सामान्य चुका:** Timer 0 झाल्याशिवाय Resend चालेल अशी अपेक्षा.

#### `DA-AUTH-008` — Primary Admin Invitation Token Validation (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Super Admin ने नवीन Dairy तयार केल्यावर Primary Dairy Admin च्या email वर आलेल्या activation link ची वैधता तपासण्यासाठी.
- **कोण वापरू शकते:** नवीन Primary Dairy Admin | **Permission:** `Public (Signed single-use token)` | **Route:** `/activate?token=...`
- **पूर्वअटी (Preconditions):** Super Admin ने Dairy व invitation तयार केलेले असावे.
- **आवश्यक Inputs:** `token / code / dairyCode query param`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. `/activate?token=...` उघडा. 2. Mount वर API token hash तपासते. 3. Valid असल्यास Dairy नाव, Code, masked email/mobile दाखवते. 4. Invalid/Expired/Revoked/Consumed साठी वेगळी error screen.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairies/invitations/validate?token=...` → `dairies.routes.ts:540` → `CENTRAL: dairy_admin_invitations, organizations, users`
- **तात्काळ UI/Data परिणाम:** Account summary व OTP पाठवण्याचे button दिसते.
- **पुढील (Downstream) परिणाम:** पुढची पायरी DA-AUTH-009 (OTP Request).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** ALREADY_CONSUMED, INVITATION_REVOKED, EXPIRED, INVALID_TOKEN, NETWORK_ERROR.
- **पूर्ववत करता येते का (Reversibility):** Read-only check; नवीन link Super Admin कडून पाठवावी लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Valid/Expired/Empty token सह वेगवेगळी अवस्था दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** UI जुन्या orange (#FF6A00) theme मध्ये आहे — functional bug नाही पण visual inconsistency.

#### `DA-AUTH-009` — Activation Mobile OTP Request (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** फक्त email link पुरेसे न मानता registered mobile वर OTP पाठवून 2-factor ownership सिद्ध करण्यासाठी.
- **कोण वापरू शकते:** नवीन Primary Dairy Admin | **Permission:** `Public (Valid invitation token)` | **Route:** `/activate`
- **पूर्वअटी (Preconditions):** DA-AUTH-008 वैध (VALID) असावे.
- **आवश्यक Inputs:** `token`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Send Verification Code to Mobile" क्लिक करा. 2. SMS OTP जाते व 6-digit input form उघडतो.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/dairies/invitations/otp/request` → `dairies.routes.ts:613` → `CENTRAL: dairy_admin_invitations, admin_otp_challenges, otp_rate_limits`
- **तात्काळ UI/Data परिणाम:** OTP sent state = true; dev mode मध्ये previewOtp दिसू शकते.
- **पुढील (Downstream) परिणाम:** DA-AUTH-010 activation साठी आवश्यक.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Rate limit किंवा expired token -> inline danger alert.
- **पूर्ववत करता येते का (Reversibility):** Resend Code उपलब्ध.
- **स्वतंत्र पडताळणी (How to Verify):** POST /dairies/invitations/otp/request response व masked mobile display तपासा.
- **Tester च्या सामान्य चुका:** ईमेलवर OTP येईल अशी समजूत (OTP SMS ने mobile वर येतो).

#### `DA-AUTH-010` — Confirm & Complete Primary Admin Activation (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Primary Dairy Admin खाते कायमस्वरूपी सक्रिय करून त्या Dairy चा मालकी हक्क बांधण्यासाठी.
- **कोण वापरू शकते:** नवीन Primary Dairy Admin | **Permission:** `Public (Valid token + OTP)` | **Route:** `/activate`
- **पूर्वअटी (Preconditions):** DA-AUTH-009 मधून वैध 6-digit OTP मिळालेला असावा.
- **आवश्यक Inputs:** `token, otp (6-digit), confirmed (true)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. 6-digit OTP भरा. 2. "Confirm & Activate Primary Admin Account" दाबा. 3. Backend token consumed करते व खाते सक्रिय करते. 4. Success card व "Go to Dairy Admin Login" button दिसते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/dairies/invitations/activate` → `dairies.routes.ts:659` → `CENTRAL: dairy_admin_invitations, users, organizations; TENANT: users`
- **तात्काळ UI/Data परिणाम:** Invitation token CONSUMED होतो; पुन्हा वापरता येत नाही.
- **पुढील (Downstream) परिणाम:** आता Admin `/login` वरून OTP login करू शकतो व Tenant DB मध्ये user sync होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** चुकीचा OTP/expired token -> inline error.
- **पूर्ववत करता येते का (Reversibility):** Irreversible (single-use token consume).
- **स्वतंत्र पडताळणी (How to Verify):** Activation नंतर तीच link पुन्हा उघडल्यास "Account Already Activated" दिसले पाहिजे.
- **Tester च्या सामान्य चुका:** Activation केल्यावर auto-login होईल अशी अपेक्षा (User ला /login वर जाऊन login करावे लागते).

#### `DA-AUTH-011` — Staff Email/OTP Invitation Flow (API Only) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** Staff ला email/token आमंत्रणाद्वारे onboard करण्याची सुविधा (Customer App मध्ये staff-invite-activate route आहे, Web Dairy Admin मध्ये नाही).
- **कोण वापरू शकते:** Dairy Admin (invite), नवीन Staff (activate) | **Permission:** `dairy:manage_staff / Public token` | **Route:** `N/A (No UI)`
- **पूर्वअटी (Preconditions):** Valid staff email/mobile व tenant.
- **आवश्यक Inputs:** `Staff details / invitation token / OTP`
- **पायरी-दर-पायरी वापर (Steps & Button):** Dairy Admin Web मध्ये UI नाही; API नेच चालते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/staff/invitations, GET /validate, POST /otp/request, /activate` → `staff.routes.ts:646-900` → `CENTRAL: staff_invitations, users`
- **तात्काळ UI/Data परिणाम:** staff_invitations record तयार होतो.
- **पुढील (Downstream) परिणाम:** Activation नंतर staff login करू शकतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A in Web UI.
- **पूर्ववत करता येते का (Reversibility):** Revoke/re-issue.
- **स्वतंत्र पडताळणी (How to Verify):** API endpoints `staff.routes.ts:646-859` तपासा.
- **Tester च्या सामान्य चुका:** StaffManagement मधील "Onboard Operator" हाच invite flow आहे असे समजणे (तो थेट POST /staff करतो).

### MOD-02: Public Legal & Compliance Pages (`/privacy, /privacy-policy, /account-deletion, /delete-account`)
#### `DA-LEGAL-001` — View Privacy Policy (`FULLY IMPLEMENTED – SOURCE VERIFIED`)
- **काय आहे व का बनवले:** Google Play Store व OAuth compliance साठी माहिती संकलन, Gmail API वापर व सुरक्षा धोरण दाखवण्यासाठी.
- **कोण वापरू शकते:** सर्व वापरकर्ते व reviewers | **Permission:** `Public` | **Route:** `/privacy, /privacy-policy`
- **पूर्वअटी (Preconditions):** कोणतीही नाही.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. /login वरील "Privacy Policy" लिंकवर क्लिक करा किंवा /privacy उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `None (Static React Page)` → `None (backend also serves HTML at /privacy)` → `None`
- **तात्काळ UI/Data परिणाम:** Static privacy policy व /account-deletion ची लिंक दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** N/A (Read-only).
- **स्वतंत्र पडताळणी (How to Verify):** दोन्ही aliases `/privacy` व `/privacy-policy` एकच page उघडतात का ते पहा.
- **Tester च्या सामान्य चुका:** Dynamic CMS मधून येते असे समजणे.

#### `DA-LEGAL-002` — View Account & Data Deletion Policy (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** Google Play Store नियमानुसार Account व Biometric Deletion ची प्रक्रिया सांगण्यासाठी; पण या React page वर थेट OTP submission form नाही (फक्त email व in-app निर्देश आहेत; backend वर HTML page `/account-deletion` व API आहे).
- **कोण वापरू शकते:** Farmers, Staff, Reviewers | **Permission:** `Public` | **Route:** `/account-deletion, /delete-account`
- **पूर्वअटी (Preconditions):** कोणतीही नाही.
- **आवश्यक Inputs:** `None on React SPA`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. /account-deletion उघडा. 2. सूचना वाचा.
- **आतमध्ये काय चालते (API / Backend / DB):** `None (Static Info Only — backend /api/v1/public/account-deletion NOT wired)` → `publicDeletion.routes.ts (Backend only for web SPA)` → `None on this React page`
- **तात्काळ UI/Data परिणाम:** Static माहिती व `d.farm.expart@gmail.com` email लिंक दिसते.
- **पुढील (Downstream) परिणाम:** Backend self-service OTP form SPA मध्ये जोडलेला नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Users React page वरून थेट deletion request submit करू शकत नाहीत.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** React page vs backend `app.ts:78` (`/account-deletion` HTML) मधील फरक तपासा.
- **Tester च्या सामान्य चुका:** ह्या page वर form आहे असे समजणे (form फक्त backend-served HTML वर आहे).

### MOD-03: App Shell, Navigation, Notifications & Session (`/* (AdminLayout wrapper)`)
#### `DA-SHELL-001` — Permission & hasOwnShop Scoped Sidebar Navigation (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** वापरकर्त्याला फक्त त्याच्या permissions नुसार आणि Dairy च्या `hasOwnShop` setting नुसार योग्य menus दाखवण्यासाठी.
- **कोण वापरू शकते:** सर्व authenticated Staff व Farmer | **Permission:** `Role + Permission filtered` | **Route:** `All protected routes`
- **पूर्वअटी (Preconditions):** Valid session.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Login करा. 2. Sidebar मधील sections (Overview, Daily Dairy Ops, Rates/Accounts/Store, Governance) पहा. 3. `hasOwnShop === true` असल्यासच "Dairy Store Products" दिसते; "Buyer Orders & Delivery" आणि "Buyer Management" नेहमी permission नुसार दिसतात.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /customers/pending (badge), GET /dairy-store/access (hasOwnShop)` → `customers.routes.ts, dairy-store.routes.ts:193` → `CENTRAL: organizations.has_own_shop; TENANT: customer_registration_records`
- **तात्काळ UI/Data परिणाम:** Pending approvals चा badge count दर 45s ला refresh होतो.
- **पुढील (Downstream) परिणाम:** Direct URL navigation साठी `StaffOnlyRoute` स्वतंत्र तपासणी करते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** `dairyStoreAccess` API fail झाल्यास `Dairy Store Products` लपते (fail-closed).
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** `hasOwnShop=false` असताना Dairy Store लपते पण Buyer Management व Buyer Orders दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** Sidebar मध्ये नाही म्हणजे backend API बंद आहे असे समजणे.

#### `DA-SHELL-002` — AMC Entitlement Status Banner & Refresh (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy चा Annual Maintenance Contract (AMC) संपणार असेल, grace period मध्ये असेल किंवा expired/suspended असेल तर Admin ला लगेच सूचना देण्यासाठी.
- **कोण वापरू शकते:** सर्व Staff/Admin | **Permission:** `Authenticated` | **Route:** `All protected routes`
- **पूर्वअटी (Preconditions):** AMC status in RENEWAL_DUE, GRACE_PERIOD, EXPIRED, SUSPENDED, CANCELLED, NONE.
- **आवश्यक Inputs:** `Refresh button click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Banner वरील status व expiry date पहा. 2. "Refresh" क्लिक करून session पुन्हा sync करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/auth/dairy-admin/me` → `auth.routes.ts, AmcEntitlementService.ts` → `CENTRAL: amc_subscriptions, amc_plans`
- **तात्काळ UI/Data परिणाम:** UI read-only किंवा blocked mode ची सूचना देते.
- **पुढील (Downstream) परिणाम:** Super Admin ने renew केल्यावर Refresh ने banner नाहीसे होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Token invalid झाल्यास logout होते.
- **पूर्ववत करता येते का (Reversibility):** Super Admin कडून AMC renewal.
- **स्वतंत्र पडताळणी (How to Verify):** EXPIRED/GRACE_PERIOD मध्ये योग्य रंग (rose/amber) आणि Refresh कार्य तपासा.
- **Tester च्या सामान्य चुका:** हा banner client-sideच write block करतो असे समजणे — server enforcement वेगळी तपासावी लागेल.

#### `DA-SHELL-003` — Offline Fail-Closed Banner & Request Blocker (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Internet नसताना चुकीच्या किंवा duplicate आर्थिक नोंदी टाळण्यासाठी Web portal fail-closed ठेवणे.
- **कोण वापरू शकते:** सर्व वापरकर्ते | **Permission:** `Authenticated` | **Route:** `All protected routes`
- **पूर्वअटी (Preconditions):** Browser offline.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Network बंद करा. 2. लाल Offline banner दिसते व `authorizedFetch` OFFLINE_ACTION_BLOCKED (503) देऊन calls थांबवते.
- **आतमध्ये काय चालते (API / Backend / DB):** `Blocks all non-public fetches when navigator.onLine === false` → `Client-side guard` → `None`
- **तात्काळ UI/Data परिणाम:** सर्व sensitive mutations व queries थांबतात.
- **पुढील (Downstream) परिणाम:** Online आल्यावर आपोआप normal स्थितीत येते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** User ला offline मध्ये milk collection करायचे असल्यास dedicated Collection PWA वापरावे लागेल.
- **पूर्ववत करता येते का (Reversibility):** Network reconnect.
- **स्वतंत्र पडताळणी (How to Verify):** DevTools Offline करून Banner आणि Header "Offline (Fail-Closed)" pill तपासा.
- **Tester च्या सामान्य चुका:** Web portal मध्ये offline milk collection queue आहे असे समजणे (ते फक्त Collection PWA मध्ये आहे).

#### `DA-SHELL-004` — Center-Unassigned Warning Banner (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Center-bound staff ला कोणताही active center नेमलेला नसेल तर त्याला स्पष्ट कारण दाखवण्यासाठी.
- **कोण वापरू शकते:** Center-unassigned staff | **Permission:** `Staff without center assignment & not org-wide` | **Route:** `All protected routes`
- **पूर्वअटी (Preconditions):** dataScope.scopeStatus === CENTER_UNASSIGNED.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. अशा staff खात्याने login करा. 2. Amber warning banner दिसते.
- **आतमध्ये काय चालते (API / Backend / DB):** `Uses AuthContext dataScope` → `centerScope.ts` → `CENTRAL: user_center_assignments`
- **तात्काळ UI/Data परिणाम:** Metrics/center queries थांबवल्या जातात.
- **पुढील (Downstream) परिणाम:** Owner ने center assign केल्यावर banner नाहीसे होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** Owner assigns active center.
- **स्वतंत्र पडताळणी (How to Verify):** dataScope logic आणि banner display तपासा.
- **Tester च्या सामान्य चुका:** Bug समजून report करणे — हे fail-closed सुरक्षा धोरण आहे.

#### `DA-SHELL-005` — Language Selector (EN / MR / KN) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मराठी (mr), इंग्रजी (en) आणि कन्नड (kn) भाषेत काम करणाऱ्या Dairy संचालकांसाठी व शेतकऱ्यांसाठी.
- **कोण वापरू शकते:** सर्व वापरकर्ते | **Permission:** `Public / Authenticated` | **Route:** `All pages incl. /login`
- **पूर्वअटी (Preconditions):** None.
- **आवश्यक Inputs:** `Language dropdown (en, mr, kn)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Header मधील भाषा selector निवडा. 2. Sidebar labels व reports locale बदलतात.
- **आतमध्ये काय चालते (API / Backend / DB):** `None (localStorage dfarm_unified_lang)` → `ReportLocalization.ts (for exports)` → `None`
- **तात्काळ UI/Data परिणाम:** UI labels ताबडतोब निवडलेल्या भाषेत बदलतात.
- **पुढील (Downstream) परिणाम:** Reports PDF/Excel/CSV export ला `locale` parameter पाठवला जातो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** काही hardcoded इंग्रजी strings भाषांतरित नसतील (partial i18n).
- **पूर्ववत करता येते का (Reversibility):** भाषा परत बदलता येते.
- **स्वतंत्र पडताळणी (How to Verify):** EN -> MR -> KN बदलून Sidebar व Reports titles तपासा.
- **Tester च्या सामान्य चुका:** संपूर्ण app 100% मराठी आहे असे समजणे (काही pages अजून English hardcoded आहेत).

#### `DA-SHELL-006` — Device Sync Pill Indicator (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कोणत्याही screen वर असताना offline collection devices आहेत का हे त्वरित पाहण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Operator | **Permission:** `devices:read OR devices:manage OR collections:intake` | **Route:** `All staff routes`
- **पूर्वअटी (Preconditions):** Online + devices permission.
- **आवश्यक Inputs:** `None (auto-poll 60s)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Header मध्ये "All Devices Synced" किंवा "N Offline" pill पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/devices` → `devices.routes.ts` → `TENANT: devices`
- **तात्काळ UI/Data परिणाम:** Offline count दर 60s ला अद्ययावत होते.
- **पुढील (Downstream) परिणाम:** Read-only status.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Device API fail झाल्यास silent empty list.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Offline device असताना count योग्य दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** Zero devices असतानाही "All Devices Synced" दाखवते (misleading copy!).

#### `DA-SHELL-007` — Notifications Bell & Drawer (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** Dairy मधील महत्त्वाच्या सूचना (unread count सह) Header मधून पाहण्यासाठी.
- **कोण वापरू शकते:** Authenticated Staff | **Permission:** `Any authenticated staff with permissions.length > 0` | **Route:** `All staff routes`
- **पूर्वअटी (Preconditions):** Online + non-empty permissions.
- **आवश्यक Inputs:** `Bell icon click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Header Bell वर क्लिक करा. 2. Drawer उघडून notifications यादी दिसते.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/notifications` → `notifications.routes.ts:8` → `TENANT: notification_records / customer_notifications`
- **तात्काळ UI/Data परिणाम:** Drawer toggle होते.
- **पुढील (Downstream) परिणाम:** GAP: `api.notifications.markRead` (`POST /notifications/:id/read`) defined आहे पण UI मध्ये "Mark as Read" button नाही! तसेच रिकाम्या यादीसाठी empty state message नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Unread count कायम तसाच राहतो कारण UI मध्ये mark-read control नाही.
- **पूर्ववत करता येते का (Reversibility):** Drawer बंद करण्यासाठी पुन्हा bell क्लिक.
- **स्वतंत्र पडताळणी (How to Verify):** Bell उघडून empty state व mark-read button नसल्याचे तपासा.
- **Tester च्या सामान्य चुका:** सूचना वाचल्यावर unread badge कमी होईल असे समजणे.

#### `DA-SHELL-008` — Account Dropdown & Sign Out (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** वापरकर्त्याचे नाव, role व mobile पाहण्यासाठी आणि token revoke करून सुरक्षित Sign Out करण्यासाठी.
- **कोण वापरू शकते:** सर्व authenticated वापरकर्ते | **Permission:** `Authenticated` | **Route:** `All protected routes`
- **पूर्वअटी (Preconditions):** Logged in.
- **आवश्यक Inputs:** `Account menu click -> Sign Out click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. उजव्या कोपऱ्यातील Profile avatar क्लिक करा. 2. "Sign Out" क्लिक करा. 3. Backend token revoke करते, client memory/sessionStorage/legacy IndexedDB साफ करते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/logout` → `auth.routes.ts` → `CENTRAL: revoked_tokens, global_mobile_app_sessions`
- **तात्काळ UI/Data परिणाम:** User state null होते व `/login` उघडते.
- **पुढील (Downstream) परिणाम:** जुना JWT वापरून कोणताही API call केल्यास 401 TOKEN_REVOKED.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Network error आला तरी client-side session साफ होतो.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा OTP login करावे लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Sign Out नंतर browser Back button दाबल्यास protected page उघडू नये.
- **Tester च्या सामान्य चुका:** Sign Out फक्त localStorage साफ करते असे समजणे (ते server revocation करते).

#### `DA-SHELL-009` — Mobile Bottom Quick Navigation Bar (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Mobile screen वर महत्त्वाचे 5 tabs एका हाताने त्वरित उघडण्यासाठी.
- **कोण वापरू शकते:** Mobile वापरणारे Staff / Farmer | **Permission:** `Role + Permission filtered (max 5 tabs)` | **Route:** `Mobile viewport (< lg)`
- **पूर्वअटी (Preconditions):** Viewport width < 1024px.
- **आवश्यक Inputs:** `Tab click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Mobile width वर screen उघडा. 2. खालचे quick tabs (Home, Collect/Register, Stock, Sales, Advances/Reports/Help) वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `None` → `None` → `None`
- **तात्काळ UI/Data परिणाम:** संबंधित route उघडते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** None.
- **स्वतंत्र पडताळणी (How to Verify):** 390x844 viewport वर tabs overlap न होता दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** Desktop वर हे दिसेल अशी अपेक्षा.

#### `DA-SHELL-010` — Automatic Access Token Refresh on 401 (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Access token expire झाल्यावर वापरकर्त्याला अचानक logout न करता single-flight refresh ने session चालू ठेवण्यासाठी.
- **कोण वापरू शकते:** All authenticated sessions | **Permission:** `Valid refreshToken` | **Route:** `Global API Interceptor`
- **पूर्वअटी (Preconditions):** Valid refreshToken in encrypted sessionStorage.
- **आवश्यक Inputs:** `Automatic on HTTP 401`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. API 401 परत देते. 2. Client एकच in-flight `/auth/refresh-token` call करते. 3. नवा token मिळाल्यास मूळ request retry होते; 401/403 असल्यास `notifyAuthExpired()`.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/auth/refresh-token` → `auth.routes.ts` → `CENTRAL: revoked_tokens, global_mobile_app_sessions`
- **तात्काळ UI/Data परिणाम:** Seamless continuation किंवा स्वच्छ logout.
- **पुढील (Downstream) परिणाम:** QueryClient cache साफ होते (auth expired वर).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Refresh token revoked असल्यास `/login` वर redirect.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Unit test `auth-401-recovery.test.tsx` तपासा.
- **Tester च्या सामान्य चुका:** Concurrent 401 वर अनेक refresh calls होतील अशी भीती (promise dedupe आहे).

### MOD-04: Dairy Dashboard & Realtime Monitoring (`/dashboard`)
#### `DA-DASH-001` — Operational Overview KPI Cards (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मालकाला व मॅनेजरला आजचे एकूण दूध संकलन, किंमत, गाय/म्हैस विभागणी, active sessions, station health व exceptions एका नजरेत दाखवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager, Supervisor, Operator (scoped) | **Permission:** `VIEW_DASHBOARD / collections:read / collections:view_all / collections:view_session / reports:dairy_read / VIEW_REPORTS` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Online + authorized center assignment.
- **आवश्यक Inputs:** `Filters from DA-DASH-002`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. /dashboard उघडा. 2. KPI cards वर क्लिक करून संबंधित register/ledger/sessions/devices उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-admin/metrics, GET /api/v1/dashboard/summary` → `dairy-admin.routes.ts:308, dashboard.routes.ts:348` → `TENANT: milk_collections, kiosk_shift_sessions, devices, customers`
- **तात्काळ UI/Data परिणाम:** PostgreSQL authoritative totals लोड होतात.
- **पुढील (Downstream) परिणाम:** 429 rate limit आल्यास polling थांबवून warning alert दाखवते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** 503 tenant DB unavailable -> error alert; zero fallback mock नाही.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Milk collection केल्यावर Dashboard totals जुळतात का ते तपासा.
- **Tester च्या सामान्य चुका:** Web UI cache ला authority मानणे — authority PostgreSQL आहे.

#### `DA-DASH-002` — Multi-Filter Strip & Reset (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Center, Single Date/Range, Shift, Cow/Buffalo, व Transaction Status नुसार dashboard डेटा अचूक filter करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager, Supervisor | **Permission:** `Authenticated Staff (center-bound locked)` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Centers list लोड झालेली असावी (non-org-wide users साठी dropdown locked).
- **आवश्यक Inputs:** `centerId, dateMode (SINGLE/RANGE), businessDate / fromDate / toDate, shift, milkCategory, transactionStatus`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Center/Date/Shift/Milk/Status निवडा. 2. सर्व sections आपोआप refresh होतात. 3. "Reset Filters" ने मूळ स्थिती येते.
- **आतमध्ये काय चालते (API / Backend / DB):** `Passes query params to metrics, centers/metrics, feed, sessions, participation, trends` → `dairy-admin.routes.ts` → `TENANT: milk_collections, dairy_centers`
- **तात्काळ UI/Data परिणाम:** React Query key बदलून ताजा डेटा येतो.
- **पुढील (Downstream) परिणाम:** Live SSE connection नव्या `centerId` वर reconnect होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Center-bound staff दुसरा centerId पाठवल्यास backend 403 CROSS_CENTER_ACCESS_DENIED.
- **पूर्ववत करता येते का (Reversibility):** Reset Filters.
- **स्वतंत्र पडताळणी (How to Verify):** COW filter लावल्यावर फक्त Cow liters दिसतात का व Reset ने सर्व परत येते का ते पहा.
- **Tester च्या सामान्य चुका:** Date Range निवडल्यावर Session Monitoring बदलते असे समजणे (Sessions नेहमी Single `selectedDate` वापरते!).

#### `DA-DASH-003` — Realtime SSE Event Stream & Polling Fallback (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Kiosk वरून नवे दूध संकलन/session/device event येताच page refresh न करता dashboard आपोआप अद्ययावत करण्यासाठी.
- **कोण वापरू शकते:** Dairy Admin / Staff | **Permission:** `Dairy Staff roles (no query JWT)` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Authenticated session + active org.
- **आवश्यक Inputs:** `Automatic (ticket-based SSE)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Mount वर short-lived ticket मागवला जातो. 2. EventSource `/events?ticket=...` उघडते. 3. Error आल्यास exponential backoff (2s->60s) व 30s polling fallback. 4. Event आल्यावर deduplicate करून React Query invalidate होते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/dairy-admin/events/ticket, GET /api/v1/dairy-admin/events?ticket=...` → `dairy-admin.routes.ts:215, 255` → `CENTRAL: sse_ticket_redemptions; TENANT: dashboard_events_outbox`
- **तात्काळ UI/Data परिणाम:** LIVE SSE STREAM / CONNECTING / POLLING pill दिसते.
- **पुढील (Downstream) परिणाम:** Metrics, centers, collections feed, sessions व stations auto-refresh होतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** 401/403 -> ERROR state (retry थांबते). 429 -> Retry-After प्रमाणे backoff.
- **पूर्ववत करता येते का (Reversibility):** Unmount वर connection बंद होते.
- **स्वतंत्र पडताळणी (How to Verify):** URL मध्ये access token जात नसून फक्त short-lived ticket जात असल्याचे Network tab मध्ये तपासा.
- **Tester च्या सामान्य चुका:** Event payload थेट totals मध्ये जोडला जातो असे समजणे (तो फक्त query invalidate करतो).

#### `DA-DASH-004` — Customer Delivery Participation & Breakdown Table (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एकूण मंजूर शेतकऱ्यांपैकी किती शेतकऱ्यांनी आज दूध घातले व किती अजून बाकी आहेत हे ट्रॅक करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager, Supervisor | **Permission:** `Same as DA-DASH-001` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Approved active farmers असावेत.
- **आवश्यक Inputs:** `"View Delivered / Pending Farmers" toggle, tabs (ALL / DELIVERED / NOT_DELIVERED)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. 5 summary KPI cards पहा. 2. Button दाबून breakdown table उघडा (max 50 rows shown). 3. Tab बदलून Delivered किंवा Not Delivered यादी पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-admin/participation` → `dairy-admin.routes.ts:1388` → `TENANT: customers, milk_collections`
- **तात्काळ UI/Data परिणाम:** PostgreSQL DISTINCT customer counts व यादी दिसते.
- **पुढील (Downstream) परिणाम:** None (Read-only).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list किंवा API error.
- **पूर्ववत करता येते का (Reversibility):** Hide Customer Breakdown.
- **स्वतंत्र पडताळणी (How to Verify):** Delivered + Not Delivered == Approved Active Customers हे जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** Table मध्ये 50 पेक्षा जास्त शेतकरी असतील तर सर्व दिसतील असे समजणे (`.slice(0, 50)` hard cap आहे, pagination नाही!).

#### `DA-DASH-005` — Date-Wise Milk Collection Trends Bar Chart (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मागील 14 दिवसांतील (किंवा निवडलेल्या range मधील) गाय vs म्हैस संकलनाचा trend आलेखातून पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager | **Permission:** `reports:dairy_read / reports:read / collections:view_all / billing:read` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Collection trends permission.
- **आवश्यक Inputs:** `centerId, optional fromDate/toDate (RANGE mode)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Dashboard scroll करा. 2. Stacked BarChart वर hover करून tooltip पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/reports/collection-trends` → `reports.routes.ts` → `TENANT: milk_collections`
- **तात्काळ UI/Data परिणाम:** Recharts bar graph दिसतो.
- **पुढील (Downstream) परिणाम:** Read-only.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** डेटा नसल्यास "No collection trend points recorded".
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Range mode मध्ये तारखा बदलल्यावर chart update होतो का ते पहा.
- **Tester च्या सामान्य चुका:** KG आणि Liters वेगळे दाखवायचा नियम तपासा — येथे key फक्त `cowLiters`/`buffaloLiters` आहे.

#### `DA-DASH-006` — Centre-Wise Live Overview Cards (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** अनेक collection centers असल्यास प्रत्येक center ची चालू session, intake, रक्कम, online/offline stations व pending sync एकाच जागी पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Multi-center Manager | **Permission:** `Same as DA-DASH-001` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** किमान 1 center.
- **आवश्यक Inputs:** `Filter strip`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Centre-Wise Live Overview cards वाचा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-admin/centers/metrics` → `dairy-admin.routes.ts:592` → `TENANT: dairy_centers, milk_collections, kiosk_shift_sessions, devices`
- **तात्काळ UI/Data परिणाम:** प्रत्येक authorized center चे card दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** No centers -> empty state card.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Center-bound staff ला इतर center चे card दिसू नये.
- **Tester च्या सामान्य चुका:** Card वर क्लिक करून center filter होईल अशी अपेक्षा (cards clickable नाहीत).

#### `DA-DASH-007` — Live Collection Activity Feed (PII Redacted) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सध्या चालू असलेल्या ताज्या 25 दूध संकलन नोंदी (नाव masked ठेवून) पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor | **Permission:** `Same as DA-DASH-001` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Authorized session.
- **आवश्यक Inputs:** `Filter strip`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Table मधील reference, वेळ, masked farmer नाव, FAT/SNF, दर, रक्कम, status, sync state तपासा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-admin/collections/feed?limit=25` → `dairy-admin.routes.ts:780` → `TENANT: milk_collections, customers`
- **तात्काळ UI/Data परिणाम:** Recent 25 rows दिसतात.
- **पुढील (Downstream) परिणाम:** SSE COLLECTION_ACCEPTED येताच auto-refresh होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** रिकामे असल्यास empty message.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Farmer चे पूर्ण नाव/मोबाईल leak न होता masked दिसते का ते तपासा.
- **Tester च्या सामान्य चुका:** हा संपूर्ण Register आहे असे समजणे (हा फक्त top 25 feed आहे).

#### `DA-DASH-008` — Session Monitoring Table & Quick Action Buttons (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** आजच्या सकाळ/संध्याकाळ shift sessions ची स्थिती पाहण्यासाठी आणि वरच्या Refresh/Sessions/Station Health/Approvals बटनांनी जलद नेव्हिगेशनसाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Operator | **Permission:** `Same as DA-DASH-001` | **Route:** `/dashboard`
- **पूर्वअटी (Preconditions):** Authenticated.
- **आवश्यक Inputs:** `Refresh, Sessions, Station Health, Approvals button clicks`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Session table पहा. 2. Refresh क्लिक करून metrics रिफ्रेश करा किंवा quick buttons ने संबंधित page उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-admin/sessions` → `dairy-admin.routes.ts:962` → `TENANT: kiosk_shift_sessions, collection_sessions, devices`
- **तात्काळ UI/Data परिणाम:** Navigate किंवा manual refetch.
- **पुढील (Downstream) परिणाम:** Approvals button वर pending count दिसतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Sessions नसल्यास empty message.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** चारही quick buttons योग्य route (`/collection/sessions`, `/devices`, `/customers/approvals`) उघडतात का ते पहा.
- **Tester च्या सामान्य चुका:** Refresh बटन दाबल्यावर सर्व 6 queries refresh होतील अशी समजूत (ते फक्त `refetchMetrics()` करते!).

### MOD-05: Dairy Profile, Timezone, SNF Formula, Sales Rates & Measurements (`/profile (?tab=...&centerId=...)`)
#### `DA-PROFILE-001` — View Dairy Profile & AMC Summary Card (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy चे अधिकृत नाव, code, फोन, ईमेल आणि AMC status/expiry पाहण्यासाठी.
- **कोण वापरू शकते:** Dairy Admin, Owner (इतर staff लाही route खुला आहे पण backend edit block करते) | **Permission:** `Authenticated Staff (no extra permission check on /profile route!)` | **Route:** `/profile`
- **पूर्वअटी (Preconditions):** Authenticated session.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Dairy Profile" उघडा. 2. Left card वर माहिती आणि AMC status पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairies/:id, GET /api/v1/dairies/:id/entitlement` → `dairies.routes.ts:1203, 1276` → `CENTRAL: organizations, amc_subscriptions`
- **तात्काळ UI/Data परिणाम:** liveEntitlement AuthContext मध्येही sync होते.
- **पुढील (Downstream) परिणाम:** None (Read-only).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** API fail झाल्यास AuthContext मधील cached नाव दिसते.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Profile मध्ये `hasOwnShop` setting कुठेही दाखवलेली नसल्याची नोंद घ्या (gap!).
- **Tester च्या सामान्य चुका:** `hasOwnShop` येथून बदलता येते असे समजणे — तशी कोणतीही सुविधा नाही.

#### `DA-PROFILE-002` — Update Dairy Name, Phone, Email & Timezone (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy चे नाव, संपर्क तपशील आणि अधिकृत operational timezone (उदा. Asia/Kolkata) central आणि tenant दोन्ही DB मध्ये अद्ययावत करण्यासाठी.
- **कोण वापरू शकते:** Primary Admin, Dairy Owner, Dairy Admin | **Permission:** `Backend: SUPER_ADMIN, DAIRY_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER` | **Route:** `/profile`
- **पूर्वअटी (Preconditions):** वैध IANA timezone.
- **आवश्यक Inputs:** `name (required), businessPhone, businessEmail, timezone (select)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. माहिती बदला. 2. "Save Profile & Timezone" क्लिक करा. 3. Session refresh होऊन नवा timezone Header मध्ये दिसतो.
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /api/v1/dairies/:id/config` → `dairies.routes.ts:1294` → `CENTRAL & TENANT: organizations`
- **तात्काळ UI/Data परिणाम:** Central व Tenant `organizations` table update होतो.
- **पुढील (Downstream) परिणाम:** Shift calculations, dashboard dates व reports मधील date formatting नव्या timezone नुसार चालते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Operator/Accountant ने submit केल्यास backend 403 देते (UI मध्ये button लपवलेले नाही!). Invalid timezone -> 400.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा edit करून बदलता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Save झाल्यावर Header मध्ये timezone बदलला का आणि page reload नंतर राहतो का ते पहा.
- **Tester च्या सामान्य चुका:** UI button दिसते म्हणजे सर्व staff edit करू शकतात असे समजणे (backend role check 403 देईल).

#### `DA-PROFILE-003` — View & Update SNF Derivation Formula (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** CLR (Degree) आणि FAT पासून SNF काढण्याचे Richmond/IS 10083 सूत्र व temperature compensation Dairy नुसार versioned पद्धतीने ठेवण्यासाठी.
- **कोण वापरू शकते:** Admin / Owner (MANAGE_SNF_FORMULA) | **Permission:** `Backend: MANAGE_SNF_FORMULA` | **Route:** `/profile?tab=SNF`
- **पूर्वअटी (Preconditions):** Active Dairy session.
- **आवश्यक Inputs:** `formulaName, clrDivisor, fatCoefficient, constantOffset, minValidClr, maxValidClr, referenceTempC, tempCorrectionPerC, enableTempCorrection`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "SNF Formula Config" tab उघडा. 2. Coefficients बदला; live equation preview पहा. 3. "Publish New SNF Formula Version" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/PUT /api/v1/settings/snf-formula` → `dairy-sales.routes.ts (snfFormulaRoutes)` → `TENANT: snf_formula_configs`
- **तात्काळ UI/Data परिणाम:** नवी version सक्रिय होते व जुनी history मध्ये जतन राहते.
- **पुढील (Downstream) परिणाम:** Collection Kiosk व backend SNF derivation हे नवीन सूत्र वापरतात (पुढील handshake नंतर).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अवैध coefficients किंवा permission नसल्यास 4xx error.
- **पूर्ववत करता येते का (Reversibility):** नवीन version प्रकाशित करून जुने coefficients परत लावता येतात.
- **स्वतंत्र पडताळणी (How to Verify):** Publish केल्यावर उजवीकडील "Formula Version History" मध्ये नवी आवृत्ती ACTIVE दिसली पाहिजे.
- **Tester च्या सामान्य चुका:** यामुळे जुन्या milk collections चे SNF बदलेल असे समजणे (जुन्या नोंदी immutable आहेत).

#### `DA-PROFILE-004` — Configure Outward Dairy Milk Sales Rates (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy ने बाहेर दूध विकताना (Special Debit RFID cards, Retail POS व Buyer Fresh Milk catalog साठी) शेतकरी खरेदी दरापेक्षा वेगळा विक्री दर ठरवण्यासाठी.
- **कोण वापरू शकते:** Admin / Owner (MANAGE_DAIRY_SALES_RATES) | **Permission:** `Backend: MANAGE_DAIRY_SALES_RATES` | **Route:** `/profile?tab=SALES_RATES`
- **पूर्वअटी (Preconditions):** Active session.
- **आवश्यक Inputs:** `milkCategory (COW/BUFFALO), pricingMode (FLAT_PER_LITER/QUALITY_FORMULA), ratePerLiter, effectiveFrom`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Dairy Sales Rates" tab उघडा. 2. Category, Mode, दर व Effective Date भरा. 3. "Activate Dairy Sale Rate" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /api/v1/sales/rates` → `dairy-sales.routes.ts` → `TENANT: dairy_sales_rate_configs`
- **तात्काळ UI/Data परिणाम:** नवा sales rate ACTIVE होतो व उजव्या history मध्ये दिसतो.
- **पुढील (Downstream) परिणाम:** CRITICAL: Buyer App मधील Fresh Milk (`DAIRY_MILK`) दर, Dairy Store मधील Read-Only Milk strip आणि Retail/Debit RFID विक्री दर येथूनच येतात! (`hasOwnShop=false` असतानाही हे स्वतंत्रपणे चालते!)
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** दर 0/negative किंवा permission नसल्यास error.
- **पूर्ववत करता येते का (Reversibility):** नवीन दर प्रकाशित करून बदलता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Cow Milk दर set केल्यावर `/dairy-store/products` मधील Read-Only Milk strip मध्ये तो दर दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** हा शेतकऱ्यांचा खरेदी Rate Chart आहे असे समजणे (हे विक्रीचे दर आहेत).

#### `DA-PROFILE-005` — Global/Center Measurement Capture & Shift Window Config (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** FAT (कायम अनिवार्य), SNF आणि Degree (CLR) capture चालू/बंद व validation bounds, तसेच सकाळ-संध्याकाळ shift च्या वेळा Dairy-wide किंवा Center-wise ठरवण्यासाठी.
- **कोण वापरू शकते:** Primary Admin, Owner, Dairy Admin | **Permission:** `Backend: SUPER_ADMIN, DAIRY_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER` | **Route:** `/profile?tab=MEASUREMENTS`
- **पूर्वअटी (Preconditions):** Authenticated.
- **आवश्यक Inputs:** `centerId (optional override), snfEnabled, snfRequired, degreeEnabled, degreeRequired, morningShiftStartHour/EndHour, eveningShiftStartHour/EndHour, fatMin/Max, snfMin/Max, degreeMin/Max`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Measurement & Shifts" tab उघडा. 2. Scope (Org-wide किंवा specific Center) निवडा. 3. SNF/CLR toggles, वेळा आणि bounds भरा. 4. "Save Versioned Configuration" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/PUT /api/v1/dairies/:id/measurement-config` → `dairies.routes.ts:1453, 1493, DairyMeasurementConfigService.ts` → `CENTRAL & TENANT: dairy_measurement_configs, organizations`
- **तात्काळ UI/Data परिणाम:** नवी version जतन होते. एखादा active rate chart बंद केलेल्या measurement वर अवलंबून असल्यास `RATE_CHART_REQUIRES_DISABLED_MEASUREMENT` warning व "Fix in Rate Charts" लिंक येते.
- **पुढील (Downstream) परिणाम:** Rate Chart builder, Vision OCR bounds, Collection App inputs आणि automatic Shift Scheduler यावर परिणाम होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** FAT बंद करता येत नाही (UI disabled + backend guard). Invalid shift hours -> 400.
- **पूर्ववत करता येते का (Reversibility):** नवीन version जतन करून बदलता येते; जुनी history राहते.
- **स्वतंत्र पडताळणी (How to Verify):** SNF बंद करताना जर active FAT_SNF rate chart असेल तर conflict warning दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** Global config ने pricing axes ठरतात असे समजणे (Pricing axes प्रत्येक category च्या active rate chart ने स्वतंत्रपणे ठरतात).

#### `DA-PROFILE-006` — Update Dairy Location Coordinates (No UI in Dairy Admin) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** Dairy चे lat/lng व पत्ता अद्ययावत करण्यासाठी (Nearby Dairy discovery साठी). Super Admin मध्ये picker आहे, Dairy Admin मध्ये नाही.
- **कोण वापरू शकते:** Dairy Admin / Owner (API level) | **Permission:** `SUPER_ADMIN, DAIRY_ADMIN, PRIMARY_DAIRY_ADMIN, DAIRY_OWNER` | **Route:** `N/A (No UI in Dairy Admin)`
- **पूर्वअटी (Preconditions):** Valid lat/lng (-90..90, -180..180).
- **आवश्यक Inputs:** `latitude, longitude, formattedAddress, district, state, pincode, villageLocality`
- **पायरी-दर-पायरी वापर (Steps & Button):** Dairy Admin UI मध्ये कोणताही location editor नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /api/v1/dairies/:id/location` → `dairies.routes.ts:2285` → `CENTRAL: organizations (latitude, longitude, address)`
- **तात्काळ UI/Data परिणाम:** API द्वारे update होते.
- **पुढील (Downstream) परिणाम:** Customer App मधील nearby dairy discovery बदलते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अवैध lat/lng -> 400.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा PATCH करून बदलता येते.
- **स्वतंत्र पडताळणी (How to Verify):** DairyProfile.tsx मध्ये location fields नसल्याचे तपासा.
- **Tester च्या सामान्य चुका:** Dairy Profile मध्ये map/pincode edit आहे असे समजणे.

#### `DA-PROFILE-007` — Dairy Centers / Branches CRUD Management (`NOT IMPLEMENTED`)
- **काय आहे व का बनवले:** Dairy Admin ला नवीन शाखा/संकलन केंद्र तयार, edit किंवा बंद करण्याची सुविधा.
- **कोण वापरू शकते:** Dairy Owner / Admin | **Permission:** `Read-only for Dairy Admin` | **Route:** `N/A (No UI in Dairy Admin)`
- **पूर्वअटी (Preconditions):** N/A
- **आवश्यक Inputs:** `N/A`
- **पायरी-दर-पायरी वापर (Steps & Button):** Dairy Admin मध्ये Centers management screen नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/staff/centers (No POST/PATCH center route in Dairy Admin)` → `staff.routes.ts:236` → `SHARED: dairy_centers`
- **तात्काळ UI/Data परिणाम:** N/A
- **पुढील (Downstream) परिणाम:** Center dropdowns Super Admin किंवा DB मधून तयार झालेल्या centers वर अवलंबून राहतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A
- **पूर्ववत करता येते का (Reversibility):** N/A
- **स्वतंत्र पडताळणी (How to Verify):** Sidebar आणि App.tsx मध्ये `/centers` route नसल्याचे तपासा.
- **Tester च्या सामान्य चुका:** Dairy Admin नवीन branch उघडू शकतो असे समजणे.

#### `DA-PROFILE-008` — hasOwnShop Visibility & Toggle (Read/Write Gap) (`NEEDS BUSINESS CONFIRMATION`)
- **काय आहे व का बनवले:** नवीन Dairy तयार करताना `hasOwnShop` boolean सेट होते, पण तयार केल्यानंतर ते बदलण्याची कोणतीही API/UI नाही (Super Admin किंवा Dairy Admin दोन्हीमध्ये नाही).
- **कोण वापरू शकते:** Super Admin / Dairy Owner | **Permission:** `Super Admin at creation time ONLY` | **Route:** `/profile (missing)`
- **पूर्वअटी (Preconditions):** N/A
- **आवश्यक Inputs:** `N/A`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. सध्या फक्त Dairy creation (`POST /api/v1/dairies`) वेळी set होते. 2. Dairy Admin ला `/profile` मध्ये ती स्थिती दिसतही नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `No PATCH endpoint accepts hasOwnShop (blocked in dairy-store.routes.ts:149)` → `dairies.routes.ts:1900, 1294; dairy-store.routes.ts:149` → `CENTRAL: organizations.has_own_shop (default FALSE)`
- **तात्काळ UI/Data परिणाम:** Dairy तयार केल्यानंतर कायमस्वरूपी locked राहते.
- **पुढील (Downstream) परिणाम:** नंतर एखाद्या Dairy ने स्वतःचे दुकान सुरू केल्यास DB migration/manual SQL शिवाय enable करता येणार नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Client ने `hasOwnShop` पाठवले तर `FORGED_SHOP_FLAG_REJECTED` (403).
- **पूर्ववत करता येते का (Reversibility):** UI/API ने बदलता येत नाही.
- **स्वतंत्र पडताळणी (How to Verify):** DA-STORE व Section 9 analysis पहा.
- **Tester च्या सामान्य चुका:** `hasOwnShop=false` असल्यास Fresh Milk विक्री बंद होते असे समजणे — तसे नाही!

### MOD-06: Farmer / Customer Directory & Dossier (`/customers/directory, /customers/detail/:id`)
#### `DA-FARMER-001` — List, Search & Filter Farmers (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy च्या सर्व नोंदणीकृत शेतकऱ्यांची यादी, milk category, face/RFID स्थिती, एकूण दूध आणि pending balance शोधण्यासाठी व पाहण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Supervisor, Operator, Accountant, Registration Officer | **Permission:** `customers:read` | **Route:** `/customers/directory`
- **पूर्वअटी (Preconditions):** customers:read permission.
- **आवश्यक Inputs:** `searchTerm (name/code/phone/village), statusFilter (ALL/ACTIVE/SUSPENDED/DELETED), milkFilter (ALL/COW/BUFFALO), showDeleted checkbox`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Farmer Directory" उघडा. 2. Search/Filter वापरा. 3. "Include soft-deleted" toggle करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/customers?includeDeleted=...` → `customers.routes.ts` → `TENANT: customers, rfid_cards, face_enrollments`
- **तात्काळ UI/Data परिणाम:** Client-side filtered table दिसते.
- **पुढील (Downstream) परिणाम:** Dossier button ने `/customers/detail/:id` उघडते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** डेटा नसल्यास empty message.
- **पूर्ववत करता येते का (Reversibility):** Filters clear करून मूळ यादी.
- **स्वतंत्र पडताळणी (How to Verify):** Search, Status, Milk व includeDeleted तपासा.
- **Tester च्या सामान्य चुका:** या page वर "+ Add Farmer" button आहे असे समजणे (नवीन farmer फक्त Customer App/Kiosk मधून येतो व Approvals मध्ये approve होतो).

#### `DA-FARMER-002` — Soft-Delete Farmer with Audit Reason (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** जुने आर्थिक व्यवहार, दूध संकलन व बिले न मिटवता (non-destructive) शेतकरी खाते तात्पुरते निष्क्रिय करण्यासाठी.
- **कोण वापरू शकते:** Admin / Owner (customers:delete) | **Permission:** `customers:delete (NOTE: UI button NOT hidden by permission!)` | **Route:** `/customers/directory`
- **पूर्वअटी (Preconditions):** सक्रिय farmer record.
- **आवश्यक Inputs:** `Mandatory deletion reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वरील Trash icon क्लिक करा. 2. Modal मध्ये कारण लिहा. 3. "Confirm Soft-Delete" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/:id/soft-delete` → `customers.routes.ts` → `TENANT: customers, customer_status_history, audit_logs`
- **तात्काळ UI/Data परिणाम:** Customer soft-deleted होतो व list आणि dashboard summary invalidate होते.
- **पुढील (Downstream) परिणाम:** Collection Kiosk मध्ये शेतकरी inactive/blocked दिसतो; ऐतिहासिक ledger/bills सुरक्षित राहतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास backend 403.
- **पूर्ववत करता येते का (Reversibility):** DA-FARMER-003 (Restore) ने परत सक्रिय करता येते.
- **स्वतंत्र पडताळणी (How to Verify):** "Include soft-deleted" ON करून deleted row दिसते का व reason audit मध्ये आहे का ते पहा.
- **Tester च्या सामान्य चुका:** Soft-delete ने ledger/bills delete होतील असे समजणे.

#### `DA-FARMER-003` — Restore Soft-Deleted Farmer (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** चुकीने किंवा परत आलेल्या शेतकऱ्याचे soft-deleted खाते पुन्हा ACTIVE करण्यासाठी.
- **कोण वापरू शकते:** Admin / Owner | **Permission:** `customers:delete / customers:update (UI button unguarded)` | **Route:** `/customers/directory`
- **पूर्वअटी (Preconditions):** Include soft-deleted ON; row soft-deleted असावी.
- **आवश्यक Inputs:** `Confirmation`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Deleted row वर "Restore" क्लिक करा. 2. Confirm दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/:id/restore` → `customers.routes.ts` → `TENANT: customers, customer_status_history, audit_logs`
- **तात्काळ UI/Data परिणाम:** Status परत ACTIVE होते.
- **पुढील (Downstream) परिणाम:** शेतकरी पुन्हा दूध घालण्यास व app वापरण्यास पात्र होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास 403.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा soft-delete करता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Restore नंतर default ACTIVE filter मध्ये शेतकरी दिसला पाहिजे.
- **Tester च्या सामान्य चुका:** जुन्या milk collections परत कराव्या लागतील अशी समजूत.

#### `DA-FARMER-004` — Navigate to Pending Approvals (`FULLY IMPLEMENTED – SOURCE VERIFIED`)
- **काय आहे व का बनवले:** Directory मधून थेट प्रलंबित शेतकरी नोंदण्या तपासण्यासाठी shortcut.
- **कोण वापरू शकते:** Staff | **Permission:** `customers:read` | **Route:** `/customers/directory`
- **पूर्वअटी (Preconditions):** None.
- **आवश्यक Inputs:** `Button click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Review Pending Approvals" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `None` → `None` → `None`
- **तात्काळ UI/Data परिणाम:** `/customers/approvals` उघडते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Approve permission नसल्यास RestrictedAccessView दिसू शकते.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Route navigation तपासा.
- **Tester च्या सामान्य चुका:** हे Add Farmer modal उघडेल असे समजणे.

#### `DA-FARMER-005` — Farmer 360° Master Dossier (7 Tabs) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एका शेतकऱ्याची वैयक्तिक माहिती, बँक तपशील, Face/RFID, दूध इतिहास, खता/लेजर, बिले, पशुखाद्य खरेदी व मिळालेले पेमेंट्स एकाच 360° Dossier मध्ये पाहण्यासाठी.
- **कोण वापरू शकते:** Staff (customers:read) | **Permission:** `customers:read` | **Route:** `/customers/detail/:id`
- **पूर्वअटी (Preconditions):** वैध customerId.
- **आवश्यक Inputs:** `7 tabs: profile, biometrics, collections, ledger, bills, feed, payments`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Directory मधून "Dossier" दाबा. 2. प्रत्येक tab तपासा. 3. "Back to Customer Directory" ने परत या.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /customers/:id, /collections/transactions, /ledger/entries, /bills, /feed/sales, /feed/repayments, /payments` → `Multiple routes` → `TENANT: customers, face_enrollments, rfid_cards, milk_collections, ledger_entries, monthly_bills, feed_sales, feed_customer_repayments, customer_payments`
- **तात्काळ UI/Data परिणाम:** प्रत्येक tab मध्ये संबंधित शेतकऱ्याचा filtered डेटा दिसतो.
- **पुढील (Downstream) परिणाम:** PERFORMANCE NOTE: `allBills` आणि `allPayments` पूर्ण यादी आणून client-side `.filter(b => b.customerId === id)` केले जाते! तसेच 404 आल्यास infinite spinner दाखवू शकते (`if (isLoading || !customer)`!).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Invalid ID किंवा deleted/missing customer -> कायम "Loading customer master record..." spinner राहू शकतो (BUG candidate!).
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Tab 1–7 मधील आकडे इतर modules (Ledger/Billing/Feed) शी जुळतात का ते पहा.
- **Tester च्या सामान्य चुका:** ह्या page वरून farmer profile/bank edit करता येईल असे समजणे (edit UI नाही!).

#### `DA-FARMER-006` — Suspend, Reactivate & Edit Farmer Profile (No UI) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** शेतकऱ्याचे नाव/गाव/दूध प्रकार/बँक बदलण्यासाठी किंवा तात्पुरते suspend/reactivate करण्यासाठी.
- **कोण वापरू शकते:** Admin / Owner | **Permission:** `customers:update` | **Route:** `N/A (No UI)`
- **पूर्वअटी (Preconditions):** API client.
- **आवश्यक Inputs:** `Profile fields / suspend reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** FE `api/index.ts` मध्ये functions आहेत पण कोणत्याही screen मध्ये वापरलेले नाहीत.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /customers/:id/suspend, /reactivate; PATCH /customers/:id` → `customers.routes.ts` → `TENANT: customers, customer_status_history`
- **तात्काळ UI/Data परिणाम:** UI नसल्याने web वापरकर्त्यास उपलब्ध नाही.
- **पुढील (Downstream) परिणाम:** Gap: Prompt 2/5 साठी नोंद.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Check `api/index.ts:1071-1089`.
- **Tester च्या सामान्य चुका:** Directory मधून farmer suspend/edit करता येते असे समजणे.

### MOD-07: Pending Approvals & Offline Reconciliation (`/customers/approvals`)
#### `DA-APPROVAL-001` — List Pending Farmer Registrations (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Customer App किंवा Registration App मधून आलेल्या शेतकरी नोंदणी आपोआप सक्रिय न करता मानवी तपासणीसाठी यादी दाखवणे.
- **कोण वापरू शकते:** Owner, Admin, Center Manager | **Permission:** `customers:approve OR customers:reconcile` | **Route:** `/customers/approvals`
- **पूर्वअटी (Preconditions):** Approve/reconcile permission.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Pending Approvals" उघडा. 2. नाव, मोबाईल, गाव, दूध प्रकार, face score व consent स्थिती पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/customers/pending` → `customers.routes.ts` → `TENANT: customer_registration_records`
- **तात्काळ UI/Data परिणाम:** PENDING यादी दिसते.
- **पुढील (Downstream) परिणाम:** DA-APPROVAL-002..004 साठी बेस.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** रिकामी असल्यास empty state.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Sidebar मधील badge संख्या आणि टेबल rows जुळतात का ते पहा.
- **Tester च्या सामान्य चुका:** Filter/search बार आहे असे समजणे (नाही!).

#### `DA-APPROVAL-002` — Review Registration Dossier Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Approve/Reject करण्यापूर्वी उमेदवाराची profile, YuNet/SFace गुणवत्ता, consent timestamp व बँक खाते तपासण्यासाठी.
- **कोण वापरू शकते:** Admin / Manager | **Permission:** `customers:approve` | **Route:** `/customers/approvals`
- **पूर्वअटी (Preconditions):** Pending row उपलब्ध.
- **आवश्यक Inputs:** `"Review" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वरील "Review" क्लिक करा. 2. Profile, Biometric व Bank boxes वाचा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Uses row data` → `N/A` → `TENANT: customer_registration_records`
- **तात्काळ UI/Data परिणाम:** Detail modal उघडते.
- **पुढील (Downstream) परिणाम:** Modal मधूनच Approve किंवा Reject करता येते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Face template नसल्यास "Not Enrolled" दिसते.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Raw face photo कुठेही दाखवले जात नसल्याचे तपासा (privacy rule).
- **Tester च्या सामान्य चुका:** Applicant चा चेहरा फोटो दिसेल अशी अपेक्षा.

#### `DA-APPROVAL-003` — Approve Farmer Registration (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्याला अधिकृत Farmer Code देऊन दूध संकलन, ledger आणि Customer App पूर्ण प्रवेश देण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager | **Permission:** `customers:approve` | **Route:** `/customers/approvals`
- **पूर्वअटी (Preconditions):** PENDING registration request.
- **आवश्यक Inputs:** `Confirmation`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Approve" क्लिक करा. 2. ConfirmationModal मध्ये "Confirm & Activate Customer" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/:requestId/approve` → `customers.routes.ts` → `TENANT: customers, customer_registration_records, face_enrollments, customer_ledger_accounts, audit_logs; CENTRAL: customer_dairy_memberships`
- **तात्काळ UI/Data परिणाम:** अधिकृत Customer Code मिळतो; pending badge कमी होतो; directory व dashboard summary refresh होते.
- **पुढील (Downstream) परिणाम:** Collection Kiosk, Farmer Directory, Dashboard participation व Farmer App (`isApprovedFarmer`) तात्काळ सक्रिय होतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Duplicate mobile/conflict -> backend error alert.
- **पूर्ववत करता येते का (Reversibility):** Approved झाल्यावर soft-delete करू शकतो.
- **स्वतंत्र पडताळणी (How to Verify):** Approval नंतर शेतकरी `/customers/directory` आणि Kiosk sync मध्ये ACTIVE दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** Approve केल्यावर फक्त Web मध्येच दिसते असे समजणे — Central membership पण update होते.

#### `DA-APPROVAL-004` — Reject Farmer Registration (Mandatory Reason) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** अयोग्य/अपूर्ण नोंदण्या स्पष्ट कारणासह नाकारण्यासाठी व audit मध्ये कारण जतन करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager | **Permission:** `customers:approve / customers:reject` | **Route:** `/customers/approvals`
- **पूर्वअटी (Preconditions):** PENDING registration request.
- **आवश्यक Inputs:** `Mandatory rejection reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Review modal मधून "Reject Request" क्लिक करा. 2. कारण भरून "Confirm Rejection" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/:requestId/reject` → `customers.routes.ts` → `TENANT: customer_registration_records, audit_logs; CENTRAL: customer_dairy_memberships`
- **तात्काळ UI/Data परिणाम:** Request REJECTED होते व pending यादीतून जाते.
- **पुढील (Downstream) परिणाम:** शेतकऱ्याला login/access block (CUSTOMER_MEMBERSHIP_BLOCKED) होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** कारण रिकामे असल्यास confirm disable/error.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा नोंदणी करावी लागेल.
- **स्वतंत्र पडताळणी (How to Verify):** Audit log मध्ये `CUSTOMER_REGISTRATION_REJECTED` कारणांसह दिसले पाहिजे.
- **Tester च्या सामान्य चुका:** Table row वर थेट Reject button आहे असे समजणे (ते फक्त Review modal मध्ये आहे).

#### `DA-APPROVAL-005` — Resolve Offline Provisional Identity Conflict (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Offline kiosk मध्ये तात्पुरता नोंदवलेला शेतकरी आधीच्या नोंदणीकृत शेतकऱ्याशी conflict झाल्यास त्याचे योग्य canonical mapping करण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Registration Officer | **Permission:** `customers:reconcile / customers:approve` | **Route:** `/customers/approvals`
- **पूर्वअटी (Preconditions):** किमान 1 provisional conflict अस्तित्वात असावा.
- **आवश्यक Inputs:** `resolvedCustomerId (select from canonical farmers)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. पिवळ्या Conflict card मधील "Resolve Conflict" दाबा. 2. Canonical farmer निवडा. 3. "Confirm Canonical Mapping" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /customers/reconciliations/conflicts, POST /customers/reconciliations/:id/resolve` → `customers.routes.ts, ReconcileProvisionalCustomerUseCase.ts` → `TENANT: customer_offline_reconciliations, customers, milk_collections`
- **तात्काळ UI/Data परिणाम:** Conflict यादीतून नाहीसे होते.
- **पुढील (Downstream) परिणाम:** त्या provisional UUID वर अवलंबून असलेले offline milk intakes योग्य शेतकऱ्याला जोडले जातात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Farmer न निवडल्यास submit disabled.
- **पूर्ववत करता येते का (Reversibility):** Audited reconciliation.
- **स्वतंत्र पडताळणी (How to Verify):** Conflict resolve केल्यावर संबंधित milk collections योग्य Farmer Dossier मध्ये दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** नेहमीच पिवळा section दिसेल अशी अपेक्षा (conflicts > 0 असल्यासच दिसतो).

### MOD-08: Milk Buyer Management (`/customers/buyers`)
#### `DA-BUYER-001` — List, Search & Filter Milk Buyers (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** ताजे दूध आणि उपलब्ध उत्पादने विकत घेणाऱ्या ग्राहकांची (MILK_BUYER) यादी `hasOwnShop` काहीही असो तरी स्वतंत्रपणे पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `customers:buyer_read OR customers:buyer_manage` | **Route:** `/customers/buyers`
- **पूर्वअटी (Preconditions):** customers:buyer_read किंवा manage.
- **आवश्यक Inputs:** `searchTerm (name/mobile), statusFilter (ALL/ACTIVE/SUSPENDED/REVOKED)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Buyer Management" उघडा. 2. Search/Status filter वापरा. 3. "Refresh" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/customers/buyers?search=&status=` → `dairy-buyers.routes.ts:196` → `CENTRAL: customer_buyer_memberships, global_customer_identities`
- **तात्काळ UI/Data परिणाम:** Masked mobile सह Buyer table दिसते.
- **पुढील (Downstream) परिणाम:** None (Read-only).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** CROSS_DAIRY_FORBIDDEN (403) if forged orgId.
- **पूर्ववत करता येते का (Reversibility):** Reset filter.
- **स्वतंत्र पडताळणी (How to Verify):** `hasOwnShop=false` असतानाही "Buyer Management" menu दिसतो व ताजे दूध buyers व्यवस्थापित होतात का ते पहा.
- **Tester च्या सामान्य चुका:** Farmer आणि Buyer एकच यादी आहे असे समजणे (ते पूर्णपणे वेगळे आहेत; एकाच मोबाईलवर दोन्ही roles असू शकतात).

#### `DA-BUYER-002` — Register New Milk Buyer (+ Add Buyer) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** फक्त नाव आणि 10-digit मोबाईल नंबर वापरून या Dairy साठी नवीन Milk Buyer नोंदवण्यासाठी (विद्यमान Farmer/Staff खाते बदलत नाही!).
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `customers:buyer_manage` | **Route:** `/customers/buyers`
- **पूर्वअटी (Preconditions):** Active Dairy + customers:buyer_manage.
- **आवश्यक Inputs:** `fullName (min 2 chars, required), mobileNumber (10-digit Indian starting 6-9, required)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "+ Add Buyer" दाबा. 2. Full Name व Mobile भरा. 3. "Register Milk Buyer" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/buyers` → `dairy-buyers.routes.ts:144` → `CENTRAL: global_customer_identities, customer_buyer_memberships, customer_buyer_membership_audit_events`
- **तात्काळ UI/Data परिणाम:** नवीन buyer (201) किंवा आधीचा असल्यास idempotent duplicate सूचना (200 warning).
- **पुढील (Downstream) परिणाम:** हा buyer आता DFarm Customer Mobile App मध्ये Mobile + OTP ने MILK_BUYER म्हणून login करून ताजे दूध (+shop चालू असल्यास इतर उत्पादने) खरेदी करू शकतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अवैध mobile -> inline error. Role injection -> 403 ROLE_INJECTION_FORBIDDEN. Suspended dairy -> 403 ORG_SUSPENDED.
- **पूर्ववत करता येते का (Reversibility):** Suspend (DA-BUYER-004) करता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Duplicate mobile टाकल्यावर duplicate warning येते आणि आधीच्या Farmer/Staff भूमिकेला धक्का लागत नाही का ते पहा.
- **Tester च्या सामान्य चुका:** Buyer ला Dairy Admin web मध्ये login मिळेल असे समजणे (web मध्ये MILK_BUYER blocked आहे).

#### `DA-BUYER-003` — View Buyer Detail & Audit History Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Buyer ची OTP verification स्थिती व status बदलांचा संपूर्ण audit इतिहास पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `customers:buyer_read / manage` | **Route:** `/customers/buyers`
- **पूर्वअटी (Preconditions):** Buyer अस्तित्वात असावा.
- **आवश्यक Inputs:** `"View" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वरील "View" क्लिक करा. 2. Details व Audit History वाचा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/customers/buyers/:buyerMembershipId` → `dairy-buyers.routes.ts:221` → `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events`
- **तात्काळ UI/Data परिणाम:** Detail modal उघडते.
- **पुढील (Downstream) परिणाम:** Read-only.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** दुसऱ्या Dairy चा buyerId -> 403 CROSS_DAIRY_FORBIDDEN.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Mobile नंबर masked (`+91 ******XXXX`) दिसतो का ते तपासा.
- **Tester च्या सामान्य चुका:** येथे buyer चा delivery address किंवा orders दिसतील असे समजणे.

#### `DA-BUYER-004` — Suspend Milk Buyer (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कोणत्याही तक्रार किंवा review साठी Buyer ची MILK_BUYER सेवा तात्पुरती बंद करण्यासाठी (Farmer/Staff access सुरक्षित ठेवून).
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `customers:buyer_manage` | **Route:** `/customers/buyers`
- **पूर्वअटी (Preconditions):** Buyer ACTIVE असावा.
- **आवश्यक Inputs:** `Optional reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Suspend" क्लिक करा. 2. ऐच्छिक कारण भरा. 3. "Confirm Suspend" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/buyers/:id/suspend` → `dairy-buyers.routes.ts:258` → `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events`
- **तात्काळ UI/Data परिणाम:** Status SUSPENDED होते व BUYER_SUSPENDED audit नोंद होते.
- **पुढील (Downstream) परिणाम:** Buyer चा सक्रिय mobile session verifyBuyer मधून reject होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Cross-dairy -> 403.
- **पूर्ववत करता येते का (Reversibility):** Reactivate (DA-BUYER-005).
- **स्वतंत्र पडताळणी (How to Verify):** Audit modal मध्ये BUYER_SUSPENDED event दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** Suspend मुळे त्याच मोबाईलवरील Farmer खातेही बंद होईल अशी समजूत (होत नाही!).

#### `DA-BUYER-005` — Reactivate Milk Buyer (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Suspend किंवा Revoke केलेल्या Buyer ला पुन्हा या Dairy मधून खरेदी करण्याची परवानगी देण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `customers:buyer_manage` | **Route:** `/customers/buyers`
- **पूर्वअटी (Preconditions):** Buyer SUSPENDED किंवा REVOKED असावा.
- **आवश्यक Inputs:** `Optional reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Reactivate" क्लिक करा. 2. "Confirm Reactivate" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/customers/buyers/:id/reactivate` → `dairy-buyers.routes.ts:302` → `CENTRAL: customer_buyer_memberships, customer_buyer_membership_audit_events`
- **तात्काळ UI/Data परिणाम:** Status परत ACTIVE व BUYER_REACTIVATED audit event.
- **पुढील (Downstream) परिणाम:** Buyer पुन्हा Customer App मध्ये MILK_BUYER म्हणून login करू शकतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Cross-dairy -> 403.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा suspend करता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Status ACTIVE व audit entry तपासा.
- **Tester च्या सामान्य चुका:** नवीन buyer record तयार होईल अशी समजूत.

### MOD-09: Face Biometrics Lifecycle (`/biometrics/face-enrollment`)
#### `DA-BIO-001` — List Face Biometric Enrollments (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्यांच्या YuNet/SFace face templates ची गुणवत्ता, model version, consent आणि lifecycle स्थिती तपासण्यासाठी (raw photo leak न करता).
- **कोण वापरू शकते:** Admin, Owner, Manager, Registration Officer, Operator | **Permission:** `biometrics:manage OR customers:identify_face` | **Route:** `/biometrics/face-enrollment`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Face Biometrics" उघडा. 2. Quality score (<85% warning) व consent तपासा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/identity/face/enrollments` → `biometric.routes.ts` → `TENANT: face_enrollments, face_model_versions`
- **तात्काळ UI/Data परिणाम:** Enrolled templates यादी दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** API response मध्ये raw image किंवा embedding array नसल्याची खात्री करा.
- **Tester च्या सामान्य चुका:** Admin चेहरा फोटो पाहू शकतो अशी समजूत.

#### `DA-BIO-002` — View Biometric Audit History Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Template कधी enroll/re-enroll/revoke झाला याचा इतिहास पाहण्यासाठी.
- **कोण वापरू शकते:** Staff | **Permission:** `biometrics:manage OR customers:identify_face` | **Route:** `/biometrics/face-enrollment`
- **पूर्वअटी (Preconditions):** Record उपलब्ध.
- **आवश्यक Inputs:** `"History" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "History" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Uses embedded auditLogs` → `biometric.routes.ts` → `TENANT: face_enrollments / audit_logs`
- **तात्काळ UI/Data परिणाम:** Audit timeline modal उघडते.
- **पुढील (Downstream) परिणाम:** Read-only.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** सर्व events timestamps सह दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-BIO-003` — Request Face Re-Enrollment (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कमी गुणवत्ता किंवा lighting मुळे kiosk वर ओळख अयशस्वी होत असल्यास शेतकऱ्याला पुन्हा face scan करण्याची विनंती पाठवण्यासाठी.
- **कोण वापरू शकते:** Admin, Owner, Manager, Registration Officer | **Permission:** `biometrics:manage` | **Route:** `/biometrics/face-enrollment`
- **पूर्वअटी (Preconditions):** Template status === APPROVED.
- **आवश्यक Inputs:** `Mandatory reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Re-Enroll" क्लिक करा. 2. कारण भरून "Dispatch Re-Enrollment Request" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/identity/face/enrollments/:id/re-enroll` → `biometric.routes.ts` → `TENANT: face_re_enrollment_jobs, face_enrollments, customer_notifications`
- **तात्काळ UI/Data परिणाम:** Notification/re-enrollment job तयार होते.
- **पुढील (Downstream) परिणाम:** Farmer Mobile App ला update-face prompt मिळतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास 403 (UI button unguarded!).
- **पूर्ववत करता येते का (Reversibility):** New scan नंतर status परत APPROVED.
- **स्वतंत्र पडताळणी (How to Verify):** Customer App मध्ये re-enrollment prompt दिसतो का ते तपासा.
- **Tester च्या सामान्य चुका:** ह्या button ने web camera सुरू होईल अशी समजूत.

#### `DA-BIO-004` — Revoke Biometric Template (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** तक्रार, identity विवाद किंवा template सुरक्षेच्या कारणावरून face template त्वरित रद्द करून सर्व kiosks मधून काढून टाकण्यासाठी.
- **कोण वापरू शकते:** Admin, Owner, Manager | **Permission:** `biometrics:manage` | **Route:** `/biometrics/face-enrollment`
- **पूर्वअटी (Preconditions):** Template status === APPROVED.
- **आवश्यक Inputs:** `Mandatory reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Ban icon क्लिक करा. 2. कारण भरा. 3. "Confirm Revocation" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/identity/face/enrollments/:id/revoke` → `biometric.routes.ts` → `TENANT: face_enrollments, biometric_retention_records, audit_logs`
- **तात्काळ UI/Data परिणाम:** Status REVOKED होतो.
- **पुढील (Downstream) परिणाम:** Kiosk वर face scan चालणार नाही; शेतकऱ्याला RFID वापरावे लागेल.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास 403.
- **पूर्ववत करता येते का (Reversibility):** नवीन face enrollment करावे लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Status REVOKED आणि History modal मध्ये नोंद तपासा.
- **Tester च्या सामान्य चुका:** शेतकऱ्याचे संपूर्ण खाते बंद होते असे समजणे (फक्त face template रद्द होते).

### MOD-10: RFID Card Registry & Dairy Debit Cards (`/rfid/cards`)
#### `DA-RFID-001` — View Farmer Intake RFID Cards Tab (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्यांना दिलेली सर्व दूध संकलन RFID smart cards व शेवटचा scan वेळ पाहण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Supervisor, Operator, Registration Officer | **Permission:** `rfid:manage OR rfid:manage_dairy_debit_cards` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** rfid:manage किंवा rfid:manage_dairy_debit_cards.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "RFID Card Registry" उघडा. 2. Farmer Intake RFID Cards tab पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/rfid` → `rfid.routes.ts` → `TENANT: rfid_cards, rfid_card_assignments, customers`
- **तात्काळ UI/Data परिणाम:** Cards list लोड होते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Table मध्ये card UID, assigned farmer व last scanned दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** Desktop USB RFID reader ऑटो चालेल असे समजणे (banner नुसार Manual Entry Mode आहे).

#### `DA-RFID-002` — Assign Farmer Intake RFID Card (`DISABLED UNINTENTIONALLY`)
- **काय आहे व का बनवले:** नवीन RFID card UID एका शेतकऱ्याशी जोडण्यासाठी (दूध संकलन ओळखीसाठी).
- **कोण वापरू शकते:** Owner, Admin, Manager, Operator (intended) | **Permission:** `BROKEN UI CHECK: MANAGE_RFID (Missing in PermissionService & shared-types!)` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** CRITICAL BUG: `RfidManagement.tsx:24` checks `hasPermission('MANAGE_RFID')`, जे `packages/shared-types/src/permissions.ts` व `PermissionService.ts` मध्ये अस्तित्वातच नाही व `rfid:manage` ला aliased ही नाही!
- **आवश्यक Inputs:** `cardUid (4–64 alphanumeric), customerId`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. सध्या "Assign Farmer Card" button सर्वच roles (PRIMARY_DAIRY_ADMIN सह!) साठी लपलेले राहते! 2. Fix झाल्यावर Modal उघडून UID आणि Farmer निवडावा लागेल.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rfid/assign` → `rfid.routes.ts` → `TENANT: rfid_cards, rfid_card_assignments, rfid_card_audit_logs`
- **तात्काळ UI/Data परिणाम:** सध्या UI वरून वापरता येत नाही.
- **पुढील (Downstream) परिणाम:** Backend API कार्यरत आहे (`POST /rfid/assign`), पण UI bug मुळे blocked.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Token नसलेले `MANAGE_RFID` कधीच pass होत नाही; override देण्याचा प्रयत्नही PermissionService नाकारेल (no colon, not in catalog).
- **पूर्ववत करता येते का (Reversibility):** Unassign / Mark Lost (त्याच bug ने प्रभावित!).
- **स्वतंत्र पडताळणी (How to Verify):** Primary Dairy Admin ने `/rfid/cards` उघडल्यास "Assign Farmer Card" button दिसत नाही का हे तपासा.
- **Tester च्या सामान्य चुका:** Admin कडे permission नसेल असे समजणे — हा `MANAGE_RFID` vs `rfid:manage` key mismatch bug आहे!

#### `DA-RFID-003` — Unassign Farmer RFID Card (`DISABLED UNINTENTIONALLY`)
- **काय आहे व का बनवले:** शेतकऱ्याकडील RFID card काढून दुसऱ्यासाठी मोकळे करण्यासाठी.
- **कोण वापरू शकते:** Admin / Operator (intended) | **Permission:** `BROKEN UI CHECK: MANAGE_RFID` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** Same `MANAGE_RFID` bug as DA-RFID-002.
- **आवश्यक Inputs:** `cardUid, customerId`
- **पायरी-दर-पायरी वापर (Steps & Button):** Bug मुळे "Unassign" button लपलेले असते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rfid/unassign` → `rfid.routes.ts` → `TENANT: rfid_cards, rfid_card_assignments, rfid_card_audit_logs`
- **तात्काळ UI/Data परिणाम:** UI मधून inaccessible.
- **पुढील (Downstream) परिणाम:** Backend API ready आहे.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Hidden by broken permission token.
- **पूर्ववत करता येते का (Reversibility):** Re-assign.
- **स्वतंत्र पडताळणी (How to Verify):** Row action मध्ये Unassign दिसत नसल्याचे verify करा.
- **Tester च्या सामान्य चुका:** फक्त inactive cards आहेत म्हणून button लपले आहे असे समजणे.

#### `DA-RFID-004` — Mark Farmer RFID Card Lost (`DISABLED UNINTENTIONALLY`)
- **काय आहे व का बनवले:** हरवलेले किंवा खराब झालेले RFID card त्वरित LOST करून kiosk वर गैरवापर रोखण्यासाठी.
- **कोण वापरू शकते:** Admin / Operator (intended) | **Permission:** `BROKEN UI CHECK: MANAGE_RFID` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** Same `MANAGE_RFID` bug as DA-RFID-002.
- **आवश्यक Inputs:** `cardUid, mandatory loss reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** Bug मुळे "Mark Lost" button लपलेले असते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rfid/mark-lost` → `rfid.routes.ts` → `TENANT: rfid_cards, rfid_card_audit_logs`
- **तात्काळ UI/Data परिणाम:** UI मधून inaccessible.
- **पुढील (Downstream) परिणाम:** Kiosk block होण्यासाठी critical security action पण UI bug मुळे बंद.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Hidden by broken permission token.
- **पूर्ववत करता येते का (Reversibility):** नवीन replacement card issue करावे लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Row action तपासा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-RFID-005` — View & Issue Dairy Milk Debit RFID Cards (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** दूध विक्रीसाठी खास `DAIRY_MILK_DEBIT` RFID कार्डे जारी करून center scope, daily liter cap व linked customer debit सेट करण्यासाठी.
- **कोण वापरू शकते:** Admin / Owner (intended) | **Permission:** `BROKEN UI CHECK for Issue: MANAGE_RFID (Read works!)` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** Tab उघडणे व यादी पाहणे चालते; पण "Issue Dairy Debit Card" button `canManageRfid` (`MANAGE_RFID`) मुळे लपलेले!
- **आवश्यक Inputs:** `cardUid, issuedLabel, holderName, assignedCenterId, maxDailyLiters, linkedCustomerId`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Dairy Milk Debit RFID Cards" tab उघडा. 2. यादी दिसते; Issue button bug मुळे लपलेले.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/rfid/dairy-debit, POST /api/v1/rfid/dairy-debit` → `rfid.routes.ts` → `TENANT: rfid_cards, rfid_card_audit_logs`
- **तात्काळ UI/Data परिणाम:** Read-only list दिसते.
- **पुढील (Downstream) परिणाम:** Collection kiosk मध्ये या कार्डाने दूध विक्री (debit) नोंद होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Issue button inaccessible due to `MANAGE_RFID` mismatch.
- **पूर्ववत करता येते का (Reversibility):** Revoke / Reactivate.
- **स्वतंत्र पडताळणी (How to Verify):** Tab उघडून List दिसते का व Issue button गायब आहे का ते पहा.
- **Tester च्या सामान्य चुका:** Revoke/Reactivate बटनांना मात्र `canManageRfid` guard लावलेले नाही (inconsistent!).

#### `DA-RFID-006` — Revoke / Reactivate Dairy Debit RFID Card (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** विशेष Dairy Milk Debit कार्ड तात्पुरते बंद किंवा पुन्हा सुरू करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager | **Permission:** `Backend: rfid:manage_dairy_debit_cards (UI unguarded!)` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** Debit card अस्तित्वात असावे.
- **आवश्यक Inputs:** `status (REVOKED/ACTIVE), mandatory audit reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. DEBIT tab मधील Revoke/Reactivate दाबा. 2. कारण भरा व confirm करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH/POST /api/v1/rfid/dairy-debit/:cardId/status` → `rfid.routes.ts` → `TENANT: rfid_cards, rfid_card_audit_logs`
- **तात्काळ UI/Data परिणाम:** Card status अद्ययावत होते.
- **पुढील (Downstream) परिणाम:** Revoked कार्डने kiosk वर दूध विक्री होत नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास backend 403.
- **पूर्ववत करता येते का (Reversibility):** Reactivate/Revoke toggle.
- **स्वतंत्र पडताळणी (How to Verify):** Reason भरल्यावर audit tab मध्ये नोंद येते का ते पहा.
- **Tester च्या सामान्य चुका:** UI मध्ये `BLOCKED`/`LOST` निवडण्याचा dropdown नाही (फक्त REVOKED/ACTIVE).

#### `DA-RFID-007` — RFID Audit Trail Tab (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सर्व RFID card assign/unassign/lost/debit बदल कोणी व का केले हे तपासण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager | **Permission:** `rfid:manage / read` | **Route:** `/rfid/cards`
- **पूर्वअटी (Preconditions):** Authorized.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "RFID Audit Trail" tab क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/rfid/audit` → `rfid.routes.ts` → `TENANT: rfid_card_audit_logs`
- **तात्काळ UI/Data परिणाम:** Immutable audit table दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Timestamp, UID, action व reason कॉलम तपासा.
- **Tester च्या सामान्य चुका:** None.

### MOD-11: Live Collection Counter, Hardware/BLE Diagnostics & Calibration Policy (`/collection/live`)
#### `DA-LIVECOL-001` — Quick Farmer Search & RFID Auto-Select (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Counter वर कोड, नाव, मोबाईल किंवा RFID UID टाकून शेतकरी झटपट निवडण्यासाठी.
- **कोण वापरू शकते:** Operator, Supervisor, Admin, Owner | **Permission:** `collections:intake` | **Route:** `/collection/live`
- **पूर्वअटी (Preconditions):** Online + collections:intake.
- **आवश्यक Inputs:** `searchCode text / dropdown selection`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Search मध्ये F-101/नाव/RFID टाका. 2. Exact RFID match असल्यास dropdown आपोआप निवडले जाते व method RFID_TAG होते.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/customers` → `customers.routes.ts` → `TENANT: customers, rfid_cards`
- **तात्काळ UI/Data परिणाम:** customerId सेट होते.
- **पुढील (Downstream) परिणाम:** Collection save करण्यासाठी आवश्यक.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Matches नसल्यास dropdown रिकामे.
- **पूर्ववत करता येते का (Reversibility):** दुसरा शेतकरी निवडता येतो.
- **स्वतंत्र पडताळणी (How to Verify):** Exact RFID UID टाइप करून auto-select तपासा.
- **Tester च्या सामान्य चुका:** Search बदलल्याने `idMethod` आपोआप MANUAL_SEARCH ला reset होईल असे समजणे (होत नाही).

#### `DA-LIVECOL-002` — Live Server Rate Preview (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** नोंद सेव्ह करण्यापूर्वी active rate chart नुसार ₹/L दर व एकूण देय रक्कम server कडून अचूक मोजून दाखवण्यासाठी.
- **कोण वापरू शकते:** Operator, Admin | **Permission:** `collections:intake` | **Route:** `/collection/live`
- **पूर्वअटी (Preconditions):** Online + qty > 0 + fat 1.0–15.0 + active rate chart.
- **आवश्यक Inputs:** `milkCategory, fat, snf (optional), degreeValue/clr (optional), volume, centerId`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Cow/Buffalo निवडा. 2. Qty व FAT (+SNF/CLR) भरा. 3. 300ms debounce नंतर server preview दिसते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rate-charts/preview` → `rate-charts.routes.ts` → `TENANT: rate_charts, rate_chart_versions, rate_chart_cells`
- **तात्काळ UI/Data परिणाम:** ₹/L दर व Payable रक्कम व axesMode दिसतो.
- **पुढील (Downstream) परिणाम:** Save करताना backend पुन्हा स्वतः rate मोजते (client trust नाही).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Rate chart नसल्यास किंवा axes mismatch असल्यास amber error संदेश.
- **पूर्ववत करता येते का (Reversibility):** Values बदलताच परत मोजते.
- **स्वतंत्र पडताळणी (How to Verify):** Network मध्ये POST /rate-charts/preview response UI शी जुळतो का ते पहा.
- **Tester च्या सामान्य चुका:** Rate preview मध्ये `fatOffset`/`snfOffset` software offset वापरले जात नाही — पण save करताना वापरले जाते!! (DISCREPANCY!)

#### `DA-LIVECOL-003` — Submit Milk Collection & Post to Ledger (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्याचे दूध थेट web counter वरून idempotency की सह नोंदवून त्यांच्या खात्यात (ledger) तात्काळ credit जमा करण्यासाठी.
- **कोण वापरू शकते:** Operator, Supervisor, Center Manager, Admin, Owner | **Permission:** `collections:intake` | **Route:** `/collection/live`
- **पूर्वअटी (Preconditions):** Online + active farmer + active rate chart + compatible measurement config.
- **आवश्यक Inputs:** `customerId, milkCategory, weightLiters (>=0.1), fatPercentage (1.5–15), snfPercentage?, clrDensity?, identificationMethod, provenance, idempotencyKey`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Form भरा. 2. "Save Milk Collection & Post to Ledger" क्लिक करा. 3. Backend atomic transaction मध्ये rate मोजून milk_collections + ledger credit नोंदवते.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/collections/intake` → `collections.routes.ts, MilkIntakeUseCases.ts` → `TENANT: milk_collections, collection_weight_readings, collection_quality_readings, ledger_transactions, ledger_entries, customer_ledger_accounts, dashboard_events_outbox`
- **तात्काळ UI/Data परिणाम:** Receipt क्रमांक व नवीन ledger balance alert मध्ये दिसतो; form साफ होते.
- **पुढील (Downstream) परिणाम:** Milk Collection Register, Farmer Portal, Dashboard SSE feed, Reports, Billing व Milk Tank receipt यांवर परिणाम होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Offline -> fail-closed (no localStorage queue!). Active rate chart नसल्यास 4xx. Duplicate idempotency -> safe replay.
- **पूर्ववत करता येते का (Reversibility):** थेट delete नाही; Register मधून non-destructive Adjustment (DA-COLLREG-003) करावे लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Save नंतर Register, Ledger आणि Dashboard वर तीच रक्कम दिसते का ते तपासा.
- **Tester च्या सामान्य चुका:** Idempotency key मध्ये random UUID असल्याने double-submit कधी कधी वेगळी key बनवू शकतो — काळजीपूर्वक तपासा (Prompt 3!).

#### `DA-LIVECOL-004` — ESP32 BLE GATT Gateway Pairing & Raw Frame Parser (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** EKOMILK Ultra किंवा MILKANA KAM98-2A मशीनमधून MAX3232 + ESP32 BLE द्वारे आलेले ASCII/Hex reading आपोआप FAT/SNF/CLR मध्ये भरण्यासाठी.
- **कोण वापरू शकते:** Operator / Admin (Chrome Android/Desktop) | **Permission:** `collections:intake` | **Route:** `/collection/live`
- **पूर्वअटी (Preconditions):** Web Bluetooth support असलेला Chrome browser + ESP32 BLE device.
- **आवश्यक Inputs:** `BLE pair button, analyzerModel (EKOMILK_ULTRA/MILKANA_KAM98_2A/GENERIC_ASCII), baudRate, sampleFrameInput`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "AMCU / BLE Diagnostics" tab उघडा. 2. "Pair ESP32 BLE Gateway" किंवा manual sample frame देऊन "Capture & Parse Frame" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Web Bluetooth API (Nordic UART 6e400001...)` → `Shared parser @dfarm/shared-types` → `In-memory React state only (last 25 frames)`
- **तात्काळ UI/Data परिणाम:** Decoded FAT/SNF/CLR आपोआप Collection form मध्ये भरले जाते व Hex raw buffer मध्ये दिसते.
- **पुढील (Downstream) परिणाम:** Save करताना `rawAnalyzerFrame` व `fatSource: MACHINE` provenance पाठवले जाते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Web Bluetooth नसलेल्या browser मध्ये UNSUPPORTED error. Parsers UI warning नुसार EXPERIMENTAL / unverified on physical hardware.
- **पूर्ववत करता येते का (Reversibility):** Disconnect / reload.
- **स्वतंत्र पडताळणी (How to Verify):** Manual sample frame `FAT=04.50 SNF=08.60 CLR=29.2` parse करून Counter form मध्ये values आल्या का ते पहा.
- **Tester च्या सामान्य चुका:** Raw RS232 ला थेट ESP32 GPIO जोडायचा प्रयत्न करणे (MAX3232 level shifter अनिवार्य!).

#### `DA-LIVECOL-005` — Digital Scale Stability & Tare Guard Test (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** वजनकाट्याचे unstable किंवा tare-adjusted reading तपासून फक्त स्थिर net weight स्वीकारण्यासाठी.
- **कोण वापरू शकते:** Operator / Admin | **Permission:** `collections:intake` | **Route:** `/collection/live`
- **पूर्वअटी (Preconditions):** None.
- **आवश्यक Inputs:** `tareWeight, scaleSampleInput (e.g. ST,GS,+0012.50,KG)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Tare आणि sample frame भरा. 2. "Validate & Apply Scale Frame" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Client-side shared parser parseScaleFrameWithGuards` → `scaleAdapter.ts` → `In-memory buffer`
- **तात्काळ UI/Data परिणाम:** Valid असल्यास Counter मधील weight field भरले जाते.
- **पुढील (Downstream) परिणाम:** Provenance `weightSource: MACHINE` सेट होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Unstable/malformed frame -> warning alert.
- **पूर्ववत करता येते का (Reversibility):** Edit weight manually.
- **स्वतंत्र पडताळणी (How to Verify):** Sample frame ने net weight = raw - tare येते का ते पहा.
- **Tester च्या सामान्य चुका:** हे प्रत्यक्ष USB/RS232 serial scale शी आपोआप जोडलेले आहे असे समजणे (web मध्ये sample test input आहे; प्रत्यक्ष BLE/hardware collection app मध्ये आहे).

#### `DA-LIVECOL-006` — Calibration Policy & App Software Offsets (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** मशीनच्या EEPROM ला धक्का न लावता App स्तरावर FAT/SNF तात्पुरते offset लावण्यासाठी आणि unverified hardware calibration protocols ब्लॉक ठेवण्यासाठी.
- **कोण वापरू शकते:** Admin / Operator | **Permission:** `collections:intake` | **Route:** `/collection/live`
- **पूर्वअटी (Preconditions):** None.
- **आवश्यक Inputs:** `fatOffset, snfOffset`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Calibration Policy" tab उघडा. 2. Capability status व blocker reasons वाचा. 3. App Software Offset सेट करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Client-side state (applied at DA-LIVECOL-003 submit)` → `hardware/amcuAdapter.ts capabilities` → `None (Session memory only — NOT persisted!)`
- **तात्काळ UI/Data परिणाम:** Counter form मध्ये warning banner दिसते.
- **पुढील (Downstream) परिणाम:** Collection save करताना offset लागू होते (पण Rate Preview मध्ये होत नाही — BUG/GAP!).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Page refresh केल्यावर offset 0 होतो (not persisted, not audited separately!).
- **पूर्ववत करता येते का (Reversibility):** 0 वर reset करा.
- **स्वतंत्र पडताळणी (How to Verify):** Offset सेट करून save करताना effectiveFat बदलते का ते तपासा.
- **Tester च्या सामान्य चुका:** यामुळे प्रत्यक्ष EKOMILK मशीन calibrate होते असे समजणे (त्यासाठी `/devices` मधील EkomilkCalibrationPanel आहे).

### MOD-12: Collection Sessions (`/collection/sessions`)
#### `DA-SESSION-001` — List Shift Collection Sessions (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सर्व सकाळ व संध्याकाळ shift sessions ची नोंद, एकूण लिटर, रक्कम व LIVE/CLOSED स्थिती पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor, Operator | **Permission:** `sessions:manage OR collections:read OR collections:intake` | **Route:** `/collection/sessions`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `None (no filters/search)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Collection Sessions" उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/collections/sessions` → `collections.routes.ts` → `TENANT: collection_sessions / kiosk_shift_sessions, devices`
- **तात्काळ UI/Data परिणाम:** Sessions table लोड होते.
- **पुढील (Downstream) परिणाम:** Reconcile किंवा Close actions.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty state.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Dashboard मधील session संख्या व येथे जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** येथून नवीन Shift Session उघडता येईल असे समजणे (Open Session button नाही — ते Kiosk/Scheduler करते).

#### `DA-SESSION-002` — Reconcile Session Detail Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एका shift मधील एकूण लिटर, रक्कम, avg FAT/SNF, operator, device व cloud sync status पडताळण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Supervisor | **Permission:** `sessions:manage / collections:read` | **Route:** `/collection/sessions`
- **पूर्वअटी (Preconditions):** Session row उपलब्ध.
- **आवश्यक Inputs:** `"Reconcile" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Reconcile" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Uses loaded row` → `N/A` → `TENANT: collection_sessions`
- **तात्काळ UI/Data परिणाम:** Modal मध्ये तपशील दिसतात.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** Close Dossier.
- **स्वतंत्र पडताळणी (How to Verify):** Avg FAT/SNF आणि Cow+Buffalo = Total जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SESSION-003` — Close Open Collection Session (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** चालू shift चे totals final करून ते shift lock करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Operator | **Permission:** `Backend: sessions:manage / sessions:close (UI unguarded!)` | **Route:** `/collection/sessions`
- **पूर्वअटी (Preconditions):** Session status === OPEN.
- **आवश्यक Inputs:** `Confirmation`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. OPEN row वरील "Close" दाबा. 2. "Finalize & Close Shift" confirm करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/collections/sessions/:id/close` → `collections.routes.ts, ShiftSessionUseCases.ts` → `TENANT: collection_sessions / kiosk_shift_sessions, dashboard_events_outbox`
- **तात्काळ UI/Data परिणाम:** Status CLOSED होते व Dashboard summary invalidate होते.
- **पुढील (Downstream) परिणाम:** Kiosk ला त्या shift वर नवीन intake थांबते व SSE SESSION_CLOSED event जाते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** आधीच closed किंवा permission नसल्यास error.
- **पूर्ववत करता येते का (Reversibility):** UI मध्ये reopen button नाही.
- **स्वतंत्र पडताळणी (How to Verify):** Close नंतर badge "CLOSED" होते का ते पहा.
- **Tester च्या सामान्य चुका:** Close केल्यावर पुन्हा edit/reopen करता येते असे समजणे.

#### `DA-SESSION-004` — Manual Open Collection Session (Not in Web Admin) (`NOT IMPLEMENTED`)
- **काय आहे व का बनवले:** Web Dairy Admin मधून स्वतः नवीन morning/evening session उघडण्याची सुविधा नाही (Collection App व ShiftSessionScheduler वर अवलंबून).
- **कोण वापरू शकते:** Dairy Admin / Operator | **Permission:** `sessions:open` | **Route:** `N/A`
- **पूर्वअटी (Preconditions):** N/A
- **आवश्यक Inputs:** `N/A`
- **पायरी-दर-पायरी वापर (Steps & Button):** N/A
- **आतमध्ये काय चालते (API / Backend / DB):** `Backend kiosk/scheduler handles session open` → `ShiftSessionScheduler.ts` → `TENANT: kiosk_shift_sessions`
- **तात्काळ UI/Data परिणाम:** N/A
- **पुढील (Downstream) परिणाम:** N/A
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A
- **पूर्ववत करता येते का (Reversibility):** N/A
- **स्वतंत्र पडताळणी (How to Verify):** CollectionSessions.tsx मध्ये Open button नसल्याचे तपासा.
- **Tester च्या सामान्य चुका:** None.

### MOD-13: Milk Collection & Dairy Sales Register (`/collection/register`)
#### `DA-COLLREG-001` — List, Search & Filter Farmer Milk Intakes (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सर्व शेतकरी दूध संकलनाच्या सविस्तर नोंदी (measurement provenance व दर chart version सह) शोधण्यासाठी व तपासण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor, Operator, Accountant | **Permission:** `collections:read OR collections:intake OR collections:view_all` | **Route:** `/collection/register`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `searchCustomer, categoryFilter (ALL/COW/BUFFALO), shiftFilter (ALL/MORNING/EVENING)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Register उघडा. 2. Farmer Procurement tab मध्ये search/filter वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/collections/transactions` → `collections.routes.ts` → `TENANT: milk_collections, customers`
- **तात्काळ UI/Data परिणाम:** Filtered transactions यादी दिसते.
- **पुढील (Downstream) परिणाम:** Receipt व Adjust actions.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Src: M/M/M (Machine vs Manual provenance) आणि null values `—` म्हणून दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** Export CSV/PDF बटन इथे आहे असे समजणे (ते `/reports` मध्ये आहे).

#### `DA-COLLREG-002` — View Intake Receipt Modal (Provenance & Timestamps) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एखाद्या नोंदीची संपूर्ण तांत्रिक माहिती (deviceCapturedAt vs serverReceivedAt, manual override, adjustment diff) पाहण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Supervisor, Accountant | **Permission:** `collections:read` | **Route:** `/collection/register`
- **पूर्वअटी (Preconditions):** Transaction उपलब्ध.
- **आवश्यक Inputs:** `"Receipt" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Receipt" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Uses loaded row` → `N/A` → `TENANT: milk_collections, collection_adjustments`
- **तात्काळ UI/Data परिणाम:** Receipt modal उघडते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Manual override किंवा adjustment असल्यास amber box दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** इथून थेट प्रिंट PDF निघेल असे समजणे (Print button नाही!).

#### `DA-COLLREG-003` — Non-Destructive Collection Weight Adjustment (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मूळ नोंद नष्ट न करता वजन दुरुस्त करणे आणि आपोआप शेतकऱ्याच्या लेजरमध्ये adjusting credit/debit पोस्ट करणे.
- **कोण वापरू शकते:** Owner, Admin, Center Manager, Supervisor (collections:adjust) | **Permission:** `Backend: collections:adjust (UI button unguarded!)` | **Route:** `/collection/register`
- **पूर्वअटी (Preconditions):** Active transaction.
- **आवश्यक Inputs:** `newWeight (>0), adjustReason (min 5 chars, mandatory)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Adjust" दाबा. 2. Corrected weight व कारण भरा. 3. "Apply Audited Correction" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/collections/transactions/:id/adjust` → `collections.routes.ts` → `TENANT: milk_collections, collection_adjustments, ledger_transactions, ledger_entries, audit_logs`
- **तात्काळ UI/Data परिणाम:** Audited diff जतन होतो; transactions, ledger व dashboard invalidate होतात.
- **पुढील (Downstream) परिणाम:** Customer Ledger balance, Billing totals व Reports यावर तात्काळ परिणाम.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Reason < 5 chars -> error; permission नसल्यास backend 403.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा नवीन adjustment करता येते (जुने कायम audit मध्ये राहतात).
- **स्वतंत्र पडताळणी (How to Verify):** Adjust केल्यावर Ledger मध्ये नवीन difference entry आली का आणि मूळ वजन Receipt modal मध्ये जतन आहे का ते पहा.
- **Tester च्या सामान्य चुका:** येथे FAT/SNF पण बदलता येते असे समजणे (UI मध्ये फक्त Weight बदलता येते!).

#### `DA-COLLREG-004` — View Dairy Sales / RFID Debit Tab (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Special Dairy Debit RFID कार्डाद्वारे झालेल्या दूध विक्रीची नोंद शेतकरी संकलनापासून पूर्णपणे वेगळी पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `sales:read / collections:read` | **Route:** `/collection/register`
- **पूर्वअटी (Preconditions):** Active session.
- **आवश्यक Inputs:** `"Dairy Sales / RFID Debit" tab`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Tab बदलून Dairy Sales यादी पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/sales` → `dairy-sales.routes.ts` → `TENANT: dairy_milk_sales, dairy_sales_ledger_entries`
- **तात्काळ UI/Data परिणाम:** RFID debit विक्रीची यादी दिसते.
- **पुढील (Downstream) परिणाम:** None (Read-only).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Milk Procurement totals मध्ये या विक्रीचे लिटर मिसळले जात नाहीत याची खात्री करा.
- **Tester च्या सामान्य चुका:** Search/category/shift filters ह्या tab वर पण चालतात असे समजणे (ते फक्त INTAKE tab ला लागू होतात!).

### MOD-14: Quality Analytics (HIDDEN ROUTE) (`/quality/analytics`)
#### `DA-QUAL-001` — Fat/SNF Line Chart & Sensor Readings Table (`INACCESSIBLE`)
- **काय आहे व का बनवले:** Lactometer व ultrasonic analyzer कडून आलेल्या Fat/SNF/CLR आणि adulteration sensor चा trend पाहण्यासाठी; पण याचे link Sidebar मध्ये नसल्याने ते सामान्य वापरकर्त्यांसाठी लपलेले आहे.
- **कोण वापरू शकते:** Admin, Manager, Supervisor (via direct URL only) | **Permission:** `collections:read OR collections:view_all OR reports:dairy_read` | **Route:** `/quality/analytics`
- **पूर्वअटी (Preconditions):** Direct navigation to `/quality/analytics`.
- **आवश्यक Inputs:** `filterCat (ALL / COW / BUFFALO)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Address bar मध्ये `/quality/analytics` टाका. 2. Line chart व readings table पहा. 3. Category filter वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/collections/quality/readings` → `collections.routes.ts` → `TENANT: collection_quality_readings, milk_collections`
- **तात्काळ UI/Data परिणाम:** Real quality readings व LineChart दिसतो.
- **पुढील (Downstream) परिणाम:** None (Read-only).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Table filter होतो पण `chartData` filter होत नाही (MINOR BUG: Line 43 uses `readings`, not `filteredReadings`!). तसेच YAxis domain hardcoded `[3.0, 10.0]` आहे (CLR वेगळा plot होत नाही).
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Sidebar मध्ये link नाही पण direct URL ने page उघडते का ते पहा.
- **Tester च्या सामान्य चुका:** Sidebar मध्ये दिसत नाही म्हणून code नाही असे समजणे.

### MOD-15: Milk Rate Charts, Manual Matrix, Vision OCR & Auto Builder (`/rate-charts`)
#### `DA-RATE-001` — List Existing Rate Charts & Active Cow/Buffalo Overview (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Cow व Buffalo साठी सध्या कोणता दर तक्ता (axesMode: FAT_ONLY / FAT_SNF / FAT_SNF_DEGREE) ACTIVE, DRAFT, SUBMITTED किंवा APPROVED आहे हे पाहण्यासाठी.
- **कोण वापरू शकते:** सर्व Staff (view), Maker/Checker/Publisher (actions) | **Permission:** `VIEW_RATE_CHARTS / rate_charts:read / rate_charts:manage` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** VIEW_RATE_CHARTS permission.
- **आवश्यक Inputs:** `Mode switch tabs (A/B/C/D), Inspect Matrix click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Milk Rate Charts" उघडा. 2. Mode A "Existing Rate Charts" मध्ये active Cow/Buffalo cards आणि यादी पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/rate-charts, GET /api/v1/staff/centers, GET /api/v1/dairies/:id/measurement-config` → `rate-charts.routes.ts` → `TENANT: rate_charts, rate_chart_versions, rate_chart_cells`
- **तात्काळ UI/Data परिणाम:** Active, draft, submitted व archived charts दिसतात.
- **पुढील (Downstream) परिणाम:** Measurement config शी mismatch असल्यास Quick-Fix banner दिसते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** 503/403 error handling.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Cow आणि Buffalo चे axes स्वतंत्रपणे दाखवले जातात का ते पहा.
- **Tester च्या सामान्य चुका:** दोन्ही Cow व Buffalo साठी एकच pricing axis असायला हवा अशी समजूत (स्वतंत्र असू शकतात!).

#### `DA-RATE-002` — Inspect Persisted Rate Matrix Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Save झालेल्या rate chart चे प्रत्येक FAT/SNF/CLR cell मधले अचूक ₹/L दर पडताळण्यासाठी.
- **कोण वापरू शकते:** Viewers / Checkers / Publishers | **Permission:** `VIEW_RATE_CHARTS` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** Rate chart अस्तित्वात असावा.
- **आवश्यक Inputs:** `"Inspect" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Card किंवा row वरून Inspect modal उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/rate-charts/:versionId/cells` → `rate-charts.routes.ts` → `TENANT: rate_chart_cells`
- **तात्काळ UI/Data परिणाम:** Matrix grid लोड होते.
- **पुढील (Downstream) परिणाम:** Read-only.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Cells नसल्यास formula info दाखवते.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Preview दर (DA-RATE-010) या cell दराशी जुळतो का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-RATE-003` — Create / Edit Draft Rate Chart (Manual Grid or Formula) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** नवीन दर तक्ता (Grid किंवा Linear Formula) DRAFT म्हणून तयार करून submit करण्याआधी तपासण्यासाठी.
- **कोण वापरू शकते:** Maker (Admin, Owner, Manager, Supervisor) | **Permission:** `CREATE_RATE_CHART / EDIT_RATE_CHART` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** CREATE_RATE_CHART / EDIT_RATE_CHART permission; compatible axes.
- **आवश्यक Inputs:** `milkCategory, centerId (optional), axesMode (FAT_ONLY/FAT_SNF/FAT_SNF_DEGREE), creationType (MATRIX/FORMULA), effectiveDate, cells/formula params`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Mode B "Manual Matrix" किंवा row वरील "Edit Draft" उघडा. 2. Axis आणि प्रकार निवडा. 3. "Pre-fill Grid" किंवा manual values भरा. 4. Save Draft.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rate-charts/draft, PUT /api/v1/rate-charts/:versionId/draft` → `rate-charts.routes.ts` → `TENANT: rate_charts, rate_chart_versions, rate_chart_cells`
- **तात्काळ UI/Data परिणाम:** DRAFT version जतन होते.
- **पुढील (Downstream) परिणाम:** Collection ला लगेच लागू होत नाही (Submit->Approve->Publish आवश्यक).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Axes conflict असल्यास compatible fallback suggestion.
- **पूर्ववत करता येते का (Reversibility):** Edit Draft पुन्हा करता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Save नंतर Draft status मध्ये row येते का आणि Edit Draft ने values परत दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** Draft save करताच live collection ला दर लागू होईल अशी समजूत.

#### `DA-RATE-004` — Vision OCR Rate Chart Upload, Crop & Extract (Async Job) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** छापील दर पत्रकाचा फोटो किंवा PDF अपलोड करून AI Vision OCR ने FAT/SNF/CLR matrix आपोआप काढून human review नंतर draft बनवण्यासाठी.
- **कोण वापरू शकते:** Maker (Admin, Owner, Manager) | **Permission:** `CREATE_RATE_CHART` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** Backend VISION_OCR_* env configured (Gemini / OpenAI-compatible provider).
- **आवश्यक Inputs:** `Image/PDF file, optional crop coordinates, category/axesMode (AUTO or explicit)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Mode C "Vision OCR Import" उघडा. 2. File निवडा (garaj aslyas crop करा). 3. Extraction सुरू करा; progress/cancel उपलब्ध. 4. Extracted 2D Matrix/Flagged list तपासून confirm करा व draft सेव्ह करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rate-charts/ocr-jobs, GET /ocr-jobs/:id, POST /ocr-jobs/:id/cancel` → `rate-charts.routes.ts, OcrExtractionJobService.ts` → `TENANT: rate_chart_ocr_jobs`
- **तात्काळ UI/Data परिणाम:** Async OCR job तयार होऊन cells review screen येते.
- **पुढील (Downstream) परिणाम:** Confirm नंतर Draft तयार होतो (थेट publish होत नाही!).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** 401 provider auth, 402 quota exceeded, 503 retryable, timeout, corrupt file, invalid schema — सर्व वेगवेगळे classified error codes (`classifyOcrError`).
- **पूर्ववत करता येते का (Reversibility):** Cancel OCR Job किंवा Retry किंवा Manual Matrix.
- **स्वतंत्र पडताळणी (How to Verify):** Error messages, Crop & Re-run, Matrix/List toggle व Show/Hide Source Image तपासा.
- **Tester च्या सामान्य चुका:** OCR वरून आलेला दर तपासून न पाहता publish होईल असे समजणे.

#### `DA-RATE-005` — Automatic Rate Chart Builder (Presets) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Cow / Buffalo preset वापरून base rate, step increments व bounds ने शेकडो matrix cells काही सेकंदात तयार करण्यासाठी.
- **कोण वापरू शकते:** Maker | **Permission:** `CREATE_RATE_CHART` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** CREATE_RATE_CHART.
- **आवश्यक Inputs:** `Preset (COW/BUFFALO), min/max Fat/SNF/Degree, base rate, step increments`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Mode D "Automatic Rate Chart Builder" उघडा. 2. Preset लोड करा. 3. Parameters भरून preview व Draft save करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rate-charts/draft` → `rate-charts.routes.ts, rateChartBuilder.ts` → `TENANT: rate_charts, rate_chart_versions, rate_chart_cells`
- **तात्काळ UI/Data परिणाम:** Auto-calculated draft तयार होते.
- **पुढील (Downstream) परिणाम:** Maker-checker workflow द्वारे submit/approve/publish.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Validation errors on inverted min/max.
- **पूर्ववत करता येते का (Reversibility):** Cancel / Edit Draft.
- **स्वतंत्र पडताळणी (How to Verify):** Linear calculation गणितीदृष्ट्या जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-RATE-006` — Submit, Approve & Publish Rate Chart (Maker-Checker) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** दर बदलासारख्या अत्यंत संवेदनशील आर्थिक क्रियेवर Maker-Checker नियंत्रण ठेवून फक्त मंजूर व सुसंगत दर तक्ताच live करण्यासाठी.
- **कोण वापरू शकते:** Maker (submit), Checker (approve), Publisher (publish) | **Permission:** `SUBMIT_RATE_CHART, APPROVE_RATE_CHART, PUBLISH_RATE_CHART` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** Draft complete; measurement config शी सुसंगत.
- **आवश्यक Inputs:** `Confirmation modal for Publish`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Draft वर "Submit" दाबा -> SUBMITTED. 2. दुसरा Checker "Approve" दाबा -> APPROVED. 3. Publisher "Publish" दाबून confirm करा -> ACTIVE.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /rate-charts/:vId/submit, /approve, /activate` → `rate-charts.routes.ts` → `TENANT: rate_charts, rate_chart_versions, audit_logs`
- **तात्काळ UI/Data परिणाम:** पूर्वीचा त्याच scope चा ACTIVE chart archive होतो; नवा ACTIVE होतो.
- **पुढील (Downstream) परिणाम:** Collection Kiosk, Live Collection Counter आणि Billing preview ताबडतोब नवीन दर वापरतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Measurement mismatch असल्यास publish block होते व Quick-Fix "Enable Capture & Publish" button देते.
- **पूर्ववत करता येते का (Reversibility):** Deactivate (DA-RATE-007) किंवा नवीन version बनवणे.
- **स्वतंत्र पडताळणी (How to Verify):** Submit/Approve/Publish workflow व incompatible chart publish block तपासा.
- **Tester च्या सामान्य चुका:** Maker स्वतःच Approve करू शकतो का हे Prompt 4 मध्ये तपासा (self-approval restriction!).

#### `DA-RATE-007` — Deactivate Chart & Quick-Fix Mismatch Tools (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** जुना किंवा measurement config शी न जुळणारा center override rate chart बंद करण्यासाठी किंवा एका क्लिकवर compatible chart/formula/capture settings दुरुस्त करण्यासाठी.
- **कोण वापरू शकते:** Publisher / Admin / Owner | **Permission:** `PUBLISH_RATE_CHART / MANAGE_SNF_FORMULA / settings:manage` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** Chart mismatch किंवा active chart.
- **आवश्यक Inputs:** `Quick-fix button click / Deactivate click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Mismatch banner मधील Quick-Fix button वापरा किंवा row वर Deactivate करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /rate-charts/:chartId/deactivate, PUT /dairies/:id/measurement-config` → `rate-charts.routes.ts, dairies.routes.ts` → `TENANT: rate_charts, dairy_measurement_configs`
- **तात्काळ UI/Data परिणाम:** Chart deactivated किंवा measurement config enable + chart published.
- **पुढील (Downstream) परिणाम:** त्या category चे collection पुन्हा सुसंगत होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास 403.
- **पूर्ववत करता येते का (Reversibility):** नवीन draft publish करणे.
- **स्वतंत्र पडताळणी (How to Verify):** `rate-axes-mismatch-remediation.test.tsx` तपासा.
- **Tester च्या सामान्य चुका:** Deactivate केल्याने जुने milk collections बदलेल अशी समजूत.

#### `DA-RATE-008` — Live Rate Calculator Preview (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कोणत्याही FAT/SNF/CLR व लिटर साठी active rate chart कोणता दर देतो याची चाचणी करण्यासाठी.
- **कोण वापरू शकते:** Staff / Admin | **Permission:** `VIEW_RATE_CHARTS` | **Route:** `/rate-charts`
- **पूर्वअटी (Preconditions):** Active rate chart.
- **आवश्यक Inputs:** `milkCategory, fat, snf, degreeValue, volume, centerId`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Preview inputs भरा. 2. Server rate calculation तपासा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/rate-charts/preview` → `rate-charts.routes.ts` → `TENANT: rate_charts, rate_chart_versions, rate_chart_cells`
- **तात्काळ UI/Data परिणाम:** ₹/L दर, एकूण रक्कम व matched cell/axes दिसते.
- **पुढील (Downstream) परिणाम:** None (Read-only).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Range बाहेरचे reading -> server error.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Excel/छापील तक्त्याशी 3-4 boundary values जुळवून पहा.
- **Tester च्या सामान्य चुका:** None.

### MOD-16: Retail Milk Sales, Bulk Dispatch & Tank/Batch Inventory (`/milk-sales`)
#### `DA-SALES-001` — List Retail Milk Sales & Revenue KPIs (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** किरकोळ दूध विक्रीची बिले, एकूण महसूल व पेमेंट प्रकार पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor, Operator, Accountant | **Permission:** `sales:read OR sales:retail OR sales:milk_debit` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Milk Sales & Bulk Dispatch" उघडा. 2. 3 KPI cards व Retail POS Sales tab पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/sales/retail, GET /sales/rates` → `dairy-sales.routes.ts` → `TENANT: retail_milk_sales, retail_milk_sale_items, retail_milk_sale_payments`
- **तात्काळ UI/Data परिणाम:** Sales यादी दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** KPI sum आणि table rows जुळतात का ते पहा.
- **Tester च्या सामान्य चुका:** `hasOwnShop=false` असतानाही हे page नेहमी चालू राहते (फक्त shop products बंद होतात).

#### `DA-SALES-002` — Record Retail Milk Sale (POS / Credit Ledger) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** काउंटरवरून रोख, ऑनलाईन, बँक किंवा शेतकऱ्याच्या उधारीवर (CREDIT_LEDGER) दूध विक्री नोंदवून tank stock व cash book आपोआप अद्ययावत करण्यासाठी.
- **कोण वापरू शकते:** Operator, Supervisor, Manager, Admin, Owner | **Permission:** `sales:retail` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** Active sales rate (किंवा manual rate). CREDIT_LEDGER साठी farmer निवडावा.
- **आवश्यक Inputs:** `milkCategory, quantityLiters, ratePerLiter?, paymentMode, customerId/buyerName, paymentReference?, sourceTankId?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "New Retail Sale" दाबा. 2. तपशील व mode निवडा (ऐच्छिक Source Tank). 3. "Save Sale" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/sales/retail` → `dairy-sales.routes.ts, RetailAndBulkMilkSalesService.ts` → `TENANT: retail_milk_sales, retail_milk_sale_items, retail_milk_sale_payments, ledger_entries (if CREDIT_LEDGER), dairy_cash_bank_entries, milk_inventory_movements (if sourceTankId)`
- **तात्काळ UI/Data परिणाम:** Invoice code (`RMS-...`) तयार होते.
- **पुढील (Downstream) परिणाम:** Cash/Bank Book, Farmer Ledger (CREDIT_LEDGER), Milk Tank Stock (sourceTankId दिले असल्यास) आणि Reports (P&L) अद्ययावत होतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Tank मध्ये अपुरा stock किंवा missing farmer -> error.
- **पूर्ववत करता येते का (Reversibility):** Return (DA-SALES-003).
- **स्वतंत्र पडताळणी (How to Verify):** CREDIT_LEDGER विक्री केल्यावर संबंधित शेतकऱ्याच्या Ledger मध्ये debit आला का ते पहा.
- **Tester च्या सामान्य चुका:** Rate रिकामे ठेवल्यास error येईल असे समजणे — active sales rate आपोआप वापरला जातो!

#### `DA-SALES-003` — Process Retail Milk Return & Refund (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** किरकोळ दूध परत आल्यास bill delete न करता refund (Cash किंवा Ledger Credit) व return audit करण्यासाठी.
- **कोण वापरू शकते:** Admin, Owner, Manager, Accountant | **Permission:** `sales:return` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** Sale status !== RETURNED.
- **आवश्यक Inputs:** `returnQuantityLiters, reason, refundMode (auto from sale paymentMode)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Return" क्लिक करा. 2. Return लिटर व कारण भरा. 3. "Process Return" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/sales/retail/:id/return` → `dairy-sales.routes.ts` → `TENANT: retail_milk_sale_returns, retail_milk_sales, ledger_entries, dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** Sale status RETURNED/adjusted होते.
- **पुढील (Downstream) परिणाम:** Farmer ledger credit किंवा Cash Book outflow.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** जास्त quantity -> backend error.
- **पूर्ववत करता येते का (Reversibility):** Non-destructive audit record.
- **स्वतंत्र पडताळणी (How to Verify):** Return नंतर एकूण net revenue कमी होतो का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SALES-004` — List & Register Bulk Milk Plant / Union Buyer (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** संकलित दूध ज्या Milk Plant, Union किंवा मोठ्या ग्राहकाला टँकरने पाठवले जाते त्यांची नोंद ठेवण्यासाठी (हे Customer App मधील retail MILK_BUYER पेक्षा पूर्णपणे वेगळे!).
- **कोण वापरू शकते:** Owner, Admin, Manager | **Permission:** `dispatch:read / dispatch:manage` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** dispatch:manage.
- **आवश्यक Inputs:** `name, buyerType (MILK_PLANT/MILK_UNION/BULK_BUYER/INSTITUTIONAL), phoneNumber?, defaultCowRate?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Add Bulk Buyer" दाबा. 2. नाव/प्रकार/फोन/दर भरा. 3. Save Buyer.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /api/v1/sales/bulk-buyers` → `dairy-sales.routes.ts` → `TENANT: bulk_milk_buyers, bulk_milk_buyer_rate_agreements`
- **तात्काळ UI/Data परिणाम:** नवा plant/union कार्ड दिसते.
- **पुढील (Downstream) परिणाम:** Bulk Dispatch dropdown मध्ये दिसतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Validation error.
- **पूर्ववत करता येते का (Reversibility):** Edit/deactivate UI नाही.
- **स्वतंत्र पडताळणी (How to Verify):** Plants & Unions tab मध्ये नवीन नोंद दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** Bulk Milk Buyer म्हणजे `/customers/buyers` मधील MILK_BUYER असे समजणे — दोन्ही पूर्णपणे वेगळ्या tables आहेत!

#### `DA-SALES-005` — Create Bulk Tanker Dispatch Challan (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Plant/Union कडे टँकर पाठवताना चालान (Challan), गाडी नंबर, ड्रायव्हर, लिटर व दर नोंदवून tank मधून stock वजा करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor | **Permission:** `dispatch:manage` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** किमान 1 bulk buyer.
- **आवश्यक Inputs:** `buyerId, milkCategory (COW/BUFFALO/MIXED), dispatchedQuantityLiters, ratePerLiter, tankerNumber?, driverName?, sourceTankId?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "New Tanker Dispatch" दाबा. 2. तपशील भरा. 3. "Issue Challan" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/sales/bulk-dispatch` → `dairy-sales.routes.ts` → `TENANT: bulk_milk_dispatches, bulk_dispatch_status_history, milk_inventory_movements (optional)`
- **तात्काळ UI/Data परिणाम:** Challan क्रमांक तयार होतो (status: DISPATCHED).
- **पुढील (Downstream) परिणाम:** Milk Tank Inventory (sourceTankId), Bulk Receivable KPI व Print Challan.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Missing buyer/qty/rate -> error.
- **पूर्ववत करता येते का (Reversibility):** Acceptance/settlement पुढील पायऱ्या.
- **स्वतंत्र पडताळणी (How to Verify):** Source tank निवडल्यावर tank balance कमी झाला का ते पहा.
- **Tester च्या सामान्य चुका:** Default Buffalo rate भरण्यासाठी Bulk Buyer form मध्ये field नाही.

#### `DA-SALES-006` — Record Plant Acceptance & Shortage Reconciliation (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Plant वर पोहोचल्यावर प्रत्यक्षात स्वीकारलेले लिटर, नाकारलेले (sour/rejected) लिटर व quality deduction नोंदवून खरी देय रक्कम काढण्यासाठी.
- **कोण वापरू शकते:** Admin, Owner, Manager | **Permission:** `dispatch:manage` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** Dispatch status === DISPATCHED.
- **आवश्यक Inputs:** `acceptedQuantityLiters, rejectedQuantityLiters, deductionAdjustmentAmount`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Accept" क्लिक करा. 2. Qty आणि deduction भरा. 3. "Save Acceptance" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/sales/bulk-dispatch/:id/receive` → `dairy-sales.routes.ts` → `TENANT: bulk_milk_dispatches, bulk_dispatch_status_history`
- **तात्काळ UI/Data परिणाम:** Shortage आपोआप मोजले जाते व netReceivable अद्ययावत होते.
- **पुढील (Downstream) परिणाम:** P&L आणि Bulk Pending Settlement अद्ययावत.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Quantity conservation उल्लंघन (acc+rej > disp) -> backend error.
- **पूर्ववत करता येते का (Reversibility):** State machine locked.
- **स्वतंत्र पडताळणी (How to Verify):** Shortage = dispatched - accepted - rejected हे जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SALES-007` — Settle Bulk Dispatch Payment (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Plant/Union कडून टँकरचे पैसे मिळाल्यावर (आंशिक किंवा पूर्ण) त्याची नोंद करून Cash/Bank Book मध्ये जमा करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `dispatch:settle` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** outstandingReceivableAmount > 0.
- **आवश्यक Inputs:** `amount, paymentChannel (BANK_TRANSFER/UPI/CASH/CHEQUE), paymentReference`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Settle" क्लिक करा. 2. रक्कम, channel व संदर्भ भरा. 3. "Confirm Receipt" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/sales/bulk-dispatch/:id/settle` → `dairy-sales.routes.ts` → `TENANT: bulk_dispatch_settlements, bulk_milk_dispatches, dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** Due कमी होते व SETTLED badge येते.
- **पुढील (Downstream) परिणाम:** Cash & Bank Book मध्ये inflow entry पडते व P&L update होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Overpayment -> backend error.
- **पूर्ववत करता येते का (Reversibility):** Audited ledger record.
- **स्वतंत्र पडताळणी (How to Verify):** Settle केल्यावर `/cash-bank-book` मध्ये inflow entry दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SALES-008` — Print / Export Dispatch Challan (A4/PDF/Excel) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** टँकर चालकासाठी आणि प्लांटसाठी अधिकृत छापील चालान व PDF/Excel तयार करण्यासाठी.
- **कोण वापरू शकते:** Staff | **Permission:** `dispatch:read / reports:dairy_read` | **Route:** `/milk-sales`
- **पूर्वअटी (Preconditions):** Dispatch उपलब्ध.
- **आवश्यक Inputs:** `"Challan" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Challan" क्लिक करा. 2. DocumentPrintModal मधून Print/PDF/Excel घ्या.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/reports/milk-sales?format=pdf|xlsx` → `reports.routes.ts` → `TENANT: bulk_milk_dispatches`
- **तात्काळ UI/Data परिणाम:** Print modal उघडते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** PDF/Excel backend error.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Challan क्रमांक, tanker व आकडे अचूक आहेत का ते पहा.
- **Tester च्या सामान्य चुका:** PDF/Excel हे एका challan चे नसून संपूर्ण `/reports/milk-sales` डाउनलोड करते.

#### `DA-SALES-009` — Register Milk Tank / VAT & Inspect Balances (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Chilling Vat/Silo प्रमाणे KG किंवा LITERS स्वतंत्र ठेवून दुधाचा अचूक stock, held stock व WAC खर्च ट्रॅक करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Inventory Manager | **Permission:** `sales/dispatch/inventory` | **Route:** `/milk-sales (Tank Tab)`
- **पूर्वअटी (Preconditions):** किमान 1 center.
- **आवश्यक Inputs:** `centerId, tankCode, tankName, milkCategory, measurementUnit (LITERS/KG), capacityQuantity`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Tank & Batch Inventory" tab उघडा. 2. "Add Tank" क्लिक करून नोंद करा. 3. Reconciliation badge पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /api/v1/milk-inventory/tanks, GET /reconciliation` → `milk-inventory.routes.ts, MilkInventoryService.ts` → `TENANT: milk_tanks, milk_batches, milk_inventory_movements`
- **तात्काळ UI/Data परिणाम:** Tank तयार होते व reconciliation badge हिरवा/लाल दिसतो.
- **पुढील (Downstream) परिणाम:** Retail Sale आणि Bulk Dispatch मध्ये sourceTank dropdown मध्ये दिसतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Duplicate tankCode -> error.
- **पूर्ववत करता येते का (Reversibility):** Inspect करून filter.
- **स्वतंत्र पडताळणी (How to Verify):** LITERS आणि KG टँक एकत्र बेरीज होत नाहीत याची खात्री करा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SALES-010` — Receive Verified Collections into Tank Batch (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्यांकडून घेतलेले verified दूध त्या दिवसाच्या shift प्रमाणे traceable batch करून chilling tank मध्ये घेण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Operator | **Permission:** `dispatch:manage / inventory` | **Route:** `/milk-sales (Tank Tab)`
- **पूर्वअटी (Preconditions):** Tank तयार असावा + unallocated collections असाव्यात.
- **आवश्यक Inputs:** `targetTankId, businessDate, shiftType, temperatureCelsius`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Receive Collection" दाबा. 2. Tank, तारीख, शिफ्ट, तापमान निवडा. 3. Confirm.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/milk-inventory/tanks/:id/receive` → `milk-inventory.routes.ts` → `TENANT: milk_batches, milk_collection_batch_allocations, milk_inventory_movements, milk_tanks`
- **तात्काळ UI/Data परिणाम:** नवा traceable batch तयार होतो व tank balance वाढतो.
- **पुढील (Downstream) परिणाम:** Milk inventory WAC cost व P&L valuation अद्ययावत होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Unit mismatch किंवा आधीच allocated -> 4xx.
- **पूर्ववत करता येते का (Reversibility):** Reverse Movement (DA-SALES-014).
- **स्वतंत्र पडताळणी (How to Verify):** Batches व Movements table मध्ये नवीन entry दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** Collection सेव्ह करताच tank मध्ये आपोआप जमा होते असे समजणे (हा explicit batch receipt step आहे).

#### `DA-SALES-011` — Atomic Tank-to-Tank Transfer (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एका vat/silo मधून दुसऱ्यामध्ये दूध हलवताना दोन्ही बाजूंनी अचूक व atomic stock transfer करण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager | **Permission:** `dispatch:manage` | **Route:** `/milk-sales (Tank Tab)`
- **पूर्वअटी (Preconditions):** किमान 2 tanks (same unit).
- **आवश्यक Inputs:** `sourceTankId, destinationTankId, quantity, reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Transfer" दाबा. 2. Source, Destination, Qty, Reason भरा. 3. "Transfer Stock".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/milk-inventory/transfers` → `milk-inventory.routes.ts` → `TENANT: milk_tanks, milk_inventory_movements`
- **तात्काळ UI/Data परिणाम:** Source कमी व Destination तेवढ्याच प्रमाणात वाढतो.
- **पुढील (Downstream) परिणाम:** Reconciliation balanced राहते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Same tank/unit mismatch/insufficient stock -> error.
- **पूर्ववत करता येते का (Reversibility):** Reverse movement किंवा उलट transfer.
- **स्वतंत्र पडताळणी (How to Verify):** एकूण बेरीज बदलत नाही याची खात्री करा.
- **Tester च्या सामान्य चुका:** KG ते LITERS थेट transfer होईल अशी समजूत.

#### `DA-SALES-012` — Wastage, Quality Hold / Release / Reject (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सांडलेले दूध (wastage), खराब/संशयास्पद दुधाला Quality Hold वर ठेवणे किंवा तपासणीनंतर Release/Reject करण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager | **Permission:** `dispatch:manage` | **Route:** `/milk-sales (Tank Tab)`
- **पूर्वअटी (Preconditions):** Tank व stock उपलब्ध.
- **आवश्यक Inputs:** `tankId, actionType (WASTAGE_LOSS/QUALITY_HOLD/QUALITY_RELEASE/QUALITY_REJECT), quantity, mandatory reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Wastage / Hold" दाबा. 2. Action, Qty व Reason भरा. 3. Submit.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/milk-inventory/wastage-quality` → `milk-inventory.routes.ts` → `TENANT: milk_tanks, milk_batches, milk_inventory_movements`
- **तात्काळ UI/Data परिणाम:** Held किंवा usable quantity बदलते.
- **पुढील (Downstream) परिणाम:** Hold केलेले दूध dispatch/sale ला वापरता येत नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Quantity > available -> error.
- **पूर्ववत करता येते का (Reversibility):** QUALITY_RELEASE किंवा Reverse Movement.
- **स्वतंत्र पडताळणी (How to Verify):** Tank मध्ये "Held: X • Usable: Y" योग्य दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SALES-013` — Physical Closing Stock Verification (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** दिवसाअखेर प्रत्यक्ष dipstick मोजमाप आणि system book stock मधील फरक (variance) तपासण्यासाठी व नोंदवण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager | **Permission:** `dispatch:manage` | **Route:** `/milk-sales (Tank Tab)`
- **पूर्वअटी (Preconditions):** Tank उपलब्ध.
- **आवश्यक Inputs:** `tankId, physicalObservedQuantity, reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Physical Verify" दाबा. 2. Dipstick reading भरा. 3. "Record Verification".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/milk-inventory/verify` → `milk-inventory.routes.ts` → `TENANT: milk_tanks, milk_inventory_movements`
- **तात्काळ UI/Data परिणाम:** Variance alert मध्ये दिसतो व movement जतन होते.
- **पुढील (Downstream) परिणाम:** Reconciliation अद्ययावत.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Negative reading -> error.
- **पूर्ववत करता येते का (Reversibility):** Reverse Movement.
- **स्वतंत्र पडताळणी (How to Verify):** Variance = physical - book येते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SALES-014` — Reverse Tank Movement (Compensating Entry) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** चुकीची tank entry delete न करता विरुद्ध (compensating) entry टाकून stock व audit बरोबर ठेवण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager | **Permission:** `dispatch:manage` | **Route:** `/milk-sales (Tank Tab)`
- **पूर्वअटी (Preconditions):** Movement आधीच reversed नसावे.
- **आवश्यक Inputs:** `"Reverse" button (hardcoded reason "Operator audit reversal"!)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Immutable Stock Movements मधील "Reverse" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/milk-inventory/movements/:id/reverse` → `milk-inventory.routes.ts` → `TENANT: milk_inventory_movements, milk_tanks`
- **तात्काळ UI/Data परिणाम:** Compensating entry पडून मूळ row "Reversed" होते.
- **पुढील (Downstream) परिणाम:** Tank balance परत पूर्ववत होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** आधीच reversed किंवा वापरलेला stock -> error.
- **पूर्ववत करता येते का (Reversibility):** Immutable reversal.
- **स्वतंत्र पडताळणी (How to Verify):** Reversal नंतर tank reconciliation हिरवे राहते का ते पहा.
- **Tester च्या सामान्य चुका:** User ला custom reason विचारला जात नाही (hardcoded string वापरली आहे — minor UX gap!).

### MOD-17: Farmer Advances & Loan Recovery (`/advances`)
#### `DA-ADV-001` — List, Search, Filter Advances & Summary KPIs (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्यांनी घेतलेली उचल/कर्जे, मंजुरी बाकी, सक्रिय उचल, एकूण बाकी व वसूल रक्कम पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor, Accountant | **Permission:** `advances:read OR advances:disburse OR advances:approve OR billing:manage` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `search, statusFilter (ALL/PENDING_APPROVAL/APPROVED/ACTIVE/FULLY_RECOVERED/REJECTED)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Advances & Loans" उघडा. 2. KPI cards व filter वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/ledger/advances, GET /ledger/advances/report` → `ledger.routes.ts, AdvanceService.ts` → `TENANT: customer_advances, customer_advance_recoveries`
- **तात्काळ UI/Data परिणाम:** Filtered advances यादी दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** KPI totals table rows शी जुळतात का ते पहा.
- **Tester च्या सामान्य चुका:** Frontend ला role-based fallback आहे (lines 50-58) — permission revoke केल्यावरही button दिसू शकते (backend 403 देईल).

#### `DA-ADV-002` — Create Farmer Advance Request (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्याच्या विनंतीनुसार नवीन उचल (PENDING_APPROVAL) नोंदवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor, Operator | **Permission:** `advances:request / staff` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Active farmer.
- **आवश्यक Inputs:** `customerId, requestedAmount (>=1), recoveryType (MONTHLY_BILL_DEDUCTION/INSTALLMENTS/MANUAL), reason (mandatory)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "New Advance Request" दाबा. 2. तपशील भरा. 3. "Submit Request".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/ledger/advances/request` → `ledger.routes.ts, AdvanceService.ts` → `TENANT: customer_advances`
- **तात्काळ UI/Data परिणाम:** Advance number (`ADV-...`) तयार होतो, status PENDING_APPROVAL.
- **पुढील (Downstream) परिणाम:** अजून ledger debit होत नाही (Disburse केल्यावर होतो).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Validation error.
- **पूर्ववत करता येते का (Reversibility):** Reject करता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Request नंतर शेतकऱ्याचा ledger balance बदललेला नसावा.
- **Tester च्या सामान्य चुका:** Request करताच पैसे ledger मध्ये debit होतील अशी समजूत.

#### `DA-ADV-003` — Approve Advance (Maker-Checker / Solo Owner Override) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** उचल देण्यापूर्वी supervisor/owner ची मंजुरी घेण्यासाठी; एकट्या owner साठी audited override कारणासह.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor | **Permission:** `advances:approve` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Status === PENDING_APPROVAL.
- **आवश्यक Inputs:** `disburseImmediately (bool), disbursementChannel, makerCheckerOverrideReason (min 5 chars if self-request)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Approve" किंवा "Manage" दाबा. 2. स्वतःची request असल्यास Override Reason भरा. 3. "Approve Only" किंवा "Approve & Disburse Cash".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/ledger/advances/:id/approve` → `ledger.routes.ts, AdvanceService.ts` → `TENANT: customer_advances, ledger_entries (if disburseImmediately), audit_logs`
- **तात्काळ UI/Data परिणाम:** Status APPROVED (किंवा ACTIVE if disbursed).
- **पुढील (Downstream) परिणाम:** Disburse असल्यास ledger debit व Cash Book outflow.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Self-approval बिना override reason -> backend 403/400.
- **पूर्ववत करता येते का (Reversibility):** Reject आधीच्या पायरीवर; Disburse नंतर recover करावे लागते.
- **स्वतंत्र पडताळणी (How to Verify):** दुसऱ्या user ने approve केल्यावर आणि स्वतः approve करताना override मागितले जाते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-ADV-004` — Reject Advance Request (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** अयोग्य उचल विनंती कारणासह नाकारण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Supervisor | **Permission:** `advances:approve` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Status === PENDING_APPROVAL.
- **आवश्यक Inputs:** `reason (min 3 chars via browser window.prompt!)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Reject" दाबा. 2. Native browser prompt मध्ये कारण भरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/ledger/advances/:id/reject` → `ledger.routes.ts, AdvanceService.ts` → `TENANT: customer_advances, audit_logs`
- **तात्काळ UI/Data परिणाम:** Status REJECTED.
- **पुढील (Downstream) परिणाम:** Ledger वर कोणताही परिणाम नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** UX GAP: `window.prompt()` वापरले आहे (mobile/automated browser वर अस्थिर; ClayModal हवे).
- **पूर्ववत करता येते का (Reversibility):** पुन्हा नवीन request करावी लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Status REJECTED झाल्याचे तपासा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-ADV-005` — Disburse Approved Advance (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मंजूर उचल प्रत्यक्ष Cash/Bank/UPI/Cheque ने देऊन शेतकऱ्याच्या लेजरला debit टाकण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `advances:disburse` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Status === APPROVED.
- **आवश्यक Inputs:** `disbursementChannel (CASH/BANK_TRANSFER/UPI/CHEQUE), disbursementReference?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Disburse" दाबा. 2. Channel व reference भरा. 3. "Confirm Disbursement".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/ledger/advances/:id/disburse` → `ledger.routes.ts, AdvanceService.ts` → `TENANT: customer_advances, ledger_transactions, ledger_entries, dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** Status ACTIVE व principal debit होतो.
- **पुढील (Downstream) परिणाम:** Farmer Ledger balance कमी होते; Cash & Bank Book outflow; पुढे Bill मधून auto-recovery.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Double disbursement -> idempotency key (`ADV-DISB-${id}`) संरक्षित.
- **पूर्ववत करता येते का (Reversibility):** Recovery नेच बंद होते.
- **स्वतंत्र पडताळणी (How to Verify):** Disburse नंतर Ledger मध्ये `ADVANCE_DEBIT` दिसला पाहिजे.
- **Tester च्या सामान्य चुका:** None.

#### `DA-ADV-006` — Record Partial / Full Manual Recovery & View History (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** बिलातून कपातीव्यतिरिक्त शेतकऱ्याने रोख/ऑनलाईन परतफेड केली असल्यास over-recovery रोखून जमा करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `advances:recover` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Status === ACTIVE.
- **आवश्यक Inputs:** `amount (<= outstanding), recoveryMode (MANUAL_CASH/MANUAL_ONLINE), referenceNumber?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Manage" दाबा. 2. Amount व Mode भरा. 3. "Post Recovery Payment". 4. खालील timeline मध्ये इतिहास पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/ledger/advances/:id/recover, GET /ledger/advances/:id` → `ledger.routes.ts, AdvanceService.ts` → `TENANT: customer_advance_recoveries, customer_advances, ledger_entries, dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** Outstanding कमी होते; 0 झाल्यास FULLY_RECOVERED.
- **पुढील (Downstream) परिणाम:** Farmer Ledger credit व Cash/Bank Book inflow.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** रक्कम बाकीपेक्षा जास्त -> blocked.
- **पूर्ववत करता येते का (Reversibility):** Audited ledger record.
- **स्वतंत्र पडताळणी (How to Verify):** पूर्ण परतफेडीवर status FULLY_RECOVERED होतो का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-ADV-007` — Print Advance Voucher Statement (PDF/A4) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्याला सहीसाठी उचल पावती व शिल्लक तपशील छापून देण्यासाठी.
- **कोण वापरू शकते:** Staff | **Permission:** `advances:read` | **Route:** `/advances`
- **पूर्वअटी (Preconditions):** Advance detail उघडे.
- **आवश्यक Inputs:** `"Print Voucher" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Manage modal मधून "Print Voucher" दाबा. 2. PDF डाउनलोड किंवा A4 Print.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/reports/farmer-documents?type=ADVANCE_STATEMENT&format=pdf` → `reports.routes.ts` → `TENANT: customer_advances`
- **तात्काळ UI/Data परिणाम:** DocumentPrintModal उघडते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** PDF API error.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Principal/Recovered/Outstanding जुळतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

### MOD-18: Annual Bonus & Incentives (`/bonus`)
#### `DA-BONUS-001` — View Schemes, Allocations, Periods, Failures & Expense Summary (4 Tabs) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** वार्षिक बोनस, दिवाळी/उत्सव प्रोत्साहन योजना, प्रत्येक शेतकऱ्याचे वाटप, बंद केलेली वर्षे, posting failures व केंद्रवार खर्च पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `bonus:read OR bonus:manage OR bonus:approve OR billing:manage` | **Route:** `/bonus`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `4 tabs: schemes, periods, failures, summary`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Annual Bonus" उघडा. 2. 4 tabs तपासत जा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /bonus/periods, /bonus/schemes, /bonus/reports/summary, /bonus/failures, /bonus/schemes/:id` → `bonus.routes.ts, AnnualBonusService.ts` → `TENANT: annual_bonus_schemes, annual_bonus_periods, annual_bonus_allocations, annual_bonus_posting_failures`
- **तात्काळ UI/Data परिणाम:** Bonus आकडेवारी लोड होते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** चारही tabs डेटा आणि badges योग्य दाखवतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-BONUS-002` — Create, Close & Reopen Bonus Cycle Periods (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** आर्थिक वर्ष/सहामाही/तिमाही bonus cycle ठरवून हिशोब पूर्ण झाल्यावर lock करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager | **Permission:** `bonus:manage / bonus:approve` | **Route:** `/bonus`
- **पूर्वअटी (Preconditions):** Bonus permissions.
- **आवश्यक Inputs:** `Period name, type, start/end dates; Close/Reopen reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "New Cycle" दाबा -> Create Period. 2. Periods tab वरून Close किंवा Reopen (कारणासह).
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /bonus/periods, /:id/close, /:id/reopen` → `bonus.routes.ts` → `TENANT: annual_bonus_periods, annual_bonus_audit_logs`
- **तात्काळ UI/Data परिणाम:** Period OPEN किंवा CLOSED होतो.
- **पुढील (Downstream) परिणाम:** CLOSED period मध्ये नवीन schemes/postings नियंत्रित होतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Overlapping period -> error.
- **पूर्ववत करता येते का (Reversibility):** Reopen (audited reason).
- **स्वतंत्र पडताळणी (How to Verify):** Closed period मध्ये बदल नाकारला जातो का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-BONUS-003` — Create / Edit Draft Bonus Scheme (3-Step Wizard) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Fixed, Per-Liter, Quality-Based किंवा Hybrid बोनस नियम आणि पात्रता (किमान लिटर/दिवस/FAT/SNF) 3-step wizard ने तयार करण्यासाठी.
- **कोण वापरू शकते:** Maker (Owner, Admin, Manager, Accountant) | **Permission:** `bonus:manage` | **Route:** `/bonus`
- **पूर्वअटी (Preconditions):** Active bonus cycle किंवा custom dates.
- **आवश्यक Inputs:** `3 steps: Name/FY/Period/Model, Rates/Quality Gates/Missing policy, Eligibility Rules (minLiters, minDays, category)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "New Bonus Scheme" दाबा. 2. 3 steps पूर्ण करा. 3. Save/Create.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /bonus/schemes, PUT /bonus/schemes/:id` → `bonus.routes.ts, BonusCalculationEngine.ts` → `TENANT: annual_bonus_schemes, annual_bonus_eligibility_rules`
- **तात्काळ UI/Data परिणाम:** Draft scheme तयार होते.
- **पुढील (Downstream) परिणाम:** Recalculate (DA-BONUS-004) साठी तयार.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अवैध dates/negative rates -> error.
- **पूर्ववत करता येते का (Reversibility):** Edit Config / Create New Version / Cancel.
- **स्वतंत्र पडताळणी (How to Verify):** सर्व 4 models (FIXED_AMOUNT, PER_LITER, QUALITY_BASED, HYBRID) तयार होतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-BONUS-004` — Recalculate Preview & Create New Scheme Version (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Verified दूध संकलनावरून प्रत्येक शेतकऱ्याचा बोनस snapshot सह मोजण्यासाठी किंवा बदल करायचा असल्यास नवीन version तयार करण्यासाठी.
- **कोण वापरू शकते:** Maker | **Permission:** `bonus:manage` | **Route:** `/bonus`
- **पूर्वअटी (Preconditions):** Scheme DRAFT/CALCULATED.
- **आवश्यक Inputs:** `Button click`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Scheme उघडून Recalculate क्लिक करा. 2. प्रत्येक शेतकऱ्याचे वाटप तपासा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /bonus/schemes/:id/recalculate, POST /bonus/schemes/:id/version` → `bonus.routes.ts, BonusCalculationEngine.ts` → `TENANT: annual_bonus_allocations, annual_bonus_calculation_snapshots, annual_bonus_schemes`
- **तात्काळ UI/Data परिणाम:** Allocations व reproducible snapshots तयार होतात.
- **पुढील (Downstream) परिणाम:** Ledger वर अजून credit होत नाही.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Missing measurement policy नुसार अपूर्ण नोंदी flag होतात.
- **पूर्ववत करता येते का (Reversibility):** Create New Version.
- **स्वतंत्र पडताळणी (How to Verify):** Snapshot verify (DA-BONUS-005) ने गणित पुन्हा तंतोतंत येते का ते पहा.
- **Tester च्या सामान्य चुका:** Recalculate मुळे ledger मध्ये पैसे जमा होतील असे समजणे.

#### `DA-BONUS-005` — Verify Allocation Snapshot, Adjust & Reverse Single Allocation (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एखाद्या शेतकऱ्याच्या बोनसची अचूक गणना पुन्हा सिद्ध करण्यासाठी (audit), मॅन्युअल adjustment किंवा चुकीचे posting reverse करण्यासाठी.
- **कोण वापरू शकते:** Admin, Owner, Manager, Accountant | **Permission:** `bonus:manage / bonus:approve` | **Route:** `/bonus`
- **पूर्वअटी (Preconditions):** Allocation अस्तित्वात असावे.
- **आवश्यक Inputs:** `adjustDelta + reason / reverse reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Allocation row वर "Snapshot" दाबून replay audit पहा. 2. "Adjust" किंवा "Reverse" वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /bonus/allocations/:id/verify-snapshot, PUT /adjust, POST /reverse` → `bonus.routes.ts` → `TENANT: annual_bonus_calculation_snapshots, annual_bonus_allocations, annual_bonus_audit_logs`
- **तात्काळ UI/Data परिणाम:** Adjusted amount किंवा reversed status.
- **पुढील (Downstream) परिणाम:** Posting केलेला असल्यास ledger वर compensating `ANNUAL_BONUS_REVERSAL_DEBIT` पडते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Reason शिवाय submit block.
- **पूर्ववत करता येते का (Reversibility):** Audit trail immutable.
- **स्वतंत्र पडताळणी (How to Verify):** Snapshot modal मधील formula व ledger जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-BONUS-006` — Review → Approve → Post to Ledger / Reject / Cancel / Reverse Scheme (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** बोनस थेट शेतकऱ्यांच्या खात्यात जमा होण्यापूर्वी multi-stage maker-checker मंजुरी व idempotent posting सुनिश्चित करण्यासाठी.
- **कोण वापरू शकते:** Checker/Owner (approve), Accountant/Owner (post) | **Permission:** `bonus:approve, bonus:post` | **Route:** `/bonus`
- **पूर्वअटी (Preconditions):** Calculated scheme.
- **आवश्यक Inputs:** `Reason (+ override reason if solo owner)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Review -> 2. Approve -> 3. Post to Ledger. किंवा Reject / Cancel / Reverse Scheme.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /bonus/schemes/:id/review, /approve, /post, /reject, /cancel, /reverse` → `bonus.routes.ts, AnnualBonusService.ts` → `TENANT: annual_bonus_approvals, annual_bonus_schemes, annual_bonus_idempotency_records, ledger_entries, annual_bonus_audit_logs`
- **तात्काळ UI/Data परिणाम:** Status बदलते व Post केल्यावर `ANNUAL_BONUS_CREDIT` प्रत्येक पात्र शेतकऱ्याला जमा होते.
- **पुढील (Downstream) परिणाम:** Farmer Portal Bonus tab, Customer Ledger, Reports व P&L.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Failed allocations Failures tab मध्ये दिसतात.
- **पूर्ववत करता येते का (Reversibility):** Reverse Scheme (compensating debit).
- **स्वतंत्र पडताळणी (How to Verify):** Post नंतर Farmer Portal मधील Bonus tab मध्ये रक्कम व PDF दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** Approve करताच पैसे जमा होतील असे समजणे (स्वतंत्र Post step आहे!).

### MOD-19: Customer Account Ledger (Khata) (`/ledger`)
#### `DA-LEDGER-001` — View Combined / Per-Farmer Double-Entry Ledger (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** प्रत्येक शेतकऱ्याच्या खात्यातील सर्व दूध credits, खाद्य/उचल/रिटेल debits व running balance एका अखंड double-entry लेजरमध्ये पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant, Supervisor, Operator | **Permission:** `ledger:read OR billing:manage` | **Route:** `/ledger`
- **पूर्वअटी (Preconditions):** ledger:read.
- **आवश्यक Inputs:** `selectedCustomerId (ALL किंवा specific farmer)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Customer Ledger" उघडा. 2. Farmer निवडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/ledger/entries?customerId=...` → `ledger.routes.ts` → `TENANT: ledger_entries, ledger_transactions, customer_ledger_accounts`
- **तात्काळ UI/Data परिणाम:** Immutable debit/credit entries व running balance दिसते.
- **पुढील (Downstream) परिणाम:** Read-only.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Credit - Debit = Running Balance गणित तपासा.
- **Tester च्या सामान्य चुका:** इथे entries edit/delete करता येतात असे समजणे (immutability DB triggers ने lock आहे).

#### `DA-LEDGER-002` — Post Authorized Ledger Adjustment (Credit/Debit) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** विशेष बक्षिसे, दंड किंवा हिशोब दुरुस्तीसाठी कारणासह अधिकृत credit किंवा debit नोंद करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant (ledger:adjustment) | **Permission:** `Backend: ledger:adjustment (UI button unguarded!)` | **Route:** `/ledger`
- **पूर्वअटी (Preconditions):** Active farmer.
- **आवश्यक Inputs:** `customerId, type (CREDIT/DEBIT), amount (>0), description, reason (min 5 chars)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Authorized Adjustment" दाबा. 2. तपशील भरा. 3. "Commit Audited Adjustment".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/ledger/adjustment` → `ledger.routes.ts` → `TENANT: ledger_transactions, ledger_entries, customer_adjustments, customer_ledger_accounts, audit_logs`
- **तात्काळ UI/Data परिणाम:** नवीन entry पडून running balance बदलतो.
- **पुढील (Downstream) परिणाम:** Billing, Payable Customers (Payment Register) व Farmer Portal balance अद्ययावत होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Amount <= 0 किंवा reason < 5 -> inline error; permission नसल्यास backend 403.
- **पूर्ववत करता येते का (Reversibility):** विरुद्ध adjustment entry टाकावी लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Adjustment नंतर Payable Balance आणि Audit Log दोन्ही तपासा.
- **Tester च्या सामान्य चुका:** कोणताही staff हे button वापरू शकतो असे समजणे (backend ledger:adjustment check करतो).

### MOD-20: Milk Bills & Settlement Statements (`/billing`)
#### `DA-BILL-001` — List Milk Bills & Payment States (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सर्व generated बिले, त्यांचे दूध लिटर, पशुखाद्य कपात, निव्वळ देय, भरलेली रक्कम आणि बिल/पेमेंट स्थिती पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `billing:read OR billing:manage` | **Route:** `/billing`
- **पूर्वअटी (Preconditions):** billing:read.
- **आवश्यक Inputs:** `None (no search/filter bar!)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Milk Bills & Statements" उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/bills` → `bills.routes.ts` → `TENANT: monthly_bills, billing_periods`
- **तात्काळ UI/Data परिणाम:** Bills table दिसते.
- **पुढील (Downstream) परिणाम:** Statement modal व PDF.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Net - Paid = Due जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** Search किंवा status filter इथे आहे असे समजणे (नाही!).

#### `DA-BILL-002` — Generate Single Farmer Settlement Bill (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** निवडलेल्या कालावधीचे (Daily/10-Day/15-Day/Monthly/Custom) दूध, पशुखाद्य कपात व उचल वसुली मोजून अधिकृत बिल तयार करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant (billing:manage) | **Permission:** `billing:manage` | **Route:** `/billing`
- **पूर्वअटी (Preconditions):** Active farmer; त्या कालावधीत overlapping active bill नसावे.
- **आवश्यक Inputs:** `customerId, cycleType, periodStart, periodEnd, cycleName, applyAdvanceRecovery (bool)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Generate Fortnightly Bill" दाबा. 2. Farmer, cycle type व तारखा निवडा. 3. "Generate & Lock Cycle".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/bills/generate` → `bills.routes.ts` → `TENANT: billing_periods, monthly_bills, monthly_bill_items, customer_advance_recoveries, ledger_entries`
- **तात्काळ UI/Data परिणाम:** बिल क्रमांक तयार होतो; `advances` cache invalidate होते.
- **पुढील (Downstream) परिणाम:** Payment Register मधील Payable Customers आणि Farmer Portal Bills मध्ये दिसते; चालू उचल आपोआप वसूल होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Overlapping period -> duplicate bill rejection error.
- **पूर्ववत करता येते का (Reversibility):** Unpaid असल्यास Cancel Bill (DA-BILL-004).
- **स्वतंत्र पडताळणी (How to Verify):** NOTE: Default dates hardcoded `2026-11-01` ते `2026-11-15` आहेत (minor UX defect!).
- **Tester च्या सामान्य चुका:** एकाच क्लिकवर सर्व शेतकऱ्यांचे Bulk Bill जनरेट होईल असे समजणे (हे फक्त एका शेतकऱ्याचे bill करते!).

#### `DA-BILL-003` — View Itemized Statement & Download PDF (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** बिलामध्ये तारीखवार दूध, FAT/SNF, दर, feed debit आणि advance recovery या प्रत्येक ओळीचा तपशील पाहून PDF छापण्यासाठी.
- **कोण वापरू शकते:** Admin, Manager, Accountant | **Permission:** `billing:read` | **Route:** `/billing`
- **पूर्वअटी (Preconditions):** Bill अस्तित्वात असावा.
- **आवश्यक Inputs:** `"Statement" -> "Print / PDF"`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Statement" दाबा. 2. Line items तपासा. 3. "Print / PDF" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/bills/:id, GET /api/v1/bills/:id/pdf` → `bills.routes.ts` → `TENANT: monthly_bills, monthly_bill_items`
- **तात्काळ UI/Data परिणाम:** Authenticated blob PDF उघडते/डाउनलोड होते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** PDF generation error -> danger alert.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** सर्व line items ची बेरीज Net Payable शी जुळते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-BILL-004` — Cancel Unpaid Bill (Non-Destructive Reversal) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** चुकीचे तयार झालेले व अद्याप पैसे न दिलेले बिल audit इतिहास न मिटवता रद्द करून त्या कालावधीचे नवे बिल तयार करण्याची सोय देण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant (UI unguarded!) | **Permission:** `billing:manage` | **Route:** `/billing`
- **पूर्वअटी (Preconditions):** billStatus !== CANCELLED AND amountPaid <= 0.
- **आवश्यक Inputs:** `Mandatory cancellation reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Statement modal मध्ये "Cancel Bill" दाबा. 2. कारण भरून "Confirm Cancellation".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/bills/:id/cancel` → `bills.routes.ts` → `TENANT: monthly_bills, customer_advance_recoveries, ledger_entries, audit_logs`
- **तात्काळ UI/Data परिणाम:** Bill CANCELLED होते व advance recovery परत उलटली जाते.
- **पुढील (Downstream) परिणाम:** त्या कालावधीसाठी परत bill generate करता येते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** आंशिक/पूर्ण पैसे भरलेले बिल रद्द करता येत नाही.
- **पूर्ववत करता येते का (Reversibility):** Regenerate new bill.
- **स्वतंत्र पडताळणी (How to Verify):** Cancel नंतर त्याच तारखांचे नवे बिल तयार होते का ते तपासा.
- **Tester च्या सामान्य चुका:** None.

### MOD-21: Payment Register, Settlement Batches & Union Bank Payout (`/payments`)
#### `DA-PAY-001` — Payment Overview KPIs, Register & Payable Customers (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एकूण देय, दिलेले, प्रलंबित, failed व unreconciled पेमेंट्स तसेच ज्या शेतकऱ्यांना पैसे देणे बाकी आहे त्यांची अचूक यादी पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant, Manager | **Permission:** `billing:read OR payouts:maker OR payouts:approve` | **Route:** `/payments`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `Tabs: 1. Payment Overview, 2. Payable Customers`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Payment Register" उघडा. 2. Tab 1 KPIs व Tab 2 मधील "Pay Customer" यादी पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /payments/overview, /payments, /payments/payable-customers` → `payments.routes.ts` → `TENANT: customer_payouts, customer_payments, payment_batches, monthly_bills`
- **तात्काळ UI/Data परिणाम:** PostgreSQL authoritative payout आकडे दिसतात.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** 5 KPI cards आणि Union Bank Partner badge तपासा.
- **Tester च्या सामान्य चुका:** Beneficiary bank account इथून बदलता येते असे समजणे (`updateBeneficiaryBank` API unused आहे!).

#### `DA-PAY-002` — Record Single Farmer Payout (Bill Allocation & Idempotency) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एका शेतकऱ्याचे देणे रोख/बँक/UPI/चेकने देऊन विशिष्ट जुन्या बिलांवर (oldest-first auto allocation) नोंद करण्यासाठी.
- **कोण वापरू शकते:** Maker / Accountant / Owner | **Permission:** `payouts:maker / billing:manage` | **Route:** `/payments`
- **पूर्वअटी (Preconditions):** Eligible payable farmer.
- **आवश्यक Inputs:** `customerId, amount, paymentMethod, transactionReference?, notes?, billAllocationsMap, confirmImmediateIntent, idempotencyKey`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Record Single Payout" किंवा "Pay Customer" क्लिक करा. 2. Amount व bill allocation तपासा. 3. Submit.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/payments` → `payments.routes.ts` → `TENANT: customer_payouts, payment_bill_allocations, monthly_bills, ledger_entries`
- **तात्काळ UI/Data परिणाम:** Payment SUBMITTED (किंवा solo-owner confirm वर SETTLED).
- **पुढील (Downstream) परिणाम:** Approve/Settle नंतर Farmer Ledger debit, Bills paid & Cash/Bank Book outflow.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Self-approve ब्लॉक (दुसरा checker असल्यास).
- **पूर्ववत करता येते का (Reversibility):** Maker-checker reject/reverse (API).
- **स्वतंत्र पडताळणी (How to Verify):** Double-submit केल्यावर duplicate payout होत नसल्याचे तपासा.
- **Tester च्या सामान्य चुका:** Bank account mask नसलेल्या farmer ला NEFT करता येईल असे समजणे.

#### `DA-PAY-003` — Approve & Settle Single Payout (Receipt PDF) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Maker ने तयार केलेला payout Checker ने मंजूर करून खऱ्या बँक UTR ने settle करणे व पावती PDF काढण्यासाठी.
- **कोण वापरू शकते:** Checker / Owner / Admin | **Permission:** `payouts:approve` | **Route:** `/payments`
- **पूर्वअटी (Preconditions):** Status === SUBMITTED (approve) किंवा APPROVED (settle).
- **आवश्यक Inputs:** `Approve click; Settle: genuine UTR (via native browser prompt()!)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Approve" दाबा. 2. "Settle" दाबून UTR भरा. 3. "Receipt" -> PDF Voucher.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /payments/payouts/:id/approve, /confirm, GET /payments/:id/voucher.pdf` → `payments.routes.ts` → `TENANT: customer_payouts, payment_approvals, ledger_entries, monthly_bills`
- **तात्काळ UI/Data परिणाम:** Status SETTLED.
- **पुढील (Downstream) परिणाम:** Ledger balance व bill remainingPayable कमी होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** UX GAP: Settle साठी native `prompt()` वापरले आहे.
- **पूर्ववत करता येते का (Reversibility):** Immutable ledger.
- **स्वतंत्र पडताळणी (How to Verify):** Self-approval disabled असताना दुसऱ्या user ने approve करून UTR भरून पावती डाउनलोड होते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-PAY-004` — Settlement Preview, Create Batch & Approve/Reject Batch (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** अनेक शेतकऱ्यांचे पंधरवडा/मासिक पगार एकाच Union Bank NEFT/RTGS batch मध्ये एकत्र मोजून Maker-Checker ने मंजूर करण्यासाठी.
- **कोण वापरू शकते:** Maker (create), Checker (approve/reject) | **Permission:** `payouts:maker, payouts:approve` | **Route:** `/payments`
- **पूर्वअटी (Preconditions):** Date range मधील eligible farmers.
- **आवश्यक Inputs:** `centerId?, periodStart, periodEnd, excludeUnverified`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Tab 3 मध्ये "Calculate Payables Preview" दाबा. 2. Batch तयार करा. 3. Tab 4 मध्ये Inspect करून Approve किंवा Reject करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /payments/settlement-preview, /payments/batches, GET /batches/:id, POST /approve, /reject` → `payments.routes.ts` → `TENANT: payment_batches, payment_batch_items, payment_settlement_snapshots, payment_approvals`
- **तात्काळ UI/Data परिणाम:** Batch DRAFT/PENDING_APPROVAL -> APPROVED.
- **पुढील (Downstream) परिणाम:** Union Bank file export (DA-PAY-005) साठी पात्र.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Bank details नसलेले शेतकरी warnings मध्ये दिसतात.
- **पूर्ववत करता येते का (Reversibility):** Reject batch.
- **स्वतंत्र पडताळणी (How to Verify):** Batch sum आणि preview sum तंतोतंत जुळतो का ते पहा.
- **Tester च्या सामान्य चुका:** Preview करताच batch तयार होते असे समजणे.

#### `DA-PAY-005` — Union Bank File Export, Mark Submitted & UTR Reconciliation (`PARTIALLY IMPLEMENTED`)
- **काय आहे व का बनवले:** Union Bank of India CAPS/Corporate NEFT/RTGS CSV फाईल काढून, बँकेला दिल्याची नोंद व बँक statement मधील UTR जुळवून (reconcile) घेण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant | **Permission:** `payouts:approve / billing:manage` | **Route:** `/payments`
- **पूर्वअटी (Preconditions):** Approved batch.
- **आवश्यक Inputs:** `Batch selection, reconciliation statement text`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Tab 5 मधून Union Bank file generate व download करा. 2. Tab 6 मध्ये "Mark Submitted" करा व bank response text पेस्ट करून reconcile करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /payments/batches/:id/submit-union-bank, /mark-submitted, /reconcile-union-bank` → `payments.routes.ts, BankFileService.ts, UnionBankFileSerializer.ts` → `TENANT: bank_submissions, payment_reconciliation_records, payment_batches, payment_batch_items, customer_payouts`
- **तात्काळ UI/Data परिणाम:** FILE_READY / FILE_EXPORTED (SHA-256 hash सह) -> SUBMITTED -> RECONCILED/SETTLED.
- **पुढील (Downstream) परिणाम:** प्रत्यक्ष Union Bank Live API integration (automated SFTP/API payout) उपलब्ध नसून file export + manual statement paste आधारित आहे.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Duplicate reference -> reconciliation mismatch flagged.
- **पूर्ववत करता येते का (Reversibility):** Audited reconciliation.
- **स्वतंत्र पडताळणी (How to Verify):** Downloaded file hash आणि idempotent replay तपासा.
- **Tester च्या सामान्य चुका:** बटण दाबल्यावर थेट बँकेतून शेतकऱ्यांच्या खात्यात पैसे ट्रान्सफर होतात असे समजणे (ते CSV/file upload आधारित आहे!).

#### `DA-PAY-006` — Beneficiary Bank Edit, History & Item Status Inquiry (No UI) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** शेतकऱ्याचे बँक खाते सुरक्षितपणे अद्ययावत करण्यासाठी व audit इतिहास पाहण्यासाठी backend APIs आहेत पण UI जोडलेला नाही.
- **कोण वापरू शकते:** Owner / Accountant | **Permission:** `billing:manage / payouts:approve` | **Route:** `N/A (No UI)`
- **पूर्वअटी (Preconditions):** N/A
- **आवश्यक Inputs:** `N/A`
- **पायरी-दर-पायरी वापर (Steps & Button):** UI screen नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `PUT /payments/beneficiaries/:id, GET /history, GET /payments/items/:id/status-inquiry, POST /review, GET /export` → `payments.routes.ts` → `TENANT: customers (bank_account_number encrypted), beneficiary_audit_logs`
- **तात्काळ UI/Data परिणाम:** N/A
- **पुढील (Downstream) परिणाम:** N/A
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A
- **पूर्ववत करता येते का (Reversibility):** N/A
- **स्वतंत्र पडताळणी (How to Verify):** Check `api/index.ts:2632-2695`.
- **Tester च्या सामान्य चुका:** PaymentRegister मधून bank account बदलता येते असे समजणे.

### MOD-22: Cash & Bank Book (`/cash-bank-book`)
#### `DA-CASHBOOK-001` — View Consolidated Cash & Bank Book + KPIs (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सर्व दूध विक्री, टँकर settlement, पशुखाद्य, उचल, खर्च व पेमेंट्स यांमधील एकूण रोख (Cash) व बँक (Bank/UPI) शिल्लक एकाच ठिकाणी पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant | **Permission:** `accounts:cashbook_read OR reports:dairy_read OR billing:read` | **Route:** `/cash-bank-book`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `fromDate, toDate`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Cash & Bank Book" उघडा. 2. Date range निवडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/reports/cash-bank-book?fromDate=&toDate=` → `reports.routes.ts` → `TENANT: dairy_cash_bank_entries, retail_milk_sales, bulk_dispatch_settlements, feed_cash_bank_ledger, customer_advances, customer_payouts, dairy_operating_expenses`
- **तात्काळ UI/Data परिणाम:** 4 KPI cards व unified inflows/outflows table दिसते.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty range.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Retail cash sale केल्यावर Cash inflow वाढतो का ते पहा.
- **Tester च्या सामान्य चुका:** Feed Cash Ledger आणि हा Cash Book पूर्णपणे एकच आहेत असे समजणे (Feed ला वेगळा tab पण आहे).

#### `DA-CASHBOOK-002` — Add Manual Treasury Cash/Bank Entry (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Opening cash float, बँक deposit किंवा इतर treasury व्यवहार नोंदवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant | **Permission:** `accounts:cashbook_manage OR billing:manage` | **Route:** `/cash-bank-book`
- **पूर्वअटी (Preconditions):** accounts:cashbook_manage किंवा billing:manage.
- **आवश्यक Inputs:** `direction (INFLOW/OUTFLOW), channel (CASH/BANK_TRANSFER/UPI/CHEQUE), amount (>0), counterparty?, ref?, description`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Manual Cash/Bank Entry" दाबा. 2. तपशील भरा. 3. "Save Entry".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/reports/cash-bank-book` → `reports.routes.ts` → `TENANT: dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** Net Cash/Bank KPIs अद्ययावत होतात.
- **पुढील (Downstream) परिणाम:** Reports व P&L.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Permission नसल्यास button लपलेले + backend 403.
- **पूर्ववत करता येते का (Reversibility):** विरुद्ध manual entry टाकावी लागते.
- **स्वतंत्र पडताळणी (How to Verify):** Entry नंतर table मध्ये नवीन ओळ येते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-CASHBOOK-003` — Export Cash & Bank Book (PDF / Excel / CSV / A4 Print) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** लेखापरीक्षणासाठी व संचालक मंडळासाठी localized PDF/Excel/CSV आणि A4 print काढण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant | **Permission:** `accounts:cashbook_read / reports:dairy_read` | **Route:** `/cash-bank-book`
- **पूर्वअटी (Preconditions):** Online.
- **आवश्यक Inputs:** `PDF, Excel, CSV, Print A4 buttons`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Date range निवडा. 2. हवे ते export बटन दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/reports/cash-bank-book?format=pdf|xlsx|csv&locale=...` → `reports.routes.ts` → `TENANT: dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** File download किंवा browser print.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Server export error.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** मराठी (`mr`) भाषेत PDF शीर्षक येते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

### MOD-23: Feed & Stock Inventory (incl. /feed/sales alias) (`/feed/inventory, /feed/sales`)
#### `DA-FEED-001` — View Feed Catalog, Stock, Purchases, Suppliers, Sales, Dues, Cash Ledger, Returns & Movements (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** पशुखाद्य व्यवसायाचा संपूर्ण lifecycle (खरेदी, पुरवठादार उधारी, शेतकरी विक्री, दूध लेजर कपात, रोख परतफेड, returns व stock valuation) पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Inventory Manager, Accountant, Operator | **Permission:** `feed:manage OR feed:sale OR feed:read` | **Route:** `/feed/inventory, /feed/sales`
- **पूर्वअटी (Preconditions):** Authorized permission. IndexedDB cache (`dairyIndexedDb`) tenant-scoped.
- **आवश्यक Inputs:** `8 tabs: products, purchases, suppliers, sales, repayments, cashLedger, returns, movements + Sync + Export CSV`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Feed & Stock Inventory" उघडा. 2. 8 tabs फिरून आकडे पहा. 3. "Sync" ने refresh आणि "Export CSV" ने डाउनलोड.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /feed/products, /categories, /movements, /sales, /suppliers, /purchases, /returns, /customer-outstanding, /cash-ledger, /financial-summary` → `feed.routes.ts, FeedAccountingService.ts` → `TENANT: feed_products, feed_categories, center_product_inventory, stock_movements, feed_sales, feed_suppliers, feed_purchases, feed_returns, feed_customer_repayments, feed_cash_bank_ledger`
- **तात्काळ UI/Data परिणाम:** Tenant-scoped डेटा व financial KPIs दिसतात.
- **पुढील (Downstream) परिणाम:** Cattle Feed पूर्णपणे Dairy Store Products (`/dairy-store/products`) पासून वेगळे आहे!
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Offline असताना stale cached feed दिसू शकते पण write बंद.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Feed आणि Dairy Store वेगळ्या tables वापरतात हे तपासा.
- **Tester च्या सामान्य चुका:** `/feed/sales` हा वेगळा screen आहे असे समजणे (तो तोच `FeedInventory` render करतो — आणि default tab सुद्धा `products` उघडतो!).

#### `DA-FEED-002` — Add Feed Product & Opening Stock / Restock (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** नवीन पशुखाद्य (उदा. सरकी पेंड, सुग्रास) नोंदवून विक्री दर, खरेदी दर, किमान stock alert व restock करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Inventory Manager, Center Manager | **Permission:** `feed:manage` | **Route:** `/feed/inventory`
- **पूर्वअटी (Preconditions):** feed:manage.
- **आवश्यक Inputs:** `Product: name, sku, category, unit, packSize, purchaseRate, sellingRate, tax, HSN, minStockAlertLevel; Restock: quantity, cost, notes`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Add Feed Product" दाबा व save करा. 2. Row वरून "Restock" modal वापरून stock वाढवा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /feed/products, POST /feed/stock` → `feed.routes.ts` → `TENANT: feed_products, center_product_inventory, stock_movements`
- **तात्काळ UI/Data परिणाम:** IndexedDB व PostgreSQL मध्ये product/stock अद्ययावत होते.
- **पुढील (Downstream) परिणाम:** Low stock असल्यास `PlatformSchedulerCoordinator` sweep मध्ये alert मोजला जातो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Duplicate SKU -> error.
- **पूर्ववत करता येते का (Reversibility):** Edit/Adjustment UI नाही (`feed.updateProduct` व `feed.recordAdjustment` API unused आहेत!).
- **स्वतंत्र पडताळणी (How to Verify):** Restock नंतर Movements tab मध्ये नवीन stock IN ओळ येते का ते पहा.
- **Tester च्या सामान्य चुका:** येथे product edit करता येते असे समजणे (UI मध्ये Edit Product button नाही!).

#### `DA-FEED-003` — Record Customer Feed Sale (Ledger Debit / Cash / Online) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्याला पशुखाद्य रोख, ऑनलाईन किंवा त्याच्या दुधाच्या बिलातून कपातीसाठी (LEDGER_DEBIT) विकण्यासाठी.
- **कोण वापरू शकते:** Operator, Supervisor, Manager, Inventory Manager, Admin, Owner | **Permission:** `feed:sale / feed:manage` | **Route:** `/feed/inventory`
- **पूर्वअटी (Preconditions):** Active farmer + पुरेसा stock.
- **आवश्यक Inputs:** `customerId, productId, quantity, paymentMode (LEDGER_DEBIT/CASH/ONLINE), reference, notes`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Record Customer Sale" दाबा. 2. Farmer, Product, Qty व Mode निवडा. 3. "Confirm Sale".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/feed/sales` → `feed.routes.ts, FeedAccountingService.ts` → `TENANT: feed_sales, feed_sale_items, stock_movements, ledger_entries (LEDGER_DEBIT), feed_cash_bank_ledger (CASH/ONLINE)`
- **तात्काळ UI/Data परिणाम:** Stock आपोआप कमी होतो; IndexedDB atomically update होते.
- **पुढील (Downstream) परिणाम:** LEDGER_DEBIT असल्यास Farmer Ledger debit + पुढच्या Milk Bill मध्ये feed deduction; CASH/ONLINE असल्यास Feed Cash Ledger inflow.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अपुरा stock -> error.
- **पूर्ववत करता येते का (Reversibility):** Process Return (DA-FEED-006).
- **स्वतंत्र पडताळणी (How to Verify):** LEDGER_DEBIT विक्रीनंतर Customer Detail Tab 6 आणि Customer Ledger तपासा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-FEED-004` — Suppliers & Procurement Purchase Invoices + Pay Supplier (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** पशुखाद्य पुरवठादाराकडून आलेल्या खरेदी बिलांची, उधारीची (payables), Weighted Avg Cost (WAC) आणि पुरवठादाराच्या पेमेंटची नोंद ठेवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Inventory Manager, Accountant | **Permission:** `feed:manage` | **Route:** `/feed/inventory`
- **पूर्वअटी (Preconditions):** feed:manage.
- **आवश्यक Inputs:** `Supplier: name, phone, GST/address; Purchase: supplierId, items, qty, unitCost, paidAmount, mode; Payment: amount, mode, ref`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Suppliers tab -> Add Feed Supplier. 2. Purchases tab -> Record Supplier Purchase. 3. Pay Supplier.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /feed/suppliers, /feed/purchases, /feed/supplier-payments` → `feed.routes.ts` → `TENANT: feed_suppliers, feed_purchases, feed_purchase_items, feed_supplier_payments, stock_movements, feed_cash_bank_ledger`
- **तात्काळ UI/Data परिणाम:** Stock वाढतो, WAC अद्ययावत होतो, payables track होतात.
- **पुढील (Downstream) परिणाम:** COGS, Gross Profit, P&L आणि Cash/Bank Book.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Overpayment -> error.
- **पूर्ववत करता येते का (Reversibility):** Audited entries.
- **स्वतंत्र पडताळणी (How to Verify):** Purchase नंतर stock व payable दोन्ही बरोबर बदलतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-FEED-005` — Direct Customer Feed Repayment & Treasury Entry (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्याने पशुखाद्याचे पैसे बिलाशिवाय थेट रोख/UPI ने दिले तर जमा करण्यासाठी व feed store चे स्वतंत्र float/expense नोंदवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `feed:sale / feed:manage` | **Route:** `/feed/inventory`
- **पूर्वअटी (Preconditions):** Customer dues किंवा treasury entry.
- **आवश्यक Inputs:** `Repayment: customerId, amount, mode, ref; CashEntry: direction, channel, amount, reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Repayments tab -> Record Repayment. 2. Cash Ledger tab -> Add Float / Expense.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /feed/repayments, POST /feed/cash-ledger/entry` → `feed.routes.ts` → `TENANT: feed_customer_repayments, ledger_entries, feed_cash_bank_ledger`
- **तात्काळ UI/Data परिणाम:** Customer outstanding कमी होते; Feed cash book अद्ययावत.
- **पुढील (Downstream) परिणाम:** Customer Detail Tab 6 व Ledger.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Validation errors.
- **पूर्ववत करता येते का (Reversibility):** Audited ledger.
- **स्वतंत्र पडताळणी (How to Verify):** Repayment नंतर customer outstanding कमी झाला का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-FEED-006` — Process Customer Feed Return (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** पशुखाद्य परत आल्यास condition (SALEABLE/DAMAGED) नुसार stock मध्ये परत घेण्यासाठी किंवा write-off करून पैसे परत/credit करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Inventory Manager, Manager | **Permission:** `feed:manage` | **Route:** `/feed/inventory`
- **पूर्वअटी (Preconditions):** Completed sale with returnableQuantity > 0.
- **आवश्यक Inputs:** `quantity, condition (SALEABLE/DAMAGED), reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sales tab मधून sale वर Return दाबा. 2. तपशील भरून "Confirm Return".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/feed/sales/:id/return` → `feed.routes.ts` → `TENANT: feed_returns, feed_sales, stock_movements, ledger_entries`
- **तात्काळ UI/Data परिणाम:** Return नोंद; SALEABLE असल्यास stock परत वाढतो.
- **पुढील (Downstream) परिणाम:** Ledger credit किंवा cash refund.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Return qty > sold qty -> error.
- **पूर्ववत करता येते का (Reversibility):** Immutable audit.
- **स्वतंत्र पडताळणी (How to Verify):** DAMAGED return मुळे saleable stock वाढत नसल्याची खात्री करा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-FEED-007` — Feed Category Create, Product Edit, Manual Stock Adjust & Reconciliation (No UI) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** Feed category तयार करणे, product edit करणे, नुकसान/audit adjustment करणे व reconciliation पाहण्यासाठी APIs आहेत पण UI नाही.
- **कोण वापरू शकते:** Inventory Manager / Admin | **Permission:** `feed:manage` | **Route:** `N/A (No UI)`
- **पूर्वअटी (Preconditions):** N/A
- **आवश्यक Inputs:** `N/A`
- **पायरी-दर-पायरी वापर (Steps & Button):** UI नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /feed/categories, PATCH /feed/products/:id, GET /feed/supplier-payments, POST /feed/adjustments, GET /feed/reconciliation` → `feed.routes.ts` → `TENANT: feed_categories, feed_products, inventory_adjustments`
- **तात्काळ UI/Data परिणाम:** N/A
- **पुढील (Downstream) परिणाम:** N/A
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A
- **पूर्ववत करता येते का (Reversibility):** N/A
- **स्वतंत्र पडताळणी (How to Verify):** Check unused methods in `api/index.ts`.
- **Tester च्या सामान्य चुका:** None.

### MOD-24: Dairy Store Products (hasOwnShop Gated) (`/dairy-store/products`)
#### `DA-STORE-001` — Read-Only Fresh Dairy Milk Offerings Strip (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** `hasOwnShop` ON किंवा OFF काहीही असो, ताजे Cow/Buffalo (व Mixed) दूध नेहमी Dairy चेच उत्पादन राहील व त्याचा दर/stock approved sources मधूनच येईल हे स्पष्ट दाखवण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_store:read/manage OR sales:read/retail/milk_debit` | **Route:** `/dairy-store/products`
- **पूर्वअटी (Preconditions):** Active Dairy session (works for BOTH hasOwnShop=true and hasOwnShop=false!).
- **आवश्यक Inputs:** `None`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. `/dairy-store/products` उघडा. 2. वरच्या Read-Only Projection strip मध्ये Cow/Buffalo दर व stock पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-store/milk-offerings` → `dairy-store.routes.ts:215, DairyStoreService.ts:226` → `TENANT: dairy_sales_rate_configs, milk_tanks`
- **तात्काळ UI/Data परिणाम:** Read-only milk cards दिसतात.
- **पुढील (Downstream) परिणाम:** Buyer App ला `DAIRY_MILK` म्हणून हेच दिसते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** दर सेट नसल्यास "Rate not configured".
- **पूर्ववत करता येते का (Reversibility):** बदल `/profile?tab=SALES_RATES` व `/milk-sales` मधूनच.
- **स्वतंत्र पडताळणी (How to Verify):** `hasOwnShop=false` असतानाही direct URL वर ही strip दिसते का व खाली warning alert येतो का ते पहा.
- **Tester च्या सामान्य चुका:** ह्या दुधाचे दर इथून बदलता येतील असे समजणे.

#### `DA-STORE-002` — List, Search & Filter Dairy Store Products + KPIs (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** तूप, पनीर, दही, लोणी इत्यादी Dairy च्या स्वतःच्या अतिरिक्त उत्पादनांची यादी व stock स्थिती पाहण्यासाठी (`hasOwnShop=true` असेल तरच).
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_store:read/manage + hasOwnShop=true + ACTIVE dairy` | **Route:** `/dairy-store/products`
- **पूर्वअटी (Preconditions):** hasOwnShop === true AND dairyStatus === ACTIVE.
- **आवश्यक Inputs:** `search, categoryFilter, availabilityFilter`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Dairy Store Products" उघडा. 2. Search/Filter वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /dairy-store/access, GET /dairy-store/products` → `dairy-store.routes.ts:193, 261` → `CENTRAL: organizations.has_own_shop; TENANT: dairy_store_products, dairy_store_categories`
- **तात्काळ UI/Data परिणाम:** 4 KPI cards व product table दिसते.
- **पुढील (Downstream) परिणाम:** Buyer App मध्ये `DAIRY_STORE` विभागात दिसतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** hasOwnShop=false -> warning alert व API 403 DAIRY_SHOP_NOT_ENABLED.
- **पूर्ववत करता येते का (Reversibility):** Reset filters.
- **स्वतंत्र पडताळणी (How to Verify):** Feed आणि Milk Tank पासून पूर्णपणे स्वतंत्र डेटा असल्याचे तपासा.
- **Tester च्या सामान्य चुका:** Cattle Feed येथे दिसेल असे समजणे.

#### `DA-STORE-003` — Create / Edit Dairy Store Product (+ Image) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy च्या स्वतःच्या दुकानातील अतिरिक्त उत्पादने (ownership `DAIRY_STORE` locked) तयार व संपादित करण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_store:manage + hasOwnShop=true` | **Route:** `/dairy-store/products`
- **पूर्वअटी (Preconditions):** hasOwnShop=true, dairy_store:manage.
- **आवश्यक Inputs:** `name, sku (immutable after create), categoryId, unit, sellingPrice, packSize, openingStock, lowStockThreshold, availabilityStatus, description, image (JPEG/PNG/WEBP <=5MB)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Add Product" किंवा Edit दाबा. 2. तपशील व image भरा. 3. "Create Product" / "Save Changes".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /dairy-store/products, PATCH /dairy-store/products/:id, POST /image` → `dairy-store.routes.ts:286, 320, 419` → `TENANT: dairy_store_products, dairy_store_stock_movements`
- **तात्काळ UI/Data परिणाम:** Optimistic version सह product सेव्ह व OPENING_STOCK movement नोंद होते.
- **पुढील (Downstream) परिणाम:** Customer App मधील Buyer Catalog मध्ये लगेच दिसू लागते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Client ने forged `hasOwnShop`/`ownershipType`/`sellerType`/`centralInventoryId` पाठवले तर 403.
- **पूर्ववत करता येते का (Reversibility):** Edit किंवा Deactivate (DA-STORE-006).
- **स्वतंत्र पडताळणी (How to Verify):** Duplicate SKU व negative price/stock नाकारले जातात का ते पहा.
- **Tester च्या सामान्य चुका:** Central Store उत्पादने इथून edit करता येतील अशी समजूत.

#### `DA-STORE-004` — Update Product Selling Price (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** दूध दरांना धक्का न लावता फक्त त्या shop product ची विक्री किंमत optimistic locking ने बदलण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_store:manage + hasOwnShop=true` | **Route:** `/dairy-store/products`
- **पूर्वअटी (Preconditions):** Product अस्तित्वात असावा.
- **आवश्यक Inputs:** `sellingPrice (>=0), expectedVersion`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. ₹ icon क्लिक करा. 2. नवी किंमत भरा. 3. "Update Price".
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /dairy-store/products/:id/price` → `dairy-store.routes.ts:339` → `TENANT: dairy_store_products`
- **तात्काळ UI/Data परिणाम:** Version +1 होऊन नवी किंमत सेव्ह होते.
- **पुढील (Downstream) परिणाम:** Buyer catalog आणि cart refresh मध्ये नवी किंमत दिसते (आधीच्या orders वर परिणाम नाही).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Concurrent update असल्यास 409 CONCURRENT_UPDATE_CONFLICT.
- **पूर्ववत करता येते का (Reversibility):** पुन्हा किंमत बदलता येते.
- **स्वतंत्र पडताळणी (How to Verify):** जुन्या milk procurement/sales दरांवर कोणताही परिणाम होत नाही हे तपासा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-STORE-005` — Atomic Stock Adjustment & Movement History (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Negative stock व concurrent overwrite रोखून append-only stock movement ledger जपत साठा कमी-जास्त करण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_store:manage (adjust), read (history)` | **Route:** `/dairy-store/products`
- **पूर्वअटी (Preconditions):** Product अस्तित्वात असावा.
- **आवश्यक Inputs:** `mode (DELTA_ADD/DELTA_SUB/SET), quantity (>=0), expectedVersion, reason`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Package icon दाबा -> mode व qty भरा -> Apply. 2. History icon ने ledger पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /dairy-store/products/:id/stock, GET /movements` → `dairy-store.routes.ts:359, 440` → `TENANT: dairy_store_products, dairy_store_stock_movements`
- **तात्काळ UI/Data परिणाम:** Stock बदलतो; 0 झाल्यास auto OUT_OF_STOCK, >0 झाल्यावर auto AVAILABLE.
- **पुढील (Downstream) परिणाम:** Buyer ordering stock reservation या stock वर चालते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Negative stock -> 400; stale version -> 409.
- **पूर्ववत करता येते का (Reversibility):** उलट DELTA देऊन समायोजन.
- **स्वतंत्र पडताळणी (How to Verify):** Stock 0 होताच availability OUT_OF_STOCK होते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-STORE-006` — Change Availability, Activate/Deactivate & Standalone Image Upload (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** उत्पादन delete न करता सुरक्षितपणे hide/archive करण्यासाठी व signed URL ने सुरक्षित फोटो upload करण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_store:manage` | **Route:** `/dairy-store/products`
- **पूर्वअटी (Preconditions):** Product अस्तित्वात असावा.
- **आवश्यक Inputs:** `availabilityStatus dropdown, Activate/Deactivate toggle, Image file (JPEG/PNG/WEBP <=5MB)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Availability बदला किंवा Activate/Deactivate दाबा किंवा Image modal ने फोटो upload करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /availability, PATCH /status, POST /image` → `dairy-store.routes.ts:381, 400, 419` → `TENANT: dairy_store_products; Disk/Object Storage: ProductImageStorage`
- **तात्काळ UI/Data परिणाम:** Buyer catalog मधून लपते/दिसते; image साठी HMAC-signed URL तयार होतो.
- **पुढील (Downstream) परिणाम:** Customer App मध्ये फक्त active + visible उत्पादने दिसतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** 5MB पेक्षा मोठा किंवा चुकीचा mime type -> rejected.
- **पूर्ववत करता येते का (Reversibility):** Reactivate / Change availability.
- **स्वतंत्र पडताळणी (How to Verify):** Signed image URL मध्ये Bearer न देताही <img> लोड होते का व tampered token 403 देते का ते पहा.
- **Tester च्या सामान्य चुका:** Base64 थेट DB मध्ये सेव्ह होतो अशी समजूत (फक्त storage key + SHA-256 metadata DB मध्ये आहे!).

#### `DA-STORE-007` — Custom Dairy Store Category Creation (No UI) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** Default categories व्यतिरिक्त Dairy स्वतःची custom shop category तयार करू शकण्याची सुविधा.
- **कोण वापरू शकते:** Dairy Admin | **Permission:** `dairy_store:manage` | **Route:** `N/A (No UI)`
- **पूर्वअटी (Preconditions):** hasOwnShop=true.
- **आवश्यक Inputs:** `name, description, sortOrder`
- **पायरी-दर-पायरी वापर (Steps & Button):** UI मध्ये "Add Category" button/modal नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /api/v1/dairy-store/categories` → `dairy-store.routes.ts:229, 242` → `TENANT: dairy_store_categories`
- **तात्काळ UI/Data परिणाम:** N/A
- **पुढील (Downstream) परिणाम:** N/A
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A
- **पूर्ववत करता येते का (Reversibility):** N/A
- **स्वतंत्र पडताळणी (How to Verify):** DairyStoreProducts.tsx मध्ये फक्त filter/select आहेत, create नाही.
- **Tester च्या सामान्य चुका:** None.

### MOD-25: Buyer Orders & Delivery Policy (`/dairy-store/orders`)
#### `DA-ORDER-001` — List & Filter Dairy Buyer Orders (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** या Dairy कडे आलेल्या Fresh Milk व Dairy Store ऑर्डर्स (Central Store ऑर्डर्सशिवाय) पाहण्यासाठी व status नुसार filter करण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_orders:read OR dairy_orders:manage` | **Route:** `/dairy-store/orders`
- **पूर्वअटी (Preconditions):** dairy_orders:read/manage (works even if hasOwnShop=false!).
- **आवश्यक Inputs:** `statusFilter (ALL/PLACED/ACCEPTED/PREPARING/READY_FOR_DISPATCH/OUT_FOR_DELIVERY/DELIVERED/CANCELLED/REJECTED)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Sidebar मधून "Buyer Orders & Delivery" उघडा. 2. Status dropdown वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/dairy-store/orders?status=` → `dairy-orders.routes.ts:127` → `CENTRAL: buyer_seller_orders, buyer_order_items`
- **तात्काळ UI/Data परिणाम:** फक्त या Dairy च्याच orders दिसतात.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** CROSS_TENANT_FORBIDDEN (403) if forged org.
- **पूर्ववत करता येते का (Reversibility):** Reset filter.
- **स्वतंत्र पडताळणी (How to Verify):** Central Store (`DFARM_STORE`) orders इथे दिसत नाहीत याची खात्री करा.
- **Tester च्या सामान्य चुका:** `hasOwnShop=false` असेल तर Buyer Orders बंद असतील अशी समजूत (ताजे दूध orders साठी हे चालू राहते!).

#### `DA-ORDER-002` — Order Detail, Items & Status Timeline Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** ऑर्डरचा पत्ता, items (`DAIRY_MILK` / `DAIRY_STORE`), आणि संपूर्ण status history पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_orders:read/manage` | **Route:** `/dairy-store/orders`
- **पूर्वअटी (Preconditions):** Order उपलब्ध.
- **आवश्यक Inputs:** `"View" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "View" क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `Uses loaded order detail` → `dairy-orders.routes.ts:143` → `CENTRAL: buyer_seller_orders, buyer_order_items, buyer_order_status_history`
- **तात्काळ UI/Data परिणाम:** Timeline modal उघडते.
- **पुढील (Downstream) परिणाम:** COD व Cancel actions.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** None.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** Items मध्ये sourceType स्पष्ट दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-ORDER-003` — Order Fulfilment Transitions (Accept → Prepare → Ready → Out → Deliver / Reject / Cancel) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Order lifecycle सुरक्षित state machine नुसार पुढे नेण्यासाठी आणि stock reservation commit/release करण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_orders:manage` | **Route:** `/dairy-store/orders`
- **पूर्वअटी (Preconditions):** dairy_orders:manage.
- **आवश्यक Inputs:** `Action click; Reject/Cancel साठी required reason (>=3 chars). NOTE: `assigneeName` state आहे पण UI input नाही (dead state!).`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row किंवा modal मधून पुढची status action क्लिक करा. 2. Reject/Cancel असल्यास कारण भरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/dairy-store/orders/:orderId/status` → `dairy-orders.routes.ts:159, BuyerOrderService.ts` → `CENTRAL: buyer_seller_orders, buyer_order_status_history, buyer_inventory_reservations, buyer_notification_outbox`
- **तात्काळ UI/Data परिणाम:** Order status बदलतो व timeline मध्ये actor/reason नोंद होते.
- **पुढील (Downstream) परिणाम:** Buyer ला notification outbox मधून सूचना; Reject/Cancel झाल्यावर reserved stock release.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Invalid transition -> backend error.
- **पूर्ववत करता येते का (Reversibility):** Terminal states (DELIVERED/CANCELLED/REJECTED) बदलता येत नाहीत.
- **स्वतंत्र पडताळणी (How to Verify):** PLACED -> ACCEPTED -> PREPARING -> READY_FOR_DISPATCH -> OUT_FOR_DELIVERY -> DELIVERED प्रवाह तपासा.
- **Tester च्या सामान्य चुका:** Delivery boy चे नाव भरण्यासाठी field दिसेल अशी समजूत (`assigneeName` UI मध्ये rendered नाही).

#### `DA-ORDER-004` — Confirm Cash-on-Delivery (COD) Collected (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** COD ऑर्डरची रक्कम प्रत्यक्षात हातात आल्याची खात्री नोंदवून payment status `COD_COLLECTED` करण्यासाठी.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_orders:manage` | **Route:** `/dairy-store/orders`
- **पूर्वअटी (Preconditions):** paymentMethod === COD AND paymentStatus !== COD_COLLECTED.
- **आवश्यक Inputs:** `"Confirm COD Collected" button (inside detail modal)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Detail modal उघडा. 2. "Confirm COD Collected" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/dairy-store/orders/:orderId/cod-collected` → `dairy-orders.routes.ts:183` → `CENTRAL: buyer_seller_orders (cod_collected_at, cod_collected_by, payment_status)`
- **तात्काळ UI/Data परिणाम:** paymentStatus `COD_COLLECTED` होते.
- **पुढील (Downstream) परिणाम:** Cash reconciliation साठी पुरावा.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Online order -> inapplicable.
- **पूर्ववत करता येते का (Reversibility):** Immutable.
- **स्वतंत्र पडताळणी (How to Verify):** Collect केल्यावर badge हिरवा होते का ते पहा.
- **Tester च्या सामान्य चुका:** हे Dairy Cash & Bank Book मध्ये आपोआप entry टाकते असे समजणे — तपासून पहा (control-plane `buyer_seller_orders` vs tenant `dairy_cash_bank_entries`!).

#### `DA-ORDER-005` — Configure PIN-Based Delivery Coverage & Payment Policy (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कोणत्या 6-digit PIN codes वर delivery द्यायची, COD/Online/Subscriptions चालू ठेवायचे का, delivery charge व tax % ठरवण्यासाठी (Dairy discovery radius पेक्षा वेगळे; default fail-closed = FALSE!).
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_orders:manage` | **Route:** `/dairy-store/orders`
- **पूर्वअटी (Preconditions):** dairy_orders:manage.
- **आवश्यक Inputs:** `deliveryEnabled, serviceablePinCodes (CSV), codEnabled, onlinePaymentEnabled, subscriptionsEnabled, deliveryCharge, taxRatePercent`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Delivery Coverage Policy" दाबा. 2. PINs व toggles सेट करा. 3. "Save Policy".
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/PUT /api/v1/dairy-store/delivery-policy` → `dairy-orders.routes.ts:89, 104` → `CENTRAL: buyer_seller_delivery_policies`
- **तात्काळ UI/Data परिणाम:** Coverage banner अद्ययावत होते.
- **पुढील (Downstream) परिणाम:** Customer App checkout वर फक्त या PIN codes साठीच ही Dairy deliverable म्हणून दिसते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अवैध PIN किंवा charge < 0 -> backend error.
- **पूर्ववत करता येते का (Reversibility):** deliveryEnabled बंद करून थांबवता येते.
- **स्वतंत्र पडताळणी (How to Verify):** न नोंदवलेल्या PIN code वर buyer checkout block होते का ते पहा.
- **Tester च्या सामान्य चुका:** Delivery slots (`slots` JSON) व `freeDeliveryMinOrder` UI मध्ये नाहीत (backend मध्ये आहेत — partial policy form!).

#### `DA-ORDER-006` — Initiate Order Refund & View Order Notifications (No UI) (`BACKEND ONLY`)
- **काय आहे व का बनवले:** Online paid ऑर्डर रद्द झाल्यावर refund सुरू करण्यासाठी व ऑर्डर notification inbox पाहण्यासाठी API आहे पण UI नाही.
- **कोण वापरू शकते:** Owner, Dairy Admin | **Permission:** `dairy_orders:manage / read` | **Route:** `N/A (No UI)`
- **पूर्वअटी (Preconditions):** N/A
- **आवश्यक Inputs:** `N/A`
- **पायरी-दर-पायरी वापर (Steps & Button):** UI नाही.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /dairy-store/orders/:orderId/refund, GET /dairy-store/notifications` → `dairy-orders.routes.ts:202, 224` → `CENTRAL: buyer_refunds, buyer_notification_outbox`
- **तात्काळ UI/Data परिणाम:** N/A
- **पुढील (Downstream) परिणाम:** N/A
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** N/A
- **पूर्ववत करता येते का (Reversibility):** N/A
- **स्वतंत्र पडताळणी (How to Verify):** Check `dairy-orders.routes.ts:202, 224`.
- **Tester च्या सामान्य चुका:** None.

### MOD-26: Devices, Station Monitoring & EKOMILK Calibration Panel (`/devices`)
#### `DA-DEV-001` — Live Station Telemetry, KPI Cards & Filters (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** सर्व Collection Kiosks आणि ESP32 BLE bridges चे Online (<3m), Degraded, Offline (>15m), Blocked व Pending Sync queue live पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Operator | **Permission:** `devices:read OR devices:manage OR collections:intake` | **Route:** `/devices`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `centerId dropdown, statusFilter tabs (ALL/ONLINE/DEGRADED/OFFLINE/BLOCKED), Refresh`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Devices & Hardware" उघडा. 2. KPI cards वर क्लिक करून filter करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /dairy-admin/stations, SSE /dairy-admin/events` → `dairy-admin.routes.ts:1041` → `TENANT: devices, device_sync_state`
- **तात्काळ UI/Data परिणाम:** Live SSE किंवा 15s polling द्वारे यादी दिसते.
- **पुढील (Downstream) परिणाम:** Header offline count याच्याशी निगडीत.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Heartbeat वेळ आणि relative timestamp अचूक दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** Super Admin चे AMC/Hardware Inventory इथे दिसेल अशी समजूत (ते Super Admin मध्ये आहे).

#### `DA-DEV-002` — Register / Re-authorize Station or ESP32 BLE Bridge (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** नवीन Collection Kiosk साठी one-time cryptographic token जारी करण्यासाठी किंवा ESP32 BLE Bridge (`DFARM-ESP32-*`) ला केंद्राशी authorize करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager (devices:manage) | **Permission:** `Backend: devices:manage (UI button unguarded!)` | **Route:** `/devices`
- **पूर्वअटी (Preconditions):** किमान 1 active center.
- **आवश्यक Inputs:** `deviceIdentifier (3–100 chars), centerId, deviceType (COUNTER_TERMINAL/REGISTRATION_TABLET/MOBILE_COLLECTOR), appVersion?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Register Device / ESP32" किंवा row वरील "Re-authorize" क्लिक करा. 2. तपशील भरा. 3. Submit. 4. One-time token copy करा (पुन्हा दिसत नाही!).
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/devices/register` → `devices.routes.ts` → `TENANT: devices, audit_logs`
- **तात्काळ UI/Data परिणाम:** Device नोंद होते व hashed token DB मध्ये जतन होते.
- **पुढील (Downstream) परिणाम:** Collection App ला station commissioning साठी आणि ESP32 BLE readings स्वीकारण्यासाठी अनिवार्य.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Operator ने submit केल्यास backend 403.
- **पूर्ववत करता येते का (Reversibility):** Block किंवा Re-authorize करून token बदलता येते.
- **स्वतंत्र पडताळणी (How to Verify):** Token फक्त एकदाच (password input + copy) दिसतो का ते पहा.
- **Tester च्या सामान्य चुका:** ESP32 firmware मध्ये token paste करावा लागेल असे समजणे (नाही!).

#### `DA-DEV-003` — Block / Unblock Collection Station (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** चोरी झालेला किंवा संशयास्पद kiosk त्वरित block करून त्यावरून दूध संकलन/sync थांबवण्यासाठी किंवा पुन्हा सुरू करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager | **Permission:** `Backend hardcoded roles: PRIMARY_DAIRY_ADMIN, DAIRY_ADMIN, SUPER_ADMIN, DAIRY_OWNER, CENTER_MANAGER (NOT permission-key checked!)` | **Route:** `/devices`
- **पूर्वअटी (Preconditions):** Station नोंदलेले असावे.
- **आवश्यक Inputs:** `Block: optional reason via ConfirmationModal; Unblock: confirm`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Block" किंवा "Unblock" दाबा. 2. Confirm करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /dairy-admin/stations/:id/block, /unblock` → `dairy-admin.routes.ts:1149, 1260` → `TENANT: devices, audit_logs, dashboard_events_outbox`
- **तात्काळ UI/Data परिणाम:** Status BLOCKED होते व SSE `DEVICE_BLOCKED` broadcast होते.
- **पुढील (Downstream) परिणाम:** Blocked device ला collection व sync नाकारले जाते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** SECURITY NOTE: Backend role list वापरते (`devices:manage` override ignore होतो!) आणि CENTER_MANAGER check मध्ये `centerId` null/multi असल्यास gap होऊ शकते (Prompt 4 मध्ये test करा!).
- **पूर्ववत करता येते का (Reversibility):** Unblock / Block toggle.
- **स्वतंत्र पडताळणी (How to Verify):** Block झाल्यावर station status लाल BLOCKED होते का ते पहा.
- **Tester च्या सामान्य चुका:** Permission revoke केल्यावरही Dairy Admin block करू शकतो हे माहित नसणे.

#### `DA-DEV-004` — EKOMILK BLE Calibration Config, Encrypted Passcode Vault & Dev Mode (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** EKOMILK मशीनचे calibration passcodes AES-256-GCM ने सुरक्षित vault मध्ये ठेवण्यासाठी, per-device ticket key provision व Developer Mode attestation नियंत्रित करण्यासाठी.
- **कोण वापरू शकते:** Owner / Primary Admin | **Permission:** `Owner / Admin (devices:manage)` | **Route:** `/devices`
- **पूर्वअटी (Preconditions):** CALIBRATION_VAULT_KEY_HEX / DATA_ENCRYPTION_KEY_HEX; Web Bluetooth साठी Chrome.
- **आवश्यक Inputs:** `BLE connect/verify key, passcodes, devMode note`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. `/devices` खाली EKOMILK panel उघडा. 2. BLE Connect / Refresh करा. 3. Encrypted passcodes save करा व ticket key provision करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /calibration/config, /audit; PUT /passcodes; POST /ticket-key, /developer-mode` → `devices.routes.ts, DeviceCalibrationService.ts, DeviceCalibrationSecretVault.ts` → `TENANT: device_calibration_configs, device_calibration_audit_logs`
- **तात्काळ UI/Data परिणाम:** Passcodes encrypt होऊन जतन होतात (plaintext कधीच परत येत नाही!).
- **पुढील (Downstream) परिणाम:** Signed calibration ticket साठी आवश्यक.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Hardware नसल्यास BLE connect होणार नाही.
- **पूर्ववत करता येते का (Reversibility):** Passcodes update किंवा ticket key revoke (API only).
- **स्वतंत्र पडताळणी (How to Verify):** Audit logs मध्ये कुठेही passcode secret leak होत नाही का ते पहा.
- **Tester च्या सामान्य चुका:** येथे passcode वाचता येईल असे समजणे (write-only vault).

#### `DA-DEV-005` — EKOMILK Adjustment Request/Confirm, Signed Ticket & Execution Result (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** प्रत्यक्ष EKOMILK analyzer वर सुरक्षित, audited व monotonic ticket क्रमांकासह ±0.10 FAT/SNF keypad calibration करण्यासाठी.
- **कोण वापरू शकते:** Owner / Admin | **Permission:** `Owner / Admin (devices:manage)` | **Route:** `/devices`
- **पूर्वअटी (Preconditions):** BLE connected + device key verified + ticket key provisioned.
- **आवश्यक Inputs:** `Request +0.10 / -0.10 adjustment, confirm, Run Calibration / Abort`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Request adjustment. 2. Confirm. 3. Issue ticket & Run Calibration via BLE GATT.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /adjustment/request, /confirm, /tickets, /execution-result` → `devices.routes.ts, DeviceCalibrationService.ts` → `TENANT: device_calibration_execution_tickets, device_calibration_audit_logs`
- **तात्काळ UI/Data परिणाम:** Execution ticket तयार होऊन BLE वर पाठवले जाते व निकाल log होतो.
- **पुढील (Downstream) परिणाम:** Audit trail मध्ये प्रत्येक step नोंद होतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Physical machine verify झाले नसल्यास runtime unverified.
- **पूर्ववत करता येते का (Reversibility):** Abort / विरुद्ध adjustment.
- **स्वतंत्र पडताळणी (How to Verify):** `ekomilk-calibration-admin.test.tsx` तपासा.
- **Tester च्या सामान्य चुका:** हे सर्व analyzers (उदा. MILKANA) वर चालेल असे समजणे.

### MOD-27: Reports Hub & Operating Expenses (`/reports`)
#### `DA-REPORT-001` — Owner Financial & Collection Reports (13 Reports) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मालकाला सर्व १३ अधिकृत व्यवसाय व आर्थिक अहवाल (दैनिक, शिफ्ट, मासिक/वार्षिक, केंद्र कामगिरी, शेतकरी संकलन, नफा-तोटा P&L, देय बिले, कॅश/बँक, थकबाकी, उचल, बोनस, दूध विक्री, पशुखाद्य) देण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant, Center Manager (scoped) | **Permission:** `reports:dairy_read OR module-specific read (cash-bank-book requires org-wide!)` | **Route:** `/reports`
- **पूर्वअटी (Preconditions):** Online + authorized permission.
- **आवश्यक Inputs:** `fromDate, toDate, centerId, granularity (daily/monthly/yearly), shiftFilter`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Reports Hub उघडा. 2. डावीकडून अहवाल निवडा. 3. Filters सेट करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /reports/{collections,shift-summary,period-collection,center-performance,farmer-collection,profit-loss,billing-obligations,cash-bank-book,farmer-outstanding,advances,bonus,milk-sales,feed}` → `reports.routes.ts, ReportingService.ts` → `TENANT: सर्व operational/financial tables`
- **तात्काळ UI/Data परिणाम:** PostgreSQL verified रिपोर्ट व summary cards दिसतात.
- **पुढील (Downstream) परिणाम:** KG आणि Liters वेगळे दाखवले जातात (mixed-unit guard!).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Cash-bank-book center-scoped staff साठी लपलेले.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** सर्व 13 reports लोड होतात व P&L आकडे Cash Book/Sales/Feed शी जुळतात का ते पहा.
- **Tester च्या सामान्य चुका:** सर्व 13 reports एकाच permission ने चालतील असे समजणे.

#### `DA-REPORT-002` — Staff & Operations Reports (6 Reports) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कर्मचाऱ्यांची हालचाल, उपकरण आरोग्य, प्रलंबित मंजुरी, दर तक्ते, नोंदणी यादी व audit इतिहास एकाच केंद्रात पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Auditor | **Permission:** `reports:dairy_read OR module-specific read` | **Route:** `/reports`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `Date/center filters`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Staff & Center Operations" गटातील 6 अहवाल तपासा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /reports/{staff-activity,device-health,pending-approvals,rate-charts,registration-directory,audit-history}` → `reports.routes.ts` → `TENANT: audit_logs, devices, customer_registration_records, rate_charts, customers`
- **तात्काळ UI/Data परिणाम:** Server-verified report डेटा.
- **पुढील (Downstream) परिणाम:** Exports साठी सज्ज.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** NOTE: Catalog `pending-approvals` मध्ये `rate_charts:approve` key आहे जी catalog मध्ये नाही (`APPROVE_RATE_CHART` आहे!).
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** प्रत्येक report मध्ये PII masked असल्याची खात्री करा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-REPORT-003` — Farmer Statements & Document Generator (8 Doc Types) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कोणत्याही शेतकऱ्याचे 8 अधिकृत कागदपत्रे (Account Statement, Milk Collection, Monthly Bill, Payment Receipt, Advance Statement, Advance Recovery, Annual Bonus, Outstanding Balance) छापून देण्यासाठी.
- **कोण वापरू शकते:** Admin, Accountant, Manager | **Permission:** `reports:dairy_read / customers:read / billing:read / ledger:read` | **Route:** `/reports`
- **पूर्वअटी (Preconditions):** Online + farmer निवडलेला.
- **आवश्यक Inputs:** `selectedFarmerId, selectedFarmerDocType, dates, locale`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Farmer Statements & Documents" निवडा. 2. Farmer व doc type निवडा. 3. Preview/PDF/Excel/CSV.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /reports/farmer-documents?type=...&customerId=...&format=...` → `reports.routes.ts, FarmerDocumentService.ts` → `TENANT: customers, milk_collections, ledger_entries, monthly_bills, customer_payments, customer_advances, annual_bonus_allocations`
- **तात्काळ UI/Data परिणाम:** Document तयार होतो (masked bank/Aadhaar/PAN).
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Farmer न निवडल्यास error.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** PDF मध्ये Aadhaar/PAN/full bank masked असल्याची खात्री करा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-REPORT-004` — Localized Export Engine (PDF / Excel XLSX / CSV / A4 Print Preview) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** मराठी/इंग्रजी/कन्नड भाषेत व्यावसायिक A4 Print, PDF, Excel (formula-safe) व CSV exports काढण्यासाठी.
- **कोण वापरू शकते:** Authorized Staff | **Permission:** `Same as active report` | **Route:** `/reports`
- **पूर्वअटी (Preconditions):** Online.
- **आवश्यक Inputs:** `PDF, Excel, CSV, A4 Preview buttons`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Report निवडा. 2. हवे ते format क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET <reportEndpoint>?format=pdf|xlsx|csv&locale=en|mr|kn` → `ReportPdfGenerator.ts, ReportSpreadsheetExporter.ts, ReportLocalization.ts` → `TENANT (read)`
- **तात्काळ UI/Data परिणाम:** Authenticated blob डाउनलोड किंवा DocumentPrintModal उघडतो.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Server export timeout किंवा 403.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Excel मध्ये formula injection (`=`, `+`, `-`, `@`) sanitized आहे का ते Prompt 4 मध्ये तपासा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-REPORT-005` — Record Operating Expense (for P&L) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** वीज बिल, भाडे, वाहतूक, रसायन/maintenance सारखे Dairy चे दैनंदिन खर्च नोंदवून खरा नफा-तोटा (P&L) काढण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant, Center Manager | **Permission:** `expenses:manage / billing:manage` | **Route:** `/reports`
- **पूर्वअटी (Preconditions):** Online.
- **आवश्यक Inputs:** `category (ELECTRICITY etc.), amount (>0), description, paymentMode`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Record Expense" दाबा. 2. तपशील भरा. 3. "Save Expense".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/reports/operating-expenses` → `reports.routes.ts` → `TENANT: dairy_operating_expenses, dairy_cash_bank_entries`
- **तात्काळ UI/Data परिणाम:** खर्च जतन होतो व P&L update होते.
- **पुढील (Downstream) परिणाम:** Cash & Bank Book outflow व P&L net profit कमी होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** GAP: `reports.getOperatingExpenses` व `reports.reverseOperatingExpense` APIs unused आहेत — खर्च reverse/list करायला स्वतंत्र UI नाही!
- **पूर्ववत करता येते का (Reversibility):** UI मधून reverse करता येत नाही (API only!).
- **स्वतंत्र पडताळणी (How to Verify):** Expense नंतर P&L मध्ये expense वाढलेला व profit कमी झालेला दिसला पाहिजे.
- **Tester च्या सामान्य चुका:** None.

### MOD-28: Staff & Granular Permissions (`/staff`)
#### `DA-STAFF-001` — List Staff Members & Effective Permissions (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy चे सर्व staff खाते, भूमिका, नेमलेले center व effective permissions पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Primary Admin, Dairy Admin, Center Manager (read) | **Permission:** `dairy:read_staff OR dairy:manage_staff OR MANAGE_STAFF` | **Route:** `/staff`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `Refresh button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Staff & Permissions" उघडा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /staff, GET /staff/centers, GET /staff/permissions/catalog` → `staff.routes.ts:104, 136, 236` → `CENTRAL/SHARED: users, user_center_assignments, dairy_centers, staff_permission_grants`
- **तात्काळ UI/Data परिणाम:** Staff यादी दिसते (Primary Admin row protected).
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** Primary Admin row वर Suspend/Permissions लपलेले आहेत का ते पहा.
- **Tester च्या सामान्य चुका:** इथे salary किंवा attendance दिसेल अशी समजूत (ते `/hr/*` मध्ये आहे!).

#### `DA-STAFF-002` — Onboard New Staff / Collection Operator (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** नवीन Collection Operator, Supervisor, Center Manager, Registration Officer, Accountant, Inventory Manager किंवा Delegated Dairy Admin तयार करून center शी बांधण्यासाठी.
- **कोण वापरू शकते:** Owner, Primary Admin, Dairy Admin | **Permission:** `MANAGE_STAFF (aliased to dairy:manage_staff)` | **Route:** `/staff`
- **पूर्वअटी (Preconditions):** MANAGE_STAFF / dairy:manage_staff.
- **आवश्यक Inputs:** `fullName (>=2), mobileNumber (10-digit), role (7 options), centerId, counterName, email?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Onboard Operator" दाबा. 2. तपशील भरा. 3. "Confirm & Onboard".
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /api/v1/staff` → `staff.routes.ts:358` → `CENTRAL & TENANT: users, user_center_assignments`
- **तात्काळ UI/Data परिणाम:** Staff खाते तयार होऊन Collection App व Dairy Admin मध्ये login पात्र होते.
- **पुढील (Downstream) परिणाम:** नवा operator त्या center च्या डेटापुरताच मर्यादित (center-scoped) राहतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Duplicate mobile किंवा invalid phone -> error.
- **पूर्ववत करता येते का (Reversibility):** Suspend (DA-STAFF-003).
- **स्वतंत्र पडताळणी (How to Verify):** नव्या मोबाईलने Collection App / Dairy Admin मध्ये login करून फक्त त्याचेच menus/center दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** येथे center assignment नंतर edit करता येते असे समजणे (UI मध्ये फक्त onboarding वेळी देता येते; HR Employee मध्ये वेगळे center assignment आहे!).

#### `DA-STAFF-003` — Suspend / Activate Staff Access (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** काम सोडलेल्या किंवा संशयास्पद staff चा प्रवेश त्वरित बंद करण्यासाठी (जुना इतिहास न मिटवता).
- **कोण वापरू शकते:** Owner, Primary Admin, Dairy Admin | **Permission:** `MANAGE_STAFF` | **Route:** `/staff`
- **पूर्वअटी (Preconditions):** Target !== PRIMARY_DAIRY_ADMIN.
- **आवश्यक Inputs:** `Suspend / Activate button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वरील "Suspend" किंवा "Activate" दाबा (confirmation modal नाही — थेट call!).
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /api/v1/staff/:id/status` → `staff.routes.ts:1143` → `CENTRAL & TENANT: users, revoked_tokens`
- **तात्काळ UI/Data परिणाम:** Status तात्काळ बदलतो.
- **पुढील (Downstream) परिणाम:** Suspended staff चे पुढचे सर्व API calls `accountAuthorityService.verifyStaff` मधून 401/403 block होतात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Primary Admin suspend -> blocked.
- **पूर्ववत करता येते का (Reversibility):** Activate ने परत सुरू.
- **स्वतंत्र पडताळणी (How to Verify):** Suspend केल्यावर त्या staff चा चालू session reject होतो का ते Prompt 4 मध्ये तपासा.
- **Tester च्या सामान्य चुका:** Confirm modal नसल्याने चुकून एका क्लिकवर suspend होऊ शकते (UX gap!).

#### `DA-STAFF-004` — Grant / Revoke Granular Permission Overrides (with Expiry) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** रोल बदलण्याऐवजी विशिष्ट staff ला एखादी अतिरिक्त permission तात्पुरती/कायमची देणे (GRANT) किंवा काढून घेणे (REVOKE) — उदा. Rate Chart Checker.
- **कोण वापरू शकते:** Owner, Primary Admin (आणि delegated admin) | **Permission:** `MANAGE_RATE_CHART_PERMISSIONS OR MANAGE_STAFF` | **Route:** `/staff`
- **पूर्वअटी (Preconditions):** Target staff !== PRIMARY_DAIRY_ADMIN / FARMER / BUYER.
- **आवश्यक Inputs:** `permissionKey (from catalog), grantType (GRANT/REVOKE), reason (min 5 chars), expiresAt?`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Row वर "Permissions" क्लिक करा. 2. Capability, GRANT/REVOKE, कारण व optional expiry भरा. 3. "Apply Permission Override".
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /staff/:id/permissions, POST /staff/:id/permissions` → `staff.routes.ts:263, 304, PermissionService.ts` → `SHARED: staff_permission_grants, staff_permission_audit_logs`
- **तात्काळ UI/Data परिणाम:** Effective permissions लगेच अद्ययावत होतात.
- **पुढील (Downstream) परिणाम:** पुढील API request वर `authenticate.ts` DB मधून ताज्या permissions लोड करून लागू करते!
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Primary Admin कडून `MANAGE_RATE_CHART_PERMISSIONS` revoke -> 403 PROTECTED_PRIMARY_ADMIN.
- **पूर्ववत करता येते का (Reversibility):** विरुद्ध override (GRANT <-> REVOKE).
- **स्वतंत्र पडताळणी (How to Verify):** REVOKE नंतर तो staff संबंधित API call करू शकत नाही हे तपासा.
- **Tester च्या सामान्य चुका:** `MANAGE_RFID` catalog मध्ये नाही म्हणून ती override देता येत नाही!

#### `DA-STAFF-005` — View Permission Audit Trail Modal (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कोणी, कोणाला, कधी आणि का permission दिली/काढली याचा immutable इतिहास पाहण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Auditor | **Permission:** `dairy:read_staff / audit:read / MANAGE_RATE_CHART_PERMISSIONS` | **Route:** `/staff`
- **पूर्वअटी (Preconditions):** Authorized.
- **आवश्यक Inputs:** `"Permission Audit" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Top button "Permission Audit" दाबा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/staff/permissions/audit` → `staff.routes.ts:116` → `SHARED: staff_permission_audit_logs`
- **तात्काळ UI/Data परिणाम:** Modal मध्ये शेवटच्या 200 नोंदी दिसतात.
- **पुढील (Downstream) परिणाम:** Read-only.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Empty list.
- **पूर्ववत करता येते का (Reversibility):** Close.
- **स्वतंत्र पडताळणी (How to Verify):** DA-STAFF-004 नंतर लगेच नवीन ओळ येथे दिसली पाहिजे.
- **Tester च्या सामान्य चुका:** None.

### MOD-29: HR: Employees, Attendance & Payroll (`/hr/employees, /hr/attendance, /hr/payroll`)
#### `DA-HR-001` — List, Create, Edit & Archive Employees (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Dairy मधील सर्व कामगार (App login नसलेले कर्मचारीही, उदा. क्लीनर, ड्रायव्हर) यांचा HR डेटा जतन करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager, Accountant | **Permission:** `dairy:read_staff / dairy:manage_staff / accounts:cashbook_read / collections:adjust` | **Route:** `/hr/employees`
- **पूर्वअटी (Preconditions):** Authorized permission.
- **आवश्यक Inputs:** `Employee profile fields (name, phone, type, status, joining date, bank/docs etc.)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Employees & Salary" उघडा. 2. "Add Employee" / Edit / Archive वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /employees, GET/PUT /employees/:id, DELETE /employees/:id` → `employee.routes.ts` → `TENANT: employees`
- **तात्काळ UI/Data परिणाम:** Employee नोंद तयार/अद्ययावत/archived होते.
- **पुढील (Downstream) परिणाम:** Attendance व Payroll runs साठी आवश्यक.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Validation error.
- **पूर्ववत करता येते का (Reversibility):** Edit profile.
- **स्वतंत्र पडताळणी (How to Verify):** Employee आणि App Login Staff (`/staff`) दोन्ही स्वतंत्रपणे व्यवस्थापित होतात याची खात्री करा.
- **Tester च्या सामान्य चुका:** Add Employee केल्यावर आपोआप त्याला App OTP login मिळेल अशी समजूत (login साठी `/staff` वापरा!).

#### `DA-HR-002` — Assign Employee Center, Salary Structure & History (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कर्मचाऱ्याचा विभाग/center नेमण्यासाठी आणि Monthly/Daily/Hourly पगार रचना (history सह) ठरवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant | **Permission:** `dairy:manage_staff / accounts:cashbook_read` | **Route:** `/hr/employees`
- **पूर्वअटी (Preconditions):** Employee अस्तित्वात असावा.
- **आवश्यक Inputs:** `centerId; Salary basis, basic, allowances, deductions, effective date`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Employee वर "Profile" दाबा. 2. Tab "Profile & Centers" -> Assign Center. 3. Tab "Salary Structure & History" -> Save.
- **आतमध्ये काय चालते (API / Backend / DB):** `POST /employees/:id/centers, GET/POST /employees/:id/salary` → `employee.routes.ts` → `TENANT: employee_center_assignments, employee_salary_structures`
- **तात्काळ UI/Data परिणाम:** सक्रिय salary structure जतन होते व जुनी history राहते.
- **पुढील (Downstream) परिणाम:** Payroll calculation या पगार रचनेवरून चालते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Negative salary -> error.
- **पूर्ववत करता येते का (Reversibility):** नवीन effective salary structure.
- **स्वतंत्र पडताळणी (How to Verify):** Save नंतर history मध्ये जुनी आणि नवीन दोन्ही नोंदी दिसतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-HR-003` — Employee Advances Request & Approve/Reject (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकऱ्यांच्या उचलपेक्षा वेगळी कर्मचाऱ्यांची पगार उचल व त्याची परतफेड track करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager | **Permission:** `dairy:manage_staff / billing:manage` | **Route:** `/hr/employees`
- **पूर्वअटी (Preconditions):** Employee अस्तित्वात असावा.
- **आवश्यक Inputs:** `Amount, reason, recovery plan; Approve/Reject`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Tab "Advances & Recovery" -> Submit Request -> Approve/Reject.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /employees/:id/advances, POST /approve` → `employee.routes.ts` → `TENANT: employee_advances, employee_advance_repayments`
- **तात्काळ UI/Data परिणाम:** Advance APPROVED/ACTIVE होतो.
- **पुढील (Downstream) परिणाम:** Payroll calculation मध्ये कपात होते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Validation errors.
- **पूर्ववत करता येते का (Reversibility):** Reject.
- **स्वतंत्र पडताळणी (How to Verify):** Farmer advances मध्ये कर्मचारी advance मिसळत नाहीत याची खात्री करा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-HR-004` — Work Shifts, Daily Attendance, Authorized Correction & Audit Trail (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कर्मचाऱ्यांच्या शिफ्ट्स, दैनंदिन हजेरी (Present/Absent/Half-Day/Leave/Holiday/Week-Off) व दुरुस्तीचा audit इतिहास ठेवण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager | **Permission:** `dairy:read/manage_staff / accounts:cashbook_read / collections:adjust` | **Route:** `/hr/attendance`
- **पूर्वअटी (Preconditions):** Active employee.
- **आवश्यक Inputs:** `Shift form, Mark attendance form, Correction reason, Date/employee filters`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Attendance & Leave" उघडा. 2. Add Shift / Mark Attendance / Correction / Audit icon.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /attendance/shifts, GET/POST /attendance, PUT /attendance/:id, GET /audits, GET /report` → `attendance.routes.ts` → `TENANT: employee_shifts, employee_attendance, employee_attendance_audits`
- **तात्काळ UI/Data परिणाम:** हजेरी जतन होते व Employee Summary Report अद्ययावत होते.
- **पुढील (Downstream) परिणाम:** Payroll run हजेरीवरून दिवसांचा पगार मोजते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Duplicate attendance -> correction वापरावे.
- **पूर्ववत करता येते का (Reversibility):** Authorized Correction (audited).
- **स्वतंत्र पडताळणी (How to Verify):** Correction केल्यावर Audit Trail modal मध्ये जुनी व नवीन स्थिती दिसते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-HR-005` — Leave Requests Submit & Approve/Reject (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** Casual/Sick/Earned/Unpaid/Maternity/Emergency रजा अर्ज नोंदवून मंजूर/नाकारण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Manager | **Permission:** `dairy:manage_staff / collections:adjust` | **Route:** `/hr/attendance`
- **पूर्वअटी (Preconditions):** Active employee.
- **आवश्यक Inputs:** `employeeId, leaveType, startDate, endDate, reason; Approve/Reject`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Leave Requests" tab -> Submit Leave -> Approve/Reject.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /attendance/leaves, PUT /attendance/leaves/:id` → `attendance.routes.ts` → `TENANT: employee_leaves`
- **तात्काळ UI/Data परिणाम:** Status APPROVED/REJECTED होतो.
- **पुढील (Downstream) परिणाम:** Attendance व Payroll unpaid leave कपात.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Overlapping/invalid dates -> error.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Leave मंजूर झाल्यावर हजेरी सारांशात परिणाम तपासा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-HR-006` — Initiate → Calculate → Approve → Finalize Payroll Run & Payslips (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** कर्मचाऱ्यांचा संपूर्ण मासिक पगार (हजेरी, रजा व advance कपात धरून) तयार, मंजूर, final, payslip print आणि Bank/Cash/UPI/Cheque disbursement करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Accountant | **Permission:** `dairy:read/manage_staff / accounts:cashbook_read / billing:manage` | **Route:** `/hr/payroll`
- **पूर्वअटी (Preconditions):** Active employees + salary structure + attendance.
- **आवश्यक Inputs:** `Period month/year/center; Disbursement: paymentMethod, reference, date`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Initiate Payroll Run" -> Create Draft. 2. Calculate -> Inspect -> Approve/Reject -> Finalize. 3. "Payslip" (A4 print) व "Disburse Employee Salary". 4. "Disbursement History" tab पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /payroll, POST /calculate, /approve, /finalize, GET /:id, GET /audits, POST /payroll/payments, GET /payments` → `payroll.routes.ts` → `TENANT: payroll_runs, employee_payslips, employee_salary_payments, payroll_audit_logs`
- **तात्काळ UI/Data परिणाम:** Run DRAFT -> CALCULATED -> APPROVED -> FINALIZED -> PAID.
- **पुढील (Downstream) परिणाम:** Employee advance recovery व Payroll Audit Log.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** GAP: `hr.getPayslip` API unused (modal row डेटा वापरतो).
- **पूर्ववत करता येते का (Reversibility):** Finalized run lock होते.
- **स्वतंत्र पडताळणी (How to Verify):** Print A4 payslip व Disbursement History तपासा.
- **Tester च्या सामान्य चुका:** Payroll मध्ये शेतकऱ्यांचे दूध बिल मिसळले जाईल अशी समजूत (पूर्ण वेगळे module!).

### MOD-30: Audit Trail & Governance Log (`/audit`)
#### `DA-AUDIT-001` — List, Search & Filter Immutable Dairy Audit Logs (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** नोंदणी मंजुरी, वजन दुरुस्ती, दर तक्ता activation, ledger बदल, बिले, पेमेंट्स आणि biometric/device घटनांचा न बदलता येणारा इतिहास तपासण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Center Manager, Accountant | **Permission:** `audit:read` | **Route:** `/audit`
- **पूर्वअटी (Preconditions):** audit:read.
- **आवश्यक Inputs:** `searchTerm, actionFilter (8 hardcoded options)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Audit Trail" उघडा. 2. Search किंवा action dropdown वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/audit` → `audit.routes.ts:9` → `TENANT: audit_logs`
- **तात्काळ UI/Data परिणाम:** Filtered immutable logs दिसतात (zero biometric leakage).
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** NOTE: Action filter dropdown मध्ये फक्त 8 जुने actions आहेत (Advances/Bonus/Buyers/Store/Orders/Support actions dropdown मध्ये नाहीत — All निवडावे लागते!).
- **पूर्ववत करता येते का (Reversibility):** Read-only.
- **स्वतंत्र पडताळणी (How to Verify):** इतर module मध्ये बदल केल्यावर येथे timestamp व reason सह नोंद येते का ते पहा.
- **Tester च्या सामान्य चुका:** Audit logs इथून delete करता येतील अशी समजूत.

#### `DA-AUDIT-002` — Export Audit History (PDF / Excel / CSV / A4 Print) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शासकीय/सहकारी audit साठी छापील पुरावा काढण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Auditor | **Permission:** `audit:read / reports:dairy_read` | **Route:** `/audit`
- **पूर्वअटी (Preconditions):** Online.
- **आवश्यक Inputs:** `PDF, Excel, CSV, Print A4 buttons`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Top export buttons क्लिक करा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /api/v1/reports/audit-history?format=pdf|xlsx|csv&locale=...` → `reports.routes.ts` → `TENANT: audit_logs`
- **तात्काळ UI/Data परिणाम:** File download किंवा print.
- **पुढील (Downstream) परिणाम:** None.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Export error.
- **पूर्ववत करता येते का (Reversibility):** N/A.
- **स्वतंत्र पडताळणी (How to Verify):** Export मध्ये raw embeddings/passwords नसल्याची खात्री करा.
- **Tester च्या सामान्य चुका:** None.

### MOD-31: Support & Helpdesk (`/support`)
#### `DA-SUPPORT-001` — List, Filter Tickets & Raise Support Ticket (+ Attachment) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकरी, staff किंवा admin ला hardware/billing/ledger/sync/app समस्यांवर attachments सह तिकीट नोंदवून सोडवता येण्यासाठी.
- **कोण वापरू शकते:** सर्व authenticated Staff व Farmer (Farmers फक्त स्वतःची tickets पाहतात!) | **Permission:** `helpdesk:read / create` | **Route:** `/support`
- **पूर्वअटी (Preconditions):** Authenticated session.
- **आवश्यक Inputs:** `Category (10 types), Priority (LOW/MEDIUM/HIGH/CRITICAL), Subject, Description, optional attachment`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. "Support & Helpdesk" उघडा. 2. "Raise Support Ticket" भरा व submit करा. 3. Quick filters वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /support/tickets, POST /support/tickets/:id/attachments` → `support.routes.ts, SupportHelpdeskService.ts` → `TENANT: dairy_support_tickets, dairy_support_ticket_attachments, dairy_support_ticket_history`
- **तात्काळ UI/Data परिणाम:** Ticket OPEN होते व SLA clock सुरू होते.
- **पुढील (Downstream) परिणाम:** Notifications log व SLA breach monitoring (`PlatformSchedulerCoordinator`).
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** अवैध file type/size -> attachment error.
- **पूर्ववत करता येते का (Reversibility):** Close / Reopen.
- **स्वतंत्र पडताळणी (How to Verify):** Farmer ने ticket काढल्यावर Staff queue मध्ये दिसते का व दुसरा Farmer ते पाहू शकत नाही का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SUPPORT-002` — Ticket Conversation, Internal Notes, Attachments & Audit History (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** शेतकरी व support staff मधील संवाद, खाजगी internal staff notes (farmer ला लपलेल्या) व इतिहास ठेवण्यासाठी.
- **कोण वापरू शकते:** Ticket owner / helpdesk staff | **Permission:** `helpdesk:read / manage` | **Route:** `/support`
- **पूर्वअटी (Preconditions):** Ticket निवडलेले.
- **आवश्यक Inputs:** `Reply message, internal note toggle, attachment download`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Ticket उघडा. 2. Conversation / Immutable Audit History tabs पहा. 3. Reply पाठवा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /support/tickets/:id, POST /comments, GET /attachments/:attId/download` → `support.routes.ts, SupportAttachmentStorage.ts` → `TENANT: dairy_support_ticket_comments, dairy_support_ticket_history, dairy_support_ticket_attachments`
- **तात्काळ UI/Data परिणाम:** Append-only comment जोडला जातो.
- **पुढील (Downstream) परिणाम:** Notification dedupe log.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Internal note farmer ला कधीही दिसू नये (Prompt 4 security test!).
- **पूर्ववत करता येते का (Reversibility):** Immutable comments.
- **स्वतंत्र पडताळणी (How to Verify):** Attachment download auth token सह काम करते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SUPPORT-003` — Workflow Transitions: Assign, Wait, Resume, Escalate (Internal/Platform), Resolve, Reject, Close, Reopen (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** समस्येचे पूर्ण lifecycle चालवण्यासाठी आणि अवघड समस्या Super Admin / Platform कडे escalate करण्यासाठी.
- **कोण वापरू शकते:** Staff (helpdesk:manage), Admin/Owner (Platform escalation), Farmer (Close/Reopen own) | **Permission:** `helpdesk:manage (Farmer फक्त स्वतःचे Close/Reopen करू शकतो)` | **Route:** `/support`
- **पूर्वअटी (Preconditions):** Active ticket.
- **आवश्यक Inputs:** `Action button + reason modal (Resolve/Reject/Reopen/Escalate)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Assign to Me / Waiting for Customer / Resume / Escalate / Resolve / Reject / Close / Reopen वापरा.
- **आतमध्ये काय चालते (API / Backend / DB):** `PATCH /support/tickets/:id, POST /reopen, POST /close` → `support.routes.ts` → `TENANT: dairy_support_tickets, dairy_support_ticket_history`
- **तात्काळ UI/Data परिणाम:** Status बदलतो; SLA pause/resume होते.
- **पुढील (Downstream) परिणाम:** Platform escalation Super Admin queue मध्ये दिसते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Invalid transition -> error.
- **पूर्ववत करता येते का (Reversibility):** Reopen.
- **स्वतंत्र पडताळणी (How to Verify):** WAITING_FOR_CUSTOMER वर SLA clock थांबते का ते पहा.
- **Tester च्या सामान्य चुका:** None.

#### `DA-SUPPORT-004` — Knowledge Base (FAQ) Publish & SLA Policies / Breach Scan (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** वारंवार विचारले जाणारे प्रश्न (FAQ) प्रकाशित करण्यासाठी आणि LOW/MEDIUM/HIGH/CRITICAL साठी SLA response/resolution वेळ ठरवून breach scan करण्यासाठी.
- **कोण वापरू शकते:** Owner, Admin, Helpdesk Manager | **Permission:** `helpdesk:manage` | **Route:** `/support`
- **पूर्वअटी (Preconditions):** helpdesk:manage.
- **आवश्यक Inputs:** `KB article form; SLA edit modal; "Scan SLA Breaches Now" button`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. FAQ tab -> Publish KB Article. 2. SLA tab -> Edit Policy किंवा Scan Now.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET/POST /support/kb, GET/PUT /support/sla, POST /support/sla/evaluate, GET /support/reports/sla` → `support.routes.ts` → `TENANT: dairy_kb_articles, dairy_support_sla_configs, dairy_support_sla_breach_events`
- **तात्काळ UI/Data परिणाम:** KB प्रकाशित व SLA breach counts अद्ययावत.
- **पुढील (Downstream) परिणाम:** Scheduler दर 5 मिनिटांनी SLA sweep चालवतो.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** GAP: `support.listNotifications` API defined आहे पण UI मध्ये वापरलेले नाही.
- **पूर्ववत करता येते का (Reversibility):** Update SLA policy.
- **स्वतंत्र पडताळणी (How to Verify):** SLA breach scan नंतर analytics अद्ययावत होतात का ते पहा.
- **Tester च्या सामान्य चुका:** None.

### MOD-32: Embedded Farmer Self-Service Portal (NON-ADMIN BOUNDARY) (`/farmer/home, /collections, /ledger, /bills, /bonus`)
#### `DA-FARMERP-001` — Farmer Home, Milk Diary, Khata/Advances, Bills, Bonus & Docs (Out-of-Admin Role) (`IMPLEMENTED – NEEDS RUNTIME VERIFICATION`)
- **काय आहे व का बनवले:** एकाच web deployment मध्ये शेतकऱ्यांसाठी स्वतंत्र self-service portal (Dairy Admin मोजणीत मिसळायचे नाही — Cross-role boundary!).
- **कोण वापरू शकते:** FARMER_CUSTOMER | **Permission:** `FARMER_CUSTOMER (Pending restricted to /farmer/home + /support)` | **Route:** `/farmer/*`
- **पूर्वअटी (Preconditions):** Approved farmer membership (Pending असल्यास फक्त approval status व /support दिसते).
- **आवश्यक Inputs:** `5 routes, Request Advance modal, 8 Farmer doc PDF/Excel/CSV exports, Dairy switcher dropdown (Header)`
- **पायरी-दर-पायरी वापर (Steps & Button):** 1. Farmer tab ने login करा. 2. My Milk Diary, Khata, Bills, Bonus व Docs पहा.
- **आतमध्ये काय चालते (API / Backend / DB):** `GET /collections/transactions, /ledger/summary, /ledger/entries, /ledger/advances, /bills, /bonus/my, /reports/farmer-documents; POST /ledger/advances/request` → `Multiple (self-scoped)` → `TENANT: self records only`
- **तात्काळ UI/Data परिणाम:** फक्त स्वतःचाच tenant-scoped डेटा दिसतो.
- **पुढील (Downstream) परिणाम:** Farmer advance request Dairy Admin `/advances` मध्ये PENDING_APPROVAL म्हणून दिसते.
- **चुकीचा इनपुट / परवानगी नसताना / नेटवर्क बंद असताना:** Pending farmer ला सर्व आर्थिक tabs बंद (locked). Offline -> fail-closed.
- **पूर्ववत करता येते का (Reversibility):** Read-only except Advance request.
- **स्वतंत्र पडताळणी (How to Verify):** Farmer session ने कोणतेही Dairy Admin URL उघडल्यास `/farmer/home` redirect होते का ते पहा.
- **Tester च्या सामान्य चुका:** याला Dairy Admin operational feature मोजणे (हे Farmer self-service app आहे).

## Chapter 4: Dairy Business Workflow
- संपूर्ण A–N Mermaid diagrams सह पहा: `DAIRY_ADMIN_BUSINESS_WORKFLOW_BLUEPRINT.md`.
- मुख्य प्रवास: Login → Config/Rate Chart → Farmer Approval → Live Milk Collection → Tank/Sales → Advances/Feed → Monthly Bill → Union Bank Payout/Reconcile → Annual Bonus → Reports & Audit.

## Chapter 5: Farmer, Buyer & Staff Management
- **Farmer:** `/customers/approvals` (approve/reconcile) → `/customers/directory` → `/customers/detail/:id` (404 वर आता clean Not Found कार्ड दिसते!). Note: `updateProfile`/`suspend`/`reactivate` हे backend-only आहेत.
- **Buyer:** `/customers/buyers` (Central DB `customer_buyer_memberships`; Fresh Milk साठी नेहमी सक्रिय).
- **Staff:** `/staff` → रोल, केंद्र, व granular GRANT/REVOKE (mandatory reason सह); email/OTP invite APIs backend-only.

## Chapter 6: Collection & Rate Calculation
- `/collection/live` वर शेतकरी निवडा, दूध प्रकार (Cow/Buffalo), Qty/FAT/SNF/CLR भरा. **Prompt 5 fix (`DA-BUG-014`):** आता `fatOffset` व `snfOffset` **Server Rate Preview आणि Submit दोन्हीत सारखेच** लागू होतात. **(`DA-BUG-028`):** Save दाबताच बटण disable होते त्यामुळे दुहेरी POST जात नाही.
- `/rate-charts` वर Manual Matrix / Auto Builder / Vision OCR → Submit → Approve (Maker-Checker) → Publish.

## Chapter 7: FAT / SNF / Degree Measurement Configuration
- `/profile?tab=MEASUREMENTS` मध्ये `FAT_ONLY`, `FAT_SNF`, `FAT_SNF_DEGREE` mode आणि Morning/Evening shift windows बदलतात; `SNF` टॅबमध्ये formula बदलता येतो.

## Chapter 8: Fresh Milk & Own-Shop (`hasOwnShop`) Functionality
- **अनिवार्य नियम:** Fresh Milk (`DAIRY_MILK`) हे डेअरीचे स्वतःचे उत्पादन आहे — ते नेहमी `dairy_sales_rate_configs` व `milk_tanks` मधून उपलब्ध राहते. `hasOwnShop=false` केल्यास फक्त **अतिरिक्त दुकान उत्पादने** (`/dairy-store/products`) बंद होतात; Buyers व Orders **सुरूच राहतात**. Note: `hasOwnShop` फक्त Dairy तयार करताना सेट होतो (`DA-BUG-006` OPEN).

## Chapter 9: Products, Buyer Orders & Tank/Feed Inventory
- `/dairy-store/products`, `/dairy-store/orders`, `/milk-sales` (Retail/Bulk/Tank tabs), `/feed/inventory` (Prompt 5 नंतर empty summary वर crash होत नाही!).

## Chapter 10: Advances, Loans, Bills, Ledgers, Payouts & Annual Bonus
- Advances: Request → Approve (Maker-Checker) → Disburse → Bill auto-recovery / Manual recover.
- Billing (`/billing`): **Prompt 5 नंतर default dates dynamic current fortnight येतात (`DA-BUG-023` fixed)!**
- Payment Register (`/payments`): Union Bank CAPS/NEFT file export + manual statement UTR reconcile (live bank API नाही).
- Annual Bonus (`/bonus`): Period → Scheme → Snapshot Preview → Approve → Post.
- **ज्ञात खुले मुद्दे:** `DA-BUG-015` (COD confirm → Tenant Cash Book mirror नाही), `DA-BUG-026` (Payroll disburse → Cash Book mirror नाही), `DA-BUG-027` (₹800 manual advance recovery mismatch).

## Chapter 11: Hardware, AMCU, Analyzer & AMC
- `/devices`: Provision, Station Block/Unblock (**Prompt 5 नंतर `devices:manage` + fail-closed `centerIds` लागू — `DA-SEC-001` fixed!**), EKOMILK Calibration Panel.
- `/rfid/cards`: **Prompt 5 नंतर `rfid:manage` व `rfid:manage_dairy_debit_cards` मुळे सर्व बटणे कार्यरत (`DA-BUG-001` fixed)!**
- BLE/Scale live testing साठी प्रत्यक्ष हार्डवेअर लागते.

## Chapter 12: Reports, Notifications & Audit Trail
- `/reports` (PDF/XLSX/CSV/Print), `/quality/analytics` (**Prompt 5 नंतर Sidebar मध्ये जोडले व filtered chart fixed!**), Header Notifications (**empty state fixed!**), `/audit` (**null-safe crash fix + 16 action filters!**).

## Chapter 13: All Forms & Field-Level Validation
- सविस्तर तक्त्यासाठी पहा: `DAIRY_ADMIN_FORM_FIELD_INVENTORY.md` व `DAIRY_ADMIN_FORM_VALIDATION_REPORT.md`. नेहमी रिकामे सबमिट, चुकीचा फॉरमॅट, सीमा (min/max), आणि duplicate तपासा.

## Chapter 14: User Roles & Permissions
- 14 roles पैकी `SUPER_ADMIN`, `PLATFORM_OPERATOR` व `MILK_BUYER` यांना Dairy Admin web वर `403` मिळतो. पूर्ण matrix साठी पहा: `DAIRY_ADMIN_ROLE_PERMISSION_MATRIX.md`.

## Chapter 15: API & Database Impact Explanation
- Central DB (51 tables) vs Tenant DB (145 tables) vs Shared (11 tables). पूर्ण map: `DAIRY_ADMIN_DATABASE_TENANT_RELATIONSHIP_MAP.md`.

## Chapter 16: Downstream Module Impact Guide
- पूर्ण cross-module तक्त्यासाठी पहा: `DAIRY_ADMIN_MODULE_IMPACT_MAP.md`.

## Chapter 17: Common Errors & Troubleshooting
- `401`: Session expired → auto refresh; fail झाल्यास पुन्हा login.
- `403`: Permission किंवा center scope नाही → Owner कडून तपासा.
- `409`: Duplicate/closed shift/revoked device.
- `Offline Banner`: Internet बंद असताना financial writes fail-closed थांबतात.

## Chapter 18: Positive, Negative & Boundary Testing
- Positive: वैध flow शेवटपर्यंत चालवून DB व downstream तपासा.
- Negative: रिकामा फॉर्म, चुकीचा mobile, परवानगी नसलेला role, चुकीचा ID.
- Boundary: `min/max` FAT (1.5–15), Qty `0.1`, negative values `-5`, 0-byte / >5MB image.

## Chapter 19: Gorilla & Exploratory Testing
- Double-click Save, Modal उघडे असताना Refresh, दोन tabs मध्ये एकाच record वर बदल, Back/Forward, वेगवेगळे search/filter churn, invalid UUID URLs. सविस्तर संदर्भ: `DAIRY_ADMIN_GORILLA_TEST_RESULTS.md`.

## Chapter 20: Regression Testing
- प्रत्येक fix नंतर `npm run build`, `oxlint`, Vitest, `pg-mem` security/core tests आणि Playwright E2E पुन्हा चालवून तपासा.

## Chapter 21: Synthetic Test Data & Safety Instructions
- **कधीही खऱ्या शेतकऱ्यांचे, बिलांचे किंवा पेमेंटचे records बदलू नका!**
- नेहमी prefix वापरा: `DFARM_QA_<ENTITY>_<RUN_ID>_<UNIQUE_ID>`.
- Live SMS/bank/email ट्रिगर करू नका.

## Chapter 22: Glossary of Dairy & Technical Terms
- **FAT / SNF / CLR:** दुधातील स्निग्धांश / घन पदार्थ / लॅक्टोमीटर रीडिंग.
- **AMCU:** Automatic Milk Collection Unit.
- **Tenant DB:** प्रत्येक डेअरीचा स्वतंत्र PostgreSQL database.
- **RLS:** Row Level Security.
- **Maker-Checker:** एक व्यक्ती तयार करते, दुसरी मंजूर करते.
- **Idempotency Key:** दुहेरी नोंद टाळणारी युनिक की.
- **`hasOwnShop`:** अतिरिक्त दुकान उत्पादने चालू/बंद करणारा flag (Fresh Milk वर परिणाम होत नाही).

## Chapter 23: Tester Evidence & Bug Reporting Instructions
- प्रत्येक bug साठी नोंदवा: Bug ID, Functionality ID, Role, Exact Steps, Expected vs Actual, Screenshot, Console/Network status (संवेदनशील JWT/OTP **कधीही** टाकू नका!). Execution tracker: `DAIRY_ADMIN_FINAL_MANUAL_TEST_EXECUTION_SHEET.csv`.


---

## Chapter 24: Phase 22 Operational Modules Addendum (Bulk Buyers, Tanker Dispatch, Plant Acceptance, Tank Inventory, Retail Sales & Dashboard)

> **Safety Boundary:** Preview/Read-only checks never mutate stock or ledgers. Actions marked **[IRREVERSIBLE / MUTATING]** alter real milk stock, customer ledgers, or cash/bank records — execute ONLY in an isolated staging/QA dairy with synthetic IDs (`DFARM_QA_<RUN_ID>`).

### 24.1 Read-Only / Preview Verification Steps (Safe)
1. **Dashboard Daily Operations (`GET /api/v1/dashboard/summary`):** Verify `Available Milk Tanks` (Liters usable & held), `Bulk Dispatch & Plant`, `Retail Milk Sales` (invoice vs actual receipts vs pending), and `Billing & Payout Status` (read-only). Confirm unavailable sections show `DATA UNAVAILABLE` / `—`, never silent `0`.
2. **Center Scoping:** Sign in as a `CENTER_MANAGER` assigned to Center A. Attempt to filter `/dashboard` or call `/api/v1/milk-inventory/tanks?centerId=<CENTER_B>` and confirm HTTP `403`.
3. **Bulk Buyers List & Rates (`/milk-sales` -> Plants & Unions tab):** Confirm `ACTIVE` vs `INACTIVE` badge display, default Cow/Buffalo rates, GST number, and verify consumer Milk Buyers live separately at `/customers/buyers` (role `MILK_BUYER`).
4. **Operational Reports (`/reports`):** Verify default date matches Dairy timezone (`Asia/Kolkata`), not UTC. Verify export/print buttons generate clean PDF/XLSX previews.

### 24.2 Bulk Buyer, Tanker Dispatch & Plant Acceptance Steps ([MUTATING])
1. **Create Bulk Buyer [MUTATING]:** Add a synthetic plant with Name, Type, Phone, Cow/Buffalo rates, GST, and Address. Click Save twice quickly -> confirm duplicate creation is blocked (`409 DUPLICATE_BULK_BUYER`).
2. **Deactivate / Reactivate Buyer [MUTATING]:** Toggle buyer to `INACTIVE`. Open `New Tanker Dispatch` and confirm the inactive buyer does NOT appear in the dropdown (and backend rejects API dispatch with `400`).
3. **Tanker Dispatch Stock Guard [MUTATING]:** On a center with an active `LITERS` tank, attempt dispatch with NO source tank and NO bypass reason -> confirm HTTP `400 SOURCE_TANK_REQUIRED`. Provide an explicit `stockBypassReason` (min 5 chars) -> confirm audited `BULK_DISPATCH_STOCK_BYPASS` log entry is recorded.
4. **Tracked Dispatch & Cancel Stock Restoration [MUTATING]:** Create a tracked dispatch selecting `sourceTankId` (and batch where applicable). Verify tank & batch decrease. Cancel the unsettled dispatch with a reason -> verify tank & batch stock are **restored** via compensating `REVERSAL` movement.
5. **Plant Acceptance & Shortage Invariant [MUTATING]:** Enter Accepted, Rejected, and Quality Deduction. Confirm UI displays live computed shortage (`Dispatched - Accepted - Rejected`). Verify `0.001 L` mismatch is rejected by the backend (`400`), and `Accepted + Rejected + Shortage = Dispatched` succeeds.

### 24.3 Milk Tank / Batch Inventory & Retail Sales Steps ([MUTATING])
1. **Tank Receipt & Double-Allocation Block [MUTATING]:** Receive verified morning collections into a `LITERS` tank. Retry receipt for the same date/shift -> verify duplicate allocation is blocked (`409`).
2. **Batch-Aware Transfer & Wastage [MUTATING]:** Select `sourceBatchId` in Transfer and `batchId` in Wastage/Hold modal. Confirm `All Milk Tanks Reconciled` stays green and `tankBatchDiscrepancy = 0`.
3. **Retail Sale & Refund Mode [MUTATING]:** Record Cash / Online / Bank Transfer / Credit Ledger sales. Confirm Retail table separates **Invoice** vs **Paid** vs **Due**. On Return, verify the refund mode matches the actual payment channel (never silently refunding Online/Bank sales as Cash unless selected).
4. **Responsive Layout & Permissions:** Test sidebar, mobile bottom nav (`< 1024px`), and role restrictions (`COLLECTION_OPERATOR`, `CENTER_MANAGER`, `DAIRY_ADMIN`, `DAIRY_OWNER`, `SUPER_ADMIN` blocked from tenant sales).
