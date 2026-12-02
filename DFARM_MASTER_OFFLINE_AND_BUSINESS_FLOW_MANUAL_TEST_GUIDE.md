# DFarm Master Offline Collection, Identity, RFID Debit, Rate Sync, Permissions, Quality, Time & AMC — Manual Verification Guide

**Target Branch:** `fix/dfarm-offline-collection-business-flow`  
**Owner Safety Reminder:** Perform tests against a local or staging environment only. Verify empty states/banners before creating test records, and inspect PostgreSQL / IndexedDB DevTools alongside UI actions.

---

## Scenario 1: First Login Online and Initial Full Directory Download Across Multiple Pages
- **Precondition:** Dairy has multiple registered farmers (e.g., >50 spanning multiple pages if testing pagination, including farmers assigned to different centers). Collection App IndexedDB starts fresh or outdated. Backend & Collection App are online.
- **Exact UI action:** Log in on `apps/dfarm-collection-app` (`/login`) with a valid Collection Operator mobile number and OTP, then open the Collection workspace and press **F2** (`Directory`) or **F6** (`Settings`) after initial hydration completes.
- **Expected UI result:** Header shows Dairy Cooperative name, code, IST date, and `ONLINE` pill. Settings (`F6`) and Directory (`F2`) display `Directory: <N> Verified` (`isCompleteSnapshot: true`) with no hardcoded operator banners pre-filled on Login.
- **Expected backend/DB result:** Backend `GET /api/v1/customers/directory-sync` returns paginated active center/dairy customer records (`total`, `limit`, `offset`, `hasMore`, `nextOffset`, `serverVersion`, `tombstones`). Control-plane & tenant auth succeeds cleanly.
- **Expected ledger/sync status:** IndexedDB (`dfarm_collection_local_db` DB v3) populates `customers_cache`, `directory_sync_meta` (`isCompleteSnapshot = true`, `serverVersion`, `cachedCount`), and encrypted biometric templates inside `face_templates_encrypted`. No transaction ledger impact.
- **Failure condition:** Partial download is marked complete, pagination stops at page 1 leaving farmers missing offline, customers from other dairies/unauthorized centers appear, or hardcoded `"Pankaj"`/`"7755995615"` defaults appear on the login screen.

---

## Scenario 2: Reopening Collection App While Offline and Finding All Customers
- **Precondition:** Scenario 1 completed successfully so `directory_sync_meta.isCompleteSnapshot === true`.
- **Exact UI action:** Disconnect internet (browser DevTools `Offline` + OS network disabled), close the browser tab completely, reopen the Collection App URL, and search in Customer Directory (`F2`) or inline lookup by farmer code, normalized mobile digits, partial name, and normalized RFID UID.
- **Expected UI result:** App boots from PWA Service Worker (`public/sw.js`), opens `/collection` cleanly while `OFFLINE`, immediately lists all cached authorized patrons from IndexedDB, and returns exact matches by code, mobile, name, and RFID.
- **Expected backend/DB result:** Zero backend network requests succeed; no unhandled 500/white-screen crash.
- **Expected ledger/sync status:** IndexedDB `customers_cache` intact and isolated by `dairyId` and `centerId`; `offline_queue` untouched.
- **Failure condition:** Empty directory offline, app requires internet to search existing farmers, or a wrong customer is substituted when search returns 0 matches.

---

## Scenario 3: Existing Customer Face Recognition While Offline
- **Precondition:** Customer has an `ACTIVE` YuNet/SFace biometric enrollment (`consentVerified = true`, 128-D SFace embedding synced in Scenario 1). Network is offline. Camera permission granted.
- **Exact UI action:** Ensure camera video stream starts in `CustomerIdentityPanel`, have the registered farmer look into the camera at normal distance while offline.
- **Expected UI result:** Face pipeline transitions `FACE_DETECTED` -> `EMBEDDING_GENERATED` -> `MATCHING_CUSTOMER` -> `CUSTOMER_MATCHED`, showing the real patron's name, farmer code, balance, and voice announcement only after cosine similarity passes `DairyFaceMatcher` thresholds and ambiguity separation margin.
- **Expected backend/DB result:** No network call required during matching; in-memory decrypted templates are matched solely against active `dairyId` and permitted `centerId`.
- **Expected ledger/sync status:** No raw unencrypted embedding stored in `localStorage` or plaintext IndexedDB (`face_templates_encrypted` stores WebCrypto `AES-GCM` ciphertext + non-extractable key in `dfarm_biometric_keystore_v1`).
- **Failure condition:** `CUSTOMER MATCHED` appears merely on face bounding-box detection without SFace embedding match, cross-dairy/wrong-center/suspended customer matches, or plaintext embeddings appear in DevTools IndexedDB / `localStorage`.

---

## Scenario 4: Existing Customer Face Recognition After Browser Restart Offline
- **Precondition:** Customer biometric templates encrypted at rest in Scenario 1; app currently offline.
- **Exact UI action:** Fully close the browser window, reopen the Collection App while internet remains disconnected, and present the same registered customer to the camera.
- **Expected UI result:** `HardwareContext` re-hydrates `face_templates_encrypted`, decrypts using the persisted non-extractable `CryptoKey` in `dfarm_biometric_keystore_v1` in memory only, initializes cached `/models/*.onnx` + `/ort-wasm-*.wasm/.mjs` from PWA `WASM_CACHE`, and accurately identifies the farmer offline.
- **Expected backend/DB result:** None (pure local verification).
- **Expected ledger/sync status:** Encrypted template store and keystore survive restart cleanly; matching state remains isolated to active dairy & center.
- **Failure condition:** Recognition fails after restart because ONNX/ORT-WASM assets weren't precached by `sw.js`, key was ephemeral only, or decrypted templates remain in persistent plaintext storage.

