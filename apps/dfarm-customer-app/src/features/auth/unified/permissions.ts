import type { TranslationKey } from '../../i18n/useCustomerLanguage';

/**
 * Authoritative DDFarm mobile permission evaluator & role-aware navigation catalog.
 *
 * Parity sources (read-only alignment, zero backend modifications):
 * - packages/shared-types/src/permissions.ts (PERMISSION_ALIASES, UNIFIED_ROLE_DEFAULT_PERMISSIONS, hasEffectivePermission, normalizeRoleKey)
 * - services/backend/src/application/services/PermissionService.ts (LEGACY_ROLE_COMPAT_TOKENS, checkEffectivePermission)
 *
 * Security invariants:
 * - Server-issued `session.permissions` is the ONLY authority for granting access.
 * - Never infer or grant permissions based on a role label (including OWNER, DAIRY_ADMIN, BRANCH_MANAGER, or custom roles).
 * - Missing, empty, or unknown permissions always default to DENY (`false`).
 * - Synthetic `'ALL'` or `'*'` tokens are strictly ignored.
 */

export const FORBIDDEN_MOBILE_ROLES = new Set(['SUPER_ADMIN', 'PLATFORM_OPERATOR']);

export const FARMER_ROLES = new Set(['FARMER_CUSTOMER', 'GUEST_FARMER']);

export const BUYER_ROLES = new Set(['MILK_BUYER']);

export const BUYER_PERMISSION_KEYS = [
  'buyer:profile:read',
  'buyer:profile:update',
  'buyer:catalog:read',
  'buyer:address:manage',
  'buyer:orders:create',
  'buyer:orders:read',
  'buyer:subscription:manage',
  'buyer:support:create',
] as const;

export const KNOWN_DAIRY_STAFF_ROLES = [
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'CENTER_MANAGER',
  'BRANCH_MANAGER',
  'SUPERVISOR',
  'COLLECTION_OPERATOR',
  'ACCOUNTANT',
  'INVENTORY_MANAGER',
  'REGISTRATION_OFFICER',
] as const;

export type KnownDairyStaffRole = (typeof KNOWN_DAIRY_STAFF_ROLES)[number];

/**
 * Exact parity copy of PERMISSION_ALIASES from packages/shared-types/src/permissions.ts.
 */
export const PERMISSION_ALIASES: Record<string, readonly string[]> = {
  VIEW_RATE_CHARTS: ['rate_charts:read', 'rate_charts:manage'],
  'rate_charts:read': [
    'VIEW_RATE_CHARTS',
    'CREATE_RATE_CHART',
    'EDIT_RATE_CHART',
    'SUBMIT_RATE_CHART',
    'APPROVE_RATE_CHART',
    'PUBLISH_RATE_CHART',
    'rate_charts:manage',
  ],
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

const FULL_DAIRY_ADMIN_REFERENCE: readonly string[] = [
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
  'devices:read',
  'devices:manage',
  'reports:dairy_read',
  'helpdesk:read',
  'helpdesk:create',
  'helpdesk:manage',
  'audit:read',
  'settings:manage',
];

/**
 * Read-only reference snapshot of backend combined defaults (`UNIFIED_ROLE_DEFAULT_PERMISSIONS` +
 * `LEGACY_ROLE_COMPAT_TOKENS` in `PermissionService.ts`) used strictly for UI role-grouping
 * verification tests and diagnostics. NEVER used as a runtime fallback grant.
 */
export const BACKEND_ROLE_DEFAULT_PERMISSIONS_REFERENCE: Record<string, readonly string[]> = {
  PRIMARY_DAIRY_ADMIN: [
    ...FULL_DAIRY_ADMIN_REFERENCE,
    'dairy:manage_config',
    'customers:reject',
    'sessions:open',
    'sessions:close',
    'sessions:active',
    'sessions:audit',
    'feed:read',
    'feed:sell',
    'collections:view_all',
    'policies:rate_read',
    'policies:fat_snf_read',
  ],
  DAIRY_OWNER: [
    ...FULL_DAIRY_ADMIN_REFERENCE,
    'dairy:manage_config',
    'customers:reject',
    'sessions:open',
    'sessions:close',
    'sessions:active',
    'sessions:audit',
    'feed:read',
    'feed:sell',
    'collections:view_all',
    'policies:rate_read',
    'policies:fat_snf_read',
  ],
  DAIRY_ADMIN: [
    ...FULL_DAIRY_ADMIN_REFERENCE.filter((p) => p !== 'MANAGE_RATE_CHART_PERMISSIONS'),
    'customers:reject',
    'sessions:read',
    'sessions:open',
    'sessions:close',
    'sessions:active',
    'sessions:audit',
    'feed:read',
    'feed:sell',
    'collections:view_all',
    'policies:rate_read',
    'policies:fat_snf_read',
  ],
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
    'sessions:read',
    'sessions:open',
    'sessions:close',
    'sessions:active',
    'sessions:audit',
    'feed:read',
    'feed:sell',
    'collections:view_all',
    'policies:rate_read',
    'policies:fat_snf_read',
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
    'sessions:active',
    'sessions:audit',
    'collections:review_exceptions',
    'collections:view_session',
    'hardware:kiosk_read',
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
    'sessions:open',
    'sessions:close',
    'sessions:active',
    'collections:view_session',
    'hardware:kiosk_read',
    'feed:read',
    'feed:sell',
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
    'feed:read',
    'feed:sell',
  ],
  INVENTORY_MANAGER: [
    'customers:read',
    'feed:manage',
    'feed:sale',
    'accounts:cashbook_read',
    'reports:dairy_read',
    'helpdesk:read',
    'helpdesk:create',
    'feed:read',
    'feed:sell',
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
    'customers:reject',
  ],
  // BRANCH_MANAGER & custom roles receive ZERO implicit client defaults; permissions come from DB grants.
  BRANCH_MANAGER: [],
};

