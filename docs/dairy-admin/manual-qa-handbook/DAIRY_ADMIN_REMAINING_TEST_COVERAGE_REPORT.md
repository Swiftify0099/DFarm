# DFarm Dairy Admin — Remaining Test Coverage & Design Classification Report (`DA-BUG-021`, `DA-BUG-022`, `DA-PROFILE-007`)

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **HEAD:** `4e442b222145177eef9f2469b0224e90670b41c0` (+ uncommitted local fixes)

---

## 1. Classification of Non-Code / Design Findings

| ID | Feature | Classification | Authoritative Evidence | Action Needed |
|---|---|---|---|---|
| `DA-BUG-022` | `DA-SESSION-004` — Manual Open Collection Session button in Web Admin | **`NOT IMPLEMENTED BY DESIGN`** | `POST /api/v1/collections/sessions/open` **exists** in `collections.routes.ts:502` (`authorizePermission('sessions:open', 'sessions:manage')`), while Web Admin delegates opening to the Kiosk / Automatic Shift Scheduler (`shift-scheduler-and-golden-pricing.test.mjs` 3/3 PASS). | No code change unless product approves manual Dairy Admin Web session opening as a requirement. |
| `DA-PROFILE-007` | Dairy Centers / Branches CRUD Management in Dairy Admin | **`NOT IMPLEMENTED BY DESIGN`** *(Super Admin Owned)* | Centers are created only during Super Admin provisioning (`dairies.routes.ts:1989`). Dairy Admin has read-only center access (`GET /staff/centers`). No `POST /centers` or `DELETE /centers` route exists for Dairy Admin. | Confirm business requirement before building Dairy Admin center CRUD. |

---

## 2. Previously Stalled Backend Batch A Test Files — Individual Re-Run Results (15 + 1 Files)

| # | Test File | Previous Status | Individual Re-Run Result | Duration | Exit |
|---:|---|---|---|---:|---:|
| 1 | `audit-problems-1-to-4.test.mjs` | Failed (`517`) | **5/5 PASS** *(fixed `payments.routes.ts` → `getServerNow()`)* | `20.3s` | `0` |
| 2 | `d4-offline-outbox-sync.test.mjs` | Stalled | **TIMEOUT / `BLOCKED`** *(silent hang at 60s on `pg-mem`; see sibling `phase5-offline-outbox-idempotency.test.mjs` 5/5 PASS)* | `60.1s` | `1` |
| 3 | `d5-amcu-contract-and-simulator.test.mjs` | Stalled | **3/3 PASS** | `0.5s` | `0` |
| 4 | `d7-schedulers-and-notifications.test.mjs` | Stalled | **3/3 PASS** | `18.4s` | `0` |
| 5 | `dairy-directory-schema-42703.test.mjs` | Stalled | **8/8 PASS** | `20.4s` | `0` |
| 6 | `ekomilk-keypad-calibration.test.mjs` | Stalled | **11/11 PASS** | `26.5s` | `0` |
| 7 | `feed-accounting-lifecycle.test.mjs` | Stalled | **5/5 PASS** | `13.5s` | `0` |
| 8 | `hardware-protocol.test.mjs` | Stalled | **6/6 PASS** | `0.4s` | `0` |
| 9 | `master-measurement-ocr-shift-regression.test.mjs` | Stalled | **5/5 PASS** | `14.0s` | `0` |
| 10 | `milk-buyer-identity-and-auth.test.mjs` | Stalled | **6/6 PASS** | `44.6s` | `0` |
| 11 | `ocr-jobs-recovery.test.mjs` | Stalled | **6/6 PASS** | `25.3s` | `0` |
| 12 | `offline-sync-provisional-rfid-ledger.test.mjs` | Stalled | **4/4 PASS** | `18.4s` | `0` |
| 13 | `phase4-4-2-center-isolation.test.mjs` | Stalled | **8/8 PASS** | `27.1s` | `0` |
| 14 | `phase4-5-security-remediation.test.mjs` | Stalled | **9/9 PASS** | `24.8s` | `0` |
| 15 | `phase4-5-support-center-assignment-authority.test.mjs` | Stalled | **12/12 PASS** | `21.0s` | `0` |
| 16 | `shift-scheduler-and-golden-pricing.test.mjs` | Stalled | **3/3 PASS** *(requires `NODE_ENV=test`)* | `4.7s` | `0` |

