# DFarm Customer Mobile App — Static Security Analysis Report (Prompt 4)

Read-only static analysis executed across all non-test files in `apps/dfarm-customer-app/src/`, `app.config.ts`, `android/gradle.properties`, `android/app/build.gradle`, `android/app/proguard-rules.pro`, and targeted backend services.

| Scan Category | Hits | Finding / Disposition |
|---|---:|---|
| Hardcoded secrets (`AKIA`, `AIza`, `PRIVATE KEY`, JWT, `ghp_`, `sk-`) | **0** | Clean |
| Dangerous JS APIs (`eval`, `new Function`, `dangerouslySetInnerHTML`, `WebView`, `AsyncStorage`, `Clipboard`, `rejectUnauthorized`, `Linking.openURL`) | **0** | Clean |
| `console.*` with sensitive keywords (`token`, `otp`, `password`, `phone`, `jwt`, `secret`, `embedding`) | **0** (8 total benign calls) | Clean |
| Raw `fetch()` bypassing `apiClient` | **3** (`LegalPrivacyDeletionViews.tsx:150,169,205`) | **`SEC-012` (`MEDIUM`)** |
| `Math.random()` in ID/key helpers | **5** functional + 1 jitter (`checkout.tsx:38`, `queryLifecycle.ts:132`, `faceEnrollmentService.ts:140,151`, `api-client.ts:194`, `operations.service.ts:130`) | **`SEC-004` (`MEDIUM`)** |
| Direct `localStorage` / `sessionStorage` | `buyerCartStore.ts:88,99` + `secure-storage.ts` (encrypted sessionStorage + locale) | **`SEC-016` (`LOW`)**, **`SEC-020` (`INFO`)** |
| SQL template interpolation | 1 internal `sqlite_master` query (`nativeSqlcipherMigration.ts:146`) | **`SEC-014` (`LOW`)** |
| `EX_DEV_CLIENT_NETWORK_INSPECTOR=true` | 1 (`gradle.properties:68`) | **`SEC-015` (`LOW`)** |
| Missing `onRequestClose` on `<Modal>` | 12 across 6 files | `BUG-P2-015` (UI/lifecycle) |
| React Rules-of-Hooks violations | 5 Staff modules | `BUG-P2-008..012` (stability) |
