import type pg from 'pg';
export declare const SYNTHETIC_FALLBACK_CENTER_ID = "00000000-0000-0000-0000-000000000002";
export interface QueryCapable {
    query<T extends pg.QueryResultRow = any>(text: string, params?: any[]): Promise<pg.QueryResult<T>>;
}
export interface MirroredTenantUser {
    id: string;
    organization_id: string | null;
    role: string | null;
    status: string;
}
/**
 * Ensures the authoritative organization record from control-plane exists in the tenant DB.
 */
export declare function ensureOrganizationInTenantDb(tenantDb: QueryCapable, organizationId: string): Promise<boolean>;
/**
 * Resolves an authoritative active centerId in the tenant database, ignoring stale/synthetic IDs
 * and mirroring an existing control-plane center into the tenant DB when missing.
 */
export declare function resolveAuthoritativeTenantCenterId(tenantDb: QueryCapable, organizationId: string, preferredCenterId?: string | null, options?: {
    allowOrgFirstFallback?: boolean;
}): Promise<string | null>;
/**
 * Ensures a verified control-plane staff user exists inside the tenant operational `users`
 * table before writing FK-constrained columns (`opening_operator_id`, `submitted_by`,
 * `approved_by`, `published_by`, etc.).
 */
export declare function ensureStaffActorInTenantDb(tenantDb: QueryCapable, organizationId: string, userId: string): Promise<MirroredTenantUser | null>;
//# sourceMappingURL=tenant-mirror.d.ts.map