# DFarm Customer Mobile App — Offline UI, Network State & SQLite Read-Only Inspection Report

> **Run ID**: `P2-CUSTOMER-20261231-1930`  
> **CRITICAL DISCLAIMER**: **NO Android airplane-mode runtime test, NO real `expo-sqlite` SQLCipher test, and NO live server sync test were executed** (`BLOCKED` by `BUG-P2-005` host RAM / missing device). Do **NOT** claim offline persistence or synchronization works on Android!

## 1. Automated Unit/Engine Tests Actually Executed (Node 22 `node:sqlite` + Mock Transport)

| Test Suite | Tests | Result | Honest Scope Limit |
|---|---:|---|---|
| `phase5-sqlite-storage-and-outbox.test.ts` | 8 | **PASS** | Uses `node:sqlite` (`NodeSqliteDriver`), **NOT** `expo-sqlite` / SQLCipher! |
| `phase5-sync-coordinator-and-security.test.ts` | 6 | **PASS** | Uses mocked `OutboxSyncTransport` + `attachPlatformListeners: false` |
| `d4-offline-policy-and-sync.test.ts` | 3 | **PASS** | Uses disk `node:sqlite` + mocked transport |
| `phase5-7-encryption-and-rotation.test.ts` | 9 | **PASS** | Uses **simulated** XOR harness (`SQLCIPHER_SIM_V4:`), **NOT** native SQLCipher! |
| `offline-parity-legacy-axes.test.ts` | 1 | **PASS** | Pure pricing logic parity |
| `phase6-business-operations.test.tsx` | 0 | **`FAIL` (compile)** | Blocked by `BUG-P2-001` (`DairyStoreMobileView.tsx:15` static `ImagePicker`) |

## 2. Offline UI & Network-State Capability Audit (`SOURCE VERIFIED`)

| State / Area | Actual Behavior in Code | Finding / Defect |
|---|---|---|
| **Allowlist Lock** | `strictNonSensitiveAllowlistEnforced = true` hardcoded across all 4 adapters + `SyncStatusService` | **0 business UI forms operate offline today** (`BUG-P2-017`) |
| **Offline Indicator (`ConnectivityMonitor.ts`)** | Uses `navigator.onLine`, Web DOM events, and RN `AppState` `'active'` — **NO `@react-native-community/netinfo`** | Suspected delayed offline detection on native RN (`BUG-P2-028`) |
| **Staff Health Pill (`useStaffConnectivity`)** | Calls `/health/live` | Cold-start Render sleep (>25s) exceeds `SyncCoordinator` 15s timeout → false `OFFLINE` (`BUG-P2-002`) |
| **Offline Sensitive Banners** | Used in `MilkCollection`, `Farmers`, `Billing`, `Advances`, `Ledger`, `Bonus`, `StockInventory`, `RetailDispatch`, `RateCharts`, `BiometricsRfid`, `Settings` | **MISSING in `DairyStoreMobileView.tsx` (`BUG-P2-016`)**! Plain text only in `ReportsHubView.tsx` |
| **Manual Sync & Conflict UI** | `triggerManualOfflineSync` has 0 UI callers; no Conflict Review screen | Users cannot trigger sync or review `offline_conflicts` |
| **Cached Screens** | Active React Query cache is **memory-only** (lost on app kill); Buyer cart Web `localStorage`-only (`BUG-P2-019`); Favorites memory-only | Only locale (`ddfarm_preferred_locale`) persists offline on Android (`SecureStore`) |
| **BLE Keypad Offline** | `EkomilkCalibrationSection` keypad pulse fires offline while skipping audit upload | Unexpected offline hardware action (`BUG-P2-024`) |
| **Read-Only SQLite Inspection** | `ddfarm_customer_offline.db` v1 (5 tables), Web IDB `ddfarm_customer_offline_v1` v2 (6 stores); **no `MILK_BUYER` in `actor_type` CHECK** | Android runtime DB inspection **`BLOCKED`** (no debuggable device) |

## 3. Exact Scenarios Reserved for Prompt 3 (Deep Offline / DB / Sync Testing)
1. Real Android custom dev client SQLCipher `PRAGMA cipher_version;` + non-plaintext header verification + Keystore survival across app update/restart + Auto-Backup restore test (`BUG-P2-030`).
2. Airplane mode toggle mid-screen on Android emulator/device (`automation/maestro/flows/02_offline_ui_and_lifecycle.yaml`).
3. Live `POST /api/v1/sync/outbox/batch` against isolated local/staging backend: duplicate idempotency key, hash mismatch `409`, stale `server_version`, revoked device `401`/`403`, missing ACK inside `200`, kill app mid-`SYNCING`.
4. Synthetic Buyer dual-plane test: COD checkout/reversal/refund mirroring into tenant `dairy_cash_bank_entries`.
5. `DairyStoreMobileView` offline mutation attempt verifying failure handling.
