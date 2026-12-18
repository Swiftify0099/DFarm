// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// STRICT TENANT CONTEXT & AUTHORIZATION GUARD FOR EMPLOYEE / ATTENDANCE / PAYROLL
// ==============================================================================

import type pg from 'pg';
import type { AuthContext } from '../../middleware/authenticate.js';
import type { IDatabaseClient } from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  assertValidStrictTenantContext,
  createStrictTenantMiddleware,
  getStrictModuleTenantDb,
  queryModuleTenant,
  withModuleTenantTransaction,
} from '../shared/strict-tenant-context.js';

export const enforceEmployeeTenantMiddleware = createStrictTenantMiddleware({
  rejectPlatformRoles: true,
});

export async function assertValidEmployeeTenantContext(
  auth: AuthContext | undefined
): Promise<string> {
  return assertValidStrictTenantContext(auth, { rejectPlatformRoles: true });
}

export async function getStrictEmployeeTenantDb(
  auth: AuthContext | undefined
): Promise<{ organizationId: string; db: IDatabaseClient }> {
  return getStrictModuleTenantDb(auth, { rejectPlatformRoles: true });
}

export async function withEmployeeTenantTransaction<T>(
  auth: AuthContext | undefined,
  fn: (client: pg.PoolClient, organizationId: string) => Promise<T>
): Promise<T> {
  return withModuleTenantTransaction(auth, fn, { rejectPlatformRoles: true });
}

export async function queryEmployeeTenant<T extends pg.QueryResultRow = any>(
  auth: AuthContext | undefined,
  text: string,
  params?: any[]
): Promise<pg.QueryResult<T>> {
  return queryModuleTenant<T>(auth, text, params, { rejectPlatformRoles: true });
}