export function normalizeRoleKey(role?: string | null): string {
  const clean = String(role || '').trim().toUpperCase();
  if (clean === 'SHIFT_SUPERVISOR') return 'SUPERVISOR';
  return clean;
}

export function isForbiddenMobileRole(role?: string | null): boolean {
  const norm = normalizeRoleKey(role);
  return norm.length > 0 && FORBIDDEN_MOBILE_ROLES.has(norm);
}

export function isFarmerRole(role?: string | null): boolean {
  const norm = normalizeRoleKey(role);
  return norm.length > 0 && FARMER_ROLES.has(norm);
}

export function isBuyerRole(role?: string | null): boolean {
  const norm = normalizeRoleKey(role);
  return norm.length > 0 && BUYER_ROLES.has(norm);
}

export function isKnownStaffRole(role?: string | null): boolean {
  const norm = normalizeRoleKey(role);
  return (KNOWN_DAIRY_STAFF_ROLES as readonly string[]).includes(norm);
}

/**
 * Checks whether server-issued `effectivePermissions` satisfy at least one required permission.
 * Aligns deterministically with `hasEffectivePermission` + `checkEffectivePermission` (`category:*`)
 * while rejecting `'ALL'`, `'*'`, empty lists, and missing targets.
 */
export function hasEffectivePermission(
  effectivePermissions: readonly string[] | undefined | null,
  requiredPermission: string | readonly string[]
): boolean {
  if (!Array.isArray(effectivePermissions) || effectivePermissions.length === 0) {
    return false;
  }

  const cleanSet = new Set(
    effectivePermissions
      .map((p) => String(p || '').trim())
      .filter((p) => p.length > 0 && p !== 'ALL' && p !== '*')
  );

  if (cleanSet.size === 0) {
    return false;
  }

  const rawTargets = Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission];
  const targets = rawTargets
    .map((t) => String(t || '').trim())
    .filter((t) => t.length > 0 && t !== 'ALL' && t !== '*');

  if (targets.length === 0) {
    return false;
  }

  for (const target of targets) {
    if (cleanSet.has(target)) {
      return true;
    }

    const aliases = PERMISSION_ALIASES[target];
    if (aliases && aliases.some((alias) => cleanSet.has(alias))) {
      return true;
    }

    // Category-level wildcard parity with PermissionService.checkEffectivePermission (e.g., `collections:*`)
    const colonIdx = target.indexOf(':');
    if (colonIdx > 0) {
      const category = target.slice(0, colonIdx);
      if (category && cleanSet.has(`${category}:*`)) {
        return true;
      }
    }
  }

  return false;
}

export function hasAllEffectivePermissions(
  effectivePermissions: readonly string[] | undefined | null,
  requiredPermissions: readonly string[]
): boolean {
  if (!Array.isArray(requiredPermissions) || requiredPermissions.length === 0) {
    return false;
  }
  return requiredPermissions.every((perm) => hasEffectivePermission(effectivePermissions, perm));
}

export type StaffModuleId =
  | 'milk-collection'
  | 'farmers'
  | 'billing-payments'
  | 'advances'
  | 'ledger'
  | 'bonus-incentives'
  | 'stock-inventory'
  | 'dairy-store'
  | 'retail-dispatch'
  | 'reports'
  | 'rate-charts'
  | 'biometrics-rfid'
  | 'support'
  | 'settings';

export type StaffTabId = 'home' | 'analytics' | 'scan' | 'notifications' | 'more';

export type StaffTone = 'forest' | 'blue' | 'green' | 'violet' | 'amber' | 'teal' | 'rose' | 'orange' | 'brass';

export type StaffNavModulePhaseStatus = 'IMPLEMENTED' | 'GATE_4_5_SHELL';

export interface StaffNavModuleSpec {
  id: StaffModuleId;
  titleKey: TranslationKey;
  subtitleKey: TranslationKey;
  route: string;
  tone: StaffTone;
  requiredAnyPermissions: readonly string[];
  phaseStatus: StaffNavModulePhaseStatus;
  group: 'OPERATIONS' | 'FINANCE' | 'STOCK_SALES' | 'SERVICE';
}

