# DFarm Customer Mobile App — Face Recognition & Biometric Security Report (Prompt 4)

| Security Control | Actual Implementation | Status | Finding ID |
|---|---|---|---|
| On-device model exposure | **`0` `.onnx` files** bundled in `app-release.apk` / `app-debug.apk` (Metro shims `ort-shim.ts`); server-side YuNet + SFace inference | **`STATICALLY VERIFIED`** | — |
| Biometric offline persistence | Prohibited Tier 5 client (`BIOMETRIC_DATA`) & server (`BIOMETRIC_OFFLINE_SYNC_PROHIBITED`) | **`SECURITY TEST VERIFIED`** (`P3-POL-002`) | — |
| At-rest encryption | AES-256-GCM (12B IV, 16B tag, AAD `DFARM:CUST=${id}:MODEL=${ver}`) | `SOURCE VERIFIED` | — |
| `MILK_BUYER` biometric block | Rejects `MILK_BUYER` with `403 BIOMETRIC_FORBIDDEN` (`customers.routes.ts`, `biometric.routes.ts`, `identification.routes.ts`) | **`SECURITY TEST VERIFIED`** (`be-milk-buyer` 6/6) | — |
| **Cross-customer / reinstall duplicate face prevention** | **NOT implemented** in `BiometricService`, `BiometricRepository`, or `UpdateCustomerBiometricsUseCase` | **`FAIL` (`SEC-003`, `HIGH`)** | **`SEC-003`** |
| **Max 3 templates policy** | DB: 1 active per `(customer_id, model_version_id)`. Code: silently **supersedes** oldest active (>3) — does NOT reject | **`PARTIAL` (`SEC-003`)** | **`SEC-003`** |
| **Biometric encryptor dim mismatch** | `Aes256GcmBiometricEncryptor.ts` (128-D) vs `src/biometric/encryption.ts` (512-D) | **`FAIL` (`SEC-017`, `LOW`)** | **`SEC-017`** |
| **In-memory idempotency store** | `biometricUpdateIdempotencyStore` (15m TTL, max 1000) lost on restart | **`FAIL` (`SEC-005`, `MEDIUM`)** | **`SEC-005`** |
| **Predictable idempotency key** | `faceEnrollmentService.ts:140` uses `Math.random()` | **`FAIL` (`SEC-004`, `MEDIUM`)** | **`SEC-004`** |
| **Unauth `/identity/face/readiness` `401`** | Live probe returned `401`; fallback ignores `401` | **`SUSPECTED` (`SEC-011`)** | **`SEC-011`** |
| **Biometric log leakage** | `0` `console.*` matches for `embedding`/`biometric` in non-test `src/` | `STATICALLY VERIFIED` | — |
| **Real face enrollment test** | Prohibited by safety policy (zero real biometrics collected) | **`NOT APPLICABLE` (safety)** | — |
