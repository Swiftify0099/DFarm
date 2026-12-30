// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// AUTHORITATIVE UNIFIED PERMISSION CATALOG, ROLE DEFAULTS & EVALUATION HELPERS
// ==============================================================================

export const RATE_CHART_PERMISSIONS = [
  'VIEW_RATE_CHARTS',
  'CREATE_RATE_CHART',
  'EDIT_RATE_CHART',
  'SUBMIT_RATE_CHART',
  'APPROVE_RATE_CHART',
  'PUBLISH_RATE_CHART',
  'MANAGE_RATE_CHART_PERMISSIONS',
] as const;

export type RateChartPermission = (typeof RATE_CHART_PERMISSIONS)[number];

export const BUYER_PERMISSIONS = [
  'buyer:profile:read',
  'buyer:profile:update',
  'buyer:catalog:read',
  'buyer:address:manage',
  'buyer:orders:create',
  'buyer:orders:read',
  'buyer:subscription:manage',
  'buyer:support:create',
] as const;

export type BuyerPermission = (typeof BUYER_PERMISSIONS)[number];

export const STORE_PERMISSIONS = [
  'dairy_store:read',
  'dairy_store:manage',
  'dairy_orders:read',
  'dairy_orders:manage',
  'central_store:read',
  'central_store:manage',
  'central_orders:read',
  'central_orders:manage',
] as const;

export type StorePermission = (typeof STORE_PERMISSIONS)[number];

export const CORE_DAIRY_PERMISSIONS = [
  // Rate Charts (canonical granular + backward-compatible backend aliases)
  ...RATE_CHART_PERMISSIONS,
  'rate_charts:read',
  'rate_charts:manage',

  // Milk Buyer self-service permissions (strictly isolated from Farmer & Staff defaults)
  ...BUYER_PERMISSIONS,

  // Store & Product Catalogue permissions (strictly isolated between Dairy Store and Central Store)
  ...STORE_PERMISSIONS,

  // Staff & Permission Governance
  'dairy:read_staff',
  'dairy:manage_staff',
  'MANAGE_STAFF',
  'MANAGE_DAIRY_SALES_RATES',
  'MANAGE_SNF_FORMULA',

  // Collection & Dairy Milk Sales & Bulk Dispatch
  'collections:intake',
  'collections:read',
  'collections:adjust',
  'sessions:manage',
  'sales:milk_debit',
  'sales:read',
  'sales:retail',
  'sales:return',
  'dispatch:read',
  'dispatch:manage',
  'dispatch:settle',

  // Customers & Offline Onboarding
  'customers:read',
  'customers:buyer_read',
  'customers:buyer_manage',
  'customers:register_provisional',
  'customers:reconcile',
  'customers:approve',
  'customers:update',
  'customers:delete',
  'customers:identify_face',
  'customers:identify_rfid',
  'customers:identify_manual',

  // Biometrics & RFID
  'biometrics:manage',
  'rfid:manage',
  'rfid:manage_dairy_debit_cards',

  // Accounting, Billing, Advances, Bonus & Feed
  'ledger:read',
  'ledger:adjustment',
  'advances:read',
  'advances:request',
  'advances:approve',
  'advances:disburse',
  'advances:recover',
  'billing:read',
  'billing:manage',
  'payouts:maker',
  'payouts:approve',
  'bonus:read',
  'bonus:manage',
  'bonus:approve',
  'bonus:post',
  'accounts:cashbook_read',
  'accounts:cashbook_manage',
  'expenses:manage',
  'feed:manage',
  'feed:sale',

  // Devices, Reports, Helpdesk, Audit, Settings
  'devices:read',
  'devices:manage',
  'reports:dairy_read',
  'helpdesk:read',
  'helpdesk:create',
  'helpdesk:manage',
  'audit:read',
  'settings:manage',

  // Platform / Super Admin Permissions
  'platform:admin',
  'dairies:read',
  'dairies:manage',
  'admins:manage',
  'hardware:read',
  'hardware:manage',
  'amc:read',
  'amc:manage',
  'policies:read',
  'policies:manage',
  'monitoring:read',
  'alerts:manage',
  'support:access',
  'support:access_readonly',
  'reports:platform_read',
  'system:monitor',
] as const;

