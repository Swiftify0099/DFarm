import { IOtpService, ITokenService } from '../../ports/index.js';
import { DomainValidationError, ForbiddenError, UnauthorizedError } from '../../../domain/errors/index.js';
import { PhoneNumber } from '../../../domain/value-objects/index.js';
import {
  isRoleAllowedForAdminScope,
  PLATFORM_ADMIN_ROLES,
  resolveAuthoritativeRoleFromColumns,
  type AdminAuthScope,
} from '../../../infrastructure/otp/DoveOtpService.js';
import { db } from '../../../infrastructure/database/PostgresPool.js';
import { logger } from '../../../shared/logger/index.js';
import { permissionService } from '../../services/PermissionService.js';
import { amcEntitlementService } from '../../services/AmcEntitlementService.js';
import { getAuthoritativeServerTimeContext } from '../../services/DairyTimeService.js';

export interface ResolvedAdminRecord {
  id: string;
  fullName: string;
  organizationId: string | null;
  centerId: string | null;
  centerName: string | null;
  centerCode: string | null;
  centerIds: string[];
  role: string;
  orgName: string | null;
  orgCode: string | null;
}

export async function loadActiveStaffCenters(
  userId: string,
  organizationId?: string | null
): Promise<{
  centerIds: string[];
  primaryCenterId: string | null;
  primaryCenterName: string | null;
  primaryCenterCode: string | null;
}> {
  try {
    const res = await db.query(
      `SELECT uca.center_id, uca.is_primary, dc.name AS center_name, dc.code AS center_code,
              dc.organization_id, dc.status AS center_status
       FROM user_center_assignments uca
       LEFT JOIN dairy_centers dc ON dc.id = uca.center_id
       WHERE uca.user_id = $1;`,
      [userId]
    );
    const activeRows = (res.rows || []).filter((r: any) => {
      if (!r?.center_id) return false;
      const status = String(r.center_status || 'ACTIVE').toUpperCase();
      if (status !== 'ACTIVE') return false;
      if (organizationId && r.organization_id && String(r.organization_id).toLowerCase() !== String(organizationId).toLowerCase()) {
        return false;
      }
      return true;
    });

    const seen = new Set<string>();
    const centerIds: string[] = [];
    for (const r of activeRows) {
      const cid = String(r.center_id);
      if (!seen.has(cid)) {
        seen.add(cid);
        centerIds.push(cid);
      }
    }

    const primaryRow =
      activeRows.find((r: any) => Boolean(r.is_primary)) ||
      (activeRows.length === 1 ? activeRows[0] : null);

    return {
      centerIds,
      primaryCenterId: primaryRow ? String(primaryRow.center_id) : null,
      primaryCenterName: primaryRow?.center_name ? String(primaryRow.center_name) : null,
      primaryCenterCode: primaryRow?.center_code ? String(primaryRow.center_code) : null,
    };
  } catch {
    return {
      centerIds: [],
      primaryCenterId: null,
      primaryCenterName: null,
      primaryCenterCode: null,
    };
  }
}