---

## Scenario 5: Unknown Person Offline Is NOT Classified as Existing Customer
- **Precondition:** Camera initialized, models loaded, network offline. Person in front of camera is NOT enrolled for the current dairy/center.
- **Exact UI action:** Have an unregistered person stand before the camera and wait for recognition cycles to complete.
- **Expected UI result:** UI enters `UNKNOWN_PERSON` state (never `CUSTOMER_MATCHED`), displays `Unknown person — not matched`, refuses auto-selection of any customer, and highlights the explicit `REGISTER NEW CUSTOMER` button plus manual/RFID fallback.
- **Expected backend/DB result:** None.
- **Expected ledger/sync status:** Zero auto-created synthetic customer records and zero collection attempts attached to a random patron.
- **Failure condition:** System selects the closest wrong farmer below threshold or within ambiguity margin (`AMBIGUOUS_SEPARATION_BELOW_MARGIN`), or fabricates a customer record automatically from the detected face.

---

## Scenario 6: Model Initialization Failure Handling
- **Precondition:** Block or corrupt `/models/face_detection_yunet_2023mar.onnx` or `/models/face_recognition_sface_2021dec_int8.onnx` in DevTools Network/Cache (or test without cached models offline).
- **Exact UI action:** Load the Collection App `/collection` workspace and observe `useCamera.ts` / `CustomerIdentityPanel` / `MachineHealthBar`.
- **Expected UI result:** `useCamera` reports `MODEL_INITIALIZATION_FAILED`, `modelsReady` stays `false`, visible alert explains model initialization failed with a `Retry Face AI` button, `MachineHealthBar` shows `Init Failed` / `Model Failed` (NOT `Ready` / `Loaded`), and operator can continue via RFID scan or manual customer lookup.
- **Expected backend/DB result:** None.
- **Expected ledger/sync status:** No false face-match telemetry emitted.
- **Failure condition:** App silently sets `modelsReady = true` or shows green `Ready`/`Loaded` indicators when YuNet or SFace fails to initialize.

---

## Scenario 7: RFID Customer Card Identification (Hyphenated and Non-Hyphenated UID)
- **Precondition:** Dairy Admin assigned an active farmer intake RFID card with UID e.g. `RF-AB:12-34CD`.
- **Exact UI action:** Scan/enter `rfab1234cd` or `RF:AB:12:34:CD` or `RF-AB-12-34-CD` into the Collection App RFID input/scanner both online and offline.
- **Expected UI result:** `normalizeRfidUid` normalizes both DB/cache and input to `RFAB1234CD`, immediately identifies the assigned active farmer (`CARD_PURPOSE = FARMER_MILK_INTAKE`), and loads Customer Dossier Card.
- **Expected backend/DB result:** Online `GET /api/v1/rfid/lookup/:uid` matches normalized UID in Postgres via `REPLACE(REPLACE(REPLACE(UPPER(rc.card_uid), ':', ''), '-', ''), ' ', '')` and returns `lookupStatus: 'MATCHED_FARMER'`.
- **Expected ledger/sync status:** Customer selected in intake mode (`COLLECTION_ATTEMPT`), crediting customer on commit.
- **Failure condition:** Card fails lookup when hyphen/colon casing differs, or fails with regex validation errors.

---

## Scenario 8: Lost, Blocked, Revoked, Unassigned, and Wrong-Center RFID Card Handling
- **Precondition:** Prepare 5 test RFID cards: (a) marked `LOST`, (b) `BLOCKED`, (c) `REVOKED` or unassigned via `POST /rfid/unassign`, (d) unassigned/unknown UID, and (e) assigned to a farmer at a different center or dairy.
- **Exact UI action:** Scan/submit each card UID in the Collection App RFID box.
- **Expected UI result:** Explicit error banner displays exact backend/cache reason (`LOST_CARD`, `BLOCKED_CARD`, `REVOKED_CARD`, `UNASSIGNED`, `NOT_FOUND`, `CENTER_MISMATCH`) and refuses to load any customer. Note: unassigned farmer card returns `UNASSIGNED` (NOT `ACTIVE`).
- **Expected backend/DB result:** `POST /rfid/unassign` sets `rfid_cards.status = 'UNASSIGNED'` (not `'ACTIVE'`); `GET /rfid/lookup/:uid` returns explicit rejection `lookupStatus` with HTTP 200 diagnostic envelope or 403/404 where scoped.
- **Expected ledger/sync status:** Zero collection or sale transactions allowed against rejected cards.
- **Failure condition:** Unassigned card still behaves as `ACTIVE`, wrong-center card matches across centers, or silent no-op occurs without explicit error banner.

---

