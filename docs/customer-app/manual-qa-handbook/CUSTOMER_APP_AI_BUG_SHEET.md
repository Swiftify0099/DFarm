# DFarm Customer Mobile App — AI-Assisted Bug Sheet (Prompt 2 of 5)

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Branch**: `fix/category-aware-milk-measurement-parity` | **Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`  
> **NO product source code was fixed in Prompt 2.** Every issue keeps honest status: `CONFIRMED` (reproduced via actual Jest / live API / `aapt` APK dump), `BASELINE ISSUE` (verified via exact source/AST inspection; Android runtime execution BLOCKED), or `SUSPECTED` (needs live auth/device confirmation).

> **Prompt 3 Update (`2026-12-31`)**: Re-verified without modifying source code. **1 NEW bug (`BUG-P3-001`, MEDIUM, CONFIRMED)** added in `CUSTOMER_APP_UPDATED_AI_BUG_SHEET.md` (total now **31** bugs: `8 CONFIRMED`, `19 BASELINE ISSUE`, `4 SUSPECTED`). SQLCipher binary capability confirmed statically inside `libexpo-sqlite.so` (`SQLCipher=159/171`).

## Summary Rollup (**30 Prompt 2 Bugs — see `CUSTOMER_APP_UPDATED_AI_BUG_SHEET.md` for Prompt 3 delta**)

| Status | CRITICAL | HIGH | MEDIUM | LOW | Total |
|---|---:|---:|---:|---:|---:|
| **`CONFIRMED`** (Executed test / live API / APK) | 0 | 2 | 3 | 2 | **7** |
| **`BASELINE ISSUE`** (Source/AST verified; runtime BLOCKED) | 5 | 8 | 5 | 1 | **19** |
| **`SUSPECTED`** (Needs live auth/device confirmation) | 0 | 1 | 3 | 0 | **4** |
| **TOTAL** | **5** | **11** | **11** | **3** | **30** |

---

## A. `CONFIRMED` Bugs (7 — Executed Verification)

### `BUG-P2-001` — Static `expo-image-picker` Import Breaks 4 Jest Suites
- **FUNC ID**: `CM-STAFF-MOD-009` | **MOD**: M16 (`dairy-store`) | **CATEGORY**: Incomplete Implementation / Test Regression | **SEVERITY**: `HIGH` | **STATUS**: `CONFIRMED`
- **ENV**: Jest `30.5.2` / `ts-jest` / Node `v22.20.0` (Windows) | **ROLE**: N/A
- **REPRO**: Run `npx jest --maxWorkers=2` inside `apps/dfarm-customer-app`.
- **EXPECTED**: All 41 test suites compile and run.
- **ACTUAL**: **4 suites fail to compile** (`phase4-2-shell-and-permissions`, `phase4-5-module-shells-and-farmer-pass`, `phase4-6-screens-formatting-security`, `phase6-business-operations`) with `SyntaxError: Cannot use import statement outside a module` at `node_modules/expo-image-picker/src/ImagePicker.ts:1`.
- **EVIDENCE**: `evidence/prompt2/jest-results.json`, `jest-run.log`.
- **FILES**: `src/components/modules/DairyStoreMobileView.tsx:15`, `jest.config.cjs`.
- **ROOT CAUSE**: Top-level static `import * as ImagePicker from 'expo-image-picker'` (unlike `RateChartsModuleView.tsx` which uses lazy `require()`) with no mock/transform rule in `jest.config.cjs`.
- **IMPACT**: Regression gate blind across shell permissions, module shells, localization/security screens, and Phase 6 business ops tests. **FIX IN PROMPT 5**.

### `BUG-P2-002` — Live Render Cold-Start Exceeds Client Sync & Liveness Timeouts
- **FUNC ID**: `CM-SYNC-001`, `CM-STAFF-HOME-003` | **MOD**: M15/M18 | **CATEGORY**: Performance Observation / API Integration | **SEVERITY**: `HIGH` | **STATUS**: `CONFIRMED`
- **ENV**: `https://dfarm-backend.onrender.com` (live read-only probe)
- **REPRO**: Issue `GET /health`, `/api/v1/health/live`, `/api/v1/health` after idle period.
- **EXPECTED**: Liveness responds `< 5s`.
- **ACTUAL**: All 3 initial probes timed out (`HTTP 0` at `25,679 ms`, `25,002 ms`, `25,008 ms`); 4th call `/public/account-deletion/policy` took `23,220 ms` (`200`). Warm probes responded in `793–4,467 ms`.
- **EVIDENCE**: `evidence/prompt2/live-api-readonly-observations.json`.
- **FILES**: `src/offline/SyncCoordinator.ts` (`requestTimeoutMs = 15000`), `src/services/api-client.ts` (`FACE_READINESS_TIMEOUT_MS = 20000`, default `45000`).
- **IMPACT**: First app open / sync after idle shows false `OFFLINE` / `REQUEST_TIMEOUT` failures.

