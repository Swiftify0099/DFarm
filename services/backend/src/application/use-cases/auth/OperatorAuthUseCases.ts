import crypto from 'node:crypto';
import { IOtpService, ITokenService } from '../../ports/index.js';
import { DomainValidationError, ForbiddenError, UnauthorizedError } from '../../../domain/errors/index.js';
import { PhoneNumber } from '../../../domain/value-objects/index.js';
import { db } from '../../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { logger } from '../../../shared/logger/index.js';
import { hashToken } from '../../../security.js';
import { deviceChallengeService, DeviceChallengeService } from '../../../infrastructure/security/DeviceChallengeService.js';
import { permissionService } from '../../services/PermissionService.js';
import { amcEntitlementService } from '../../services/AmcEntitlementService.js';
import { getAuthoritativeServerTimeContext } from '../../services/DairyTimeService.js';
import {
  PLATFORM_ADMIN_ROLES,
  resolveAuthoritativeRoleFromColumns,
} from '../../../infrastructure/otp/DoveOtpService.js';

export const AUTHORIZED_OPERATOR_ROLES = new Set([
  'COLLECTION_OPERATOR',
  'SHIFT_SUPERVISOR',
  'SUPERVISOR',
  'CENTER_MANAGER',
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
]);

const DAIRY_WIDE_OPERATOR_ROLES = new Set([
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
]);

const CUSTOMER_ROLES = new Set([
  'FARMER_CUSTOMER',
  'GUEST_FARMER',
  'CUSTOMER',
]);

interface ResolvedOperatorDbRow {
  id: string;
  full_name: string;
  mobile_number: string | null;
  base_role: string | null;
  secondary_role: string | null;
  user_status: string | null;
  organization_id: string;
  assigned_center_id: string | null;
  assigned_center_name: string | null;
  assigned_center_code: string | null;
  primary_center_id: string | null;
  primary_center_name: string | null;
  primary_center_code: string | null;
  dairy_name: string | null;
  dairy_code: string | null;
  org_status: string | null;
  effectiveRole: string;
}

