# DFarm Customer Mobile App — Mobile Automation Setup Report

> **Run ID**: `P2-CUSTOMER-20261231-1930` | **Branch**: `fix/category-aware-milk-measurement-parity` | **Commit**: `4e442b222145177eef9f2469b0224e90670b41c0`

---

## 1. Existing Testing Infrastructure Discovered

| Tool / Config | Present? | Details |
|---|---|---|
| **Jest** | **YES** (`30.5.2`) | `apps/dfarm-customer-app/jest.config.cjs`, `preset: 'ts-jest'`, `testEnvironment: 'node'`, `roots: ['<rootDir>/src/test']` |
| **React Native Testing Library** | **NO** | Tests render React trees via custom hooks/SSR mocks inside Node (no `@testing-library/react-native` installed) |
| **TypeScript Check** | **YES** (`tsc --noEmit`) | `npm run typecheck` — **PASSED (`EXIT 0`)** |
| **Existing Test Files** | **41** `*.test.{ts,tsx}` (+ 2 helpers) | `src/test/__mocks__/fileMock.js`, `src/test/helpers/nodeSqliteTestDriver.ts` (Node 22 `node:sqlite`) |
| **Detox** | **NO** | Not installed; poor compatibility fit with Expo 58 + RN 0.88.1 New Arch + SQLCipher |
| **Maestro** | **NO** (not installed yet) | **Recommended** single native Android E2E framework (no competing tools added) |
| **Appium** | **NO** | Not installed or required |
| **EAS CLI** | **NO** | Not in PATH |
| **Playwright** | Not used | Explicitly NOT forced onto native Android UI |

---

## 2. Why Maestro Was Selected (Single E2E Framework Strategy)

1. Drives compiled APKs (`app-debug.apk` / `app-release.apk`, package `com.dfarm.customer`) directly without native Gradle instrumentation edits to `apps/dfarm-customer-app/`.
2. Compatible with Expo SDK `~58.0.0`, React Native `0.88.1`, Hermes, New Architecture, and SQLCipher builds.
3. Supports Android airplane mode toggling (`setAirplaneMode`), app stop/relaunch (`stopApp`/`launchApp`), `back`, deep links (`dfarm://privacy`), `testID` selectors (`language-pill-mr/en/kn`), and screenshot/JUnit capture.
4. Zero changes required to product dependencies or `package.json`.

---

## 3. Prompt 2 Automation Artifacts Created (Zero Product Edits)

Stored under `docs/customer-app/manual-qa-handbook/automation/maestro/`:
1. `config.yaml` — `appId: com.dfarm.customer`, safe `DFARM_QA_*` defaults, synthetic phone placeholders (no OTPs/JWTs).
2. `flows/01_splash_locale_and_login_smoke.yaml` — Cold start, `en`/`mr`/`kn` toggle, stop & relaunch locale persistence.
3. `flows/02_offline_ui_and_lifecycle.yaml` — Airplane mode toggle, offline locale switch, reconnect observation.
4. `flows/03_staff_hooks_and_back_navigation.yaml` — All 5 Rules-of-Hooks Staff modules (`billing-payments`, `advances`, `ledger`, `bonus-incentives`, `retail-dispatch`) + Android back.
5. `flows/04_buyer_readonly_and_modals.yaml` — Fresh milk visibility check, Explore, Orders, Profile, modal back-button defect check.
6. `flows/05_public_legal_and_deletion.yaml` — `dfarm://privacy` & `dfarm://account-deletion` deep links in EN/MR/KN.
7. `synthetic-fixtures.json` — Synthetic identity aliases & forbidden Prompt 2 action guardrails.
8. `run-maestro-readonly.ps1` — Guarded runner script verifying Maestro + online Android device before running.

---

## 4. Actual Jest + TypeScript Execution Results

- **Command**: `npx tsc --noEmit` → **`EXIT 0`** (`evidence/prompt2/tsc-typecheck.log`).
- **Command**: `npx jest --json --maxWorkers=2` → **`EXIT 1`** (`evidence/prompt2/jest-results.json`):
  - **37 Test Suites PASSED** (**180** assertions passed, **0** failed)
  - **4 Test Suites FAILED to compile/run** (all with identical error):
    - `phase4-2-shell-and-permissions.test.tsx`
    - `phase4-5-module-shells-and-farmer-pass.test.tsx`
    - `phase4-6-screens-formatting-security.test.tsx`
    - `phase6-business-operations.test.tsx`
  - **Confirmed Root Cause (`BUG-P2-001`)**: `src/components/modules/DairyStoreMobileView.tsx:15` uses static `import * as ImagePicker from 'expo-image-picker';` while `jest.config.cjs` lacks `moduleNameMapper` mock or `transformIgnorePatterns` for `expo-image-picker`, causing `SyntaxError: Cannot use import statement outside a module` at `node_modules/expo-image-picker/src/ImagePicker.ts:1`.
  - *(Non-failing warning)*: Node 22 emits `ExperimentalWarning: SQLite is an experimental feature` during `node:sqlite` tests (`BUG-P2-007`).

---

## 5. Setup Steps Needed Before Prompt 2 Android E2E Can Run

1. Install Maestro CLI (`https://docs.maestro.dev/`).
2. Provide either an authorized synthetic Android test phone (USB debugging) **OR** a host with `>= 8 GB` free RAM / adjust AVD `hw.ramSize` to `4096 MB`.
3. Provide local/staging backend URL (NOT live `onrender.com`) + synthetic OTP test identities in environment variables.
4. Execute `automation/maestro/run-maestro-readonly.ps1`.