export type CanonicalPermission = (typeof CORE_DAIRY_PERMISSIONS)[number];

export interface PermissionCatalogItem {
  key: CanonicalPermission;
  label: string;
  description: string;
  category:
    | 'RATE_CHARTS'
    | 'CUSTOMERS'
    | 'COLLECTIONS'
    | 'RFID_BIOMETRICS'
    | 'ACCOUNTS'
    | 'STAFF_GOVERNANCE';
  makerCheckerRole?: 'VIEWER' | 'MAKER' | 'CHECKER' | 'PUBLISHER' | 'ADMIN';
  assignableToDairyStaff: boolean;
}

export const DAIRY_STAFF_PERMISSION_CATALOG: readonly PermissionCatalogItem[] = [
  {
    key: 'VIEW_RATE_CHARTS',
    label: 'View Rate Charts',
    description: 'View active, draft, submitted, and historical Cow/Buffalo rate charts and rate previews.',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'VIEWER',
    assignableToDairyStaff: true,
  },
  {
    key: 'CREATE_RATE_CHART',
    label: 'Create Rate Chart Drafts',
    description: 'Create new draft Cow/Buffalo rate chart versions with base rates, bounds, and formula parameters.',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'MAKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'EDIT_RATE_CHART',
    label: 'Edit Rate Chart Drafts',
    description: 'Modify unsubmitted draft rate chart matrix cells, base rates, and effective dates.',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'MAKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'SUBMIT_RATE_CHART',
    label: 'Submit Rate Chart for Approval',
    description: 'Submit completed draft rate charts into UNDER REVIEW / SUBMITTED status for checker verification.',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'MAKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'APPROVE_RATE_CHART',
    label: 'Approve Rate Charts (Checker)',
    description: 'Verify and approve rate charts submitted by another operator (strict maker-checker separation applies).',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'CHECKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'PUBLISH_RATE_CHART',
    label: 'Publish / Activate Rate Charts',
    description: 'Publish approved rate charts so Collection App terminals download and bill with them.',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'PUBLISHER',
    assignableToDairyStaff: true,
  },
  {
    key: 'MANAGE_RATE_CHART_PERMISSIONS',
    label: 'Manage Rate Chart Permissions',
    description: 'Grant or revoke granular rate chart permissions for dairy staff with immutable audit trail.',
    category: 'RATE_CHARTS',
    makerCheckerRole: 'ADMIN',
    assignableToDairyStaff: true,
  },
  {
    key: 'collections:intake',
    label: 'Record Milk Intake',
    description: 'Record farmer milk collections on Collection App counters and sync offline batches.',
    category: 'COLLECTIONS',
    assignableToDairyStaff: true,
  },
  {
    key: 'sales:milk_debit',
    label: 'Record Dairy Milk Sale / Debit',
    description: 'Operate Dairy Milk Debit RFID cards to sell milk from dairy stock with separate sales rates.',
    category: 'COLLECTIONS',
    assignableToDairyStaff: true,
  },
  {
    key: 'collections:adjust',
    label: 'Adjust Collection Records',
    description: 'Perform audited non-destructive adjustments on milk collection entries.',
    category: 'COLLECTIONS',
    assignableToDairyStaff: true,
  },
  {
    key: 'sessions:manage',
    label: 'Open & Close Shift Sessions',
    description: 'Open, close, and reopen morning/evening counter collection sessions.',
    category: 'COLLECTIONS',
    assignableToDairyStaff: true,
  },
  {
    key: 'customers:register_provisional',
    label: 'Offline Provisional Registration',
    description: 'Register genuinely new customers offline in provisional queue pending server reconciliation.',
    category: 'CUSTOMERS',
    assignableToDairyStaff: true,
  },
  {
    key: 'customers:approve',
    label: 'Approve Customer Registrations',
    description: 'Approve or reject customer registrations and offline reconciliation conflicts.',
    category: 'CUSTOMERS',
    assignableToDairyStaff: true,
  },
  {
    key: 'customers:update',
    label: 'Edit Customer Profiles',
    description: 'Update farmer customer details, permitted milk categories, and center assignment.',
    category: 'CUSTOMERS',
    assignableToDairyStaff: true,
  },
  {
    key: 'customers:buyer_read',
    label: 'View Milk Buyers',
    description: 'View the dairy Milk Buyer directory and buyer membership status.',
    category: 'CUSTOMERS',
    assignableToDairyStaff: true,
  },
  {
    key: 'customers:buyer_manage',
    label: 'Manage Milk Buyers',
    description: 'Register, suspend, and reactivate Milk Buyer memberships for this dairy.',
    category: 'CUSTOMERS',
    assignableToDairyStaff: true,
  },
  {
    key: 'dairy_store:read',
    label: 'View Dairy Store Products',
    description: 'View additional non-milk Dairy Store products and stock when the dairy has its own shop.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'dairy_store:manage',
    label: 'Manage Dairy Store Products',
    description: 'Create, edit, price, upload images, and adjust stock for Dairy Store products when hasOwnShop is enabled.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'dairy_orders:read',
    label: 'View Dairy Buyer Orders',
    description: 'View incoming Milk Buyer orders assigned strictly to this dairy.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'dairy_orders:manage',
    label: 'Manage Dairy Buyer Orders & Fulfilment',
    description: 'Accept, reject, prepare, dispatch, deliver, cancel, confirm COD collection, and configure delivery coverage for this dairy.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'rfid:manage',
    label: 'Manage Farmer RFID Cards',
    description: 'Assign, unassign, and mark farmer RFID cards lost/blocked/revoked.',
    category: 'RFID_BIOMETRICS',
    assignableToDairyStaff: true,
  },
  {
    key: 'rfid:manage_dairy_debit_cards',
    label: 'Manage Dairy Debit RFID Cards',
    description: 'Issue, assign, center-scope, and revoke special DAIRY_MILK_DEBIT RFID cards.',
    category: 'RFID_BIOMETRICS',
    assignableToDairyStaff: true,
  },
  {
    key: 'biometrics:manage',
    label: 'Manage Face Biometrics',
    description: 'Enroll, request re-enrollment, and revoke SFace biometric templates.',
    category: 'RFID_BIOMETRICS',
    assignableToDairyStaff: true,
  },
  {
    key: 'MANAGE_DAIRY_SALES_RATES',
    label: 'Configure Dairy Sales Rates',
    description: 'Configure separate per-liter sale rates used by DAIRY_MILK_DEBIT RFID cards.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'MANAGE_SNF_FORMULA',
    label: 'Configure Dairy SNF Formula',
    description: 'Configure SNF derivation coefficients (CLR/FAT/Constant and temperature correction).',
    category: 'STAFF_GOVERNANCE',
    assignableToDairyStaff: true,
  },
  {
    key: 'ledger:adjustment',
    label: 'Post Ledger Adjustments',
    description: 'Post audited credit or debit adjustments in farmer ledger accounts.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'billing:manage',
    label: 'Manage Billing & Settlements',
    description: 'Generate, approve, and manage billing cycles and payment registers.',
    category: 'ACCOUNTS',
    assignableToDairyStaff: true,
  },
  {
    key: 'dairy:manage_staff',
    label: 'Manage Staff Accounts',
    description: 'Create staff accounts, assign centers, activate/suspend staff, and configure access.',
    category: 'STAFF_GOVERNANCE',
    assignableToDairyStaff: true,
  },
  {
    key: 'audit:read',
    label: 'View Audit Trail',
    description: 'Inspect immutable governance, permission, biometric, and financial audit logs.',
    category: 'STAFF_GOVERNANCE',
    assignableToDairyStaff: true,
  },
  {
    key: 'advances:approve',
    label: 'Approve Farmer Advances',
    description: 'Approve or reject requested farmer advance disbursements.',
    category: 'ACCOUNTS',
    makerCheckerRole: 'CHECKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'advances:disburse',
    label: 'Disburse & Recover Advances',
    description: 'Disburse approved advances to farmer ledgers and record manual/bill recoveries.',
    category: 'ACCOUNTS',
    makerCheckerRole: 'MAKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'sales:retail',
    label: 'Record Retail Milk Sales',
    description: 'Create retail POS milk sales (cash, online, bank, or credit ledger) and returns.',
    category: 'COLLECTIONS',
    assignableToDairyStaff: true,
  },
  {
    key: 'dispatch:manage',
    label: 'Manage Bulk Plant Dispatch',
    description: 'Record bulk tanker dispatches, challans, plant acceptance/rejection, and settlements.',
    category: 'COLLECTIONS',
    assignableToDairyStaff: true,
  },
  {
    key: 'bonus:manage',
    label: 'Configure & Preview Annual Bonus',
    description: 'Create annual bonus schemes and compute eligible farmer payouts.',
    category: 'ACCOUNTS',
    makerCheckerRole: 'MAKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'bonus:approve',
    label: 'Approve & Post Annual Bonus',
    description: 'Perform maker-checker approval and post approved bonus credits to farmer ledgers.',
    category: 'ACCOUNTS',
    makerCheckerRole: 'CHECKER',
    assignableToDairyStaff: true,
  },
  {
    key: 'helpdesk:manage',
    label: 'Manage Dairy Support Tickets',
    description: 'Assign, escalate, respond to, and resolve dairy helpdesk tickets and FAQs.',
    category: 'STAFF_GOVERNANCE',
    assignableToDairyStaff: true,
  },
];

