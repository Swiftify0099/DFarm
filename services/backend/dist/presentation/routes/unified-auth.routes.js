import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { PhoneNumber } from '../../domain/value-objects/index.js';
import { DomainValidationError } from '../../domain/errors/index.js';
import { doveOtpService } from '../../infrastructure/otp/DoveOtpService.js';
import { HmacJwtTokenService } from '../../infrastructure/security/HmacJwtTokenService.js';
import { tokenRevocationService } from '../../infrastructure/security/TokenRevocationService.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { authenticate, resolveVerifiedPresentationUser, } from '../middleware/authenticate.js';
import { personalDeviceService, normalizeCanonicalPhone, } from '../../application/services/PersonalDeviceService.js';
import { unifiedAccountResolutionService, verifyDeviceInstallationPayload, } from '../../application/services/UnifiedAccountResolutionService.js';
import { BadRequestError, ForbiddenError, UnauthorizedError, } from '../../shared/errors/app-error.js';
import { serializeOtpResponse } from './auth.routes.js';
const router = Router();
const tokenService = new HmacJwtTokenService();
const unifiedOtpRequestLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => (process.env['NODE_ENV'] === 'test' ? 300 : 10),
    message: { success: false, error: 'Too many OTP requests from this IP. Please wait a minute.' },
    standardHeaders: true,
    legacyHeaders: false,
});
const unifiedOtpVerifyLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: () => (process.env['NODE_ENV'] === 'test' ? 300 : 20),
    message: { success: false, error: 'Too many verification attempts from this IP. Please wait a minute.' },
    standardHeaders: true,
    legacyHeaders: false,
});
function extractRawPhone(body) {
    return String(body?.mobileNumber || body?.phone || '').trim();
}
async function resolveVerifiedPhoneFromAuthUser(user) {
    if (user.personId) {
        const res = await db.query(`SELECT id, normalized_mobile_number
       FROM global_mobile_app_identities
       WHERE id::text = $1
       LIMIT 1;`, [user.personId]);
        if (res.rows.length > 0) {
            return {
                personId: String(res.rows[0].id),
                phoneE164: String(res.rows[0].normalized_mobile_number),
            };
        }
    }
    let rawPhone = user.phoneNumber;
    if (!rawPhone && user.actorType === 'STAFF') {
        const staffRes = await db.query(`SELECT COALESCE(normalized_mobile_number, phone_number, mobile_number) AS phone
       FROM users
       WHERE id::text = $1
       LIMIT 1;`, [user.userId]);
        if (staffRes.rows.length > 0 && staffRes.rows[0].phone) {
            rawPhone = String(staffRes.rows[0].phone);
        }
    }
    else if (!rawPhone && user.globalCustomerId) {
        const custRes = await db.query(`SELECT normalized_mobile_number
       FROM global_customer_identities
       WHERE id::text = $1
       LIMIT 1;`, [user.globalCustomerId]);
        if (custRes.rows.length > 0 && custRes.rows[0].normalized_mobile_number) {
            rawPhone = String(custRes.rows[0].normalized_mobile_number);
        }
    }
    else if (!rawPhone && String(user.userId || '').startsWith('unregistered:')) {
        rawPhone = String(user.userId).slice('unregistered:'.length);
    }
    if (!rawPhone) {
        throw new UnauthorizedError('Verified mobile number could not be resolved for this session.', 'PHONE_NOT_RESOLVED');
    }
    const normalized = normalizeCanonicalPhone(rawPhone);
    const ensured = await personalDeviceService.ensurePersonIdentity({
        phone: normalized.e164,
        globalCustomerId: user.globalCustomerId,
    });
    return {
        personId: ensured.personId,
        phoneE164: ensured.phoneE164,
    };
}
/**
 * POST /api/v1/auth/unified/otp/request
 * Single mobile-number OTP dispatch. Returns generic response regardless of role or registration state.
 */
