# DFarm Dairy Admin — Database & Tenant Relationship Map

**दस्तऐवज क्रमांक:** Document 5 of 12 (Prompt 1 of 5 — DFarm Dairy Admin Industrial QA)  
**Repository:** `Swiftify0099/DFarm`  
**Branch:** `fix/category-aware-milk-measurement-parity`  
**Commit:** `726af4e93c7ec515d4cbc057fb9db597d617913f`  
**Evidence Status:** `SOURCE VERIFIED` (Schema, `catalog.ts`, `TenantDatabaseManager.ts`, `tenant-resolver.ts`, Migrations `001`–`086`). **Live DB Verification:** `0%` (`NOT VERIFIED` — read-only discovery, no DB writes or live queries executed).

---

## 1. Architecture Summary — Database-per-Dairy Physical Isolation

DFarm वापरते **Two-Tier Multi-Tenant Database Architecture** (Central Control Plane DB + Physical Tenant Operational DB प्रति Dairy):

- **Control Plane (Central DB):** Platform-level ओळख, Dairy registry, DB routing mappings, AMC/entitlements, token revocation, OTP challenges, Milk Buyer memberships, Buyer orders/payments/subscriptions, Central Store, आणि Support escalation.
- **Tenant Operational DB (प्रति Dairy स्वतंत्र PostgreSQL database):** त्या एका Dairy चा संपूर्ण दैनंदिन व्यवसाय — शेतकरी, कलेक्शन, रेट चार्ट, टँक/बॅच, विक्री, उचल, लेजर, बिलिंग, पेमेंट्स, बोनस, चारा, Dairy Store उत्पादने, कर्मचारी/पगार, डिव्हाइस कॅलिब्रेशन आणि Audit logs.
- **Encryption & RLS:** `dairy_database_mappings` मध्ये Tenant DB URI **AES-256-GCM** encrypted ठेवला जातो (`TENANT_DB_ENCRYPTION_KEY`). तसेच प्रत्येक tenant session मध्ये PostgreSQL RLS (`public.current_app_org_id()` / `set_config('app.current_organization_id', ..., true)`) लावून दुहेरी सुरक्षा ठेवली जाते.

### Exact Schema Inventory (From `packages/database/src/catalog.ts` & `supabase/migrations/*.sql`)

| श्रेणी (Scope) | Migrations (`MIGRATION_MANIFEST`) | Unique Tables | तपशील |
|---|---|---|---|
| `CONTROL_PLANE` | **19** | **51** | Central platform tables (auth, mappings, buyer marketplace, central store, AMC, alerts) |
| `SHARED` | **10** | **11** | Central व Tenant दोन्हीमध्ये तयार होणारे foundation tables |
| `TENANT_OPERATIONAL` | **55** | **145** | फक्त Dairy च्या स्वतंत्र Tenant DB मधील operational tables |
| `MANUAL_REVIEW_REQUIRED` (Quarantined) | **1** | — | `031_remove_dairy_admin_7507495615.sql` (ऑटो-रनमधून बाहेर ठेवलेले destructive script) |
| **एकूण (Total)** | **85** (84 active + 1 quarantined) | **207** (`0 UNKNOWN`) | `supabase/migrations/001` ते `086` (`030`, `036` क्रमांक नाहीत; `031` मध्ये 1 active + 1 quarantined) |

---

## 2. Tenant Identity, Provisioning & Request Resolution Flow

```mermaid
flowchart TD
    SA["Super Admin: POST /api/v1/dairies"] --> CP_ORG["Central DB: organizations (status, has_own_shop)"]
    SA --> PROV["TenantDatabaseManager Provisioning"]
    PROV --> MAP["Central DB: dairy_database_mappings (AES-256-GCM URI, status)"]
    PROV --> MIG["Run 65 Tenant+Shared Migrations (55 TENANT + 10 SHARED)"]
    SA --> INV["dairy_admin_invitations (48h SHA-256 token)"]
    INV --> ACT["Dairy Admin /activate (DA-AUTH-008..010)"]
    ACT --> USR["Central + Tenant users (PRIMARY_DAIRY_ADMIN)"]
    USR --> LOGIN["Dairy Admin Login OTP (DA-AUTH-001/002)"]
    LOGIN --> JWT["JWT (sub, role, dairyId/orgId, centerIds, jti)"]
    JWT --> AUTH["authenticate.ts + revoked_tokens check"]
    AUTH --> TR["tenant-resolver.ts (Resolve dairyId)"]
    TR --> POOL["TenantDatabaseManager Pool Lookup (dairy_database_mappings)"]
    POOL --> RLS["set_config('app.current_organization_id', orgId, true)"]
    RLS --> OPS["Execute Query on Physical Tenant DB"]
```

