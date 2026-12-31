# DFarm Customer Mobile App — Disabled, Broken, Missing & Incomplete Features (Gap Register)

> **Evidence Scope Notice**: Read-only discovery on branch `fix/category-aware-milk-measurement-parity`, commit `4e442b222145177eef9f2469b0224e90670b41c0`, app `apps/dfarm-customer-app`. **NO application code was fixed in Prompt 1.** All findings are **`SOURCE VERIFIED`** unless marked otherwise.

---

## 1. Critical `BROKEN` Defects (7 Items — Must Fix / Triage First)

| Gap ID | Func ID | Defect Summary | Evidence / Exact File & Line | Impact & Dependency | Prompt 2/5 Action |
|---|---|---|---|---|---|
| **GAP-B01** | `CM-STAFF-MOD-004` | **React Rules of Hooks Violation**: early return `if (!gates.dataScope.isOrganizationWide)` before `useQuery`/`useMutation` | `src/components/modules/BillingPaymentsModuleView.tsx:105` (before L109, 118, 145, 168, 191, 219) | Crash/undefined hook order if staff scope changes dynamically or on re-render | Fix hook ordering before `if` return + regression test |
| **GAP-B02** | `CM-STAFF-MOD-005` | **React Rules of Hooks Violation**: early return before hooks | `src/components/modules/AdvancesModuleView.tsx:92` (before L96, 122, 149) | Same crash risk | Move hooks above early return |
| **GAP-B03** | `CM-STAFF-MOD-006` | **React Rules of Hooks Violation**: early return before hooks | `src/components/modules/LedgerModuleView.tsx:88` (before L92, 106, 113, 143) | Same crash risk | Move hooks above early return |
| **GAP-B04** | `CM-STAFF-MOD-007` | **React Rules of Hooks Violation**: early return before hooks | `src/components/modules/BonusModuleView.tsx:78` (before L82, 97, 119) | Same crash risk | Move hooks above early return |
| **GAP-B05** | `CM-STAFF-MOD-010` | **React Rules of Hooks Violation**: early return before hooks | `src/components/modules/RetailDispatchModuleView.tsx:112` (before L116, 123, 130, 137, 144, 158, 188, 211, 240) | Same crash risk | Move hooks above early return |
| **GAP-B06** | `CM-DEV-003` | **Primary Device Recovery Missing `MILK_BUYER` Redirect**: when `selectable.length === 1`, routes only to `STAFF` or `/(main)` | `src/app/(auth)/device-recovery.tsx:100-104` | Single-context Milk Buyer lands in Farmer `(main)` portal & gets blocked | Add `MILK_BUYER` → `/(buyer)` branch |
| **GAP-B07** | `CM-ONB-003` | **Rejected Farmer Re-Apply Drops Route Params**: navigates to `/(onboarding)/register` without `dairyId`, `dairyName`, `mobileNumber` | `src/app/(onboarding)/pending-approval.tsx:68` | Broken re-application flow loses dairy context | Pass params or redirect via discovery |

---

## 2. `DISABLED INTENTIONALLY` (4 Items) & `DISABLED UNINTENTIONALLY` (1 Item)

| Gap ID | Func ID | Status | Feature | Reason / Evidence | What Needs Completion |
|---|---|---|---|---|---|
| **GAP-D01** | `CM-OFFLINE-009` | `DISABLED INTENTIONALLY` | Provisional Offline Business Ops (`MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE`) | `strictNonSensitiveAllowlistEnforced = true` hardcoded across all adapters (`SQLiteStorageAdapter.native.ts:336`, `IndexedDBStorageAdapter.web.ts:229`, `InMemoryStorageAdapter.ts:54`, `SyncStatusService.ts:173`) + `OfflineBusinessOperations` has **0 UI imports** | Lift lock **only after** real Android SQLCipher verification (Prompts 2–3), wire UI, build Conflict Review UI |
| **GAP-D02** | `CM-FACE-003` | `DISABLED INTENTIONALLY` | On-device YuNet + SFace ONNX inference | `metro.config.js:25-34` shims `onnxruntime-web`/`-node` → `ort-shim.ts`; `faceRecognitionModelAvailable` hardcoded `false`; server handles inference | Keep server-only or integrate native ONNX runtime build |
| **GAP-D03** | `CM-SMS-001` | `DISABLED INTENTIONALLY` | Client SMS dispatch | `src/services/smsService.ts` stubbed; OTP sent exclusively by backend `DoveOtpService` | Intended — verify no client SMS bypass in Prompt 4 |
| **GAP-D04** | `CM-UPD-001` | `DISABLED INTENTIONALLY` | Expo OTA Updates | `expo.modules.updates.ENABLED=false` in `android/gradle.properties` | Intended unless EAS Update adopted |
| **GAP-D05** | `CM-BUYER-ADDR-003` | `DISABLED UNINTENTIONALLY` | Google Maps Interactive Pin Drop | `.env` lacks `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`; `BuyerAddressMap.dom.tsx` shows dashed blocker card | Provision restricted Maps JS key (or replace with native map SDK) |