## Scenario 9: Special Dairy Milk Debit RFID Card Debit Workflow
- **Precondition:** Dairy Admin issued a `DAIRY_MILK_DEBIT` RFID card via `Dairy Admin -> RFID Registry -> Dairy Milk Debit RFID Cards` (with `issuedLabel`, optional `linkedCustomerId`, and `maxDailyLiters`) AND set active Dairy Sales Rates (`COW`/`BUFFALO`) under `Dairy Admin -> Dairy Profile -> Dairy Sales Rates`.
- **Exact UI action:** Scan the Dairy Debit RFID card in Collection App, verify category & rate, enter/measure quantity (Liters), optional Fat/SNF/CLR, and click `RECORD DAIRY SALE (DEBIT)`.
- **Expected UI result:** UI switches cleanly to **Dairy Debit Sale Mode** (showing card label, holder, max daily limit, linked customer debit warning, and Dairy Sales Price rather than farmer buy rate). After save, queue/commit updates and card state resets cleanly.
- **Expected backend/DB result:** Creates record in `dairy_milk_sales` (`POST /api/v1/sales` or `/sales/sync/bulk` when offline->online), sets status `COMPLETED`. Visible in `Dairy Admin -> Milk Collection Register -> Dairy Sales / RFID Debit` tab.
- **Expected ledger/sync status:** Posts balanced double-entry journal in `dairy_sales_ledger_journals` + `dairy_sales_ledger_entries` (`DEBIT DAIRY_DEBIT_RECEIVABLE`, `CREDIT MILK_SALES_REVENUE`) SEPARATELY from farmer milk purchase expense; if `linkedCustomerId` is present, also posts `DAIRY_MILK_SALE_DEBIT` in `ledger_transactions` reducing that farmer's net balance.
- **Failure condition:** Sale mixes into farmer milk procurement credits, uses procurement buy rate instead of Dairy Sales Rate, or violates daily liter cap.

---

## Scenario 10: Offline Provisional Customer Registration and Transactions Before Internet Returns
- **Precondition:** Collection App is OFFLINE. A genuinely new farmer (not in directory) arrives.
- **Exact UI action:** Click `REGISTER NEW CUSTOMER`, fill Name, Mobile Number, Village, Permitted Milk Category, Consent checkbox (optional Face Capture / RFID), and submit. Select the newly created provisional record (`PROV-...`, badge `PENDING_SERVER_RECONCILIATION`) and record 2 offline milk collection intakes against them. Close & reopen the browser offline.
- **Expected UI result:** Provisional customer persists in IndexedDB `pending_customer_registrations` with `reconciliationStatus = 'PENDING_SERVER_RECONCILIATION'`, NEVER impersonates an approved server customer, and both dependent transactions persist in `offline_queue` referencing the provisional UUID across restart while offline.
- **Expected backend/DB result:** None while offline. Unresolved provisional UUID transactions MUST NOT pass straight into normal bulk sync before customer reconciliation.
- **Expected ledger/sync status:** Both `pending_customer_registrations` and `offline_queue` retain durable entries visible under `F5 Queue`.
- **Failure condition:** Transactions fail to queue for a provisional customer, provisional customer is faked as `ACTIVE` server customer, or data vanishes after offline browser restart.

---

## Scenario 11: Offline Provisional Customer Reconciliation With Existing Server Customer
- **Precondition:** A provisional customer created offline has a normalized mobile number that ALREADY exists on the server within the same dairy (with matching name/center). Network is restored.
- **Exact UI action:** Restore internet connectivity and trigger/observe `Sync Engine` (`Flush Queue Now` or auto online event).
- **Expected UI result:** `sync-engine.ts` first runs `reconcilePendingProvisionalCustomers`, receives `RECONCILED_EXISTING`, remaps the local provisional UUID -> canonical server customer ID across `offline_queue` + `completed_transactions`, and then submits dependent milk collections cleanly (`SYNCED`).
- **Expected backend/DB result:** `POST /api/v1/customers/reconcile-provisional` finds existing customer within same dairy, writes `customer_offline_reconciliations` (`RECONCILED_EXISTING`), then `POST /collections/sync/bulk` posts collections under canonical `customerId`.
- **Expected ledger/sync status:** Balanced `MILK_COLLECTION_CREDIT` + contra `MILK_PURCHASE_EXPENSE` posted to canonical customer's ledger; zero duplicate customer created.
- **Failure condition:** Duplicate customer created with same mobile number, or bulk sync runs before reconciliation and rejects transactions with foreign-key customer errors.

---

## Scenario 12: Offline Provisional Customer Reconciliation With Brand-New Customer
- **Precondition:** Provisional customer created offline has a brand-new unique mobile number not present in the dairy. Network is restored.
- **Exact UI action:** Restore connectivity and trigger `Flush Queue Now` (`F5`).
- **Expected UI result:** Provisional customer reconciles as `CREATED_NEW` (server issues canonical `farmerCode` & UUID), local transactions remap to the canonical customer ID, queue drains to `SYNCED`, and customer directory refreshes.
- **Expected backend/DB result:** `POST /api/v1/customers/reconcile-provisional` idempotently inserts into `customers` and `customer_offline_reconciliations` (`CREATED_NEW`), then `POST /collections/sync/bulk` commits dependent transactions cleanly.
- **Expected ledger/sync status:** Canonical farmer ledger credits reflect all synced offline collections atomically without data loss.
- **Failure condition:** Provisional customer is submitted multiple times creating duplicates, or dependent collections are dropped/rejected permanently.

---

