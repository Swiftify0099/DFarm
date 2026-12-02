import { type PermissionAuditEntryDTO, type StaffPermissionGrantDTO, type StaffPermissionOverride } from '@dfarm/shared-types';
export declare function getCombinedRoleDefaults(role?: string | null): string[];
export declare function evaluatePermissionSet(role?: string | null, overrides?: readonly StaffPermissionOverride[]): string[];
export declare function checkEffectivePermission(role: string | undefined, effectivePermissions: readonly string[] | undefined, requiredPermission: string): boolean;
export declare class PermissionService {
    getCatalog(): readonly import("@dfarm/shared-types").PermissionCatalogItem[];
    getUserOverrides(organizationId: string, userId: string): Promise<StaffPermissionGrantDTO[]>;
    getUserEffectivePermissions(params: {
        userId: string;
        organizationId?: string | null;
        role: string;
    }): Promise<{
        roleDefaults: string[];
        overrides: StaffPermissionGrantDTO[];
        effectivePermissions: string[];
    }>;
    grantOrRevokePermission(params: {
        organizationId: string;
        targetUserId: string;
        actorUserId: string;
        actorRole: string;
        permissionKey: string;
        grantType: 'GRANT' | 'REVOKE';
        reason: string;
        expiresAt?: string | null;
    }): Promise<{
        roleDefaults: string[];
        overrides: StaffPermissionGrantDTO[];
        effectivePermissions: string[];
    }>;
    getPermissionAuditTrail(organizationId: string, targetUserId?: string): Promise<PermissionAuditEntryDTO[]>;
}
export declare const permissionService: PermissionService;
//# sourceMappingURL=PermissionService.d.ts.map