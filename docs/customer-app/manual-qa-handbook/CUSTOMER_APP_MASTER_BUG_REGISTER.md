# DFarm Customer Mobile App — Consolidated Master Bug & Security Findings Register (Prompts 1–5)

> **Unified Deduplicated Register**: Combines **`31` QA Bugs** (`BUG-P2-001..030`, `BUG-P3-001`) + **`23` Security Findings** (`SEC-001..023`, noting **`7` cross-referenced overlaps**: `SEC-002=BUG-P2-020`, `SEC-006=BUG-P2-030`, `SEC-007=BUG-P2-003`, `SEC-008=BUG-P2-004`, `SEC-010=BUG-P2-023`, `SEC-011=BUG-P2-027`, `SEC-013=BUG-P2-013`, `SEC-018=BUG-P2-024` — actually **`8` overlaps**!).  
> **Exact Unique Combined Entities**: `31 + 23 - 8` = **`46` unique tracked items** (zero duplicates!).

## 1. Master Summary Rollup (`46` Unique Items)
- **`FIXED AND VERIFIED` (automated unit / `pg-mem` / `tsc`)**: **`13`** (`BUG-P2-001`, `BUG-P2-008`, `BUG-P2-009`, `BUG-P2-010`, `BUG-P2-011`, `BUG-P2-012`, `BUG-P2-013`/`SEC-013`, `BUG-P2-014`, `BUG-P2-015`, `BUG-P2-020`/`SEC-002`, `BUG-P3-001`, `SEC-004`, `SEC-012`)
- **`FIXED` (APK rebuild required for final binary/device check)**: **`2`** (`BUG-P2-003`/`SEC-007`, `BUG-P2-030`/`SEC-006`)
- **`PARTIALLY FIXED`**: **`2`** (`BUG-P2-016`, `BUG-P2-024`/`SEC-018`)
- **`CONFIRMED (OPEN)`**: **`22`**
- **`SUSPECTED` (needs live auth/device trace)**: **`3`** (`BUG-P2-027`/`SEC-011`, `BUG-P2-028`, `BUG-P2-029`)
- **`BLOCKED` (environment/hardware)**: **`1`** (`BUG-P2-005`)
- **`DO NOT FIX` (intentional / benign / non-spec)**: **`3`** (`BUG-P2-007`, `SEC-019`, `SEC-020`)
- Sum: `13 + 2 + 2 + 22 + 3 + 1 + 3 = 46`.

## 2. Complete Consolidated Table (`46` Unique Items)

