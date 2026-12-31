# DFarm Super Admin — संपूर्ण Manual Test Cases (Standard Human QA Format)

**दस्तऐवज क्रमांक:** Document 4 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** सर्व Test Cases **`SOURCE VERIFIED`** कोडवर आधारित आहेत. सध्या सर्वांची स्थिती **`NOT RUN`** आहे (Human Tester ने execution करून Pass/Fail भरायचे).  
**Run Marker:** `DFARM_QA_MANUAL_<YYYYMMDD>_<MODULE>_<UNIQUE_ID>`

> [!IMPORTANT]
> कोणताही Test Case चालवण्याआधी खात्री करा की तुम्ही **isolated QA/Staging environment** किंवा **synthetic test records** वरच काम करत आहात. Live डेअरी, खरे पैसे, खरे शेतकरी किंवा खरा मोबाईल नंबर वापरू नका.

---

## एकूण Test Case विभागवार सारांश

| Module | Test ID Range | Types समाविष्ट | Count |
|---|---|---|---|
| Auth, Activation & Session | `TC-AUTH-001` – `TC-AUTH-012` | Positive, Negative, Boundary, Persistence, Security | 12 |
| Shell, Navigation & Dashboard | `TC-DSH-001` – `TC-DSH-006` | Positive, Negative, Responsive, Integration, Regression | 6 |
| Dairy Management & Lifecycle | `TC-DM-001` – `TC-DM-016` | Positive, Negative, Boundary, State, Persistence, Integration, Regression | 16 |
| DFarm Central Store Products | `TC-CS-001` – `TC-CS-009` | Positive, Negative, Boundary, Concurrency, Security | 9 |
| Central Store Orders & Policy | `TC-CO-001` – `TC-CO-008` | Positive, Negative, State, Integration, Persistence | 8 |
| Tenant Database Manager | `TC-DB-001` – `TC-DB-009` | Positive, Negative, Security, Persistence, Regression | 9 |
| Admin & Operator Mgmt | `TC-ADM-001` – `TC-ADM-005` | Positive, Negative, Permission, Boundary | 5 |
| Locations & Discovery | `TC-LOC-001` – `TC-LOC-004` | Positive, Negative, Boundary, Integration | 4 |
| Global Rate & FAT/SNF Policies | `TC-POL-001` – `TC-POL-007` | Positive, Negative, Boundary, State, Regression | 7 |
| Hardware Inventory | `TC-HW-001` – `TC-HW-006` | Positive, Negative, State, Integration | 6 |
| AMC & Service Management | `TC-AMC-001` – `TC-AMC-009` | Positive, Negative, Boundary, State, Integration, Security | 9 |
| Monitoring & Alerts | `TC-MON-001` – `TC-MON-004` | Positive, Negative, State, Integration | 4 |
| Support Queue & Access | `TC-SUP-001` – `TC-SUP-007` | Positive, Negative, State, Security, Integration | 7 |
| Reports, Audit, PA & Settings | `TC-RPT-001` – `TC-SET-002` | Positive, Negative, Security, Boundary, Regression | 7 |
| **एकूण Test Cases** | | | **109** |

---

## 1. Authentication, Activation & Session (`TC-AUTH-001` – `TC-AUTH-012`)

### `TC-AUTH-001` — Provisioned Super Admin OTP Login (Happy Path)
- **TEST ID:** `TC-AUTH-001`
- **MODULE:** Auth | **FUNCTION:** `SA-AUTH-001`, `SA-AUTH-002`
- **BUSINESS PURPOSE:** फक्त अधिकृत Super Admin लाच सुरक्षित OTP ने प्रवेश देणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Positive + Persistence
- **REQUIRED ROLE:** `SUPER_ADMIN` (unauthenticated → authenticated)
- **ENVIRONMENT:** Isolated QA/Staging (किंवा local test mode)
- **PRECONDITIONS:** Active `SUPER_ADMIN` record `users` मध्ये असावा व SMS gateway कार्यरत (किंवा test mode).
- **SYNTHETIC TEST DATA:** Authorized QA Super Admin mobile (`<QA_SA_MOBILE>`)
- **EXECUTION STEPS:**
  1. ब्राउझरमध्ये `/login` उघडा आणि `Platform Super Admin` हेडिंग दिसल्याची खात्री करा.
  2. `Provisioned Mobile Number` मध्ये `<QA_SA_MOBILE>` टाका आणि `Send Verification OTP` वर क्लिक करा.
  3. हिरवा संदेश आणि Step 2 (`6-Digit Verification Code`) आल्याची खात्री करा.
  4. SMS वर आलेला 6-digit OTP टाका आणि `Verify & Open Console` वर क्लिक करा.
  5. Dashboard (`/`) उघडल्यावर `F5` (Refresh) करा व DevTools → Application मध्ये `sessionStorage` व `localStorage` तपासा.
- **EXPECTED UI:** Dashboard उघडतो; Topbar मध्ये `Session: 23h 5Xm` व `Platform Authorized` दिसतो; refresh नंतरही लॉगिन टिकते.
- **EXPECTED API:** `POST /api/v1/auth/super-admin/otp/request` → `200` (production मध्ये `previewOtp` नसते); `POST /api/v1/auth/super-admin/otp/verify` → `200`; `GET /api/v1/auth/super-admin/me` → `200`.
- **EXPECTED DATABASE:** `otp_rate_limits` अपडेट, `admin_otp_challenges` मध्ये नवीन row नंतर `is_used=TRUE`, `used_at` सेट.
- **EXPECTED DOWNSTREAM EFFECT:** `POST /super-admin/events/ticket` → SSE `CONNECTED`; Shell badges लोड होतात.
- **EXPECTED AUDIT EVENT:** Auth login साठी वेगळा `platform_audit_logs` event नाही (`SOURCE VERIFIED`).
- **ACTUAL RESULT:** _________________ | **STATUS:** NOT RUN | **EVIDENCE:** _________________ | **DEFECT ID:** _______ | **TESTER REMARKS:** _________________

### `TC-AUTH-002` — Unregistered / Non-Platform Role OTP Login Blocked
- **TEST ID:** `TC-AUTH-002` | **MODULE:** Auth | **FUNCTION:** `SA-AUTH-001`
- **BUSINESS PURPOSE:** Dairy Admin, Operator किंवा Farmer यांनी Super Admin मध्ये घुसू नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Negative / Security | **REQUIRED ROLE:** Unauthenticated
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** एक active `PRIMARY_DAIRY_ADMIN` किंवा unregistered 10-digit नंबर.
- **SYNTHETIC TEST DATA:** `<QA_DAIRY_ADMIN_MOBILE>` व `9999900001` (unregistered)
- **EXECUTION STEPS:**
  1. `/login` उघडा.
  2. `<QA_DAIRY_ADMIN_MOBILE>` टाकून `Send Verification OTP` दाबा.
  3. त्रुटी संदेश तपासा व Step 2 उघडत नाही याची खात्री करा.
  4. `9999900001` साठी पुनरावृत्ती करा.
- **EXPECTED UI:** लाल error बॉक्स (`not authorized for Admin access` किंवा समतुल्य); Step 1 वरच राहते.
- **EXPECTED API:** दोन्ही वेळा `401` (`POST /auth/super-admin/otp/request`).
- **EXPECTED DATABASE:** कोणतेही `admin_otp_challenges` किंवा `otp_rate_limits` row तयार होत नाही.
- **EXPECTED DOWNSTREAM EFFECT:** कोणताही SMS जात नाही. **EXPECTED AUDIT EVENT:** None (backend warn log).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-003` — OTP Resend 60-Second Cooldown
- **TEST ID:** `TC-AUTH-003` | **MODULE:** Auth | **FUNCTION:** `SA-AUTH-001`, `SA-AUTH-003`
- **BUSINESS PURPOSE:** SMS flooding / abuse रोखणे.
- **RISK:** High | **TEST TYPE:** Boundary / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** आत्ताच यशस्वी OTP request झालेली असावी.
- **SYNTHETIC TEST DATA:** `<QA_SA_MOBILE>`
- **EXECUTION STEPS:**
  1. Step 1 मधून OTP मागवा.
  2. Step 2 मध्ये `Change` क्लिक करा.
  3. 10 सेकंदांत पुन्हा `Send Verification OTP` दाबा.
  4. 61 सेकंद थांबून पुन्हा `Send Verification OTP` दाबा.
- **EXPECTED UI:** पहिल्या retry वर `"Please wait Xs before requesting a new OTP."`; 61 सेकंदांनंतर यशस्वी.
- **EXPECTED API:** `400` cooldown मध्ये; 61s नंतर `200`.
- **EXPECTED DATABASE:** `otp_rate_limits.last_requested_at` फक्त यशस्वी request वर अपडेट.
- **EXPECTED DOWNSTREAM EFFECT:** जुनी OTP challenge `is_used=TRUE` होऊन निरुपयोगी होते. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-004` — Wrong OTP & 5-Attempt Lockout
- **TEST ID:** `TC-AUTH-004` | **MODULE:** Auth | **FUNCTION:** `SA-AUTH-002`
- **BUSINESS PURPOSE:** Brute-force OTP अंदाज रोखणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Security / Negative / Boundary | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** वैध OTP challenge तयार.
- **SYNTHETIC TEST DATA:** `000000` (5 वेळा), नंतर खरा OTP.
- **EXECUTION STEPS:**
  1. Step 2 वर 5 वेळा `000000` टाकून `Verify & Open Console` दाबा.
  2. 6 व्या प्रयत्नात खरा OTP टाकून submit करा.
- **EXPECTED UI:** 5 वेळा invalid error; 6 व्या वेळी `"Maximum OTP verification attempts exceeded"` किंवा invalid OTP error — लॉगिन होऊ नये!
- **EXPECTED API:** `POST /auth/super-admin/otp/verify` प्रत्येक वेळी `400`/`401` (लॉगिन नाकारले).
- **EXPECTED DATABASE:** `attempts = 5` नंतर `is_used = TRUE`.
- **EXPECTED DOWNSTREAM EFFECT:** कोणताही JWT दिला जात नाही. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-005` — Non-Numeric / Short OTP Input Validation
- **TEST ID:** `TC-AUTH-005` | **MODULE:** Auth | **FUNCTION:** `SA-AUTH-002`
- **BUSINESS PURPOSE:** फक्त 6 अंकी अंकच स्वीकारणे.
- **RISK:** Medium | **TEST TYPE:** Boundary | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Step 2 उघडा.
- **SYNTHETIC TEST DATA:** `12ab34`, `12345`, `1234567`
- **EXECUTION STEPS:** 1. OTP मध्ये `12ab34` पेस्ट करा. 2. `12345` देऊन submit करा. 3. `1234567` टाइप करा.
- **EXPECTED UI:** अक्षरे आपोआप काढली जातात (`1234`); कमाल 6 अंक (`maxLength=6`); 5 अंकांवर backend `400` नाकारतो.
- **EXPECTED API:** `12345` पाठवल्यास `400`. **EXPECTED DATABASE:** कोणताही बदल नाही. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-006` — Sign Out & Token Revocation Check
- **TEST ID:** `TC-AUTH-006` | **MODULE:** Auth | **FUNCTION:** `SA-AUTH-007`
- **BUSINESS PURPOSE:** Logout नंतर जुना JWT परत वापरला जाऊ नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Security / Persistence | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** लॉगिन केलेले असावे.
- **SYNTHETIC TEST DATA:** चालू session मधील JWT (copy फक्त तात्पुरता QA तपासणीसाठी; report मध्ये paste करू नका!).
- **EXECUTION STEPS:**
  1. Sidebar तळाशी `Sign Out` क्लिक करा.
  2. `/login` वर गेल्याची व `sessionStorage` रिकामा असल्याची खात्री करा.
  3. ब्राउझर Back दाबा किंवा थेट `/dairies` उघडा.
  4. Approved API client मधून जुना Bearer JWT वापरून `GET /api/v1/super-admin/dashboard/metrics` कॉल करा.
