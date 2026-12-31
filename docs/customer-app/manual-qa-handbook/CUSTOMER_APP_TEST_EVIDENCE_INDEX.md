# DFarm Customer Mobile App — Test Evidence Index (Prompts 1–3)

All sanitized evidence stored under `docs/customer-app/manual-qa-handbook/` (zero secrets, OTPs, JWTs, real PII, or biometrics).

| Evidence Ref | Type | Path | Key Fact Proved |
|---|---|---|---|
| `EV-P2-01` | TypeScript Log | `evidence/prompt2/tsc-typecheck.log` (stdout empty = EXIT 0) | `npx tsc --noEmit` → `EXIT 0` (0 errors) |
| `EV-P2-02` | Jest JSON | `evidence/prompt2/jest-results.json` (131,190 B) | 41 suites: **37 PASS (180/180 assertions)**, **4 FAIL** (`BUG-P2-001`) |
| `EV-P2-03` | Jest Log | `evidence/prompt2/jest-run.log` (47,640 B) | Exact `expo-image-picker` SyntaxError trace + Node 22 SQLite warning |
| `EV-P2-04` | Live HTTP JSON | `evidence/prompt2/live-api-readonly-observations.json` (5,486 B) | 19 initial probes: 3×`HTTP 0` cold timeouts, 4×`200`, 12×`401 UNAUTHORIZED` |
| `EV-P2-05` | Maestro Pack | `automation/maestro/{config.yaml,flows/*.yaml,synthetic-fixtures.json,run-maestro-readonly.ps1}` | 5 ready-to-run read-only E2E flows (not executed — `BUG-P2-005`) |
| `EV-P3-01` | SQLite/Sync Harness | `evidence/prompt3/p3-sqlite-sync-gorilla.test.ts` + `jest-p3.config.cjs` | Reproducible isolated disk SQLite + Sync + Policy + Conflict + Gorilla suite |
| `EV-P3-02` | Harness JSON & Log | `evidence/prompt3/p3-harness-results.json` + `p3-harness-run.log` | **18/18 PASS (`P3_HARNESS_EXIT: 0`)** |
| `EV-P3-03` | Scratch SQLite DB | `evidence/prompt3/scratch/qa-p3-synth.sqlite` (90,112 B) | Physical synthetic `.sqlite` file proving schema, rollback, FK/CHECK, persistence |
| `EV-P3-04` | Live Gorilla JSON | `evidence/prompt3/p3-live-api-boundary-probes.json` | 12 rapid boundary probes → **12× `HTTP 429`** proving live rate limiter |
| `EV-P3-05` | Backend `pg-mem` Logs | `evidence/prompt3/be-*.out.log` + `backend-pgmem-summary.log` | Express + `pg-mem` backend integration results |
| `EV-P3-06` | Binary APK Inspection | Tool output (`ZipFile` on `app-release.apk` & `app-debug.apk`) | `libexpo-sqlite.so` statically links SQLCipher (`SQLCipher=159/171`, `libcrypto.so` ×4 ABIs); `0` `.onnx` files bundled |
| `EV-P3-07` | Android `aapt` Dump | Tool output (`aapt dump badging/permissions`) | `com.dfarm.customer` v1.0.0 (`min 24`, `target 36`); `USE_BIOMETRIC`/`USE_FINGERPRINT` unused; `POST_NOTIFICATIONS` missing |