router.post('/otp/request', unifiedOtpRequestLimiter, async (req, res, next) => {
    try {
        const rawPhone = extractRawPhone(req.body);
        if (!rawPhone) {
            throw new DomainValidationError('Mobile number is required.');
        }
        const phone = new PhoneNumber(rawPhone);
        const result = await doveOtpService.sendOtp(phone.e164, 'UNIFIED_AUTH', req.ip || req.socket.remoteAddress);
        res.json(serializeOtpResponse(result));
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/otp/verify
 * Verifies unified OTP, resolves Farmer + Dairy Staff contexts server-side,
 * enforces 2-device cap on registration, and either returns a direct bound session
 * or requires context selection via /context/select.
 */
router.post('/otp/verify', unifiedOtpVerifyLimiter, async (req, res, next) => {
    try {
        const rawPhone = extractRawPhone(req.body);
        const otp = String(req.body?.otp || '').trim();
        if (!rawPhone) {
            throw new DomainValidationError('Mobile number is required.');
        }
        const phone = new PhoneNumber(rawPhone);
        if (!/^\d{6}$/.test(otp)) {
            throw new DomainValidationError('A valid 6-digit OTP is required.');
        }
        const isValid = await doveOtpService.verifyOtp(phone.e164, otp, 'UNIFIED_AUTH');
        if (!isValid) {
            throw new DomainValidationError('Invalid or expired OTP.');
        }
        const resolution = await unifiedAccountResolutionService.resolveContextsForVerifiedPhone({
            phone: phone.e164,
            markAuthenticated: true,
        });
        const installationInput = verifyDeviceInstallationPayload(req.body?.deviceInstallation);
        let deviceRegistration = null;
        if (installationInput) {
            deviceRegistration = await personalDeviceService.registerOrVerifyPersonalDevice({
                phone: resolution.phoneE164,
                globalCustomerId: resolution.globalCustomerId,
                installation: installationInput,
                ipAddress: req.ip || req.socket.remoteAddress,
            });
        }
        const proofToken = unifiedAccountResolutionService.signUnifiedProofToken({
            personId: resolution.personId,
            phoneE164: resolution.phoneE164,
            globalCustomerId: resolution.globalCustomerId,
            mobileDeviceId: deviceRegistration?.device.id,
            mobileDeviceSlot: deviceRegistration?.slot,
            mobileSessionVersion: deviceRegistration?.sessionVersion,
        });
        const singleAutoDecisions = new Set([
            'DIRECT_FARMER_DASHBOARD',
            'DIRECT_STAFF_DASHBOARD',
            'DIRECT_BUYER_DASHBOARD',
            'CUSTOMER_PENDING_APPROVAL',
            'CUSTOMER_DAIRY_DISCOVERY',
        ]);
        if (deviceRegistration &&
            resolution.autoSelectedContext &&
            singleAutoDecisions.has(resolution.routingDecision)) {
            const issued = await unifiedAccountResolutionService.issueSessionForResolvedContext({
                resolution,
                context: resolution.autoSelectedContext,
                deviceRegistration,
            });
            res.json({
                success: true,
                routingDecision: resolution.routingDecision,
                requiresContextSelection: false,
                requiresDeviceRegistration: false,
                proofToken,
                contexts: resolution.contexts,
                ...issued,
            });
            return;
        }
        const isBlockedCustomer = resolution.routingDecision === 'CUSTOMER_MEMBERSHIP_BLOCKED';
        res.json({
            success: true,
            routingDecision: resolution.routingDecision,
            requiresContextSelection: !isBlockedCustomer,
            requiresDeviceRegistration: !deviceRegistration,
            personId: resolution.personId,
            globalCustomerId: resolution.globalCustomerId,
            phoneNumber: resolution.phoneE164,
            proofToken,
            contexts: resolution.contexts,
            memberships: resolution.allMemberships,
            ...(isBlockedCustomer
                ? {
                    membershipStatus: resolution.blockedFarmerContexts[0]?.membershipStatus ||
                        resolution.blockedBuyerContexts[0]?.membershipStatus ||
                        'REJECTED',
                    blockedFarmerContexts: resolution.blockedFarmerContexts,
                    blockedBuyerContexts: resolution.blockedBuyerContexts,
                }
                : {}),
            ...(deviceRegistration
                ? {
                    mobileDeviceId: deviceRegistration.device.id,
                    mobileDeviceSlot: deviceRegistration.slot,
                    device: deviceRegistration.device,
                    activeDevices: deviceRegistration.activeDevices,
                    unreadAlertsCount: deviceRegistration.unreadAlertsCount,
                }
                : {}),
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /api/v1/auth/unified/contexts
 * Authenticated lookup of all server-authorized account contexts for context switching.
 */
router.get('/contexts', authenticate, async (req, res, next) => {
    try {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
        }
        const resolvedIdentity = await resolveVerifiedPhoneFromAuthUser(req.user);
        const resolution = await unifiedAccountResolutionService.resolveContextsForVerifiedPhone({
            phone: resolvedIdentity.phoneE164,
            markAuthenticated: false,
        });
        const deviceSummary = await personalDeviceService.listPersonDevicesAndAlerts({
            personId: resolution.personId,
            currentMobileDeviceId: req.user.mobileDeviceId,
        });
        res.json({
            success: true,
            personId: resolution.personId,
            globalCustomerId: resolution.globalCustomerId,
            routingDecision: resolution.routingDecision,
            contexts: resolution.contexts,
            selectableContexts: resolution.selectableContexts,
            memberships: resolution.allMemberships,
            activeDevicesCount: deviceSummary.activeDevices.length,
            maxDevices: deviceSummary.maxDevices,
            unreadAlertsCount: deviceSummary.unreadAlertsCount,
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/context/select
 * Binds an OTP-verified proofToken OR active Bearer access token to a server-verified context
 * and issues mobile-device-bound session tokens.
 */
router.post('/context/select', async (req, res, next) => {
    try {
        const contextId = String(req.body?.contextId || '').trim();
        const rawProofToken = typeof req.body?.proofToken === 'string' ? req.body.proofToken.trim() : '';
        let verifiedPersonId = '';
        let verifiedPhone = '';
        let verifiedGlobalCustId = null;
        let tokenMobileDeviceId;
        let tokenMobileSessionVersion;
        if (rawProofToken) {
            const claims = tokenService.verifyToken(rawProofToken);
            if (claims.tokenType !== 'unified_proof') {
                throw new UnauthorizedError('Valid unified verification proof token is required.', 'INVALID_PROOF_TOKEN');
            }
            if (await tokenRevocationService.isRevoked(rawProofToken, claims.jti)) {
                throw new UnauthorizedError('Verification proof token has been revoked.', 'TOKEN_REVOKED');
            }
            if (!claims.personId || !claims.phoneNumber) {
                throw new UnauthorizedError('Proof token lacks verified person claims.', 'INVALID_PROOF_TOKEN');
            }
            verifiedPersonId = claims.personId;
            verifiedPhone = claims.phoneNumber;
            verifiedGlobalCustId = claims.globalCustomerId || null;
            tokenMobileDeviceId = claims.mobileDeviceId;
            tokenMobileSessionVersion = claims.mobileSessionVersion;
        }
        else if (req.headers.authorization?.startsWith('Bearer ')) {
            const bearer = req.headers.authorization.slice(7).trim();
            const authUser = await resolveVerifiedPresentationUser(bearer);
            const resolved = await resolveVerifiedPhoneFromAuthUser(authUser);
            verifiedPersonId = resolved.personId;
            verifiedPhone = resolved.phoneE164;
            verifiedGlobalCustId = authUser.globalCustomerId || null;
            tokenMobileDeviceId = authUser.mobileDeviceId;
            tokenMobileSessionVersion = authUser.mobileSessionVersion;
        }
        else {
            throw new UnauthorizedError('Proof token or active authentication session is required.', 'UNAUTHORIZED');
        }
        const installationInput = verifyDeviceInstallationPayload(req.body?.deviceInstallation);
        let deviceRegistration;
        if (installationInput) {
            deviceRegistration = await personalDeviceService.registerOrVerifyPersonalDevice({
                phone: verifiedPhone,
                globalCustomerId: verifiedGlobalCustId,
                installation: installationInput,
                ipAddress: req.ip || req.socket.remoteAddress,
            });
        }
        else if (tokenMobileDeviceId) {
            const verifiedDevice = await personalDeviceService.verifyActiveMobileDeviceSession({
                mobileDeviceId: tokenMobileDeviceId,
                personId: verifiedPersonId,
                mobileSessionVersion: tokenMobileSessionVersion,
            });
            const summary = await personalDeviceService.listPersonDevicesAndAlerts({
                personId: verifiedDevice.personId,
                currentMobileDeviceId: verifiedDevice.mobileDeviceId,
            });
            const currentDto = summary.activeDevices.find((d) => d.id === verifiedDevice.mobileDeviceId);
            if (!currentDto) {
                throw new UnauthorizedError('Registered mobile device is no longer active.', 'MOBILE_DEVICE_REVOKED');
            }
            deviceRegistration = {
                personId: verifiedDevice.personId,
                device: currentDto,
                slot: verifiedDevice.slot,
                sessionVersion: verifiedDevice.sessionVersion,
                isNewRegistration: false,
                activeDevices: summary.activeDevices,
                unreadAlertsCount: summary.unreadAlertsCount,
            };
        }
        else {
            throw new BadRequestError('Personal device installation proof is required before issuing a DDFarm session.', 'DEVICE_REGISTRATION_REQUIRED');
        }
        await personalDeviceService.touchDeviceLastSeen(deviceRegistration.device.id);
        const issued = await unifiedAccountResolutionService.selectContextAndIssueSession({
            phone: verifiedPhone,
            personId: verifiedPersonId,
            contextId,
            deviceRegistration,
            claimedRole: typeof req.body?.role === 'string' ? req.body.role : undefined,
            claimedOrganizationId: typeof req.body?.organizationId === 'string'
                ? req.body.organizationId
                : typeof req.body?.dairyId === 'string'
                    ? req.body.dairyId
                    : undefined,
            claimedActorType: typeof req.body?.actorType === 'string' ? req.body.actorType : undefined,
        });
        res.json({
            success: true,
            ...issued,
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /api/v1/auth/unified/devices
 * Returns registered PRIMARY/SECONDARY devices (masked), revoked history summary, and security alerts.
 */
router.get('/devices', authenticate, async (req, res, next) => {
    try {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
        }
        const identity = await resolveVerifiedPhoneFromAuthUser(req.user);
        const summary = await personalDeviceService.listPersonDevicesAndAlerts({
            personId: identity.personId,
            currentMobileDeviceId: req.user.mobileDeviceId,
        });
        res.json({
            success: true,
            ...summary,
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/devices/register
 * Registers or verifies current mobile installation for an authenticated person under the max-2 policy.
 */
router.post('/devices/register', authenticate, async (req, res, next) => {
    try {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
        }
        const installationInput = verifyDeviceInstallationPayload(req.body?.deviceInstallation || req.body);
        if (!installationInput) {
            throw new BadRequestError('deviceInstallation payload is required.', 'INVALID_DEVICE_PAYLOAD');
        }
        const identity = await resolveVerifiedPhoneFromAuthUser(req.user);
        const reg = await personalDeviceService.registerOrVerifyPersonalDevice({
            phone: identity.phoneE164,
            globalCustomerId: req.user.globalCustomerId,
            installation: installationInput,
            ipAddress: req.ip || req.socket.remoteAddress,
        });
        res.json({
            success: true,
            ...reg,
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/devices/:deviceId/revoke
 * Revokes an active SECONDARY device cleanly. Rejects direct PRIMARY revocation with PRIMARY_RECOVERY_REQUIRED.
 */
router.post('/devices/:deviceId/revoke', authenticate, async (req, res, next) => {
    try {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
        }
        const identity = await resolveVerifiedPhoneFromAuthUser(req.user);
        const deviceId = String(req.params.deviceId || '').trim();
        if (!deviceId) {
            throw new BadRequestError('deviceId parameter is required.', 'DEVICE_ID_REQUIRED');
        }
        const result = await personalDeviceService.revokeSecondaryDevice({
            personId: identity.personId,
            targetDeviceId: deviceId,
            actorMobileDeviceId: req.user.mobileDeviceId,
            reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
            ipAddress: req.ip || req.socket.remoteAddress,
        });
        res.json({
            success: true,
            message: 'Secondary device revoked successfully. All active sessions on that device have been terminated.',
            ...result,
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/devices/alerts/:alertId/read
 * Marks a new-device security alert as read for the authenticated person.
 */
router.post('/devices/alerts/:alertId/read', authenticate, async (req, res, next) => {
    try {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required.', 'UNAUTHORIZED');
        }
        const identity = await resolveVerifiedPhoneFromAuthUser(req.user);
        await personalDeviceService.markSecurityAlertRead({
            personId: identity.personId,
            alertId: String(req.params.alertId || '').trim(),
        });
        res.json({ success: true });
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/devices/recovery/otp/request
 * Sends an isolated DEVICE_RECOVERY OTP without enumerating accounts.
 */
router.post('/devices/recovery/otp/request', unifiedOtpRequestLimiter, async (req, res, next) => {
    try {
        const rawPhone = extractRawPhone(req.body);
        if (!rawPhone) {
            throw new DomainValidationError('Registered mobile number is required.');
        }
        const phone = new PhoneNumber(rawPhone);
        const result = await doveOtpService.sendOtp(phone.e164, 'DEVICE_RECOVERY', req.ip || req.socket.remoteAddress);
        res.json(serializeOtpResponse(result));
    }
    catch (err) {
        next(err);
    }
});
/**
 * POST /api/v1/auth/unified/devices/recovery/complete
 * OTP-verified Primary Device Recovery: revokes lost PRIMARY device + tokens,
 * promotes SECONDARY or binds replacement PRIMARY within the atomic 2-device cap,
 * and returns a fresh proofToken for context login.
 */
router.post('/devices/recovery/complete', unifiedOtpVerifyLimiter, async (req, res, next) => {
    try {
        const rawPhone = extractRawPhone(req.body);
        const otp = String(req.body?.otp || '').trim();
        const reason = String(req.body?.reason || '').trim();
        if (!rawPhone) {
            throw new DomainValidationError('Registered mobile number is required.');
        }
        const phone = new PhoneNumber(rawPhone);
        if (!/^\d{6}$/.test(otp)) {
            throw new DomainValidationError('A valid 6-digit recovery OTP is required.');
        }
        if (reason.length < 3) {
            throw new BadRequestError('Please provide a reason for primary device recovery.', 'RECOVERY_REASON_REQUIRED');
        }
        const isValid = await doveOtpService.verifyOtp(phone.e164, otp, 'DEVICE_RECOVERY');
        if (!isValid) {
            throw new DomainValidationError('Invalid or expired recovery OTP.');
        }
        // Enforce post-OTP security boundary (never allow platform admin / suspended-only bypass via recovery)
        const resolution = await unifiedAccountResolutionService.resolveContextsForVerifiedPhone({
            phone: phone.e164,
            markAuthenticated: true,
        });
        if (resolution.blockedReasons.hasPlatformAdminAccount && resolution.selectableContexts.length === 0) {
            throw new ForbiddenError('Platform administrator accounts must use the Super Admin portal.', 'PORTAL_ROLE_FORBIDDEN');
        }
        const installationInput = verifyDeviceInstallationPayload(req.body?.deviceInstallation) || undefined;
        const recovery = await personalDeviceService.recoverPrimaryDevice({
            phone: resolution.phoneE164,
            reason,
            newDeviceInstallation: installationInput,
            ipAddress: req.ip || req.socket.remoteAddress,
        });
        const primaryActive = recovery.activeDevices.find((d) => d.slot === 'PRIMARY') || recovery.activeDevices[0];
        const proofToken = primaryActive
            ? unifiedAccountResolutionService.signUnifiedProofToken({
                personId: resolution.personId,
                phoneE164: resolution.phoneE164,
                globalCustomerId: resolution.globalCustomerId,
                mobileDeviceId: primaryActive.id,
                mobileDeviceSlot: primaryActive.slot,
            })
            : unifiedAccountResolutionService.signUnifiedProofToken({
                personId: resolution.personId,
                phoneE164: resolution.phoneE164,
                globalCustomerId: resolution.globalCustomerId,
            });
        res.json({
            success: true,
            message: 'Primary device recovery completed cleanly.',
            recovery,
            routingDecision: resolution.routingDecision,
            contexts: resolution.contexts,
            memberships: resolution.allMemberships,
            proofToken,
        });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=unified-auth.routes.js.map