## Scenario 13: Offline Provisional Customer Conflict Resolution in Dairy Admin
- **Precondition:** Offline provisional customer uses an existing farmer's mobile number within the same dairy, OR another conflicting identity attribute (e.g., significantly different name on existing mobile or conflicting RFID card). Network restores.
- **Exact UI action:** Sync Collection App, inspect `F5` queue -> shows `CONFLICT_REVIEW_REQUIRED` / `MANUAL_REVIEW`. Then log into **Dairy Admin -> Pending Approvals**, locate the **Offline Provisional Registration Conflicts** panel, click `Resolve Conflict`, select the canonical customer, and submit. Re-sync Collection App (`F5`).
- **Expected UI result:** Sync Engine NEVER silently merges two different people; moves conflicting provisional record to `CONFLICT_REVIEW_REQUIRED` and pauses dependent transactions in `MANUAL_REVIEW`. After Dairy Admin maps canonical customer (`POST /customers/reconciliations/:id/resolve`), next Collection App sync resolves the mapping and drains dependent intakes.
- **Expected backend/DB result:** Backend returns HTTP 409 (`CONFLICT_REVIEW_REQUIRED`), stores conflict row in `customer_offline_reconciliations`, updates `resolved_customer_id` cleanly upon Dairy Admin resolution.
- **Expected ledger/sync status:** No money is credited to an unverified person until conflict is explicitly resolved by Dairy Admin.
- **Failure condition:** Two distinct farmers are silently merged under the wrong account, or dependent transactions remain permanently unrecoverable.

---

## Scenario 14: Rate Chart Sync From Supply-Chain / Dairy Admin URL to Collection App
- **Precondition:** Dairy Admin creates, submits, approves (with different user), and publishes `COW` and `BUFFALO` rate charts (`POST /rate-charts/:id/activate`). Include both `ORGANIZATION_WIDE` and `CENTER_SPECIFIC` variants if testing precedence.
- **Exact UI action:** On Collection App, click `Sync Now` in `Settings (F6)` or log in / reconnect online (`ratesApi.downloadRateCharts`).
- **Expected UI result:** Collection App downloads both center-specific and org-wide active charts (`includeOrgWide=true`), preserves both in IndexedDB `rate_charts_cache` without overwriting org-wide with center-wide, and displays exact `baseRate`, `baseFat`, `baseSnf`, `fatStepRate`, `snfStepRate`, and min/max fat/snf bounds in `Settings (F6)` and `TransactionSummaryPanel`.
- **Expected backend/DB result:** `GET/POST /api/v1/rates/sync` returns active approved rate versions with `rateChartId`, `versionId`, `versionNumber`, `centerScope`, `formulaDefinition`, and matrix cells.
- **Expected ledger/sync status:** Rate lookup offline uses exact synced chart version and stamps `rateChartVersion` on queued transactions.
- **Failure condition:** `rate_charts_cache` collision overwrites COW/BUFFALO or ORG/CENTER charts, org-wide charts fail to sync when operator has `centerId`, or UI falls back to hardcoded ₹38.50 / ₹58.00 rates.

---

## Scenario 15: Collection Entry Calculation in Offline Mode
- **Precondition:** Valid `COW` / `BUFFALO` rate charts cached locally (Scenario 14). Network is OFFLINE. Open shift session exists.
- **Exact UI action:** Identify customer offline, enter `Fat = 4.2`, `SNF = 8.6`, `Weight = 12.50` L, inspect live rate calculation in `TransactionSummaryPanel`, and save.
- **Expected UI result:** `ratePerLiter` and `totalAmount` match backend `RateCalculationService` rounding rules (`roundHalfUp`), and `SaveTransactionButton` queues the item with explicit `rateChartVersion` & `appliedRatePerLiter`. If no valid rate chart is cached for the milk category, save is blocked (`RATE_CHART_UNAVAILABLE`).
- **Expected backend/DB result:** When synced later online, server verifies rate version & records transaction with consistent `applied_rate_per_unit` and `total_amount`.
- **Expected ledger/sync status:** Double-entry `ledger_entries` balances (`CREDIT CUSTOMER_PAYABLE` = `DEBIT MILK_PURCHASE_EXPENSE` = `total_amount`).
- **Failure condition:** Missing rate chart triggers a fake ₹38.00 / ₹38.50 fallback rate instead of blocking cleanly, or rounding disagrees between offline UI and server.

---

## Scenario 16: Milk Measurement Input Order and Manual/Machine Provenance
- **Precondition:** Collection workspace open; analyzer & scale disconnected (or partially connected).
- **Exact UI action:** Inspect `MeasurementPanel` and `ReadingCard`, enter inputs via keyboard (`1. Milk Quantity (Liters)` -> `2. Fat (%)` -> `3. SNF (%)` -> `4. CLR / Density`), optionally override a hardware value, save intake, then inspect the record in `Dairy Admin -> Milk Collection Register` and Receipt modal.
- **Expected UI result:** Panel renders strictly in order **Weight -> Fat -> SNF -> CLR**, displays explicit source badges (`MANUAL`, `MACHINE`, `DERIVED`) per field, never renders `"N/A L"`, never forces `clrDensity = 28.0` when CLR is left blank (`null`), and displays real disconnected hardware banners rather than fake `Scale: STABLE`.
- **Expected backend/DB result:** `milk_collections` persists `clr_density` (nullable), `temperature_c` (nullable), `weight_source`, `fat_source`, `snf_source`, `clr_source`, `manual_override`, `override_reason`, `raw_scale_frame`, `raw_analyzer_frame`.
- **Expected ledger/sync status:** Dairy Admin Register displays source flags (`Src: M/M/M` or `MANUAL/DERIVED`) cleanly in table & receipt modal.
- **Failure condition:** Empty CLR saves `28.0`, empty temp saves `25.0`, or manual entries are mislabeled `MACHINE`.

