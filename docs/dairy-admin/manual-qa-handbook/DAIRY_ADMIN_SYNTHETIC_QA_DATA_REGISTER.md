# DFarm Dairy Admin — Synthetic QA Data Register

**दस्तऐवज क्रमांक:** Prompt 3 Report 10 of 11 (DFarm Dairy Admin Industrial QA — Functional, DB, Integration & Gorilla Testing)  
**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Testing Environment:** `LOCAL ISOLATED pg-mem + REAL EXPRESS APP` (all 84 active migrations, `NODE_ENV=test`, `REQUIRE_REAL_POSTGRES=0`) + `Playwright Fail-Closed Mock Sandbox` (`http://localhost:5174`, Chrome `159.0.8154.113`).  
**Live Remote Supabase/Render Safety Gate:** **STRICTLY `BLOCKED`** — `.env` points to `fecxjzwookyirqbptsqg.supabase.co` / `dfarm-backend.onrender.com` with NO `DFARM_QA_TARGET=live` or `DFARM_QA_ALLOW_LIVE_WRITES=true` override. **0 writes sent to remote Supabase/Render.**

---
> **ALL** synthetic records below were created strictly inside **ephemeral in-memory `pg-mem` databases** — **ZERO rows written to remote Supabase (`fecxjzwookyirqbptsqg.supabase.co`)**!

| # | Type | Record ID | Traceable Marker | DB Scope |
|---|---|---|---|---|
| 1 | `DAIRY` | `9a1fe394-d6ef-48b8-b55d-46159d75eb92` | `DFARM_QA_DAIRY_DFARM_QA_2026_P3_001_A` | `control+tenantA` |
| 2 | `DAIRY` | `bb3fb2f9-94a4-4fa2-9980-884f51a23d96` | `DFARM_QA_DAIRY_DFARM_QA_2026_P3_001_B` | `control+tenantB` |
| 3 | `CENTER` | `92abf571-c7fb-4af8-b438-8e7d978354e3` | `DFARM_QA_CENTER_DFARM_QA_2026_P3_001_A1` | `tenantA` |
| 4 | `CENTER` | `62a3a443-1c73-4d77-81c4-05e0aa0a05fe` | `DFARM_QA_CENTER_DFARM_QA_2026_P3_001_A2` | `tenantA` |
| 5 | `STAFF` | `e99ac19f-b8ac-479a-b0c5-834d3daffadd` | `DFARM_QA_STAFF_DFARM_QA_2026_P3_001_CM_EMPTY` | `control+tenantA` |
| 6 | `DEVICE` | `978b643a-f639-4118-a00f-3e28bd2ddc88` | `DFARM_QA_HARDWARE_DFARM_QA_2026_P3_001_A2` | `tenantA` |
| 7 | `FARMER` | `744c9157-de41-4008-bb3b-b22e05979ed5` | `DFARM_QA_FARMER_DFARM_QA_2026_P3_002_01` | `tenantA` |
| 8 | `RFID` | `QA3TAG78197` | `QA3TAG78197` | `tenantA` |