| ID(s) | Func ID(s) | Module | Title | Sev | Pri | Fix Status | Verification Status | Primary File(s) |
|---|---|---|---|---|---|---|---|---|
| `BUG-P2-001` | `CM-STAFF-MOD-009` | M16 | Static `expo-image-picker` breaks 4 Jest suites | HIGH | P0 | `FIXED AND VERIFIED` | Jest `42/42` (`215/215`) PASS | `DairyStoreMobileView.tsx` |
| `BUG-P2-008` | `CM-STAFF-MOD-004` | M16 | Hooks violation (early return before hooks) | CRIT | P0 | `FIXED AND VERIFIED` | `prompt5-remediation-regressions` + `phase6` PASS | `BillingPaymentsModuleView.tsx` |
| `BUG-P2-009` | `CM-STAFF-MOD-005` | M16 | Hooks violation (early return before hooks) | CRIT | P0 | `FIXED AND VERIFIED` | Same | `AdvancesModuleView.tsx` |
| `BUG-P2-010` | `CM-STAFF-MOD-006` | M16 | Hooks violation (early return before hooks) | CRIT | P0 | `FIXED AND VERIFIED` | Same | `LedgerModuleView.tsx` |
| `BUG-P2-011` | `CM-STAFF-MOD-007` | M16 | Hooks violation (early return before hooks) | CRIT | P0 | `FIXED AND VERIFIED` | Same | `BonusModuleView.tsx` |
| `BUG-P2-012` | `CM-STAFF-MOD-010` | M16 | Hooks violation (early return before hooks) | CRIT | P0 | `FIXED AND VERIFIED` | Same | `RetailDispatchModuleView.tsx` |
| `BUG-P2-013` / `SEC-013` | `CM-DEV-003` | M04 | `device-recovery` routes `MILK_BUYER` to `/(main)` | HIGH | P0 | `FIXED AND VERIFIED` | Regression test + `tsc`; Android `BLOCKED` | `device-recovery.tsx` |
| `BUG-P2-014` | `CM-ONB-003` | M05 | Rejected re-apply drops dairy/mobile params | HIGH | P0 | `FIXED AND VERIFIED` | Regression test + `tsc`; Android `BLOCKED` | `pending-approval.tsx` |
| `BUG-P2-020` / `SEC-002` | `CM-DEV-002` | M04/BE | `AccountDeletionService` ignores `customer_buyer_memberships` | HIGH | P0 | `FIXED AND VERIFIED` | `prompt5-account-deletion-buyer-device` `1/1` + `account-deletion-compliance` `9/9` | `AccountDeletionService.ts` |
| `BUG-P2-015` | `CM-BUYER-*`, `CM-STAFF-MOD-009` | M12–M16 | 12 `<Modal>`s missing `onRequestClose` | HIGH | P1 | `FIXED AND VERIFIED` | Regression test + `tsc`; Android Back pending | 6 files (12 modals) |
| `BUG-P3-001` | `CM-OFFLINE-009` | M18 | `.toFixed()` crash on missing `fatPercentage` | MED | P2 | `FIXED AND VERIFIED` | Regression test (`OFFLINE_INVALID_COLLECTION_*`) | `OfflineBusinessOperations.ts` |
| `SEC-004` | `CM-BUYER-CHK-001`, `CM-FACE-001` | M06/M13/M18 | Predictable `Math.random()` in 4 active key helpers | MED | P2 | `FIXED AND VERIFIED` | 50/50 unique CSPRNG regression test | `checkout.tsx`, `api-client.ts`, `faceEnrollmentService.ts`, `operations.service.ts` |
| `SEC-012` | `CM-LEGAL-002` | M11 | 3 raw `fetch()` calls bypass `apiClient` | MED | P2 | `FIXED AND VERIFIED` | `account-deletion-compliance.test.tsx` + regression test | `LegalPrivacyDeletionViews.tsx`, `api-client.ts` |
| `BUG-P2-003` / `SEC-007` | `CM-DEV-004` | M04 | Unused `USE_BIOMETRIC` (+ `USE_FINGERPRINT` merged) | MED | P2 | `FIXED` | Manifest & `app.json` verified; **APK rebuild req** | `app.json`, `AndroidManifest.xml` |
| `BUG-P2-030` / `SEC-006` | `CM-OFFLINE-001` | M18 | `allowBackup="true"` omitted `database/` exclusion | MED | P2 | `FIXED` | Backup XML verified; **APK rebuild & restore test req** | `dfarm_backup_rules.xml`, `dfarm_data_extraction_rules.xml`, `AndroidManifest.xml` |
| `BUG-P2-016` | `CM-STAFF-MOD-009` | M16 | Dairy Store SKU check / offline guard / image mutation | HIGH | P1 | `PARTIALLY FIXED` | SKU check + `categoryId` (user) + lazy picker + 3 `onRequestClose` done; offline banner & upload mutation open | `DairyStoreMobileView.tsx` |
| `BUG-P2-024` / `SEC-018` | `CM-HW-002` | M17 | Calibration passcodes linger; no `decimal-pad`; offline keypad | MED | P2 | `PARTIALLY FIXED` | Passcode clear + `decimal-pad` verified; offline keypad open | `EkomilkCalibrationSection.tsx` |
| `SEC-001` | `CM-LEGACY-AUTH-002` | M03/BE | Legacy `/auth/customer/verify-otp` skips device bind + dual mount | HIGH | P0 | `CONFIRMED` (OPEN) | Decision/APK rollout required | `app.ts`, `CustomerAuthUseCases.ts` |
| `SEC-003` | `CM-FACE-005` | M06/BE | No cross-customer/reinstall face dedup; silent >3 supersede | HIGH | P1 | `CONFIRMED` (OPEN) | Policy/migration required | `BiometricRepository.ts` |
| `SEC-022` | Direct dep | Supply Chain | `zod` `^3.24.2` HIGH memory-exhaustion advisory | HIGH | P1 | `CONFIRMED` (OPEN) | Monorepo lockfile PR required | `package.json` (`npm audit`) |
| `BUG-P2-002` | `CM-SYNC-001` | Infra | Render cold start >25s exceeds `15s` sync timeout | HIGH | P1 | `CONFIRMED` (OPEN) | Infra tier upgrade / wake-up UX | Render / `SyncCoordinator.ts` |
| `BUG-P2-017` | `CM-OFFLINE-009`, `CM-SYNC-001` | M18 | Offline business UI locked/unwired; `d4` 90s timeout | HIGH | P1 | `CONFIRMED` (OPEN) | Product unlock + `NetInfo` + Sync UI req | `SQLiteStorageAdapter.native.ts`, UI |
| `BUG-P2-018` | `CM-BUYER-*` | M12–M14 | 9/10 `(buyer)` screens EN-only | HIGH | P1 | `CONFIRMED` (OPEN) | Localization sprint | `src/app/(buyer)/*`, `buyerFormat.ts` |
| `BUG-P2-019` | `CM-BUYER-CART-001` | M13 | Cart Web `localStorage`-only; favorites memory-only | HIGH | P1 | `CONFIRMED` (OPEN) | Native storage sprint | `buyerCartStore.ts`, `buyerFavoritesStore.ts` |
| `BUG-P2-004` / `SEC-008` | `CM-PUSH-001` | M10/M18 | Missing `POST_NOTIFICATIONS` + unmounted FCM routes | MED | P2 | `CONFIRMED` (OPEN) | Awaits push enablement | `AndroidManifest.xml`, BE `notifications/` |
| `BUG-P2-005` | All Android E2E | Env | Sole AVD `15.5 GB` > `7.35 GB` host RAM; 0 USB devices | MED | P2 | `BLOCKED` | Needs `3–4 GB` AVD or phone | Host AVD / device |
| `BUG-P2-021` | `CM-STAFF-MOD-008` | M16 | 9 queries missing `isError`, min-stock default, Return UX | MED | P2 | `CONFIRMED` (OPEN) | UI polish sprint | `StockInventoryModuleView.tsx` |
| `BUG-P2-022` | `CM-STAFF-MOD-011` | M16 | 40-row cap, swallowed `.catch`, `editingVersionId` leak | MED | P2 | `CONFIRMED` (OPEN) | UI polish sprint | `RateChartsModuleView.tsx` |
| `BUG-P2-023` / `SEC-010` | `CM-STAFF-MOD-001` | M16 | Keystroke `intakeAttemptKey` rotation; dup check skipped on override | MED | P2 | `CONFIRMED` (OPEN) | Form state refactor | `MilkCollectionModuleView.tsx` |
| `BUG-P2-025` | `CM-AUTH-*`, etc. | Cross | Missing `accessibilityLabel` across portals | MED | P2 | `CONFIRMED` (OPEN) | A11y sprint | Portal screens |
| `SEC-005` | `CM-FACE-002`, `CM-ONB-001` | BE | Process-memory-only idempotency stores | MED | P2 | `CONFIRMED` (OPEN) | Needs PG migration | `customers.routes.ts` |
| `SEC-009` | `CM-STAFF-MOD-005..008,010` | M16 | Missing `idempotencyKey` on Advances/Ledger/Bonus/Retail/Feed | MED | P2 | `CONFIRMED` (OPEN) | Form refactor | `src/components/modules/*` |
| `SEC-023` | Transitive deps | Supply Chain | 38 transitive advisories (incl. `CRITICAL` `cross-spawn` Windows build tool, 5 HIGH, 32 MOD) | MED | P2 | `CONFIRMED` (OPEN) | Monorepo lockfile PR | `evidence/prompt4/npm-audit-raw.json` |
| `BUG-P2-027` / `SEC-011` | `CM-FACE-001` | M06 | Live `/identity/face/readiness` `401` ignored by fallback | HIGH | P1 | `SUSPECTED` | Needs synthetic guest token trace | `faceEnrollmentService.ts` |
| `BUG-P2-028` | `CM-SYNC-001` | M18 | Native `ConnectivityMonitor` defaults `online=true` (no `NetInfo`) | MED | P2 | `SUSPECTED` | Needs `NetInfo` + Android test | `ConnectivityMonitor.ts` |
| `BUG-P2-029` | `CM-SPLASH-003` | M01 | Non-blocking locale hydration flash | MED | P2 | `SUSPECTED` | Needs Android cold-start video | `_layout.tsx` |
| `BUG-P2-006` | Cross-API | BE | `404` envelope omits `code` | LOW | P3 | `CONFIRMED` (OPEN) | Minor API normalization | Error middleware |
| `BUG-P2-007` | `CM-OFFLINE-002` | CI | Node 22 `ExperimentalWarning: SQLite` | LOW | P3 | `DO NOT FIX` | Benign runtime warning | Node 22 |
| `BUG-P2-026` | `CM-BUYER-PROF-002` | M14 | Missing `RefreshControl`, static Help modal, no Buyer Device Sec link | LOW | P3 | `CONFIRMED` (OPEN) | UX polish sprint | `(buyer)/profile.tsx`, lists |
| `SEC-014` | `CM-OFFLINE-001` | M18 | Internal `${tbl}` SQL interpolation in migration check | LOW | P3 | `CONFIRMED` (OPEN) | Hardening hygiene | `nativeSqlcipherMigration.ts:146` |
| `SEC-015` | `CM-OFFLINE-001` | Android | `EX_DEV_CLIENT_NETWORK_INSPECTOR=true` global | LOW | P3 | `CONFIRMED` (OPEN) | Confirm stripped on release build | `android/gradle.properties:68` |
| `SEC-016` | `CM-BUYER-CART-001` | M13 | Plaintext Web `localStorage` cart (non-sensitive SKUs) | LOW | P3 | `CONFIRMED` (OPEN) | Clear on logout decision | `buyerCartStore.ts` |
| `SEC-017` | `CM-FACE-002` | M06/BE | 128-D vs 512-D encryptor dimension mismatch | LOW | P3 | `CONFIRMED` (OPEN) | Unify helper | `Aes256GcmBiometricEncryptor.ts` |
| `SEC-019` | Cross-cutting | TLS | No certificate pinning configured | INFO | P3 | `DO NOT FIX` | Not required by current spec | `app-release.apk` |
| `SEC-020` | `CM-I18N-001` | M18 | Plaintext Web `ddfarm_preferred_locale` | INFO | P3 | `DO NOT FIX` | Intentional UX convenience | `secure-storage.ts` |
| `SEC-021` | `BUG-P2-002,006` | API | Envelope mismatch + Render cold start UX note | INFO | P3 | `CONFIRMED` (OPEN) | Tracked under `BUG-P2-002/006` | Live probes |

*Exact verified row count: **`46`** unique IDs (`13 FIXED AND VERIFIED`, `2 FIXED`, `2 PARTIALLY FIXED`, `22 CONFIRMED (OPEN)`, `3 SUSPECTED`, `1 BLOCKED`, `3 DO NOT FIX`).*
