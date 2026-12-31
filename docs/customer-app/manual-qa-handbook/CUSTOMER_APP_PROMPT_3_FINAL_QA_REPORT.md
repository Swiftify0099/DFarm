# DFarm Customer Mobile App — Prompt 3 Final QA Report

> **Date**: `2026-12-31` | **Branch**: `fix/category-aware-milk-measurement-parity` | **Commit**: `4e442b222145177eef9f2469b0224e90670b41c0` | **App**: `apps/dfarm-customer-app` (`0` source modifications)  
> **Sign-Off Verdict**: **`NOT PRODUCTION-READY`**. Core architecture (unified auth, 2-device limit, `hasOwnShop` fresh-milk rule, local SQLite integrity, SQLCipher APK linkage, and backend `072` idempotency) is strong, **but 5 CRITICAL Rules-of-Hooks bugs, 4 broken Jest suites, 12 modals missing `onRequestClose`, locked/unwired offline business UI, Render cold-start timeouts, missing Buyer i18n/native cart persistence, and zero Android device/runtime verification prevent production sign-off.**

---

## 1. Exact Coverage & Execution Metrics (Numerator / Denominator)

| Metric | Exact Figure | Evidence |
|---|---|---|
| Total discovered functionalities (`CM-*`) | **111** | `CUSTOMER_APP_FUNCTIONALITY_STATUS_REGISTER.md` |
| Mapped in Prompt 3 CSV (`CUSTOMER_APP_MANUAL_TEST_EXECUTION_SHEET.csv`) | **`111 / 111` (100% mapped)** | Exact 111 data rows, 14 required columns |
| Functionalities `PASS` (Jest / `node:sqlite` / `pg-mem` / HTTP — **NOT Android UI**) | **`48 / 111` (43.2%)** | CSV exact tally |
| Functionalities `FAIL` | **`14 / 111` (12.6%)** | `BUG-P2-001`, `008..012`, `013..016` |
| Functionalities `BLOCKED` | **`40 / 111` (36.0%)** | Android RAM blocker (`BUG-P2-005`), synthetic auth, hardware |
| Functionalities `NOT RUN` | **`1 / 111` (0.9%)** | `CM-OFFLINE-001` (binary SQLCipher verified; Android open pending) |
| Functionalities `NOT APPLICABLE` | **`8 / 111` (7.2%)** | Disabled/backend-only/unimplemented features |
| Native Android **Runtime Verified** | **`0 / 111` (0.0%)** | `adb devices -l` = 0; AVD 15.5 GB > 7.35 GB host RAM |
| Backend **API + `pg-mem` Verified** suites | **`9 / 10` completed (`44/44` assertions PASS, `0` FAIL)**; `1` `TIMEOUT_90S` (`d4-offline-outbox-sync.test.mjs`) | `evidence/prompt3/be-*.out.log` |
| Local **SQLite (`node:sqlite` disk)** harness | **`18 / 18` PASS (`EXIT 0`)** | `evidence/prompt3/p3-harness-results.json` |
| **APK Binary Inspection** (`app-release.apk` & `app-debug.apk`) | **SQLCipher statically linked** (`SQLCipher=159/171`, `libcrypto.so` ×4 ABIs); **`0` `.onnx` files** | `System.IO.Compression.ZipFile` |
| Live read-only **Gorilla HTTP burst** | **`12 / 12` returned `HTTP 429`** (proves active rate limiter!) | `evidence/prompt3/p3-live-api-boundary-probes.json` |
| Prompt 2 Jest suite (baseline) | **`37 / 41` suites PASS (`180/180` assertions)**, **`4 / 41` FAIL compile** | `evidence/prompt2/jest-results.json` |
| **Total Tracked Bugs** | **`31`** (`8 CONFIRMED`, `19 BASELINE ISSUE`, `4 SUSPECTED`) | `CUSTOMER_APP_UPDATED_AI_BUG_SHEET.md` |
| Bug Severity Breakdown | **`5 CRITICAL` \| `11 HIGH` \| `12 MEDIUM` \| `3 LOW`** | Exact rollup |
| New Bugs Discovered in Prompt 3 | **`1`** (`BUG-P3-001`, `MEDIUM`, `CONFIRMED` — `.toFixed` crash before lock) | `p3-sqlite-sync-gorilla` run `task-397` |

---

## 2. Final Answers to All 14 Required Prompt 3 Conclusion Points