export const STAFF_MODULES: readonly StaffNavModuleSpec[] = [
  {
    id: 'milk-collection',
    titleKey: 'modMilkCollectionTitle',
    subtitleKey: 'modMilkCollectionDesc',
    route: '/(staff)/module/milk-collection',
    tone: 'blue',
    requiredAnyPermissions: [
      'collections:intake',
      'collections:create_milk_intake',
      'collections:read',
      'collections:adjust',
      'collections:view_all',
      'collections:view_session',
      'sessions:manage',
      'sessions:open',
      'sessions:active',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'OPERATIONS',
  },
  {
    id: 'farmers',
    titleKey: 'modFarmersTitle',
    subtitleKey: 'modFarmersDesc',
    route: '/(staff)/module/farmers',
    tone: 'orange',
    requiredAnyPermissions: [
      'customers:read',
      'customers:register_provisional',
      'customers:reconcile',
      'customers:approve',
      'customers:update',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'OPERATIONS',
  },
  {
    id: 'biometrics-rfid',
    titleKey: 'modBiometricsRfidTitle',
    subtitleKey: 'modBiometricsRfidDesc',
    route: '/(staff)/module/biometrics-rfid',
    tone: 'forest',
    requiredAnyPermissions: [
      'biometrics:manage',
      'rfid:manage',
      'rfid:manage_dairy_debit_cards',
      'customers:identify_face',
      'customers:identify_rfid',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'OPERATIONS',
  },
  {
    id: 'billing-payments',
    titleKey: 'modBillingTitle',
    subtitleKey: 'modBillingDesc',
    route: '/(staff)/module/billing-payments',
    tone: 'green',
    requiredAnyPermissions: ['billing:read', 'billing:manage', 'payouts:maker', 'payouts:approve'],
    phaseStatus: 'IMPLEMENTED',
    group: 'FINANCE',
  },
  {
    id: 'advances',
    titleKey: 'modAdvancesTitle',
    subtitleKey: 'modAdvancesDesc',
    route: '/(staff)/module/advances',
    tone: 'forest',
    requiredAnyPermissions: [
      'advances:read',
      'advances:request',
      'advances:approve',
      'advances:disburse',
      'advances:recover',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'FINANCE',
  },
  {
    id: 'ledger',
    titleKey: 'modLedgerTitle',
    subtitleKey: 'modLedgerDesc',
    route: '/(staff)/module/ledger',
    tone: 'blue',
    requiredAnyPermissions: [
      'ledger:adjustment',
      'accounts:cashbook_read',
      'accounts:cashbook_manage',
      'expenses:manage',
      'billing:read',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'FINANCE',
  },
  {
    id: 'bonus-incentives',
    titleKey: 'modBonusTitle',
    subtitleKey: 'modBonusDesc',
    route: '/(staff)/module/bonus-incentives',
    tone: 'rose',
    requiredAnyPermissions: ['bonus:read', 'bonus:manage', 'bonus:approve', 'bonus:post'],
    phaseStatus: 'IMPLEMENTED',
    group: 'FINANCE',
  },
  {
    id: 'stock-inventory',
    titleKey: 'modStockTitle',
    subtitleKey: 'modStockDesc',
    route: '/(staff)/module/stock-inventory',
    tone: 'teal',
    requiredAnyPermissions: ['feed:manage'],
    phaseStatus: 'IMPLEMENTED',
    group: 'STOCK_SALES',
  },
  {
    id: 'dairy-store',
    titleKey: 'modDairyStoreTitle',
    subtitleKey: 'modDairyStoreDesc',
    route: '/(staff)/module/dairy-store',
    tone: 'forest',
    requiredAnyPermissions: ['dairy_store:read', 'dairy_store:manage'],
    phaseStatus: 'IMPLEMENTED',
    group: 'STOCK_SALES',
  },
  {
    id: 'retail-dispatch',
    titleKey: 'modDispatchTitle',
    subtitleKey: 'modDispatchDesc',
    route: '/(staff)/module/retail-dispatch',
    tone: 'amber',
    requiredAnyPermissions: [
      'sales:read',
      'sales:retail',
      'sales:return',
      'sales:milk_debit',
      'dispatch:read',
      'dispatch:manage',
      'dispatch:settle',
      'feed:sale',
      'feed:sell',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'STOCK_SALES',
  },
  {
    id: 'rate-charts',
    titleKey: 'modRateChartsTitle',
    subtitleKey: 'modRateChartsDesc',
    route: '/(staff)/module/rate-charts',
    tone: 'brass',
    requiredAnyPermissions: [
      'VIEW_RATE_CHARTS',
      'rate_charts:read',
      'rate_charts:manage',
      'CREATE_RATE_CHART',
      'EDIT_RATE_CHART',
      'SUBMIT_RATE_CHART',
      'APPROVE_RATE_CHART',
      'PUBLISH_RATE_CHART',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'OPERATIONS',
  },
  {
    id: 'reports',
    titleKey: 'modReportsTitle',
    subtitleKey: 'modReportsDesc',
    route: '/(staff)/analytics',
    tone: 'violet',
    requiredAnyPermissions: ['reports:dairy_read', 'reports:read', 'audit:read'],
    phaseStatus: 'IMPLEMENTED',
    group: 'SERVICE',
  },
  {
    id: 'support',
    titleKey: 'modSupportTitle',
    subtitleKey: 'modSupportDesc',
    route: '/(staff)/support',
    tone: 'violet',
    requiredAnyPermissions: ['helpdesk:read', 'helpdesk:create', 'helpdesk:manage'],
    phaseStatus: 'IMPLEMENTED',
    group: 'SERVICE',
  },
  {
    id: 'settings',
    titleKey: 'modSettingsTitle',
    subtitleKey: 'modSettingsDesc',
    route: '/(staff)/module/settings',
    tone: 'forest',
    requiredAnyPermissions: [
      'dairy:read_staff',
      'dairy:manage_staff',
      'MANAGE_STAFF',
      'MANAGE_RATE_CHART_PERMISSIONS',
      'MANAGE_DAIRY_SALES_RATES',
      'MANAGE_SNF_FORMULA',
      'settings:manage',
      'dairy:manage_config',
      'devices:manage',
    ],
    phaseStatus: 'IMPLEMENTED',
    group: 'SERVICE',
  },
];

const MODULE_MAP = new Map<string, StaffNavModuleSpec>(STAFF_MODULES.map((m) => [m.id, m]));

export interface StaffTabSpec {
  id: StaffTabId;
  routeName: 'index' | 'analytics' | 'scan' | 'notifications' | 'more';
  titleKey: TranslationKey;
  requiredAnyPermissions: readonly string[] | null;
}

export const ANALYTICS_TAB_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'reports:read',
  'audit:read',
];

export const SCAN_ACTION_TAB_PERMISSIONS: readonly string[] = [
  'collections:intake',
  'collections:create_milk_intake',
  'sessions:manage',
  'sessions:open',
  'sales:milk_debit',
  'collections:record_dairy_sale',
  'customers:identify_face',
  'customers:identify_rfid',
  'customers:identify_manual',
  'biometrics:manage',
  'rfid:manage',
];

export const STAFF_BOTTOM_TABS: readonly StaffTabSpec[] = [
  {
    id: 'home',
    routeName: 'index',
    titleKey: 'tabHome',
    requiredAnyPermissions: null,
  },
  {
    id: 'analytics',
    routeName: 'analytics',
    titleKey: 'tabAnalytics',
    requiredAnyPermissions: ANALYTICS_TAB_PERMISSIONS,
  },
  {
    id: 'scan',
    routeName: 'scan',
    titleKey: 'tabScan',
    requiredAnyPermissions: SCAN_ACTION_TAB_PERMISSIONS,
  },
  {
    id: 'notifications',
    routeName: 'notifications',
    titleKey: 'tabNotifications',
    requiredAnyPermissions: null,
  },
  {
    id: 'more',
    routeName: 'more',
    titleKey: 'tabMore',
    requiredAnyPermissions: null,
  },
];

export function getStaffModuleSpec(moduleId: string | undefined | null): StaffNavModuleSpec | null {
  if (!moduleId) return null;
  return MODULE_MAP.get(String(moduleId).trim().toLowerCase()) || null;
}

export function canAccessStaffModule(
  effectivePermissions: readonly string[] | undefined | null,
  moduleId: string | undefined | null
): boolean {
  const spec = getStaffModuleSpec(moduleId);
  if (!spec) return false;
  return hasEffectivePermission(effectivePermissions, spec.requiredAnyPermissions);
}

export function getVisibleStaffModules(
  effectivePermissions: readonly string[] | undefined | null
): StaffNavModuleSpec[] {
  return STAFF_MODULES.filter((mod) =>
    hasEffectivePermission(effectivePermissions, mod.requiredAnyPermissions)
  );
}

export function canAccessStaffTab(
  effectivePermissions: readonly string[] | undefined | null,
  tabId: StaffTabId
): boolean {
  const spec = STAFF_BOTTOM_TABS.find((t) => t.id === tabId);
  if (!spec) return false;
  if (!spec.requiredAnyPermissions) return true;
  return hasEffectivePermission(effectivePermissions, spec.requiredAnyPermissions);
}

export function getVisibleStaffTabs(
  effectivePermissions: readonly string[] | undefined | null
): StaffTabSpec[] {
  return STAFF_BOTTOM_TABS.filter((tab) => canAccessStaffTab(effectivePermissions, tab.id));
}

/**
 * Exact backend authorization requirement for `GET /api/v1/dashboard/metrics`
 * (`services/backend/src/presentation/routes/dashboard.routes.ts` line 274).
 */
export const DASHBOARD_METRICS_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'dairy:read_staff',
  'collections:view_all',
  'billing:read',
];

/**
 * Exact backend authorization requirement for `GET /api/v1/collections/sessions`
 * (`services/backend/src/presentation/routes/collections.routes.ts` line 69).
 * Note: Because the backend endpoint returns all sessions across the organization without
 * center filtering, frontend calls must also require `canReadOrgShiftSessionsList` AND
 * verified organization-wide data scope.
 */
export const SHIFT_SESSIONS_READ_PERMISSIONS: readonly string[] = [
  'collections:view_all',
  'collections:view_session',
  'sessions:active',
  'sessions:read',
  'sessions:manage',
];

/**
 * Organization-wide shift session list permission (`GET /api/v1/collections/sessions`).
 * Holding `sessions:manage`, `sessions:active`, or `collections:view_session` alone
 * must NOT query the org-wide session list.
 */
export const ORG_SHIFT_SESSIONS_LIST_PERMISSIONS: readonly string[] = [
  'collections:view_all',
];

export function canAccessDashboardMetrics(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, DASHBOARD_METRICS_PERMISSIONS);
}

export function canReadShiftSessions(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, SHIFT_SESSIONS_READ_PERMISSIONS);
}

export function canReadOrgShiftSessionsList(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, ORG_SHIFT_SESSIONS_LIST_PERMISSIONS);
}

export type OwnerCommandTileKey =
  | 'milk-collection'
  | 'billing-payments'
  | 'reports'
  | 'farmers'
  | 'advances'
  | 'stock-inventory'
  | 'dairy-store'
  | 'bonus-incentives'
  | 'support'
  | 'retail-dispatch'
  | 'settings'
  | 'ledger'
  | 'help-center';

export interface OwnerCommandTileSpec {
  key: OwnerCommandTileKey;
  permissionModuleId: StaffModuleId;
  titleKey: TranslationKey;
  route: string;
  tone: StaffTone;
}

/**
 * Twelve Owner Command Center modules in exact Phase 3 prototype composition order.
 * Every tile enforces server-issued permissions against its underlying module spec
 * and routes strictly through guarded Gate 4.2 destinations.
 */
export const OWNER_COMMAND_TILES: readonly OwnerCommandTileSpec[] = [
  {
    key: 'milk-collection',
    permissionModuleId: 'milk-collection',
    titleKey: 'modMilkCollectionTitle',
    route: '/(staff)/module/milk-collection',
    tone: 'blue',
  },
  {
    key: 'billing-payments',
    permissionModuleId: 'billing-payments',
    titleKey: 'modBillingTitle',
    route: '/(staff)/module/billing-payments',
    tone: 'green',
  },
  {
    key: 'reports',
    permissionModuleId: 'reports',
    titleKey: 'modReportsTitle',
    route: '/(staff)/analytics',
    tone: 'violet',
  },
  {
    key: 'farmers',
    permissionModuleId: 'farmers',
    titleKey: 'modFarmersTitle',
    route: '/(staff)/module/farmers',
    tone: 'orange',
  },
  {
    key: 'advances',
    permissionModuleId: 'advances',
    titleKey: 'modAdvancesTitle',
    route: '/(staff)/module/advances',
    tone: 'green',
  },
  {
    key: 'stock-inventory',
    permissionModuleId: 'stock-inventory',
    titleKey: 'modStockTitle',
    route: '/(staff)/module/stock-inventory',
    tone: 'teal',
  },
  {
    key: 'bonus-incentives',
    permissionModuleId: 'bonus-incentives',
    titleKey: 'modBonusTitle',
    route: '/(staff)/module/bonus-incentives',
    tone: 'rose',
  },
  {
    key: 'support',
    permissionModuleId: 'support',
    titleKey: 'modSupportTitle',
    route: '/(staff)/support',
    tone: 'violet',
  },
  {
    key: 'retail-dispatch',
    permissionModuleId: 'retail-dispatch',
    titleKey: 'cmdTileDispatchTitle',
    route: '/(staff)/module/retail-dispatch',
    tone: 'amber',
  },
  {
    key: 'settings',
    permissionModuleId: 'settings',
    titleKey: 'modSettingsTitle',
    route: '/(staff)/module/settings',
    tone: 'forest',
  },
  {
    key: 'ledger',
    permissionModuleId: 'ledger',
    titleKey: 'cmdTileLedgerTitle',
    route: '/(staff)/module/ledger',
    tone: 'blue',
  },
  {
    key: 'help-center',
    permissionModuleId: 'support',
    titleKey: 'cmdTileHelpCenterTitle',
    route: '/(staff)/support',
    tone: 'teal',
  },
];

export function getVisibleOwnerCommandTiles(
  effectivePermissions: readonly string[] | undefined | null
): OwnerCommandTileSpec[] {
  return OWNER_COMMAND_TILES.filter((tile) =>
    canAccessStaffModule(effectivePermissions, tile.permissionModuleId)
  );
}

export function getRoleDisplayTranslationKey(role?: string | null): TranslationKey {
  switch (normalizeRoleKey(role)) {
    case 'PRIMARY_DAIRY_ADMIN':
    case 'DAIRY_OWNER':
      return 'roleOwnerLabel';
    case 'DAIRY_ADMIN':
      return 'roleDairyAdminLabel';
    case 'CENTER_MANAGER':
      return 'roleCenterManagerLabel';
    case 'BRANCH_MANAGER':
      return 'roleBranchManagerLabel';
    case 'SUPERVISOR':
      return 'roleSupervisorLabel';
    case 'ACCOUNTANT':
      return 'roleAccountantLabel';
    case 'COLLECTION_OPERATOR':
      return 'roleCollectionOperatorLabel';
    case 'INVENTORY_MANAGER':
      return 'roleInventoryManagerLabel';
    case 'REGISTRATION_OFFICER':
      return 'roleRegistrationOfficerLabel';
    case 'MILK_BUYER':
      return 'roleMilkBuyerLabel';
    default:
      return 'roleCustomStaffLabel';
  }
}

export type StaffHomeVariant =
  | 'OWNER'
  | 'MANAGER'
  | 'SUPERVISOR'
  | 'ACCOUNTANT'
  | 'OPERATOR'
  | 'INVENTORY'
  | 'REGISTRATION'
  | 'CUSTOM';

/**
 * Resolves only the visual presentation preset for `(staff)/index`.
 * Never grants or implies any backend API or module permissions.
 */
export function resolveStaffHomeVariant(role?: string | null): StaffHomeVariant {
  switch (normalizeRoleKey(role)) {
    case 'PRIMARY_DAIRY_ADMIN':
    case 'DAIRY_OWNER':
      return 'OWNER';
    case 'DAIRY_ADMIN':
    case 'CENTER_MANAGER':
      return 'MANAGER';
    case 'SUPERVISOR':
      return 'SUPERVISOR';
    case 'ACCOUNTANT':
      return 'ACCOUNTANT';
    case 'COLLECTION_OPERATOR':
      return 'OPERATOR';
    case 'INVENTORY_MANAGER':
      return 'INVENTORY';
    case 'REGISTRATION_OFFICER':
      return 'REGISTRATION';
    default:
      return 'CUSTOM';
  }
}

/**
 * Exact backend authorization for `GET /api/v1/collections/sessions/active`
 * (`services/backend/src/presentation/routes/collections.routes.ts` line 154).
 */
export const ACTIVE_SESSION_READ_PERMISSIONS: readonly string[] = [
  'sessions:active',
  'sessions:open',
  'collections:view_session',
  'collections:view_all',
];

/**
 * Exact backend authorization for `GET /api/v1/reports/cash-bank-book`
 * (`services/backend/src/presentation/routes/reports.routes.ts` line 988).
 */
export const CASH_BANK_BOOK_READ_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'accounts:cashbook_read',
  'billing:read',
];

/**
 * Exact backend authorization for `GET /api/v1/payments/batches`
 * (`services/backend/src/presentation/routes/payments.routes.ts` line 383).
 */
export const PAYMENT_BATCHES_READ_PERMISSIONS: readonly string[] = [
  'billing:read',
  'billing:manage',
];

/**
 * Exact backend authorization for `GET /api/v1/ledger/advances/report`
 * (`services/backend/src/presentation/routes/ledger.routes.ts` line 371).
 */
export const ADVANCES_REPORT_READ_PERMISSIONS: readonly string[] = [
  'advances:read',
  'reports:dairy_read',
  'billing:read',
];

/**
 * Exact backend authorization for `GET /api/v1/feed/products`
 * (`services/backend/src/presentation/routes/feed.routes.ts` line 247).
 */
export const FEED_PRODUCTS_READ_PERMISSIONS: readonly string[] = [
  'feed:read',
  'feed:manage',
  'feed:sell',
  'feed:sale',
  'feed:view_own',
];

/**
 * Exact backend authorization for `GET /api/v1/feed/financial-summary`
 * (`services/backend/src/presentation/routes/feed.routes.ts` line 3573).
 */
export const FEED_FINANCIAL_SUMMARY_READ_PERMISSIONS: readonly string[] = [
  'feed:read',
  'feed:manage',
];

/**
 * Exact backend authorization for `GET /api/v1/customers/pending`
 * (`services/backend/src/presentation/routes/customers.routes.ts` line 1152).
 */
export const CUSTOMERS_PENDING_READ_PERMISSIONS: readonly string[] = [
  'customers:read',
  'customers:approve',
];

/**
 * Exact backend authorization for `GET /api/v1/customers`
 * (`services/backend/src/presentation/routes/customers.routes.ts` line 150).
 */
export const CUSTOMERS_DIRECTORY_READ_PERMISSIONS: readonly string[] = [
  'customers:read',
  'customers:identify_face',
  'customers:identify_rfid',
  'customers:identify_manual',
];

export function canReadActiveSession(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, ACTIVE_SESSION_READ_PERMISSIONS);
}

