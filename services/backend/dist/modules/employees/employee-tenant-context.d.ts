import type pg from 'pg';
import type { AuthContext } from '../../middleware/authenticate.js';
import type { IDatabaseClient } from '../../infrastructure/database/TenantDatabaseManager.js';
export declare const enforceEmployeeTenantMiddleware: (req: import("express").Request, _res: import("express").Response, next: import("express").NextFunction) => Promise<void>;
export declare function assertValidEmployeeTenantContext(auth: AuthContext | undefined): Promise<string>;
export declare function getStrictEmployeeTenantDb(auth: AuthContext | undefined): Promise<{
    organizationId: string;
    db: IDatabaseClient;
}>;
export declare function withEmployeeTenantTransaction<T>(auth: AuthContext | undefined, fn: (client: pg.PoolClient, organizationId: string) => Promise<T>): Promise<T>;
export declare function queryEmployeeTenant<T extends pg.QueryResultRow = any>(auth: AuthContext | undefined, text: string, params?: any[]): Promise<pg.QueryResult<T>>;
//# sourceMappingURL=employee-tenant-context.d.ts.map