export async function resolveActiveAdminByPhone(
  e164Phone: string,
  authScope: AdminAuthScope = 'ANY_ADMIN'
): Promise<ResolvedAdminRecord> {
  const clean10 = e164Phone.replace(/\D/g, '').slice(-10);
  if (clean10.length !== 10) {
    throw new UnauthorizedError('This mobile number is not authorized for Admin access.');
  }

  let res: any;
  try {
    res = await db.query(
      `SELECT
         u.id,
         u.full_name,
         u.organization_id,
         u.role AS base_role,
         u.user_role AS secondary_role,
         u.status AS user_status,
         o.name AS org_name,
         o.code AS org_code,
         o.status AS org_status,
         uca.center_id AS assigned_center_id,
         dc.name AS center_name,
         dc.code AS center_code
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN user_center_assignments uca ON uca.user_id = u.id AND uca.is_primary = TRUE
       LEFT JOIN dairy_centers dc ON dc.id = uca.center_id
       WHERE (u.normalized_mobile_number = $1
           OR u.phone_number = $1
           OR u.mobile_number = $1
           OR u.normalized_mobile_number LIKE $2
           OR u.phone_number LIKE $2
           OR u.mobile_number LIKE $2)
       ORDER BY
         (CASE WHEN UPPER(COALESCE(u.status, '')) = 'ACTIVE' THEN 1 ELSE 2 END),
         (CASE
            WHEN UPPER(COALESCE(u.user_role, u.role, '')) = 'SUPER_ADMIN' THEN 1
            WHEN UPPER(COALESCE(u.user_role, u.role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN') THEN 2
            ELSE 3
          END)
       LIMIT 1;`,
      [e164Phone, `%${clean10}`]
    );
  } catch (err: any) {
    logger.error({ error: err?.message }, 'Database failure during administrator lookup');
    throw new UnauthorizedError('Unable to verify administrator account.');
  }

  if (!res || !res.rows || res.rows.length === 0) {
    throw new UnauthorizedError('No authorized administrator account found for this mobile number.');
  }

  const row = res.rows[0];

  if (String(row.user_status || '').toUpperCase() !== 'ACTIVE') {
    throw new UnauthorizedError('Administrator account is suspended or inactive.');
  }

  const resolvedRole = resolveAuthoritativeRoleFromColumns(row.secondary_role, row.base_role);
  if (!resolvedRole) {
    throw new UnauthorizedError('This account is not authorized for Administrator access.');
  }

  if (authScope === 'DAIRY_ADMIN' && PLATFORM_ADMIN_ROLES.has(resolvedRole)) {
    throw new ForbiddenError(
      'Super Admin and Platform Operator accounts are not authorized for Dairy Admin authentication. Use the dedicated Super Admin portal.',
      'PORTAL_ROLE_FORBIDDEN'
    );
  }

  if (authScope === 'PLATFORM_ADMIN' && !PLATFORM_ADMIN_ROLES.has(resolvedRole)) {
    throw new ForbiddenError(
      'Only Super Admin or Platform Operator accounts are authorized for Super Admin authentication.',
      'PORTAL_ROLE_FORBIDDEN'
    );
  }

  if (!isRoleAllowedForAdminScope(resolvedRole, authScope)) {
    throw new UnauthorizedError('This account is not authorized for Administrator access.');
  }

  const isPlatformStaff = PLATFORM_ADMIN_ROLES.has(resolvedRole);
  if (!isPlatformStaff) {
    if (!row.organization_id || !row.org_name || !row.org_code) {
      throw new UnauthorizedError('No active Dairy cooperative assigned to this administrator account.');
    }
    if (String(row.org_status || '').toUpperCase() !== 'ACTIVE') {
      throw new UnauthorizedError('Assigned dairy cooperative is currently inactive or suspended.');
    }
  }

  const assignedCenters = !isPlatformStaff && row.organization_id
    ? await loadActiveStaffCenters(String(row.id), String(row.organization_id))
    : { centerIds: [], primaryCenterId: null, primaryCenterName: null, primaryCenterCode: null };

  const effectiveCenterId = row.assigned_center_id || assignedCenters.primaryCenterId || null;
  const effectiveCenterName = row.center_name || assignedCenters.primaryCenterName || null;
  const effectiveCenterCode = row.center_code || assignedCenters.primaryCenterCode || null;
  const centerIds =
    assignedCenters.centerIds.length > 0
      ? assignedCenters.centerIds
      : effectiveCenterId
        ? [String(effectiveCenterId)]
        : [];

  return {
    id: row.id,
    fullName: row.full_name || 'Staff Member',
    organizationId: row.organization_id || null,
    centerId: effectiveCenterId,
    centerName: effectiveCenterName,
    centerCode: effectiveCenterCode,
    centerIds,
    role: resolvedRole,
    orgName: row.org_name || null,
    orgCode: row.org_code || null,
  };
}

export class RequestAdminOtpUseCase {
  constructor(
    private readonly otpService: IOtpService,
    private readonly defaultAuthScope: AdminAuthScope = 'ANY_ADMIN'
  ) {}

  public async execute(
    rawPhone: string,
    ipAddress?: string,
    authScope: AdminAuthScope = this.defaultAuthScope
  ): Promise<{ success: boolean; message: string; previewOtp?: string }> {
    const phone = new PhoneNumber(rawPhone);
    await resolveActiveAdminByPhone(phone.e164, authScope);
    return (this.otpService as any).sendOtp(phone.e164, 'ADMIN_LOGIN', ipAddress, { authScope });
  }
}

export class VerifyAdminOtpUseCase {
  constructor(
    private readonly otpService: IOtpService,
    private readonly tokenService: ITokenService,
    private readonly defaultAuthScope: AdminAuthScope = 'ANY_ADMIN'
  ) {}