### Key Resolution & Safety Details (`SOURCE VERIFIED`)
1. **Login → Tenant Binding (`DA-AUTH-002`):** `POST /api/v1/auth/dairy-admin/otp/verify` मधून मिळणाऱ्या JWT मध्ये `dairyId`/`organizationId`, `role`, `centerIds`, `permissions` आणि `amcEntitlement` बांधले जातात.
2. **Primary Admin Relationship:** Super Admin ने तयार केलेल्या `dairy_admin_invitations` (migration `029`) वरून `/activate` पूर्ण केल्यावर `users` व `organizations` सोबत `PRIMARY_DAIRY_ADMIN` जोडला जातो.
3. **Dairy Suspension / Reactivation:** Super Admin `POST /api/v1/dairies/:id/suspend` किंवा `/reactivate` वापरतो (`organizations` status व `amc_subscriptions` तपासले जातात).
4. **Migration Parity:** प्रत्येक Tenant DB वर `TENANT_OPERATIONAL_MIGRATIONS` (**55 `TENANT_OPERATIONAL` + 10 `SHARED` = 65 active migrations**) लागू होतात; Control Plane वर `CONTROL_PLANE_MIGRATIONS` (**19 `CONTROL_PLANE` + 10 `SHARED` = 29 active migrations**).
5. **Non-Production Fallback (`tenant-resolver.ts:95-115`):** `NODE_ENV !== 'production'` आणि `REQUIRE_REAL_POSTGRES !== '1'` असल्यास dev fallback मार्ग उपलब्ध असतो (Production मध्ये fail-closed!).

---

## 3. Failure Modes When Tenant / DB State Is Invalid

| परिस्थिती (Failure Condition) | अपेक्षित/स्रोत-आधारित वर्तन | संबंधित घटक / धोका |
|---|---|---|
| Tenant ID (`dairyId`) missing in JWT/request | Fail-closed: `401` किंवा `403` tenant context error; कोणत्याही DB ला query जात नाही | `authenticate.ts`, `tenant-resolver.ts` |
| Wrong Tenant ID supplied by client (header/body/param) | JWT मधील authoritative `dairyId` वापरला जातो; cross-tenant ID mismatch नाकारले जाते | `tenant-resolver.ts`, `dairy-store.routes.ts` |
| `dairy_database_mappings` row missing | `TenantDatabaseManager` fail-closed error (`503`/mapping error) — default DB वर fallback करू नये (production) | `TenantDatabaseManager.ts` |
| Tenant DB unavailable / network timeout | Pool connection timeout (`TENANT_POOL_CONNECTION_TIMEOUT_MS=60000`) → `503` service unavailable | `PostgresPool` / `TenantDatabaseManager.ts` |
| Dairy suspended / AMC expired | Login/API मध्ये `amcEntitlement` किंवा Dairy status check नुसार block/warning | `dairies.routes.ts`, `amc_subscriptions` |
| Admin belongs to another Dairy | `organization_id` mismatch + physical DB वेगळा असल्यामुळे दुसऱ्या Dairy चा डेटा दिसत नाही | Dual barrier: physical DB + RLS |
| Migration incomplete on a Tenant DB | Missing table/column → runtime `500`/SQL error (Super Admin `/dairies/:id/sync-foundation` द्वारे दुरुस्त करावे लागते) | `catalog.ts`, `dairies.routes.ts:1717` |
| Token revoked after Logout / Suspension | `revoked_tokens` table check (fail-closed `503 REVOCATION_DB_UNAVAILABLE` जर revocation DB बंद असेल तर) | Migration `044`, `authenticate.ts` |

---

## 4. Critical Cross-DB Entity Split: `hasOwnShop`, Fresh Milk & Buyer Orders

```mermaid
flowchart LR
    subgraph CENTRAL["CENTRAL CONTROL PLANE DB (51+11 tables)"]
        ORG["organizations\n(has_own_shop BOOLEAN DEFAULT FALSE)"]
        BMEM["customer_buyer_memberships"]
        BORD["buyer_seller_orders\nbuyer_order_items\nbuyer_payment_transactions\nbuyer_refunds\nbuyer_subscriptions\nbuyer_seller_delivery_policies"]
        BAUD["customer_buyer_membership_audit_events"]
        CS["central_store_* (Super Admin only)"]
    end
    subgraph TENANT["TENANT OPERATIONAL DB (145+11 tables)"]
        SRC["dairy_sales_rate_configs"]
        TANKS["milk_tanks / milk_batches\nmilk_inventory_movements"]
        DSTORE["dairy_store_categories\ndairy_store_products\ndairy_store_stock_movements"]
        RETAIL["retail_milk_sales / bulk_milk_dispatches"]
        CASH["dairy_cash_bank_entries"]
    end
    ORG -->|"has_own_shop=true required"| DSTORE
    SRC -->|"Fresh Milk (DAIRY_MILK) ALWAYS enabled"| BORD
    TANKS -->|"Stock visibility"| BORD
    BMEM --> BORD
    DSTORE -.->|"If hasOwnShop=true"| BORD
    BORD -.->|"VERIFY IN PROMPT 3: Does COD confirm mirror here?"| CASH
```

