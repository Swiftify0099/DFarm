# DFarm Customer Mobile App — Security Findings Register (`SEC-001`..`SEC-023`)

> **Total Deduplicated Findings: `23`** (`0` theoretical CRITICAL runtime app exploits; `1` CRITICAL **transitive Windows build-tool** advisory inside `SEC-023` + **`4 HIGH`** + **`11 MEDIUM`** + **`5 LOW`** + **`3 INFORMATIONAL`** — wait! Verify exact count below!).

## Exact Severity & Status Rollup (`23` Findings)
- **CRITICAL (app runtime)**: **`0`** *(Note: `cross-spawn` inside `SEC-023` carries `CRITICAL` advisory severity in `npm audit` — transitive Windows build tool, NOT Android runtime!)*
- **HIGH**: **`4`** (`SEC-001`, `SEC-002`, `SEC-003`, `SEC-022`)
- **MEDIUM**: **`11`** (`SEC-004`, `SEC-005`, `SEC-006`, `SEC-007`, `SEC-008`, `SEC-009`, `SEC-010`, `SEC-011`, `SEC-012`, `SEC-013`, `SEC-023`)
- **LOW**: **`5`** (`SEC-014`, `SEC-015`, `SEC-016`, `SEC-017`, `SEC-018`)
- **INFORMATIONAL**: **`3`** (`SEC-019`, `SEC-020`, `SEC-021`)
- Sum: `0 + 4 + 11 + 5 + 3` = **`23`**!
- **By Status**: **`22` `CONFIRMED`** (`source`/`static`/`binary`/`npm audit`/`live API`) + **`1` `SUSPECTED`** (`SEC-011`).