---

## 3. `NOT IMPLEMENTED` (5), `BACKEND ONLY` (1), `FRONTEND ONLY` (1), `UI PLACEHOLDER` (1)

| Gap ID | Func ID | Status | Feature | Evidence | Impact |
|---|---|---|---|---|---|
| **GAP-M01** | `CM-BUYER-CHK-002` | `NOT IMPLEMENTED` | Buyer `ONLINE` Payment Gateway & Recurring Auto-Debit Mandates | `BuyerPaymentService.ts` returns `503 PAYMENT_PROVIDER_NOT_CONFIGURED`; subscriptions strictly `COD` | Consumers cannot pay online |
| **GAP-M02** | `CM-PUSH-001` | `NOT IMPLEMENTED` | Mobile Push Notifications (FCM / APNs), prefs, read-all | `modules/notifications/routes/customer-notification.routes.ts` & `notification.routes.ts` **unmounted** in backend; `buyer_notification_outbox` is `IN_APP_STORED` only | No background/lock-screen alerts |
| **GAP-M03** | `CM-FACE-005` | `NOT IMPLEMENTED` | Cross-customer / reinstall duplicate face detection | Zero embedding deduplication in `BiometricService`, `BiometricRepository`, `UpdateCustomerBiometricsUseCase` | Reinstall/new account can enroll same face |
| **GAP-M04** | `CM-BUYER-CAT-002` | `NOT IMPLEMENTED` | Milk Buyer self-registration | Buyers must be created by Dairy Admin (`/api/v1/customers/buyers`) | Needs business confirmation |
| **GAP-M05** | `CM-HOME-003` | `NOT IMPLEMENTED` | Member Sponsored Ads API | `MemberSponsoredAdSlot.tsx` returns `null`; zero backend Ads API | Placeholder slot only |
| **GAP-M06** | `CM-PROFILE-002` | `BACKEND ONLY` | Farmer Edit Profile & Bank Details UI | `updateBankDetails()` in `useProfile.ts:73` is dead (never called by any screen); backend `PUT /customers/:id/bank-details` exists | Farmers cannot edit bank/profile in app |
| **GAP-M07** | `CM-BUYER-PROD-002` | `FRONTEND ONLY` | Buyer Favorites / Wishlist | `buyerFavoritesStore.ts` purely in-memory, zero persistence, zero API | Lost on app restart |
| **GAP-M08** | `CM-BUYER-PROF-002` | `UI PLACEHOLDER / MOCK DATA` | Buyer Help & Support Modal | Static modal inside `src/app/(buyer)/profile.tsx` — no ticket API | Buyers cannot raise support tickets |

---

## 4. High-Severity `PARTIALLY IMPLEMENTED` & Cross-Cutting Gaps

### 4.1 Offline, Sync & Persistence Gaps
- **No `@react-native-community/netinfo`** (`ConnectivityMonitor.ts` defaults to `online = true` on native when `navigator.onLine` is undefined).
- **No manual "Sync Now" UI button** (`triggerManualOfflineSync` unused in `src/`).
- **No Outbox / Conflict Review UI screen** (`CM-OFFLINE-005` has no screen to review `offline_conflicts`).
- **SQLite `CHECK (actor_type IN ('CUSTOMER', 'STAFF'))`** omits `MILK_BUYER` (`schema.ts`).
- **Buyer Cart (`CM-BUYER-CART-001`)** persists only to Web `window.localStorage` — **lost on Android/iOS restart**!
- **Real `SQLiteStorageAdapter.native.ts` & `HttpOutboxSyncTransport.ts`** have **0 unit tests** and **0 Android runtime tests**.