> [!IMPORTANT]
> **Notice the Cross-DB Risk (`DA-ORDER-003`):** Buyer orders (`buyer_seller_orders`) व delivery policies (`buyer_seller_delivery_policies`) **Central DB** मध्ये राहतात (migration `086`), तर Dairy चे रोख/बँक पुस्तक (`dairy_cash_bank_entries`) आणि Dairy Store stock (`dairy_store_products`) **Tenant DB** मध्ये राहतात (migrations `063`, `083`). COD collection confirmation व order cancellation नंतर दोन्ही DB मधील consistency Prompt 3 मध्ये लाइव तपासणे अत्यावश्यक आहे!

---

## 5. Complete Table Inventory by Scope (207 Tables)

### A. `CONTROL_PLANE` Tables (51)
`account_deletion_audit_events`, `account_deletion_requests`, `admin_otp_challenges`, `amc_plans`, `amc_policy_audit_logs`, `amc_subscriptions`, `buyer_checkouts`, `buyer_delivery_addresses`, `buyer_inventory_reservations`, `buyer_notification_outbox`, `buyer_order_items`, `buyer_order_status_history`, `buyer_payment_allocations`, `buyer_payment_transactions`, `buyer_refunds`, `buyer_seller_delivery_policies`, `buyer_seller_orders`, `buyer_subscription_executions`, `buyer_subscriptions`, `buyer_webhook_events`, `central_hardware_inventory`, `central_store_audit_events`, `central_store_categories`, `central_store_inventory_locations`, `central_store_products`, `central_store_stock_movements`, `customer_buyer_membership_audit_events`, `customer_buyer_memberships`, `customer_otp_challenges`, `dairy_admin_invitations`, `dairy_bank_details`, `dairy_database_mappings`, `device_auth_challenges`, `global_fat_snf_adjustment_policies`, `global_fat_snf_adjustment_policy_versions`, `global_mobile_app_device_events`, `global_mobile_app_devices`, `global_mobile_app_identities`, `global_mobile_app_security_alerts`, `global_mobile_app_sessions`, `global_rate_policies`, `global_rate_policy_versions`, `hardware_assignment_history`, `otp_rate_limits`, `platform_alerts`, `platform_audit_logs`, `revoked_tokens`, `sse_ticket_redemptions`, `staff_invitations`, `support_diagnostic_sessions`, `unified_otp_challenges`

### B. `SHARED` Tables — Present in Both Control Plane & Tenant DBs (11)
`center_settings`, `collection_shifts`, `customer_dairy_memberships`, `dairy_centers`, `dairy_measurement_configs`, `global_customer_identities`, `organizations`, `staff_permission_audit_logs`, `staff_permission_grants`, `user_center_assignments`, `users`