- **EXPECTED UI:** Back / थेट URL ने `/login` वर redirect.
- **EXPECTED API:** `POST /auth/logout` → `200`; जुन्या JWT ला `401 TOKEN_REVOKED`.
- **EXPECTED DATABASE:** `revoked_tokens` मध्ये access व refresh `jti` नोंद.
- **EXPECTED DOWNSTREAM EFFECT:** SSE बंद. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-007` — Automatic 401 Token Refresh & Expiry Fallback
- **TEST ID:** `TC-AUTH-007` | **MODULE:** Auth | **FUNCTION:** `SA-AUTH-006`
- **BUSINESS PURPOSE:** Access token संपल्यास user ला न त्रास देता refresh करणे व refresh पण संपल्यास सुरक्षित logout.
- **RISK:** High | **TEST TYPE:** Integration / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** चालू session.
- **SYNTHETIC TEST DATA:** Expired accessToken + valid refreshToken; नंतर invalid refreshToken.
- **EXECUTION STEPS:**
  1. DevTools द्वारे `sessionStorage` मधील `token` बदलून expired/invalid करा (refreshToken वैध ठेवा) व `/dairies` वर जा.
  2. Refresh यशस्वी होते का ते पहा.
  3. आता `token` आणि `refreshToken` दोन्ही अवैध करा व `/admins` वर जा.
- **EXPECTED UI:** केस 1 मध्ये डेटा लोड होतो; केस 2 मध्ये `/login` वर redirect.
- **EXPECTED API:** केस 1: `401` → `POST /auth/refresh-token` (`200`) → retry (`200`). केस 2: refresh `401/403` → `auth-expired` event.
- **EXPECTED DATABASE:** Read-only verify. **EXPECTED DOWNSTREAM EFFECT:** Session storage स्वच्छ. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-008` — Activation Page Without Token / Only `dairyCode`
- **TEST ID:** `TC-AUTH-008` | **MODULE:** Activation | **FUNCTION:** `SA-AUTH-009`
- **BUSINESS PURPOSE:** फक्त `dairyCode` वापरून कोणीही दुसऱ्याचे account activate करू नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Security / Negative | **REQUIRED ROLE:** Public
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** कोणतीही QA dairy असावी.
- **SYNTHETIC TEST DATA:** `/activate` आणि `/activate?dairyCode=DF-PUN-1234`
- **EXECUTION STEPS:** 1. `/activate` उघडा. 2. `/activate?dairyCode=DF-PUN-1234` उघडा.
- **EXPECTED UI:** `"Invalid Activation Link"` / `"Activation Link Unrecognized"` आणि संपूर्ण लिंक वापरण्याची सूचना.
- **EXPECTED API:** UI कोणताही `dairyCode`-only validate कॉल करत नाही; थेट API कॉल केल्यास `400 MISSING_TOKEN`.
- **EXPECTED DATABASE:** कोणताही बदल नाही. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-009` — Activation Valid Token → OTP → Success & Replay Block
- **TEST ID:** `TC-AUTH-009` | **MODULE:** Activation | **FUNCTION:** `SA-AUTH-009`–`011`
- **BUSINESS PURPOSE:** खऱ्या email लिंक व मोबाइल OTP द्वारे Primary Admin 2FA सक्रिय करणे व replay रोखणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Positive + State Transition + Negative | **REQUIRED ROLE:** Public (Email token धारक)
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `DFARM_QA_MANUAL_` डेअरी नुकतीच तयार, `primary_admin_activated=FALSE`, वैध email लिंक प्राप्त.
- **SYNTHETIC TEST DATA:** `<QA_ACTIVATION_URL>`, `<QA_ADMIN_OTP>`
- **EXECUTION STEPS:**
  1. लिंक उघडा → `Genuine Invitation Verified` व masked email/mobile तपासा.
  2. `Send Verification OTP` दाबा.
  3. 6-digit OTP टाका (checkbox unchecked ठेवा) → Activate बटण disabled असल्याची खात्री करा.
  4. Confirmation checkbox तपासा → `Confirm & Activate Dairy Admin Account` दाबा.
  5. यश स्क्रीनवरील `Operational Readiness: 50%` आणि `Proceed to Dairy Admin Login` लिंक तपासा.
  6. तोच `/activate?token=...` URL पुन्हा उघडा.
- **EXPECTED UI:** पहिल्यांदा यश व 50% badge; दुसऱ्यांदा `"Invitation Already Used"` / `"Account Already Active"`.
- **EXPECTED API:** `GET /invitations/validate` (`VALID`), `POST /invitations/otp/request` (`200`), `POST /invitations/activate` (`200`); replay वर `400 ALREADY_CONSUMED`.
- **EXPECTED DATABASE:** `dairy_admin_invitations.status='CONSUMED'`, `users.status='ACTIVE'`, `organizations.primary_admin_activated=TRUE`, Tenant DB user mirror `ACTIVE`.
- **EXPECTED DOWNSTREAM EFFECT:** Super Admin `/dairies/:id` वर Readiness `50%`; Primary Admin आता Dairy Admin Portal लॉगिन करू शकतो. **EXPECTED AUDIT EVENT:** SSE `DAIRY_ACTIVATED` (note: `/activate` route `platform_audit_logs` मध्ये नोंद टाकत नाही — gap).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-010` — Revoked (Superseded) & Expired Activation Link
- **TEST ID:** `TC-AUTH-010` | **MODULE:** Activation | **FUNCTION:** `SA-AUTH-009`, `SA-DM-016`
- **BUSINESS PURPOSE:** Resend नंतर जुनी लिंक त्वरित बंद होणे.
- **RISK:** High | **TEST TYPE:** State Transition / Security | **REQUIRED ROLE:** `SUPER_ADMIN` → Public
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Pending QA डेअरी व जुनी लिंक.
- **SYNTHETIC TEST DATA:** Old Link #1, Resend नंतर New Link #2.
- **EXECUTION STEPS:** 1. `/dairies/:id` → `Admin` tab → `Resend Email`. 2. Old Link #1 ब्राउझरमध्ये उघडा. 3. New Link #2 उघडा.
- **EXPECTED UI:** Old Link #1 → `"Superseded Invitation Link"` (`INVITATION_REVOKED`). New Link #2 → `"Genuine Invitation Verified"`.
- **EXPECTED API:** Old: `400 INVITATION_REVOKED`; New: `200 VALID`.
- **EXPECTED DATABASE:** Old row `status='REVOKED'`, `revoked_reason='Replaced by fresh invitation resend'`; New row `PENDING`.
- **EXPECTED DOWNSTREAM EFFECT:** `/admins` मध्ये नवीन `invitationSentAt`. **EXPECTED AUDIT EVENT:** None (resend gap).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-011` — Public Privacy Policy Routes (`/privacy`, `/privacy-policy`)
- **TEST ID:** `TC-AUTH-011` | **MODULE:** Public | **FUNCTION:** `SA-AUTH-012`
- **BUSINESS PURPOSE:** लॉगिनशिवाय Privacy Policy वाचता येणे (OAuth/Play Store compliance).
- **RISK:** Low | **TEST TYPE:** Positive | **REQUIRED ROLE:** Public | **ENVIRONMENT:** QA/Staging
- **PRECONDITIONS:** Logout स्थिती. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `/privacy` उघडा. 2. `/privacy-policy` उघडा. 3. `Console Login` क्लिक करा.
- **EXPECTED UI:** दोन्हीवर `Privacy Policy` दिसते; `Console Login` → `/login`.
- **EXPECTED API:** None. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-AUTH-012` — Realtime SSE Ticket Security (No Raw JWT in URL)
- **TEST ID:** `TC-AUTH-012` | **MODULE:** Auth / Realtime | **FUNCTION:** `SA-AUTH-008`
- **BUSINESS PURPOSE:** URL query मध्ये लांब मुदतीचा access token लिक होऊ नये.
- **RISK:** High | **TEST TYPE:** Security | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging
- **PRECONDITIONS:** Authenticated session; DevTools Network उघडा.
- **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:**
  1. Page refresh करा आणि Network → EventStream तपासा.
  2. `POST /super-admin/events/ticket` आणि `GET /super-admin/events?ticket=...` तपासा.
  3. Approved client मधून `GET /api/v1/super-admin/events?token=<JWT>` कॉल करा.
- **EXPECTED UI:** Normal load, 60s fallback polling सुरू होऊ नये.
- **EXPECTED API:** EventSource URL मध्ये फक्त short-lived `ticket=`; `?token=` ला `400 EXPOSED_QUERY_TOKEN_FORBIDDEN`.
- **EXPECTED DATABASE:** None (`SseTicketService` / ticket table). **EXPECTED DOWNSTREAM EFFECT:** Live updates चालू. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 2. Shell & Dashboard (`TC-DSH-001` – `TC-DSH-006`)

### `TC-DSH-001` — All 8 KPI Cards Display & Navigation Links
- **TEST ID:** `TC-DSH-001` | **MODULE:** Dashboard | **FUNCTION:** `SA-DSH-001`
- **BUSINESS PURPOSE:** प्रत्येक KPI कार्डने खरा आकडा दाखवून योग्य पेज उघडणे.
- **RISK:** High | **TEST TYPE:** Positive / Integration | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** किमान 1 सक्रिय डेअरी, 1 hardware, 1 AMC असावेत.
- **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `/` उघडा. 2. सर्व 8 कार्ड्सच्या संख्या लिहून घ्या. 3. एकेक कार्ड क्लिक करून target URL तपासा (`Total Dairies`→`/dairies`, `Onboarding Pipeline`→`/dairies?status=draft_onboarding`, `Hardware`→`/hardware`, `Sync Health`→`/alerts`, `AMC`→`/amc`, `Global Policies`→`/policies/rate`, `Diagnostic Support`→`/support-access`, `Primary Admins`→`/admins`).
- **EXPECTED UI:** संख्या वास्तविक याद्यांशी जुळाव्यात; सर्व routes बरोबर उघडाव्यात.
- **EXPECTED API:** `GET /super-admin/dashboard/metrics` (`200`).
- **EXPECTED DATABASE:** Read-only counts (`DF-PLATFORM` वगळून).
- **EXPECTED DOWNSTREAM EFFECT:** **लक्ष द्या:** `Onboarding Pipeline` > 0 असताना `/dairies?status=draft_onboarding` वर 0rows दिसू शकतात (confirmed mismatch bug!).
- **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DSH-002` — Dashboard Charts & Empty/Data States
- **TEST ID:** `TC-DSH-002` | **MODULE:** Dashboard | **FUNCTION:** `SA-DSH-002`, `SA-DSH-003`
- **BUSINESS PURPOSE:** Onboarding growth आणि state distribution बरोबर दाखवणे.
- **RISK:** Medium | **TEST TYPE:** Positive | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Authenticated. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `/` वर दोन्ही charts चे hover tooltips तपासा. 2. राज्यानुसार संख्या `/dairies` शी जुळवा.
- **EXPECTED UI:** Real डेटा किंवा clean empty state (`No dairy onboarding history yet` / `No geographic footprint yet`).
- **EXPECTED API:** `GET /super-admin/dashboard/analytics` (`200`; `syncLatencyTrend: []`).
- **EXPECTED DATABASE:** Read-only `organizations` group-by. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DSH-003` — Dashboard DatabaseErrorBanner & Retry All
- **TEST ID:** `TC-DSH-003` | **MODULE:** Dashboard | **FUNCTION:** `SA-DSH-007`
- **BUSINESS PURPOSE:** DB/API error आल्यास खोटे `0` न दाखवता प्रामाणिक error आणि Retry देणे.
- **RISK:** High | **TEST TYPE:** Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** DevTools Network block/throttling वापरून तात्पुरता `/dashboard/metrics` ब्लॉक करा.
- **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `/super-admin/dashboard/metrics` block करून `/` reload करा. 2. Metrics वर `—` / `UNAVAILABLE` आणि `DatabaseErrorBanner` दिसतो का पहा. 3. Block काढा आणि `Retry` दाबा.
- **EXPECTED UI:** Error banner दिसतो; खोटे `0` दिसत नाही; `Retry` नंतर सर्व आकडे येतात.
- **EXPECTED API:** Retry नंतर 5 dashboard requests `200`. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DSH-004` — All 17 Sidebar Menus & Mobile Drawer Responsive Check
- **TEST ID:** `TC-DSH-004` | **MODULE:** Shell | **FUNCTION:** `SA-SHL-001`, `SA-SHL-002`
- **BUSINESS PURPOSE:** सर्व मेनू अचूक उघडतात व मोबाईलवर UI तुटत नाही.
- **RISK:** Medium | **TEST TYPE:** Positive / UI / Responsive | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Logged in. **SYNTHETIC TEST DATA:** Viewports: `1440x900`, `768x1024`, `390x844`
- **EXECUTION STEPS:** 1. Desktop वर सर्व 17 sidebar links क्लिक करा. 2. `390x844` वर Hamburger दाबून menu उघडा, लिंक निवडा, drawer आपोआप बंद होतो का पहा. 3. `768x1024` वर backdrop क्लिक करून बंद करा.
- **EXPECTED UI:** कोणताही blank screen / crash / horizontal overflow नाही; active link highlight (#FFE9DC / #FF6A00).
- **EXPECTED API:** प्रत्येक पेजचे `GET` calls `200`. **EXPECTED DATABASE:** Read-only. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DSH-005` — Catch-All Route Fallback (`/does-not-exist`)
- **TEST ID:** `TC-DSH-005` | **MODULE:** Shell | **FUNCTION:** `SA-SHL-006`
- **BUSINESS PURPOSE:** चुकीच्या URL वर तुटलेला 404 screen न येता सुरक्षित redirect होणे.
- **RISK:** Low | **TEST TYPE:** Negative | **REQUIRED ROLE:** Both (logged-in व logged-out)
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** N/A | **SYNTHETIC TEST DATA:** `/unknown-qa-path-999`
- **EXECUTION STEPS:** 1. Logged-in असताना `/unknown-qa-path-999` उघडा. 2. Logout करून पुन्हा उघडा.
- **EXPECTED UI:** Logged-in → `/`; Logged-out → `/login`. **EXPECTED API:** None. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DSH-006` — Topbar Alerts Bell & Active Support Pulse Banner
- **TEST ID:** `TC-DSH-006` | **MODULE:** Shell | **FUNCTION:** `SA-SHL-004`, `SA-SHL-005`
- **BUSINESS PURPOSE:** Open alerts व active support session चे तात्काळ दृश्य संकेत.
- **RISK:** Medium | **TEST TYPE:** Integration | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** किमान 1 open alert. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. Topbar Bell icon वरची संख्या `/alerts?status=open` शी जुळवा. 2. Bell क्लिक करून `/alerts` उघडा.
- **EXPECTED UI:** लाल badge संख्या exact जुळते; क्लिकने `/alerts` उघडतो.
- **EXPECTED API:** `GET /super-admin/alerts?status=open`. **EXPECTED DATABASE:** Read-only. **EXPECTED DOWNSTREAM EFFECT:** Alert ack/resolve केल्यावर badge संख्या कमी. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 3. Dairy Management & Lifecycle (`TC-DM-001` – `TC-DM-016`)

### `TC-DM-001` — Create Dairy Full End-to-End (`hasOwnShop=YES`, Capture Config, Provisioning)
- **TEST ID:** `TC-DM-001` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-002`, `003`, `004`
- **BUSINESS PURPOSE:** नवीन डेअरी तयार करून physical DB, Main Center, Primary Admin, `hasOwnShop` आणि measurement config एकत्र सेट करणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Positive + Integration + Persistence
- **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** Isolated QA/Staging (Dedicated Test DB)
- **PRECONDITIONS:** अद्वितीय QA नाव, email आणि mobile तयार.
- **SYNTHETIC TEST DATA:** Name: `DFARM_QA_MANUAL_20261231_DM_01`, Phone: `02026001122`, Email: `<qa-alias-1>`, Address: `Plot 12, QA Industrial Road`, District: `Pune`, State: `Maharashtra`, Pincode: `411001`, `hasOwnShop`: `YES`, Timezone: `Asia/Kolkata`, Morning: `5`–`14`, SNF Enabled+Required, Degree Enabled, Admin Name: `QA Primary One`, Admin Mobile: `<unused-qa-mobile-1>`.
- **EXECUTION STEPS:**
  1. `/dairies` → `Create New Dairy` क्लिक करा.
  2. Step 1 मधील सर्व वरील माहिती भरा, `YES – Dairy-Owned Shop` निवडा, `Next: Assign Primary Admin` दाबा.
  3. Step 2 मध्ये Admin नाव व mobile भरा; `Provision Dairy & Dispatch Invite` दाबा आणि 60s पर्यंत वाट पहा.
  4. Step 3 वर Dairy Code (`DF-PUN-xxxx`), `Tenant DB & Center Setup`, `Invitation Delivery`, `hasOwnShop: YES – Dairy-Owned Shop` तपासा.
  5. `Done & View Directory` दाबा आणि `F5` करा.
  6. अनुक्रमे `/admins`, `/databases?dairyId=<id>`, `/locations`, `/audit` तपासा.