### `BUG-P2-003` — Unused `USE_BIOMETRIC` & `USE_FINGERPRINT` Permissions in Release APK
- **FUNC ID**: `CM-DEV-004` | **MOD**: M04 | **CATEGORY**: Device Registration / Security Hygiene | **SEVERITY**: `MEDIUM` | **STATUS**: `CONFIRMED`
- **EVIDENCE**: `aapt dump permissions app-release.apk` (`2026-12-27`), `app.json:25`, `AndroidManifest.xml:11`, `package.json` (zero `expo-local-authentication` dependency).
- **IMPACT**: Over-privileged Play Store manifest review risk.

### `BUG-P2-004` — Missing `POST_NOTIFICATIONS` Permission in Release APK (Android 13+)
- **FUNC ID**: `CM-PUSH-001`, `CM-NOTIF-001` | **MOD**: M10/M18 | **CATEGORY**: Incomplete Implementation | **SEVERITY**: `MEDIUM` | **STATUS**: `CONFIRMED`
- **EVIDENCE**: `aapt dump permissions app-release.apk` (`targetSdkVersion=36`) omits `android.permission.POST_NOTIFICATIONS`.
- **IMPACT**: Android 13–16 devices cannot display OS notifications once push is enabled.

### `BUG-P2-005` — Sole AVD Exceeds Host Physical RAM (Automation Blocker)
- **FUNC ID**: All Android E2E | **MOD**: Environment | **CATEGORY**: Performance Observation | **SEVERITY**: `MEDIUM` | **STATUS**: `CONFIRMED`
- **EVIDENCE**: `Pixel_9_Pro_XL_API_Baklava/config.ini` sets `hw.ramSize=15552` MB on a host with `7.35 GB` total / `0.82–1.09 GB` free RAM.
- **IMPACT**: Prompt 2 native Android UI automation blocked until a `3–4 GB` AVD or USB device is provided.

### `BUG-P2-006` — Inconsistent JSON Error Envelope (`404` vs `400`/`401`)
- **FUNC ID**: Cross-cutting API | **MOD**: Backend | **CATEGORY**: API Integration | **SEVERITY**: `LOW` | **STATUS**: `CONFIRMED`
- **EVIDENCE**: `GET /api/v1/nonexistent-qa-probe` → `404` `{success, error, meta}` (no `code`); `400`/`401` return `{success, code, error}` (no `meta`).

### `BUG-P2-007` — Node 22 `ExperimentalWarning: SQLite` During Jest Tests
- **FUNC ID**: `CM-OFFLINE-002` | **MOD**: M18 | **CATEGORY**: SQLite | **SEVERITY**: `LOW` | **STATUS**: `CONFIRMED`
- **EVIDENCE**: `evidence/prompt2/jest-run.log` stderr (`node:sqlite`). Non-failing; note for CI stability.

---

## B. `BASELINE ISSUE` Bugs (19 — Verified Source/AST; Runtime Android `BLOCKED`)