export function canReadCashBankBook(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, CASH_BANK_BOOK_READ_PERMISSIONS);
}

export function canReadPaymentBatches(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, PAYMENT_BATCHES_READ_PERMISSIONS);
}

export function canReadAdvancesReport(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, ADVANCES_REPORT_READ_PERMISSIONS);
}

export function canReadFeedProducts(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, FEED_PRODUCTS_READ_PERMISSIONS);
}

export function canReadFeedFinancialSummary(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, FEED_FINANCIAL_SUMMARY_READ_PERMISSIONS);
}

export function canReadPendingCustomers(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, CUSTOMERS_PENDING_READ_PERMISSIONS);
}

export function canReadCustomerDirectory(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, CUSTOMERS_DIRECTORY_READ_PERMISSIONS);
}

/**
 * Exact backend authorization for `GET /api/v1/collections/transactions`
 * (`services/backend/src/presentation/routes/collections.routes.ts` line 1029).
 */
export const COLLECTION_TRANSACTIONS_READ_PERMISSIONS: readonly string[] = [
  'collections:view_all',
  'collections:view_session',
];

/**
 * Exact backend authorization for `GET /api/v1/bills` (staff organization billing read)
 * (`services/backend/src/presentation/routes/bills.routes.ts` line 60).
 */