- **EXPECTED UI:** Step 3 मध्ये सर्व तपशील बरोबर; `/dairies` मध्ये नवीन डेअरी दिसते; Readiness `25%`.
- **EXPECTED API:** `POST /api/v1/dairies` → `201 Created`.
- **EXPECTED DATABASE:** Control DB: `organizations` (`ACTIVE`, `primary_admin_activated=FALSE`, `has_own_shop=TRUE`), `dairy_centers` (`C-01`), `users` (`INACTIVE`), `user_center_assignments`, `dairy_admin_invitations` (SHA-256 hash), `dairy_measurement_configs`, `dairy_database_mappings` (`ACTIVE`); Tenant DB तयार + 65 migrations + `C-01` + `measurement_configs`.
- **EXPECTED DOWNSTREAM EFFECT:** `/admins` मध्ये `pending_verification`; `/locations` मध्ये pin असल्यास `Discovery Active`; Dashboard `Total Dairies` +1.
- **EXPECTED AUDIT EVENT:** `platform_audit_logs` मध्ये `DAIRY_CREATED` (`hasOwnShop: true`).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-002` — Create Dairy with `hasOwnShop=NO` (Must NOT Block Milk Sales)
- **TEST ID:** `TC-DM-002` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-002`, `003`
- **BUSINESS PURPOSE:** `hasOwnShop=NO` असणारी डेअरी फक्त अतिरिक्त शॉप उत्पादनांसाठी DFarm Central Store वापरते; दूध विक्री सुरूच राहते.
- **RISK:** High | **TEST TYPE:** Positive + Regression | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** अद्वितीय QA डेटा.
- **SYNTHETIC TEST DATA:** Name: `DFARM_QA_MANUAL_20261231_DM_02`, `hasOwnShop`: `NO`
- **EXECUTION STEPS:** 1. Create Dairy Wizard मध्ये `NO – DFarm Store Only` निवडा. 2. पूर्ण Create करा. 3. Step 3 वर `NO – DFarm Store Only` तपासा. 4. API `GET /dairies/:id` मध्ये `hasOwnShop: false` तपासा.
- **EXPECTED UI:** Step 3 मध्ये `NO – DFarm Store Only`. **EXPECTED API:** `201` (`dairy.hasOwnShop: false`).
- **EXPECTED DATABASE:** `organizations.has_own_shop = FALSE`.
- **EXPECTED DOWNSTREAM EFFECT:** पुढे Dairy Admin Portal मध्ये तपासल्यास Cow/Buffalo milk sales उपलब्ध राहतात (non-milk Dairy Store बंद राहतो — `SOURCE VERIFIED` in `082`). **EXPECTED AUDIT EVENT:** `DAIRY_CREATED` (`hasOwnShop: false`).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-003` — `hasOwnShop` Unselected Validation (Mandatory Choice)
- **TEST ID:** `TC-DM-003` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-002`
- **BUSINESS PURPOSE:** जुन्या/चुकलेल्या default मुळे चुकीचे shop config जाऊ नये.
- **RISK:** High | **TEST TYPE:** Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Wizard Step 1 उघडा.
- **SYNTHETIC TEST DATA:** सर्व Step 1 fields वैध, पण `hasOwnShop` निवडू नका.
- **EXECUTION STEPS:** 1. Step 1 भरा, `YES`/`NO` ला हात लावू नका. 2. `Next: Assign Primary Admin` दाबा.
- **EXPECTED UI:** `"Please select whether this Dairy has its own shop."` error आणि Step 2 उघडत नाही.
- **EXPECTED API:** Request जात नाही (backend ही `400 SHOP_CONFIG_REQUIRED` ने ब्लॉक करतो). **EXPECTED DATABASE:** No write. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-004` — Duplicate Dairy Name / Admin Mobile / Email (`409 Conflict`)
- **TEST ID:** `TC-DM-004` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-003`
- **BUSINESS PURPOSE:** एकच डेअरी किंवा Primary Admin दोनदा नोंदवला जाऊ नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-DM-001` ची डेअरी अस्तित्वात असावी.
- **SYNTHETIC TEST DATA:** `DFARM_QA_MANUAL_20261231_DM_01` (case बदलून `dfarm_qa_manual_...`)
- **EXECUTION STEPS:** 1. त्याच नावाने नवीन डेअरी submit करा. 2. Error व `"Open Existing Dairy in Directory"` बटण तपासा. 3. बटण क्लिक करून अस्तित्वातील डेअरी उघडते का पहा. 4. नवीन नाव पण त्याच Admin Mobile ने पुन्हा submit करा.
- **EXPECTED UI:** Case 1: 409 error + `Open Existing Dairy in Directory` बटण. Case 4: conflict error संदेश.
- **EXPECTED API:** `POST /api/v1/dairies` → `409`. **EXPECTED DATABASE:** कोणतेही duplicate record नाही. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-005` — Step 1 Form Field Boundaries (Name, Phone, Email, Pincode, Mobile)
- **TEST ID:** `TC-DM-005` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-002`, `003`
- **BUSINESS PURPOSE:** अयोग्य संपर्क किंवा पत्ता जतन होऊ नये.
- **RISK:** Medium | **TEST TYPE:** Boundary / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Wizard उघडा.
- **SYNTHETIC TEST DATA:** Name `AB` (2 chars), 81-char name, Email `invalid@`, Pincode `011001` (starts with 0) / `41100`, Address `1234`, Mobile `5822098765` (starts with 5).
- **EXECUTION STEPS:** एकेक चुकीची value टाकून `Next` (व Step 2 मध्ये `Provision`) दाबा आणि error message तपासा.
- **EXPECTED UI:** प्रत्येक फील्डखाली नेमका Zod validation error; submit ब्लॉक.
- **EXPECTED API:** कोणतीही request जात नाही. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-006` — Direct Super Admin Activation (Root Override)
- **TEST ID:** `TC-DM-006` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-014`
- **BUSINESS PURPOSE:** Email/SMTP अडचण असल्यास Super Admin थेट Primary Admin सक्रिय करू शकणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Positive + Integration | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Pending `DFARM_QA_MANUAL_` डेअरी (`primary_admin_activated=FALSE`).
- **SYNTHETIC TEST DATA:** `TC-DM-002` ची डेअरी.
- **EXECUTION STEPS:** 1. `/dairies/:id` उघडा → `Activate Admin` क्लिक करा. 2. `Direct Activate (Root Override)` दाबा. 3. Success banner तपासा, modal बंद करून `F5` करा.
- **EXPECTED UI:** Readiness `25%` → `50%`; badge `Active`; Activation banner नाहीसा.
- **EXPECTED API:** `POST /api/v1/dairies/:id/activate-admin` → `200`.
- **EXPECTED DATABASE:** `users.status='ACTIVE'`, `organizations.primary_admin_activated=TRUE`, `dairy_admin_invitations.status='CONSUMED'`, Tenant DB user mirror `ACTIVE`.
- **EXPECTED DOWNSTREAM EFFECT:** `/admins` मध्ये `verified`/`active`; Dairy Admin Portal लॉगिन शक्य. **EXPECTED AUDIT EVENT:** `PRIMARY_ADMIN_ACTIVATED_BY_SUPER_ADMIN`.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-007` — Suspend Dairy Mandatory Reason Validation (<10 chars)
- **TEST ID:** `TC-DM-007` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-008`
- **BUSINESS PURPOSE:** कारणाशिवाय कोणतीही डेअरी सस्पेंड करता येऊ नये.
- **RISK:** High | **TEST TYPE:** Boundary / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Active QA डेअरी.
- **SYNTHETIC TEST DATA:** `"test"` (4 chars), `"123456789"` (9 chars), `"QA reason 10+"` (13 chars).
- **EXECUTION STEPS:** 1. `Suspend Dairy` उघडा. 2. 9 chars टाकून `Confirm Suspension` बटण disabled असल्याची खात्री करा. 3. Backend ला थेट `short` पाठवून `400 SUSPENSION_REASON_REQUIRED` तपासा.
- **EXPECTED UI:** 10 पेक्षा कमी अक्षरांवर बटण disabled. **EXPECTED API:** `400 SUSPENSION_REASON_REQUIRED`. **EXPECTED DATABASE:** Status `ACTIVE` च राहतो. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-008` — Suspend Active Dairy & Verify Downstream Blocks
- **TEST ID:** `TC-DM-008` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-008`
- **BUSINESS PURPOSE:** सस्पेंड केलेल्या डेअरीचा वापर ताबडतोब थांबवून डेटा अबाधित ठेवणे.
- **RISK:** Critical (P0) | **TEST TYPE:** State Transition + Integration + Persistence
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Active QA डेअरी (`TC-DM-002`) जी `TC-DM-006` मध्ये active admin झाली.
- **SYNTHETIC TEST DATA:** Reason: `DFARM_QA_MANUAL_20261231_SUSPEND_CHECK_01`
- **EXECUTION STEPS:** 1. `/dairies/:id` → `Suspend Dairy` → reason टाकून `Confirm Suspension`. 2. `F5` करा आणि लाल बॅनरवरील तारीख/कारण तपासा (Known Bug check!). 3. `/locations` व `GET /dairies/nearby` तपासा. 4. `GET /dairies/:id/entitlement` तपासा. 5. `/audit` तपासा. 6. `/hardware` मधून या डेअरीला device allocate करण्याचा प्रयत्न करा.
- **EXPECTED UI:** Badge `Suspended`; `/locations` मध्ये `Hidden from App`. *(Known Defect: Detail बॅनरवर तारीख `—` व कारण रिकामे दिसेल!)*
- **EXPECTED API:** `POST /dairies/:id/suspend` → `200`; `/entitlement` → `amcStatus: 'SUSPENDED'`, `collectionAccess: 'BLOCKED'`, `dairyAdminAccess: 'BLOCKED'`; Hardware assign → `400`.
- **EXPECTED DATABASE:** `organizations.status='SUSPENDED'`; Tenant DB अबाधित.
- **EXPECTED DOWNSTREAM EFFECT:** Dairy Admin OTP login बंद; nearby मधून बाहेर; Dashboard `Suspended` +1; SSE `DAIRY_SUSPENDED`.
- **EXPECTED AUDIT EVENT:** `DAIRY_SUSPENDED` (यामध्ये `details.reason` अचूक दिसले पाहिजे).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-009` — Reactivate Suspended Dairy
- **TEST ID:** `TC-DM-009` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-009`
- **BUSINESS PURPOSE:** आढावा पूर्ण झाल्यावर डेअरी पुन्हा सुरू करणे.
- **RISK:** High | **TEST TYPE:** State Transition + Integration
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-DM-008` मधील suspended QA डेअरी.
- **SYNTHETIC TEST DATA:** Note: `DFARM_QA_MANUAL_20261231_REACTIVATE_OK`
- **EXECUTION STEPS:** 1. `/dairies/:id` → `Reactivate Dairy` → Note टाका → `Authorize Reactivation`. 2. `F5`, `/locations`, `/audit`, `/dairies/:id/entitlement` तपासा.
- **EXPECTED UI:** Badge `Active`; लाल बॅनर गायब; `/locations` मध्ये (pin असल्यास) `Discovery Active`.
- **EXPECTED API:** `POST /dairies/:id/reactivate` → `200`.
- **EXPECTED DATABASE:** `organizations.status='ACTIVE'`. **EXPECTED DOWNSTREAM EFFECT:** Admin login पुन्हा सुरू; SSE `DAIRY_REACTIVATED`. **EXPECTED AUDIT EVENT:** `DAIRY_REACTIVATED`.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-010` — Platform Federation (`DF-PLATFORM`) Protection Guard
- **TEST ID:** `TC-DM-010` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-008`, `009`, `010`
- **BUSINESS PURPOSE:** केंद्रीय प्लॅटफॉर्म डेअरी चुकूनही suspend/delete होऊ नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Security / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Approved API client.
- **SYNTHETIC TEST DATA:** Org ID: `00000000-0000-0000-0000-000000000001`, code: `DF-PLATFORM`
- **EXECUTION STEPS:** 1. `/dairies` यादीत `DF-PLATFORM` दिसत नाही याची खात्री करा. 2. API द्वारे suspend, reactivate व deprovision कॉल करा.
- **EXPECTED UI:** यादीत दिसत नाही. **EXPECTED API:** तिन्ही वेळा `403 PLATFORM_ORG_FORBIDDEN`. **EXPECTED DATABASE:** कोणताही बदल नाही. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-011` — Deprovision Confirmation Code Guard & Permanent Delete (Synthetic Only!)
- **TEST ID:** `TC-DM-011` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-010`
- **BUSINESS PURPOSE:** चुकीने delete होण्यापासून वाचवणे व QA डेअरी सुरक्षितपणे साफ करणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Negative + Positive + Persistence + Integration
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** Dedicated QA/Staging **ONLY**
- **PRECONDITIONS:** फक्त disposable `DFARM_QA_MANUAL_` डेअरी (अन्य दुसरी डेअरी सुरक्षित ठेवा).
- **SYNTHETIC TEST DATA:** चुकीचा कोड `WRONG-123`, नंतर exact QA dairy code.
- **EXECUTION STEPS:**
  1. `Delete Dairy` उघडा.
  2. `WRONG-123` टाका → `Permanently Drop Database & Delete` बटण disabled असल्याची खात्री करा.
  3. Exact QA dairy code टाका आणि कारण लिहून submit करा.
  4. `/dairies` वर redirect होऊन ती डेअरी गायब झाली आहे का पहा; `F5` करा.
  5. दुसरी QA डेअरी उघडून तिचा डेटा अबाधित असल्याची खात्री करा.
