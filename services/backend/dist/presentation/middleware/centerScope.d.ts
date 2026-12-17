import type { Request } from 'express';
import type { QueryCapable } from '../../infrastructure/database/tenant-mirror.js';
export interface ResolveStaffCenterScopeOptions {
    requestedCenterId?: unknown;
    requestedAll?: boolean;
    /** Require organization-wide authority; rejects any center-scoped caller with 403. */
    requireOrganizationWide?: boolean;
    /** Require explicit centerId query param for center-scoped callers on aggregate endpoints. */
    requireExplicitCenterForCenterScoped?: boolean;
    /** Permissions (any one satisfies) required when accessing as organization-wide staff. */
    requiredOrgPermissions?: readonly string[];
    /** Permissions (any one satisfies) required when accessing as center-scoped staff. */
    requiredCenterPermissions?: readonly string[];
    /** Allow SUPER_ADMIN (tenant-scoped or cross-tenant explicitly resolved). PLATFORM_OPERATOR stays blocked. */
    allowSuperAdmin?: boolean;
    /** Allow CUSTOMER (Farmer) callers on shared endpoints, pinned strictly to their own centerId. */
    allowCustomerSelfCenter?: boolean;
    /** Database client to verify explicit requested centers against dairy_centers. */
    db?: QueryCapable;
    /** Resolved tenant organization ID for the request. */
    organizationId?: string;
    /** Re-verify active center assignments against control/tenant DB inside the resolver. */
    verifyDbAssignments?: boolean;
}
export interface ResolvedCenterScope {
    isOrganizationWide: boolean;
    /** Non-null when scoped to a single specific center. */
    effectiveCenterId: string | null;
    /** Authoritative center IDs for center-scoped SQL IN filters; empty only when isOrganizationWide === true. */
    allowedCenterIds: string[];
    /** Validated explicit centerId from query/body if supplied, else null. */
    requestedCenterId: string | null;
}
export declare function isValidUuid(value: unknown): value is string;
export declare function parseRequestedCenterParam(rawCenterId: unknown, explicitAll?: boolean): {
    requestedAll: boolean;
    requestedCenterId: string | null;
};
export declare function hasEffectiveStaffPermission(user: Request['user'] | undefined, requiredPermissions: readonly string[]): boolean;
/**
 * Verifies against the authoritative dairy_centers table that a centerId exists,
 * belongs to the caller's organization, and is ACTIVE.
 */
export declare function verifyCenterBelongsToOrg(centerId: string, organizationId: string, db?: QueryCapable): Promise<boolean>;
/**
 * Builds a parameterized SQL `IN (...)` predicate compatible with both PostgreSQL
 * and pg-mem. Fails closed (`1 = 0`) if `values` is empty.
 */
export declare function buildSqlInClause(columnExpr: string, values: readonly string[], params: unknown[], castSuffix?: string): string;
/**
 * Authoritative server-side center authorization and scope resolver.
 * Never trusts client-provided centerId without verifying against server-issued
 * staff center assignments (or tenant center ownership for org-wide callers).
 * Fails closed on unknown roles, missing assignments, revoked assignments, or
 * missing server-issued permissions.
 */
export declare function resolveStaffCenterScope(req: Request, options?: ResolveStaffCenterScopeOptions): Promise<ResolvedCenterScope>;
//# sourceMappingURL=centerScope.d.ts.map