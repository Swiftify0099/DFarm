# DFarm Customer Mobile App — Security Evidence Index (Prompt 4)

| Ref | Artifact | Path | What It Proves |
|---|---|---|---|
| `SEV-01` | Release APK Manifest XML tree | `evidence/prompt4/release-apk-manifest-xmltree.txt` | `debuggable=false`, `cleartext=false`, `allowBackup=true`, 2 exported components |
| `SEV-02` | `d1-tenant-isolation` log | `evidence/prompt4/sec-d1-tenant-isolation-regression.test.mjs.out.log` | `3/3 PASS` (`pg-mem`) |
| `SEV-03` | `phase4-5-security-remediation` log | `evidence/prompt4/sec-phase4-5-security-remediation.test.mjs.out.log` | `9/9 PASS` (`pg-mem`) |
| `SEV-04` | `global-401-auth-regression` log | `evidence/prompt4/sec-global-401-auth-regression.test.mjs.out.log` | `7/7 PASS` (`pg-mem`) |
| `SEV-05` | `phase4-4-2-center-isolation` log | `evidence/prompt4/sec-phase4-4-2-center-isolation.test.mjs.out.log` | `8/8 PASS` (`pg-mem`) |
| `SEV-06` | `phase8-reports-exports-security` log | `evidence/prompt4/sec-phase8-root.log` | `4/4 PASS` (`pg-mem`, run from repo root) |
| `SEV-07` | `npm audit` raw JSON | `evidence/prompt4/npm-audit-raw.json` (if completed) | Dependency vulnerability snapshot |
| `SEV-08` | Prompt 2 & 3 Evidence | `evidence/prompt2/*`, `evidence/prompt3/*` | Live `401`/`429`, APK SQLCipher binary proof, `18/18` SQLite harness |