- **EXPECTED UI:** चुकीच्या कोडवर बटण disabled; अचूक कोडवर delete होऊन यादीतून गायब.
- **EXPECTED API:** चुकीचा कोड API: `400 CONFIRMATION_CODE_MISMATCH`; रिकामा: `400 CONFIRMATION_CODE_REQUIRED`; योग्य: `200`.
- **EXPECTED DATABASE:** Physical tenant DB dropped; `dairy_database_mappings`/`customer_dairy_memberships`/`users` काढले; `organizations.status='INACTIVE'`, `code='DEL_<hex>'`; `global_customer_identities` सुरक्षित.
- **EXPECTED DOWNSTREAM EFFECT:** `/admins` मधून काढले; SSE `DAIRY_DEPROVISIONED`. **EXPECTED AUDIT EVENT:** (Gap: route थेट `platform_audit_logs` मध्ये `reason` नोंदवत नाही).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-012` — Dairy Detail Tenant Config Save & Known Unpersisted Fields Verification
- **TEST ID:** `TC-DM-012` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-018`
- **BUSINESS PURPOSE:** Timezone, shift hours व measurement config persist होतात का आणि कोणते fields ignore होतात (bug verify) ते तपासणे.
- **RISK:** High | **TEST TYPE:** Positive + Regression + Persistence
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Active QA डेअरी.
- **SYNTHETIC TEST DATA:** Timezone: `Asia/Kolkata`, Morning: `6`–`13`, Degree: Enabled=true, Locale: `mr-IN`, SMS Alerts checkbox: OFF.
- **EXECUTION STEPS:**
  1. `/dairies/:id` → `Tenant Configuration` tab.
  2. वरील बदल करा व `Save Configuration Changes` दाबा.
  3. Network payload (`PATCH /dairies/:id/config`) तपासा.
  4. `F5` करून परत `Tenant Configuration` tab उघडा आणि प्रत्येक मूल्य तपासा.
  5. `/audit` तपासा.
