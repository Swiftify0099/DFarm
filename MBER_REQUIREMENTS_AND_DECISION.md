# MBER Requirements & Stakeholder Decision Record (D5.2)

- **Status:** `BLOCKED_REQUIREMENT`
- **Last Verified Date:** 2026-12-19
- **Repository:** `Swiftify0099/DFarm` (`feat/unified-dairy-operations-platform`)

## 1. Summary

The `MBER` acronym / feature referenced in earlier planning and audit notes (originally flagged in [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md)) has **no verified business definition, calculation rule, schema, API contract, or UI specification** anywhere in the repository.

Per strict DFarm engineering and accounting integrity rules, **no expansion, financial formula, tax rule, deduction rule, or database table has been guessed or invented for `MBER`.** All unrelated D5–D7 work (including AMCU software integration, hardware abstraction, offline operations, and schedulers) continues independently.

---

## 2. Repository-Wide Evidence Searched

A recursive case-insensitive word-boundary search (`\b(AMCU|MBER)\b`) was executed across:

- `docs/` (all architecture, audit, and implementation documentation)
- `supabase/migrations/` (`001` through `077`)
- `services/backend/src/` (controllers, services, domain entities, routes, schedulers)
- `packages/` (`@dfarm/shared-types`, `@dfarm/shared-validation`, `@dfarm/database`)
- `apps/dfarm-collection-app/src/`
- `apps/dfarm-customer-app/src/`
- `apps/dfarm-dairy-admin/src/`
- `apps/dfarm-super-admin/src/`
- Root `*.md` reports

### Findings

1. `MBER` does not appear in any SQL migration (`supabase/migrations/001`–`077`).
2. `MBER` does not appear in any backend TypeScript service, route, validator, or test file.
3. `MBER` does not appear in any Collection PWA, Customer/Kiosk app, Dairy Admin, or Super Admin UI component.
4. Existing report [DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md](file:///DFARM_PHASE_1B_DATABASE_AUDIT_AND_MIGRATION_DESIGN_REPORT.md#L151) explicitly records `MBER` as unresolved pending stakeholder clarification with zero schema assumptions made.

---

## 3. Exact Unresolved Business Decisions Required Before Implementation

To unblock `MBER` and move it from `BLOCKED_REQUIREMENT` to implementation, product/dairy domain stakeholders must specify:

1. **Exact Definition & Domain Meaning:** What does `MBER` expand to in the dairy workflow (e.g., an operational report, regulatory return, bonus/equalization rule, milk balancing register, equipment register, or third-party integration)?
2. **Authoritative Database Ownership:** Does `MBER` belong in the tenant operational DB (per-dairy) or central control plane DB (super-admin)?
3. **Exact Formulas & Precision:** If financial or compositional, what are the exact integer/decimal arithmetic rules, rounding mode (half-up / floor), units (`KG` vs `LITERS`), and ledger credit/debit impact?
4. **Role & Authorization Boundaries:** Which roles (`PRIMARY_DAIRY_ADMIN`, `CENTER_MANAGER`, `COLLECTION_OPERATOR`, `ACCOUNTANT`, `SUPER_ADMIN`) may view, create, approve, or export `MBER` records?
5. **Audit & Reversal Policy:** Should `MBER` entries be immutable/reversible via ledger adjustment entries, and what EN/MR/KN localization labels are approved?

---

## 4. Independent Infrastructure Already Prepared (Zero Guessed Rules)

While `MBER` remains `BLOCKED_REQUIREMENT`:

- Strict tenant database routing (`tenantDbManager.getStrictTenantDb(organizationId)`) and RLS isolation are active for any future tenant table.
- Financial BigInt paise / exact decimal arithmetic patterns, audit logging (`audit_logs`), and EN/MR/KN i18n bundles are established.
- Helpdesk & Dairy Admin extensible reporting modules can host `MBER` safely once stakeholders ratify the specification above.
