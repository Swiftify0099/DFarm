import fs from 'node:fs';
import path from 'node:path';

export const MIGRATION_PATH = '../../supabase/migrations';

export enum MigrationTarget {
  CONTROL_PLANE = 'CONTROL_PLANE',
  TENANT_OPERATIONAL = 'TENANT_OPERATIONAL',
  SHARED = 'SHARED',
  MANUAL_REVIEW_REQUIRED = 'MANUAL_REVIEW_REQUIRED',
}

export interface MigrationManifestEntry {
  version: string;
  filename: string;
  target: MigrationTarget;
  description: string;
}

export const MIGRATION_MANIFEST: MigrationManifestEntry[] = [
  { version: '001', filename: '001_extensions_and_common.sql', target: MigrationTarget.SHARED, description: 'PostgreSQL extensions and updated_at trigger' },
  { version: '002', filename: '002_organizations_and_centers.sql', target: MigrationTarget.SHARED, description: 'Organizations and collection centers' },
  { version: '003', filename: '003_user_identity_foundation.sql', target: MigrationTarget.SHARED, description: 'User identity and roles' },
  { version: '004', filename: '004_customer_identity.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Customer profiles and bank accounts' },
  { version: '005', filename: '005_face_and_rfid.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Face embeddings and RFID cards' },
  { version: '006', filename: '006_customer_identification_audit.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Kiosk check-in identification logs' },
  { version: '007', filename: '007_rate_management.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Milk rate charts' },
  { version: '008', filename: '008_collection_sessions_and_transactions.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Milk intake sessions and transactions' },
  { version: '009', filename: '009_customer_ledger.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Customer ledger initial schema' },
  { version: '010', filename: '010_devices_sync_and_audit.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Device registry and sync queues' },
  { version: '011', filename: '011_customer_lifecycle_and_auth_mapping.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Customer approval status and lifecycle' },
  { version: '012', filename: '012_sync_engine_enhancements.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Sync journal and conflict resolution' },
  { version: '013', filename: '013_face_model_version_metadata.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Face model versions (YuNet/SFace)' },
  { version: '014', filename: '014_feed_inventory_procurement_and_sales.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Cattle feed inventory and store credit sales' },
  { version: '015', filename: '015_p05_p10_master_remediation.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Schema remediation patches' },
  { version: '016', filename: '016_employee_management_attendance_and_payroll.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Staff payroll and daily attendance' },
  { version: '017', filename: '017_milk_collection_workflow_and_atomic_ledger.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Atomic milk collection stored procedures' },
  { version: '018', filename: '018_milk_rate_management_system.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Dynamic FAT/SNF rate slabs and incentives' },
  { version: '019', filename: '019_customer_accounting_and_double_entry_ledger.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Double-entry ledger engine and immutability triggers' },
  { version: '020', filename: '020_automated_monthly_billing_and_settlements.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Billing cycles and customer bills' },
  { version: '021', filename: '021_customer_payouts_batches_and_reconciliation.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Farmer bulk payouts, payment batches, and reconciliation' },
  { version: '022', filename: '022_customer_notifications.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Customer notification templates and logs' },
  { version: '023', filename: '023_notification_engine_push_and_whatsapp_automation.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Automated notification dispatch triggers' },
  { version: '024', filename: '024_p11_p15_master_remediation.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Cumulative constraint hardening' },
  { version: '025', filename: '025_payout_api_contract_and_privilege_hardening.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Payout privileges and maker-checker validation' },
  { version: '026', filename: '026_harmonize_eligible_payout_balance.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Stored procedure compute_eligible_payout_balance' },
  { version: '027', filename: '027_kiosk_shift_sessions_and_sface128_seed.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Kiosk shift presets and SFace model seeds' },
  { version: '028', filename: '028_dairy_location_coordinates_and_address.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Authoritative dairy registry coordinates' },
  { version: '029', filename: '029_dairy_admin_activation_tokens.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Dairy Admin email/OTP activation tokens' },
  { version: '031_quarantine', filename: '031_remove_dairy_admin_7507495615.sql', target: MigrationTarget.MANUAL_REVIEW_REQUIRED, description: 'Quarantined destructive script - manual review only' },
  { version: '031', filename: '031_dairy_database_mappings.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Central tenant database mapping registry' },
  { version: '032', filename: '032_central_super_admin_features.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Central Super Admin platform audit, hardware inventory, AMC, alerts, and bank details' },
  { version: '033', filename: '033_central_platform_policies_and_support.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Central platform policies for global rates, FAT/SNF adjustments, OTP rate limits, and support diagnostics' },
  { version: '034', filename: '034_tenant_reconciliation_status_hardening.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Additive migration ensuring transaction_status supports RECONCILIATION_REQUIRED across all tenant databases' },
  { version: '035', filename: '035_customer_lifecycle_and_registration_hardening.sql', target: MigrationTarget.SHARED, description: 'Additive migration ensuring customer registration and lifecycle statuses across all databases' },
  { version: '037', filename: '037_multi_dairy_customer_identity_and_membership.sql', target: MigrationTarget.SHARED, description: 'Global customer identities and multi-dairy membership discovery directory' },
  { version: '038', filename: '038_platform_federation_database_mapping.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Register platform federation control plane database mapping' },
  { version: '039', filename: '039_milk_collections_organization_idempotency.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Composite uniqueness constraint on organization_id and idempotency_key for concurrent idempotency' },
  { version: '040', filename: '040_device_auth_challenges.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Distributed device authentication challenges, atomic single-use replay protection, and bounded failed attempt tracking' },
  { version: '041', filename: '041_dairy_admin_realtime_and_station_monitoring.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Dairy admin realtime events outbox and station monitoring' },
  { version: '042', filename: '042_union_bank_farmer_payout_and_settlement_system.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Union Bank farmer payout and settlement system tables' },
  { version: '043', filename: '043_distributed_sse_tickets_and_retention.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Distributed SSE tickets and event retention' },
  { version: '044', filename: '044_revoked_tokens_durable_revocation.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Durable token revocation table for distributed fail-closed JWT invalidation (RESTART-02.1)' },
  { version: '045', filename: '045_kiosk_shift_session_concurrency_and_ownership.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Atomic partial unique index for active kiosk shift sessions and tenant-scoped lookup indexes (RESTART-03)' },
  { version: '046', filename: '046_complete_milk_collection_session_organization_id.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Include organization_id in complete_milk_collection_session milk_collections insert after 039 NOT NULL constraint' },
  { version: '047', filename: '047_advance_response_contract_balanceAfter.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Fix post_customer_advance response contract: add balanceAfter alias to new-execution return for consistency with idempotent-replay path (RESTART-03.5 Fix F)' },
  { version: '048', filename: '048_union_bank_reconciliation_idempotency_hardening.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Allow REVERSED batch items, harden fail/reverse payout idempotency & conflict safety, and enforce tenant session RLS across reconciliation tables (DF-022 / RESTART-10)' },
  { version: '049', filename: '049_customer_beneficiary_bank_encryption_and_mask.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Widen customers.bank_account_number to TEXT for AES-256-GCM ciphertext, add customers.bank_account_mask with safe legacy backfill, and update create_customer_payout to use v_customer.bank_account_mask (RESTART-10.4)' },
  { version: '050', filename: '050_durable_otp_challenges_and_rate_limits.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Durable admin_otp_challenges and customer_otp_challenges tables with purpose-scoped otp_rate_limits primary key' },
  { version: '051', filename: '051_platform_operator_role_and_nullable_org.sql', target: MigrationTarget.SHARED, description: 'Allow PLATFORM_OPERATOR in chk_user_role and make platform user organization_id nullable' },
  { version: '052', filename: '052_amc_policy_and_entitlement_rules.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Configurable AMC grace period, renewal warning, expiry access policies, suspension columns, and AMC audit trail' },
  { version: '053', filename: '053_staff_granular_permissions_and_audit.sql', target: MigrationTarget.SHARED, description: 'Durable staff permission grants/revocations, immutable permission audit logs, counter assignments, and organization timezone' },
  { version: '054', filename: '054_offline_customers_provisional_and_rfid_debit.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Offline customer reconciliation tracking, DAIRY_MILK_DEBIT RFID classification, separate dairy sales rates, dairy milk sales, and double-entry sales journals' },
  { version: '055', filename: '055_snf_formula_provenance_and_timestamps.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Configurable dairy SNF formula configs, per-field measurement provenance, raw hardware frames, kiosk shift FK link, and deviceCapturedAt/serverReceivedAt timestamps' },
  { version: '056', filename: '056_feed_accounting_supplier_payments_cash_ledger.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Feed accounting financial hardening: explicit cost-basis flag, purchase payment/payable columns, feed supplier payments, separate feed cash/bank ledger, customer feed repayments, and sale COGS snapshots' },
  { version: '057', filename: '057_provisional_approval_and_reporting_indexes.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Provisional customer approval linkage, encrypted bank/face reconciliation flags, and customer participation / dashboard filter indexes' },
  { version: '058', filename: '058_dairy_measurement_and_shift_config.sql', target: MigrationTarget.SHARED, description: 'Versioned dairy-wise measurement, rate-matching axes, and shift boundary configurations' },
  { version: '059', filename: '059_rates_collections_billing_payout_pnl.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Multi-axis rate cells, nullable SNF for Fat-only dairies, bill payment state, durable bank file content, payout bill linkage, and dairy operating expenses' },
  { version: '060', filename: '060_payment_bill_allocations_and_bank_export_statuses.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Multi-bill payment allocations table, org-scoped payout idempotency index, and FILE_READY/FILE_EXPORTED bank export states' },
  { version: '061', filename: '061_automatic_shift_windows.sql', target: MigrationTarget.SHARED, description: 'Independent Morning/Evening shift windows and closed intervals on dairy_measurement_configs and organizations' },
  { version: '062', filename: '062_advances_lifecycle_and_tenant_hardening.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Farmer advance request/approve/disburse/recover lifecycle, recovery journal, tenant RLS, and extended ledger constraints' },
  { version: '063', filename: '063_retail_milk_sales_and_bulk_dispatch.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Retail milk POS sales & returns, bulk plant/union dispatch & settlements, and dairy cash/bank book' },
  { version: '064', filename: '064_annual_bonus_and_incentives.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Annual bonus schemes, farmer allocation engine, maker-checker approval, and audit logs' },
  { version: '065', filename: '065_dairy_support_helpdesk_and_bill_reversals.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Tenant-scoped dairy support tickets, SLAs, FAQ/KB, and non-destructive monthly bill cancellation/reversal audit trail' },
  { version: '066', filename: '066_advances_sp_sync_and_bill_reversal_hardening.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Customer advances schema/SP synchronization, Tier B numeric(12,2) ledger alignment, composite org FKs, RLS parity, and bill/manual recovery reversals' },
  { version: '067', filename: '067_advances_security_rpc_lockdown.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Revoke PUBLIC/anon/authenticated/service_role execute ACLs on advance/ledger RPCs, fail closed on PostgREST JWT or missing tenant context, enforce active center assignment, restrict direct-post, and harden idempotency conflict checks' },
  { version: '068', filename: '068_retail_milk_sales_and_bulk_dispatch.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Phase 2A retail milk sales line items/payments/returns, bulk buyer rate agreements, strict bulk dispatch state machine & quantity conservation, Tier C treasury widening, and tenant RLS/composite FK hardening' },
  { version: '069', filename: '069_unified_identity_and_personal_devices.sql', target: MigrationTarget.CONTROL_PLANE, description: 'DDFarm Phase 0A unified OTP challenges, canonical mobile app person identity, max-2 personal mobile device registry, security alerts, session JTI tracking, and single-use staff invitations' },
  { version: '070', filename: '070_annual_bonus_and_incentives.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Phase 2B annual bonus & incentives periods, versions, eligibility rules, calculation snapshots, maker-checker approvals, posting failure tracking, idempotency registry, and append-only audit hardening' },
  { version: '071', filename: '071_dairy_support_helpdesk.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Phase 2C dairy support helpdesk state machine, immutable ticket history, append-only public/internal messages, attachment metadata & validation, SLA pause/resume & breach telemetry, notification dedupe, and platform escalation queue' },
  { version: '072', filename: '072_mobile_offline_outbox_idempotency.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Phase 5 mobile offline outbox idempotency receipts, optimistic entity version ledger, and actor/device sync cursors' },
  { version: '073', filename: '073_tenant_users_role_and_mobile_parity.sql', target: MigrationTarget.SHARED, description: 'Additive parity for users.user_role, mobile_number, normalized_mobile_number, and activation timestamps across tenant and control-plane databases' },
  { version: '074', filename: '074_account_deletion_compliance_requests.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Control-plane account and biometric deletion compliance request queue, OTP-verified external tracking, duplicate idempotency, SLA tracking, and immutable audit events' },
  { version: '075', filename: '075_account_deletion_rls_privilege_hardening.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive RLS & least-privilege ACL hardening for account_deletion_requests and immutable account_deletion_audit_events' },
  { version: '076', filename: '076_employee_payroll_and_rls_hardening.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'D1.4 RLS enablement and current_app_org_id() tenant session policies for 016 employee/attendance/payroll tables and identification/RFID tables' },
  { version: '077', filename: '077_milk_tank_batch_inventory.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'D3 milk tanks, traceable batches, immutable milk_inventory_movements ledger, collection allocations, and dispatch/retail links' },
  { version: '078', filename: '078_ekomilk_machine_calibration_vault.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'EKOMILK machine-scoped encrypted calibration passcode vault, Developer Mode attestation state, fixed-point hundredths adjustment metadata, and secret-free calibration audit trail' },
  { version: '079', filename: '079_rate_chart_ocr_jobs.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Asynchronous Vision OCR rate chart extraction job tracking, idempotency, observability diagnostics, and tenant RLS' },
  { version: '080', filename: '080_ekomilk_calibration_tickets_and_profiles.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'EKOMILK per-device calibration ticket encryption key metadata, monotonic sequence tracking, and secret-free execution ticket lifecycle ledger' },
  { version: '081', filename: '081_milk_buyer_identity_and_memberships.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive Milk Buyer multi-dairy memberships (customer_buyer_memberships) and append-only audit events reusing global_customer_identities with least-privilege RLS' },
  { version: '082', filename: '082_dairy_has_own_shop_and_buyer_audit.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive organizations.has_own_shop flag (default FALSE; never affects milk sales) and BUYER_CREATED/BUYER_SUSPENDED/BUYER_REACTIVATED audit event types' },
  { version: '083', filename: '083_dairy_store_products.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Additive tenant-scoped Dairy Store categories, products, and append-only stock movements with optimistic locking and tenant RLS' },
  { version: '084', filename: '084_central_store_products.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane DFarm Central Store locations, categories, products, stock movements, and audit events with service_role-only RLS' },
  { version: '085', filename: '085_buyer_delivery_addresses.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane buyer_delivery_addresses table scoped to global_customer_id + buyer_membership_id + organization_id with soft delete and service_role-only RLS' },
  { version: '086', filename: '086_buyer_orders_payments_subscriptions.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane Buyer checkout, multi-seller orders, delivery policies, atomic reservations, payment transactions/allocations, webhook replay guard, refunds, subscriptions, and notification outbox with service_role-only RLS' },
  { version: '087', filename: '087_central_store_category_images.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane category image storage metadata columns on central_store_categories for Super Admin-managed product categories' },
  { version: '088', filename: '088_canonical_billing_and_advance_installments.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Canonical billing breakdown columns, DAILY cycle guard, feed repayment/return bill item types, and customer_advance_installments schedule & advance_receivable_entries double-entry journal' },
  { version: '089', filename: '089_buyer_stock_compensation_and_movement_idempotency.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane durable buyer_stock_compensation_jobs outbox, append-only compensation audit events, and central_store_stock_movements idempotency_key unique index' },
  { version: '090', filename: '090_dairy_store_stock_movement_idempotency.sql', target: MigrationTarget.TENANT_OPERATIONAL, description: 'Additive tenant-operational idempotency_key column and org-scoped unique index on dairy_store_stock_movements preventing duplicate stock compensation movements' },
  { version: '091', filename: '091_scheduler_job_leases.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane scheduler_job_leases table for PgBouncer transaction-pooler-safe distributed job coordination with fencing tokens and heartbeats' },
  { version: '092', filename: '092_seller_cart_expiry_policy.sql', target: MigrationTarget.CONTROL_PLANE, description: 'Additive control-plane cart_expiry_minutes column and range check on buyer_seller_delivery_policies for per-seller unplaced cart auto-clear expiry' },
];

export const MIGRATION_FILES: string[] = MIGRATION_MANIFEST
  .filter(m => m.target !== MigrationTarget.MANUAL_REVIEW_REQUIRED)
  .map(m => m.filename);

export const CONTROL_PLANE_MIGRATIONS: MigrationManifestEntry[] = MIGRATION_MANIFEST.filter(
  m => m.target === MigrationTarget.CONTROL_PLANE || m.target === MigrationTarget.SHARED
);

export const TENANT_OPERATIONAL_MIGRATIONS: MigrationManifestEntry[] = MIGRATION_MANIFEST.filter(
  m => m.target === MigrationTarget.TENANT_OPERATIONAL || m.target === MigrationTarget.SHARED
);

export const QUARANTINED_MIGRATIONS: MigrationManifestEntry[] = MIGRATION_MANIFEST.filter(
  m => m.target === MigrationTarget.MANUAL_REVIEW_REQUIRED
);

export const QUARANTINED_MIGRATION_FILENAMES: ReadonlySet<string> = new Set(
  QUARANTINED_MIGRATIONS.map(m => m.filename)
);

export const QUARANTINED_MIGRATION_VERSIONS: ReadonlySet<string> = new Set(
  QUARANTINED_MIGRATIONS.map(m => m.version)
);

export interface MigrationCatalogValidationResult {
  totalEntries: number;
  activeEntries: number;
  quarantinedEntries: number;
  controlPlaneCount: number;
  tenantOperationalCount: number;
  diskSqlFilesChecked: number;
}

const VALID_TARGETS = new Set<string>(Object.values(MigrationTarget));
const MIGRATION_FILENAME_PATTERN = /^(\d{3})_[a-zA-Z0-9_]+\.sql$/;

/**
 * Validates canonical migration catalog invariants and optional on-disk SQL file reconciliation.
 * Fails closed on duplicate active versions, unregistered SQL files, missing files,
 * non-monotonic ordering, or unauthorized duplicate numeric prefixes.
 */
export function validateMigrationCatalog(options: {
  manifest?: readonly MigrationManifestEntry[];
  diskFilenames?: readonly string[];
} = {}): MigrationCatalogValidationResult {
  const manifest = options.manifest ?? MIGRATION_MANIFEST;

  if (!Array.isArray(manifest) || manifest.length === 0) {
    throw new Error('Migration manifest must be a non-empty array');
  }

  const seenVersions = new Set<string>();
  const seenFilenames = new Set<string>();
  const prefixEntries = new Map<string, MigrationManifestEntry[]>();
  let previousPrefixNum = -1;
  let previousActiveVersionNum = -1;
  let activeCount = 0;
  let quarantinedCount = 0;

  for (const entry of manifest) {
    if (!entry.version || !entry.filename || !entry.description) {
      throw new Error(`Invalid migration manifest entry with missing metadata: ${JSON.stringify(entry)}`);
    }
    if (!VALID_TARGETS.has(entry.target)) {
      throw new Error(`Invalid migration target '${entry.target}' for '${entry.filename}'`);
    }

    const match = MIGRATION_FILENAME_PATTERN.exec(entry.filename);
    if (!match || !match[1]) {
      throw new Error(`Migration filename '${entry.filename}' does not match NNN_name.sql format`);
    }
    const numericPrefix = match[1];
    const prefixNum = Number.parseInt(numericPrefix, 10);

    if (seenFilenames.has(entry.filename)) {
      throw new Error(`Duplicate migration filename '${entry.filename}' in manifest`);
    }
    seenFilenames.add(entry.filename);

    if (seenVersions.has(entry.version)) {
      throw new Error(`Duplicate migration version '${entry.version}' in manifest`);
    }
    seenVersions.add(entry.version);

    if (prefixNum < previousPrefixNum) {
      throw new Error(
        `Non-deterministic migration ordering: '${entry.filename}' (prefix ${numericPrefix}) follows prefix ${String(previousPrefixNum).padStart(3, '0')}`
      );
    }
    previousPrefixNum = prefixNum;

    const bucket = prefixEntries.get(numericPrefix) ?? [];
    bucket.push(entry);
    prefixEntries.set(numericPrefix, bucket);

    if (entry.target === MigrationTarget.MANUAL_REVIEW_REQUIRED) {
      quarantinedCount++;
      if (!entry.version.endsWith('_quarantine') || !entry.version.startsWith(`${numericPrefix}_`)) {
        throw new Error(
          `Quarantined migration '${entry.filename}' must use non-colliding version '${numericPrefix}_quarantine' (got '${entry.version}')`
        );
      }
    } else {
      activeCount++;
      if (entry.version !== numericPrefix) {
        throw new Error(
          `Active migration '${entry.filename}' must use exact version '${numericPrefix}' (got '${entry.version}')`
        );
      }
      if (prefixNum <= previousActiveVersionNum) {
        throw new Error(
          `Duplicate or out-of-order active migration version '${entry.version}' for '${entry.filename}'`
        );
      }
      previousActiveVersionNum = prefixNum;
    }
  }

  for (const [prefix, entries] of prefixEntries.entries()) {
    if (entries.length > 1) {
      const activeForPrefix = entries.filter(e => e.target !== MigrationTarget.MANUAL_REVIEW_REQUIRED);
      const quarantinedForPrefix = entries.filter(e => e.target === MigrationTarget.MANUAL_REVIEW_REQUIRED);
      if (activeForPrefix.length > 1) {
        throw new Error(
          `Duplicate active migrations for numeric prefix '${prefix}': ${activeForPrefix.map(e => e.filename).join(', ')}`
        );
      }
      if (quarantinedForPrefix.length === 0) {
        throw new Error(
          `Duplicate numeric prefix '${prefix}' is only permitted under the explicit MANUAL_REVIEW_REQUIRED quarantine rule`
        );
      }
    }
  }

  let diskSqlFilesChecked = 0;
  if (options.diskFilenames !== undefined) {
    const sqlFiles = options.diskFilenames.filter(f => f.endsWith('.sql')).sort((a, b) => a.localeCompare(b));
    const diskSet = new Set(sqlFiles);
    diskSqlFilesChecked = sqlFiles.length;

    const unknownFiles = sqlFiles.filter(f => !seenFilenames.has(f));
    if (unknownFiles.length > 0) {
      throw new Error(
        `Unregistered migration SQL file(s) found on disk (must be registered or quarantined in MIGRATION_MANIFEST): ${unknownFiles.join(', ')}`
      );
    }

    const missingFiles = manifest.filter(m => !diskSet.has(m.filename)).map(m => m.filename);
    if (missingFiles.length > 0) {
      throw new Error(`Missing migration SQL file(s) declared in MIGRATION_MANIFEST: ${missingFiles.join(', ')}`);
    }
  }

  const controlPlaneCount = manifest.filter(
    m => m.target === MigrationTarget.CONTROL_PLANE || m.target === MigrationTarget.SHARED
  ).length;
  const tenantOperationalCount = manifest.filter(
    m => m.target === MigrationTarget.TENANT_OPERATIONAL || m.target === MigrationTarget.SHARED
  ).length;

  return {
    totalEntries: manifest.length,
    activeEntries: activeCount,
    quarantinedEntries: quarantinedCount,
    controlPlaneCount,
    tenantOperationalCount,
    diskSqlFilesChecked,
  };
}

/**
 * Validates MIGRATION_MANIFEST against actual files in a migrations directory on disk.
 */
export function validateMigrationsDirectory(
  migrationsDir: string,
  manifest: readonly MigrationManifestEntry[] = MIGRATION_MANIFEST
): MigrationCatalogValidationResult {
  if (!fs.existsSync(migrationsDir)) {
    throw new Error(`Migrations directory not found: ${migrationsDir}`);
  }
  const diskEntries = fs.readdirSync(migrationsDir, { withFileTypes: true });
  const diskFilenames = diskEntries.filter(d => d.isFile()).map(d => d.name);
  const nonSqlEntries = diskEntries
    .filter(d => d.isFile() && !d.name.endsWith('.sql'))
    .map(d => d.name);
  if (nonSqlEntries.length > 0) {
    throw new Error(`Unexpected non-SQL file(s) found in migrations directory: ${nonSqlEntries.join(', ')}`);
  }
  return validateMigrationCatalog({ manifest, diskFilenames });
}

/**
 * Resolves a migration directory containing supabase/migrations SQL files.
 */
export function resolveMigrationsDir(startDir: string = process.cwd()): string {
  const candidates = [
    path.resolve(startDir, 'supabase/migrations'),
    path.resolve(startDir, '../supabase/migrations'),
    path.resolve(startDir, '../../supabase/migrations'),
    path.resolve(startDir, '../../../supabase/migrations'),
  ];

  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      return dir;
    }
  }

  throw new Error('Could not locate supabase/migrations directory in workspace');
}