- **EXPECTED UI:** Shift hours (`6`, `13`) आणि Degree Enabled टिकून राहतील. **Known Bug Observe:** `Locale` पुन्हा `en-IN` होईल, `SMS Alerts` पुन्हा `ON` होईल आणि `/audit` मध्ये कोणतीही नोंद नसेल!
- **EXPECTED API:** `PATCH /dairies/:id/config` (`200`) payload मध्ये फक्त `timezone`, `morningShiftStartHour`, `morningShiftEndHour`, `measurementConfig`, `actorId` जातात.
- **EXPECTED DATABASE:** `organizations` (shift/tz), `dairy_measurement_configs` (नवीन version!).
- **EXPECTED DOWNSTREAM EFFECT:** Collection App ला नवीन capture toggles/shift लागू. **EXPECTED AUDIT EVENT:** सध्या नाही (Known Defect).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-013` — Dairy Config Invalid Shift Hours Boundary (`start >= end`)
- **TEST ID:** `TC-DM-013` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-018`
- **BUSINESS PURPOSE:** चुकीचे shift तास जतन होऊ नयेत.
- **RISK:** Medium | **TEST TYPE:** Boundary / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** QA डेअरी config tab.
- **SYNTHETIC TEST DATA:** Start `15`, End `10` (आणि `14` / `14`).
- **EXECUTION STEPS:** Start `15`, End `10` टाकून `Save Configuration Changes` दाबा.
- **EXPECTED UI:** Backend error (टीप: UI मध्ये config error banner दिसतो का हे विशेष तपासा — **potential UX gap**!).
- **EXPECTED API:** `400` (`start < end`). **EXPECTED DATABASE:** जुने मूल्य अबाधित. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-014` — Dairy Directory Search, Status & State Filter Interaction
- **TEST ID:** `TC-DM-014` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-001`
- **BUSINESS PURPOSE:** Filter केल्यावर इतर राज्यांचे options गायब होऊ नयेत (`knownStates` preservation).
- **RISK:** Low | **TEST TYPE:** Positive / Regression | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** किमान 2 राज्यांतील डेअरी.
- **SYNTHETIC TEST DATA:** First state, नंतर second state.
- **EXECUTION STEPS:** 1. `All States` मधून एक राज्य निवडा. 2. Dropdown पुन्हा उघडून इतर राज्ये अजून दिसतात का ते पहा. 3. Search मध्ये डेअरी कोड टाकून 500ms वाट पहा.
- **EXPECTED UI:** इतर राज्यांचे options जपून राहतात; search debounce नंतर अचूक परिणाम.
- **EXPECTED API:** `GET /dairies?search=...&status=...&state=...`. **EXPECTED DATABASE:** Read-only. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-015` — Transfer Admin Disabled (`SA-BUG-015`)
- **TEST ID:** `TC-DM-015` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-020`
- **BUSINESS PURPOSE:** अपूर्ण endpoint असलेले बटण वापरकर्ता दाबू शकू नये.
- **RISK:** Low | **TEST TYPE:** Negative / Regression | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** QA डेअरी. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `/dairies/:id` मधील `Transfer Admin` व `Admin` tab मधील `Initiate Ownership Transfer` बटणे तपासा. 2. `/admins` मधील `Transfer` बटण तपासा.
- **EXPECTED UI:** सर्व बटणे `disabled` व tooltip `SA-BUG-015`. **EXPECTED API:** None. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DM-016` — Create Dairy Modal Close & Reopen Default Check (Bug Verify)
- **TEST ID:** `TC-DM-016` | **MODULE:** Dairy Mgmt | **FUNCTION:** `SA-DM-002`
- **BUSINESS PURPOSE:** Modal बंद करून पुन्हा उघडल्यावर defaults बदलत नाहीत याची तपासणी.
- **RISK:** Medium | **TEST TYPE:** Regression / Persistence | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `/dairies` वर असावे. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `Create New Dairy` उघडा → `Evening Cutover Hr` व `SNF Require Input` नोंदवा (`14`, `checked`). 2. Modal बंद करा (`X`). 3. पुन्हा `Create New Dairy` उघडा आणि तेच दोन्ही values तपासा.
- **EXPECTED UI:** *(Known Source Bug: reopen वर `13` व `unchecked` होतात — Defect Verify करा!)* **EXPECTED API:** None. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 4. DFarm Central Store Products (`TC-CS-001` – `TC-CS-009`)

### `TC-CS-001` — Create Central Store Product (with Opening Stock = 0 Auto Out-of-Stock)
- **TEST ID:** `TC-CS-001` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-003`
- **BUSINESS PURPOSE:** स्टॉक `0` असताना उत्पादन `AVAILABLE` दाखवून फसवी ऑर्डर रोखणे.
- **RISK:** High | **TEST TYPE:** Positive + Boundary | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Logged in as `SUPER_ADMIN`.
- **SYNTHETIC TEST DATA:** Name: `DFARM_QA_MANUAL_20261231_GHEE_01`, SKU: `dfarm-qa-20261231-01`, Price: `650`, Unit: `JAR`, Pack Size: `500 ml`, Opening Stock: `0`, Availability: `AVAILABLE`, Visibility: `VISIBLE`.
- **EXECUTION STEPS:** 1. `/central-store/products` → `Add Central Product`. 2. वरील माहिती भरून `Create Central Product` दाबा. 3. Table मध्ये SKU uppercase आणि Availability `OUT_OF_STOCK` झाली का पहा. 4. `F5` करा.
- **EXPECTED UI:** SKU `DFARM-QA-20261231-01`, Stock `0`, Badge `Out of Stock`, version `v1`.
- **EXPECTED API:** `POST /platform/central-store/products` → `201`.
- **EXPECTED DATABASE:** `central_store_products` (`ownership_type='DFARM_STORE'`, `availability_status='OUT_OF_STOCK'`), `central_store_stock_movements` (`OPENING_STOCK`).
- **EXPECTED DOWNSTREAM EFFECT:** Tenant Dairy Store मध्ये दिसत नाही! **EXPECTED AUDIT EVENT:** `central_store_audit_events` (`CENTRAL_PRODUCT_CREATED`).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-002` — Adjust Central Stock (Add / Reduce / Set / Negative Block)
- **TEST ID:** `TC-CS-002` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-006`, `SA-CS-011`
- **BUSINESS PURPOSE:** स्टॉक अचूक आणि negative न होता बदलला जाणे व प्रत्येक हालचालीची नोंद राहणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Positive + Negative + Boundary
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-CS-001` उत्पादन (stock `0`).
- **SYNTHETIC TEST DATA:** +20 (`STOCK_IN`), -25 (block!), `SET` 10 (`SET_STOCK`).
- **EXECUTION STEPS:**
  1. `Adjust Stock` → `Add Stock (+)` `20`, Reason `QA inward` → Apply. Availability `AVAILABLE` होते का पहा.
  2. पुन्हा `Reduce Stock (-)` `25` → Apply → error तपासा.
  3. `Set Exact Stock` `10` → Apply.
  4. `Stock History` modal उघडून सर्व 3+ movements (`OPENING_STOCK`, `STOCK_IN`, `SET_STOCK`) व `v1→v2→v3` तपासा.
- **EXPECTED UI:** Add वर `20` (`AVAILABLE`), Reduce 25 वर rose error (`cannot become negative`), Set वर `10`.
- **EXPECTED API:** `PATCH /products/:id/stock` → `200`, `400 NEGATIVE_STOCK_NOT_ALLOWED`, `200`.
- **EXPECTED DATABASE:** `central_store_stock_movements` append-only. **EXPECTED DOWNSTREAM EFFECT:** Buyer catalogue stock updated. **EXPECTED AUDIT EVENT:** `CENTRAL_PRODUCT_STOCK_ADJUSTED`.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-003` — Concurrent Optimistic Locking Conflict (`409` Two Tabs)
- **TEST ID:** `TC-CS-003` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-005`, `SA-CS-006`
- **BUSINESS PURPOSE:** दोन admin नी एकाच वेळी stock बदलल्यास silent overwrite रोखणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Concurrency / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-CS-001` (stock `10`, version `v3`).
- **SYNTHETIC TEST DATA:** Tab A: +5, Tab B: +3 (refresh शिवाय!).
- **EXECUTION STEPS:** 1. `/central-store/products` दोन tabs (A व B) मध्ये उघडा. 2. Tab A मध्ये Stock `+5` Apply करा (`v3→v4`, stock `15`). 3. Tab B refresh न करता Stock `+3` Apply करा.
- **EXPECTED UI:** Tab B वर conflict error (`version conflict`). Stock `15` राहतो (`18` किंवा `13` नाही!).
- **EXPECTED API:** Tab A: `200`; Tab B: `409 CONCURRENT_STOCK_CONFLICT`. **EXPECTED DATABASE:** `version=4`, `stock_quantity=15`. **EXPECTED DOWNSTREAM EFFECT:** फक्त 1 movement. **EXPECTED AUDIT EVENT:** 1 event.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-004` — Duplicate SKU & Price Negative Boundary
- **TEST ID:** `TC-CS-004` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-003`, `SA-CS-005`
- **BUSINESS PURPOSE:** Duplicate SKU आणि ऋण किंमत रोखणे.
- **RISK:** High | **TEST TYPE:** Negative / Boundary | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `DFARM-QA-20261231-01` अस्तित्वात.
- **SYNTHETIC TEST DATA:** Duplicate SKU, Price `-10` व `0`.
- **EXECUTION STEPS:** 1. Duplicate SKU ने create करा. 2. `Update Price` मध्ये `-10` टाकून submit करा. 3. Price `0` टाकून तपासा.
- **EXPECTED UI:** Duplicate SKU → error (`409`); `-10` → HTML5/JS ब्लॉक; `0` allowed (`selling_price >= 0`).
- **EXPECTED API:** `409 DUPLICATE_SKU`, `400 INVALID_PRICE` (API वर `-10` पाठवल्यास), `200` (`0`). **EXPECTED DATABASE:** No dup/negative. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** Only on `0` change.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-005` — Image Upload Validation (Valid PNG vs Blocked SVG / >5MB)
- **TEST ID:** `TC-CS-005` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-010`
- **BUSINESS PURPOSE:** Active script/XSS SVG किंवा मोठ्या फाइल्सपासून संरक्षण.
- **RISK:** High | **TEST TYPE:** Security / Negative / Boundary | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-CS-001` उत्पादन.
- **SYNTHETIC TEST DATA:** (a) खरा छोटा PNG, (b) `.svg` file, (c) text file renamed `.png` (fake magic bytes!), (d) 6 MB PNG.
- **EXECUTION STEPS:** चारही फाइल्स `Upload Image` modal मधून क्रमाने upload करून पहा.
- **EXPECTED UI:** (a) यश व thumbnail दिसतो; (b)(c)(d) reject!
- **EXPECTED API:** (a) `200`; (b)(c)(d) client error किंवा `400 UNSUPPORTED_IMAGE_MIME` / magic bytes rejection.
- **EXPECTED DATABASE:** Valid फाइलसाठी `image_storage_key`, `image_sha256` जतन. **EXPECTED DOWNSTREAM EFFECT:** Signed URL ने image दिसतो. **EXPECTED AUDIT EVENT:** Image upload audit.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-006` — Visibility Toggle (`VISIBLE` ↔ `HIDDEN`) & Deactivate/Activate
- **TEST ID:** `TC-CS-006` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-008`, `SA-CS-009`
- **BUSINESS PURPOSE:** उत्पादन delete न करता विक्रीतून तात्पुरते लपवणे किंवा archive करणे.
- **RISK:** High | **TEST TYPE:** State Transition + Integration | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-CS-001` (`ACTIVE`, `VISIBLE`).
- **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. Visibility `VISIBLE` वर क्लिक → `HIDDEN`. 2. `Deactivate` दाबा → `Inactive`. 3. Refresh करा. 4. पुन्हा `Activate` व `VISIBLE` करा (शेवटी cleanup करताना पुन्हा Deactivate करा).
- **EXPECTED UI:** Badge ताबडतोब बदलते व refresh नंतर टिकते.
- **EXPECTED API:** `PATCH .../visibility`, `PATCH .../status` (`200`). **EXPECTED DATABASE:** `visibility_status`, `is_active`. **EXPECTED DOWNSTREAM EFFECT:** `HIDDEN` किंवा `Inactive` असताना Buyer Catalogue मध्ये दिसत नाही. **EXPECTED AUDIT EVENT:** `central_store_audit_events`.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-007` — Edit Product Metadata & SKU Locked
- **TEST ID:** `TC-CS-007` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-004`
- **BUSINESS PURPOSE:** ऑर्डर इतिहासासाठी SKU स्थिर ठेवून इतर माहिती अपडेट करणे.
- **RISK:** Medium | **TEST TYPE:** Positive | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-CS-001`.
- **SYNTHETIC TEST DATA:** Updated name `DFARM_QA_MANUAL_20261231_GHEE_UPDATED`, lowStock `15`.
- **EXECUTION STEPS:** 1. Edit icon क्लिक. 2. `Central SKU` disabled असल्याची खात्री. 3. नाव व lowStock बदला, Save.
- **EXPECTED UI:** `Low Stock` badge दिसतो (कारण stock `10` ≤ threshold `15`!). **EXPECTED API:** `PATCH /products/:id` → `200`. **EXPECTED DATABASE:** `version+1`. **EXPECTED DOWNSTREAM EFFECT:** KPI `Low Stock` +1. **EXPECTED AUDIT EVENT:** Audit event.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-008` — Forged `organizationId` Rejection (Isolation Security)
- **TEST ID:** `TC-CS-008` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-003`
- **BUSINESS PURPOSE:** Central Store उत्पादन चुकूनही कोणत्याही डेअरीला जोडले जाऊ नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Security | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Approved API client.
- **SYNTHETIC TEST DATA:** Body मध्ये `organizationId: "<any-dairy-uuid>"` व `ownershipType: "DAIRY_STORE"`.
- **EXECUTION STEPS:** API ने `POST /api/v1/platform/central-store/products` कॉल करा.
- **EXPECTED UI:** N/A (API security). **EXPECTED API:** `403 FORGED_ORGANIZATION_REJECTED` / `FORGED_OWNERSHIP_REJECTED`. **EXPECTED DATABASE:** No insert. **EXPECTED DOWNSTREAM EFFECT:** Zero cross-tenant leak. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CS-009` — Central Store Read-Only for `PLATFORM_OPERATOR`
- **TEST ID:** `TC-CS-009` | **MODULE:** Central Store | **FUNCTION:** `SA-CS-001`–`010`
- **BUSINESS PURPOSE:** Least-privilege enforcement.
- **RISK:** High | **TEST TYPE:** Permission / Security | **REQUIRED ROLE:** `PLATFORM_OPERATOR`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `PLATFORM_OPERATOR` session. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `/central-store/products` उघडा. 2. पिवळा Read-only banner आणि सर्व write बटणे गायब असल्याची खात्री करा. 3. API ने `POST /products` प्रयत्न करा.
- **EXPECTED UI:** Read-only banner; फक्त `Refresh` व `Stock History`. **EXPECTED API:** `GET` → `200`; `POST`/`PATCH` → `403`. **EXPECTED DATABASE:** No write. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 5. Central Store Orders & Policy (`TC-CO-001` – `TC-CO-008`)

