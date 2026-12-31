# DFarm Customer Mobile App — Cleanup & Test Data Status (Prompt 3)

| Environment / Artifact | Synthetic Records Created | Cleanup Action | Final Status |
|---|---|---|---|
| **Live Production (`dfarm-backend.onrender.com`)** | **0** (strictly read-only GET probes + unauth POSTs rejected `429`) | None needed | **100% CLEAN** |
| **Live Database / Supabase** | **0** | None needed | **100% CLEAN** |
| **Backend `pg-mem` In-Memory Test Harness** | Ephemeral UUID tenants/users per suite | Automatically destroyed when Node process exits | **100% CLEAN** |
| **Local Scratch SQLite (`evidence/prompt3/scratch/qa-p3-synth.sqlite`)** | 12 `CLIENT_NOTE`, 1 `FARMER_DRAFT_NOTE`, 1 `MILK_COLLECTION` conflict (`90,112 B`) | Retained inside untracked `evidence/prompt3/scratch/` as reproducible audit evidence (zero app/device DB touched!) | **ISOLATED & SAFE** |
| **Android Device / Owner App Data** | **0** (never connected / never touched) | None needed | **100% CLEAN** |
| **Real Devices / Biometrics / Payments / OTPs** | **0** | None needed | **100% CLEAN** |
