// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// SHARED STRICT TENANT CONTEXT & AUTHORIZATION HELPERS FOR OPERATIONAL MODULES
// ==============================================================================

import type { Request, Response, NextFunction } from 'express';
import type pg from 'pg';
import { UserRole } from '@dfarm/shared-types';
import type { AuthContext } from '../../middleware/authenticate.js';
import {
  tenantDbManager,
  setTenantTransactionContext,
  type IDatabaseClient,
} from '../../infrastructure/database/TenantDatabaseManager.js';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface StrictTenantOptions {
  /** Reject SUPER_ADMIN and PLATFORM_OPERATOR unconditionally on operational tenant routes. */
  rejectPlatformRoles?: boolean;
  /** Optional explicit organization ID when a caller intentionally resolves target dairy. */
  explicitTargetOrganizationId?: string | null;
}

function extractFirstNonEmptyString(values: unknown[]): string | undefined {
  for (const val of values) {
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return undefined;
}

/**
 * Collects client-supplied tenant/organization hints across headers, body, and query
 * parameters and rejects if any supplied value contradicts `authoritativeOrgId`.
 */
export function assertNoClientTenantOverride(req: Request, authoritativeOrgId: string): void {
  const headers = req?.headers ?? {};
  const body = (req as any)?.body ?? {};
  const query = (req as any)?.query ?? {};
  const clientOrgHints = [
    headers['x-organization-id'],
    headers['x-dairy-id'],
    headers['x-dairy-tenant-id'],
    body?.organizationId,
    body?.organization_id,
    body?.targetOrganizationId,
    body?.dairyId,
    query?.['organizationId'],
    query?.['organization_id'],
    query?.['targetOrganizationId'],
    query?.['dairyId'],
  ];

  for (const rawHint of clientOrgHints) {
    if (typeof rawHint === 'string' && rawHint.trim().length > 0) {
      if (rawHint.trim() !== authoritativeOrgId) {
        throw new ForbiddenError(
          'Client-supplied organization identifier cannot override authenticated tenant scope',
          'CROSS_ORG_ACCESS_DENIED'
        );
      }
    } else if (Array.isArray(rawHint) && rawHint.length > 0) {
      const first = extractFirstNonEmptyString(rawHint);
      if (first && first !== authoritativeOrgId) {
        throw new ForbiddenError(
          'Client-supplied organization identifier cannot override authenticated tenant scope',
          'CROSS_ORG_ACCESS_DENIED'
        );
      }
    }
  }
}

/**
 * Validates that `auth` holds an active, valid non-platform dairy tenant context.
 * Rejects missing, non-UUID, platform-federation, unknown, or non-ACTIVE organizations.
 */
export async function assertValidStrictTenantContext(
  auth: AuthContext | undefined,
  options: StrictTenantOptions = {}
): Promise<string> {
  const rejectPlatformRoles = options.rejectPlatformRoles ?? true;

  if (!auth?.userId || !auth?.organizationId || !String(auth.organizationId).trim()) {
    throw new UnauthorizedError(
      'Authenticated tenant organization context is required',
      'TENANT_CONTEXT_MISSING'
    );
  }

  let organizationId = String(auth.organizationId).trim();
  const isPlatformRole =
    auth.role === UserRole.SUPER_ADMIN || auth.role === UserRole.PLATFORM_OPERATOR;

  if (isPlatformRole && rejectPlatformRoles) {
    throw new ForbiddenError(
      'Platform control-plane roles cannot directly access operational tenant endpoints',
      'PLATFORM_ROLE_TENANT_FORBIDDEN'
    );
  }

  const explicitTarget =
    typeof options.explicitTargetOrganizationId === 'string' &&
    options.explicitTargetOrganizationId.trim().length > 0
      ? options.explicitTargetOrganizationId.trim()
      : null;

  if (isPlatformRole && tenantDbManager.isPlatformFederationDairy(organizationId)) {
    if (!explicitTarget) {
      throw new ForbiddenError(
        'Platform federation context requires an explicit non-platform target organization',
        'CONTROL_PLANE_TARGET_FORBIDDEN'
      );
    }
    organizationId = explicitTarget;
  } else if (explicitTarget && explicitTarget !== organizationId) {
    throw new ForbiddenError(
      'Supplied target organization contradicts authenticated tenant scope',
      'CROSS_ORG_ACCESS_DENIED'
    );
  }

  if (!UUID_REGEX.test(organizationId)) {
    throw new BadRequestError(
      'Invalid tenant organization identifier format',
      'INVALID_TENANT_CONTEXT'
    );
  }

  if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
    throw new ForbiddenError(
      'Control-plane federation context cannot be used for tenant operational queries',
      'CONTROL_PLANE_TARGET_FORBIDDEN'
    );
  }

  const controlDb = tenantDbManager.getControlPlaneDb();
  const orgRes = await controlDb.query<{ id: string; status: string }>(
    `SELECT id, status
     FROM organizations
     WHERE id = $1
     LIMIT 1;`,
    [organizationId]
  );

  if (orgRes.rows.length === 0) {
    throw new ForbiddenError(
      `Tenant organization '${organizationId}' does not exist or is not provisioned`,
      'INVALID_TENANT_CONTEXT'
    );
  }

  const orgStatus = String(orgRes.rows[0]?.status || '').toUpperCase();
  if (orgStatus !== 'ACTIVE') {
    throw new ForbiddenError(
      `Tenant organization '${organizationId}' is ${orgStatus || 'DISABLED'}`,
      'TENANT_ORGANIZATION_DISABLED'
    );
  }

  return organizationId;
}