### C. `TENANT_OPERATIONAL` Tables — Physical Dairy DB Only (145)
- **Customers, Biometrics & RFID:** `customers`, `customer_addresses`, `customer_consent_records`, `customer_device_tokens`, `customer_milk_categories`, `customer_offline_reconciliations`, `customer_registration_records`, `customer_status_history`, `face_enrollments`, `face_model_versions`, `face_re_enrollment_jobs`, `biometric_retention_records`, `identification_audit_logs`, `rfid_cards`, `rfid_card_assignments`, `rfid_card_audit_logs`
- **Rates, Measurement & Collections:** `rate_charts`, `rate_chart_versions`, `rate_chart_cells`, `rate_chart_ocr_jobs`, `rate_applicability_rules`, `snf_formula_configs`, `collection_sessions`, `kiosk_shift_sessions`, `milk_collections`, `collection_quality_readings`, `collection_weight_readings`, `collection_receipts`, `collection_adjustments`, `collection_reversals`, `supervisor_verification_records`
- **Milk Tank Inventory, Sales & Bulk Dispatch:** `milk_tanks`, `milk_batches`, `milk_collection_batch_allocations`, `milk_inventory_movements`, `dairy_sales_rate_configs`, `dairy_milk_sales`, `dairy_sales_ledger_journals`, `dairy_sales_ledger_entries`, `retail_milk_sales`, `retail_milk_sale_items`, `retail_milk_sale_payments`, `retail_milk_sale_returns`, `bulk_milk_buyers`, `bulk_milk_buyer_rate_agreements`, `bulk_milk_dispatches`, `bulk_dispatch_status_history`, `bulk_dispatch_settlements`
- **Dairy Store (Non-Milk, `hasOwnShop` Gated):** `dairy_store_categories`, `dairy_store_products`, `dairy_store_stock_movements`
- **Ledger, Advances, Billing, Payouts & Treasury:** `customer_ledger_accounts`, `ledger_transactions`, `ledger_entries`, `customer_adjustments`, `customer_deductions`, `customer_advances`, `customer_advance_recoveries`, `billing_periods`, `billing_scheduler_execution_logs`, `monthly_bills`, `monthly_bill_items`, `monthly_bill_adjustments`, `bill_finalization_records`, `customer_payments`, `customer_payouts`, `customer_receipts`, `payment_batches`, `payment_batch_items`, `payment_bill_allocations`, `payment_approvals`, `payment_adjustments`, `payment_reconciliation_records`, `payment_settlement_snapshots`, `bank_submissions`, `beneficiary_audit_logs`, `dairy_cash_bank_entries`, `dairy_operating_expenses`
- **Annual Bonus & Incentives:** `annual_bonus_periods`, `annual_bonus_schemes`, `annual_bonus_eligibility_rules`, `annual_bonus_calculation_snapshots`, `annual_bonus_allocations`, `annual_bonus_approvals`, `annual_bonus_posting_failures`, `annual_bonus_idempotency_records`, `annual_bonus_audit_logs`
- **Cattle Feed & Inventory:** `feed_categories`, `feed_products`, `feed_suppliers`, `feed_purchases`, `feed_purchase_items`, `feed_supplier_payments`, `feed_sales`, `feed_sale_items`, `feed_returns`, `feed_customer_repayments`, `feed_cash_bank_ledger`, `center_product_inventory`, `inventory_adjustments`, `inventory_transfers`, `stock_movements`
- **HR, Attendance & Payroll:** `employees`, `employee_center_assignments`, `employee_shifts`, `employee_attendance`, `employee_attendance_audits`, `employee_leaves`, `employee_salary_structures`, `employee_advances`, `employee_advance_repayments`, `payroll_runs`, `employee_payslips`, `employee_salary_payments`, `payroll_audit_logs`
- **Devices, Calibration, Offline Sync & Realtime:** `devices`, `device_calibration_configs`, `device_calibration_execution_tickets`, `device_calibration_audit_logs`, `device_sync_state`, `sync_events`, `sync_conflict_records`, `sync_tombstones`, `mobile_offline_entity_versions`, `mobile_offline_outbox_receipts`, `mobile_offline_sync_cursors`, `dashboard_events_outbox`
- **Support, Notifications, WhatsApp & Governance:** `dairy_support_tickets`, `dairy_support_ticket_comments`, `dairy_support_ticket_attachments`, `dairy_support_ticket_history`, `dairy_support_sla_configs`, `dairy_support_sla_breach_events`, `dairy_support_notifications_log`, `dairy_kb_articles`, `notification_templates`, `notification_records`, `notification_delivery_logs`, `customer_notifications`, `whatsapp_customer_mappings`, `whatsapp_messages`, `provider_event_records`, `approval_records`, `audit_logs`, `system_configurations`

---

## 6. Key Schema Highlights & Constraints Observed
- **Encrypted Columns:** `customers.bank_account_number` (AES-256-GCM ciphertext, migration `049`, masked in `bank_account_mask`), `face_enrollments` templates (`Aes256GcmBiometricEncryptor.ts`), `device_calibration_configs` passcodes (`DeviceCalibrationSecretVault.ts`), `dairy_database_mappings` connection URI.
- **Immutability / Append-Only Patterns:** `ledger_entries` (double-entry triggers, migration `019`), `milk_inventory_movements` (migration `077`), `dairy_store_stock_movements` (migration `083`), `annual_bonus_audit_logs` (migration `070`), `dairy_support_ticket_history` (migration `071`), `account_deletion_audit_events` (migration `075`), `customer_buyer_membership_audit_events` (migration `081`).
- **Idempotency Protections:** `milk_collections` composite `(organization_id, idempotency_key)` (migration `039`), advance disbursement (`ADV-DISB-${id}`), Union Bank reconciliation (migration `048`), `annual_bonus_idempotency_records` (migration `070`), `mobile_offline_outbox_receipts` (migration `072`), `buyer_webhook_events` replay guard (migration `086`).
- **Quarantined Script:** `031_remove_dairy_admin_7507495615.sql` is explicitly excluded from `MIGRATION_FILES` and guarded by `validateMigrationCatalog()`.
`,Overwrite:true,Path: