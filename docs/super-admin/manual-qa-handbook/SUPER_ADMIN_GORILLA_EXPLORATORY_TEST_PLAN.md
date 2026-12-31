# DFarm Super Admin — Gorilla Testing व Exploratory Testing Plan

**दस्तऐवज क्रमांक:** Document 5 of 9  
**Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**उद्देश:** नेहमीच्या सरळ scripted test cases मध्ये न सापडणारे race conditions, duplicate submits, stale tabs, network glitches, navigation quirks व unusual user sequences सुरक्षितपणे शोधणे.

> [!WARNING]
> **सुरक्षितता मर्यादा (Controlled Gorilla Testing):**  
> - DoS, high-volume load/stress, automated destructive fuzzing किंवा random production mutations **सक्त मनाई** आहेत.  
> - फक्त `DFARM_QA_MANUAL_` synthetic records व isolated QA/Staging environment वापरा.  
> - एकाच वेळी एकाच व्यक्तीने धीम्या व नियंत्रित गतीने कृती करा (OTP rate limits लक्षात ठेवा!).

---

## 1. Core Cross-Module Gorilla Scenarios (GOR-001 ते GOR-022)

| Test ID | Target Module | Target Function | Initial State | Exact Gorilla Steps | Expected Behavior | Possible Failure | What Tester Should Observe | Evidence to Capture |
|---|---|---|---|---|---|---|---|---|
| `GOR-001` | Dairy Mgmt | `SA-DM-003` | Create Dairy Step 2 valid | `Provision Dairy & Dispatch Invite` वर वेगाने 2–3 वेळा क्लिक करा (double-click) | फक्त 1 डेअरी, 1 DB, 1 email तयार व्हावा (`if (mutation.isPending) return`) | 2 parallel POST → duplicate `409` किंवा 2 invite emails | Network tab मधील POST संख्या व `/dairies` यादी | Network screenshot + `/dairies` count |
| `GOR-002` | Dairy Mgmt | `SA-DM-003` | Step 2 submit चालू | `Provision` दाबून 1 सेकंदात `F5` (Refresh) करा | Control-plane मध्ये एकच record किंवा काहीच नाही; duplicate नाही | अडकलेला `PROVISIONING` status किंवा अर्धवट record | Refresh नंतर `/dairies` व `Provisioning Status` | Screenshot + Network status |
| `GOR-003` | Dairy Mgmt | `SA-DM-002` | Modal Step 1 | अर्धा फॉर्म भरा → `X` / Esc / Backdrop ने बंद करा → लगेच पुन्हा उघडा | सर्व fields स्वच्छ reset (Known bug: `morningShiftEndHour` `14→13`, `snfRequired` `true→false`) | जुने नाव/mobile चिकटून राहतात किंवा defaults बदलतात | प्रत्येक field ची जुनी vs नवीन value | Before/After screenshots |
| `GOR-004` | Dairy Mgmt | `SA-DM-008` / `009` | Active QA डेअरी | दोन tabs (A व B) मध्ये `/dairies/:id` उघडा. Tab A मध्ये `Suspend` करा. Tab B refresh न करता `Suspend` परत किंवा `Config Save` करा | Tab A नंतर SSE मुळे Tab B सुद्धा आपोआप अपडेट व्हावा (`DAIRY_SUSPENDED`) | Stale Tab B वरून विसंगत कृती / जुना badge | Tab B वर banner बदलतो का? | Two-tab recording / screenshots |
| `GOR-005` | Central Store | `SA-CS-006` | Product `v1`, stock `10` | दोन tabs मध्ये `Adjust Stock` modal उघडा; Tab A `+5`, मग Tab B refresh न करता `-3` | Tab B ला `409 CONCURRENT_STOCK_CONFLICT`; stock `15` राहतो | Silent overwrite (`7` किंवा `12`) | Movement history मध्ये किती rows आहेत? | Both tab screenshots + movements |
| `GOR-006` | Central Store | `SA-CS-003` | Create Product modal | `Create Central Product` वर double-click करा | 1च SKU row तयार व्हावा; दुसरी `409` किंवा disabled button | Duplicate error दिसेल पण पहिली यशस्वी | Network POST count & list count | Network + table |
| `GOR-007` | Central Store | `SA-CS-001` | 5+ products | Search + Category + Availability + Visibility filters वेगाने 5 वेळा आलटून-पालटून बदला | UI freeze नाही, शेवटच्या filter चेच परिणाम दिसतात (no stale race) | जुना response उशिरा येऊन चुकीची यादी दाखवतो | Query result vs selected dropdown value | Screenshots + DevTools timing |
| `GOR-008` | Central Store | `SA-CS-006` | Image upload चालू | 2 MB PNG upload दाबल्याबरोबर modal बंद करा किंवा दुसऱ्या page वर जा | Upload clean handle; UI crash नाही; refresh नंतर स्थिती स्पष्ट | Unhandled promise / broken thumbnail | Console errors + refresh state | Console log + thumbnail |
| `GOR-009` | Central Orders | `SA-CO-004` | `PLACED` order | `Accept` वर वेगाने 2 वेळा क्लिक करा (2 tabs सह सुद्धा) | दुसऱ्या वेळी `409 INVALID_ORDER_TRANSITION`, timeline मध्ये 1च `ACCEPTED` | Duplicate timeline entries | Timeline modal + Network | Timeline screenshot |
| `GOR-010` | Central Orders | `SA-CO-007` | Coverage Policy modal | Policy बदलताना modal बंद करून परत उघडा; नंतर आधी save न करता tab switch करा | Unsaved बदल discard; शेवटची saved policy लोड | Dirty state लिक होऊन पुढच्या save मध्ये जाते | Reopen केलेली PIN यादी | Before/After |
| `GOR-011` | Tenant DB | `SA-DB-001` / `007` | `/databases?dairyId=A` | Loading चालू असतानाच `Target Dairy` B निवडा → लगेच `Tables Catalog` tab वर जा | Dairy B चेच tables दिसतात (A चे डेटा B मध्ये कधीही दिसता कामा नये!) | Cross-tenant UI flicker / stale table name | Header DB name vs table rows | Screenshot |
| `GOR-012` | Tenant DB | `SA-DB-007` | Page 2 active | Page 2 वर असताना Table Switcher मधून छोटा (2 rows) table निवडा | `recordsPage` आपोआप `1` वर reset (`setRecordsPage(1)`) व rows दिसतात | Blank table `"Page 2 of 1"` | Page counter & visible rows | Screenshot |
| `GOR-013` | Tenant DB | `SA-DB-001` | Direct URL | `/dairies/<DAIRY_B_ID>/database` व `/databases?dairyId=invalid-uuid` उघडा | Valid handling + error message; crash नाही | Known bug: `<DAIRY_B_ID>` ऐवजी Dairy A निवडली जाते! | URL vs Header selected dairy | Screenshot + console |
| `GOR-014` | Admins | `SA-ADM-001` / `006` | `/admins` | Dairy Admins tab वर `"sahyadri"` search टाका → `Platform Staff & Operators` tab वर switch करा | Clear किंवा scoped search (Known quirk: `search` shared राहतो म्हणून Staff यादी रिकामी दिसते!) | Tester ला सर्व operators गायब झाल्याचा भास | दोन्ही tabs मधील search box | Screenshots |
| `GOR-015` | Locations | `SA-LOC-002` | Adjust Pin modal | Modal उघडा, browser window resize (`1440 → 390 → 1440`) करा, pin drag करा | Modal तुटत नाही; Save बटण व coordinates दिसतात | Google Maps grey tiles किंवा Save बटण स्क्रीनबाहेर | Responsive layout | Screenshots |
| `GOR-016` | Rate / FAT-SNF | `SA-RP-002` / `SA-FS-003` | Create Policy / Draft | Policy मध्ये 5 brackets जोडा, मधला remove करा, अवैध value → करेक्ट → resubmit | Form error स्वच्छ निघून जातो व अचूक brackets save होतात | Remove केल्यावर चुकीच्या index चा bracket जातो | Save केलेली expanded version list | Before/After |
| `GOR-017` | AMC | `SA-AMC-002` | Duplicate plan error | Duplicate plan name देऊन `409` येऊ द्या → फक्त शेवटी `_V2` जोडा → लगेच Save | Form values जपून राहतात व `_V2` यशस्वी; double-click नाही (`createPlanSubmittingRef`) | Modal बंद होऊन पुन्हा टाइप करावे लागते | Preserved inputs & 1 plan created | Screenshots |
| `GOR-018` | AMC | `SA-AMC-004` | `PENDING_PAYMENT` sub | `Activate Now` वर double-click करा | 1च `ACTIVE` स्थिती, audit दुहेरी नाही | Duplicate revenue किंवा double audit | Realized Revenue व `AMC Audit` | Screenshots |
| `GOR-019` | Support | `SA-SUPA-002` / `003` | Active session (if DB allows) | `Back` → `Forward` → `F5` → 2nd tab वर `Revoke Now` | Tab 1 मधील Topbar pulsing banner SSE ने गायब होतो | Countdown timer नकारात्मक (`-00:05`) किंवा infinite polling | Timer display & Network requests | Network tab + screenshot |
| `GOR-020` | Auth / Shell | `SA-AUTH-005` / `006` | Active session | Tab A वर `Sign Out` करा; Tab B मध्ये लगेच कोणतेही save/refresh बटण दाबा | Tab B ला `401` → `dfarm:super-admin-auth-expired` → `/login` redirect | Tab B मध्ये save यशस्वी भासते किंवा infinite spinner | Network `401` + Tab B redirect | Screenshots |
| `GOR-021` | Network Chaos | Any GET/POST | QA session | DevTools → Network → `Offline` करा → page switch करा → `Online` करा (create/save वेळी **नको** फक्त एकदा controlled QA test साठी) | Clear timeout/network error; `Online` झाल्यावर SSE आपोआप reconnect (`window 'online' listener`) | कायमचा spinner किंवा SSE कधीच reconnect न होणे | EventStream reconnect & `DatabaseErrorBanner` | Network waterfall |
| `GOR-022` | Detail URLs | All `:id` routes | Logged in | `/dairies/not-a-uuid`, `/dairies/00000000-0000-0000-0000-999999999999`, `/activate?token=abc%20def<script>` | Clean `"Dairy Tenant Not Found"` / `"Invalid Activation Link"`; कोणतेही XSS alert नाही! | White screen crash किंवा raw HTML render | Console + rendered text | Screenshots |