/**
 * Resolves a strict operational tenant database handle by verified organizationId.
 */
export async function getStrictModuleTenantDbByOrgId(
  organizationId: string
): Promise<IDatabaseClient> {
  if (!organizationId || !String(organizationId).trim()) {
    throw new UnauthorizedError(
      'Operational organization identifier is required',
      'TENANT_CONTEXT_MISSING'
    );
  }

  const cleanOrgId = String(organizationId).trim();
  if (!UUID_REGEX.test(cleanOrgId)) {
    throw new BadRequestError(
      'Invalid tenant organization identifier format',
      'INVALID_TENANT_CONTEXT'
    );
  }

  if (tenantDbManager.isPlatformFederationDairy(cleanOrgId)) {
    throw new ForbiddenError(
      'Control-plane federation database cannot be targeted for tenant operations',
      'CONTROL_PLANE_TARGET_FORBIDDEN'
    );
  }

  const controlDb = tenantDbManager.getControlPlaneDb();
  const orgRes = await controlDb.query<{ status: string }>(
    `SELECT status FROM organizations WHERE id = $1 LIMIT 1;`,
    [cleanOrgId]
  );
  if (orgRes.rows.length === 0) {
    throw new ForbiddenError(
      `Tenant organization '${cleanOrgId}' does not exist`,
      'INVALID_TENANT_CONTEXT'
    );
  }
  const orgStatus = String(orgRes.rows[0]?.status || '').toUpperCase();
  if (orgStatus !== 'ACTIVE') {
    throw new ForbiddenError(
      `Tenant organization '${cleanOrgId}' is ${orgStatus || 'DISABLED'}`,
      'TENANT_ORGANIZATION_DISABLED'
    );
  }

  return tenantDbManager.getStrictTenantDb(cleanOrgId, {
    strictOperational: true,
    bypassCache: true,
  });
}

/**
 * Resolves the strict operational tenant database handle for an authenticated caller.
 * Never falls back to the central database.
 */
export async function getStrictModuleTenantDb(
  auth: AuthContext | undefined,
  options: StrictTenantOptions = {}
): Promise<{ organizationId: string; db: IDatabaseClient }> {
  const organizationId = await assertValidStrictTenantContext(auth, options);
  const db = await tenantDbManager.getStrictTenantDb(organizationId, {
    strictOperational: true,
    bypassCache: true,
  });
  return { organizationId, db };
}

/**
 * Runs a callback inside a strict tenant DB transaction with transaction-local
 * `app.current_organization_id` configured for PostgreSQL RLS.
 */
export async function withModuleTenantTransaction<T>(
  auth: AuthContext | undefined,
  fn: (client: pg.PoolClient, organizationId: string) => Promise<T>,
  options: StrictTenantOptions = {}
): Promise<T> {
  const { organizationId, db } = await getStrictModuleTenantDb(auth, options);
  return db.withTransaction(async (client) => {
    await setTenantTransactionContext(client, organizationId);
    return fn(client, organizationId);
  });
}

/**
 * Runs a single statement inside a strict tenant DB transaction with
 * transaction-local `app.current_organization_id` set for RLS enforcement.
 */
export async function queryModuleTenant<T extends pg.QueryResultRow = any>(
  auth: AuthContext | undefined,
  text: string,
  params?: any[],
  options: StrictTenantOptions = {}
): Promise<pg.QueryResult<T>> {
  return withModuleTenantTransaction(
    auth,
    async (client) => client.query<T>(text, params),
    options
  );
}

/**
 * Runs a callback inside a strict tenant DB transaction resolved from an
 * explicit organization ID (used by background jobs/webhooks after signature verification).
 */
export async function withStrictOrgIdTransaction<T>(
  organizationId: string,
  fn: (client: pg.PoolClient, cleanOrgId: string) => Promise<T>
): Promise<T> {
  const cleanOrgId = String(organizationId || '').trim();
  const db = await getStrictModuleTenantDbByOrgId(cleanOrgId);
  return db.withTransaction(async (client) => {
    await setTenantTransactionContext(client, cleanOrgId);
    return fn(client, cleanOrgId);
  });
}

/**
 * Factory for Express middleware enforcing strict tenant scope on a router.
 */
export function createStrictTenantMiddleware(options: StrictTenantOptions = {}) {
  return async function strictTenantScopeMiddleware(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const auth = req.auth || (req.user as any);
      const organizationId = await assertValidStrictTenantContext(auth, options);
      assertNoClientTenantOverride(req, organizationId);
      next();
    } catch (err) {
      next(err);
    }
  };
}
