# DFarm Phase 22 — Automated Test & Build Report

**Database Engine Used:** Offline isolated `pg-mem` (zero writes to `.env` live Supabase DB).  
**Real PostgreSQL 17:** **BLOCKED** (not installed; Docker daemon stopped).  
**Live Browser / Android Device:** **NOT VERIFIED**.

## Builds & Typechecks (`task-585`, `task-635`)

| Workspace | Command | Result |
|---|---|---|
| `@dfarm/shared-validation` | `npm --workspace @dfarm/shared-validation run build` | **PASS** (exit 0) |
| `@dfarm/backend` | `npm --workspace @dfarm/backend run build` | **PASS** (exit 0, re-verified post-fix in `task-635`) |
| `apps/dfarm-dairy-admin` | `npm --workspace apps/dfarm-dairy-admin run build` (`tsc -b && vite build`) | **PASS** (`2.49s`, exit 0) |
| `apps/dfarm-customer-app` | `npx tsc --noEmit` | **PASS** (exit 0) |

## Executed Test Suites — Exact Results

### 1. Backend Node Test Runner (`task-597` + `task-635`)
- Commands:
  - `node --test services/backend/tests/phase22-operations-audit.test.mjs services/backend/tests/retail-bulk-068-sales-dispatch.test.mjs services/backend/tests/d3-inventory-and-pnl-reconciliation.test.mjs services/backend/tests/five-farmer-one-day-reconciliation.test.mjs` (`task-597`)
  - `node --test services/backend/tests/phase22-operations-audit.test.mjs` (`task-635`, post-fix)

| Suite | Passed | Failed | Notes |
|---|---|---|---|
| `phase22-operations-audit.test.mjs` | **5** | 0 | Initial run caught 2 test-fixture schema omissions (`users.center_id`, `measurement_unit`) + 1 **real bug** in `dashboard.routes.ts` (`monthly_bills.status` -> `bill_status`); fixed & passed `5/5` in `task-635`. |
| `d3-inventory-and-pnl-reconciliation.test.mjs` | **3** | 0 | Tank/batch, transfers, quality hold, wastage, P&L reconciliation. |
| `five-farmer-one-day-reconciliation.test.mjs` | **9** | 0 | 4 golden tests + 5 focused edge cases (`₹0.00` diff on all 5 synthetic farmers — protected financial engine untouched!). |
| `retail-bulk-068-sales-dispatch.test.mjs` | **5** | 0 | Walk-in/credit/mixed retail, bulk buyers, dispatch state machine, cross-tenant/center isolation. |
| **Backend Subtotal** | **22** | **0** | All on isolated `pg-mem` |

### 2. Dairy Admin Web Vitest (`task-598`)
- Command: `npx vitest run src/test/d3-tank-inventory-and-pnl.test.tsx src/test/dashboard-and-feed-accounting.test.tsx src/test/buyer-management.test.tsx src/test/buyer-menu-and-permissions.test.tsx`

| Suite | Passed | Failed |
|---|---|---|
| `buyer-management.test.tsx` | **1** | 0 |
| `d3-tank-inventory-and-pnl.test.tsx` | **1** | 0 |
| `buyer-menu-and-permissions.test.tsx` | **9** | 0 |
| `dashboard-and-feed-accounting.test.tsx` | **2** | 0 |
| **Dairy Admin Subtotal** | **13** | **0** |

### 3. Customer App Mobile Jest (`task-599`)
- Command: `npx jest src/test/phase22-optional-face-and-dashboard.test.tsx src/test/member-home-collection-redesign.test.tsx src/test/phase4-2-1-1-registration-identity.test.tsx src/test/phase4-6-localization-parity.test.ts`

| Suite | Passed | Failed |
|---|---|---|
| `phase4-2-1-1-registration-identity.test.tsx` | PASS | 0 |
| `phase22-optional-face-and-dashboard.test.tsx` | PASS | 0 |
| `member-home-collection-redesign.test.tsx` | PASS | 0 |
| `phase4-6-localization-parity.test.ts` | PASS | 0 |
| **Customer App Subtotal** | **19** | **0** |

## Combined Phase 22 Executed Total
- **Tests Passed:** **54**
- **Tests Failed:** **0**
- **Tests Blocked / Not Run in Phase 22:** Real PG17 concurrency/RLS suite (`BLOCKED`), live browser Playwright E2E (`NOT RUN` — no isolated staging server), Android device E2E (`NOT RUN` — `adb devices` empty), full remaining Vitest/Jest suites outside the targeted Phase 22 set (`NOT RUN` in Phase 22; Phase 21 financial regression `78/78` previously passed on `pg-mem`).
