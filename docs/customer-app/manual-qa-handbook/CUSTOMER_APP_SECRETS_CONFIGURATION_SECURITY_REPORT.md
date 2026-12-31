# DFarm Customer Mobile App — Secrets & Configuration Security Report (Prompt 4)

> Zero secret values were read or printed anywhere in this audit.

| Check | Result | Evidence |
|---|---|---|
| Hardcoded secrets in `apps/dfarm-customer-app/src/` (`AKIA`, `AIza`, `PRIVATE KEY`, JWT `eyJ...`, `ghp_`, `sk-`) | **`0` hits** | Prompt 4 static scan |
| Git-tracked `.env`, `.keystore`, `.jks`, `.p12`, `.pem`, `google-services.json` | **`0` real secrets tracked** (only 5 `.env.example` templates) | `git ls-files` |
| `apps/dfarm-customer-app/.env` keys | Only `EXPO_PUBLIC_API_URL` & `EXPO_PUBLIC_API_BASE_URL` (live host); `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` absent | Safe key-name scan |
| Release signing keystore guard | `validateReleaseSigning` blocks `debug.keystore` / `androiddebugkey` | `android/app/build.gradle:226-259` |
| `EX_DEV_CLIENT_NETWORK_INSPECTOR=true` in `gradle.properties:68` | Flag enabled globally — verify stripped from release APK | **`LOW` (`SEC-015`)** |
| Hardcoded test credentials / OTPs | Zero found in `apps/dfarm-customer-app/src/` (only synthetic placeholders in untracked QA Maestro fixtures) | Static scan |
