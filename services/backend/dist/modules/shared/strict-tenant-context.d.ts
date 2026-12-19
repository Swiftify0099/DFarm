import type { Request, Response, NextFunction } from 'express';
import type pg from 'pg';
import type { AuthContext } from '../../middleware/authenticate.js';
import { type IDatabaseClient } from '../../infrastructure/database/TenantDatabaseManager.js';
export interface StrictTenantOptions {
    /** Reject SUPER_ADMIN and PLATFORM_OPERATOR unconditionally on operational tenant routes. */
    rejectPlatformRoles?: boolean;
    /** Optional explicit organization ID when a caller intentionally resolves target dairy. */
    explicitTargetOrganizationId?: string | null;
}
/**
 * Collects client-supplied tenant/organization hints across headers, body, and query
 * parameters and rejects if any supplied value contradicts `authoritativeOrgId`.
 */
export declare function assertNoClientTenantOverride(req: Request, authoritativeOrgId: string): void;
/**
 * Validates that `auth` holds an active, valid non-platform dairy tenant context.
 * Rejects missing, non-UUID, platform-federation, unknown, or non-ACTIVE organizations.
 */
export declare function assertValidStrictTenantContext(auth: AuthContext | undefined, options?: StrictTenantOptions): Promise<string>;
/**
 * Resolves a strict operational tenant database handle by verified organizationId.
 */
export declare function getStrictModuleTenantDbByOrgId(organizationId: string): Promise<IDatabaseClient>;
/**
 * Resolves the strict operational tenant database handle for an authenticated caller.
 * Never falls back to the central database.
 */
export declare function getStrictModuleTenantDb(auth: AuthContext | undefined, options?: StrictTenantOptions): Promise<{
    organizationId: string;
    db: IDatabaseClient;
}>;
/**
 * Runs a callback inside a strict tenant DB transaction with transaction-local
 * `app.current_organization_id` configured for PostgreSQL RLS.
 */
export declare function withModuleTenantTransaction<T>(auth: AuthContext | undefined, fn: (client: pg.PoolClient, organizationId: string) => Promise<T>, options?: StrictTenantOptions): Promise<T>;
/**
 * Runs a single statement inside a strict tenant DB transaction with
 * transaction-local `app.current_organization_id` set for RLS enforcement.
 */
export declare function queryModuleTenant<T extends pg.QueryResultRow = any>(auth: AuthContext | undefined, text: string, params?: any[], options?: StrictTenantOptions): Promise<pg.QueryResult<T>>;
/**
 * Runs a callback inside a strict tenant DB transaction resolved from an
 * explicit organization ID (used by background jobs/webhooks after signature verification).
 */
export declare function withStrictOrgIdTransaction<T>(organizationId: string, fn: (client: pg.PoolClient, cleanOrgId: string) => Promise<T>): Promise<T>;
/**
 * Factory for Express middleware enforcing strict tenant scope on a router.
 */
export declare function createStrictTenantMiddleware(options?: StrictTenantOptions): (req: Request, _res: Response, next: NextFunction) => Promise<void>;
//# sourceMappingURL=strict-tenant-context.d.ts.map