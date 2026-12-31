# DFarm Customer Mobile App — Dependency & Supply-Chain Security Report (Prompt 4)

> **Source**: Read-only `npm audit --json` across the DFarm monorepo lockfile (`evidence/prompt4/npm-audit-raw.json`; **zero lockfile edits**) + `apps/dfarm-customer-app/package.json` inspection (`34` direct deps, `6` dev deps, **`0` floating `*`/`latest` ranges**).

## 1. Vulnerability Rollup (`npm audit`)

| Severity | Count |
|---|---:|
| **`CRITICAL`** | **1** |
| **`HIGH`** | **6** |
| **`MODERATE`** | **32** |
| **`LOW`** | **0** |
| **`INFO`** | **0** |
| **TOTAL AFFECTED PACKAGES** | **39** |

## 2. Critical & High Advisories Detail

| Package | Advisory Severity | Direct in Customer App? | Advisory Summary | Classification | Finding ID |
|---|---|---|---|---|---|
| **`zod`** (`^3.24.2`) | **`HIGH`** | **YES (`direct: true`)** | Memory exhaustion while validating oversized constrained collections | Confirmed vulnerable dependency (mitigated partly by `1mb` backend JSON default; upgrade in Prompt 5!) | **`SEC-022`** |
| **`cross-spawn`** | **`CRITICAL`** | No (transitive build/dev tool) | Command / argument injection on Windows when spawning batch files | Confirmed vulnerable dev/build transitive dependency (**not bundled in Android JS runtime!**) | **`SEC-023`** |
| **`ws`** | **`HIGH`** | No (transitive) | Memory exhaustion DoS via retained backing buffers | Potentially vulnerable transitive dependency (dev/backend tooling) | **`SEC-023`** |
| **`node-forge`** | **`HIGH`** | No (transitive) | RSA multi-prime key / certificate signature encoding flaw | Transitive dependency (requires tree inspection) | **`SEC-023`** |
| **`js-yaml`** | **`HIGH`** | No (transitive) | Uncontrolled resource consumption | Transitive build/config dependency | **`SEC-023`** |
| **`domutils`** & **`css-select`** | **`HIGH`** | No (transitive) | Quadratic CPU DoS on deeply nested documents | Transitive web/lint/test dependency | **`SEC-023`** |

*(Plus **32 `MODERATE`** advisories captured inside `evidence/prompt4/npm-audit-raw.json` — zero lockfile changes performed in Prompt 4.)*

## 3. Additional Supply-Chain Observations
- `onnxruntime-web` (`^1.31.1`) is listed in `dependencies` yet shimmed out by Metro `ort-shim.ts` (zero `.onnx` files in APK) — candidate for removal/dev-only scoping in Prompt 5.
- `expo-sqlite` (`~58.0.17`) verified compiled with SQLCipher in `app-release.apk` & `app-debug.apk`.
- Native Android library vulnerability scan (e.g., OWASP Dependency-Check on Gradle cache) was not installed/run (`Requires native build verification`).