---

## Scenario 17: SNF Formula Computation From CLR + Fat and SNF Editing
- **Precondition:** Dairy Admin configured SNF formula under `Dairy Profile -> SNF Formula Config` (`PUT /settings/snf-formula`, e.g. `CLR / 4.0 + 0.21 * FAT + 0.36` or custom coefficients). Collection App has synced `snfFormula`.
- **Exact UI action:** In `MeasurementPanel`, ensure `Auto SNF from CLR` is enabled, enter `Fat = 4.0`, `CLR = 28.0`. Verify computed SNF (`28/4 + 0.21*4 + 0.36 = 8.20%`). Next, manually edit `SNF` to `8.40%` (or click `CLR -> SNF` / `SNF -> CLR` derive helpers).
- **Expected UI result:** Entering CLR + Fat auto-computes SNF and marks `snfSource = 'DERIVED'` with `snfFormulaVersion`; editing SNF manually switches `snfSource = 'MANUAL'` cleanly without overwriting manual input.
- **Expected backend/DB result:** `snf_formula_configs` stores active version; `milk_collections` records `snf_formula_version` and `snf_formula_expression`.
- **Expected ledger/sync status:** Synced intake preserves both measured/edited SNF, optional nullable CLR, and formula version metadata.
- **Failure condition:** Hardware analyzer without CLR synthesizes fake CLR values, or manual SNF edits are immediately overwritten by a formula loop.

---

## Scenario 18: Missing Analyzer/Scale Hardware Honest Disconnected State
- **Precondition:** No physical USB/Serial weighing scale, lactometer/analyzer, or Serial RFID reader is attached to the terminal.
- **Exact UI action:** Inspect `MachineHealthBar` footer, `ReadingCard`, `DeviceDiagnostics (F4)`, and `ReconnectWizard` (`Send Hardware Ping Test`), plus `Dairy Admin -> RFID Registry` banner.
- **Expected UI result:** Every disconnected peripheral displays `Not Connected` / `DISCONNECTED`. Clicking `Send Hardware Ping Test` on a disconnected device reports an explicit failure (`Hardware device is DISCONNECTED...`) rather than fake `Latency 8ms • Stream OK`. `RfidReaderDriver.isConnected()` returns `false` unless Web Serial is connected (separate from `isKeyboardWedgeListening()`).
- **Expected backend/DB result:** Unattached devices are not reported online.
- **Expected ledger/sync status:** Intake recorded cleanly using `MANUAL` provenance if manual entry is permitted.
- **Failure condition:** Any UI shows fake `Scale: STABLE`, `Connected`, `Latency 8ms OK`, or synthesizes weight/fat/SNF/temp/CLR numbers.

---

## Scenario 19: Shift Open and Close Across India 00:00–05:30 IST Boundary
- **Precondition:** Test between `00:00` and `05:30 IST` (which is previous UTC calendar day between `18:30` and `23:59 UTC`) with dairy timezone set to `Asia/Kolkata`.
- **Exact UI action:** Call `GET /api/v1/auth/server-time` / inspect Collection App `OpenSessionModal`, Collection Header IST badge, and `Dairy Admin -> Dashboard` default date picker. Open and close a shift session and record an intake.
- **Expected UI result:** Business date and shift default to the **Asia/Kolkata calendar date** (not UTC yesterday date from `.toISOString().split('T')[0]`), `CollectionHeader` shows accurate `IST` business date, and Dashboard metrics match today's IST date.
- **Expected backend/DB result:** `DairyTimeService` (`formatDateInTimeZone`, `resolveShiftInTimeZone`) resolves `business_date` and `shift` consistently in the dairy's configured `organizations.timezone` (e.g., `Asia/Kolkata`).
- **Expected ledger/sync status:** Sessions and `milk_collections.business_date` match IST date without off-by-one midnight shift errors.
- **Failure condition:** Opening a session or viewing Dashboard between 00:00 and 05:30 IST shows yesterday's UTC date or writes transactions to yesterday's ledger date.

---

## Scenario 20: Dairy Admin Permission Grant and Revoke Reflected in Backend and UI
- **Precondition:** Logged in as Primary Dairy Admin (user A) and have a secondary staff member (user B, e.g., `SUPERVISOR` or `COLLECTION_OPERATOR`) in `Staff Management`.
- **Exact UI action:** In `Dairy Admin -> Staff & Permissions`, click `Permissions` on user B, select `APPROVE_RATE_CHART`, choose `GRANT`, enter audit reason (>=5 chars), submit. Refresh user B session (`GET /auth/admin/me`), inspect Rate Chart screen. Next, `REVOKE` `APPROVE_RATE_CHART` with a reason and re-check user B's Rate Chart UI & backend API.
- **Expected UI result:** Granted user B sees the `Approve` action button; after `REVOKE`, `Approve` disappears immediately on refresh/reload and `Permission Audit` modal displays both `GRANTED` and `REVOKED` entries with actor, target, timestamp, and reason. Primary Admin does not rely on a hardcoded `['ALL']` blindspot.
- **Expected backend/DB result:** `staff_permission_grants` & `staff_permission_audit_logs` persist rows; revoked permission calls to `POST /rate-charts/:versionId/approve` return HTTP `403`.
- **Expected ledger/sync status:** No financial impact; authorization state enforced dynamically from Postgres.
- **Failure condition:** UI shows `permissions: ['ALL']` bypass, revoking a permission in DB still permits the action via role fallback/bypass, or `SHIFT_SUPERVISOR` causes DB role check failure.

