export declare const RATE_CHART_PERMISSIONS: readonly ["VIEW_RATE_CHARTS", "CREATE_RATE_CHART", "EDIT_RATE_CHART", "SUBMIT_RATE_CHART", "APPROVE_RATE_CHART", "PUBLISH_RATE_CHART", "MANAGE_RATE_CHART_PERMISSIONS"];
export type RateChartPermission = (typeof RATE_CHART_PERMISSIONS)[number];
export declare const BUYER_PERMISSIONS: readonly ["buyer:profile:read", "buyer:profile:update", "buyer:catalog:read", "buyer:address:manage", "buyer:orders:create", "buyer:orders:read", "buyer:subscription:manage", "buyer:support:create"];
export type BuyerPermission = (typeof BUYER_PERMISSIONS)[number];
export declare const STORE_PERMISSIONS: readonly ["dairy_store:read", "dairy_store:manage", "dairy_orders:read", "dairy_orders:manage", "central_store:read", "central_store:manage", "central_orders:read", "central_orders:manage"];
export type StorePermission = (typeof STORE_PERMISSIONS)[number];
export declare const CORE_DAIRY_PERMISSIONS: readonly ["VIEW_RATE_CHARTS", "CREATE_RATE_CHART", "EDIT_RATE_CHART", "SUBMIT_RATE_CHART", "APPROVE_RATE_CHART", "PUBLISH_RATE_CHART", "MANAGE_RATE_CHART_PERMISSIONS", "rate_charts:read", "rate_charts:manage", "buyer:profile:read", "buyer:profile:update", "buyer:catalog:read", "buyer:address:manage", "buyer:orders:create", "buyer:orders:read", "buyer:subscription:manage", "buyer:support:create", "dairy_store:read", "dairy_store:manage", "dairy_orders:read", "dairy_orders:manage", "central_store:read", "central_store:manage", "central_orders:read", "central_orders:manage", "dairy:read_staff", "dairy:manage_staff", "MANAGE_STAFF", "MANAGE_DAIRY_SALES_RATES", "MANAGE_SNF_FORMULA", "collections:intake", "collections:read", "collections:adjust", "sessions:manage", "sales:milk_debit", "sales:read", "sales:retail", "sales:return", "dispatch:read", "dispatch:manage", "dispatch:settle", "customers:read", "customers:buyer_read", "customers:buyer_manage", "customers:register_provisional", "customers:reconcile", "customers:approve", "customers:update", "customers:delete", "customers:identify_face", "customers:identify_rfid", "customers:identify_manual", "biometrics:manage", "rfid:manage", "rfid:manage_dairy_debit_cards", "ledger:read", "ledger:adjustment", "advances:read", "advances:request", "advances:approve", "advances:disburse", "advances:recover", "billing:read", "billing:manage", "payouts:maker", "payouts:approve", "bonus:read", "bonus:manage", "bonus:approve", "bonus:post", "accounts:cashbook_read", "accounts:cashbook_manage", "expenses:manage", "feed:manage", "feed:sale", "devices:read", "devices:manage", "reports:dairy_read", "helpdesk:read", "helpdesk:create", "helpdesk:manage", "audit:read", "settings:manage", "platform:admin", "dairies:read", "dairies:manage", "admins:manage", "hardware:read", "hardware:manage", "amc:read", "amc:manage", "policies:read", "policies:manage", "monitoring:read", "alerts:manage", "support:access", "support:access_readonly", "reports:platform_read", "system:monitor"];
export type CanonicalPermission = (typeof CORE_DAIRY_PERMISSIONS)[number];
export interface PermissionCatalogItem {
    key: CanonicalPermission;
    label: string;
    description: string;
    category: 'RATE_CHARTS' | 'CUSTOMERS' | 'COLLECTIONS' | 'RFID_BIOMETRICS' | 'ACCOUNTS' | 'STAFF_GOVERNANCE';
    makerCheckerRole?: 'VIEWER' | 'MAKER' | 'CHECKER' | 'PUBLISHER' | 'ADMIN';
    assignableToDairyStaff: boolean;
}
export declare const DAIRY_STAFF_PERMISSION_CATALOG: readonly PermissionCatalogItem[];
export declare const UNIFIED_ROLE_DEFAULT_PERMISSIONS: Record<string, readonly string[]>;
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
export declare function normalizeRoleKey(role?: string | null): string;
export declare function getDefaultPermissionsForRole(role?: string | null): string[];
/**
 * Resolves effective permissions from base role defaults + active DB overrides.
 * Expired overrides are ignored deterministically. Never emits 'ALL'.
 */
export declare function resolveEffectivePermissions(role?: string | null, overrides?: readonly StaffPermissionOverride[], nowMs?: number): string[];
/**
 * Checks whether an effective permission list satisfies any of the required permissions.
 * Strictly ignores any synthetic 'ALL' placeholder token.
 */
export declare function hasEffectivePermission(effectivePermissions: readonly string[] | undefined | null, requiredPermission: string | readonly string[]): boolean;
//# sourceMappingURL=permissions.d.ts.map