### 4.2 Security, Auth, Deletion & Device Gaps
- **Legacy Farmer OTP (`CM-LEGACY-AUTH-002`)** skips personal device binding (unlike `/auth/unified/*`).
- **`AccountDeletionService.ts:1288-1318`** ignores `customer_buyer_memberships` when deciding whether to revoke all personal devices!
- **In-memory backend idempotency stores** (`biometricUpdateIdempotencyStore` 15m/1000 max, `registrationIdempotencyStore`) lost on server restart.
- **`Math.random()` idempotency/correlation keys** in `checkout.tsx` (`buildIdempotencyKey`), `faceEnrollmentService.ts`, `queryLifecycle.ts`, `api-client.ts`, `operations.service.ts` (audit in Prompt 4!).
- **Dual `/api/v1/auth` mount** (`app.ts:107` & `app.ts:111`).
- **Android Auto-Backup rules** (`secure_store_backup_rules.xml`, `secure_store_data_extraction_rules.xml`) exclude `sharedpref/SecureStore` only — do not exclude `database/`.
- **`USE_BIOMETRIC` permission** declared in `AndroidManifest.xml:11` with no `expo-local-authentication` dependency.
- **No Device Security link** inside `(buyer)/profile.tsx`.
- **In-app "Delete Account"** (`CM-PROFILE-003`, Staff More) opens a Support Ticket instead of direct self-deletion API; public `/account-deletion` uses raw `fetch()` bypassing `apiClient`.

### 4.3 Face Recognition, Hardware & Calibration Gaps
- `face-enroll.tsx:62`: `faceDetected` state stuck `true` (fake static overlay).
- `preprocessor.ts:77 vs 86`: comment `< 15 deg`, code `> 18 deg`.
- Face max-3 rule (`BiometricRepository.ts:309-334`) **silently supersedes** oldest active template instead of rejecting.
- Backend biometric encryptor dimension mismatch: `Aes256GcmBiometricEncryptor` (128-D) vs `BiometricEncryptionEngine` (512-D).
- `P07FaceEngineAdapter` uninitialized (`P07_FACE_ENGINE_UNAVAILABLE` → RFID/supervisor fallback).
- `CM-HW-005`: USB OTG serial (`listUsbSerialDevices`) is enumeration only — no read/write streams.
- `CM-HW-004`: `verifiedOnPhysicalHardware` contradiction (`false` in `getTransportCapabilities` vs `true` on flush in `printEscPosBluetooth`).
- `CM-HW-002` (`EkomilkCalibrationSection.tsx:124`): unmount calls `handleAppBackground()`, disconnecting shared BLE orchestrator while app stays foregrounded! Keypad BLE button bypasses `isOffline` check; `After Value` omits `decimal-pad`; `.catch(() => {})` swallows keypad audit errors.
- `CM-HW-001` (`HardwareDiagnosticsPanel.tsx`): `Revoke` lacks confirm modal; `pushDiagnosticsMutation` reuses Refresh label; stale `localSnap`.