---

## Scenario 21: Rate Chart Create / Edit / Submit / Approve / Publish Separation of Duties
- **Precondition:** User A has `CREATE_RATE_CHART`, `EDIT_RATE_CHART`, `SUBMIT_RATE_CHART`. User B has `APPROVE_RATE_CHART` and `PUBLISH_RATE_CHART`.
- **Exact UI action:**
  1. Log in as User A -> Create Draft Rate Chart -> Edit Draft (`PUT /rate-charts/:versionId`) -> Click `Submit` (`POST /rate-charts/:versionId/submit`).
  2. Log in as User B -> View `SUBMITTED` chart -> Click `Approve` (`POST /rate-charts/:versionId/approve`) -> Click `Publish` (`POST /rate-charts/:versionId/activate`).
- **Expected UI result:** UI updates cleanly through `DRAFT` -> `SUBMITTED` -> `APPROVED` -> `ACTIVE`, shows `Checker Approved` indicator and disables Edit once submitted. Trying to activate an unapproved `DRAFT` fails cleanly.
- **Expected backend/DB result:** `rate_chart_versions` transitions statuses cleanly (`submitted_by`, `submitted_at`, `approved_by`, `approved_at`, `published_by`, `published_at`); `rate_charts.is_active` switches atomically for same dairy/category/scope; `audit_logs` records each transition.
- **Expected ledger/sync status:** Collection App picks up newly published rate version on next sync.
- **Failure condition:** Unapproved draft activates directly onto collection kiosks, or creator edit button mutates already submitted/published versions.

---

## Scenario 22: Rate Chart Maker Cannot Approve Their Own Rate Chart
- **Precondition:** User A holds BOTH `CREATE_RATE_CHART`/`SUBMIT_RATE_CHART` AND `APPROVE_RATE_CHART`. User A creates and submits a draft rate chart.
- **Exact UI action:** Still logged in as User A, inspect the submitted rate chart in `RateChartManagement` (`SUBMITTED` row) and also attempt `POST /api/v1/rate-charts/:versionId/approve` directly.
- **Expected UI result:** Approve button is disabled with caption `Own Submission` and tooltip `"Maker-checker violation: the operator who created or submitted this rate chart cannot approve it"`.
- **Expected backend/DB result:** Even if called directly via HTTP API with User A's token, backend returns HTTP `403` (`MAKER_CHECKER_SELF_APPROVAL_PROHIBITED`).
- **Expected ledger/sync status:** Chart remains `SUBMITTED`; cannot proceed to `APPROVED` or `ACTIVE`.
- **Failure condition:** User A can self-approve their own submitted rate chart in either UI or API.

---

## Scenario 23: Double-Entry Ledger Balance Check for Milk Procurement
- **Precondition:** Milk intake committed (online or synced offline) for a farmer (`totalAmount = 525.00`).
- **Exact UI action:** View farmer's Customer Ledger in `Dairy Admin -> Customer Ledger`, then query Postgres `ledger_transactions` and `ledger_entries` for the transaction's `journal_id` / `ledger_transaction_id`.
- **Expected UI result:** Customer Ledger displays `MILK_CREDIT` credit of `₹525.00`, and customer's `pendingBalance` / `credit_balance` increases by `₹525.00`.
- **Expected backend/DB result:** `PostgresCollectionTransactionRepository.saveAtomicIntake` inserts TWO balanced rows in `ledger_entries`: `CREDIT` to `CUSTOMER_PAYABLE` (`525.00`) and `DEBIT` to `MILK_PURCHASE_EXPENSE` (`525.00`), so `SUM(DEBIT) - SUM(CREDIT) == 0`.
- **Expected ledger/sync status:** `ledger_transactions.status = 'POSTED'` and trial balance sum equals 0.00.
- **Failure condition:** Only one-sided `CUSTOMER_PAYABLE` CREDIT exists without the `MILK_PURCHASE_EXPENSE` DEBIT contra row, breaking trial balance.

---

## Scenario 24: Separate Dairy Milk Sales / Debit Accounting Ledger
- **Precondition:** Perform 1 farmer milk procurement (₹500.00) and 1 Dairy Milk Debit sale (₹120.00 via Special Dairy Debit RFID card — once without linked customer, once with linked customer).
- **Exact UI action:** View `Dairy Admin -> Milk Collection Register` (`Farmer Procurement` vs `Dairy Sales / RFID Debit` tabs) and `Customer Ledger`, plus query `dairy_milk_sales`, `dairy_sales_ledger_journals`, and `dairy_sales_ledger_entries`.
- **Expected UI result:** Farmer procurement stays under Farmer Procurement; outward Dairy Sales appear exclusively under `Dairy Sales / RFID Debit` tab and never inflate farmer purchase credits. When linked to a customer, customer's ledger reflects a `DEBIT` (`DAIRY_MILK_SALE_DEBIT`).
- **Expected backend/DB result:** `dairy_sales_ledger_entries` contains balanced `DEBIT DAIRY_DEBIT_RECEIVABLE` (`120.00`) and `CREDIT MILK_SALES_REVENUE` (`120.00`); optional linked customer has `DAIRY_MILK_SALE_DEBIT` journal + `CUSTOMER_PAYABLE` `DEBIT` / `DAIRY_DEBIT_RECEIVABLE` `CREDIT`.
- **Expected ledger/sync status:** Procurement ledger and sales revenue ledger balance independently (`DEBITS == CREDITS` in both).
- **Failure condition:** Dairy Debit sale appears as negative farmer purchase or lacks double-entry sales journal rows.