/**
 * Permission equivalence aliases so legacy route permission tokens and semantic
 * rate-chart / governance tokens map deterministically without duplicate maps.
 */
const PERMISSION_ALIASES: Record<string, string[]> = {
  VIEW_RATE_CHARTS: ['rate_charts:read', 'rate_charts:manage'],
  'rate_charts:read': ['VIEW_RATE_CHARTS', 'CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'SUBMIT_RATE_CHART', 'APPROVE_RATE_CHART', 'PUBLISH_RATE_CHART', 'rate_charts:manage'],
  'rate_charts:manage': ['EDIT_RATE_CHART', 'APPROVE_RATE_CHART', 'PUBLISH_RATE_CHART'],
  'rates:view': ['VIEW_RATE_CHARTS', 'rate_charts:read', 'rate_charts:manage'],
  'rates:create': ['CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'],
  MANAGE_STAFF: ['dairy:manage_staff'],
  'dairy:manage_staff': ['MANAGE_STAFF'],
  'dairy:read_staff': ['dairy:manage_staff', 'MANAGE_STAFF', 'MANAGE_RATE_CHART_PERMISSIONS'],
  MANAGE_DAIRY_SALES_RATES: ['sales:manage_rates', 'settings:manage'],
  'sales:manage_rates': ['MANAGE_DAIRY_SALES_RATES', 'settings:manage'],
  MANAGE_SNF_FORMULA: ['settings:manage_snf_formula', 'settings:manage'],
  'settings:manage_snf_formula': ['MANAGE_SNF_FORMULA', 'settings:manage'],
  'settings:update_dairy_profile': ['settings:manage', 'MANAGE_SNF_FORMULA'],
  'sales:milk_debit': ['collections:record_dairy_sale'],
  'collections:record_dairy_sale': ['sales:milk_debit'],
  'collections:intake': ['collections:create_milk_intake', 'collections:sync_offline_batch'],
  'collections:create_milk_intake': ['collections:intake'],
  'collections:sync_offline_batch': ['collections:intake'],
  'customers:create': ['customers:register_provisional', 'customers:approve', 'customers:update'],
};

const FULL_DAIRY_ADMIN_DEFAULTS: string[] = [
  'VIEW_RATE_CHARTS',
  'CREATE_RATE_CHART',
  'EDIT_RATE_CHART',
  'SUBMIT_RATE_CHART',
  'APPROVE_RATE_CHART',
  'PUBLISH_RATE_CHART',
  'MANAGE_RATE_CHART_PERMISSIONS',
  'rate_charts:read',
  'rate_charts:manage',
  'dairy:read_staff',
  'dairy:manage_staff',
  'MANAGE_STAFF',
  'MANAGE_DAIRY_SALES_RATES',
  'MANAGE_SNF_FORMULA',
  'collections:intake',
  'collections:read',
  'collections:adjust',
  'sessions:manage',
  'sales:milk_debit',
  'sales:read',
  'sales:retail',
  'sales:return',
  'dispatch:read',
  'dispatch:manage',
  'dispatch:settle',
  'customers:read',
  'customers:buyer_read',
  'customers:buyer_manage',
  'customers:register_provisional',
  'customers:reconcile',
  'customers:approve',
  'customers:update',
  'customers:delete',
  'customers:identify_face',
  'customers:identify_rfid',
  'customers:identify_manual',
  'biometrics:manage',
  'rfid:manage',
  'rfid:manage_dairy_debit_cards',
  'ledger:read',
  'ledger:adjustment',
  'advances:read',
  'advances:request',
  'advances:approve',
  'advances:disburse',
  'advances:recover',
  'billing:read',
  'billing:manage',
  'payouts:maker',
  'payouts:approve',
  'bonus:read',
  'bonus:manage',
  'bonus:approve',
  'bonus:post',
  'accounts:cashbook_read',
  'accounts:cashbook_manage',
  'expenses:manage',
  'feed:manage',
  'feed:sale',
  'dairy_store:read',
  'dairy_store:manage',
  'dairy_orders:read',
  'dairy_orders:manage',
  'devices:read',
  'devices:manage',
  'reports:dairy_read',
  'helpdesk:read',
  'helpdesk:create',
  'helpdesk:manage',
  'audit:read',
  'settings:manage',
];

export const UNIFIED_ROLE_DEFAULT_PERMISSIONS: Record<string, readonly string[]> = {
  SUPER_ADMIN: [
    ...FULL_DAIRY_ADMIN_DEFAULTS,
    'platform:admin',
    'central_store:read',
    'central_store:manage',
    'central_orders:read',
    'central_orders:manage',
    'dairies:read',
    'dairies:manage',
    'admins:manage',
    'hardware:read',
    'hardware:manage',
    'amc:read',
    'amc:manage',
    'policies:read',
    'policies:manage',
    'monitoring:read',
    'alerts:manage',
    'support:access',
    'reports:platform_read',
    'system:monitor',
  ],
  PLATFORM_OPERATOR: [
    'platform:admin',
    'central_store:read',
    'central_orders:read',
    'system:monitor',
    'monitoring:read',
    'dairies:read',
    'hardware:read',
    'amc:read',
    'policies:read',
    'alerts:manage',
    'reports:platform_read',
    'audit:read',
    'support:access_readonly',
  ],
  PRIMARY_DAIRY_ADMIN: [...FULL_DAIRY_ADMIN_DEFAULTS],
  DAIRY_OWNER: [...FULL_DAIRY_ADMIN_DEFAULTS],
  DAIRY_ADMIN: FULL_DAIRY_ADMIN_DEFAULTS.filter(
    (p) => p !== 'MANAGE_RATE_CHART_PERMISSIONS'
  ),
  CENTER_MANAGER: [
    'VIEW_RATE_CHARTS',
    'CREATE_RATE_CHART',
    'EDIT_RATE_CHART',
    'SUBMIT_RATE_CHART',
    'rate_charts:read',
    'dairy:read_staff',
    'collections:intake',
    'collections:read',
    'collections:adjust',
    'sessions:manage',
    'sales:milk_debit',
    'sales:read',
    'sales:retail',
    'sales:return',
    'dispatch:read',
    'dispatch:manage',
    'dispatch:settle',
    'customers:read',
    'customers:register_provisional',
    'customers:reconcile',
    'customers:approve',
    'customers:update',
    'customers:identify_face',
    'customers:identify_rfid',
    'customers:identify_manual',
    'biometrics:manage',
    'rfid:manage',
    'rfid:manage_dairy_debit_cards',
    'ledger:read',
    'advances:read',
    'advances:request',
    'advances:approve',
    'advances:disburse',
    'advances:recover',
    'billing:read',
    'payouts:maker',
    'bonus:read',
    'bonus:manage',
    'accounts:cashbook_read',
    'expenses:manage',
    'feed:manage',
    'feed:sale',
    'devices:read',
    'reports:dairy_read',
    'helpdesk:read',
    'helpdesk:create',
    'helpdesk:manage',
    'audit:read',
  ],
  SUPERVISOR: [
    'VIEW_RATE_CHARTS',
    'CREATE_RATE_CHART',
    'EDIT_RATE_CHART',
    'SUBMIT_RATE_CHART',
    'rate_charts:read',
    'collections:intake',
    'collections:read',
    'collections:adjust',
    'sessions:manage',
    'sales:milk_debit',
    'sales:read',
    'sales:retail',
    'dispatch:read',
    'dispatch:manage',
    'customers:read',
    'customers:register_provisional',
    'customers:reconcile',
    'customers:identify_face',
    'customers:identify_rfid',
    'customers:identify_manual',
    'rfid:manage',
    'ledger:read',
    'advances:read',
    'advances:request',
    'advances:approve',
    'bonus:read',
    'feed:sale',
    'devices:read',
    'reports:dairy_read',
    'helpdesk:read',
    'helpdesk:create',
    'helpdesk:manage',
  ],
  COLLECTION_OPERATOR: [
    'VIEW_RATE_CHARTS',
    'rate_charts:read',
    'collections:intake',
    'collections:read',
    'sessions:manage',
    'sales:milk_debit',
    'sales:read',
    'sales:retail',
    'dispatch:read',
    'customers:read',
    'customers:register_provisional',
    'customers:reconcile',
    'customers:identify_face',
    'customers:identify_rfid',
    'customers:identify_manual',
    'biometrics:manage',
    'rfid:manage',
    'ledger:read',
    'advances:read',
    'advances:request',
    'feed:sale',
    'devices:read',
    'helpdesk:read',
    'helpdesk:create',
  ],
  ACCOUNTANT: [
    'VIEW_RATE_CHARTS',
    'rate_charts:read',
    'collections:read',
    'sales:read',
    'sales:retail',
    'sales:return',
    'dispatch:read',
    'dispatch:settle',
    'customers:read',
    'ledger:read',
    'ledger:adjustment',
    'advances:read',
    'advances:disburse',
    'advances:recover',
    'billing:read',
    'billing:manage',
    'payouts:maker',
    'bonus:read',
    'bonus:manage',
    'bonus:post',
    'accounts:cashbook_read',
    'accounts:cashbook_manage',
    'expenses:manage',
    'reports:dairy_read',
    'helpdesk:read',
    'helpdesk:create',
    'audit:read',
  ],
  INVENTORY_MANAGER: [
    'customers:read',
    'feed:manage',
    'feed:sale',
    'accounts:cashbook_read',
    'reports:dairy_read',
    'helpdesk:read',
    'helpdesk:create',
  ],
  REGISTRATION_OFFICER: [
    'VIEW_RATE_CHARTS',
    'rate_charts:read',
    'customers:read',
    'customers:register_provisional',
    'customers:reconcile',
    'customers:update',
    'customers:identify_face',
    'customers:identify_rfid',
    'biometrics:manage',
    'rfid:manage',
    'helpdesk:read',
    'helpdesk:create',
  ],
  FARMER_CUSTOMER: [
    'collections:read',
    'ledger:read',
    'billing:read',
    'advances:read',
    'advances:request',
    'bonus:read',
    'helpdesk:read',
    'helpdesk:create',
  ],
  GUEST_FARMER: [],
  MILK_BUYER: [...BUYER_PERMISSIONS],
};

export interface StaffPermissionOverride {
  permissionKey: string;
  grantType: 'GRANT' | 'REVOKE';
  isActive?: boolean;
  expiresAt?: string | null;
}

export interface StaffPermissionGrantDTO {
  id: string;
  organizationId: string;
  userId: string;
  permissionKey: string;
  grantType: 'GRANT' | 'REVOKE';
  reason?: string | null;
  grantedBy: string;
  grantedByName?: string | null;
  grantedAt: string;
  expiresAt?: string | null;
  isActive: boolean;
  revokedBy?: string | null;
  revokedAt?: string | null;
  revocationReason?: string | null;
}

export interface PermissionAuditEntryDTO {
  id: string;
  organizationId: string;
  targetUserId: string;
  targetUserName?: string | null;
  actorUserId: string;
  actorUserName?: string | null;
  actorRole: string;
  action: 'GRANTED' | 'REVOKED' | 'RESTORED_DEFAULT';
  permissionKey: string;
  reason?: string | null;
  createdAt: string;
}

export function normalizeRoleKey(role?: string | null): string {
  const clean = String(role || '').trim().toUpperCase();
  if (clean === 'SHIFT_SUPERVISOR') return 'SUPERVISOR';
  return clean;
}

export function getDefaultPermissionsForRole(role?: string | null): string[] {
  const norm = normalizeRoleKey(role);
  const base = UNIFIED_ROLE_DEFAULT_PERMISSIONS[norm];
  return base ? Array.from(new Set(base)) : [];
}

/**
 * Resolves effective permissions from base role defaults + active DB overrides.
 * Expired overrides are ignored deterministically. Never emits 'ALL'.
 */
export function resolveEffectivePermissions(
  role?: string | null,
  overrides: readonly StaffPermissionOverride[] = [],
  nowMs: number = Date.now()
): string[] {
  const effective = new Set<string>(getDefaultPermissionsForRole(role));

  for (const ov of overrides) {
    if (ov.isActive === false) continue;
    if (ov.expiresAt) {
      const expMs = new Date(ov.expiresAt).getTime();
      if (Number.isFinite(expMs) && expMs <= nowMs) continue;
    }
    const perm = String(ov.permissionKey || '').trim();
    if (!perm || perm === 'ALL') continue;
    if (ov.grantType === 'GRANT') {
      effective.add(perm);
    } else if (ov.grantType === 'REVOKE') {
      effective.delete(perm);
    }
  }

  return Array.from(effective).sort();
}

/**
 * Checks whether an effective permission list satisfies any of the required permissions.
 * Strictly ignores any synthetic 'ALL' placeholder token.
 */
export function hasEffectivePermission(
  effectivePermissions: readonly string[] | undefined | null,
  requiredPermission: string | readonly string[]
): boolean {
  if (!Array.isArray(effectivePermissions) || effectivePermissions.length === 0) {
    return false;
  }
  const cleanSet = new Set(
    effectivePermissions.map((p) => String(p || '').trim()).filter((p) => p.length > 0 && p !== 'ALL')
  );
  if (cleanSet.size === 0) return false;

  const targets = Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission];
  for (const target of targets) {
    if (cleanSet.has(target)) return true;
    const aliases = PERMISSION_ALIASES[target];
    if (aliases && aliases.some((a) => cleanSet.has(a))) {
      return true;
    }
  }
  return false;
}