---

## 2. Module-Specific Exploratory Charters (वेळमर्यादा: प्रत्येकी 15–20 मिनिटे)

| Charter ID | Module | Focus Mission | विशेष काय शोधायचे? |
|---|---|---|---|
| `EXP-01` | Login & Activation | URL manipulation, Back/Forward, expired/revoked links, tab duplication | Token कधीही `localStorage` किंवा URL logs मध्ये उघडा पडत नाही ना; redirect loops नाहीत ना |
| `EXP-02` | Dairy Onboarding Wizard | Unicode (मराठी नाव `सह्याद्री डेअरी`), special chars, लांब पत्ता, Back→Step1→Step2 डेटा टिकून राहणे | `Dairy Code` जनरेशन (`DF-GEN-xxxx` मराठी जिल्ह्यावर!), Step 2→1→2 केल्यावर `hasOwnShop` किंवा `mcState` हरवतो का? |
| `EXP-03` | Dairy Detail & Config | सर्व 5 tabs मध्ये झटपट फिरणे; config save नंतर `F5` आणि पुन्हा वाचणे | Unpersisted config fields, empty suspension reason, `0/0` hardware tab |
| `EXP-04` | Central Store & Orders | Unicode उत्पादने (`तूप`), 0.001 decimal stock, किंमत `0`, मोठ्या SKU (`64 chars`) | Rounding (`NUMERIC(12,3)`), negative stock edge, image replace केल्यावर जुना cache दिसतो का |
| `EXP-05` | Tenant DB Manager | Catalog filter switching, JSON payload extra/unknown columns, `null` vs `""`, long text overflow | Modal scrolling, 7+ columns असलेल्या tables मधील horizontal scroll, masked values |
| `EXP-06` | Policies & AMC | Decimal precision (`0.01`, `3.49`/`3.50` bracket boundary), IST midnight तारीख बदल | Leap/month-end expiry date (`31 Jan + 1 month`), duplicate plan whitespace |
| `EXP-07` | Support & Alerts | Long multi-line messages, `<script>`/HTML text escape तपासणी, rapid ack+resolve | XSS escaping (React text rendering), SSE duplicate event handling, farmer PII leak |
| `EXP-08` | Reports & Audit | मोठ्या date range (`2020-01-01` ते `2030-12-31`), उलट range (`start > end`), CSV formula cells | `start > end` वर स्वच्छ error येतो का; CSV मध्ये `,` व `"` आणि `=` बरोबर escape होतात का |
| `EXP-09` | Accessibility & Keyboard | फक्त `Tab`, `Shift+Tab`, `Enter`, `Escape` वापरून modals उघडणे-बंद करणे | Focus trap, modal `Escape` ने बंद होतो का, aria-labels, colour contrast |
| `EXP-10` | Browser Resize & Zoom | `100%`, `125%`, `150%` browser zoom व `1440/1280/768/390` viewports | Sticky headers, table action buttons कापले जातात का, bottom `Sign Out` बटण पोहोचते का |

---

## 3. Gorilla Defect नोंदणी चेकलिस्ट

प्रत्येक अपयश दिसल्यास ताबडतोब नोंदवा:
1. **Neमका Sequence:** (उदा. "Tab A उघडला → क्लिक → Refresh → Tab B...")
2. **Reproduction दर:** `1/3`, `3/3`, `intermittent`
3. **Browser + Viewport + Role**
4. **Network Tab:** Method, URL, HTTP Status, Sanitized Request/Response (Tokens/OTPs काढून!)
5. **Console Errors:** Exact stack/message
6. **DB/Data Impact:** Duplicate record तयार झाला का? जुना डेटा खराब झाला का?