---

## Scenario 25: Dairy Profile and Timezone Update Persistence
- **Precondition:** Logged in as Dairy Admin or Super Admin with a provisioned dairy tenant.
- **Exact UI action:** Update Dairy Name, Phone, Email, or Timezone (e.g. `Asia/Kolkata` -> `Asia/Colombo` -> back to `Asia/Kolkata`) via `Dairy Admin -> Dairy Profile -> Save Profile & Timezone` (or `Super Admin -> Dairy Detail -> Tenant Configuration -> Save Configuration Changes`). Reload the page.
- **Expected UI result:** Confirmation banner appears (`Dairy profile and timezone persisted across control-plane and tenant databases`). After browser refresh and logout/login, header and profile retain the updated values cleanly (no error `"endpoint is not enabled on the backend"`).
- **Expected backend/DB result:** `PATCH /api/v1/dairies/:id/config` updates `organizations.timezone`, `name`, `business_phone`, `business_email` in both control-plane DB and strict tenant DB. Invalid IANA timezones return HTTP `400`.
- **Expected ledger/sync status:** `GET /auth/server-time` and `/auth/admin/me` immediately reflect updated `timezone` and `businessDate`.
- **Failure condition:** UI throws stub error `"not enabled on the backend"`, or changes vanish after page reload because tenant DB wasn't updated or query omitted `o.timezone`.

---

## Scenario 26: Super Admin AMC Lifecycle: `ACTIVE` -> `RENEWAL_DUE` -> `GRACE_PERIOD` -> `EXPIRED` -> `SUSPENDED`
- **Precondition:** Test dairy has an active AMC subscription in Super Admin (`AmcManagementPage`), with configured `renewalWarningDays = 30` and `gracePeriodDays = 7`.
- **Exact UI action:** Adjust subscription `expiryDate` via `AmcManagementPage -> Policy` modal across boundaries relative to IST today:
  1. `expiryDate = today + 60d` -> refresh Dairy Admin / Collection App.
  2. `expiryDate = today + 10d` -> verify `RENEWAL_DUE`.
  3. `expiryDate = today - 2d` -> verify `GRACE_PERIOD` (within 7-day grace window).
  4. `expiryDate = today - 10d` -> verify `EXPIRED`.
  5. Click `Suspend` with reason -> verify `SUSPENDED`.
- **Expected UI result:** Super Admin badges show `ACTIVE`, `RENEWAL DUE`, `GRACE PERIOD`, `EXPIRED`, and `SUSPENDED`. Collection Header (`F6`) and Dairy Admin top banner (`AdminLayout`) render exact status, warning text, and expiry date.
- **Expected backend/DB result:** `AmcEntitlementService.evaluateSubscriptionStatus` calculates deterministic IST lifecycle states (`GET /api/v1/dairies/:id/entitlement`, `/auth/admin/me`, `/auth/server-time`); `amc_policy_audit_logs` records each change.
- **Expected ledger/sync status:** Financial historical records remain preserved across all AMC state changes.
- **Failure condition:** Subscription stays stuck at `'ACTIVE'` forever after expiry, or `SUSPENDED` allows full write access regardless of policy.

---

## Scenario 27: Configurable AMC Grace Days and Expiry Policy (`ALLOW_WITH_WARNING`, `READ_ONLY`, `BLOCK`)
- **Precondition:** Test dairy AMC is expired past grace period (from Scenario 26 step 4).
- **Exact UI action:** On Super Admin `AmcManagementPage`, open `Policy` modal for the expired subscription and test all 3 `collectionExpiryPolicy` / `dairyAdminExpiryPolicy` combinations:
  1. `ALLOW_WITH_WARNING`: check Collection & Dairy Admin writes + warnings.
  2. `READ_ONLY`: attempt creating/saving a milk intake, editing a rate chart, or opening a shift while reading reports/ledger.
  3. `BLOCK`: attempt accessing endpoints or saving collections.
- **Expected UI result:** `ALLOW_WITH_WARNING` shows warning banner but allows work; `READ_ONLY` shows read-only warning and blocks mutating saves (`403 AMC_READ_ONLY` / UI guard); `BLOCK` blocks new collections (`amcEntitlement.collectionAccess === 'BLOCKED'`) while honoring local offline safety rules if already mid-shift.
- **Expected backend/DB result:** `AmcEntitlementService` returns `collectionAccess` & `dairyAdminAccess` (`FULL | WARN | READ_ONLY | BLOCKED`) per subscription/plan policy; payment verification error paths & revenue calculations handle both `amount` and `amountPaid`.
- **Expected ledger/sync status:** Blocked mutations never write partial or corrupted ledger rows.
- **Failure condition:** Expiry policy choices in DB are ignored, or revenue totals drop paid contracts due to missing `amountPaid` field mapping.

---

## Scenario 28: Super Admin AMC Suspend, Reactivate, and Close Workflows
- **Precondition:** Existing AMC subscription in Super Admin.
- **Exact UI action:** Open `AmcManagementPage`:
  1. Click `Verify Payment` on `PENDING_PAYMENT` contract (verify payment ID input is blank — NOT prefilled with synthetic `pay_amc_...`) and enter a real test receipt ID.
  2. Click `Suspend` with mandatory reason (`>= 3` chars).
  3. Click `Reactivate`, optionally set new `extendExpiryDate` + reason.
  4. Click `Close` with mandatory reason.
  5. Open `AMC Audit` modal.
