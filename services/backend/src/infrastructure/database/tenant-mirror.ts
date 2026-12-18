import type pg from 'pg';
import { tenantDbManager } from './TenantDatabaseManager.js';
import { logger } from '../../shared/logger/index.js';

export const SYNTHETIC_FALLBACK_CENTER_ID = '00000000-0000-0000-0000-000000000002';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
export async function ensureOrganizationInTenantDb(
  tenantDb: QueryCapable,
  organizationId: string
): Promise<boolean> {
  const existing = await tenantDb.query<{ id: string }>(
    `SELECT id FROM organizations WHERE id = $1 LIMIT 1;`,
    [organizationId]
  );
  if (existing.rows.length > 0) {
    return true;
  }

  const controlDb = tenantDbManager.getControlPlaneDb();
  const cpOrgRes = await controlDb.query<{
    id: string;
    name: string;
    code: string;
    status: string;
  }>(
    `SELECT id, name, code, status FROM organizations WHERE id = $1 LIMIT 1;`,
    [organizationId]
  );

  const cpOrg = cpOrgRes.rows[0];
  if (!cpOrg) {
    return false;
  }

  await tenantDb.query(
    `INSERT INTO organizations (id, name, code, status)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (id) DO NOTHING;`,
    [cpOrg.id, cpOrg.name, cpOrg.code, cpOrg.status || 'ACTIVE']
  );

  return true;
}

/**
 * Resolves an authoritative active centerId in the tenant database, ignoring stale/synthetic IDs
 * and mirroring an existing control-plane center into the tenant DB when missing.
 */