  public async execute(
    rawPhone: string,
    otp: string,
    authScope: AdminAuthScope = this.defaultAuthScope
  ): Promise<{
    token: string;
    refreshToken: string;
    expiresIn: number;
    serverTime?: string;
    timezone?: string;
    businessDate?: string;
    shift?: string | null;
    isCollectionOpen?: boolean;
    nextWindowLabel?: string;
    amcEntitlement?: any;
    user: {
      id: string;
      phone: string;
      role: string;
      actorType: string;
      name?: string;
      fullName?: string;
      isPrimaryAdmin?: boolean;
      permissions?: string[];
      dairyId?: string;
      dairyName?: string;
      dairyCode?: string;
      centerId?: string;
      centerName?: string;
      centerCode?: string;
      centerIds?: string[];
    };
  }> {
    const phone = new PhoneNumber(rawPhone);

    // Pre-verify active administrator record exists before validating OTP
    await resolveActiveAdminByPhone(phone.e164, authScope);

    const isValid = await this.otpService.verifyOtp(phone.e164, otp, 'ADMIN_LOGIN');
    if (!isValid) {
      throw new DomainValidationError('Invalid or expired Admin OTP.');
    }

    // Re-verify persisted DB record atomically after OTP verification
    const admin = await resolveActiveAdminByPhone(phone.e164, authScope);
    const isPlatformStaff = PLATFORM_ADMIN_ROLES.has(admin.role);

    const dairyId = admin.organizationId || (isPlatformStaff ? '00000000-0000-0000-0000-000000000001' : '');
    const dairyName = admin.orgName || (isPlatformStaff ? 'DFarm Platform Federation' : '');
    const dairyCode = admin.orgCode || (isPlatformStaff ? 'DF-PLATFORM' : '');

    if (!isPlatformStaff && !dairyId) {
      throw new UnauthorizedError('No active Dairy cooperative assigned to this administrator account.');
    }

    const token = this.tokenService.signToken({
      userId: admin.id,
      organizationId: dairyId,
      ...(admin.centerId ? { centerId: admin.centerId } : {}),
      role: admin.role,
      actorType: 'STAFF',
      tokenType: 'access',
    }, 24 * 3600); // 24 hours

    const refreshToken = this.tokenService.signToken({
      userId: admin.id,
      organizationId: dairyId,
      ...(admin.centerId ? { centerId: admin.centerId } : {}),
      role: admin.role,
      actorType: 'STAFF',
      tokenType: 'refresh',
    }, 30 * 86400); // 30 days

    const permSummary = await permissionService.getUserEffectivePermissions({
      userId: admin.id,
      organizationId: dairyId,
      role: admin.role,
    });
    const amcEntitlement = !isPlatformStaff
      ? await amcEntitlementService.getDairyEntitlement(dairyId)
      : undefined;
    if (amcEntitlement && amcEntitlement.dairyAdminAccess === 'BLOCKED') {
      throw new UnauthorizedError(
        amcEntitlement.warningBanner || 'Dairy Admin access is blocked due to AMC or account policy.'
      );
    }
    const timeCtx = await getAuthoritativeServerTimeContext({
      organizationId: isPlatformStaff ? undefined : dairyId,
      centerId: admin.centerId || undefined,
    });

    return {
      token,
      refreshToken,
      expiresIn: 24 * 3600,
      serverTime: timeCtx.serverTime,
      timezone: timeCtx.timezone,
      businessDate: timeCtx.businessDate,
      shift: timeCtx.shift,
      isCollectionOpen: timeCtx.isCollectionOpen,
      nextWindowLabel: timeCtx.nextWindowLabel,
      amcEntitlement,
      user: {
        id: admin.id,
        phone: phone.e164,
        role: admin.role,
        actorType: 'STAFF',
        name: admin.fullName,
        fullName: admin.fullName,
        isPrimaryAdmin: admin.role === 'PRIMARY_DAIRY_ADMIN' || admin.role === 'DAIRY_OWNER',
        permissions: permSummary.effectivePermissions,
        dairyId,
        dairyName,
        dairyCode,
        centerIds: admin.centerIds,
        ...(admin.centerId ? { centerId: admin.centerId, centerName: admin.centerName || undefined, centerCode: admin.centerCode || undefined } : {}),
      },
    };
  }
}