async function resolveActiveOperatorRecord(e164Phone: string): Promise<ResolvedOperatorDbRow> {
  const clean10 = e164Phone.replace(/\D/g, '').slice(-10);
  if (clean10.length !== 10) {
    throw new UnauthorizedError('Mobile number is not registered as an authorized operator.');
  }

  let res: any;
  try {
    res = await db.query(
      `SELECT
         u.id,
         u.full_name,
         COALESCE(u.phone_number, u.mobile_number, u.normalized_mobile_number) AS mobile_number,
         u.role AS base_role,
         u.user_role AS secondary_role,
         u.status AS user_status,
         u.organization_id,
         uca.center_id AS assigned_center_id,
         dc_assigned.name AS assigned_center_name,
         dc_assigned.code AS assigned_center_code,
         dc_primary.id AS primary_center_id,
         dc_primary.name AS primary_center_name,
         dc_primary.code AS primary_center_code,
         o.name AS dairy_name,
         o.code AS dairy_code,
         o.status AS org_status
       FROM users u
       LEFT JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN user_center_assignments uca ON uca.user_id = u.id AND uca.is_primary = TRUE
       LEFT JOIN dairy_centers dc_assigned ON dc_assigned.id = uca.center_id
       LEFT JOIN dairy_centers dc_primary ON dc_primary.organization_id = u.organization_id AND dc_primary.status = 'ACTIVE'
       WHERE (u.phone_number = $1 OR u.mobile_number = $1 OR u.normalized_mobile_number = $1
              OR u.phone_number LIKE $2 OR u.mobile_number LIKE $2 OR u.normalized_mobile_number LIKE $2)
       ORDER BY
         (CASE WHEN UPPER(COALESCE(u.status, '')) = 'ACTIVE' THEN 1 ELSE 2 END),
         (CASE
            WHEN UPPER(COALESCE(u.user_role, u.role, '')) = 'COLLECTION_OPERATOR' THEN 1
            WHEN UPPER(COALESCE(u.user_role, u.role, '')) IN ('SHIFT_SUPERVISOR', 'SUPERVISOR') THEN 2
            ELSE 3
          END)
       LIMIT 1;`,
      [e164Phone, `%${clean10}`]
    );
  } catch (err: any) {
    logger.error({ err: err?.message }, 'Database error during operator verification query');
    throw new UnauthorizedError('Unable to verify operator account.');
  }

  if (!res || res.rows.length === 0) {
    logger.warn({ mobile: e164Phone.replace(/\d(?=\d{4})/g, '*') }, 'Operator OTP rejected: mobile number not found in authorized directory');
    throw new UnauthorizedError('Mobile number is not registered as an authorized operator.');
  }

  const row = res.rows[0];
  if (String(row.user_status || '').toUpperCase() !== 'ACTIVE') {
    logger.warn({ userId: row.id, status: row.user_status }, 'Operator OTP rejected: account is not active');
    throw new UnauthorizedError('Operator account is suspended or inactive.');
  }

  const effectiveRole = resolveAuthoritativeRoleFromColumns(row.secondary_role, row.base_role);
  if (!effectiveRole) {
    throw new UnauthorizedError('Mobile number is not registered as an authorized operator.');
  }

  if (CUSTOMER_ROLES.has(effectiveRole)) {
    logger.warn({ userId: row.id, role: effectiveRole }, 'Operator OTP rejected: account is registered as customer, not operator');
    throw new UnauthorizedError('This mobile number is registered as a customer and is not authorized to operate collection terminals.');
  }

  if (PLATFORM_ADMIN_ROLES.has(effectiveRole)) {
    logger.warn({ userId: row.id, role: effectiveRole }, 'Operator OTP rejected: platform staff cannot authenticate as collection operators');
    throw new ForbiddenError(
      'Super Admin and Platform Operator accounts are not authorized for collection terminal authentication.',
      'PORTAL_ROLE_FORBIDDEN'
    );
  }

  if (!AUTHORIZED_OPERATOR_ROLES.has(effectiveRole)) {
    logger.warn({ userId: row.id, role: effectiveRole }, 'Operator OTP rejected: unauthorized role');
    throw new UnauthorizedError('Mobile number is not registered as an authorized operator.');
  }

  if (!row.organization_id || String(row.org_status || '').toUpperCase() !== 'ACTIVE') {
    logger.warn({ userId: row.id, orgId: row.organization_id, orgStatus: row.org_status }, 'Operator OTP rejected: organization is missing or inactive');
    throw new UnauthorizedError(`Assigned dairy cooperative (${row.dairy_name || 'Dairy'}) is currently inactive or suspended.`);
  }

  return {
    ...row,
    effectiveRole,
  };
}

export class RequestOperatorOtpUseCase {
  constructor(private readonly otpService: IOtpService) {}

  public async execute(rawPhone: string): Promise<{ success: boolean; message: string; previewOtp?: string }> {
    if (!rawPhone || !rawPhone.trim()) {
      throw new DomainValidationError('Mobile number is required for operator login.');
    }

    const phone = new PhoneNumber(rawPhone);
    await resolveActiveOperatorRecord(phone.e164);

    return this.otpService.sendOtp(phone.e164, 'OPERATOR_LOGIN');
  }
}

export class VerifyOperatorOtpUseCase {
  constructor(
    private readonly otpService: IOtpService,
    private readonly tokenService: ITokenService
  ) {}

