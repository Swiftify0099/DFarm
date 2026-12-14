import crypto from 'node:crypto';
import { DomainValidationError, UnauthorizedError } from '../../../domain/errors/index.js';
import { PhoneNumber } from '../../../domain/value-objects/index.js';
import { db } from '../../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { logger } from '../../../shared/logger/index.js';
import { hashToken } from '../../../security.js';
import { deviceChallengeService, DeviceChallengeService } from '../../../infrastructure/security/DeviceChallengeService.js';
import { permissionService } from '../../services/PermissionService.js';
import { amcEntitlementService } from '../../services/AmcEntitlementService.js';
import { getAuthoritativeServerTimeContext } from '../../services/DairyTimeService.js';
import { normalizeRoleKey } from '@dfarm/shared-types';
const AUTHORIZED_OPERATOR_ROLES = new Set([
    'COLLECTION_OPERATOR',
    'SHIFT_SUPERVISOR',
    'SUPERVISOR',
    'CENTER_MANAGER',
    'PRIMARY_DAIRY_ADMIN',
    'DAIRY_ADMIN',
    'SUPER_ADMIN',
]);
const CUSTOMER_ROLES = new Set([
    'FARMER_CUSTOMER',
    'GUEST_FARMER',
    'CUSTOMER',
]);
export class RequestOperatorOtpUseCase {
    otpService;
    constructor(otpService) {
        this.otpService = otpService;
    }
    async execute(rawPhone) {
        if (!rawPhone || !rawPhone.trim()) {
            throw new DomainValidationError('Mobile number is required for operator login.');
        }
        const phone = new PhoneNumber(rawPhone);
        const clean10 = phone.e164.replace(/\D/g, '').slice(-10);
        const sql = `
      SELECT 
        u.id, 
        u.full_name, 
        u.role, 
        u.status, 
        u.organization_id,
        o.status AS org_status,
        o.name AS org_name
      FROM users u
      LEFT JOIN organizations o ON o.id = u.organization_id
      WHERE (u.phone_number = $1 OR u.mobile_number = $1 OR u.normalized_mobile_number = $1
             OR u.phone_number LIKE $2 OR u.mobile_number LIKE $2 OR u.normalized_mobile_number LIKE $2)
      ORDER BY 
        (CASE WHEN u.status = 'ACTIVE' THEN 1 ELSE 2 END),
        (CASE WHEN u.role = 'COLLECTION_OPERATOR' THEN 1 WHEN u.role IN ('SHIFT_SUPERVISOR', 'SUPERVISOR') THEN 2 ELSE 3 END)
      LIMIT 1;
    `;
        const res = await db.query(sql, [phone.e164, `%${clean10}`]);
        if (res.rows.length === 0) {
            logger.warn({ mobile: phone.e164.replace(/\d(?=\d{4})/g, '*') }, 'Operator OTP rejected: mobile number not found in authorized directory');
            throw new UnauthorizedError('Mobile number is not registered as an authorized operator.');
        }
        const user = res.rows[0];
        // Check account status
        if (user.status && user.status !== 'ACTIVE') {
            logger.warn({ userId: user.id, status: user.status }, 'Operator OTP rejected: account is not active');
            throw new UnauthorizedError('Operator account is suspended or inactive.');
        }
        // Role-based authorization check
        const userRole = (user.role || '').toUpperCase();
        if (CUSTOMER_ROLES.has(userRole)) {
            logger.warn({ userId: user.id, role: userRole }, 'Operator OTP rejected: account is registered as customer, not operator');
            throw new UnauthorizedError('This mobile number is registered as a customer and is not authorized to operate collection terminals.');
        }
        if (!AUTHORIZED_OPERATOR_ROLES.has(userRole)) {
            logger.warn({ userId: user.id, role: userRole }, 'Operator OTP rejected: unauthorized role');
            throw new UnauthorizedError('Mobile number is not registered as an authorized operator.');
        }
        // Organization status check
        if (user.org_status && user.org_status !== 'ACTIVE' && userRole !== 'SUPER_ADMIN') {
            logger.warn({ userId: user.id, orgId: user.organization_id, orgStatus: user.org_status }, 'Operator OTP rejected: organization is not active');
            throw new UnauthorizedError(`Assigned dairy cooperative (${user.org_name || 'Dairy'}) is currently inactive or suspended.`);
        }
        return this.otpService.sendOtp(phone.e164, 'OPERATOR_LOGIN');
    }
}
export class VerifyOperatorOtpUseCase {
    otpService;
    tokenService;
    constructor(otpService, tokenService) {
        this.otpService = otpService;
        this.tokenService = tokenService;
    }
    async execute(rawPhone, otp, deviceIdentifier, deviceProofParams) {
        if (!rawPhone || !rawPhone.trim()) {
            throw new DomainValidationError('Mobile number is required.');
        }
        if (!otp || !otp.trim()) {
            throw new DomainValidationError('OTP verification code is required.');
        }
        const phone = new PhoneNumber(rawPhone);
        const isValid = await this.otpService.verifyOtp(phone.e164, otp, 'OPERATOR_LOGIN');
        if (!isValid) {
            throw new DomainValidationError('Invalid or expired OTP entered.');
        }
        let row = null;
        const clean10 = phone.e164.replace(/\D/g, '').slice(-10);
        try {
            const sql = `
        SELECT 
          u.id, 
          u.full_name, 
          COALESCE(u.phone_number, u.mobile_number, u.normalized_mobile_number) AS mobile_number, 
          u.role AS user_role, 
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
          (CASE WHEN u.status = 'ACTIVE' THEN 1 ELSE 2 END),
          (CASE WHEN u.role = 'COLLECTION_OPERATOR' THEN 1 WHEN u.role IN ('SHIFT_SUPERVISOR', 'SUPERVISOR') THEN 2 ELSE 3 END)
        LIMIT 1;
      `;
            const res = await db.query(sql, [phone.e164, `%${clean10}`]);
            if (res.rows.length > 0) {
                row = res.rows[0];
            }
        }
        catch (err) {
            logger.error({ err: err.message }, 'Database error during operator verification query');
        }
        if (!row) {
            throw new UnauthorizedError('This mobile number is not registered as an authorized operator.');
        }
        // Validate account status
        if (row.user_status && row.user_status !== 'ACTIVE') {
            throw new UnauthorizedError('Operator account is suspended or inactive.');
        }
        // Role-based authorization
        const roleRaw = (row.user_role || '').toUpperCase();
        if (CUSTOMER_ROLES.has(roleRaw)) {
            throw new UnauthorizedError('This account is registered as a customer and is not authorized to operate collection terminals.');
        }
        if (!AUTHORIZED_OPERATOR_ROLES.has(roleRaw)) {
            throw new UnauthorizedError('This mobile number is not registered as an authorized operator.');
        }
        // Validate organization status
        if (row.org_status && row.org_status !== 'ACTIVE' && roleRaw !== 'SUPER_ADMIN') {
            throw new UnauthorizedError(`Assigned dairy cooperative (${row.dairy_name || 'Dairy'}) is currently inactive or suspended.`);
        }
        const effectiveRole = normalizeRoleKey(roleRaw) || 'COLLECTION_OPERATOR';
        const requiresDeviceAuth = Boolean(deviceProofParams?.requireDeviceAuth) || effectiveRole === 'COLLECTION_OPERATOR';
        if (requiresDeviceAuth && (!deviceIdentifier || !deviceIdentifier.trim())) {
            throw new UnauthorizedError('Collection terminal login requires provisioned station credentials and device authentication.', 'OFFLINE_DEVICE_AUTH_REQUIRED');
        }
        // Server-side Registered Station Identity & Proof-of-Possession Verification
        let verifiedDeviceId = undefined;
        let verifiedDeviceCenterId = null;
        if (deviceIdentifier && deviceIdentifier.trim()) {
            const cleanDeviceId = deviceIdentifier.trim();
            const queryDeviceFromClient = async (client) => {
                try {
                    const r = await client.query(`SELECT id, organization_id, center_id, device_identifier, status, is_blocked, revoked_at, device_token_hash, public_key
             FROM devices
             WHERE device_identifier = $1
             LIMIT 1;`, [cleanDeviceId]);
                    return r.rows[0] || null;
                }
                catch (err) {
                    if (err?.code === '42703' || /column\s+"?(?:is_blocked|revoked_at)"?\s+does not exist/i.test(String(err?.message || ''))) {
                        const fallback = await client.query(`SELECT id, organization_id, center_id, device_identifier, status, device_token_hash, public_key
               FROM devices
               WHERE device_identifier = $1
               LIMIT 1;`, [cleanDeviceId]);
                        return fallback.rows[0] || null;
                    }
                    if (err?.code === '42P01' || /relation\s+"?devices"?\s+does not exist/i.test(String(err?.message || ''))) {
                        return null;
                    }
                    throw err;
                }
            };
            let dev = null;
            let deviceDb = db;
            if (row.organization_id) {
                try {
                    const tenantDb = await tenantDbManager.getStrictTenantDb(row.organization_id);
                    const tenantDev = await queryDeviceFromClient(tenantDb);
                    if (tenantDev) {
                        dev = tenantDev;
                        deviceDb = tenantDb;
                    }
                }
                catch {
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
                throw new UnauthorizedError(`Station '${cleanDeviceId}' is not registered with any dairy cooperative. Operational station registration required.`, 'DEVICE_NOT_REGISTERED');
            }
            if (dev.status === 'BLOCKED' || dev.is_blocked === true || dev.status === 'DECOMMISSIONED' || dev.status === 'REVOKED' || dev.revoked_at != null) {
                throw new UnauthorizedError(`Station '${cleanDeviceId}' status is ${dev.status}. Access from revoked or blocked station is strictly blocked.`, dev.status === 'BLOCKED' || dev.is_blocked === true ? 'DEVICE_BLOCKED' : 'DEVICE_REVOKED');
            }
            if (dev.status !== 'ACTIVE') {
                throw new UnauthorizedError(`Station '${cleanDeviceId}' is not in ACTIVE state (current: ${dev.status}). Operational station login denied.`, 'DEVICE_INACTIVE');
            }
            if (dev.organization_id !== row.organization_id) {
                throw new UnauthorizedError(`Station '${cleanDeviceId}' belongs to a different dairy organization. Cross-organization station access is strictly blocked.`, 'CROSS_TENANT_DEVICE_BLOCKED');
            }
            // Cryptographic Proof of Possession Verification
            let proofVerified = false;
            // Method 1: Challenge-Response Proof (Replay-Resistant Single-Use Nonce)
            if (deviceProofParams?.challenge && deviceProofParams?.deviceProof) {
                if (!dev.device_token_hash) {
                    throw new UnauthorizedError(`Station '${cleanDeviceId}' has no provisioned credential in registry. Re-provisioning required.`, 'STATION_CREDENTIAL_MISSING');
                }
                // Canonical verifier key is strictly the persisted device_token_hash (= SHA-256(deviceToken)).
                // If the client also supplied a raw deviceToken, it must match the persisted hash.
                if (deviceProofParams.deviceToken) {
                    const candidateDerived = DeviceChallengeService.deriveProofKey(deviceProofParams.deviceToken);
                    if (candidateDerived !== dev.device_token_hash) {
                        throw new UnauthorizedError(`Invalid device credential provided for station '${cleanDeviceId}'. Proof of possession rejected.`, 'INVALID_DEVICE_PROOF');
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
                    throw new UnauthorizedError(`Device challenge verification failed: ${verification.reason}`, 'INVALID_DEVICE_PROOF');
                }
                proofVerified = true;
            }
            // Method 2: Direct Device Provisioning Token Verification (Bearer Credential)
            else if (deviceProofParams?.deviceToken) {
                if (!dev.device_token_hash) {
                    throw new UnauthorizedError(`Station '${cleanDeviceId}' has no provisioned credential in registry. Re-provisioning required.`, 'STATION_CREDENTIAL_MISSING');
                }
                const candidateHash = hashToken(deviceProofParams.deviceToken);
                const expectedHash = dev.device_token_hash;
                if (candidateHash.length === expectedHash.length &&
                    crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(expectedHash))) {
                    proofVerified = true;
                }
                else {
                    throw new UnauthorizedError(`Invalid device credential provided for station '${cleanDeviceId}'. Proof of possession rejected.`, 'INVALID_DEVICE_PROOF');
                }
            }
            if (!proofVerified) {
                throw new UnauthorizedError(`Station identity '${cleanDeviceId}' requires valid device credential or single-use challenge proof. Plain deviceIdentifier claiming is strictly prohibited.`, 'OFFLINE_DEVICE_AUTH_REQUIRED');
            }
            // Update last seen timestamp for the active device
            try {
                await deviceDb.query(`UPDATE devices SET last_seen_at = NOW() WHERE id = $1;`, [dev.id]);
            }
            catch { }
            verifiedDeviceId = dev.device_identifier;
            verifiedDeviceCenterId = dev.center_id || null;
        }
        // Resolve assigned center (operator assignment -> station center -> control-plane primary -> tenant operational DB)
        let centerId = row.assigned_center_id || null;
        let centerName = row.assigned_center_name || 'Main Collection Center';
        let centerCode = row.assigned_center_code || 'C-01';
        if (!centerId && verifiedDeviceCenterId && row.organization_id) {
            try {
                const tenantDb = await tenantDbManager.getStrictTenantDb(row.organization_id);
                const devCenterRes = await tenantDb.query(`SELECT id, name, code FROM dairy_centers WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' LIMIT 1;`, [verifiedDeviceCenterId, row.organization_id]);
                if (devCenterRes.rows.length > 0) {
                    centerId = devCenterRes.rows[0].id;
                    centerName = devCenterRes.rows[0].name;
                    centerCode = devCenterRes.rows[0].code;
                }
            }
            catch { }
        }
        if (!centerId) {
            centerId = row.primary_center_id || null;
            centerName = row.primary_center_name || centerName;
            centerCode = row.primary_center_code || centerCode;
        }
        if (!centerId && row.organization_id) {
            try {
                const centerRes = await db.query(`SELECT id, name, code FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`, [row.organization_id]);
                if (centerRes.rows.length > 0) {
                    centerId = centerRes.rows[0].id;
                    centerName = centerRes.rows[0].name;
                    centerCode = centerRes.rows[0].code;
                }
            }
            catch { }
        }
        if (!centerId && row.organization_id) {
            try {
                const tenantDb = await tenantDbManager.getStrictTenantDb(row.organization_id);
                const tenantCenterRes = await tenantDb.query(`SELECT id, name, code FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' ORDER BY created_at ASC LIMIT 1;`, [row.organization_id]);
                if (tenantCenterRes.rows.length > 0) {
                    centerId = tenantCenterRes.rows[0].id;
                    centerName = tenantCenterRes.rows[0].name;
                    centerCode = tenantCenterRes.rows[0].code;
                }
            }
            catch { }
        }
        const permSummary = await permissionService.getUserEffectivePermissions({
            userId: row.id,
            organizationId: row.organization_id,
            role: effectiveRole,
        });
        const amcEntitlement = await amcEntitlementService.getDairyEntitlement(row.organization_id);
        if (amcEntitlement.collectionAccess === 'BLOCKED') {
            throw new UnauthorizedError(amcEntitlement.warningBanner ||
                'Collection App access is blocked due to AMC expiry/suspension policy.');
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
        const refreshToken = this.tokenService.signToken({
            userId: row.id,
            organizationId: row.organization_id,
            ...(centerId ? { centerId } : {}),
            role: effectiveRole,
            actorType: 'STAFF',
            deviceId: verifiedDeviceId,
            tokenType: 'refresh',
        }, 30 * 86400);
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
//# sourceMappingURL=OperatorAuthUseCases.js.map