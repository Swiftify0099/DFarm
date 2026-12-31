# DFarm Customer Mobile App — Fix Verification Matrix (Prompt 5)

| Fix ID | Changed File(s) | Pre-Fix Failure / Evidence | Post-Fix Automated Verification | Android Runtime Check | Final Status |
|---|---|---|---|---|---|
| `BUG-P2-001` | `DairyStoreMobileView.tsx` | 4 Jest suites failed compile (`37/41`, `180/180`) | **42/42 Jest suites (`215/215` PASS, `EXIT 0`)** | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (Jest/TSC) |
| `BUG-P2-008..012` | 5 Staff module views | Early `isOrganizationWide` return before hooks (Rules-of-Hooks) | `prompt5-remediation-regressions` + `phase6` + `tsc EXIT 0` | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (static/unit/TSC) |
| `SEC-002` / `BUG-P2-020` | `AccountDeletionService.ts` | Ignored `customer_buyer_memberships` on device revocation | `prompt5-account-deletion-buyer-device` (`1/1 PASS`), `account-deletion-compliance` (`9/9 PASS`), backend `tsc EXIT 0` | N/A (backend) | **`FIXED AND VERIFIED`** (`pg-mem`/TSC) |
| `SEC-013` / `BUG-P2-013` | `device-recovery.tsx` | Missing `MILK_BUYER` → `/(buyer)` redirect | `prompt5-remediation-regressions` + `tsc EXIT 0` | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (static/unit/TSC) |
| `BUG-P2-014` | `pending-approval.tsx` | `handleReapply` dropped params | `prompt5-remediation-regressions` + `tsc EXIT 0` | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (static/unit/TSC) |
| `BUG-P2-015` | 6 files (12 `<Modal>`s) | Missing `onRequestClose` | `prompt5-remediation-regressions` (12/12 verified) + `tsc EXIT 0` | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (static/unit/TSC) |
| `BUG-P2-016` (subset) | `DairyStoreMobileView.tsx` | Blank SKU accepted on create | `dairy-store-mobile.test.ts` + `tsc EXIT 0` | `BLOCKED` (`BUG-P2-005`) | **`PARTIALLY FIXED`** (offline banner/upload open) |
| `BUG-P3-001` | `OfflineBusinessOperations.ts` | `TypeError: reading 'toFixed'` on missing `fatPercentage` | `prompt5-remediation-regressions` (`OFFLINE_INVALID_COLLECTION_FAT/SNF/DEGREE`) | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (unit/TSC) |
| `SEC-004` | `checkout.tsx`, `api-client.ts`, `faceEnrollmentService.ts`, `operations.service.ts` | Predictable `Math.random()` | `prompt5-remediation-regressions` (50/50 unique ×3 helpers) | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (unit/TSC) |
| `SEC-012` | `LegalPrivacyDeletionViews.tsx`, `api-client.ts` | 3 raw `fetch()` calls | `account-deletion-compliance.test.tsx` + `prompt5-remediation-regressions` (0 `fetch(`) | `BLOCKED` (`BUG-P2-005`) | **`FIXED AND VERIFIED`** (unit/TSC) |
| `SEC-006` / `BUG-P2-030` | `dfarm_backup_rules.xml`, `dfarm_data_extraction_rules.xml`, `AndroidManifest.xml` | `database/` missing from backup exclusion | `prompt5-remediation-regressions` (XML verified) | **APK rebuild + restore pending** | **`FIXED`** (binary verification pending) |
| `SEC-007` / `BUG-P2-003` | `app.json`, `AndroidManifest.xml` | Unused `USE_BIOMETRIC` permission | `prompt5-remediation-regressions` (manifest/config verified) | **APK rebuild + `aapt` pending** | **`FIXED`** (binary verification pending) |
| `SEC-018` / `BUG-P2-024` | `EkomilkCalibrationSection.tsx` | Passcodes kept on error/unmount; no `decimal-pad` | `ekomilk-calibration-mobile.test.tsx` + `prompt5-remediation-regressions` | `BLOCKED` (hardware/AVD) | **`PARTIALLY FIXED`** (offline keypad open) |