  public async execute(
    rawPhone: string,
    otp: string,
    deviceIdentifier?: string,
    deviceProofParams?: {
      deviceToken?: string;
      challenge?: string;
      deviceProof?: string;
      requireDeviceAuth?: boolean;
    }
  ): Promise<{
    token: string;
    refreshToken?: string;
    serverTime?: string;
    timezone?: string;
    businessDate?: string;
    shift?: string | null;
    isCollectionOpen?: boolean;
    nextWindowLabel?: string;
    amcEntitlement?: any;
    operator: {
      id: string;
      fullName: string;
      mobileNumber: string;
      role: string;
      permissions?: string[];
      dairyId: string;
      dairyName?: string | null;
      dairyCode?: string | null;
      centerId: string;
      centerName?: string;
      centerCode?: string;
      deviceId?: string;
    };
  }> {
    if (!rawPhone || !rawPhone.trim()) {
      throw new DomainValidationError('Mobile number is required.');
    }
    if (!otp || !otp.trim()) {
      throw new DomainValidationError('OTP verification code is required.');
    }

    const phone = new PhoneNumber(rawPhone);

    // Pre-verify active operator record before validating/consuming OTP
    await resolveActiveOperatorRecord(phone.e164);

    const isValid = await this.otpService.verifyOtp(phone.e164, otp, 'OPERATOR_LOGIN');
    if (!isValid) {
      throw new DomainValidationError('Invalid or expired OTP entered.');
    }

    // Re-verify persisted DB record atomically after OTP verification
    const row = await resolveActiveOperatorRecord(phone.e164);
    const effectiveRole = row.effectiveRole;
    const requiresDeviceAuth = Boolean(deviceProofParams?.requireDeviceAuth) || effectiveRole === 'COLLECTION_OPERATOR';

    if (requiresDeviceAuth && (!deviceIdentifier || !deviceIdentifier.trim())) {
      throw new UnauthorizedError(
        'Collection terminal login requires provisioned station credentials and device authentication.',
        'OFFLINE_DEVICE_AUTH_REQUIRED'
      );
    }

    // Server-side Registered Station Identity & Proof-of-Possession Verification
    let verifiedDeviceId: string | undefined = undefined;
    let verifiedDeviceCenterId: string | null = null;
    if (deviceIdentifier && deviceIdentifier.trim()) {
      const cleanDeviceId = deviceIdentifier.trim();
      const queryDeviceFromClient = async (client: { query: (text: string, params?: any[]) => Promise<{ rows: any[] }> }) => {
        try {
          const r = await client.query(
            `SELECT id, organization_id, center_id, device_identifier, status, is_blocked, revoked_at, device_token_hash, public_key
             FROM devices
             WHERE device_identifier = $1
             LIMIT 1;`,
            [cleanDeviceId]
          );
          return r.rows[0] || null;
        } catch (err: any) {
          if (err?.code === '42703' || /column\s+"?(?:is_blocked|revoked_at)"?\s+does not exist/i.test(String(err?.message || ''))) {
            const fallback = await client.query(
              `SELECT id, organization_id, center_id, device_identifier, status, device_token_hash, public_key
               FROM devices
               WHERE device_identifier = $1
               LIMIT 1;`,
              [cleanDeviceId]
            );
            return fallback.rows[0] || null;
          }
          if (err?.code === '42P01' || /relation\s+"?devices"?\s+does not exist/i.test(String(err?.message || ''))) {
            return null;
          }
          throw err;
        }
      };

      let dev: any = null;
      let deviceDb: { query: (text: string, params?: any[]) => Promise<any> } = db;

      if (row.organization_id) {
        try {
          const tenantDb = await tenantDbManager.getStrictTenantDb(row.organization_id);
          const tenantDev = await queryDeviceFromClient(tenantDb);
          if (tenantDev) {
            dev = tenantDev;
            deviceDb = tenantDb;
          }
        } catch {
          // Fall back to control-plane lookup below if tenant DB lookup is unavailable
        }
      }

      if (!dev) {
        const controlDev = await queryDeviceFromClient(db);
        if (controlDev) {
          dev = controlDev;
          deviceDb = db;
        }
      }

      if (!dev) {
        throw new UnauthorizedError(
          `Station '${cleanDeviceId}' is not registered with any dairy cooperative. Operational station registration required.`,
          'DEVICE_NOT_REGISTERED'
        );
      }

      if (dev.status === 'BLOCKED' || dev.is_blocked === true || dev.status === 'DECOMMISSIONED' || dev.status === 'REVOKED' || dev.revoked_at != null) {
        throw new UnauthorizedError(
          `Station '${cleanDeviceId}' status is ${dev.status}. Access from revoked or blocked station is strictly blocked.`,
          dev.status === 'BLOCKED' || dev.is_blocked === true ? 'DEVICE_BLOCKED' : 'DEVICE_REVOKED'
        );
      }

      if (dev.status !== 'ACTIVE') {
        throw new UnauthorizedError(
          `Station '${cleanDeviceId}' is not in ACTIVE state (current: ${dev.status}). Operational station login denied.`,
          'DEVICE_INACTIVE'
        );
      }

      if (dev.organization_id !== row.organization_id) {
        throw new UnauthorizedError(
          `Station '${cleanDeviceId}' belongs to a different dairy organization. Cross-organization station access is strictly blocked.`,
          'CROSS_TENANT_DEVICE_BLOCKED'
        );
      }

      // Cryptographic Proof of Possession Verification
      let proofVerified = false;

      // Method 1: Challenge-Response Proof (Replay-Resistant Single-Use Nonce)
      if (deviceProofParams?.challenge && deviceProofParams?.deviceProof) {
        if (!dev.device_token_hash) {
          throw new UnauthorizedError(
            `Station '${cleanDeviceId}' has no provisioned credential in registry. Re-provisioning required.`,
            'STATION_CREDENTIAL_MISSING'
          );
        }

        // Canonical verifier key is strictly the persisted device_token_hash (= SHA-256(deviceToken)).
        // If the client also supplied a raw deviceToken, it must match the persisted hash.
        if (deviceProofParams.deviceToken) {
          const candidateDerived = DeviceChallengeService.deriveProofKey(deviceProofParams.deviceToken);
          if (candidateDerived !== dev.device_token_hash) {
            throw new UnauthorizedError(
              `Invalid device credential provided for station '${cleanDeviceId}'. Proof of possession rejected.`,
              'INVALID_DEVICE_PROOF'
            );
          }
        }
        const verifierKey = dev.device_token_hash;

        // Atomically verify bindings, row-lock, verify cryptographic proof, and consume
        const verification = await deviceChallengeService.verifyAndConsumeProof({
          challenge: deviceProofParams.challenge,
          deviceIdentifier: cleanDeviceId,
          organizationId: row.organization_id,
          purpose: 'OPERATOR_LOGIN',
          candidateProof: deviceProofParams.deviceProof,
          proofKeyOrToken: verifierKey,
        });

        if (!verification.valid) {
          throw new UnauthorizedError(
            `Device challenge verification failed: ${verification.reason}`,
            'INVALID_DEVICE_PROOF'
          );
        }

        proofVerified = true;
      }
      // Method 2: Direct Device Provisioning Token Verification (Bearer Credential)
      else if (deviceProofParams?.deviceToken) {
        if (!dev.device_token_hash) {
          throw new UnauthorizedError(
            `Station '${cleanDeviceId}' has no provisioned credential in registry. Re-provisioning required.`,
            'STATION_CREDENTIAL_MISSING'
          );
        }

        const candidateHash = hashToken(deviceProofParams.deviceToken);
        const expectedHash = dev.device_token_hash;

        if (
          candidateHash.length === expectedHash.length &&
          crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(expectedHash))
        ) {
          proofVerified = true;
        } else {
          throw new UnauthorizedError(
            `Invalid device credential provided for station '${cleanDeviceId}'. Proof of possession rejected.`,
            'INVALID_DEVICE_PROOF'
          );
        }
      }

      if (!proofVerified) {
        throw new UnauthorizedError(
          `Station identity '${cleanDeviceId}' requires valid device credential or single-use challenge proof. Plain deviceIdentifier claiming is strictly prohibited.`,
          'OFFLINE_DEVICE_AUTH_REQUIRED'
        );
      }

      // Update last seen timestamp for the active device
      try {
        await deviceDb.query(`UPDATE devices SET last_seen_at = NOW() WHERE id = $1;`, [dev.id]);
      } catch {}

      verifiedDeviceId = dev.device_identifier;
      verifiedDeviceCenterId = dev.center_id || null;

      // Enforce collection-center restriction for center-scoped staff roles
      if (verifiedDeviceCenterId && !DAIRY_WIDE_OPERATOR_ROLES.has(effectiveRole)) {
        const assignRes = await db.query(
          `SELECT uca.center_id
           FROM user_center_assignments uca
           JOIN dairy_centers dc ON dc.id = uca.center_id
           WHERE uca.user_id = $1
             AND dc.organization_id = $2;`,
          [row.id, row.organization_id]
        );
        const assignedCenters = (assignRes.rows as Array<{ center_id: string }>).map((r) =>
          String(r.center_id).toLowerCase()
        );
        if (assignedCenters.length > 0 && !assignedCenters.includes(String(verifiedDeviceCenterId).toLowerCase())) {
          throw new ForbiddenError(
            `Operator is not assigned to collection center '${verifiedDeviceCenterId}'. Cross-center terminal login is denied.`,
            'CROSS_CENTER_DEVICE_BLOCKED'
          );
        }
      }
    }

