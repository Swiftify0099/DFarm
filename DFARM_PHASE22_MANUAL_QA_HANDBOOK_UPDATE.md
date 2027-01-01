# DFarm Phase 22 — Manual QA Handbook Update Log

Existing QA handbook directories were updated **in place** without creating duplicate folders:

1. **Dairy Admin Manual Tester Handbook:**
   - Updated file: `docs/dairy-admin/manual-qa-handbook/DAIRY_ADMIN_COMPLETE_MANUAL_TESTER_HANDBOOK.md`
   - Added **Chapter 24: Phase 22 Operational Modules Addendum** covering:
     - Read-only / preview checks (Dashboard daily ops & `DATA UNAVAILABLE`, center-scope `403`, Bulk vs Consumer Buyers distinction, timezone dates in Reports).
     - Mutating / irreversible checks clearly tagged **`[MUTATING]`**: bulk buyer dedup, deactivate/reactivate & dispatch block, tanker dispatch tank/bypass guard, cancel stock restoration, plant acceptance `dispatched = accepted + rejected + shortage` conservation, tank receipt double-allocation block, batch-aware transfer & wastage, retail invoice vs paid vs due & refund mode selection, responsive layout & RBAC.

2. **Customer App Manual Tester Handbook:**
   - Updated file: `docs/customer-app/manual-qa-handbook/CUSTOMER_APP_COMPLETE_MANUAL_TESTER_HANDBOOK.md`
   - Added **Chapter 21: Phase 22 Operational QA Addendum** covering:
     - New registration with **`Skip for Now`** (`[MUTATING]`) vs **`Enroll Face`** with camera deny/retry (`[MUTATING]`) vs later enrollment from Profile.
     - Simplified Home dashboard verification (no `Test Face`, no `Face Sensor` shortcut, no duplicate enrollment banner; `Latest Bill Status` present; explicit error/retry instead of `₹0.00`).
     - Collection / Bills / Ledger parity, tab-switch buffering check, bills loading/error/retry, account/dairy switch cache isolation.
     - EN / MR / KN localization verification for all new Phase 22 labels.
