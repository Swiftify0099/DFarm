# DFarm — Final Financial QA Sign-Off

- **Base Commit**: `990ed6d3667d35091d644cb1315a4432f0e63bb8`
- **Branch**: `fix/category-aware-milk-measurement-parity` (uncommitted working tree changes; no commit/push/deploy)
- **Migration Created**: `supabase/migrations/088_canonical_billing_and_advance_installments.sql` (`TENANT_OPERATIONAL`, additive, forward-only)
- **Overall Status**: **READY FOR STAGING POSTGRESQL 17 VALIDATION & MANUAL OWNER TRIAL** (NOT deployed to production; real PG17 & browser/mobile visual E2E remain pending)

## Verification Classification Matrix

| Area | Classification | Notes |
|---|---|---|
| Canonical accounting engine & integer-paise arithmetic | `SOURCE VERIFIED` + `TEST VERIFIED` | `pg-mem` offline harness; `0` paise variance |
| Five-farmer one-day golden reconciliation (`2027-01-01`) | `TEST VERIFIED` | 9/9 PASS; 4-way API/DB parity verified |
| Feed credit / repayment / return / cash / online / refund | `SOURCE VERIFIED` + `TEST VERIFIED` | `feed-accounting-lifecycle` 5/5 + 5-farmer suite |
| Advance `INSTALLMENT_SCHEDULE` + legacy compatibility | `SOURCE VERIFIED` + `TEST VERIFIED` | `advances-066` 6/6 + 5-farmer suite |
| Payment batch bill allocations, UTR dedup & reversal | `SOURCE VERIFIED` + `TEST VERIFIED` | Oldest-due-first, partial/failed/reversed/replay verified |
| Dairy timezone (`Asia/Kolkata`) & strict date bounds | `SOURCE VERIFIED` + `TEST VERIFIED` | IST midnight boundary + `400` missing-date checks |
| RBAC & cross-tenant / cross-center isolation | `SOURCE VERIFIED` + `TEST VERIFIED` | Checked across API & services |
| Dairy Admin & Customer App code/types/builds | `SOURCE VERIFIED` + Build/Typecheck PASS | `dfarm-customer-app` `tsc --noEmit` & `dfarm-dairy-admin` Vite build pass |
| Real PostgreSQL 17 locking, RLS, migration `088` apply | **NOT VERIFIED (`BLOCKED`)** | `psql`/`postgres` not installed; `DATABASE_URL` unset |
| Live browser / React Native device E2E visual check | **NOT VERIFIED** | Requires running backend + staging DB + client apps |

## Remaining Risks Before Production Rollout

1. **Apply & validate migration `088` on real PostgreSQL 17 staging** (verify `CHECK` constraints, triggers, RLS policies, `FOR UPDATE` locking under real concurrent connections, and `customer_advance_installments` index plans).
2. **Existing tests with hardcoded `2026-12-31` upper date** (`d3-inventory-and-pnl-reconciliation.test.mjs`, `shift-automation-ledger-feed.test.mjs`, `unified-dairy-operations.test.mjs`) fail strictly when wall clock is `2027-01-01` because `NOW()` rows fall on `2027-01-01` (> `2026-12-31`). Update those pre-existing test fixtures separately to compute dynamic dates.
3. **Batch reconciliation & Union Bank host-to-host** should be smoke-tested against Union Bank staging response files before live payouts.
4. **Live dairy transition**: All existing advances default safely to `LEGACY_FULL_PRINCIPAL_DEBIT`. Dairy owners must explicitly select `INSTALLMENT_SCHEDULE` / `INSTALLMENTS` for new installment-recovered advances and verify `first_due_date` before disbursement.
5. **Customer App & Dairy Admin manual UI check**: Visually verify Hindi/Marathi/English formatting for negative `Due to Dairy`, feed credit rows, and advance installment rows on device/browser.