export const STAFF_BILLS_READ_PERMISSIONS: readonly string[] = [
  'billing:read',
  'billing:manage',
];

/**
 * Exact backend authorization for `GET /api/v1/bonus/periods` & `/summary`
 * (`services/backend/src/presentation/routes/bonus.routes.ts` lines 148-266).
 */
export const BONUS_SUMMARY_READ_PERMISSIONS: readonly string[] = [
  'bonus:read',
  'bonus:manage',
  'reports:dairy_read',
];

/**
 * Exact backend authorization for `GET /api/v1/sales/retail/summary`
 * (`services/backend/src/presentation/routes/dairy-sales.routes.ts` line 471).
 */
export const RETAIL_SALES_SUMMARY_READ_PERMISSIONS: readonly string[] = [
  'sales:retail',
  'sales:read',
  'reports:dairy_read',
];

/**
 * Exact backend authorization for `GET /api/v1/sales/bulk-dispatch/summary`
 * (`services/backend/src/presentation/routes/dairy-sales.routes.ts` line 903).
 */
export const BULK_DISPATCH_SUMMARY_READ_PERMISSIONS: readonly string[] = [
  'dispatch:read',
  'dispatch:manage',
  'sales:read',
  'reports:dairy_read',
];

/**
 * Exact backend authorization for `GET /api/v1/rate-charts`
 * (`services/backend/src/presentation/routes/rate-charts.routes.ts` line 225).
 */