| ID | Sev | Status | Domain | Func ID / Related Bug | Title | Exact File / Line |
|---|---|---|---|---|---|---|
| **`SEC-001`** | **HIGH** | `CONFIRMED` | Auth / Device | `CM-LEGACY-AUTH-002` | Legacy `/auth/customer/verify-otp` skips personal device binding + dual `/api/v1/auth` mount | `app.ts:107,111`, `CustomerAuthUseCases.ts` |
| **`SEC-002`** | **HIGH** | `CONFIRMED` | Device / Deletion | `CM-DEV-002`, `BUG-P2-020` | `AccountDeletionService` ignores `customer_buyer_memberships` on device revocation | `AccountDeletionService.ts:1288-1318` |
| **`SEC-003`** | **HIGH** | `CONFIRMED` | Biometrics | `CM-FACE-005` | No cross-customer/reinstall face dedup; max-3 silently supersedes oldest active | `BiometricRepository.ts:309-334` |
| **`SEC-004`** | **MEDIUM** | `CONFIRMED` | Crypto / IDs | `CM-BUYER-CHK-001`, `CM-FACE-001` | Predictable `Math.random()` in 5 idempotency/correlation key generators | `checkout.tsx:38`, `queryLifecycle.ts:132`, `faceEnrollmentService.ts:140`, `api-client.ts:194`, `operations.service.ts:130` |
| **`SEC-005`** | **MEDIUM** | `CONFIRMED` | API / Idempotency | `CM-FACE-002`, `CM-ONB-001` | Process-memory-only `biometricUpdateIdempotencyStore` & `registrationIdempotencyStore` | `customers.routes.ts` |
| **`SEC-006`** | **MEDIUM** | `CONFIRMED` | SQLite / Backup | `CM-OFFLINE-001`, `BUG-P2-030` | `allowBackup="true"` XML excludes `SecureStore` only — omits `database/` | `app-release.apk`, `secure_store_backup_rules.xml` |
| **`SEC-007`** | **MEDIUM** | `CONFIRMED` | Android Perms | `CM-DEV-004`, `BUG-P2-003` | Unused `USE_BIOMETRIC` & `USE_FINGERPRINT` in `app-release.apk` | `app.json:25`, `app-release.apk` |
| **`SEC-008`** | **MEDIUM** | `CONFIRMED` | Android Perms | `CM-PUSH-001`, `BUG-P2-004` | Missing `POST_NOTIFICATIONS` in `app-release.apk` + unmounted push routes | `app-release.apk`, `services/backend/src/modules/notifications/` |
| **`SEC-009`** | **MEDIUM** | `CONFIRMED` | Financial Integrity | `CM-STAFF-MOD-005..008,010` | Missing `idempotencyKey` on `Advances` (5), `Ledger` adj, `Bonus`, `Retail` settle, `Feed` (5) | `src/components/modules/*` |
| **`SEC-010`** | **MEDIUM** | `CONFIRMED` | Collection Integrity | `CM-STAFF-MOD-001`, `BUG-P2-023` | Keystroke `intakeAttemptKey` rotation & duplicate check skipped on `MANUAL_OVERRIDE` | `MilkCollectionModuleView.tsx:572,1138` |
| **`SEC-011`** | **MEDIUM** | **`SUSPECTED`** | Onboarding Auth | `CM-FACE-001`, `BUG-P2-027` | Live `/identity/face/readiness` returns `401`; fallback ignores `401` | `faceEnrollmentService.ts:308-332` |
| **`SEC-012`** | **MEDIUM** | `CONFIRMED` | Network / API | `CM-LEGAL-002` | Raw `fetch()` in legal deletion view bypasses `apiClient` guards | `LegalPrivacyDeletionViews.tsx:150,169,205` |
| **`SEC-013`** | **MEDIUM** | `CONFIRMED` | Auth Routing | `CM-DEV-003`, `BUG-P2-013` | `device-recovery.tsx` missing `MILK_BUYER` → `/(buyer)` redirect | `device-recovery.tsx:100-104` |
| **`SEC-014`** | **LOW** | `CONFIRMED` | SQLite Hygiene | `CM-OFFLINE-001` | Internal `${tbl}` SQL interpolation in migration verification | `nativeSqlcipherMigration.ts:146` |
| **`SEC-015`** | **LOW** | `CONFIRMED` | Build Hardening | `CM-OFFLINE-001` | `EX_DEV_CLIENT_NETWORK_INSPECTOR=true` globally in `gradle.properties` | `android/gradle.properties:68` |
| **`SEC-016`** | **LOW** | `CONFIRMED` | Local Storage | `CM-BUYER-CART-001` | Plaintext Buyer cart in Web `window.localStorage` (non-sensitive SKUs) | `buyerCartStore.ts:88,99` |
| **`SEC-017`** | **LOW** | `CONFIRMED` | Biometrics | `CM-FACE-002` | Backend encryptor dim mismatch (128-D vs 512-D) | `Aes256GcmBiometricEncryptor.ts` vs `src/biometric/encryption.ts` |
| **`SEC-018`** | **LOW** | `CONFIRMED` | Hardware / BLE | `CM-HW-002`, `BUG-P2-024` | Passcodes not cleared on error/unmount; BLE keypad fires offline skipping audit | `EkomilkCalibrationSection.tsx` |
| **`SEC-019`** | **INFO** | `CONFIRMED` | TLS | Cross-cutting | No certificate pinning configured (not required by current spec) | `app-release.apk` |
| **`SEC-020`** | **INFO** | `CONFIRMED` | Privacy / Web | `CM-I18N-001` | Plaintext `ddfarm_preferred_locale` in Web `localStorage` (intentional) | `secure-storage.ts` |
| **`SEC-021`** | **INFO** | `CONFIRMED` | API / DoS UX | `BUG-P2-002,006` | `404` vs `400`/`401` envelope mismatch; Render cold start >25s | Live HTTP probes |
| **`SEC-022`** | **HIGH** | `CONFIRMED` | Supply Chain | Direct dep (`zod`) | **`zod` `^3.24.2` HIGH advisory** — memory exhaustion on oversized constrained collections | `apps/dfarm-customer-app/package.json` (`npm audit`) |
| **`SEC-023`** | **MEDIUM** *(raw tool: `1 CRIT` + `5 HIGH` + `32 MOD`)* | `CONFIRMED` | Supply Chain | Transitive deps | Monorepo transitive advisories: `cross-spawn` (CRITICAL, Windows build tool), `ws`, `node-forge`, `js-yaml`, `domutils`, `css-select` + 32 MOD | `evidence/prompt4/npm-audit-raw.json` |