| Bug ID | Sev | Func ID | Category | Summary | Exact File / Line |
|---|---|---|---|---|---|
| `BUG-P2-008` | **CRITICAL** | `CM-STAFF-MOD-004` | Crash / Hooks | Early return before `useQuery`/`useMutation` (Rules of Hooks violation) | `BillingPaymentsModuleView.tsx:105` |
| `BUG-P2-009` | **CRITICAL** | `CM-STAFF-MOD-005` | Crash / Hooks | Early return before hooks (Rules of Hooks violation) | `AdvancesModuleView.tsx:92` |
| `BUG-P2-010` | **CRITICAL** | `CM-STAFF-MOD-006` | Crash / Hooks | Early return before hooks (Rules of Hooks violation) | `LedgerModuleView.tsx:88` |
| `BUG-P2-011` | **CRITICAL** | `CM-STAFF-MOD-007` | Crash / Hooks | Early return before hooks (Rules of Hooks violation) | `BonusModuleView.tsx:78` |
| `BUG-P2-012` | **CRITICAL** | `CM-STAFF-MOD-010` | Crash / Hooks | Early return before hooks (Rules of Hooks violation) | `RetailDispatchModuleView.tsx:112` |
| `BUG-P2-013` | **HIGH** | `CM-DEV-003` | Navigation / Auth | Single-context `MILK_BUYER` routed to `/(main)` instead of `/(buyer)` after primary device recovery | `src/app/(auth)/device-recovery.tsx:100-104` |
| `BUG-P2-014` | **HIGH** | `CM-ONB-003` | Navigation | Rejected farmer `handleReapply` drops `dairyId`, `dairyName`, `mobileNumber` | `src/app/(onboarding)/pending-approval.tsx:68` |
| `BUG-P2-015` | **HIGH** | `CM-BUYER-ADDR-002`, `CM-BUYER-CAT-001`, `CM-BUYER-ORD-003`, `CM-BUYER-PROF-001`, `CM-BUYER-SUB-002`, `CM-STAFF-MOD-009` | App Lifecycle / UI | **12 `<Modal>`s across 6 files missing `onRequestClose`** (Android Back broken): `addresses.tsx` (1), `explore.tsx` (1), `orders.tsx` (2), `profile.tsx` (3), `subscriptions.tsx` (2), `DairyStoreMobileView.tsx` (3) | Exact scan output in task-294 |
| `BUG-P2-016` | **HIGH** | `CM-STAFF-MOD-009` | Offline / Form | `DairyStoreMobileView` has zero offline guard, missing `categoryId` picker, empty SKU/price/stock validation gaps, image upload outside `useMutation` | `DairyStoreMobileView.tsx:55,146,168` |
| `BUG-P2-017` | **HIGH** | `CM-OFFLINE-009`, `CM-SYNC-001`, `CM-OFFLINE-005` | Offline / Sync | Business offline engine locked (`strictNonSensitiveAllowlistEnforced = true`), `OfflineBusinessOperations` unwired, no manual Sync button, no Conflict Review UI, no `NetInfo` | `SQLiteStorageAdapter.native.ts:336` + 3 adapters |
| `BUG-P2-018` | **HIGH** | `CM-BUYER-HOME-001..PROF-001` | Localization | 9/10 `(buyer)` screens skip `t()`, `buyerFormat.ts` English-only, 3 hardcoded EN `Alert.alert`s | `src/app/(buyer)/*`, `buyerFormat.ts` |
| `BUG-P2-019` | **HIGH** | `CM-BUYER-CART-001`, `CM-BUYER-PROD-002` | Offline / Persistence | Cart persists Web `localStorage`-only (**lost on Android restart**); Favorites memory-only | `buyerCartStore.ts`, `buyerFavoritesStore.ts` |
| `BUG-P2-020` | **HIGH** | `CM-DEV-002`, `CM-LEGAL-002` | Device Registration / Auth | `AccountDeletionService` ignores `customer_buyer_memberships` when revoking devices | `AccountDeletionService.ts:1288-1318` |
| `BUG-P2-021` | **MEDIUM** | `CM-STAFF-MOD-008` | Input Validation / UI | 9 queries missing `isError`, `Number(prodMinStock) \|\| 10`, misleading i18n labels, no Return confirm/stock bound | `StockInventoryModuleView.tsx:372,741-752` |
| `BUG-P2-022` | **MEDIUM** | `CM-STAFF-MOD-011` | Functional / UI | 40-row manual cap, swallowed `.catch`, `editingVersionId` leak, no OCR size cap | `RateChartsModuleView.tsx:860,1073,1524` |
| `BUG-P2-023` | **MEDIUM** | `CM-STAFF-MOD-001` | Business Logic | `intakeAttemptKey` rotates per keystroke, blank adjust reason default, skipped duplicate guard on `MANUAL_OVERRIDE` | `MilkCollectionModuleView.tsx:572,1138,1288` |
| `BUG-P2-024` | **MEDIUM** | `CM-HW-002` | Hardware / Lifecycle | Unmount calls `handleAppBackground()` disconnecting BLE; keypad fires offline; `After Value` omits `decimal-pad` | `EkomilkCalibrationSection.tsx:124,525` |
| `BUG-P2-025` | **MEDIUM** | `CM-AUTH-*`, `CM-ONB-*`, `CM-HOME-*`, `CM-STAFF-*` | Accessibility | Severe missing `accessibilityLabel`: `(auth)` 0/27, `(onboarding)` 0/18, `(main)` 4/83, `(staff)` 3/31 | Static AST count (`task-294`) |
| `BUG-P2-026` | **LOW** | `CM-BUYER-PROF-002` + lists | UI/UX | `RefreshControl` absent on 7/8 `(buyer)`, 3 `(main)`, 5 `(staff)` screens; Buyer Help modal static & no Device Security link | Static scan (`task-294`, `task-298`) |

