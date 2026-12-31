# DFarm Customer Mobile App — Dairy & Multi-Tenant Isolation Security Report (Prompt 4)

## Executed Cross-Tenant & Cross-Center Isolation Evidence

| Control / Test | Suite / Evidence | Result | Verified Behavior |
|---|---|---|---|
| Cross-tenant regression (`DAIRY-A` vs `DAIRY-B`) | `d1-tenant-isolation-regression.test.mjs` (**3/3 `pg-mem` PASS**) | **`SECURITY TEST VERIFIED`** | Tenant A cannot read/modify Tenant B records |
| Cross-center isolation (`CTR-A` vs `CTR-B`) | `phase4-4-2-center-isolation.test.mjs` (**8/8 `pg-mem` PASS**) | **`SECURITY TEST VERIFIED`** | Center-scoped staff blocked from other centers & org-wide data |
| Cross-tenant outbox spoofing (`Actor A→B`, `Center A→B`) | `phase5-offline-outbox-idempotency.test.mjs` (**5/5 `pg-mem` PASS**) | **`SECURITY TEST VERIFIED`** | Server rejects spoofed `organizationId`/`centerId`/`actorId` |
| Local SQLite org/actor partition | `P3-SYNC-002` & `P3-SYNC-007` (`node:sqlite`) | **`DATABASE VERIFIED`** (local) | `OrganizationId mismatch` rejected; `STAFF` vs `CUSTOMER` strictly separated |
| Tenant DB RLS (`072` & operational tables) | `supabase/migrations/072_*.sql` | `SOURCE VERIFIED` | `current_app_org_id()` RLS + `service_role` bypass; control-plane `069/081/084/085/086` enforce `service_role`-only RLS |
| Cross-plane identity check (`AccountAuthorityService`) | `verifyCustomer()` / `verifyBuyer()` | `SOURCE VERIFIED` | Checks control-plane membership AND tenant `organization_id`/`global_customer_id`/`is_deleted` |
| `hasOwnShop` tenant immutability | `dairies.routes.ts:1309-1320` | `SOURCE VERIFIED` + `be-prompt2` (4/4 `pg-mem`) | Dairy Admin blocked from toggling `hasOwnShop` (`400 HAS_OWN_SHOP_IMMUTABLE`) |
| Live dual-tenant Android UI isolation | 0 devices / no live writes | **`BLOCKED`** | Pending dedicated staging environment + Android device |

**Verdict**: **Strong tenant & center isolation across all tested `pg-mem` and SQLite layers (`0` cross-tenant leaks observed).** Live multi-tenant Android runtime tests remain `BLOCKED`.