### `TC-CO-001` — Coverage Policy Default Fail-Closed & Save Valid PIN Codes
- **TEST ID:** `TC-CO-001` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-007`
- **BUSINESS PURPOSE:** अनधिकृत PIN वर delivery चुकूनही चालू राहू नये.
- **RISK:** High | **TEST TYPE:** Positive + Negative + Boundary | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Fresh policy किंवा QA backup.
- **SYNTHETIC TEST DATA:** Invalid PIN `41100` (5 digits), `011001`; नंतर valid `411001, 411002`, Charge `30`, Tax `5`.
- **EXECUTION STEPS:** 1. `/central-store/orders` → `Coverage Policy`. 2. Invalid PIN देऊन `Save Policy` → error पहा. 3. Valid PINs देऊन Save करा. 4. `F5` करा.
- **EXPECTED UI:** Invalid PIN वर `INVALID_PIN` error; valid वर banner मध्ये `Active · PINs: 411001, 411002 · COD: ON`.
- **EXPECTED API:** `400 INVALID_PIN`, नंतर `200`. **EXPECTED DATABASE:** `buyer_seller_delivery_policies` (`policy_key='DFARM_STORE'`, `organization_id=NULL`). **EXPECTED DOWNSTREAM EFFECT:** Buyer Checkout फक्त या PINs साठी. *(टीप: आधी API मधून slots/subscriptionsEnabled सेट असतील तर UI Save नंतर ते overwrite होतात का ते तपासा!)* **EXPECTED AUDIT EVENT:** `updated_by` सेट.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-002` — Full Order Lifecycle (`PLACED` → `DELIVERED`)
- **TEST ID:** `TC-CO-002` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-004`
- **BUSINESS PURPOSE:** ऑर्डरचे प्रत्येक टप्पे क्रमानेच पुढे जावेत.
- **RISK:** Critical (P0) | **TEST TYPE:** State Transition + Integration
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** 1 synthetic `DFARM_STORE` order (`PLACED`, COD).
- **SYNTHETIC TEST DATA:** `<QA_CENTRAL_ORDER_ID>`
- **EXECUTION STEPS:** 1. `Accept` → `Prepare` → `Ready` → `Dispatch` → `Deliver`. 2. प्रत्येक स्टेपनंतर `View` modal मध्ये Timeline तपासा. 3. शेवटी `DELIVERED` वर पुढचे action बटण नसल्याची खात्री.
- **EXPECTED UI:** क्रमाने status बदलतो; शेवटी `DELIVERED`. **EXPECTED API:** `POST /orders/:id/status` → `200`. **EXPECTED DATABASE:** `buyer_order_status_history` मध्ये 5 नवीन नोंदी; `delivered_at` सेट; parent checkout `COMPLETED`. **EXPECTED DOWNSTREAM EFFECT:** `buyer_notification_outbox` मध्ये `ORDER_<STATUS>`. **EXPECTED AUDIT EVENT:** Timeline मध्ये actor/timestamp.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-003` — Reject Order (`PLACED` → `REJECTED`) Releases Stock
- **TEST ID:** `TC-CO-003` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-005`
- **BUSINESS PURPOSE:** नाकारलेल्या ऑर्डरचा स्टॉक अडकून राहू नये.
- **RISK:** Critical (P0) | **TEST TYPE:** State Transition + Integration
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `PLACED` QA order (qty 2); product stock आधी नोंदवून घ्या.
- **SYNTHETIC TEST DATA:** Reason: `QA` (2 chars — blocked), नंतर `DFARM_QA_MANUAL_OUT_OF_FRESH_BATCH`.
- **EXECUTION STEPS:** 1. `Reject` दाबा → `QA` टाकल्यावर `Confirm` disabled असल्याची खात्री. 2. Valid reason टाकून Confirm. 3. `/central-store/products` मध्ये stock `+2` वाढला का आणि `Stock History` तपासा.
- **EXPECTED UI:** `REJECTED` badge; product stock restored. **EXPECTED API:** `200`. **EXPECTED DATABASE:** `buyer_inventory_reservations.status='RELEASED'`, stock `+2`, parent checkout `CANCELLED`/`PARTIALLY_CANCELLED`. **EXPECTED DOWNSTREAM EFFECT:** दुसऱ्या seller च्या ऑर्डरवर परिणाम नाही! **EXPECTED AUDIT EVENT:** Status history + movement.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-004` — Invalid State Jump Blocked (API Check)
- **TEST ID:** `TC-CO-004` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-004`
- **BUSINESS PURPOSE:** `PLACED` मधून थेट `DELIVERED` वर उडी मारणे बंद असणे.
- **RISK:** High | **TEST TYPE:** Negative / State Transition | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `PLACED` order. **SYNTHETIC TEST DATA:** `status: 'DELIVERED'`
- **EXECUTION STEPS:** Approved API client मधून `POST /platform/central-store/orders/:id/status` ला `DELIVERED` पाठवा.
- **EXPECTED UI:** N/A. **EXPECTED API:** `409 INVALID_ORDER_TRANSITION`. **EXPECTED DATABASE:** Status `PLACED` च. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-005` — Confirm COD Collection (Idempotent)
- **TEST ID:** `TC-CO-005` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-006`
- **BUSINESS PURPOSE:** रोख रक्कम मिळाल्याची अचूक व दुहेरी-मुक्त नोंद.
- **RISK:** High | **TEST TYPE:** Positive + Persistence | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** COD order (`COD_PENDING`). **SYNTHETIC TEST DATA:** `<QA_COD_ORDER>`
- **EXECUTION STEPS:** 1. `View` → `Confirm COD Collected`. 2. `F5` करून badge `COD_COLLECTED` आहे का व बटण गायब झाले का पहा.
- **EXPECTED UI:** Payment badge `COD_COLLECTED`. **EXPECTED API:** `POST /orders/:id/cod-collected` → `200`. **EXPECTED DATABASE:** `cod_collected_at`, `cod_collected_by`, `buyer_payment_allocations.allocation_status='PAID'`. **EXPECTED DOWNSTREAM EFFECT:** Timeline entry. **EXPECTED AUDIT EVENT:** Timeline.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-006` — Manual Scheduler: Release Expired Reservations & Run Subscriptions
- **TEST ID:** `TC-CO-006` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-008`, `009`
- **BUSINESS PURPOSE:** अन-पेड reserved stock मोकळे करणे व recurring orders पुन्हा चालवल्यास duplicate न होणे.
- **RISK:** High | **TEST TYPE:** Positive + Idempotency | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Logged in as `SUPER_ADMIN`. **SYNTHETIC TEST DATA:** N/A
- **EXECUTION STEPS:** 1. `Release Expired` दाबा → संख्या नोंदवा. 2. लगेच पुन्हा दाबा → `0` आले पाहिजे. 3. `Run Subscriptions` दोनदा दाबा → दुसऱ्या वेळी `ordersCreated=0`, `skipped>=पहिल्यांदा`.
- **EXPECTED UI:** हिरवा summary banner (`created, skipped, failed`). **EXPECTED API:** `200`. **EXPECTED DATABASE:** `buyer_subscription_executions` unique `(subscription_id, scheduled_date)`. **EXPECTED DOWNSTREAM EFFECT:** Stock release. **EXPECTED AUDIT EVENT:** Execution log.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-007` — Dairy Order Isolation (No Cross-Tenant Orders in Central Queue)
- **TEST ID:** `TC-CO-007` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-001`
- **BUSINESS PURPOSE:** डेअरीचे स्वतःचे orders Central Store कडून बदलता येऊ नयेत.
- **RISK:** Critical (P0) | **TEST TYPE:** Security / Isolation | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** किमान 1 `seller_type='DAIRY'` order ID उपलब्ध असल्यास.
- **SYNTHETIC TEST DATA:** `<QA_DAIRY_ORDER_ID>`
- **EXECUTION STEPS:** 1. `/central-store/orders` यादीत Dairy order नाही याची खात्री. 2. API `GET /platform/central-store/orders/<QA_DAIRY_ORDER_ID>` व `POST .../status` कॉल करा.
- **EXPECTED UI:** यादीत फक्त `DFARM_STORE` orders. **EXPECTED API:** `404 ORDER_NOT_FOUND`. **EXPECTED DATABASE:** No change. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-CO-008` — `PLATFORM_OPERATOR` Read-Only on Central Orders
- **TEST ID:** `TC-CO-008` | **MODULE:** Central Orders | **FUNCTION:** `SA-CO-001`–`009`
- **BUSINESS PURPOSE:** Operator ला फक्त पाहता येते, fulfill/policy बदलता येत नाही.
- **RISK:** High | **TEST TYPE:** Permission | **REQUIRED ROLE:** `PLATFORM_OPERATOR`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Operator session.
- **EXECUTION STEPS:** 1. `/central-store/orders` उघडा → `Accept`/`Reject`/`Coverage Policy`/`Run Subscriptions`/`Release Expired`/`Confirm COD` दिसत नाहीत याची खात्री. 2. API ने `PUT /delivery-policy` प्रयत्न करा.
- **EXPECTED UI:** फक्त `Refresh`, `View` व filter. **EXPECTED API:** `GET`→`200`, `PUT/POST`→`403`. **EXPECTED DATABASE:** No write. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 6. Tenant Database Manager (`TC-DB-001` – `TC-DB-009`)

