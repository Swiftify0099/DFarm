# DFarm Customer Mobile App — End-to-End Workflow Report (Prompt 3)

| Workflow | Layers Actually Verified | Missing Layer | Verdict |
|---|---|---|---|
| **A. Registration → Account → Dairy → Dashboard** | Backend `pg-mem` (`unified-auth` 7/7), live `/dairies/nearby` `200`, Jest `phase4-2-1-1` (2/2) | Android camera/OTP/UI (`BLOCKED`), `BUG-P2-014` re-apply bug, `BUG-P2-027` readiness `401` | **`PARTIALLY VERIFIED`** |
| **B. Farmer → Collection History → Bill → Ledger Display** | Jest `member-home-collection` (8/8), `cross-app-collection-rate` (8/8), `normalizers` (3/3), `mobile-category-parity` (20/20) | Android UI (`BLOCKED`), live Farmer token (`BLOCKED`) | **`PARTIALLY VERIFIED`** |
| **C. Offline Collection → SQLite → Outbox → API → Server → UI** | Local `node:sqlite` (`18/18` P3 harness PASS) + backend `pg-mem` (`phase5` 5/5 + `offline-sync` 4/4) | **UI unwired + allowlist lock (`BUG-P2-017`)**; Android `expo-sqlite` runtime (`BLOCKED`) | **`PARTIALLY VERIFIED` (engine only — NOT active in UI!)** |
| **D. Buyer → Fresh Milk → Cart → Order → Dairy Assoc → History** | Backend `pg-mem` (`milk-buyer` 6/6, `prompt2` 4/4, `prompt3` 3/3, `prompt4` 3/3) + Jest (`prompt4` 3/3, `prompt5` 2/2, `buyer-ui-rules` 5/5) | Android UI (`BLOCKED`), Web-only cart (`BUG-P2-019`), `ONLINE` `503`, EN-only (`BUG-P2-018`) | **`PARTIALLY VERIFIED`** |
| **E. Farmer Profile Update → Backend → Refreshed UI** | Backend `PUT /customers/:id/bank-details` exists | **`useProfile.ts:73` dead hook — NO UI form!** | **`NOT IMPLEMENTED` (UI)** |
| **F. Cached Data → Offline View → Reconnect → Refresh** | `ConnectivityMonitor` + `SyncCoordinator` tested (`node:sqlite`) | No `NetInfo` (`BUG-P2-028`), no persistent SQLite read cache wired, Android `BLOCKED` | **`PARTIALLY VERIFIED`** |
| **G. Payment Workflow → Server Confirmation → History** | Staff online-only payment UI & backend routes inspected | Buyer `ONLINE` `503`; Staff `BillingPaymentsModuleView` Rules-of-Hooks bug (`BUG-P2-008`) | **`FAILED` / `NOT IMPLEMENTED`** |