- **Expected UI result:** Payment field starts empty; Suspend moves status to `SUSPENDED`; Reactivate restores `ACTIVE` / extended expiry; Close sets `CANCELLED`; `AMC Audit` modal displays chronological immutable audit entries (`SUSPENDED`, `REACTIVATED`, `CLOSED`, `POLICY_UPDATED`).
- **Expected backend/DB result:** Routes `POST /super-admin/amc/subscriptions/:id/suspend`, `/reactivate`, `/close`, and `GET /super-admin/amc/audit` persist status timestamps, actor ID, reason, and `amc_policy_audit_logs`.
- **Expected ledger/sync status:** Existing dairy financial ledger remains immutable even on contract closure.
- **Failure condition:** Modal prefills fake Razorpay ID `pay_amc_...`, empty reason bypasses validation, or `amc_subscriptions` CHECK constraint rejects `GRACE_PERIOD` / `SUSPENDED`.

---

## Scenario 29: Cross-Dairy and Cross-Center Security Rejection Tests
- **Precondition:** Two separate dairies (Dairy A & Dairy B) and at least two centers inside Dairy A (Center 1 & Center 2). Operator locked to Dairy A / Center 1.
- **Exact UI action:**
  1. Attempt API/UI lookup (`GET /rfid/lookup/:uid`, `POST /customers/reconcile-provisional`, `/customers/directory-sync`, `/rate-charts/sync`, `/sales`) passing Dairy B `X-Dairy-Id` or Center 2 `centerId` using Operator Center 1 token.
  2. Attempt face recognition on Collection App Center 1 using a customer enrolled strictly for Center 2 or Dairy B.
- **Expected UI result:** Collection App face matcher returns `CROSS_DAIRY_BLOCKED` / `CENTER_MISMATCH` (no match); RFID lookup returns `CENTER_MISMATCH` / `403`. UI displays explicit authorization/scope error and never leaks Dairy B/Center 2 names or balances.
- **Expected backend/DB result:** Backend responds HTTP `403` across all tenant/center isolation checks (or `lookupStatus: 'CENTER_MISMATCH'` for RFID card belonging to another center).
- **Expected ledger/sync status:** Zero cross-tenant reads/writes or ledger cross-posting.
- **Failure condition:** Center 1 kiosk sees Center 2 or Dairy B customers offline, or rate/customer endpoints fall back across dairy boundaries.

---

## Scenario 30: Offline -> Online -> Offline -> Online Idempotency and Duplicate Prevention
- **Precondition:** Collection App has open shift session and cached directory + rate charts.
- **Exact UI action:**
  1. Go OFFLINE -> save Milk Intake #1 (with unique `clientIntakeUuid` / `idempotencyKey`) and Dairy Debit Sale #1 (`clientSaleUuid` / `idempotencyKey`).
  2. Go ONLINE -> click `Flush Queue Now` (`F5`) -> confirm `SYNCED`.
  3. Go OFFLINE again -> record Intake #2, reconnect and click `Flush Queue Now` twice rapidly (or replay exact same `idempotencyKey` via DevTools replay).
- **Expected UI result:** First sync credits/debits once; rapid double sync or replay transitions cleanly without creating duplicate queue rows or double-crediting UI balances. `OfflineQueueView (F5)` displays accurate counts for milk intakes, provisional customers, and dairy sales.
- **Expected backend/DB result:** Postgres unique constraints `(organization_id, idempotency_key)` on `milk_collections` and `dairy_milk_sales` + idempotent replay handling return `REPLAYED` / HTTP 200 instead of inserting duplicate transactions.
- **Expected ledger/sync status:** Exactly 1 ledger journal and 1 set of balanced `ledger_entries` per unique real transaction (`idempotencyKey`).
- **Failure condition:** Replaying sync creates duplicate `milk_collections`, duplicate `dairy_milk_sales`, or double customer payable balance credits.

---

## Scenario 31: Receipt and Server-Time vs Device-Time Audit Check
- **Precondition:** Set client system clock ahead/behind server IST time by ~45 minutes (or simulate clock skew while offline), capture an offline milk collection, then restore internet and sync.
- **Exact UI action:** Capture collection while skewed offline (`deviceCapturedAt` reflects device clock), sync online, open `Dairy Admin -> Milk Collection Register`, click `Receipt` on the transaction, and inspect `Measurement Sources` + `Capture vs Server Sync` + thermal receipt printout.
- **Expected UI result:** Receipt clearly distinguishes `deviceCapturedAt` (when operator captured reading at kiosk) vs `serverReceivedAt` (when server ingested sync in authoritative IST server time), `businessDate` follows Dairy IST policy, and provenance badges accurately record `MACHINE` / `MANUAL` / `DERIVED`.
- **Expected backend/DB result:** `milk_collections` (and `dairy_milk_sales`) stores distinct `device_captured_at`, `server_received_at`, `synced_at`, `kiosk_shift_session_id`, and `business_date`.
- **Expected ledger/sync status:** Audit log & financial journal use server-authoritative receipt timestamp while preserving immutable offline capture provenance.
- **Failure condition:** Only a single timestamp exists, losing either true kiosk capture time or authoritative server ingest time.
