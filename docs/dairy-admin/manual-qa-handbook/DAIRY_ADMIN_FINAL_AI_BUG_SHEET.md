# DFarm Dairy Admin — Final Consolidated AI Bug Sheet (All 32 Entries)

**Repository:** `Swiftify0099/DFarm` | **Branch:** `fix/category-aware-milk-measurement-parity` | **Base Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f` *(uncommitted local Prompt 5 bug-fix diffs only; NO commit/push/deploy performed)*  
**Scope:** **DFarm Dairy Admin Only** (`apps/dfarm-dairy-admin`; Embedded Farmer Portal `MOD-32` boundary separately noted; Super Admin-only screens excluded)  
**Safety Statement:** Live remote Supabase (`fecxjzwookyirqbptsqg.supabase.co`) & Render (`dfarm-backend.onrender.com`) were **NOT** written to or attacked. All verification ran strictly on **isolated local `pg-mem` + Express**, **Playwright Fail-Closed Mock Sandbox (`http://localhost:5174`)**, **Vitest**, **`tsc`**, **`oxlint`**, and **Vite production build**.

---
**Total:** `32` | **FIXED AND VERIFIED:** **16** | **FIXED – REGRESSION PENDING:** **1** | **OPEN – CONFIRMED:** **10** | **OPEN – SUSPECTED:** **3** | **NOT IMPLEMENTED:** **1** | **VERIFICATION FAILED:** **1**

| Bug ID | Func ID | Severity | Final Status |
|---|---|---|---|
| `DA-BUG-001` | `DA-RFID-002..005` | **HIGH** | `FIXED AND VERIFIED` |
| `DA-BUG-002` | `DA-SHELL-001..010` | **HIGH** | `FIXED AND VERIFIED` |
| `DA-BUG-003` | `DA-AUDIT-001` | **HIGH** | `FIXED AND VERIFIED` |
| `DA-BUG-004` | `DA-FEED-001` | **HIGH** | `FIXED AND VERIFIED` |
| `DA-BUG-005` | `DA-DEV-003` | **CRITICAL** | `FIXED AND VERIFIED` |
| `DA-BUG-006` | `DA-PROFILE-008` | **MEDIUM** | `OPEN – CONFIRMED` |
| `DA-BUG-007` | `DA-FARMER-003` | **MEDIUM** | `FIXED AND VERIFIED` |
| `DA-BUG-008` | `DA-QUAL-001` | **MEDIUM** | `FIXED AND VERIFIED` |
| `DA-BUG-009` | `DA-LEGAL-002` | **MEDIUM** | `OPEN – CONFIRMED` |
| `DA-BUG-010` | `DA-SHELL-006` | **MEDIUM** | `FIXED AND VERIFIED` |
| `DA-BUG-011` | `DA-ORDER-005` | **MEDIUM** | `OPEN – CONFIRMED` |
| `DA-BUG-012` | `DA-STORE-001` | **MEDIUM** | `OPEN – CONFIRMED` |
| `DA-BUG-013` | `DA-AUTH-004` | **MEDIUM** | `FIXED – REGRESSION PENDING` |
| `DA-BUG-014` | `DA-LIVECOL-006` | **HIGH** | `FIXED AND VERIFIED` |
| `DA-BUG-015` | `DA-ORDER-003` | **HIGH** | `OPEN – CONFIRMED` |
| `DA-BUG-016` | `DA-ADV-001` | **MEDIUM** | `OPEN – SUSPECTED` |
| `DA-BUG-017` | `DA-SHELL-001` | **MEDIUM** | `OPEN – SUSPECTED` |
| `DA-BUG-018` | `DA-DASH-001` | **LOW** | `FIXED AND VERIFIED` |
| `DA-BUG-019` | `DA-SHELL-007` | **LOW** | `FIXED AND VERIFIED` |
| `DA-BUG-020` | `DA-LIVECOL-001` | **LOW** | `FIXED AND VERIFIED` |
| `DA-BUG-021` | `MOD-04..31` | **LOW** | `OPEN – CONFIRMED` |
| `DA-BUG-022` | `DA-SESSION-004` | **LOW** | `NOT IMPLEMENTED` |
| `DA-BUG-023` | `DA-BILL-002` | **MEDIUM** | `FIXED AND VERIFIED` |
| `DA-BUG-024` | `DA-AUDIT-001` | **LOW** | `FIXED AND VERIFIED` |
| `DA-BUG-025` | `DA-RATE-004` | **LOW** | `FIXED AND VERIFIED` |
| `DA-BUG-026` | `DA-HR-006` | **MEDIUM** | `OPEN – CONFIRMED` |
| `DA-BUG-027` | `DA-CASHBOOK-001` | **HIGH** | `OPEN – CONFIRMED` |
| `DA-BUG-028` | `DA-LIVECOL-003` | **LOW** | `FIX IMPLEMENTED – VERIFICATION FAILED` |
| `DA-BUG-029` | `DA-RATE-001` | **MEDIUM** | `OPEN – CONFIRMED` |
| `DA-BUG-030` | `DA-RATE-004` | **LOW** | `OPEN – CONFIRMED` |
| `DA-BUG-031` | `DA-FARMER-003` | **MEDIUM** | `FIXED AND VERIFIED` |
| `DA-BUG-032` | `DA-FARMER-001` | **MEDIUM** | `OPEN – SUSPECTED` |
