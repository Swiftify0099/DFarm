# DFarm Customer Mobile App — Offline Collection & Module Offline Policy Report (Prompt 3)

> **HONEST EXECUTIVE VERDICT**: **Offline Milk Collection does NOT operate from the mobile UI today.** It is **intentionally locked & unwired** at runtime (`SOURCE VERIFIED` + **`DATABASE VERIFIED`** in `P3-POL-001` & `P3-POL-003`).

## 1. Live Harness Proof of Offline Policy Enforcement (`p3-sqlite-sync-gorilla.test.ts`)

| Test ID | Check | Result | Exact Evidence |
|---|---|---|---|
| `P3-POL-001` | All 14 business/sensitive entities blocked when `strictNonSensitiveAllowlistEnforced=true` (even if `isEncryptedAtRest=true`) | **`PASS`** | `checked=14` — zero reads or writes permitted |
| `P3-POL-002` | `BIOMETRIC_DATA`, `BILL_PAYMENT`, `PAYMENT`, `BULK_DISPATCH` blocked even with lock lifted | **`PASS`** | `all4Blocked=true` |
| `P3-POL-003` | `OfflineBusinessOperations.enqueueProvisionalMilkCollection(...)` fails closed | **`PASS`** | `SECURITY_PHASE6_ALLOWLIST_LOCK: Storage strict allowlist mode blocks MILK_COLLECTION; enable verified encrypted business mode first.` |

> **NEW DEFECT DISCOVERED DURING P3 HARNESS (`BUG-P3-001`, MEDIUM)**: Calling `OfflineBusinessOperations.enqueueProvisionalMilkCollection()` with missing `fatPercentage` threw `TypeError: Cannot read properties of undefined (reading 'toFixed')` *before* checking `requireEncryptedBusinessVault`! Add explicit `Number.isFinite` input validation before `.toFixed()` in Prompt 5.

## 2. Classification of Every Module (Prompt Section 8: A / B / C / D)

| Category | Modules / Operations | Actual Runtime Today |
|---|---|---|
| **A. FULLY OFFLINE** | Language toggle (`en`/`mr`/`kn`), static Privacy Policy, App Diagnostics read, local route/device-ID storage, 6 non-sensitive draft entity types in engine (`OFFLINE_DIAGNOSTIC_PING`, `SYNC_CHECKPOINT`, `PROFILE_PREFERENCE_DRAFT`, `STAFF_SHIFT_CHECKLIST_DRAFT`, `CLIENT_NOTE`, `FARMER_DRAFT_NOTE`), BLE keypad pulse only (`BUG-P2-024`) | Works locally (0 business forms use the 6 draft entities yet) |
| **B. CACHED READ-ONLY** | Active React Query views while app stays open (`CM-HOME-001`, `CM-COL-001`, `CM-STAFF-HOME-001`); Buyer Cart **on Web `localStorage` only**; Buyer Favorites (memory-only) | **Lost on Android force-stop / restart** (no persistent SQLite read cache wired) |
| **C. LOCAL DRAFT / OUTBOX** | Designed provisional writes: `MILK_COLLECTION`, `RETAIL_SALE` (cash/credit only), `ADVANCE` (`OfflineBusinessOperations.ts`) | **DISABLED / LOCKED (`BUG-P2-017`)** — zero UI imports; cannot queue offline milk entries from `MilkCollectionModuleView` |
| **D. SERVER-CONFIRMED ONLY** | Auth/OTP, Registration, Face Enroll/Update, Device Register/Revoke/Recovery, Collection Intake (currently), Bills, Payments, Payout Batches, Ledger Adjustments, Bonus Posting, Stock/Feed, Dairy Store (**missing offline guard `BUG-P2-016`!**), Bulk Dispatch, Rate Charts/OCR, Reports, Buyer Checkout/Orders/Subscriptions/Addresses, Support Tickets, Account Deletion | Correctly online-only — except `DairyStoreMobileView` lacks offline UI banner/guard! |

## 3. End-to-End Offline Collection Steps Status (Prompt Section 7: 1–20)
All 20 Android UI offline collection steps (record offline → restart → queue → reconnect → sync → server ID mapping → UI refresh) are **`BLOCKED / NOT IMPLEMENTED IN UI`** today because: (1) `strictNonSensitiveAllowlistEnforced = true` is hardcoded in all 4 adapters + `SyncStatusService`, (2) `OfflineBusinessOperations` has 0 UI imports, and (3) no Android device/AVD was runnable (`BUG-P2-005`). *(Engine-level queue/sync/dedup/conflict reliability IS verified in `CUSTOMER_APP_OFFLINE_SYNC_TEST_REPORT.md`.)*
