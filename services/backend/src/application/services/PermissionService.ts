import crypto from 'node:crypto';
import {
  DAIRY_STAFF_PERMISSION_CATALOG,
  getDefaultPermissionsForRole,
  hasEffectivePermission,
  normalizeRoleKey,
  resolveEffectivePermissions,
  type PermissionAuditEntryDTO,
  type StaffPermissionGrantDTO,
  type StaffPermissionOverride,
} from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { ForbiddenError } from '../../domain/errors/index.js';

/**
 * Legacy route-level colon permission tokens still referenced by existing route decorators.
 * Merged deterministically with the unified @dfarm/shared-types permission catalog so there is
 * ONE single backend authority with zero conflicting ROLE_PERMISSIONS maps.
 */
const LEGACY_ROLE_COMPAT_TOKENS: Record<string, readonly string[]> = {
  SUPER_ADMIN: ['*'],
  PLATFORM_OPERATOR: [
    'system:monitor',
    'alerts:read',
    'alerts:acknowledge',
    'alerts:resolve',
    'hardware:read',
    'audit:read',
    'reports:read',
    'dairies:read',
    'admins:read',
    'policies:rate_read',
    'policies:fat_snf_read',
    'support:access_readonly',
  ],
  PRIMARY_DAIRY_ADMIN: [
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
  ACCOUNTANT: ['feed:read', 'feed:sell'],
  INVENTORY_MANAGER: ['feed:read', 'feed:sell'],
  REGISTRATION_OFFICER: ['customers:reject'],
  COLLECTION_OPERATOR: [
    'sessions:open',
    'sessions:close',
    'sessions:active',
    'collections:view_session',
    'hardware:kiosk_read',
    'feed:read',
    'feed:sell',
  ],
  SUPERVISOR: [
    'sessions:active',
    'sessions:audit',
    'collections:review_exceptions',
    'collections:view_session',
    'hardware:kiosk_read',
  ],
  FARMER_CUSTOMER: [
    'profile:view_own',
    'profile:update_bank',
    'passbook:view_own',
    'bills:view_own',
    'feed:view_own',
    'notifications:view_own',
  ],
  GUEST_FARMER: ['dairies:discover_nearby', 'customers:self_register'],
  MILK_BUYER: [],
};

const VALID_CATALOG_KEYS = new Set<string>(
  DAIRY_STAFF_PERMISSION_CATALOG.map((item) => item.key)
);

export function getCombinedRoleDefaults(role?: string | null): string[] {
  const norm = normalizeRoleKey(role);
  const unified = getDefaultPermissionsForRole(norm);
  const compat = LEGACY_ROLE_COMPAT_TOKENS[norm] || [];
  return Array.from(new Set([...unified, ...compat]));
}

export function evaluatePermissionSet(
  role?: string | null,
  overrides: readonly StaffPermissionOverride[] = []
): string[] {
  const norm = normalizeRoleKey(role);
  const baseWithCompat = new Set<string>(getCombinedRoleDefaults(norm));
  const resolved = resolveEffectivePermissions(norm, overrides);

  const merged = new Set<string>([...baseWithCompat, ...resolved]);
  for (const ov of overrides) {
    if (ov.isActive === false) continue;
    if (ov.expiresAt) {
      const expMs = new Date(ov.expiresAt).getTime();
      if (Number.isFinite(expMs) && expMs <= Date.now()) continue;
    }
    if (ov.grantType === 'REVOKE') {
      merged.delete(ov.permissionKey);
      // Keep rate_charts:manage synchronized if specific write permissions are revoked
      if (
        ov.permissionKey === 'EDIT_RATE_CHART' ||
        ov.permissionKey === 'APPROVE_RATE_CHART' ||
        ov.permissionKey === 'PUBLISH_RATE_CHART'
      ) {
        merged.delete('rate_charts:manage');
      }
      if (ov.permissionKey === 'dairy:manage_staff') {
        merged.delete('MANAGE_STAFF');
      }
      if (ov.permissionKey === 'MANAGE_RATE_CHART_PERMISSIONS') {
        merged.delete('MANAGE_RATE_CHART_PERMISSIONS');
      }
    } else if (ov.grantType === 'GRANT') {
      merged.add(ov.permissionKey);
    }
  }

  return Array.from(merged).sort();
}

export function checkEffectivePermission(
  role: string | undefined,
  effectivePermissions: readonly string[] | undefined,
  requiredPermission: string
): boolean {
  const normRole = normalizeRoleKey(role);
  if (normRole === 'SUPER_ADMIN') {
    return true;
  }

  const perms = Array.isArray(effectivePermissions)
    ? effectivePermissions
    : getCombinedRoleDefaults(normRole);

  if (hasEffectivePermission(perms, requiredPermission)) {
    return true;
  }

  // Backward-compatible colon wildcard (e.g. 'alerts:*') while never honoring synthetic 'ALL'
  const [category] = requiredPermission.split(':');
  if (category && perms.includes(`${category}:*`)) {
    return true;
  }

  return false;
}

export class PermissionService {
  public getCatalog() {
    return DAIRY_STAFF_PERMISSION_CATALOG;
  }

  public async getUserOverrides(
    organizationId: string,
    userId: string
  ): Promise<StaffPermissionGrantDTO[]> {
    const controlDb = tenantDbManager.getControlPlaneDb();
    try {
      const res = await controlDb.query(
        `SELECT
           g.id, g.organization_id, g.user_id, g.permission_key, g.grant_type,
           g.reason, g.granted_by, u.full_name AS granted_by_name,
           g.granted_at, g.expires_at, g.is_active,
           g.revoked_by, g.revoked_at, g.revocation_reason
         FROM staff_permission_grants g
         LEFT JOIN users u ON u.id = g.granted_by
         WHERE g.organization_id = $1
           AND g.user_id = $2
         ORDER BY g.is_active DESC, g.granted_at DESC;`,
        [organizationId, userId]
      );
      return res.rows.map((r: any) => ({
        id: r.id,
        organizationId: r.organization_id,
        userId: r.user_id,
        permissionKey: r.permission_key,
        grantType: r.grant_type,
        reason: r.reason || null,
        grantedBy: r.granted_by,
        grantedByName: r.granted_by_name || null,
        grantedAt: r.granted_at?.toISOString?.() || String(r.granted_at),
        expiresAt: r.expires_at ? r.expires_at.toISOString?.() || String(r.expires_at) : null,
        isActive: Boolean(r.is_active),
        revokedBy: r.revoked_by || null,
        revokedAt: r.revoked_at ? r.revoked_at.toISOString?.() || String(r.revoked_at) : null,
        revocationReason: r.revocation_reason || null,
      }));
    } catch {
      return [];
    }
  }

  public async getUserEffectivePermissions(params: {
    userId: string;
    organizationId?: string | null;
    role: string;
  }): Promise<{
    roleDefaults: string[];
    overrides: StaffPermissionGrantDTO[];
    effectivePermissions: string[];
  }> {
    const normRole = normalizeRoleKey(params.role);
    const roleDefaults = getCombinedRoleDefaults(normRole);

    if (!params.organizationId || tenantDbManager.isPlatformFederationDairy(params.organizationId)) {
      return {
        roleDefaults,
        overrides: [],
        effectivePermissions: roleDefaults,
      };
    }

    const overrides = await this.getUserOverrides(params.organizationId, params.userId);
    const activeOverrides: StaffPermissionOverride[] = overrides
      .filter((o) => o.isActive)
      .map((o) => ({
        permissionKey: o.permissionKey,
        grantType: o.grantType,
        isActive: o.isActive,
        expiresAt: o.expiresAt,
      }));

    return {
      roleDefaults,
      overrides,
      effectivePermissions: evaluatePermissionSet(normRole, activeOverrides),
    };
  }

  public async grantOrRevokePermission(params: {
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
  }> {
    const permKey = String(params.permissionKey || '').trim();
    if (!VALID_CATALOG_KEYS.has(permKey) && !permKey.includes(':')) {
      throw new ForbiddenError(`Unknown permission key '${permKey}'.`, 'INVALID_PERMISSION_KEY');
    }

    const controlDb = tenantDbManager.getControlPlaneDb();
    const targetRes = await controlDb.query(
      `SELECT id, organization_id, full_name, COALESCE(user_role, role) AS effective_role, status
       FROM users
       WHERE id = $1
       LIMIT 1;`,
      [params.targetUserId]
    );

    if (targetRes.rows.length === 0) {
      throw new ForbiddenError('Target staff account was not found.', 'STAFF_NOT_FOUND');
    }
    const target = targetRes.rows[0];
    if (String(target.organization_id || '').toLowerCase() !== params.organizationId.toLowerCase()) {
      throw new ForbiddenError(
        'Cross-dairy permission management is strictly prohibited.',
        'CROSS_DAIRY_FORBIDDEN'
      );
    }

    const targetRole = normalizeRoleKey(target.effective_role);
    if (
      targetRole === 'FARMER_CUSTOMER' ||
      targetRole === 'GUEST_FARMER' ||
      targetRole === 'MILK_BUYER'
    ) {
      throw new ForbiddenError(
        'Cannot grant staff permissions to farmer or milk buyer customer accounts.',
        'INVALID_TARGET_ACCOUNT'
      );
    }

    if (
      (targetRole === 'PRIMARY_DAIRY_ADMIN' || targetRole === 'DAIRY_OWNER') &&
      params.grantType === 'REVOKE' &&
      permKey === 'MANAGE_RATE_CHART_PERMISSIONS'
    ) {
      throw new ForbiddenError(
        'Cannot revoke core governance permission from the Primary Dairy Administrator.',
        'PROTECTED_PRIMARY_ADMIN'
      );
    }

    await controlDb.withTransaction(async (client) => {
      const existingActive = await client.query(
        `SELECT id, grant_type, reason
         FROM staff_permission_grants
         WHERE organization_id = $1 AND user_id = $2 AND permission_key = $3 AND is_active = TRUE
         LIMIT 1;`,
        [params.organizationId, params.targetUserId, permKey]
      );

      const previousState = existingActive.rows[0] || null;
      if (existingActive.rows.length > 0) {
        await client.query(
          `UPDATE staff_permission_grants
           SET is_active = FALSE,
               revoked_by = $1,
               revoked_at = NOW(),
               revocation_reason = $2,
               updated_at = NOW()
           WHERE id = $3;`,
          [params.actorUserId, params.reason, existingActive.rows[0].id]
        );
      }

      const newGrantId = crypto.randomUUID();
      await client.query(
        `INSERT INTO staff_permission_grants (
           id, organization_id, user_id, permission_key, grant_type,
           reason, granted_by, granted_at, expires_at, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), $8, TRUE);`,
        [
          newGrantId,
          params.organizationId,
          params.targetUserId,
          permKey,
          params.grantType,
          params.reason,
          params.actorUserId,
          params.expiresAt || null,
        ]
      );

      await client.query(
        `INSERT INTO staff_permission_audit_logs (
           id, organization_id, target_user_id, actor_user_id, actor_role,
           action, permission_key, previous_state, new_state, reason
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10);`,
        [
          crypto.randomUUID(),
          params.organizationId,
          params.targetUserId,
          params.actorUserId,
          params.actorRole,
          params.grantType === 'GRANT' ? 'GRANTED' : 'REVOKED',
          permKey,
          JSON.stringify(previousState || {}),
          JSON.stringify({ grantType: params.grantType, expiresAt: params.expiresAt || null }),
          params.reason,
        ]
      );
    });

    return this.getUserEffectivePermissions({
      userId: params.targetUserId,
      organizationId: params.organizationId,
      role: targetRole,
    });
  }

  public async getPermissionAuditTrail(
    organizationId: string,
    targetUserId?: string
  ): Promise<PermissionAuditEntryDTO[]> {
    const controlDb = tenantDbManager.getControlPlaneDb();
    try {
      const params: any[] = [organizationId];
      let targetClause = '';
      if (targetUserId) {
        params.push(targetUserId);
        targetClause = 'AND l.target_user_id = $2';
      }

      const res = await controlDb.query(
        `SELECT
           l.id, l.organization_id, l.target_user_id, tu.full_name AS target_user_name,
           l.actor_user_id, au.full_name AS actor_user_name, l.actor_role,
           l.action, l.permission_key, l.reason, l.created_at
         FROM staff_permission_audit_logs l
         LEFT JOIN users tu ON tu.id = l.target_user_id
         LEFT JOIN users au ON au.id = l.actor_user_id
         WHERE l.organization_id = $1
           ${targetClause}
         ORDER BY l.created_at DESC
         LIMIT 200;`,
        params
      );

      return res.rows.map((r: any) => ({
        id: r.id,
        organizationId: r.organization_id,
        targetUserId: r.target_user_id,
        targetUserName: r.target_user_name || null,
        actorUserId: r.actor_user_id,
        actorUserName: r.actor_user_name || null,
        actorRole: r.actor_role || 'ADMIN',
        action: r.action,
        permissionKey: r.permission_key,
        reason: r.reason || null,
        createdAt: r.created_at?.toISOString?.() || String(r.created_at),
      }));
    } catch {
      return [];
    }
  }
}

export const permissionService = new PermissionService();