export const RATE_CHARTS_READ_PERMISSIONS: readonly string[] = [
  'VIEW_RATE_CHARTS',
  'rate_charts:read',
  'policies:rate_read',
  'collections:view_all',
  'collections:intake',
];

/**
 * Exact backend authorization for `GET /api/v1/reports/collections`
 * (`services/backend/src/presentation/routes/reports.routes.ts` line 74).
 */
export const COLLECTIONS_REPORT_READ_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'reports:read',
  'billing:read',
  'collections:view_all',
];

/**
 * Exact backend authorization for `GET /api/v1/reports/profit-loss`
 * (`services/backend/src/presentation/routes/reports.routes.ts` line 621).
 */
export const PROFIT_LOSS_REPORT_READ_PERMISSIONS: readonly string[] = [
  'reports:dairy_read',
  'reports:read',
  'billing:read',
  'billing:manage',
];

/**
 * Exact backend authorization for `GET /api/v1/support/analytics`
 * (`services/backend/src/presentation/routes/support.routes.ts` line 199).
 */
export const SUPPORT_ANALYTICS_READ_PERMISSIONS: readonly string[] = [
  'helpdesk:manage',
  'reports:dairy_read',
];

/**
 * Documented Gate 4.5 organization-wide restricted report endpoints lacking server-side
 * center filtering (`/reports/milk-sales`, `/farmer-outstanding`, `/staff-activity`, `/device-health`).
 */