**Result:** **15 / 16 PASS**; **1 / 16 `BLOCKED`** (`d4-offline-outbox-sync.test.mjs` 60s timeout — follow-up diagnostic recommended; note that `phase5-offline-outbox-idempotency.test.mjs` **5/5 PASS** and `offline-sync-provisional-rfid-ledger.test.mjs` **4/4 PASS** cover offline outbox idempotency & sync!).

---

## 3. Breakdown of `DA-BUG-021` — Remaining Automated Coverage Gaps (`MOD-04..MOD-31`)

`DA-BUG-021` remains **`OPEN – CONFIRMED`** until dedicated automated assertions exist for the remaining Functionality IDs below (all 179 IDs DO have manual test cases in `DAIRY_ADMIN_FINAL_MANUAL_TEST_EXECUTION_SHEET.csv`, currently `179 NOT RUN`):

| Module | Missing / Thin Automated E2E Coverage IDs | API / DB / Downstream Gap |
|---|---|---|
| `MOD-01` | `DA-AUTH-003`, `007`, `008`, `009`, `010`, `011` | Real SMS OTP delivery & activation email invite token flow (staging-only). |
| `MOD-02` | `DA-LEGAL-002` | End-to-end live SMS OTP confirmation + overdue escalation (UI mocked PASS; `d7` tests scheduler). |
| `MOD-05` | `DA-PROFILE-006`, `007` | Location coordinate UI missing (API exists); Centers CRUD Super Admin-only. |
| `MOD-06` | `DA-FARMER-001`, `002`, `005`, `006` | Dedicated Playwright E2E for 7-tab dossier, soft-delete/restore, and suspend/edit (API-only). |
| `MOD-07` | `DA-APPROVAL-001..005` | Full UI flow Playwright E2E for approve/reject/provisional conflict resolution. |
| `MOD-09` | `DA-BIO-001..004` | Playwright E2E for face enrollment listing, audit modal, re-enroll & revoke. |
| `MOD-10` | `DA-RFID-001..007` | Dedicated backend+UI E2E for assign/unassign/mark lost/audit tab (permissions guard verified). |
| `MOD-11` | `DA-LIVECOL-004`, `005` | Real ESP32 BLE GATT / digital scale hardware testing (simulator unit tests PASS). |
| `MOD-12` | `DA-SESSION-001..003` | Playwright E2E for session reconciliation modal & close-session mutation. |
| `MOD-19` | `DA-LEDGER-001`, `002` | Playwright E2E for manual ledger adjustment credit/debit + downstream balance check. |
| `MOD-21` | `DA-PAY-006` | Beneficiary bank edit UI missing (backend API exists). |
| `MOD-22` | `DA-CASHBOOK-002`, `003` | Playwright E2E for manual treasury entry + PDF/Excel export check. |
| `MOD-23` | `DA-FEED-007` | Feed category create/edit/manual stock adjustment UI missing (API exists). |
| `MOD-24` | `DA-STORE-007` | Custom Dairy Store category creation UI missing (API exists). |
| `MOD-25` | `DA-ORDER-006` | Order refund & notification panel UI missing in Dairy Admin (backend `BuyerPaymentService` verified). |
| `MOD-30` | `DA-AUDIT-002` | Export audit history (PDF/Excel/CSV/A4 Print) UI E2E. |
| **A11y / Secondary RBAC** | `DA-SEC-014` | Full WCAG keyboard/contrast audit + button-level permission audit on secondary pages (`StaffManagement`, `DeviceManagement`, `DairyStoreProducts`, `MilkSales`). |