### 4.4 Staff Module UI/Validation Gaps (from Full 17-File Audit)
- **`DairyStoreMobileView.tsx` (`CM-STAFF-MOD-009`)**: **NO offline guard at all**, missing `categoryId` picker in modal, **NO `onRequestClose`** on 3 `<Modal>`s (Android back button broken), empty `sku`/`newPrice`/`stockQty` pass validation, image upload outside `useMutation`, no `isError` UI.
- **`StockInventoryModuleView.tsx` (`CM-STAFF-MOD-008`)**: missing `isError` on **9 queries**, `Number(prodMinStock) || 10` silently converts `0`→`10`, misleading i18n labels (`LEDGER_DEBIT`→credit label, `ONLINE`→UPI label), no `saleQty <= currentStock` check, no confirm modal on Return, missing idempotency keys on 5 mutations.
- **`RateChartsModuleView.tsx` (`CM-STAFF-MOD-011`)**: Manual Matrix silently caps editable grid at **40 rows** (`.slice(0, 40)`), `.catch(() => {})` in `startEditDraft`, `editingVersionId` leaks between `FORMULA`/`MANUAL`, no file size cap before OCR base64, `AUTO` omits `mcBoundsOverride`.
- **`MilkCollectionModuleView.tsx` (`CM-STAFF-MOD-001`)**: `intakeAttemptKey` rotates on every keystroke; duplicate packet check skipped for `MANUAL_OVERRIDE`; blank adjust reason silently substitutes `'Weight correction'`; stale reason kept on row switch; synthetic `` `COL-${Date.now()}` `` fallback; silent catch on receipt snapshot fetch; unused dead `applyFreshHardwareReading` & `isWide`.
- **`FarmersModuleView.tsx` (`CM-STAFF-MOD-002`)**: side effects in `queryFn`, empty milk categories silently push `'COW'`, blank suspend reason defaults `'Suspended by dairy staff'`, no edit confirm modal, no new farmer creation form.
- **`BillingPaymentsModuleView.tsx` (`CM-STAFF-MOD-004`)**: no `YYYY-MM-DD`/`start<=end` validation, hidden `selectedPayeeId || billCustomer?.id` coupling, `payIdempKey` rotates only on amount, no confirm modals on Generate/Pay/Submit, silent `.slice(0,6)/.slice(0,8)`.
- **`AdvancesModuleView.tsx` (`CM-STAFF-MOD-005`)**: no idempotency keys, no confirm modals on Disburse/Recover, stale `actionReason`/`actionRef` on row switch, hardcoded `CASH`/`MANUAL_CASH`/`MONTHLY_BILL_DEDUCTION`.
- **`LedgerModuleView.tsx` (`CM-STAFF-MOD-006`)**: no `idempotencyKey` on adjustment, submit stays enabled when empty, `cbIdempKey` rotates only on amount.
- **`BonusModuleView.tsx` (`CM-STAFF-MOD-007`)**: hardcoded FY `'2025-26'`, `CALC`/`SUBMIT` not status-gated, no date validation, no idempotency keys.
- **`RetailDispatchModuleView.tsx` (`CM-STAFF-MOD-010`)**: optional rates lack `isFinite`/`>0`, `payRetailMutation` lacks confirm/idempKey, hardcoded `CASH` retail settle.
- **`ReportsHubView.tsx` (`CM-STAFF-MOD-012`)**: `FARMER_DOCS` masks customer error as `'No farmers found'`, no date validation, initial tab hardcoded `'OWNER'`, silent 25-row preview / 20-farmer chip cap.
- **`RoleHomeScreens.tsx` (`CM-STAFF-HOME-001`)**: `SupervisorHomeView` renders mixed-units warning **unconditionally** + shows `0` instead of Restricted when `shiftPermission && !metricsAllowed`; `OperatorHomeView` hardcodes `'MORNING'` & always shows Restricted on KPI 3; `CustomRoleHomeView` makes `metricsAllowed` hide Finance/Inventory/Shift KPIs.
- **`BiometricsRfidModuleView` & `SettingsModuleView`**: no loading/error states, no confirm modal for RFID `Mark Lost`/`Unassign`, stale hardware snapshot in Settings.

### 4.5 Localization Gaps (Summary — full detail in `CUSTOMER_APP_LANGUAGE_LOCALIZATION_REPORT.md`)
- **9 of 10 `(buyer)` screens** do not import `useCustomerTranslation`; **0 of 10** use `i18n/formatters.ts` (all rely on English-only `buyerFormat.ts`). 3 hardcoded English `Alert.alert()` calls (`addresses.tsx:255`, `cart.tsx:78,85`).
- Heavy hardcoded English in Staff module views (`RateChartsModuleView` 53/65, `MilkCollectionModuleView` 51/6, `StockInventoryModuleView` 30/27, `DairyStoreMobileView` 27/9, `BiometricsRfidSettingsModuleViews` 16/3, `AnalyticsCharts` 14/0, `ReportsHubView` 9/5, `analytics.tsx` 18/1).
- Non-blocking `hydrateCustomerLocale()` on cold start can briefly flash English.
- Backend API messages & notifications ignore locale (`Accept-Language` not sent).
