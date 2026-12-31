# DFarm Customer Mobile App — Offline Sync Fix Report (Prompt 5)

## 1. Fixes Applied
- **`BUG-P3-001` (`OfflineBusinessOperations.ts`)**: Numeric validation prevents `.toFixed()` crash before allowlist check / outbox enqueue for malformed `fatPercentage`, `snfPercentage`, or `degreeValue`.
- **`SEC-004` (`checkout.tsx`, `api-client.ts`, `faceEnrollmentService.ts`, `operations.service.ts`)**: Upgraded idempotency and correlation key generators to prefer cryptographic randomness (`globalThis.crypto.getRandomValues`), preserving deterministic retry reuse of the same key on failure.
- **`SEC-006`**: Excluded SQLite database + WAL/SHM files from Android Auto-Backup and device-to-device transfer to prevent stale/corrupt restored outbox states without decryption keys.

## 2. Offline Policy Preservation (No Unauthorized Unlock)
- **Category A (Fully Offline)**: Locale persistence (`en`/`mr`/`kn`), static legal routes, diagnostics, and 6 non-sensitive draft entity types in engine.
- **Category B (Cached Read-Only)**: Active React Query in-memory views.
- **Category C (Local Draft / Outbox)**: `MILK_COLLECTION`, `RETAIL_SALE`, `ADVANCE` remain **intentionally locked behind `strictNonSensitiveAllowlistEnforced = true`** and unwired in UI (`BUG-P2-017` — requires product sign-off + `NetInfo` + Sync/Conflict Review UI).
- **Category D (Server-Confirmed Only)**: Payments, payout batches, bulk dispatches, approvals, settlements, orders, subscriptions, device actions, biometrics, and account deletion remain strictly server-authoritative.

## 3. Verified Engine Reliability & Open Gaps
- Existing Prompt 3 disk `node:sqlite` + `SyncCoordinator` harness (`18/18` PASS) verified mutex, FIFO ordering, missing-ACK safety, exponential backoff, anti-LWW conflict creation, and tenant/actor isolation.
- Backend `phase5-offline-outbox-idempotency.test.mjs` and `offline-sync-provisional-rfid-ledger.test.mjs` re-executed in Prompt 5 (see `CUSTOMER_APP_REGRESSION_TEST_REPORT.md` for exact run results).
- **Open**: `d4-offline-outbox-sync.test.mjs` 90s timeout investigation (`BUG-P2-017`), Render cold-start >25s vs `15s` sync timeout (`BUG-P2-002`), missing `NetInfo` (`BUG-P2-028`), missing manual Sync / Conflict Review UI (`BUG-P2-017`), missing `idempotencyKey` on Advances/Ledger/Bonus/Retail/Feed (`SEC-009`), and `MilkCollection` keystroke key rotation (`SEC-010` / `BUG-P2-023`).