1. **What works correctly**: `tsc --noEmit`, 37/41 Jest suites (180/180), `node:sqlite` integrity/rollback/FK/CHECK/mutex/batch/missing-ACK/anti-LWW (`18/18`), **9/10 backend `pg-mem` suites (`44/44`)**, SQLCipher compiled statically in `libexpo-sqlite.so` (all 4 ABIs), live `401`/`400`/`200` auth protection, live `429` rate limiter, and Fresh Milk vs `hasOwnShop` separation.
2. **What fails**: `DairyStoreMobileView.tsx:15` static `ImagePicker` breaks **4 Jest suites (`BUG-P2-001`)**; 5 Staff modules have **CRITICAL Rules-of-Hooks bugs (`BUG-P2-008..012`)**; `device-recovery.tsx` drops `MILK_BUYER` (`BUG-P2-013`); `pending-approval.tsx` drops params (`BUG-P2-014`); 12 modals lack `onRequestClose` (`BUG-P2-015`); `enqueueProvisionalMilkCollection` crashes on missing `fatPercentage` (`BUG-P3-001`); Render cold start >25s exceeds `15s` sync timeout (`BUG-P2-002`).
3. **What works only online**: All business writes today — Auth/OTP, Onboarding, Face (server-only, 0 `.onnx` in APK), Collection intake, Bills, Payments, Ledger, Advances, Bonus, Stock, Dairy Store, Retail/Bulk, Rate Charts/OCR, Reports, Buyer Checkout/Orders/Subscriptions/Addresses, Support, Device Mgmt, Account Deletion.
4. **What works offline**: Locale toggle (`en`/`mr`/`kn`), static Privacy Policy, Diagnostics view, local credential/route checks, 6 non-sensitive draft entity types in the SQLite engine (no UI forms wired), BLE keypad pulse only. **0 business UI forms work offline today.**
5. **What is cached only**: Active React Query screens (in-memory, lost on kill), Buyer Favorites (memory-only), Buyer Cart (**Web `localStorage` only — lost on Android restart**).
6. **What requires server confirmation**: Payments, payout batches, bulk dispatches, approvals, settlements, orders, subscriptions, device registration/revocation, account deletions, and biometrics.
7. **Is SQLite persistence reliable?**: **YES in local `node:sqlite` disk testing (`18/18` PASS)**; **Android `expo-sqlite` + SQLCipher runtime remains `NOT VERIFIED`**.
8. **Is sync reliable and idempotent?**: **YES in engine (`node:sqlite`) + backend `pg-mem` (`phase5` 5/5, `offline-sync` 4/4)** — mutex, batching, missing-ACK safety, anti-LWW, SHA-256 hash check verified. **NOT active in UI**, `d4` suite timed out at 90s, and Render cold-start >25s breaks `15s` timeout.
9. **Data duplication or loss observed?**: Zero duplication inside outbox/`pg-mem` tests; **potential real-world loss/dup risks** found: Buyer cart lost on Android restart (`BUG-P2-019`), `Advances`/`Ledger`/`Bonus`/`Retail`/`Feed` missing idempotency keys, `MilkCollection` keystroke key rotation (`BUG-P2-023`), in-memory backend registration/biometric idempotency stores.
10. **Does Fresh Milk buyer flow work independently of `hasOwnShop`?**: **YES** in backend (`pg-mem` `prompt2` 4/4, `prompt3` 3/3, `prompt4` 3/3), Dairy Admin web, and Customer Mobile (`buyer-ui-rules` 5/5). Live dual-dairy Android UI check remains `BLOCKED`.
11. **Remaining integration defects**: `AccountDeletionService` ignores `customer_buyer_memberships` (`BUG-P2-020`); unmounted push/FCM routes + missing `POST_NOTIFICATIONS` (`BUG-P2-004`); `/identity/face/readiness` `401` fallback gap (`BUG-P2-027`); dual `/api/v1/auth` mount; Buyer `ONLINE` payment `503`.
12. **Tests that could not be executed & why**: Native Android UI / Maestro / airplane mode / SQLCipher runtime (`BUG-P2-005`: 0 USB devices, `15.5 GB` AVD > `7.35 GB` host RAM); physical BLE/USB/RFID/ESC-POS hardware (0 attached); live writes/OTPs/biometrics (prohibited by safety policy); `d4-offline-outbox-sync.test.mjs` (`TIMEOUT_90S`).
13. **Must be addressed in Prompt 4 (Security Audit)**: `Math.random()` keys in `checkout.tsx`/`faceEnrollmentService`/`api-client`; legacy `/api/v1/auth/customer/verify-otp` skipping device binding; dual `/api/v1/auth` mount; `android:allowBackup="true"` missing `database/` exclusion (`BUG-P2-030`); unused `USE_BIOMETRIC`/`USE_FINGERPRINT` (`BUG-P2-003`); `EX_DEV_CLIENT_NETWORK_INSPECTOR=true` release check; `AccountDeletionService` Buyer gap (`BUG-P2-020`); cross-customer face dedup gap (`CM-FACE-005`); raw `fetch()` in legal deletion view; in-memory biometric/registration idempotency stores; RLS/tenant spoofing review.
14. **Must be addressed in Prompt 5 (Bug Fixes, Regression & Human Manual Handbook)**: Fix `BUG-P2-001` (lazy `expo-image-picker` / Jest mock), `BUG-P2-008..012` (5 Rules-of-Hooks fixes), `BUG-P2-013` (`MILK_BUYER` recovery), `BUG-P2-014` (re-apply params), `BUG-P2-015` (12 `onRequestClose`), `BUG-P2-016` (`DairyStore` offline guard + `categoryId`), `BUG-P3-001` (`fatPercentage` guard), `BUG-P2-020` (`AccountDeletionService`), `BUG-P2-024` (`EkomilkCalibration` unmount), `BUG-P2-018`/`019` (Buyer i18n + SQLite/SecureStore cart), investigate `d4-offline-outbox-sync` 90s timeout, run full Maestro regression on a `3–4 GB` AVD/physical device, and ship the Human Manual Tester Handbook.

---

## 3. QA Data & Git Safety Confirmation
- **Synthetic Data**: Zero live production records written; `pg-mem` auto-destroyed; local scratch SQLite `evidence/prompt3/scratch/qa-p3-synth.sqlite` (`90,112 B`) isolated inside untracked QA folder.
- **Source Code Safety**: **`0` modifications in `apps/dfarm-customer-app/`**.