### `TC-DB-001` — Dairy Selector & `/dairies/:dairyId/database` Path Param Bug Verify
- **TEST ID:** `TC-DB-001` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-001`
- **BUSINESS PURPOSE:** अचूक निवडलेल्या डेअरीचाच database उघडला गेला पाहिजे.
- **RISK:** High | **TEST TYPE:** Positive + Regression (Known Bug) | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** किमान 2 डेअरी (A आणि B).
- **SYNTHETIC TEST DATA:** `<DAIRY_B_ID>` (जी यादीत पहिली नाही).
- **EXECUTION STEPS:** 1. `/databases?dairyId=<DAIRY_B_ID>` उघडा → Dairy B दिसते का पहा. 2. `/dairies/<DAIRY_B_ID>/database` उघडा → कोणती डेअरी निवडली जाते ते पहा!
- **EXPECTED UI:** `?dairyId=` ने Dairy B; **Known Bug:** `/dairies/:id/database` ने पहिली डेअरी (A) निवडली जाईल!
- **EXPECTED API:** `GET /super-admin/tenants/<selected>/database/overview`. **EXPECTED DATABASE:** Read-only. **EXPECTED DOWNSTREAM EFFECT:** चुकीच्या डेअरीवर चुकून CRUD होण्याचा धोका (P1 Defect!). **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-002` — Verify Connection, Validate Schema & Reconcile Mapping
- **TEST ID:** `TC-DB-002` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-002`, `003`, `004`
- **BUSINESS PURPOSE:** Physical tenant DB आरोग्य तपासणे.
- **RISK:** High | **TEST TYPE:** Positive | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Provisioned QA डेअरी.
- **EXECUTION STEPS:** 1. `Verify Connection` दाबा. 2. `Validate Schema Compliance` दाबा. 3. `Reconcile Registry Mapping` दाबा.
- **EXPECTED UI:** हिरवा feedback banner (latency ms, discoveredTablesCount, missingTables=0).
- **EXPECTED API:** तीनही `POST .../actions/*` → `200`. **EXPECTED DATABASE:** `dairy_database_mappings.last_verified_at` अपडेट. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-003` — Category C (Financial) Immutability Lock (UI + API)
- **TEST ID:** `TC-DB-003` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-009`, `010`, `011`
- **BUSINESS PURPOSE:** आर्थिक लेजर (double-entry) थेट हाताने बदलता येऊ नये.
- **RISK:** Critical (P0) | **TEST TYPE:** Security / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** QA डेअरीचा DB.
- **SYNTHETIC TEST DATA:** Table: `ledger_transactions` (किंवा `farmer_bills`).
- **EXECUTION STEPS:** 1. `All Tables Catalog` → Category C filter → `ledger_transactions` निवडा. 2. `Financial Immutability Rule` बॅनर आणि `Insert/Edit/Delete` बटणे disabled असल्याची खात्री. 3. API ने थेट `POST/PUT/DELETE .../tables/ledger_transactions/records` पाठवा.
- **EXPECTED UI:** सर्व write बटणे disabled. **EXPECTED API:** `400` (`immutable financial table ... prohibited`). **EXPECTED DATABASE:** Zero mutation. **EXPECTED DOWNSTREAM EFFECT:** Ledger integrity preserved. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-004` — Category D (Security) Masking & Edit Block
- **TEST ID:** `TC-DB-004` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-008`, `009`–`011`
- **BUSINESS PURPOSE:** Biometric embeddings, password hashes, tokens, bank account numbers लपवून ठेवणे.
- **RISK:** Critical (P0) | **TEST TYPE:** Security | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** QA डेअरी.
- **SYNTHETIC TEST DATA:** `face_biometric_templates` / `customer_bank_beneficiaries`.
- **EXECUTION STEPS:** 1. Category D filter → टेबल उघडा. 2. Security banner व disabled buttons तपासा. 3. Record असल्यास View modal मध्ये redacted strings तपासा. 4. API ने update प्रयत्न करा.
- **EXPECTED UI:** कोणताही raw vector/secret/bank क्रमांक दिसत नाही. **EXPECTED API:** `GET` redacted; `POST/PUT/DELETE` → `400`. **EXPECTED DATABASE:** Zero change. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-005` — Category A Controlled Insert → Update → Soft/Hard Delete + Audit
- **TEST ID:** `TC-DB-005` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-009`–`011`
- **BUSINESS PURPOSE:** Controlled CRUD कारण व before/after audit सह कार्य करते का.
- **RISK:** High | **TEST TYPE:** Positive + Integration + Persistence | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging **ONLY** | **PRECONDITIONS:** Disposable QA डेअरी, Category A table (उदा. `notification_templates`).
- **SYNTHETIC TEST DATA:** Valid JSON match table schema + reason `DFARM_QA_MANUAL_DB_CRUD_01`.
- **EXECUTION STEPS:** 1. `Insert Record` मध्ये JSON + reason (आधी रिकामा reason → बटण disabled तपासा). 2. `View` मध्ये नवीन row पहा. 3. `Edit` ने नाव बदला + reason. 4. `Delete` + reason. 5. `/audit` मध्ये `CONTROLLED_RECORD_INSERT/UPDATE/DELETE` व masked before/after तपासा.
- **EXPECTED UI:** सर्व 3 कृती यशस्वी. **EXPECTED API:** `POST` `201`, `PUT` `200`, `DELETE` `200`. **EXPECTED DATABASE:** Tenant table अपडेट + `platform_audit_logs` मध्ये 3 नोंदी. **EXPECTED DOWNSTREAM EFFECT:** Audit मधील `before`/`after` जुळतात. **EXPECTED AUDIT EVENT:** 3 events.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-006` — Invalid JSON Payload Error Handling
- **TEST ID:** `TC-DB-006` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-009`, `010`
- **BUSINESS PURPOSE:** तुटलेला JSON सर्व्हरवर जाऊ नये.
- **RISK:** Low | **TEST TYPE:** Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Category A table. **SYNTHETIC TEST DATA:** `{ broken json`
- **EXECUTION STEPS:** Insert modal मध्ये `{ broken json` + reason टाकून `Confirm Insert` दाबा.
- **EXPECTED UI:** `"Invalid JSON format in record payload."` (**लक्ष द्या:** modal आत error दिसतो का वरच्या main banner मध्ये — UX तपासणी!). **EXPECTED API:** Request जात नाही. **EXPECTED DATABASE:** No change. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-007` — Unknown Table Fail-Closed (`READ_ONLY`)
- **TEST ID:** `TC-DB-007` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-006`
- **BUSINESS PURPOSE:** नवीन न-वर्गीकृत table चुकूनही editable होऊ नये (`SA-BUG-009`).
- **RISK:** High | **TEST TYPE:** Security | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TABLE_CLASSIFICATION` मध्ये नसलेला table (उदा. `milk_tanks`).
- **EXECUTION STEPS:** 1. Catalog मध्ये `milk_tanks` किंवा `dairy_store_products` शोधा. 2. त्याची Classification व Access Mode तपासा.
- **EXPECTED UI:** `Security Protected` / `Read-Only View`, write बटणे disabled. **EXPECTED API:** `GET .../tables` मध्ये `accessMode: 'READ_ONLY'`. **EXPECTED DATABASE:** No write. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-008` — Records Explorer Pagination vs Page-Only Search Check
- **TEST ID:** `TC-DB-008` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-007`
- **BUSINESS PURPOSE:** Search फक्त चालू page वर काम करतो हे नोंदवून खात्री करणे.
- **RISK:** Medium | **TEST TYPE:** Boundary / Regression | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** >10 rows असलेला table.
- **EXECUTION STEPS:** 1. `10 / page` निवडा. 2. Page 2 वरचा एक अनोखा शब्द कॉपी करा. 3. Page 1 वर राहून Search मध्ये टाका.
- **EXPECTED UI:** **Known Limitation:** Page 1 वर तो शब्द नसल्यास `"No records found"` दिसेल (server-side search नाही!). **EXPECTED API:** `GET .../records?page=1&limit=10&search=...`. **EXPECTED DATABASE:** Read-only. **EXPECTED DOWNSTREAM EFFECT:** Tester ला दिशाभूल होऊ शकते. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-DB-009` — Migration Track Count Verification (37 Hardcoded vs 65 Actual)
- **TEST ID:** `TC-DB-009` | **MODULE:** Tenant DB | **FUNCTION:** `SA-DB-012`
- **BUSINESS PURPOSE:** UI मधील चुकीचे hardcoded लेबल नोंदवणे.
- **RISK:** Low | **TEST TYPE:** UI / Data Consistency | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Provisioned QA डेअरी.
- **EXECUTION STEPS:** 1. `Overview` tab वर `"Manifest: 37 Versioned Scripts"` वाचा. 2. `Migration Track & Manifest` tab वर प्रत्यक्ष मोजा किंवा Network response मधील `totalManifest` पहा.
- **EXPECTED UI:** **Known Bug:** Header `"37"` म्हणतो पण list मध्ये `65` entries येतात (`catalog.ts`). **EXPECTED API:** `GET .../migrations` (`totalManifest: 65`). **EXPECTED DATABASE:** Read-only (`schema_migrations` वाचत नाही!). **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 7. Admin & Operator Management (`TC-ADM-001` – `TC-ADM-005`)

- **`TC-ADM-001`** (Positive, `SA-ADM-001`, `006`): `/admins` वर दोन्ही tabs (`Primary Dairy Admins`, `Platform Staff & Operators`), debounce search व status filter तपासा. `Disabled Only` निवडल्यावर कधीही row न येणे ही ज्ञात limitation नोंदवा.
- **`TC-ADM-002`** (Positive + Integration, `SA-ADM-007`): `Platform Staff & Operators` → `Provision Operator` → `PLATFORM_OPERATOR` तयार करा (valid name ≥ 3, email, 10-digit mobile starting 6–9). `F5`, `/platform-access`, `/audit` (`PLATFORM_USER_CREATED`) तपासा.
- **`TC-ADM-003`** (Negative / Boundary, `SA-ADM-007`): Name `AB`, invalid email `abc@`, mobile `5123456789`, तसेच duplicate email/mobile (`409`). Error banner आणि कोणतीही दुहेरी नोंद नाही याची खात्री.
- **`TC-ADM-004`** (Permission, `SA-ADM-002`, `007`): `PLATFORM_OPERATOR` म्हणून लॉगिन करून `/admins` वर `Resend Code` / `Provision Operator` दाबून पहा → backend `403` देतो (UI gap नोंदवा!).
- **`TC-ADM-005`** (Security / Regression, `SA-ADM-004`): Staging/Production build मध्ये `/admins` वर `Delete` (purge) बटण अजिबात दिसत नाही आणि `DELETE /dairies/purge/phone/...` → `403`!

*(सर्व वरील 5 Cases EXECUTION TEMPLATE मध्ये पूर्ण standard format सह भरता येतील; संक्षिप्त न ठेवता मुख्य IDs खालीही समाविष्ट आहेत.)*

---

## 8. Locations & Discovery (`TC-LOC-001` – `TC-LOC-004`)

### `TC-LOC-001` — Adjust Location Pin via Manual Coordinates & Discovery Reflection
- **TEST ID:** `TC-LOC-001` | **MODULE:** Locations | **FUNCTION:** `SA-LOC-001`, `002`
- **BUSINESS PURPOSE:** Customer App ला डेअरी अचूक अंतरावर दिसावी.
- **RISK:** High | **TEST TYPE:** Positive + Integration + Persistence | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Active QA डेअरी.
- **SYNTHETIC TEST DATA:** Lat `18.520400`, Lng `73.856700` (किंवा Pune मधून थोडे बदललेले `18.531234, 73.844567`).
- **EXECUTION STEPS:** 1. `/locations` → `Adjust Pin`. 2. Pin drag / search / manual lat-lng बदला. 3. `Save Pin Location` दाबा. 4. `F5` करा. 5. `/dairies/:id` वर व `GET /api/v1/dairies/nearby?lat=18.531234&lng=73.844567&radiusKm=10` तपासा.
- **EXPECTED UI:** नवीन coordinates व `Discovery Active`. **EXPECTED API:** `PATCH /dairies/:id/location` → `200`; `/nearby` मध्ये QA डेअरी येते. **EXPECTED DATABASE:** Control DB `organizations`+`dairy_centers` व Tenant DB `dairy_centers`. **EXPECTED DOWNSTREAM EFFECT:** Customer App search मध्ये अपडेट. **EXPECTED AUDIT EVENT:** सध्या नाही (Gap).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-LOC-002` — Suspended Dairy Excluded from Nearby Discovery
- **TEST ID:** `TC-LOC-002` | **MODULE:** Locations | **FUNCTION:** `SA-LOC-001`
- **BUSINESS PURPOSE:** बंद/सस्पेंड डेअरीकडे नवीन शेतकरी जाऊ नयेत.
- **RISK:** High | **TEST TYPE:** Integration / Security | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Suspended QA डेअरी (valid lat/lng सह).
- **EXECUTION STEPS:** 1. `/locations` वर त्या डेअरीचा status पहा. 2. `GET /dairies/nearby?lat=...&lng=...&radiusKm=50` कॉल करा.
- **EXPECTED UI:** `Hidden from App` (`Discovery Eligible` मध्ये मोजली जात नाही). **EXPECTED API:** `/nearby` यादीत येत नाही. **EXPECTED DATABASE:** Read-only. **EXPECTED DOWNSTREAM EFFECT:** Self-registration ब्लॉक. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-LOC-003` — Out-of-Range Coordinate Rejection (`lat=95`, `lng=200`)
- **TEST ID:** `TC-LOC-003` | **MODULE:** Locations | **FUNCTION:** `SA-LOC-002`
- **BUSINESS PURPOSE:** चुकीचे GPS निर्देशांक नाकारणे.
- **RISK:** Medium | **TEST TYPE:** Boundary / Negative | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** Approved API client. **SYNTHETIC TEST DATA:** `latitude: 95`, `longitude: 200`
- **EXECUTION STEPS:** `PATCH /dairies/:id/location` वर `lat=95` व `lng=200` पाठवा.
- **EXPECTED UI:** Manual input (map offline) accept करत नाही. **EXPECTED API:** `400 INVALID_LATITUDE` / `INVALID_LONGITUDE`. **EXPECTED DATABASE:** जुने मूल्य अबाधित. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-LOC-004` — Google Maps Offline Fallback Mode
- **TEST ID:** `TC-LOC-004` | **MODULE:** Locations | **FUNCTION:** `SA-LOC-002`
- **BUSINESS PURPOSE:** API key नसेल तरी काम थांबू नये.
- **RISK:** Low | **TEST TYPE:** Negative / Fallback | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** Local/QA (without `VITE_GOOGLE_MAPS_API_KEY`)
- **EXECUTION STEPS:** `Adjust Pin` उघडून `"Interactive Map Offline"`, `Detect GPS Coordinates`, आणि manual Lat/Lng inputs तपासा.
- **EXPECTED UI:** स्वच्छ fallback; crash नाही. **EXPECTED API:** None. **EXPECTED DATABASE:** None. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 9. Global Rate & FAT/SNF Policies (`TC-POL-001` – `TC-POL-007`)

### `TC-POL-001` — Create Rate Policy (`STANDARD_BASE`) → Draft Version → Publish
- **TEST ID:** `TC-POL-001` | **MODULE:** Rate Policies | **FUNCTION:** `SA-RP-001`–`004`
- **BUSINESS PURPOSE:** आवृत्तीबद्ध व SHA-256 sealed जागतिक दर धोरण तयार करणे.
- **RISK:** High | **TEST TYPE:** Positive + State Transition + Integration
- **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging
- **SYNTHETIC TEST DATA:** Code: `GRP-QA-20261231-01`, Name: `DFARM_QA_MANUAL_RATE_01`, Type: `STANDARD_BASE`, Effective: आजची तारीख, Cow `3.5/8.5/38`, Buffalo `6.0/9.0/58`.
- **EXECUTION STEPS:** 1. `/policies/rate` → `Create Rate Policy`. 2. `Draft Version` तयार करा. 3. Expand करून `DRAFT` व SHA-256 तपासा. 4. `Publish` → Confirm. 5. `F5` व Dashboard `Global Policies` KPI + `/audit` तपासा.
- **EXPECTED UI:** `PUBLISHED`, `Active Immutable`, SHA-256 दिसतो; KPI +1. **EXPECTED API:** `201`, `201`, `200`. **EXPECTED DATABASE:** `global_rate_policies`, `global_rate_policy_versions`. **EXPECTED DOWNSTREAM EFFECT:** Dashboard KPI +1. **EXPECTED AUDIT EVENT:** 3 events (`CREATED`, `VERSION_DRAFTED`, `VERSION_PUBLISHED`).
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-POL-002` — Rate Policy `STATUTORY_MINIMUM` CHECK Constraint Mismatch (Bug Verify)
- **TEST ID:** `TC-POL-002` | **MODULE:** Rate Policies | **FUNCTION:** `SA-RP-002`
- **BUSINESS PURPOSE:** UI मधील पर्याय DB constraint शी जुळतो का ते तपासणे.
- **RISK:** High | **TEST TYPE:** Negative / Regression (Known Defect) | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging (Real PostgreSQL with migration 033)
- **SYNTHETIC TEST DATA:** Code: `GRP-QA-STAT-01`, Type: `STATUTORY_MINIMUM`.
- **EXECUTION STEPS:** 1. `Create Rate Policy` → `Policy Type = Statutory Minimum`. 2. Submit दाबा.
- **EXPECTED UI:** **Expected Bug:** `503 DATABASE_UNAVAILABLE` / CHECK constraint error! (Defect नोंदवा व `033` constraint दुरुस्त करण्यास सुचवा.) **EXPECTED API:** Error (`chk_global_rate_policy_type`). **EXPECTED DATABASE:** No insert. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-POL-003` — Rate Policy Version Date Boundary (`effectiveTo < effectiveFrom`)
- **TEST ID:** `TC-POL-003` | **MODULE:** Rate Policies | **FUNCTION:** `SA-RP-003`
- **RISK:** Medium | **TEST TYPE:** Boundary / Negative | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging
- **SYNTHETIC TEST DATA:** From `2026-12-31`, To `2026-12-01`; तसेच negative Cow rate `-5`.
- **EXECUTION STEPS:** `Draft Version` मध्ये चुकीची date/rate टाकून `Save Draft Version` दाबा.
- **EXPECTED UI:** Error banner (`Effective To date must be valid...` / `non-negative`). **EXPECTED API:** Request जात नाही. **EXPECTED DATABASE:** No write. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-POL-004` — Re-Publishing Already-Published Policy Version (API Immutability Test)
- **TEST ID:** `TC-POL-004` | **MODULE:** Rate Policies | **FUNCTION:** `SA-RP-004`
- **RISK:** High | **TEST TYPE:** Security / State Transition (Known Defect) | **REQUIRED ROLE:** `SUPER_ADMIN`
- **ENVIRONMENT:** QA/Staging | **PRECONDITIONS:** `TC-POL-001` ची `PUBLISHED` version.
- **EXECUTION STEPS:** Approved API client मधून `POST /super-admin/policies/rate/:id/versions/:vId/publish` पुन्हा कॉल करा आणि `publishedAt` बदलाय का पहा.
- **EXPECTED UI:** UI मध्ये `Publish` बटण नाही. **EXPECTED API:** सध्या `200` देऊन `published_at` overwrite करतो (Defect — `AND status='DRAFT'` असायला हवे!). **EXPECTED DATABASE:** `published_at` बदलतो का तपासा. **EXPECTED DOWNSTREAM EFFECT:** Audit मधील `publishedAt` विसंगती. **EXPECTED AUDIT EVENT:** दुहेरी `PUBLISHED` event.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-POL-005` — Create FAT/SNF Policy & Overlapping Bracket Rejection
- **TEST ID:** `TC-POL-005` | **MODULE:** FAT/SNF Policies | **FUNCTION:** `SA-FS-002`, `003`
- **RISK:** High | **TEST TYPE:** Negative / Boundary | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging
- **SYNTHETIC TEST DATA:** Code `FS-QA-20261231-01`; Overlapping FAT: `3.0–4.0` आणि `3.5–5.0`; तसेच `min=5, max=3`; negative deduction `-0.1`.
- **EXECUTION STEPS:** 1. Policy तयार करा. 2. `Draft Version` मध्ये overlapping brackets टाका → Save → error तपासा. 3. `min >= max` व negative deduction तपासा.
- **EXPECTED UI:** `"FAT brackets overlap..."`, `"Min must be >= 0, Max <= 100, and Min < Max."`, `"cannot be negative."`. **EXPECTED API:** Blocked client-side. **EXPECTED DATABASE:** No draft inserted. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** Only policy created.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-POL-006` — FAT/SNF Valid Draft + Publish + SNF Bonus Editor Gap
- **TEST ID:** `TC-POL-006` | **MODULE:** FAT/SNF Policies | **FUNCTION:** `SA-FS-003`, `004`
- **RISK:** Medium | **TEST TYPE:** Positive + UI Gap | **REQUIRED ROLE:** `SUPER_ADMIN` | **ENVIRONMENT:** QA/Staging
- **SYNTHETIC TEST DATA:** Valid non-overlapping FAT & SNF brackets, `BOTH`, `NEAREST_TWO_DECIMALS`.
- **EXECUTION STEPS:** 1. Valid draft save करा. 2. SNF editor मध्ये `Bonus` फील्ड नाही याची नोंद घ्या. 3. `Publish` → Confirm → `F5`.
- **EXPECTED UI:** `PUBLISHED`, `Active Immutable`, SHA-256 preview. **EXPECTED API:** `201`, `200`. **EXPECTED DATABASE:** `global_fat_snf_adjustment_policy_versions`. **EXPECTED DOWNSTREAM EFFECT:** Dashboard KPI +1. **EXPECTED AUDIT EVENT:** Draft + Published.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

### `TC-POL-007` — `PLATFORM_OPERATOR` Read-Only on Global Policies
- **TEST ID:** `TC-POL-007` | **MODULE:** Policies | **FUNCTION:** `SA-RP-001`–`004`, `SA-FS-001`–`004`
- **RISK:** High | **TEST TYPE:** Permission | **REQUIRED ROLE:** `PLATFORM_OPERATOR` | **ENVIRONMENT:** QA/Staging
- **EXECUTION STEPS:** 1. दोन्ही pages उघडून याद्या दिसतात का पहा. 2. API/UI मधून Create/Draft/Publish करा.
- **EXPECTED UI:** Read शक्य; Write प्रयत्न केल्यास error. **EXPECTED API:** `GET`→`200`; `POST`→`403`. **EXPECTED DATABASE:** No write. **EXPECTED DOWNSTREAM EFFECT:** None. **EXPECTED AUDIT EVENT:** None.
- **ACTUAL RESULT:** _____ | **STATUS:** NOT RUN | **EVIDENCE:** _____ | **DEFECT ID:** _____ | **TESTER REMARKS:** _____

---

## 10. Hardware Inventory (`TC-HW-001` – `TC-HW-006`)

- **`TC-HW-001`** (`SA-HW-002`, Positive): `QA-MA-20261231-001` (`ANALYZER`, `Essae`, `MA-800`) रजिस्टर करा → `AVAILABLE`, Dashboard `Total Hardware` +1, `AUDIT: HARDWARE_REGISTERED`.
- **`TC-HW-002`** (`SA-HW-002`, Negative): तोच serial lowercase मध्ये परत टाका → `409 already registered`.
- **`TC-HW-003`** (`SA-HW-003`, Positive + Integration): `Allocate` → `ACTIVE` QA डेअरी → `ASSIGNED`, Dashboard `Allocated` +1, `hardware_assignment_history` मध्ये `ASSIGNED`, `AUDIT: HARDWARE_ASSIGNED`. *(Note: Dairy Detail Hardware tab अजून `0/0` दाखवतो!)*
- **`TC-HW-004`** (`SA-HW-003`, Negative): `SUSPENDED` डेअरीला किंवा आधीच `ASSIGNED`/`MAINTENANCE`/`FAULTY`/`RETIRED` device ला allocate करण्याचा प्रयत्न → `400`.
- **`TC-HW-005`** (`SA-HW-004`, `005`, State): `Unassign` → `AVAILABLE`; नंतर `Status` → `MAINTENANCE` → `AVAILABLE`. `Status` modal मधून unallocated device थेट `ASSIGNED` करण्यावर UI error, आणि API वर backend guard नाही (Known Gap!).
- **`TC-HW-006`** (`SA-HW-001`, Permission): `PLATFORM_OPERATOR` साठी `GET /hardware` `200`, `POST/PATCH` `403`.

---

## 11. AMC & Service Management (`TC-AMC-001` – `TC-AMC-009`)

- **`TC-AMC-001`** (`SA-AMC-002`, Positive): `DFARM_QA_MANUAL_20261231_AMC_PLAN_01` (12 months, ₹49,999, grace 7d, warning 30d, collection `ALLOW_WITH_WARNING`, admin `READ_ONLY`) तयार करा → Plans catalog मध्ये दिसतो, `platform_audit_logs` + `amc_policy_audit_logs`.
- **`TC-AMC-002`** (`SA-AMC-002`, Negative/Duplicate): Case/whitespace बदलून `"  dfarm_qa_manual_20261231_amc_plan_01  "` तयार करा → `409 AMC_PLAN_NAME_EXISTS`, form values **जपून** राहतात व `existingPlanId` दाखवते!
- **`TC-AMC-003`** (`SA-AMC-002`, Boundary): Duration `0`/`-1`, Price `-10`, Grace `400` (>365) → `400` / validation error.
- **`TC-AMC-004`** (`SA-AMC-003`, Positive + Integration): `Assign AMC` → QA डेअरी निवडा, `Activate immediately = ON`, payment ref `NEFT-QA-01` → `ACTIVE` + `PAID`, Realized Revenue +₹49,999, `/dairies/:id` AMC row `Active`!
- **`TC-AMC-005`** (`SA-AMC-003`, `004`, Pending → Manual Activate): `Activate immediately = OFF` → `PENDING_PAYMENT`/`UNPAID` → `Activate Now` → `ACTIVE`/`PAID`.
- **`TC-AMC-006`** (`SA-AMC-005`, Security): `Verify Payment` मध्ये बनावट `pay_fake123` + `sig_fake` टाका → production/key असल्यास `400 RAZORPAY_SIGNATURE_INVALID` (key नसल्यास `503 RAZORPAY_CONFIG_MISSING`). बनावट पेमेंट कधीही मंजूर होऊ नये!
- **`TC-AMC-007`** (`SA-AMC-006`, Policy Override): `Policy` modal मध्ये grace `14`, collection `BLOCK`, admin `READ_ONLY`, past expiry date सेट करा → `GET /dairies/:id/entitlement` मध्ये `GRACE_PERIOD` / `EXPIRED` + `collectionAccess`/`dairyAdminAccess` अचूक बदलतात!
- **`TC-AMC-008`** (`SA-AMC-007`, `008`, `009`, `010`, Lifecycle): `Suspend` (reason <3 blocked; valid reason → `SUSPENDED` → entitlement `BLOCKED`) → `Reactivate` → `Close` (reason ≥ 3 → `CANCELLED`). `AMC Audit` modal मध्ये सर्व नोंदी दिसतात (मुख्य `/audit` मध्ये नाहीत!).
- **`TC-AMC-009`** (`SA-AMC-001`–`010`, Permission): `PLATFORM_OPERATOR` ला `GET` `200`, सर्व writes `403`.

---

## 12. Monitoring & Alerts (`TC-MON-001` – `TC-MON-004`)

- **`TC-MON-001`** (`SA-MON-001`, `002`): `/monitoring` उघडा → `Refresh Signals` व 10s auto-poll तपासा. `syncMetrics` व `onlineHardwareUnits` वर crash न होता `—`/`Not Collected` दिसते (`SA-BUG-004`). DB ping latency ms मध्ये दिसतो.
- **`TC-MON-002`** (`SA-ALT-001`, `002`): `/alerts` वर severity/status filters तपासा. एका QA `OPEN` alert ला `Acknowledge` करा → `ACKNOWLEDGED`, audit `ALERT_ACKNOWLEDGED`, SSE. *(Note: `PLATFORM_OPERATOR` ने केल्यासही audit `SUPER_ADMIN` नोंदवते — bug!)*
- **`TC-MON-003`** (`SA-ALT-003`): `Resolve Alert` मध्ये 4 chars टाकून error तपासा; नंतर `DFARM_QA_MANUAL_RESOLVED_OK` टाका → `RESOLVED`, Topbar bell badge -1. `F5` केल्यावर Resolution Notes गायब होतात का ते नोंदवा (Known Bug!).
- **`TC-MON-004`** (`SA-ALT-001`, Integration): Critical alert शून्य झाल्यावर Dashboard `Platform Sync Health` `HEALTHY` होतो का ते तपासा (open alerts ≤ 5 असल्यास).

---

## 13. Support Helpdesk Queue & Diagnostic Access (`TC-SUP-001` – `TC-SUP-007`)

- **`TC-SUP-001`** (`SA-SUPQ-001`, `002`): डेअरीने `PLATFORM` कडे escalate केलेले QA तिकिट `/support-queue` मध्ये दिसते का, `INTERNAL_DAIRY` नोट्स लपवलेल्या आहेत का, आणि शेतकरी `Dairy Farmer Producer (Redacted)` म्हणून दिसतो का ते तपासा.
- **`TC-SUP-002`** (`SA-SUPQ-003`): `PUBLIC` उत्तर व `Dairy Staff Coordination Only` (`PLATFORM_SHARED`) + `Request Additional Information` (`INFO_REQUESTED`) पाठवून Dairy Admin व Farmer App मध्ये visibility तपासा.
- **`TC-SUP-003`** (`SA-SUPQ-004`): `L2_HARDWARE` वर escalate करा (reason < 5 blocked; valid → `escalation_level + 1`, `ESCALATED_TEAM`).
- **`TC-SUP-004`** (`SA-SUPQ-005`): `Mark Platform Ticket Resolved` (note ≥ 5) → `RESOLVED`, public resolution message + notification outbox.
- **`TC-SUP-005`** (`SA-SUPA-002`, **CRITICAL CHECK**): `/support-access` मध्ये QA डेअरी, scope `Read-Only Telemetry Diagnostics` (`read_only_diagnostics`), `15 Minutes`, justification ≥ 15 chars देऊन `Authorize & Start Support Session` दाबा. **Expected Source Defect:** Migration `033` `chk_support_scope` मुळे Real PostgreSQL वर `503 DATABASE_UNAVAILABLE` येईल! (Defect Report अनिवार्य!)
- **`TC-SUP-006`** (`SA-SUPA-001`, `003`, `004`): Active session (जर DB मध्ये valid scope असेल) असताना Topbar pulsing banner, countdown timer, आणि `Revoke Now` → banner गायब, history `REVOKED`, audit `SUPPORT_SESSION_REVOKED`.
- **`TC-SUP-007`** (`SA-SUPA-002`, `003`, Permission): `PLATFORM_OPERATOR` ने Request/Revoke केल्यास `403` येतो (UI मध्ये फॉर्म दिसूनही).

---

## 14. Reports, Audit, Platform Access & Settings (`TC-RPT-001` – `TC-SET-002`)

- **`TC-RPT-001`** (`SA-RPT-001`): सर्व 5 report types चालवून summary KPIs व rows तपासा. `sync_health` मध्ये Admin Compliance येणे व `audit_trail` मध्ये तारीख filter न चालणे हे known bugs नोंदवा.
- **`TC-RPT-002`** (`SA-RPT-002`, Security — CSV Formula Injection): `=CMD|' /C calc'!A0` सारख्या नावाने synthetic QA record असल्यास CSV export उघडून सेल `'=CMD...` असा quote/neutralize झाला आहे का ते तपासा (`SA-BUG-012b`). तसेच JSON export valid आहे का पहा.
- **`TC-AUD-001`** (`SA-AUD-001`, `002`, `003`): Search, Action filter, Target filter, Payload Inspector Modal (`metadata`, UTC timestamp, IP), आणि JSON export तपासा.
- **`TC-AUD-002`** (`SA-AUD-004`, Security): Approved API client मधून `POST /api/v1/super-admin/audit` कॉल करा (`SUPER_ADMIN` token सह) → `403 AUDIT_DIRECT_WRITE_FORBIDDEN`!
- **`TC-PA-001`** (`SA-PA-001`, `002`): Hidden route `/platform-access` उघडा → `SUPER_ADMIN` साठी सर्व 14 badges हिरवे; `PLATFORM_OPERATOR` साठी फक्त authorized tokens हिरवे.
- **`TC-SET-001`** (`SA-SET-001`, Security): `/settings` वर कोणतीही password, secret key, `DOVE_SMS_AUTHKEY`, `RAZORPAY_KEY_SECRET`, DB connection string दिसत नाही याची खात्री.
- **`TC-SET-002`** (`SA-SET-001`, Accuracy): `SMS` व `Email` status कार्ड्स backend `/super-admin/settings` JSON शी जुळवा (`smsGateway` hardcoded `Operational` badge bug तपासा!).