export async function resolveAuthoritativeTenantCenterId(
  tenantDb: QueryCapable,
  organizationId: string,
  preferredCenterId?: string | null,
  options: { allowOrgFirstFallback?: boolean } = {}
): Promise<string | null> {
  const candidate = preferredCenterId?.trim() || '';
  const allowOrgFirstFallback = options.allowOrgFirstFallback ?? true;

  if (candidate && UUID_REGEX.test(candidate) && candidate !== SYNTHETIC_FALLBACK_CENTER_ID) {
    const directRes = await tenantDb.query<{ id: string }>(
      `SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' LIMIT 1;`,
      [candidate, organizationId]
    );
    if (directRes.rows[0]?.id) {
      return directRes.rows[0].id;
    }

    const controlDb = tenantDbManager.getControlPlaneDb();
    const cpDirectRes = await controlDb.query<any>(
      `SELECT id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
       FROM dairy_centers
       WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE'
       LIMIT 1;`,
      [candidate, organizationId]
    ).catch(() => ({ rows: [] as any[] }));

    if (cpDirectRes.rows[0]) {
      const c = cpDirectRes.rows[0];
      await ensureOrganizationInTenantDb(tenantDb, organizationId);
      await tenantDb.query(
        `INSERT INTO dairy_centers (
           id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING;`,
        [
          c.id,
          c.organization_id,
          c.code || 'C-01',
          c.name || 'Main Collection Center',
          c.address_line1 || 'Main Road',
          c.village_town || 'Center',
          c.district || 'District',
          c.state || 'Maharashtra',
          c.postal_code || '400001',
          c.contact_phone || '+910000000000',
          c.status || 'ACTIVE',
        ]
      ).catch((err: any) => {
        logger.warn({ organizationId, centerId: c.id, error: err?.message }, 'Failed mirroring direct center to tenant DB');
      });
      return c.id;
    }
  }

  if (allowOrgFirstFallback) {
    // Fallback to first real ACTIVE center already in tenant DB
    const tenantCenterRes = await tenantDb.query<{ id: string }>(
      `SELECT id FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
      [organizationId]
    );
    if (tenantCenterRes.rows[0]?.id) {
      return tenantCenterRes.rows[0].id;
    }

    // Fallback to control-plane center if tenant DB was not yet mirrored
    const controlDb = tenantDbManager.getControlPlaneDb();
    const cpCenterRes = await controlDb.query<any>(
      `SELECT id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
       FROM dairy_centers
       WHERE organization_id = $1 AND status = 'ACTIVE'
       ORDER BY created_at ASC
       LIMIT 1;`,
      [organizationId]
    ).catch(() => ({ rows: [] as any[] }));

    if (cpCenterRes.rows[0]) {
      const c = cpCenterRes.rows[0];
      await ensureOrganizationInTenantDb(tenantDb, organizationId);
      await tenantDb.query(
        `INSERT INTO dairy_centers (
           id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING;`,
        [
          c.id,
          c.organization_id,
          c.code || 'C-01',
          c.name || 'Main Collection Center',
          c.address_line1 || 'Main Road',
          c.village_town || 'Center',
          c.district || 'District',
          c.state || 'Maharashtra',
          c.postal_code || '400001',
          c.contact_phone || '+910000000000',
          c.status || 'ACTIVE',
        ]
      ).catch((err: any) => {
        logger.warn({ organizationId, centerId: c.id, error: err?.message }, 'Failed mirroring fallback center to tenant DB');
      });
      return c.id;
    }
  }

  // Only accept the synthetic fallback center if it genuinely exists inside tenant DB (e.g. pg-mem test fixtures)
  if (candidate === SYNTHETIC_FALLBACK_CENTER_ID) {
    const syntheticRes = await tenantDb.query<{ id: string }>(
      `SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' LIMIT 1;`,
      [SYNTHETIC_FALLBACK_CENTER_ID, organizationId]
    );
    if (syntheticRes.rows[0]?.id) {
      return syntheticRes.rows[0].id;
    }
  }

  return null;
}

/**
 * Ensures a verified control-plane staff user exists inside the tenant operational `users`
 * table before writing FK-constrained columns (`opening_operator_id`, `submitted_by`,
 * `approved_by`, `published_by`, etc.).
 */
export async function ensureStaffActorInTenantDb(
  tenantDb: QueryCapable,
  organizationId: string,
  userId: string
): Promise<MirroredTenantUser | null> {
  if (!userId || !UUID_REGEX.test(userId)) {
    return null;
  }

  const localRes = await tenantDb.query<MirroredTenantUser>(
    `SELECT id, organization_id, role, status
     FROM users
     WHERE id = $1
     LIMIT 1;`,
    [userId]
  );
  if (localRes.rows[0]) {
    return localRes.rows[0];
  }

  const controlDb = tenantDbManager.getControlPlaneDb();
  const cpRes = await controlDb.query<{
    id: string;
    organization_id: string | null;
    username: string | null;
    full_name: string | null;
    phone_number: string | null;
    role: string | null;
    user_role: string | null;
    status: string | null;
  }>(
    `SELECT id, organization_id, username, full_name, COALESCE(phone_number, mobile_number) AS phone_number, role, user_role, status
     FROM users
     WHERE id = $1
     LIMIT 1;`,
    [userId]
  ).catch(async () =>
    controlDb.query<any>(
      `SELECT id, organization_id, username, full_name, phone_number, role, status FROM users WHERE id = $1 LIMIT 1;`,
      [userId]
    )
  );

  const cpUser = cpRes.rows[0];
  if (!cpUser) {
    return null;
  }

  const effectiveRole = String(cpUser.user_role || cpUser.role || '').trim().toUpperCase();
  const userStatus = String(cpUser.status || '').trim().toUpperCase();
  const isPlatformAdmin = effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'PLATFORM_OPERATOR';

  if (
    !isPlatformAdmin &&
    cpUser.organization_id &&
    cpUser.organization_id.toLowerCase() !== organizationId.toLowerCase()
  ) {
    return null;
  }

  if (userStatus !== 'ACTIVE') {
    return {
      id: cpUser.id,
      organization_id: isPlatformAdmin ? organizationId : cpUser.organization_id,
      role: effectiveRole || cpUser.role,
      status: userStatus || 'INACTIVE',
    };
  }

  await ensureOrganizationInTenantDb(tenantDb, organizationId);

  const safeUsername = cpUser.username?.trim() || `staff_${cpUser.id.replace(/-/g, '').slice(0, 12)}`;
  const safeFullName = cpUser.full_name?.trim() || 'Authorized Staff';
  const safePhone = cpUser.phone_number?.trim() || `+91${cpUser.id.replace(/\D/g, '').padEnd(10, '0').slice(0, 10)}`;
  const targetRole = effectiveRole || 'COLLECTION_OPERATOR';

  try {
    await tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [cpUser.id, organizationId, safeUsername, safeFullName, safePhone, targetRole]
    );
  } catch (insertErr: any) {
    // Handle unique phone/username collisions cleanly by scoping username & checking row again
    logger.warn({ userId, organizationId, error: insertErr?.message }, 'Retrying tenant user mirror with disambiguated username');
    const disambiguatedUsername = `${safeUsername}_${cpUser.id.slice(0, 6)}`;
    const disambiguatedPhone = `+919${cpUser.id.replace(/[^0-9]/g, '').padStart(9, '7').slice(0, 9)}`;
    await tenantDb.query(
      `INSERT INTO users (id, organization_id, username, full_name, phone_number, role, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
       ON CONFLICT (id) DO NOTHING;`,
      [cpUser.id, organizationId, disambiguatedUsername, safeFullName, disambiguatedPhone, targetRole]
    ).catch((retryErr: any) => {
      logger.warn({ userId, organizationId, error: retryErr?.message }, 'Tenant user mirror fallback insert failed');
    });
  }

  const afterRes = await tenantDb.query<MirroredTenantUser>(
    `SELECT id, organization_id, role, status FROM users WHERE id = $1 LIMIT 1;`,
    [userId]
  );
  return afterRes.rows[0] || null;
}
