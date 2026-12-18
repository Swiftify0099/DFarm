import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { RequestOperatorOtpUseCase, VerifyOperatorOtpUseCase, RequestCustomerOtpUseCase, VerifyCustomerOtpUseCase, RequestAdminOtpUseCase, VerifyAdminOtpUseCase, RefreshTokenUseCase, SelectDairyMembershipUseCase, } from '../../application/use-cases/index.js';
import { loadActiveStaffCenters } from '../../application/use-cases/auth/AdminAuthUseCases.js';
import { DoveOtpService, doveOtpService, PLATFORM_ADMIN_ROLES, isRoleAllowedForAdminScope, resolveAuthoritativeRoleFromColumns, } from '../../infrastructure/otp/DoveOtpService.js';
import { DomainValidationError } from '../../domain/errors/index.js';
import { HmacJwtTokenService } from '../../infrastructure/security/HmacJwtTokenService.js';
import { PostgresCustomerRepository } from '../../infrastructure/repositories/PostgresCustomerRepository.js';
import { PostgresCustomerMembershipRepository } from '../../infrastructure/repositories/PostgresCustomerMembershipRepository.js';
import { authenticate } from '../middleware/authenticate.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { PhoneNumber } from '../../domain/value-objects/index.js';
import { deviceChallengeService } from '../../infrastructure/security/DeviceChallengeService.js';
import { tokenRevocationService } from '../../infrastructure/security/TokenRevocationService.js';
import unifiedAuthRoutes from './unified-auth.routes.js';
export function serializeOtpResponse(result) {
    const allowTestPreview = DoveOtpService.isStrictTestMode();
    const payload = {
        success: Boolean(result.success),
        message: result.message,
    };
    if (result.cooldownSeconds !== undefined) {
        payload.cooldownSeconds = result.cooldownSeconds;
    }
    if (result.expiresAt !== undefined) {
        payload.expiresAt = result.expiresAt;
    }
    if (allowTestPreview && typeof result.previewOtp === 'string') {
        payload.previewOtp = result.previewOtp;
    }
    return payload;
}
const router = Router();
const otpService = doveOtpService;
const tokenService = new HmacJwtTokenService();
const customerRepo = new PostgresCustomerRepository();
const membershipRepo = new PostgresCustomerMembershipRepository();
const requestOperatorOtp = new RequestOperatorOtpUseCase(otpService);
const verifyOperatorOtp = new VerifyOperatorOtpUseCase(otpService, tokenService);
const requestCustomerOtp = new RequestCustomerOtpUseCase(otpService);
const verifyCustomerOtp = new VerifyCustomerOtpUseCase(otpService, tokenService, customerRepo, membershipRepo);
const selectDairyMembership = new SelectDairyMembershipUseCase(membershipRepo, tokenService, customerRepo);
const requestAdminOtp = new RequestAdminOtpUseCase(otpService);
const verifyAdminOtp = new VerifyAdminOtpUseCase(otpService, tokenService);
const refreshTokenUseCase = new RefreshTokenUseCase(tokenService);
// IP-level rate limiting for OTP requests and verification to prevent brute-force / abuse
const otpRequestLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: () => (process.env['NODE_ENV'] === 'test' ? 200 : 10), // Max 10 OTP requests per minute per IP in production
    message: { success: false, error: 'Too many OTP requests from this IP. Please wait a minute.' },
    standardHeaders: true,
    legacyHeaders: false,
});
const otpVerifyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => (process.env['NODE_ENV'] === 'test' ? 200 : 20), // Max 20 verification attempts per minute per IP
    message: { success: false, error: 'Too many verification attempts from this IP. Please wait a minute.' },
    standardHeaders: true,
    legacyHeaders: false,
});
// ============================================================================
// 0. Lightweight Auth Health Check
// ============================================================================
router.get('/health', (_req, res) => {
    res.status(200).json({ success: true, status: 'healthy', timestamp: new Date().toISOString() });
});
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function findDeviceForChallenge(params) {
    const cleanDeviceId = params.deviceIdentifier.trim();
    const queryClient = async (client) => {
        try {
            const r = await client.query(`SELECT id, organization_id, status, is_blocked, revoked_at, device_token_hash
         FROM devices
         WHERE device_identifier = $1
         LIMIT 1;`, [cleanDeviceId]);
            return r.rows[0] || null;
        }
        catch (err) {
            if (err?.code === '42703' || /column\s+"?(?:is_blocked|revoked_at)"?\s+does not exist/i.test(String(err?.message || ''))) {
                const fallback = await client.query(`SELECT id, organization_id, status, device_token_hash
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
    if (params.organizationId && UUID_REGEX.test(params.organizationId.trim())) {
        try {
            const tenantDb = await tenantDbManager.getStrictTenantDb(params.organizationId.trim());
            const dev = await queryClient(tenantDb);
            if (dev)
                return dev;
        }
        catch { }
    }
    if (params.mobileNumber && params.mobileNumber.trim()) {
        try {
            const phone = new PhoneNumber(params.mobileNumber);
            const clean10 = phone.e164.replace(/\D/g, '').slice(-10);
            const userRes = await db.query(`SELECT organization_id
         FROM users
         WHERE (phone_number = $1 OR mobile_number = $1 OR normalized_mobile_number = $1
                OR phone_number LIKE $2 OR mobile_number LIKE $2 OR normalized_mobile_number LIKE $2)
           AND organization_id IS NOT NULL
         ORDER BY (CASE WHEN status = 'ACTIVE' THEN 1 ELSE 2 END)
         LIMIT 1;`, [phone.e164, `%${clean10}`]);
            const userOrgId = userRes.rows[0]?.organization_id;
            if (userOrgId) {
                const tenantDb = await tenantDbManager.getStrictTenantDb(userOrgId);
                const dev = await queryClient(tenantDb);
                if (dev)
                    return dev;
            }
        }
        catch { }
    }
    // Fallback to control-plane DB (e.g., single-DB test/dev setup)
    const controlDev = await queryClient(db).catch(() => null);
    if (controlDev)
        return controlDev;
    // Fallback to bounded scan across active tenant DBs
    try {
        let afterDairyId = null;
        for (let page = 0; page < 10; page++) {
            const orgIds = await tenantDbManager.listActiveTenantOrganizationIds({ afterDairyId, limit: 100 });
            if (orgIds.length === 0)
                break;
            for (const orgId of orgIds) {
                try {
                    const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);
                    const dev = await queryClient(tenantDb);
                    if (dev)
                        return dev;
                }
                catch { }
            }
            if (orgIds.length < 100)
                break;
            afterDairyId = orgIds[orgIds.length - 1];
        }
    }
    catch { }
    for (const tenantClient of tenantDbManager.getAllTenantDbs()) {
        try {
            const dev = await queryClient(tenantClient);
            if (dev)
                return dev;
        }
        catch { }
    }
    return null;
}
// ============================================================================
// 1. Operator OTP & Device Challenge (Collection App Kiosk)
// ============================================================================
router.post('/device/challenge', otpRequestLimiter, async (req, res, next) => {
    try {
        const { deviceIdentifier, organizationId, mobileNumber, phone } = req.body;
        if (!deviceIdentifier || !deviceIdentifier.trim()) {
            res.status(400).json({ success: false, error: 'deviceIdentifier is required to generate challenge' });
            return;
        }
        const cleanDeviceId = deviceIdentifier.trim();
        const dev = await findDeviceForChallenge({
            deviceIdentifier: cleanDeviceId,
            organizationId: typeof organizationId === 'string' ? organizationId : undefined,
            mobileNumber: typeof (mobileNumber || phone) === 'string' ? (mobileNumber || phone) : undefined,
        });
        if (!dev) {
            res.status(404).json({ success: false, error: `Station '${cleanDeviceId}' is not registered` });
            return;
        }
        if (dev.is_blocked === true || dev.revoked_at != null || dev.status === 'BLOCKED' || dev.status === 'REVOKED' || dev.status === 'DECOMMISSIONED') {
            res.status(403).json({
                success: false,
                errorCode: dev.is_blocked === true || dev.status === 'BLOCKED' ? 'DEVICE_BLOCKED' : 'DEVICE_REVOKED',
                error: `Station '${cleanDeviceId}' status is ${dev.status}. Challenge generation denied.`,
            });
            return;
        }
        if (dev.status !== 'ACTIVE') {
            res.status(403).json({ success: false, error: `Station '${cleanDeviceId}' status is ${dev.status}. Challenge generation denied.` });
            return;
        }
        if (!dev.device_token_hash) {
            res.status(403).json({
                success: false,
                errorCode: 'STATION_CREDENTIAL_MISSING',
                error: `Station '${cleanDeviceId}' has no provisioned credential in registry. Re-provisioning required.`,
            });
            return;
        }
        const challenge = await deviceChallengeService.createChallenge(cleanDeviceId, dev.organization_id);
        res.json({ success: true, ...challenge });
    }
    catch (err) {
        next(err);
    }
});
router.post('/operator/otp/request', otpRequestLimiter, async (req, res, next) => {
    try {
        const { mobileNumber, phone } = req.body;
        const result = await requestOperatorOtp.execute(mobileNumber || phone);
        res.json(serializeOtpResponse(result));
    }
    catch (err) {
        next(err);
    }
});
router.post('/operator/otp/verify', otpVerifyLimiter, async (req, res, next) => {
    try {
        const { mobileNumber, phone, otp, deviceIdentifier, deviceId, deviceToken, deviceProof, challenge, requireDeviceAuth, } = req.body;
        const headerToken = req.headers['x-device-token'] ||
            req.headers['x-device-credential'];
        const activeToken = deviceToken || headerToken;
        const isCollectionKiosk = Boolean(requireDeviceAuth) ||
            String(req.headers['x-client-app'] || '').trim().toLowerCase() === 'dfarm-collection-app';
        const result = await verifyOperatorOtp.execute(mobileNumber || phone, otp, deviceIdentifier || deviceId, {
            deviceToken: activeToken,
            challenge,
            deviceProof,
            requireDeviceAuth: isCollectionKiosk,
        });
        res.json({ success: true, ...result });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 2. Customer OTP (Farmer Mobile App)
// ============================================================================
const requestCustomerOtpHandler = async (req, res, next) => {
    try {
        const { mobileNumber, phone } = req.body;
        const result = await requestCustomerOtp.execute(mobileNumber || phone);
        res.json(serializeOtpResponse(result));
    }
    catch (err) {
        next(err);
    }
};
const verifyCustomerOtpHandler = async (req, res, next) => {
    try {
        const { mobileNumber, phone, otp } = req.body;
        const result = await verifyCustomerOtp.execute(mobileNumber || phone, otp);
        res.json({ success: true, ...result });
    }
    catch (err) {
        next(err);
    }
};
router.post('/request-otp', otpRequestLimiter, requestCustomerOtpHandler);
router.post('/customer/request-otp', otpRequestLimiter, requestCustomerOtpHandler);
router.post('/verify-otp', otpVerifyLimiter, verifyCustomerOtpHandler);
router.post('/customer/verify-otp', otpVerifyLimiter, verifyCustomerOtpHandler);
router.post('/customer/select-dairy', authenticate, async (req, res, next) => {
    try {
        const dairyId = req.body.dairyId || req.body.organizationId;
        if (!dairyId) {
            res.status(400).json({ success: false, error: 'dairyId is required.' });
            return;
        }
        const result = await selectDairyMembership.execute({
            globalCustomerId: req.user?.globalCustomerId,
            dairyId,
            tenantCustomerId: req.user?.userId,
            phone: req.user?.phoneNumber,
            personId: req.user?.personId,
            mobileDeviceId: req.user?.mobileDeviceId,
            mobileDeviceSlot: req.user?.mobileDeviceSlot,
            mobileSessionVersion: req.user?.mobileSessionVersion,
        });
        res.json({ success: true, ...result });
    }
    catch (err) {
        next(err);
    }
});
// Unified Identity & Personal Device Security Routes (DDFarm Phase 0A)
router.use('/unified', unifiedAuthRoutes);
// ============================================================================
// 3. Admin OTP (Dairy Staff Portal & Platform Super Admin Portal Separation)
// ============================================================================
function resolveAdminAuthScope(req, explicitScope) {
    if (explicitScope) {
        return explicitScope;
    }
    const rawPortal = (typeof req.body?.portal === 'string' && req.body.portal) ||
        (typeof req.body?.authScope === 'string' && req.body.authScope) ||
        (typeof req.query?.['portal'] === 'string' && req.query['portal']) ||
        '';
    const cleanPortal = rawPortal.trim().toUpperCase();
    if (cleanPortal) {
        if (cleanPortal === 'DAIRY_ADMIN' || cleanPortal === 'DAIRY_STAFF') {
            return 'DAIRY_ADMIN';
        }
        if (cleanPortal === 'SUPER_ADMIN' || cleanPortal === 'PLATFORM_ADMIN') {
            return 'PLATFORM_ADMIN';
        }
        throw new DomainValidationError(`Unsupported authentication portal scope '${rawPortal}'.`);
    }
    const clientApp = String(req.headers['x-client-app'] || '').trim().toLowerCase();
    if (clientApp === 'dfarm-dairy-admin' || clientApp === 'dfarm-collection-app') {
        return 'DAIRY_ADMIN';
    }
    if (clientApp === 'dfarm-super-admin') {
        return 'PLATFORM_ADMIN';
    }
    return 'ANY_ADMIN';
}
function createAdminOtpRequestHandler(explicitScope) {
    return async (req, res, next) => {
        try {
            const { mobileNumber, phone, mobile } = req.body || {};
            const rawPhone = mobileNumber || phone || mobile;
            if (!rawPhone) {
                res.status(400).json({ success: false, error: 'Mobile number is required' });
                return;
            }
            const authScope = resolveAdminAuthScope(req, explicitScope);
            const ip = req.ip || req.socket.remoteAddress;
            const result = await requestAdminOtp.execute(rawPhone, ip, authScope);
            res.json(serializeOtpResponse(result));
        }
        catch (err) {
            next(err);
        }
    };
}
function createAdminOtpVerifyHandler(explicitScope) {
    return async (req, res, next) => {
        try {
            const { mobileNumber, phone, mobile, otp, code } = req.body || {};
            const rawPhone = mobileNumber || phone || mobile;
            const rawOtp = otp || code;
            if (!rawPhone) {
                res.status(400).json({ success: false, error: 'Phone / mobile number is required' });
                return;
            }
            if (!rawOtp) {
                res.status(400).json({ success: false, error: 'Verification OTP code is required' });
                return;
            }
            const authScope = resolveAdminAuthScope(req, explicitScope);
            const result = await verifyAdminOtp.execute(rawPhone, rawOtp, authScope);
            res.json({ success: true, ...result });
        }
        catch (err) {
            next(err);
        }
    };
}
function createAdminMeHandler(explicitScope) {
    return async (req, res, next) => {
        try {
            const authScope = resolveAdminAuthScope(req, explicitScope);
            const userId = req.user?.userId;
            if (!userId || req.user?.actorType !== 'STAFF') {
                res.status(401).json({ success: false, error: 'Unauthorized: missing staff authentication context' });
                return;
            }
            let row = null;
            try {
                const queryRes = await db.query(`SELECT 
             u.id, 
             u.full_name, 
             COALESCE(u.phone_number, u.mobile_number) AS mobile_number,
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
           WHERE u.id = $1
           LIMIT 1;`, [userId]);
                if (queryRes.rows.length > 0) {
                    row = queryRes.rows[0];
                }
            }
            catch {
                res.status(503).json({ success: false, error: 'Unable to verify administrator session' });
                return;
            }
            if (!row) {
                res.status(401).json({ success: false, error: 'Administrator user record not found' });
                return;
            }
            if (String(row.user_status || '').toUpperCase() !== 'ACTIVE') {
                res.status(403).json({ success: false, error: 'Administrator account is suspended or inactive' });
                return;
            }
            const resolvedRole = resolveAuthoritativeRoleFromColumns(row.secondary_role, row.base_role);
            if (!resolvedRole) {
                res.status(403).json({ success: false, error: 'Account role is not authorized for administrator access' });
                return;
            }
            const isPlatformStaff = PLATFORM_ADMIN_ROLES.has(resolvedRole);
            if (authScope === 'DAIRY_ADMIN' && isPlatformStaff) {
                res.status(403).json({
                    success: false,
                    code: 'PORTAL_ROLE_FORBIDDEN',
                    error: 'Super Admin and Platform Operator accounts are not authorized for Dairy Admin access',
                });
                return;
            }
            if (authScope === 'PLATFORM_ADMIN' && !isPlatformStaff) {
                res.status(403).json({
                    success: false,
                    code: 'PORTAL_ROLE_FORBIDDEN',
                    error: 'Only Super Admin or Platform Operator accounts are authorized for Super Admin access',
                });
                return;
            }
            if (!isRoleAllowedForAdminScope(resolvedRole, authScope)) {
                res.status(403).json({ success: false, error: 'Account role is not authorized for administrator access' });
                return;
            }
            const resolvedDairyId = row.organization_id || (isPlatformStaff ? '00000000-0000-0000-0000-000000000001' : undefined);
            if (!isPlatformStaff) {
                if (!row.organization_id || !row.org_name || !row.org_code) {
                    res.status(403).json({ success: false, error: 'No active dairy cooperative assigned to administrator account' });
                    return;
                }
                if (req.user?.organizationId && row.organization_id !== req.user.organizationId) {
                    res.status(403).json({ success: false, error: 'Organization mismatch for administrator session' });
                    return;
                }
                if (String(row.org_status || '').toUpperCase() !== 'ACTIVE') {
                    res.status(403).json({ success: false, error: 'Assigned dairy cooperative is currently inactive or suspended' });
                    return;
                }
            }
            const { permissionService } = await import('../../application/services/PermissionService.js');
            const { amcEntitlementService } = await import('../../application/services/AmcEntitlementService.js');
            const { getAuthoritativeServerTimeContext } = await import('../../application/services/DairyTimeService.js');
            const permSummary = await permissionService.getUserEffectivePermissions({
                userId: row.id,
                organizationId: resolvedDairyId,
                role: resolvedRole,
            });
            const amcEntitlement = !isPlatformStaff && resolvedDairyId
                ? await amcEntitlementService.getDairyEntitlement(resolvedDairyId)
                : undefined;
            const activeCenters = !isPlatformStaff && resolvedDairyId
                ? await loadActiveStaffCenters(row.id, resolvedDairyId)
                : { centerIds: [], primaryCenterId: null, primaryCenterName: null, primaryCenterCode: null };
            const effectiveCenterId = row.assigned_center_id || activeCenters.primaryCenterId || null;
            const effectiveCenterName = row.center_name || activeCenters.primaryCenterName || null;
            const effectiveCenterCode = row.center_code || activeCenters.primaryCenterCode || null;
            const centerIds = activeCenters.centerIds.length > 0
                ? activeCenters.centerIds
                : effectiveCenterId
                    ? [String(effectiveCenterId)]
                    : [];
            const timeCtx = await getAuthoritativeServerTimeContext({
                organizationId: !isPlatformStaff ? resolvedDairyId : undefined,
                centerId: effectiveCenterId || undefined,
            });
            res.json({
                success: true,
                serverTime: timeCtx.serverTime,
                timezone: timeCtx.timezone,
                businessDate: timeCtx.businessDate,
                shift: timeCtx.shift,
                amcEntitlement,
                user: {
                    id: row.id,
                    fullName: row.full_name,
                    mobileNumber: row.mobile_number,
                    actorType: 'STAFF',
                    role: resolvedRole,
                    isPrimaryAdmin: resolvedRole === 'PRIMARY_DAIRY_ADMIN' || resolvedRole === 'DAIRY_OWNER',
                    permissions: permSummary.effectivePermissions,
                    dairyId: resolvedDairyId,
                    dairyName: row.org_name || (isPlatformStaff ? 'DFarm Platform Federation' : undefined),
                    dairyCode: row.org_code || (isPlatformStaff ? 'DF-PLATFORM' : undefined),
                    centerIds,
                    ...(effectiveCenterId
                        ? {
                            centerId: effectiveCenterId,
                            centerName: effectiveCenterName || undefined,
                            centerCode: effectiveCenterCode || undefined,
                        }
                        : {}),
                },
            });
        }
        catch (err) {
            next(err);
        }
    };
}
// Dedicated Dairy Admin / Dairy Staff endpoints (strictly blocks SUPER_ADMIN & PLATFORM_OPERATOR)
router.post('/dairy-admin/otp/request', otpRequestLimiter, createAdminOtpRequestHandler('DAIRY_ADMIN'));
router.post('/dairy-admin/otp/verify', otpVerifyLimiter, createAdminOtpVerifyHandler('DAIRY_ADMIN'));
router.get('/dairy-admin/me', authenticate, createAdminMeHandler('DAIRY_ADMIN'));
// Dedicated Platform Super Admin endpoints (strictly blocks Dairy Staff & Customers)
router.post('/super-admin/otp/request', otpRequestLimiter, createAdminOtpRequestHandler('PLATFORM_ADMIN'));
router.post('/super-admin/otp/verify', otpVerifyLimiter, createAdminOtpVerifyHandler('PLATFORM_ADMIN'));
router.get('/super-admin/me', authenticate, createAdminMeHandler('PLATFORM_ADMIN'));
// Shared portal-aware Admin endpoints (enforces portal scope when X-Client-App or portal is supplied)
router.post('/admin/otp/request', otpRequestLimiter, createAdminOtpRequestHandler());
router.post('/admin/otp/verify', otpVerifyLimiter, createAdminOtpVerifyHandler());
router.get('/admin/me', authenticate, createAdminMeHandler());
// Authoritative server clock, shift, and AMC entitlement check for kiosks & admins
router.get('/server-time', authenticate, async (req, res, next) => {
    try {
        const { getAuthoritativeServerTimeContext } = await import('../../application/services/DairyTimeService.js');
        const { amcEntitlementService } = await import('../../application/services/AmcEntitlementService.js');
        const orgId = req.user?.organizationId;
        const centerId = req.query['centerId'] || req.user?.centerId;
        const timeCtx = await getAuthoritativeServerTimeContext({
            organizationId: orgId,
            centerId,
            requestedTimezone: req.headers['x-timezone'] || req.query['timezone'],
        });
        const amcEntitlement = orgId ? await amcEntitlementService.getDairyEntitlement(orgId) : undefined;
        res.json({
            success: true,
            ...timeCtx,
            amcEntitlement,
        });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 4. Token Refresh
// ============================================================================
router.post('/refresh-token', async (req, res, next) => {
    try {
        const token = req.body?.refreshToken || req.headers.authorization?.slice(7);
        const result = await refreshTokenUseCase.execute(token);
        res.json({ success: true, ...result });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 5. Logout
// ============================================================================
router.post('/logout', async (req, res) => {
    const authHeader = req.headers.authorization || req.headers['x-access-token'];
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader?.trim();
    const refreshToken = typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : undefined;
    const errors = [];
    if (accessToken) {
        try {
            const claims = tokenService.verifyToken(accessToken);
            await tokenRevocationService.revokeAsync({ token: accessToken, jti: claims.jti, expiresAtSeconds: claims.exp });
        }
        catch (err) {
            // If the token is already invalid/expired we don't need to revoke it —
            // but if the DB write fails (503 REVOCATION_DB_UNAVAILABLE), surface that truthfully.
            const code = err?.code;
            if (code === 'REVOCATION_DB_UNAVAILABLE') {
                errors.push('Access token revocation could not be persisted to the authorization database.');
            }
            // Invalid / expired tokens are silently accepted — user is logging out anyway.
        }
    }
    if (refreshToken) {
        try {
            const claims = tokenService.verifyToken(refreshToken);
            await tokenRevocationService.revokeAsync({ token: refreshToken, jti: claims.jti, expiresAtSeconds: claims.exp });
        }
        catch (err) {
            const code = err?.code;
            if (code === 'REVOCATION_DB_UNAVAILABLE') {
                errors.push('Refresh token revocation could not be persisted to the authorization database.');
            }
        }
    }
    if (errors.length > 0) {
        // Truthful failure — do NOT return "Logged out successfully" if revocation failed
        res.status(503).json({
            success: false,
            code: 'REVOCATION_DB_UNAVAILABLE',
            error: 'Logout could not be completed: token revocation database is unavailable. Please retry.',
            details: errors,
        });
        return;
    }
    res.json({ success: true, message: 'Logged out successfully' });
});
export const authRoutes = router;
//# sourceMappingURL=auth.routes.js.map