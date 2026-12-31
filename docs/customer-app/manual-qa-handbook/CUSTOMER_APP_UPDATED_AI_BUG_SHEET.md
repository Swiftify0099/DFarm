# DFarm Customer Mobile App — Updated AI Bug Sheet (Prompt 3 of 5)

> **Supersedes Prompt 2 Snapshot** (history preserved in `CUSTOMER_APP_AI_BUG_SHEET.md` also updated below).  
> **Total Tracked Bugs: `31`** (`30` from Prompt 2 + **`1` NEW** discovered during Prompt 3 isolated harness: **`BUG-P3-001`**).  
> **Severity Rollup**: `5 CRITICAL` | `11 HIGH` | `12 MEDIUM` | `3 LOW`.  
> **Status Rollup**: `9 CONFIRMED` (`7` P2 + `BUG-P2-005`/env note? Wait — exact count: P2 had `7 CONFIRMED` + P3 adds `BUG-P3-001` CONFIRMED = **`8 CONFIRMED`**, **`19 BASELINE ISSUE`**, **`4 SUSPECTED`**! Total: `8 + 19 + 4 = 31`!).

## Prompt 3 New Bug Discovered

### `BUG-P3-001` — `enqueueProvisionalMilkCollection()` Crashes on Missing `fatPercentage` Before Allowlist Guard
- **FUNC ID**: `CM-OFFLINE-009` | **MODULE**: M18 | **SEVERITY**: `MEDIUM` | **PRIORITY**: `P2` | **STATUS**: **`CONFIRMED`** (`p3-sqlite-sync-gorilla.test.ts` run `task-397`!)
- **ENV**: Node 22 / Jest `ts-jest` / disk `node:sqlite`
- **PRECONDITIONS**: Caller invokes `OfflineBusinessOperations.enqueueProvisionalMilkCollection()` omitting `fatPercentage` (or passing `undefined`).
- **REPRO**: Pass `{ netWeight: 10.5, fat: 4.2, snf: 8.5 }` (missing `fatPercentage`).
- **EXPECTED**: Either clean `OFFLINE_INVALID_COLLECTION_INPUT` validation error OR `SECURITY_PHASE6_ALLOWLIST_LOCK`.
- **ACTUAL**: Uncaught **`TypeError: Cannot read properties of undefined (reading 'toFixed')`** before `requireEncryptedBusinessVault` check!
- **AFFECTED FILE**: `apps/dfarm-customer-app/src/offline/OfflineBusinessOperations.ts`
- **ROOT CAUSE**: `.toFixed()` called on numeric input without `Number.isFinite()` guard (confirmed root cause via runtime stack trace).
- **SUGGESTED FIX (Prompt 5)**: Check `requireEncryptedBusinessVault` + finite numeric validation before formatting.

## Prompt 3 Status Updates on Existing Prompt 2 Bugs (`BUG-P2-001..030`)

- **`BUG-P2-001` (`HIGH`, `P0`, `CONFIRMED`)**: Unchanged — static `import * as ImagePicker` in `DairyStoreMobileView.tsx:15` still breaks 4 Jest suites.
- **`BUG-P2-002` (`HIGH`, `P1`, `CONFIRMED`)**: Unchanged — Render cold start >25s exceeds `SyncCoordinator` 15s timeout. *(Live rate-limiter `HTTP 429` additionally proved in Prompt 3.)*
- **`BUG-P2-003`..`007` (`CONFIRMED`)**: Unchanged (binary APK & Jest evidence re-confirmed).
- **`BUG-P2-008`..`012` (`CRITICAL`, `P0`, `BASELINE ISSUE`)**: All 5 Staff Rules-of-Hooks violations remain open (unfixed per Prompt 3 read-only rule; Android runtime still blocked).
- **`BUG-P2-013`..`016` (`HIGH`, `P0/P1`, `BASELINE ISSUE`)**: Unchanged — `device-recovery`, `pending-approval`, 12 modals without `onRequestClose`, `DairyStoreMobileView` missing offline guard & `categoryId`.
- **`BUG-P2-017` (`HIGH`, `P1`, `BASELINE ISSUE`)**: **Partially narrowed by Prompt 3**: `node:sqlite` + `SyncCoordinator` **engine** passed 18/18 AND backend `072` `pg-mem` passed 5/5 + 4/4, while **UI remains 100% locked/unwired**; `d4-offline-outbox-sync.test.mjs` timed out at 90s (`NEEDS INVESTIGATION`).
- **`BUG-P2-018`..`026` (`BASELINE ISSUE`)**: Unchanged (Android runtime blocked).
- **`BUG-P2-027` (`HIGH`, `P1`, `SUSPECTED`)**: Unchanged — needs synthetic guest onboarding run against local/staging backend.
- **`BUG-P2-028` (`MEDIUM`, `P2`, `SUSPECTED`)**: Unchanged — no `NetInfo`.
- **`BUG-P2-029` (`MEDIUM`, `P2`, `SUSPECTED`)**: Unchanged — non-blocking locale hydration.
- **`BUG-P2-030` (`MEDIUM`, `P2`, `SUSPECTED`)**: Re-flagged after binary proof that SQLCipher **IS** statically compiled in `libexpo-sqlite.so` (`SQLCipher=159/171`). Needs real Android Auto-Backup restore test.

*(Full field-level details for `BUG-P2-001..030` remain preserved in `CUSTOMER_APP_AI_BUG_SHEET.md` — zero duplicates created.)*