    // Resolve assigned center (operator assignment -> station center -> control-plane primary -> tenant operational DB)
    let centerId: string = row.assigned_center_id || '';
    let centerName = row.assigned_center_name || 'Main Collection Center';
    let centerCode = row.assigned_center_code || 'C-01';

    if (!centerId && verifiedDeviceCenterId && row.organization_id) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(row.organization_id);
        const devCenterRes = await tenantDb.query<{ id: string; name: string; code: string }>(
          `SELECT id, name, code FROM dairy_centers WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' LIMIT 1;`,
          [verifiedDeviceCenterId, row.organization_id]
        );
        if (devCenterRes.rows.length > 0) {
          centerId = devCenterRes.rows[0]!.id;
          centerName = devCenterRes.rows[0]!.name;
          centerCode = devCenterRes.rows[0]!.code;
        }
      } catch {}
    }

    if (!centerId) {
      centerId = row.primary_center_id || '';
      centerName = row.primary_center_name || centerName;
      centerCode = row.primary_center_code || centerCode;
    }

    if (!centerId && row.organization_id) {
      try {
        const centerRes = await db.query(
          `SELECT id, name, code FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
          [row.organization_id]
        );
        if (centerRes.rows.length > 0) {
          centerId = centerRes.rows[0].id;
          centerName = centerRes.rows[0].name;
          centerCode = centerRes.rows[0].code;
        }
      } catch {}
    }

    if (!centerId && row.organization_id) {
      try {
        const tenantDb = await tenantDbManager.getStrictTenantDb(row.organization_id);
        const tenantCenterRes = await tenantDb.query<{ id: string; name: string; code: string }>(
          `SELECT id, name, code FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`,
          [row.organization_id]
        );
        if (tenantCenterRes.rows.length > 0) {
          centerId = tenantCenterRes.rows[0]!.id;
          centerName = tenantCenterRes.rows[0]!.name;
          centerCode = tenantCenterRes.rows[0]!.code;
        }
      } catch {}
    }

    const permSummary = await permissionService.getUserEffectivePermissions({
      userId: row.id,
      organizationId: row.organization_id,
      role: effectiveRole,
    });
    const amcEntitlement = await amcEntitlementService.getDairyEntitlement(row.organization_id);
    if (amcEntitlement.collectionAccess === 'BLOCKED') {
      throw new UnauthorizedError(
        amcEntitlement.warningBanner ||
          'Collection App access is blocked due to AMC expiry/suspension policy.'
      );
    }
    const timeCtx = await getAuthoritativeServerTimeContext({
      organizationId: row.organization_id,
      centerId: centerId || undefined,
    });

    const token = this.tokenService.signToken({
      userId: row.id,
      organizationId: row.organization_id,
      ...(centerId ? { centerId } : {}),
      role: effectiveRole,
      actorType: 'STAFF',
      deviceId: verifiedDeviceId,
      tokenType: 'access',
    });

    const refreshToken = this.tokenService.signToken(
      {
        userId: row.id,
        organizationId: row.organization_id,
        ...(centerId ? { centerId } : {}),
        role: effectiveRole,
        actorType: 'STAFF',
        deviceId: verifiedDeviceId,
        tokenType: 'refresh',
      },
      30 * 86400
    );

    return {
      token,
      refreshToken,
      serverTime: timeCtx.serverTime,
      timezone: timeCtx.timezone,
      businessDate: timeCtx.businessDate,
      shift: timeCtx.shift,
      isCollectionOpen: timeCtx.isCollectionOpen,
      nextWindowLabel: timeCtx.nextWindowLabel,
      amcEntitlement,
      operator: {
        id: row.id,
        fullName: row.full_name,
        mobileNumber: row.mobile_number || phone.e164,
        role: effectiveRole,
        permissions: permSummary.effectivePermissions,
        dairyId: row.organization_id,
        dairyName: row.dairy_name || null,
        dairyCode: row.dairy_code || null,
        centerId: centerId,
        centerName: centerName,
        centerCode: centerCode,
        deviceId: verifiedDeviceId,
      },
    };
  }
}