*(Also tracked in Prompt 1 Gap Register and re-confirmed: `CM-BUYER-ADDR-003` missing Maps key, `CM-BUYER-CHK-002` `503` unconfigured gateway, `CM-FACE-001` static `faceDetected=true`, `CM-FACE-005` missing dedup, `CM-LEGACY-AUTH-002` unlinked device binding, `CM-STAFF-HOME-001` Supervisor mixed-unit banner bug, `CM-HW-004` `verifiedOnPhysicalHardware` mismatch, `CM-HW-005` USB enum-only.)*

---

## C. `SUSPECTED` Bugs (4 — Needs Live Auth / Device Runtime)

- **`BUG-P2-027` (`HIGH`, `SUSPECTED`, `CM-FACE-001`)**: Live `GET /api/v1/identity/face/readiness` returned `HTTP 401 UNAUTHORIZED`, whereas `faceEnrollmentService.ts:308-332` falls back to `/health/live` only on `404` or `403 UNMAPPED_IDENTITY`. If guest onboarding lacks a valid bearer token, face readiness fails hard. Verify with synthetic onboarding flow in Prompt 3.
- **`BUG-P2-028` (`MEDIUM`, `SUSPECTED`, `CM-SYNC-001`)**: `ConnectivityMonitor.ts` defaults `online = true` on native RN when `navigator.onLine` is undefined (no `NetInfo`). Suspected delayed offline indicator on airplane mode.
- **`BUG-P2-029` (`MEDIUM`, `SUSPECTED`, `CM-SPLASH-003`)**: Non-blocking `void hydrateCustomerLocale()` in `_layout.tsx:100` & `index.tsx:15` suspected of causing brief English flash on cold start when `mr`/`kn` is saved.
- **`BUG-P2-030` (`MEDIUM`, `SUSPECTED`, `CM-OFFLINE-001`)**: `android:allowBackup="true"` XML excludes `sharedpref/SecureStore` only, not `database/`; suspected SQLCipher unreadable DB error if OS restores DB without key.
