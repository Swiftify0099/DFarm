# DFarm Customer Mobile App — QA Data Register (Prompt 3)

> **Policy**: Zero real customer, farmer, buyer, staff, dairy, payment, or biometric records were created or modified anywhere. All records below existed strictly inside **ephemeral `pg-mem`** memory OR the **local untracked scratch SQLite file** `evidence/prompt3/scratch/qa-p3-synth.sqlite`.

| Data ID | Environment | Record Type | Exact Synthetic ID / Key | Purpose | Cleanup Status |
|---|---|---|---|---|---|
| `QA-DATA-001` | Local SQLite scratch | Organization / Actor scopes | `qa-org-synth-001`, `qa-org-synth-002`, `qa-center-synth-001/002`, `qa-staff-synth-001`, `qa-farmer-synth-001` | Scope & cross-tenant isolation tests | Local scratch file only (no backend DB) |
| `QA-DATA-002` | Local SQLite scratch | 12 `CLIENT_NOTE` entities + outbox events | `qa-note-1..12` / `qa-idem-p3-1..12` | Batch 10/2, missing ACK, 409, 422, 403, dedup, crash recovery | Local scratch file only (`90,112 B`) |
| `QA-DATA-003` | Local SQLite scratch | 1 `FARMER_DRAFT_NOTE` | `qa-fn-1` / `qa-idem-farmer-1` | Actor isolation & `401 PAUSED_AUTH` | Local scratch file only |
| `QA-DATA-004` | Local SQLite scratch | 1 simulated sensitive `MILK_COLLECTION` conflict | `qa-evt-sens` / `qa-conf-sens` (`qa-idem-sens`) | Anti-LWW `FORBIDDEN_AUTO_LWW_OVERRIDE` proof | Local scratch file only |
| `QA-DATA-005` | Backend `pg-mem` (ephemeral RAM) | Isolated dairy tenants & synthetic users | Auto-generated UUIDs inside `test-harness.mjs` | Backend integration suites | **Auto-destroyed on process exit** |
| `QA-DATA-006` | Live `dfarm-backend.onrender.com` | **NONE** (read-only probes only) | `N/A` (0 records created!) | Rate-limit / health / 401 checks | Clean — zero live writes |
