# DFarm Customer Mobile App — QA Data Cleanup Report (Prompt 5)

> **Date**: `2026-12-31` | **Mode**: Strictly isolated synthetic testing — **zero real business records modified, zero live writes, zero real biometrics enrolled, zero real devices revoked.**

| Record / Artifact ID | Entity Type | Environment | Origin | Still Needed? | Cleanup Status | Evidence |
|---|---|---|---|---|---|---|
| `pg-mem` tenant `P5BD` (`prompt5-account-deletion-buyer-device.test.mjs`) | In-memory Dairy, Farmer, Buyer, Personal Device | Isolated `pg-mem` | Prompt 5 | No | **`AUTO-DESTROYED`** on process exit | `evidence/prompt5/be-prompt5-account-deletion-buyer-device.test.mjs.out.log` |
| All 14 other backend `pg-mem` test tenants | In-memory synthetic tenants/records | Isolated `pg-mem` | Pre-existing suites re-run in P5 | No | **`AUTO-DESTROYED`** on process exit | `evidence/prompt5/backend-pgmem-results.json` |
| `evidence/prompt3/scratch/qa-p3-synth.sqlite` (`90,112 B`) | Local synthetic SQLite fixture | Untracked QA scratch folder | Prompt 3 | Yes (historical QA evidence) | **`RETAINED` (safe untracked evidence)** | `docs/customer-app/manual-qa-handbook/evidence/prompt3/scratch/` |
| Live Render API records (`https://dfarm-backend.onrender.com`) | None created | Live (read-only probes in P2–P4) | P2–P4 read-only HTTP checks | N/A | **`NONE CREATED`** (`0` live writes across P1–P5) | `evidence/prompt2/`, `evidence/prompt3/` |
| Real customer / farmer / buyer / dairy DB records | None touched | Production / Dev DB | N/A | N/A | **`UNTOUCHED`** | Git & test logs |
| Real biometric face templates / owner mobile devices | None enrolled / revoked | N/A | N/A | N/A | **`UNTOUCHED`** | Policy & test logs |

**Cleanup Verification**: No real user data, no production database records, and no historical QA evidence were deleted.
