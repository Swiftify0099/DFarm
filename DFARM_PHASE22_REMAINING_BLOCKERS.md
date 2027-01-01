# DFarm Phase 22 — Remaining Blockers & Follow-Up Backlog

## Hard Blockers (Prevent Production Sign-Off)
1. **Real PostgreSQL 17 Staging Verification (`BLOCKED`):**
   - `psql`, `postgres`, and `supabase` CLIs unavailable locally; Docker daemon stopped; `.env` points to live Supabase (`fecxjzwookyirqbptsqg.supabase.co`), which is strictly off-limits.
   - Required before production: Migration `088` application & idempotency, real `FORCE ROW LEVEL SECURITY`, `SELECT ... FOR UPDATE` concurrent dispatch/settlement/bill/payout/advance locking, `ANY($1::uuid[])` queries in `MilkInventoryService.ts`.
2. **Live Dairy Admin Browser QA (`NOT VERIFIED`):**
   - No isolated staging backend/credentials available in this environment to run interactive Chrome/Playwright QA across `/dashboard`, `/milk-sales`, `/billing`, `/payments`, `/reports`, responsive mobile layout, and PDF/XLSX download/print.
3. **Live Customer App Android Device QA (`NOT VERIFIED`):**
   - `adb devices` empty. Physical device testing required for camera permission denied, optional face Skip + restart, later face enrollment in Profile, pull-to-refresh, offline/online recovery, real HTTP latency percentiles (p50/p95), and EN/MR/KN visual clipping.

## Non-Blocking Operational Follow-Ups (`PARTIAL`)
1. **Dead Duplicate Code:** Remove unmounted `services/backend/src/modules/dashboard/*` in a dedicated cleanup PR (do not mount it).
2. **Dairy Admin Web I18N (`MilkSalesAndDispatch.tsx`, `MilkTankInventoryTab.tsx`, new `Dashboard.tsx` summary labels):** Migrate English literals to `I18nContext` (`en`/`mr`/`kn`).
3. **UI Action Completeness in `MilkSalesAndDispatch.tsx`:** Add inline UI modals for Bulk Buyer Edit, Contract Rate Agreements, Bulk Buyer Ledger statement, `Issue Draft` dispatch, `Reverse Settlement`, `Record Retail Payment` (for partial credit sales), `Cancel Retail Sale`, `sealNumber`/`driverPhone`, and custom reason modal for `MilkTankInventoryTab` movement reversal.
4. **Minor Backend Gaps:**
   - Re-check `sourceTankId`/`stockBypassReason` inside `issueBulkDispatch` when issuing a previously saved `DRAFT` dispatch.
   - Add dedicated `/reports/milk-inventory` export endpoint in `reports.routes.ts`.
   - Replace remaining UTC date defaults in `reports.routes.ts` `/collection-trends` (when query params omitted) and `FeedInventory.tsx` `purDate`.
   - Add explicit `idempotency_key` column to `bulk_milk_buyers` in a future forward-only migration if exact client-key replay is required (currently deduplicated by org+code & org+name+type+phone).