export const ORG_WIDE_RESTRICTED_REPORTS: readonly {
  id: 'milk-sales' | 'farmer-outstanding' | 'staff-activity' | 'device-health';
  endpoint: string;
  requiredPermissions: readonly string[];
}[] = [
  {
    id: 'milk-sales',
    endpoint: '/api/v1/reports/milk-sales',
    requiredPermissions: ['reports:dairy_read', 'sales:read', 'dispatch:read'],
  },
  {
    id: 'farmer-outstanding',
    endpoint: '/api/v1/reports/farmer-outstanding',
    requiredPermissions: ['reports:dairy_read', 'billing:read', 'ledger:read'],
  },
  {
    id: 'staff-activity',
    endpoint: '/api/v1/reports/staff-activity',
    requiredPermissions: ['reports:dairy_read', 'audit:read', 'dairy:read_staff'],
  },
  {
    id: 'device-health',
    endpoint: '/api/v1/reports/device-health',
    requiredPermissions: ['reports:dairy_read', 'devices:read'],
  },
];

export function canReadCollectionTransactions(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, COLLECTION_TRANSACTIONS_READ_PERMISSIONS);
}

export function canReadStaffBills(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, STAFF_BILLS_READ_PERMISSIONS);
}

export function canReadBonusSummary(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, BONUS_SUMMARY_READ_PERMISSIONS);
}

export function canReadRetailSalesSummary(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, RETAIL_SALES_SUMMARY_READ_PERMISSIONS);
}

export function canReadBulkDispatchSummary(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, BULK_DISPATCH_SUMMARY_READ_PERMISSIONS);
}

export function canReadRateCharts(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, RATE_CHARTS_READ_PERMISSIONS);
}

export function canReadCollectionsReport(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, COLLECTIONS_REPORT_READ_PERMISSIONS);
}

export function canReadProfitLossReport(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, PROFIT_LOSS_REPORT_READ_PERMISSIONS);
}

