# DFarm Customer Mobile App — Security Remediation Report (Prompt 5)

> **Baseline**: Prompt 4 (`23` deduplicated findings: `0` app-runtime `CRITICAL`, `4 HIGH`, `11 MEDIUM`, `5 LOW`, `3 INFO`; `22 CONFIRMED`, `1 SUSPECTED`).

## 1. Security Findings Remediated & Verified in Prompt 5 (`6` Full + `1` Partial)

| Finding ID | Orig Sev | Related Bug | Remediation Applied | Test Evidence | Status |
|---|---|---|---|---|---|
| **`SEC-002`** | **HIGH** | `BUG-P2-020` | `AccountDeletionService.ts` checks active/pending non-revoked `customer_buyer_memberships` before revoking personal devices. | `prompt5-account-deletion-buyer-device.test.mjs` (`1/1 PASS`), `account-deletion-compliance.test.mjs` (`9/9 PASS`), `tsc` `EXIT 0` | **`FIXED AND VERIFIED`** (`pg-mem`; Android runtime pending) |
| **`SEC-013`** | **MEDIUM** | `BUG-P2-013` | `device-recovery.tsx` adds `else if (session.role === 'MILK_BUYER') router.replace('/(buyer)')`. | `prompt5-remediation-regressions.test.ts` (`PASS`), `tsc` `EXIT 0` | **`FIXED AND VERIFIED`** (source/unit; Android runtime `BLOCKED`) |
| **`SEC-004`** | **MEDIUM** | — | Replaced predictable `Math.random()` in `checkout.tsx`, `api-client.ts`, `faceEnrollmentService.ts`, and `operations.service.ts` with CSPRNG (`crypto.getRandomValues`). | `prompt5-remediation-regressions.test.ts` (50/50 unique across all 3 helpers) | **`FIXED AND VERIFIED`** (unit; runtime `BLOCKED`) |
| **`SEC-006`** | **MEDIUM** | `BUG-P2-030` | Added `dfarm_backup_rules.xml` & `dfarm_data_extraction_rules.xml` excluding `sharedpref/SecureStore` **and** `domain="database"` (`ddfarm_customer_offline.db`, `-wal`, `-shm`); updated `AndroidManifest.xml`. | `prompt5-remediation-regressions.test.ts` (`PASS`) | **`FIXED`** (APK rebuild + Android restore test required for full `VERIFIED`) |
| **`SEC-007`** | **MEDIUM** | `BUG-P2-003` | Removed unused `USE_BIOMETRIC` from `app.json` and `AndroidManifest.xml`. | `prompt5-remediation-regressions.test.ts` (`PASS`) | **`FIXED`** (APK rebuild + `aapt` re-check required for binary verification) |
| **`SEC-012`** | **MEDIUM** | — | Routed all 3 `/public/account-deletion/*` calls through `apiClient.post(..., { validateStatus: () => true })` and added them to `PUBLIC_CUSTOMER_AUTH_ENDPOINTS`. | `account-deletion-compliance.test.tsx` (`PASS`) + `prompt5-remediation-regressions.test.ts` (`PASS`) | **`FIXED AND VERIFIED`** (unit/source; Android runtime `BLOCKED`) |
| **`SEC-018`** | **LOW** | `BUG-P2-024` | `EkomilkCalibrationSection.tsx` clears `passcode1/2/3` on mutation error and unmount; `After Value` uses `keyboardType="decimal-pad"`. *(Offline keypad gating deferred pending hardware UX review.)* | `ekomilk-calibration-mobile.test.tsx` (`PASS`) + `prompt5-remediation-regressions.test.ts` (`PASS`) | **`PARTIALLY FIXED`** (passcode clear + decimal-pad done; offline keypad open) |

## 2. Open Security Findings (`16` Remaining — None Falsely Closed)
- **HIGH (`3`)**: `SEC-001` (legacy OTP device binding + dual mount — requires APK rollout coordination), `SEC-003` (cross-customer/reinstall face dedup — requires policy + migration), `SEC-022` (direct `zod` HIGH — requires monorepo lockfile update).
- **MEDIUM (`6`)**: `SEC-005` (DB idempotency store migration), `SEC-008` (`POST_NOTIFICATIONS` + unmounted push routes), `SEC-009` (missing `idempotencyKey` on 5 Staff modules), `SEC-010` (`MilkCollection` keystroke key rotation / `MANUAL_OVERRIDE`), `SEC-011` (`SUSPECTED` `/identity/face/readiness` `401` fallback), `SEC-023` (transitive `npm audit` incl. `cross-spawn` Windows build tool).
- **LOW (`4`)**: `SEC-014`, `SEC-015`, `SEC-016`, `SEC-017`.
- **INFO (`3`)**: `SEC-019`, `SEC-020`, `SEC-021`.

## 3. Security Guardrails Preserved
- Zero authentication weakening, zero bypassed authorization checks, zero real biometrics enrolled, zero real devices revoked, zero secrets exposed or rotated.