export function canReadSupportAnalytics(
  effectivePermissions: readonly string[] | undefined | null
): boolean {
  return hasEffectivePermission(effectivePermissions, SUPPORT_ANALYTICS_READ_PERMISSIONS);
}

export interface StaffQuickTileDescriptor {
  key: OwnerCommandTileKey | 'biometrics-rfid';
  permissionModuleId: StaffModuleId;
  titleKey: TranslationKey;
  route: string;
  tone: StaffTone;
}

const BIOMETRICS_TILE_DESCRIPTOR: StaffQuickTileDescriptor = {
  key: 'biometrics-rfid',
  permissionModuleId: 'biometrics-rfid',
  titleKey: 'modBiometricsRfidTitle',
  route: '/(staff)/module/biometrics-rfid',
  tone: 'forest',
};

const QUICK_TILE_MAP = new Map<StaffQuickTileDescriptor['key'], StaffQuickTileDescriptor>([
  ...OWNER_COMMAND_TILES.map((t): [StaffQuickTileDescriptor['key'], StaffQuickTileDescriptor] => [
    t.key,
    t,
  ]),
  ['biometrics-rfid', BIOMETRICS_TILE_DESCRIPTOR],
]);

/**
 * Returns permission-verified quick tiles matching an ordered role preference list.
 */
export function getVisibleRoleQuickTiles(
  effectivePermissions: readonly string[] | undefined | null,
  preferredOrder: readonly StaffQuickTileDescriptor['key'][]
): StaffQuickTileDescriptor[] {
  const result: StaffQuickTileDescriptor[] = [];
  for (const key of preferredOrder) {
    const spec = QUICK_TILE_MAP.get(key);
    if (spec && canAccessStaffModule(effectivePermissions, spec.permissionModuleId)) {
      result.push(spec);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Phase 6 Operational Action Permission Helpers (server-issued permissions only)
// ---------------------------------------------------------------------------

export function canOpenShiftSession(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['sessions:open', 'sessions:manage']);
}

export function canCloseShiftSession(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['sessions:close', 'sessions:manage']);
}

export function canReopenShiftSession(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['sessions:audit', 'dairy:manage_config']);
}

export function canRecordMilkIntake(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['collections:intake', 'collections:create_milk_intake']);
}

export function canAdjustMilkCollection(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['collections:review_exceptions', 'sessions:manage', 'billing:manage']);
}

export function canApproveCustomers(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['customers:approve']);
}

export function canRejectCustomers(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['customers:approve', 'customers:reject']);
}

export function canUpdateCustomers(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['customers:update']);
}

export function canGenerateBills(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['billing:manage']);
}

export function canCancelBills(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['billing:manage']);
}

export function canManagePayments(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['billing:manage']);
}

export function canRequestAdvance(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['advances:request']);
}

export function canApproveAdvances(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['advances:approve']);
}

export function canDisburseAdvances(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['advances:disburse']);
}

export function canRecoverAdvances(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['advances:recover', 'advances:disburse']);
}

export function canManageCashBankBook(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['accounts:cashbook_manage', 'expenses:manage', 'billing:manage']);
}

export function canPostManualLedgerAdjustment(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['billing:manage']);
}

export function canManageBonus(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['bonus:manage', 'billing:manage']);
}

export function canApproveBonus(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['bonus:approve']);
}

export function canPostBonus(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['bonus:post', 'bonus:approve']);
}

export function canManageFeedInventory(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['feed:manage']);
}

export function canSellFeed(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['feed:sell', 'feed:sale', 'feed:manage']);
}

export function canManageRetailSales(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['sales:retail', 'sales:milk_debit', 'billing:manage']);
}

export function canRecordRetailPayment(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['sales:retail', 'billing:manage', 'accounts:cashbook_manage']);
}

export function canManageBulkDispatch(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['dispatch:manage']);
}

export function canSettleBulkDispatch(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['dispatch:settle', 'dispatch:manage', 'accounts:cashbook_manage']);
}

export function canManageDairySalesRates(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['MANAGE_DAIRY_SALES_RATES', 'settings:manage', 'rate_charts:manage', 'sales:manage_rates']);
}

export function canCreateRateChart(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['CREATE_RATE_CHART', 'rate_charts:manage']);
}

export function canEditRateChart(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['EDIT_RATE_CHART', 'rate_charts:manage']);
}

export function canSubmitRateChart(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['SUBMIT_RATE_CHART', 'rate_charts:manage']);
}

export function canApproveRateChart(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['APPROVE_RATE_CHART', 'rate_charts:manage']);
}

export function canPublishRateChart(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['PUBLISH_RATE_CHART', 'rate_charts:manage']);
}

export function canManageRfidCards(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['rfid:manage', 'customers:update']);
}

export function canLookupRfidCards(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['customers:identify_rfid', 'customers:read', 'rfid:manage']);
}

export function canReadDairyStaff(perms: readonly string[] | undefined | null): boolean {
  return hasEffectivePermission(perms, ['dairy:read_staff', 'dairy:manage_staff', 'MANAGE_STAFF']);
}
