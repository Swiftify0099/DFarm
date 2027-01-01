import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import { GetNearbyDairiesUseCase } from '../../application/use-cases/index.js';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { serializeOtpResponse } from './auth.routes.js';
import { emailService } from '../../infrastructure/email/EmailService.js';
import { doveOtpService } from '../../infrastructure/otp/DoveOtpService.js';
import { config } from '../../config/env.js';
import { logger } from '../../shared/logger/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { syncTenantFoundationData } from '../../application/services/TenantFoundationSyncService.js';
import { superAdminRepo } from '../../infrastructure/repositories/PostgresSuperAdminRepository.js';
import { amcEntitlementService } from '../../application/services/AmcEntitlementService.js';
import { tenantDatabaseRoutes } from './tenant-database.routes.js';
import { superAdminRealtimePublisher } from '../../infrastructure/realtime/SuperAdminRealtimePublisher.js';
import { DomainError } from '../../domain/errors/index.js';
import { classifyPostgresError, extractMissingColumnDiagnostics, isMissingSchemaError, sanitizePostgresLogMessage, } from '../../shared/errors/postgres-error.js';
import { dairyMeasurementConfigService } from '../../application/services/DairyMeasurementConfigService.js';
import { DairyMeasurementConfigSchema, DairyMeasurementConfigUpdateSchema } from '@dfarm/shared-validation';
import { DEFAULT_DAIRY_MEASUREMENT_CONFIG, DEFAULT_DAIRY_TIMEZONE, resolveRateChartAxesMode, validateChartAxesAgainstMeasurementConfig, } from '@dfarm/shared-types';
const router = Router();
const getNearbyDairies = new GetNearbyDairiesUseCase();
const PLATFORM_FEDERATION_ORG_ID = '00000000-0000-0000-0000-000000000001';
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
function isProductionRuntime() {
    return config.NODE_ENV === 'production' || process.env['NODE_ENV'] === 'production';
}
function wrapDbUnavailableError(err, operation) {
    if (err instanceof DomainError) {
        return err;
    }
    const message = sanitizePostgresLogMessage(err);
    const classified = classifyPostgresError(err, operation);
    logger.error({
        operation,
        category: classified.category,
        pgCode: classified.pgCode,
        pgErrorName: classified.pgErrorName,
        ...(classified.missingColumn ? { missingColumn: classified.missingColumn } : {}),
        ...(classified.tableName ? { tableName: classified.tableName } : {}),
        ...(classified.expectedMigrations?.length
            ? { expectedMigrations: classified.expectedMigrations }
            : {}),
        detail: classified.detail ? sanitizePostgresLogMessage(classified.detail) : undefined,
        hint: classified.hint ? sanitizePostgresLogMessage(classified.hint) : undefined,
        error: message,
    }, 'Control-plane database failure during dairy lifecycle operation');
    return new DomainError(classified.userMessage, 'DATABASE_UNAVAILABLE', 503, {
        operation,
        category: classified.category,
        ...(classified.pgCode ? { pgCode: classified.pgCode } : {}),
        ...(classified.missingColumn ? { missingColumn: classified.missingColumn } : {}),
        ...(classified.tableName ? { tableName: classified.tableName } : {}),
        ...(classified.expectedMigrations?.length
            ? { expectedMigrations: classified.expectedMigrations }
            : {}),
    });
}
function isLoopbackHost(hostname) {
    const host = hostname.toLowerCase();
    return (host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '0.0.0.0' ||
        host === '::1' ||
        host === '[::1]');
}
function getAllowedCorsOrigins() {
    const raw = (process.env['CORS_ALLOWED_ORIGINS'] || config.CORS_ALLOWED_ORIGINS || '').trim();
    return raw
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
}
/**
 * Validates and resolves the activation endpoint URL for Dairy Admin activation emails.
 * Priority:
 *  1. PUBLIC_ACTIVATION_URL (authoritative activation URL, e.g. https://superadmin.pankajye5656.workers.dev/activate)
 *  2. PUBLIC_WEB_URL (portal base URL fallback if PUBLIC_ACTIVATION_URL is unset)
 *  3. Verified non-loopback request Origin or CORS-allowlisted portal origin in production
 *  4. Localhost dev default in non-production
 */
export function resolveInvitationActivationBaseUrl(req) {
    const rawActivationUrl = (process.env['PUBLIC_ACTIVATION_URL'] || '').trim();
    const rawWebUrl = (process.env['PUBLIC_WEB_URL'] || '').trim();
    let source = 'FALLBACK';
    let candidate = '';
    if (rawActivationUrl) {
        source = 'PUBLIC_ACTIVATION_URL';
        candidate = rawActivationUrl;
    }
    else if (rawWebUrl) {
        source = 'PUBLIC_WEB_URL';
        candidate = rawWebUrl;
    }
    else if (!isProductionRuntime()) {
        const cfgActivation = (config.PUBLIC_ACTIVATION_URL || '').trim();
        const cfgWeb = (config.PUBLIC_WEB_URL || '').trim();
        if (cfgActivation) {
            source = 'CONFIG_ACTIVATION';
            candidate = cfgActivation;
        }
        else if (cfgWeb) {
            source = 'CONFIG_WEB';
            candidate = cfgWeb;
        }
    }
    const hasExplicitEnv = Boolean(rawActivationUrl || rawWebUrl);
    if (isProductionRuntime() && !hasExplicitEnv) {
        const allowedOrigins = getAllowedCorsOrigins();
        const rawOrigin = typeof req?.headers['origin'] === 'string' ? req.headers['origin'].trim() : '';
        let verifiedReqOrigin = '';
        if (rawOrigin) {
            try {
                const parsedOrigin = new URL(rawOrigin);
                if (!isLoopbackHost(parsedOrigin.hostname) && allowedOrigins.includes(parsedOrigin.origin)) {
                    verifiedReqOrigin = parsedOrigin.origin;
                }
            }
            catch {
                // Ignore malformed Origin header
            }
        }
        const isPublicPortalOrigin = (origin, pattern) => {
            try {
                const parsed = new URL(origin);
                return parsed.protocol === 'https:' && !isLoopbackHost(parsed.hostname) && pattern.test(parsed.hostname);
            }
            catch {
                return false;
            }
        };
        const allowlistedPortalOrigin = verifiedReqOrigin ||
            allowedOrigins.find((origin) => isPublicPortalOrigin(origin, /superadmin/i)) ||
            allowedOrigins.find((origin) => isPublicPortalOrigin(origin, /dairy/i)) ||
            '';
        if (allowlistedPortalOrigin) {
            source = 'FALLBACK';
            candidate = allowlistedPortalOrigin;
        }
    }
    const effective = candidate || (isProductionRuntime() ? '' : 'http://localhost:5173/activate');
    if (!effective) {
        throw new DomainError('PUBLIC_ACTIVATION_URL must be configured in production before dispatching Dairy Admin invitations.', 'PUBLIC_ACTIVATION_URL_MISSING', 503);
    }
    let parsed;
    try {
        parsed = new URL(effective);
    }
    catch {
        throw new DomainError('PUBLIC_ACTIVATION_URL is malformed and cannot be used to build invitation links.', 'PUBLIC_ACTIVATION_URL_INVALID', 503);
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new DomainError('PUBLIC_ACTIVATION_URL must use http:// or https://.', 'PUBLIC_ACTIVATION_URL_INVALID', 503);
    }
    if (isProductionRuntime() && isLoopbackHost(parsed.hostname)) {
        throw new DomainError('PUBLIC_ACTIVATION_URL must point to a public production origin (localhost/loopback is prohibited in production).', 'PUBLIC_ACTIVATION_URL_LOCALHOST_FORBIDDEN', 503);
    }
    const normalizedPath = parsed.pathname.replace(/\/+$/, '');
    if (source === 'PUBLIC_ACTIVATION_URL' || source === 'CONFIG_ACTIVATION') {
        const finalPath = normalizedPath && normalizedPath !== '/' ? normalizedPath : '/activate';
        return `${parsed.origin}${finalPath}`;
    }
    const baseWithoutActivate = normalizedPath.replace(/\/activate$/i, '');
    return `${parsed.origin}${baseWithoutActivate}/activate`;
}
function maskEmail(email) {
    const parts = email.split('@');
    if (parts.length !== 2 || !parts[0] || !parts[1])
        return '***@***.***';
    const name = parts[0];
    const domain = parts[1];
    const maskedName = name.length <= 2
        ? `${name[0]}*`
        : `${name[0]}${'*'.repeat(Math.max(name.length - 2, 3))}${name[name.length - 1]}`;
    return `${maskedName}@${domain}`;
}
function maskPhone(phone) {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10)
        return '+91 **********';
    return `+91 ${'*'.repeat(6)}${digits.slice(-4)}`;
}
function sha256Hex(raw) {
    return crypto.createHash('sha256').update(raw).digest('hex');
}
async function findInvitationByToken(rawToken) {
    const token = (rawToken || '').trim();
    if (!token)
        return null;
    const tokenHash = sha256Hex(token);
    const sql = `
    SELECT 
      i.id, i.dairy_id, i.admin_id, i.email, i.token_hash, i.status,
      i.delivery_status, i.delivery_provider, i.delivery_message_id,
      i.created_at, i.expires_at, i.consumed_at, i.revoked_at,
      o.name AS dairy_name, o.code AS dairy_code,
      u.full_name AS admin_name, COALESCE(u.mobile_number, u.phone_number) AS admin_mobile
    FROM dairy_admin_invitations i
    JOIN organizations o ON o.id = i.dairy_id
    JOIN users u ON u.id = i.admin_id
    WHERE i.token_hash = $1
    ORDER BY i.created_at DESC
    LIMIT 1;
  `;
    let result;
    try {
        result = await db.query(sql, [tokenHash]);
    }
    catch (err) {
        throw wrapDbUnavailableError(err, 'invitation lookup');
    }
    if (result.rows.length === 0) {
        return null;
    }
    const row = result.rows[0];
    return {
        id: row.id,
        dairyId: row.dairy_id,
        dairyName: row.dairy_name,
        dairyCode: row.dairy_code,
        adminId: row.admin_id,
        adminName: row.admin_name,
        adminMobile: row.admin_mobile,
        email: row.email,
        tokenHash: row.token_hash,
        status: row.status,
        deliveryStatus: row.delivery_status,
        deliveryProvider: row.delivery_provider || undefined,
        deliveryMessageId: row.delivery_message_id || undefined,
        createdAt: row.created_at?.toISOString?.() || String(row.created_at),
        expiresAt: row.expires_at?.toISOString?.() || String(row.expires_at),
        consumedAt: row.consumed_at?.toISOString?.() || row.consumed_at || undefined,
        revokedAt: row.revoked_at?.toISOString?.() || row.revoked_at || undefined,
    };
}
function getInvitationStateFailure(invitation) {
    if (invitation.status === 'CONSUMED') {
        return {
            code: 'ALREADY_CONSUMED',
            error: 'This account has already been activated.',
            extra: {
                dairyName: invitation.dairyName,
                adminName: invitation.adminName,
                email: maskEmail(invitation.email),
            },
        };
    }
    if (invitation.status === 'REVOKED') {
        return {
            code: 'INVITATION_REVOKED',
            error: 'This activation invitation has been revoked. Please contact the Super Admin for a new invitation.',
        };
    }
    const expiryTime = new Date(invitation.expiresAt).getTime();
    if (invitation.status === 'EXPIRED' || !Number.isFinite(expiryTime) || Date.now() > expiryTime) {
        return {
            code: 'INVITATION_EXPIRED',
            error: 'This activation invitation has expired. Please contact the Super Admin for a new invitation.',
        };
    }
    if (invitation.status !== 'PENDING' && invitation.status !== 'DELIVERED') {
        return {
            code: 'INVALID_INVITATION_STATE',
            error: 'This invitation is no longer active.',
        };
    }
    return null;
}
export function buildDairyDirectorySelect(options = true) {
    const includeTimezone = typeof options === 'boolean' ? options : (options.includeTimezone ?? true);
    const includeShiftHours = typeof options === 'boolean' ? options : (options.includeShiftHours ?? true);
    const timezoneSelect = includeTimezone
        ? 'o.timezone'
        : `'${DEFAULT_DAIRY_TIMEZONE}' AS timezone`;
    const shiftHoursSelect = includeShiftHours
        ? 'o.morning_shift_start_hour, o.morning_shift_end_hour'
        : `${DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftStartHour} AS morning_shift_start_hour, ${DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftEndHour} AS morning_shift_end_hour`;
    return `
  SELECT 
    o.id,
    o.code,
    o.name,
    o.status,
    o.primary_admin_activated,
    o.activated_at AS org_activated_at,
    o.latitude,
    o.longitude,
    o.formatted_address,
    o.place_id,
    o.address_line1,
    o.village_locality,
    o.city,
    o.district,
    o.state,
    o.postal_code,
    o.country,
    o.business_phone,
    o.business_email,
    o.has_own_shop,
    ${timezoneSelect}, ${shiftHoursSelect},
    o.created_at,
    o.updated_at,
    u.id AS primary_admin_id,
    u.full_name AS primary_admin_name,
    COALESCE(u.mobile_number, u.phone_number) AS primary_admin_mobile,
    ddm.database_name AS mapping_database_name,
    ddm.provisioning_status AS mapping_provisioning_status,
    ddm.provisioning_error AS mapping_provisioning_error
  FROM organizations o
  LEFT JOIN users u ON u.organization_id = o.id AND (
    u.role IN ('DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN') OR 
    u.user_role IN ('DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN')
  )
  LEFT JOIN dairy_database_mappings ddm ON ddm.dairy_id = o.id
`;
}
export function isMissingTimezoneColumnError(err) {
    if (!isMissingSchemaError(err))
        return false;
    const { missingColumn, tableName } = extractMissingColumnDiagnostics(err);
    if (missingColumn?.toLowerCase() !== 'timezone') {
        return false;
    }
    return !tableName || tableName.toLowerCase() === 'organizations';
}
export async function queryDairyDirectory(whereAndOrderClause, params, queryable = db) {
    try {
        return await queryable.query(`${buildDairyDirectorySelect({ includeTimezone: true, includeShiftHours: true })}\n${whereAndOrderClause}`, params);
    }
    catch (err) {
        if (!isMissingTimezoneColumnError(err)) {
            throw err;
        }
        logger.warn({
            operation: 'dairy directory query',
            missingColumn: 'timezone',
            tableName: 'organizations',
            expectedMigrations: ['053'],
        }, 'Falling back to default dairy timezone because organizations.timezone is missing; preserving configured shift hours');
        return queryable.query(`${buildDairyDirectorySelect({ includeTimezone: false, includeShiftHours: true })}\n${whereAndOrderClause}`, params);
    }
}
function mapOrganizationRowToDairyDto(row) {
    const memMapping = tenantDbManager.getTenantMapping(row.id);
    const provisioningStatus = row.mapping_provisioning_status || memMapping?.provisioningStatus || 'PENDING';
    const databaseName = row.mapping_database_name || memMapping?.databaseName || undefined;
    const provisioningError = row.mapping_provisioning_error || memMapping?.provisioningError || undefined;
    const normStatus = (row.status || 'active').toLowerCase();
    const primaryAdminActivated = Boolean(row.primary_admin_activated);
    return {
        id: row.id,
        code: row.code,
        name: row.name,
        status: normStatus,
        hasOwnShop: Boolean(row.has_own_shop),
        databaseName,
        provisioningStatus,
        provisioningError,
        primaryAdminId: row.primary_admin_id || null,
        primaryAdminName: row.primary_admin_name || null,
        primaryAdminMobile: row.primary_admin_mobile || null,
        location: {
            addressLine1: row.address_line1 || row.formatted_address || '',
            villageLocality: row.village_locality || undefined,
            city: row.city || undefined,
            district: row.district || '',
            state: row.state || '',
            pincode: row.postal_code || '',
            latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : undefined,
            longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : undefined,
            formattedAddress: row.formatted_address || undefined,
            placeId: row.place_id || undefined,
        },
        contact: {
            businessPhone: row.business_phone || '',
            businessEmail: row.business_email || undefined,
        },
        operationalReadiness: {
            businessProfileComplete: true,
            primaryAdminActivated,
            hardwareSynced: false,
            collectionStaffTrained: false,
            readinessScore: primaryAdminActivated ? 50 : 25,
        },
        deviceSummary: {
            registeredDevicesCount: 0,
            onlineDevicesCount: 0,
            firmwareVersionsSummary: 'UNKNOWN',
        },
        syncHealth: {
            status: 'unknown',
            lastSyncAt: null,
            pendingSyncEventsCount: 0,
            averageLatencyMs: null,
            errorCountLast24h: 0,
        },
        configuration: {
            timezone: row.timezone || DEFAULT_DAIRY_TIMEZONE,
            morningShiftStartHour: row.morning_shift_start_hour !== undefined && row.morning_shift_start_hour !== null
                ? Number(row.morning_shift_start_hour)
                : DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftStartHour,
            morningShiftEndHour: row.morning_shift_end_hour !== undefined && row.morning_shift_end_hour !== null
                ? Number(row.morning_shift_end_hour)
                : DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftEndHour,
            locale: 'en-IN',
            allowSelfRegistration: true,
            offlineSyncGracePeriodHours: 48,
            featureFlags: {
                automaticFatTestingIntegration: true,
                smsAlertsEnabled: true,
                chillingCenterSync: false,
            },
        },
        createdAt: row.created_at?.toISOString?.() || row.created_at,
        updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
    };
}
// ============================================================================
// INVITATION & ACTIVATION ROUTES (MUST BE BEFORE /:id ROUTE)
// ============================================================================
// Validate Invitation Token
router.get('/invitations/validate', async (req, res, next) => {
    try {
        const rawToken = (req.query['token'] || req.query['code']);
        if (!rawToken || !rawToken.trim()) {
            res.status(400).json({
                success: false,
                code: 'MISSING_TOKEN',
                error: 'Activation token is required. Lookup by dairy code is not permitted.',
            });
            return;
        }
        const invitation = await findInvitationByToken(rawToken);
        if (!invitation) {
            res.status(404).json({
                success: false,
                code: 'INVALID_TOKEN',
                error: 'This activation link is invalid or unavailable.',
            });
            return;
        }
        const failure = getInvitationStateFailure(invitation);
        if (failure) {
            res.status(400).json({
                success: false,
                code: failure.code,
                error: failure.error,
                ...(failure.extra ? { data: failure.extra } : {}),
            });
            return;
        }
        res.json({
            success: true,
            code: 'VALID',
            data: {
                invitationId: invitation.id,
                dairyId: invitation.dairyId,
                dairyName: invitation.dairyName,
                dairyCode: invitation.dairyCode,
                adminId: invitation.adminId,
                adminName: invitation.adminName,
                maskedEmail: maskEmail(invitation.email),
                maskedMobile: maskPhone(invitation.adminMobile),
                expiresAt: invitation.expiresAt,
                status: invitation.status,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
const invitationOtpRequestLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skip: () => process.env['NODE_ENV'] === 'test',
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, code: 'RATE_LIMITED', error: 'Too many OTP requests. Please try again later.' },
});
const invitationActivateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    skip: () => process.env['NODE_ENV'] === 'test',
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, code: 'RATE_LIMITED', error: 'Too many activation attempts. Please try again later.' },
});
// Request Mobile OTP for Activation
router.post('/invitations/otp/request', invitationOtpRequestLimiter, async (req, res, next) => {
    try {
        const { token, code } = req.body || {};
        const effectiveToken = (token || code);
        if (!effectiveToken || !String(effectiveToken).trim()) {
            res.status(400).json({
                success: false,
                code: 'MISSING_TOKEN',
                error: 'Activation token is required. Lookup by dairy code is not permitted.',
            });
            return;
        }
        const invitation = await findInvitationByToken(effectiveToken);
        if (!invitation) {
            res.status(404).json({
                success: false,
                code: 'INVALID_TOKEN',
                error: 'Cannot dispatch OTP for an invalid or unknown invitation.',
            });
            return;
        }
        const failure = getInvitationStateFailure(invitation);
        if (failure) {
            res.status(400).json({
                success: false,
                code: failure.code,
                error: failure.error,
            });
            return;
        }
        const otpResult = await doveOtpService.sendOtp(invitation.adminMobile, 'ADMIN_LOGIN', req.ip || req.socket.remoteAddress, { verifiedInvitationId: invitation.id });
        res.json(serializeOtpResponse(otpResult));
    }
    catch (err) {
        next(err);
    }
});
// Complete Account Activation Atomically
router.post('/invitations/activate', invitationActivateLimiter, async (req, res, next) => {
    try {
        const { token, code, otp, dairyCode } = req.body || {};
        const effectiveToken = (token || code);
        if (!effectiveToken || !String(effectiveToken).trim()) {
            res.status(400).json({
                success: false,
                code: 'MISSING_TOKEN',
                error: 'Activation token is required. Lookup by dairy code is not permitted.',
            });
            return;
        }
        if (!otp || typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
            res.status(400).json({
                success: false,
                code: 'INVALID_OTP_FORMAT',
                error: 'A valid 6-digit verification code is required.',
            });
            return;
        }
        const invitation = await findInvitationByToken(effectiveToken);
        if (!invitation) {
            res.status(404).json({
                success: false,
                code: 'INVALID_TOKEN',
                error: 'This activation link is invalid or unavailable.',
            });
            return;
        }
        if (dairyCode &&
            typeof dairyCode === 'string' &&
            dairyCode.trim().length > 0 &&
            dairyCode.trim().toUpperCase() !== invitation.dairyCode.trim().toUpperCase()) {
            res.status(400).json({
                success: false,
                code: 'INVITATION_MISMATCH',
                error: 'Invitation token does not belong to the specified Dairy cooperative.',
            });
            return;
        }
        const preCheckFailure = getInvitationStateFailure(invitation);
        if (preCheckFailure) {
            res.status(400).json({
                success: false,
                code: preCheckFailure.code,
                error: preCheckFailure.error,
            });
            return;
        }
        // Verify Mobile OTP against durable OTP challenge table
        const isOtpValid = await doveOtpService.verifyOtp(invitation.adminMobile, otp.trim(), 'ADMIN_LOGIN');
        if (!isOtpValid) {
            res.status(400).json({
                success: false,
                code: 'INVALID_OR_EXPIRED_OTP',
                error: 'Invalid or expired verification code. Please check the SMS sent to your mobile.',
            });
            return;
        }
        let atomicConflict = null;
        try {
            await db.withTransaction(async (client) => {
                const consumeRes = await client.query(`UPDATE dairy_admin_invitations
           SET status = 'CONSUMED', consumed_at = NOW()
           WHERE id = $1
             AND dairy_id = $2
             AND admin_id = $3
             AND token_hash = $4
             AND status IN ('PENDING', 'DELIVERED')
             AND expires_at > NOW()
           RETURNING id;`, [invitation.id, invitation.dairyId, invitation.adminId, invitation.tokenHash]);
                if (consumeRes.rows.length === 0) {
                    const checkRes = await client.query(`SELECT status, expires_at FROM dairy_admin_invitations WHERE id = $1 LIMIT 1;`, [invitation.id]);
                    const current = checkRes.rows[0];
                    if (!current) {
                        atomicConflict = { code: 'INVALID_TOKEN', error: 'Invitation record not found.' };
                    }
                    else if (current.status === 'CONSUMED') {
                        atomicConflict = { code: 'ALREADY_CONSUMED', error: 'This account has already been activated.' };
                    }
                    else if (current.status === 'REVOKED') {
                        atomicConflict = { code: 'INVITATION_REVOKED', error: 'This invitation has been revoked.' };
                    }
                    else {
                        atomicConflict = { code: 'INVITATION_EXPIRED', error: 'This activation invitation has expired.' };
                    }
                    return;
                }
                const userUpd = await client.query(`UPDATE users
           SET status = 'ACTIVE', activated_at = NOW(), updated_at = NOW()
           WHERE id = $1 AND organization_id = $2
           RETURNING id;`, [invitation.adminId, invitation.dairyId]);
                if (userUpd.rows.length === 0) {
                    throw new Error(`Primary admin '${invitation.adminId}' not found for dairy '${invitation.dairyId}' during activation`);
                }
                const orgUpd = await client.query(`UPDATE organizations
           SET status = 'ACTIVE', primary_admin_activated = TRUE, activated_at = NOW(), updated_at = NOW()
           WHERE id = $1
           RETURNING id;`, [invitation.dairyId]);
                if (orgUpd.rows.length === 0) {
                    throw new Error(`Dairy '${invitation.dairyId}' not found during activation`);
                }
            });
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'primary admin activation');
        }
        if (atomicConflict) {
            const conflict = atomicConflict;
            res.status(400).json({
                success: false,
                code: conflict.code,
                error: conflict.error,
            });
            return;
        }
        // Best-effort sync of activated admin status into active isolated tenant database
        await finalizePrimaryAdminActivation(invitation.dairyId, invitation.adminId);
        res.json({
            success: true,
            message: 'Primary Dairy Admin account activated successfully! You can now log in to the Dairy Admin Portal.',
            data: {
                dairyId: invitation.dairyId,
                dairyName: invitation.dairyName,
                dairyCode: invitation.dairyCode,
                adminId: invitation.adminId,
                adminName: invitation.adminName,
                primaryAdminActivated: true,
                operationalReadinessScore: 50,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * Mirrors Primary Admin activation to the isolated tenant DB (best-effort)
 * and publishes the DAIRY_ACTIVATED realtime SSE event.
 */
async function finalizePrimaryAdminActivation(dairyId, adminId) {
    try {
        const mapping = await tenantDbManager.resolveTenantMapping(dairyId);
        if (mapping && mapping.provisioningStatus === 'ACTIVE') {
            const tenantDb = await tenantDbManager.getStrictTenantDb(dairyId);
            await tenantDb.query(`UPDATE users
         SET status = 'ACTIVE', activated_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND organization_id = $2;`, [adminId, dairyId]);
        }
    }
    catch (syncErr) {
        logger.warn({ dairyId, error: syncErr?.message }, 'Tenant user activation mirror skipped cleanly');
    }
    logger.info({ dairyId, adminId }, 'Primary Dairy Admin account activated successfully');
    superAdminRealtimePublisher.broadcast({
        eventType: 'DAIRY_ACTIVATED',
        entityId: dairyId,
        payload: {
            dairyId,
            status: 'active',
            primaryAdminActivated: true,
        },
    });
}
// Resend Primary Admin Activation Invitation (Super Admin Only)
router.post('/invitations/resend', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const { adminId, dairyId } = req.body || {};
        if (!adminId && !dairyId) {
            res.status(400).json({ success: false, error: 'Either adminId or dairyId is required to resend invitation.' });
            return;
        }
        let row;
        try {
            const sql = `
        SELECT 
          u.id AS admin_id,
          u.full_name AS admin_name,
          COALESCE(u.mobile_number, u.phone_number) AS admin_mobile,
          u.email AS admin_email,
          u.status AS admin_status,
          u.activated_at AS admin_activated_at,
          o.id AS dairy_id,
          o.name AS dairy_name,
          o.code AS dairy_code,
          o.status AS dairy_status,
          o.business_email,
          o.primary_admin_activated
        FROM users u
        JOIN organizations o ON o.id = u.organization_id
        WHERE ($1::uuid IS NULL OR u.id = $1::uuid)
          AND ($2::uuid IS NULL OR o.id = $2::uuid)
          AND (u.user_role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN') OR u.role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN'))
        ORDER BY
          (CASE WHEN UPPER(COALESCE(u.user_role, '')) = 'PRIMARY_DAIRY_ADMIN' THEN 1 ELSE 2 END),
          u.created_at DESC
        LIMIT 1;
      `;
            const resDb = await db.query(sql, [adminId || null, dairyId || null]);
            row = resDb.rows[0] || null;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'invitation resend lookup');
        }
        if (!row) {
            res.status(404).json({ success: false, error: 'Matching Dairy or Primary Admin onboarding record not found.' });
            return;
        }
        const alreadyActivated = Boolean(row.primary_admin_activated) ||
            (String(row.admin_status || '').toUpperCase() === 'ACTIVE' && Boolean(row.admin_activated_at));
        if (alreadyActivated) {
            res.status(400).json({ success: false, error: 'This Dairy Admin account has already been activated.' });
            return;
        }
        const email = (row.admin_email || row.business_email || '').trim().toLowerCase();
        if (!email || !EMAIL_REGEX.test(email)) {
            res.status(400).json({
                success: false,
                error: 'Primary Admin email is invalid or missing. Please update email before resending.',
            });
            return;
        }
        const activationBaseUrl = resolveInvitationActivationBaseUrl(req);
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = sha256Hex(rawToken);
        const newInvitationId = crypto.randomUUID();
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
        const activationUrlForEmail = `${activationBaseUrl}?token=${encodeURIComponent(rawToken)}&dairyCode=${encodeURIComponent(row.dairy_code)}`;
        const portalUrl = `${activationBaseUrl}?dairyCode=${encodeURIComponent(row.dairy_code)}`;
        // Atomic transaction FIRST: revoke previous pending invitations & persist fresh hashed token
        try {
            await db.withTransaction(async (client) => {
                await client.query(`UPDATE dairy_admin_invitations
           SET status = 'REVOKED', revoked_at = NOW(), revoked_reason = 'Replaced by fresh invitation resend'
           WHERE admin_id = $1 AND dairy_id = $2 AND status IN ('PENDING', 'DELIVERED');`, [row.admin_id, row.dairy_id]);
                await client.query(`INSERT INTO dairy_admin_invitations (
             id, dairy_id, admin_id, email, token_hash, status, delivery_status,
             created_by, created_at, expires_at
           ) VALUES ($1, $2, $3, $4, $5, 'PENDING', 'PENDING', $6, NOW(), $7::timestamptz);`, [newInvitationId, row.dairy_id, row.admin_id, email, tokenHash, req.user?.userId || null, expiresAt]);
            });
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'invitation resend persistence');
        }
        // Post-commit email dispatch exclusively delivers the tokenized URL
        const emailResult = await emailService.sendActivationInvitation({
            recipientEmail: email,
            adminName: row.admin_name,
            dairyName: row.dairy_name,
            dairyCode: row.dairy_code,
            adminMobile: row.admin_mobile,
            activationUrl: activationUrlForEmail,
            expiresInHours: 48,
        });
        try {
            await db.query(`UPDATE dairy_admin_invitations
         SET delivery_status = $2,
             delivery_provider = $3,
             delivery_message_id = $4,
             delivery_error = $5
         WHERE id = $1;`, [
                newInvitationId,
                emailResult.status,
                emailResult.provider,
                emailResult.messageId || null,
                emailResult.error || null,
            ]);
        }
        catch (updErr) {
            logger.error({ invitationId: newInvitationId, error: updErr?.message }, 'Failed persisting email delivery status');
        }
        logger.info({ adminId: row.admin_id, dairyId: row.dairy_id, invitationId: newInvitationId }, 'Fresh activation invitation dispatched');
        res.json({
            success: true,
            message: emailResult.success
                ? `Fresh activation invitation dispatched to ${maskEmail(email)}`
                : `Invitation recorded, but email dispatch failed: ${emailResult.error}`,
            data: {
                invitationId: newInvitationId,
                activationPortalUrl: portalUrl,
                recipientEmailMasked: maskEmail(email),
                emailDelivery: emailResult,
                expiresAt,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// Direct Primary Admin Activation (Authenticated Root Super Admin Override)
router.post('/:id/activate-admin', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const idParam = req.params.id;
        const dairyLookupKey = (Array.isArray(idParam) ? idParam[0] : idParam) || '';
        const requestedAdminId = typeof req.body?.adminId === 'string' ? req.body.adminId.trim() : null;
        let row;
        try {
            const sql = `
        SELECT
          o.id AS dairy_id,
          o.name AS dairy_name,
          o.code AS dairy_code,
          o.primary_admin_activated,
          u.id AS admin_id,
          u.full_name AS admin_name,
          u.status AS admin_status,
          u.activated_at AS admin_activated_at
        FROM organizations o
        JOIN users u ON u.organization_id = o.id
        WHERE (o.id::text = $1 OR o.code = $1)
          AND ($2::text IS NULL OR u.id::text = $2)
          AND (u.user_role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN') OR u.role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN'))
        ORDER BY
          (CASE WHEN UPPER(COALESCE(u.user_role, '')) = 'PRIMARY_DAIRY_ADMIN' THEN 1 ELSE 2 END),
          u.created_at DESC
        LIMIT 1;
      `;
            const lookupRes = await db.query(sql, [dairyLookupKey, requestedAdminId]);
            row = lookupRes.rows[0] || null;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'super admin direct activation lookup');
        }
        if (!row) {
            res.status(404).json({ success: false, error: 'Matching Dairy or Primary Dairy Admin record not found.' });
            return;
        }
        const alreadyActivated = Boolean(row.primary_admin_activated) &&
            String(row.admin_status || '').toUpperCase() === 'ACTIVE' &&
            Boolean(row.admin_activated_at);
        if (!alreadyActivated) {
            try {
                await db.withTransaction(async (client) => {
                    await client.query(`UPDATE users
             SET status = 'ACTIVE', activated_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND organization_id = $2;`, [row.admin_id, row.dairy_id]);
                    await client.query(`UPDATE organizations
             SET status = 'ACTIVE', primary_admin_activated = TRUE, activated_at = NOW(), updated_at = NOW()
             WHERE id = $1;`, [row.dairy_id]);
                    await client.query(`UPDATE dairy_admin_invitations
             SET status = 'CONSUMED', consumed_at = NOW()
             WHERE dairy_id = $1 AND admin_id = $2 AND status IN ('PENDING', 'DELIVERED');`, [row.dairy_id, row.admin_id]);
                });
            }
            catch (err) {
                throw wrapDbUnavailableError(err, 'super admin direct activation');
            }
            try {
                await superAdminRepo.logAudit({
                    actorId: req.user.userId,
                    actorRole: req.user.role,
                    actorName: req.user.fullName || 'Super Administrator',
                    action: 'PRIMARY_ADMIN_ACTIVATED_BY_SUPER_ADMIN',
                    entityType: 'ORGANIZATION',
                    entityId: row.dairy_id,
                    details: {
                        dairyCode: row.dairy_code,
                        adminId: row.admin_id,
                        adminName: row.admin_name,
                    },
                    ipAddress: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
                });
            }
            catch (auditErr) {
                logger.warn({ error: auditErr?.message, dairyId: row.dairy_id }, 'Failed recording direct activation audit log');
            }
        }
        await finalizePrimaryAdminActivation(row.dairy_id, row.admin_id);
        res.json({
            success: true,
            message: alreadyActivated
                ? 'Primary Dairy Admin account is already active.'
                : 'Primary Dairy Admin activated directly by Super Administrator!',
            data: {
                dairyId: row.dairy_id,
                dairyName: row.dairy_name,
                dairyCode: row.dairy_code,
                adminId: row.admin_id,
                adminName: row.admin_name,
                primaryAdminActivated: true,
                operationalReadinessScore: 50,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 1. Proximity / Nearby Search (PostgreSQL authoritative data only)
router.get('/nearby', async (req, res, next) => {
    try {
        const latParam = req.query['lat'] ?? req.query['latitude'];
        const lngParam = req.query['lng'] ?? req.query['longitude'];
        const searchParam = (req.query['searchQuery'] ?? req.query['search'] ?? req.query['q'] ?? '');
        const lat = latParam !== undefined && latParam !== '' ? Number(latParam) : undefined;
        const lng = lngParam !== undefined && lngParam !== '' ? Number(lngParam) : undefined;
        const radiusParam = req.query['radiusKm'] ?? req.query['radius'];
        const radiusKm = radiusParam !== undefined && radiusParam !== '' ? Number(radiusParam) : 50;
        let data = await getNearbyDairies.execute(lat, lng, searchParam, radiusKm);
        // Exclude any suspended, disabled, or deleted dairies from customer discovery
        data = data.filter((d) => d.isActive !== false &&
            d.discoveryStatus !== 'SUSPENDED' &&
            d.discoveryStatus !== 'DISABLED' &&
            d.discoveryStatus !== 'INACTIVE');
        if (typeof lat === 'number' && typeof lng === 'number') {
            data.sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999));
        }
        res.json({ success: true, count: data.length, data });
    }
    catch (err) {
        next(err);
    }
});
// 2. List all Dairies (Super Admin & Platform System Directory)
router.get('/', authenticate, authorizeRoles('SUPER_ADMIN', 'PLATFORM_OPERATOR'), async (req, res, next) => {
    try {
        const search = typeof req.query['search'] === 'string' ? req.query['search'].trim().toLowerCase() : '';
        const statusFilter = typeof req.query['status'] === 'string' ? req.query['status'].trim().toLowerCase() : 'all';
        const stateFilter = typeof req.query['state'] === 'string' ? req.query['state'].trim() : 'all';
        let rows;
        try {
            const result = await queryDairyDirectory(`WHERE o.id <> $1
           AND UPPER(COALESCE(o.code, '')) <> 'DF-PLATFORM'
           AND NOT (UPPER(COALESCE(o.status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(o.code, '')) FROM 1 FOR 4) = 'DEL_')
         ORDER BY o.created_at DESC;`, [PLATFORM_FEDERATION_ORG_ID]);
            rows = result.rows;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy directory listing');
        }
        let allDairies = rows.map(mapOrganizationRowToDairyDto);
        if (search) {
            allDairies = allDairies.filter((d) => (d.name && d.name.toLowerCase().includes(search)) ||
                (d.code && d.code.toLowerCase().includes(search)) ||
                (d.primaryAdminName && d.primaryAdminName.toLowerCase().includes(search)) ||
                (d.primaryAdminMobile && d.primaryAdminMobile.includes(search)) ||
                (d.location?.district && d.location.district.toLowerCase().includes(search)) ||
                (d.location?.state && d.location.state.toLowerCase().includes(search)));
        }
        if (statusFilter && statusFilter !== 'all') {
            allDairies = allDairies.filter((d) => (d.status || '').toLowerCase() === statusFilter);
        }
        if (stateFilter && stateFilter !== 'all') {
            allDairies = allDairies.filter((d) => d.location?.state === stateFilter);
        }
        res.json({ success: true, count: allDairies.length, data: allDairies });
    }
    catch (err) {
        next(err);
    }
});
// 2b. Audit Tenant Database Resources (Platform Staff Only)
router.get('/tenant-databases', authenticate, authorizeRoles('SUPER_ADMIN', 'PLATFORM_OPERATOR'), async (_req, res, next) => {
    try {
        const mappings = tenantDbManager.getAllMappings();
        res.json({
            success: true,
            count: mappings.length,
            data: mappings,
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Get Dairy by ID (Platform Staff or own Dairy Staff)
router.get('/:id', authenticate, async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        const userRole = String(req.user?.role || '').trim().toUpperCase();
        const isPlatformStaff = userRole === 'SUPER_ADMIN' || userRole === 'PLATFORM_OPERATOR';
        if (!isPlatformStaff) {
            if (req.user?.actorType !== 'STAFF' || req.user?.organizationId !== dairyId) {
                res.status(403).json({
                    success: false,
                    error: 'Forbidden: Cross-tenant dairy lifecycle inspection is not permitted.',
                });
                return;
            }
        }
        let result;
        try {
            result = await queryDairyDirectory(`WHERE (o.id::text = $1 OR o.code = $1)
           AND NOT (UPPER(COALESCE(o.status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(o.code, '')) FROM 1 FOR 4) = 'DEL_')
         LIMIT 1;`, [dairyId]);
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy lookup');
        }
        if (result.rows.length > 0) {
            const dto = mapOrganizationRowToDairyDto(result.rows[0]);
            try {
                const mc = await dairyMeasurementConfigService.getActiveConfig(dto.id, null);
                dto.configuration = { ...(dto.configuration || {}), measurementConfig: mc };
                dto.measurementConfig = mc;
            }
            catch { }
            try {
                const invRes = await db.query(`SELECT id, status, delivery_status, delivery_provider, delivery_error, created_at, expires_at
           FROM dairy_admin_invitations
           WHERE dairy_id = $1
           ORDER BY created_at DESC
           LIMIT 1;`, [dto.id]);
                const inv = invRes.rows[0];
                if (inv) {
                    dto.latestInvitation = {
                        id: inv.id,
                        status: inv.status,
                        deliveryStatus: inv.delivery_status || 'PENDING',
                        deliveryProvider: inv.delivery_provider || null,
                        deliveryError: inv.delivery_error || null,
                        createdAt: inv.created_at,
                        expiresAt: inv.expires_at,
                    };
                }
            }
            catch {
                // Tolerate minimal schemas missing invitation telemetry columns
            }
            res.json({
                success: true,
                data: dto,
            });
            return;
        }
        res.status(404).json({ success: false, error: `Dairy with ID "${dairyId}" not found.` });
    }
    catch (err) {
        next(err);
    }
});
// 3a. Authoritative AMC & Operational Entitlement Status for Dairy
router.get('/:id/entitlement', authenticate, async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        const userRole = String(req.user?.role || '').trim().toUpperCase();
        const isPlatformStaff = userRole === 'SUPER_ADMIN' || userRole === 'PLATFORM_OPERATOR';
        if (!isPlatformStaff && req.user?.organizationId !== dairyId) {
            res.status(403).json({ success: false, error: 'Cross-dairy entitlement query blocked.' });
            return;
        }
        const entitlement = await amcEntitlementService.getDairyEntitlement(dairyId);
        res.json({ success: true, data: entitlement });
    }
    catch (err) {
        next(err);
    }
});
// 3b. Persist Dairy Configuration & Profile Metadata (Timezone, Contact, Dairy Name)
router.patch('/:id/config', authenticate, authorizeRoles('SUPER_ADMIN', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        const callerRole = String(req.user?.role || '').trim().toUpperCase();
        if (callerRole !== 'SUPER_ADMIN' && req.user?.organizationId !== dairyId) {
            res.status(403).json({ success: false, error: 'Forbidden: Cross-tenant dairy config update blocked.' });
            return;
        }
        const body = req.body || {};
        // hasOwnShop is controlled strictly by Super Admin during Dairy creation/configuration (fixes DA-SEC-005 / DA-BUG-006)
        if (Object.prototype.hasOwnProperty.call(body, 'hasOwnShop') ||
            Object.prototype.hasOwnProperty.call(body, 'has_own_shop')) {
            res.status(400).json({
                success: false,
                errorCode: 'HAS_OWN_SHOP_IMMUTABLE',
                error: 'hasOwnShop cannot be modified through PATCH /dairies/:id/config. It is controlled strictly by Super Admin configuration.',
            });
            return;
        }
        const timezone = typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : null;
        if (timezone) {
            try {
                new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
            }
            catch {
                res.status(400).json({ success: false, error: `Invalid IANA timezone "${timezone}".` });
                return;
            }
        }
        const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : null;
        const businessPhone = typeof body.businessPhone === 'string' && body.businessPhone.trim() ? body.businessPhone.trim() : null;
        const businessEmail = typeof body.businessEmail === 'string' && body.businessEmail.trim() ? body.businessEmail.trim() : null;
        const shiftStart = body.morningShiftStartHour !== undefined && body.morningShiftStartHour !== null
            ? Number(body.morningShiftStartHour)
            : null;
        const shiftEnd = body.morningShiftEndHour !== undefined && body.morningShiftEndHour !== null
            ? Number(body.morningShiftEndHour)
            : null;
        if ((shiftStart !== null && (!Number.isInteger(shiftStart) || shiftStart < 0 || shiftStart > 23)) ||
            (shiftEnd !== null && (!Number.isInteger(shiftEnd) || shiftEnd < 0 || shiftEnd > 23)) ||
            (shiftStart !== null && shiftEnd !== null && shiftStart >= shiftEnd)) {
            res.status(400).json({
                success: false,
                error: 'morningShiftStartHour and morningShiftEndHour must be integers in 0..23 with start < end.',
            });
            return;
        }
        let updRes;
        try {
            updRes = await db.query(`UPDATE organizations
           SET timezone = COALESCE($2, timezone),
               name = COALESCE($3, name),
               business_phone = COALESCE($4, business_phone),
               business_email = COALESCE($5, business_email),
               morning_shift_start_hour = COALESCE($6, morning_shift_start_hour),
               morning_shift_end_hour = COALESCE($7, morning_shift_end_hour),
               updated_at = NOW()
           WHERE id = $1
           RETURNING id;`, [dairyId, timezone, name, businessPhone, businessEmail, shiftStart, shiftEnd]);
        }
        catch (err) {
            if (!isMissingTimezoneColumnError(err) || timezone !== null || shiftStart !== null || shiftEnd !== null) {
                throw err;
            }
            updRes = await db.query(`UPDATE organizations
           SET name = COALESCE($2, name),
               business_phone = COALESCE($3, business_phone),
               business_email = COALESCE($4, business_email),
               updated_at = NOW()
           WHERE id = $1
           RETURNING id;`, [dairyId, name, businessPhone, businessEmail]);
        }
        if (updRes.rows.length === 0) {
            res.status(404).json({ success: false, error: `Dairy "${dairyId}" not found.` });
            return;
        }
        // Mirror supported profile/timezone/shift changes into dedicated tenant DB if provisioned
        try {
            const tenantDb = await tenantDbManager.getStrictTenantDb(dairyId);
            try {
                await tenantDb.query(`UPDATE organizations
             SET timezone = COALESCE($2, timezone),
                 name = COALESCE($3, name),
                 business_phone = COALESCE($4, business_phone),
                 business_email = COALESCE($5, business_email),
                 morning_shift_start_hour = COALESCE($6, morning_shift_start_hour),
                 morning_shift_end_hour = COALESCE($7, morning_shift_end_hour),
                 updated_at = NOW()
             WHERE id = $1;`, [dairyId, timezone, name, businessPhone, businessEmail, shiftStart, shiftEnd]);
            }
            catch (err) {
                if (!isMissingTimezoneColumnError(err) || timezone !== null || shiftStart !== null || shiftEnd !== null) {
                    throw err;
                }
                await tenantDb.query(`UPDATE organizations
             SET name = COALESCE($2, name),
                 business_phone = COALESCE($3, business_phone),
                 business_email = COALESCE($4, business_email),
                 updated_at = NOW()
             WHERE id = $1;`, [dairyId, name, businessPhone, businessEmail]);
            }
        }
        catch {
            // Control-plane persistence already succeeded cleanly
        }
        if (body.measurementConfig) {
            const parsedMc = DairyMeasurementConfigUpdateSchema.safeParse(body.measurementConfig);
            if (!parsedMc.success) {
                res.status(400).json({
                    success: false,
                    error: `Invalid measurementConfig: ${parsedMc.error.issues.map((i) => i.message).join('; ')}`,
                });
                return;
            }
            await dairyMeasurementConfigService.upsertConfig({
                organizationId: dairyId,
                centerId: body.centerId || null,
                ...parsedMc.data,
                updatedBy: req.user?.userId || null,
            });
        }
        const refreshed = await queryDairyDirectory(`WHERE o.id = $1 LIMIT 1;`, [dairyId]);
        const refreshedDto = refreshed.rows[0] ? mapOrganizationRowToDairyDto(refreshed.rows[0]) : { id: dairyId, timezone };
        try {
            const mc = await dairyMeasurementConfigService.getActiveConfig(dairyId, null);
            refreshedDto.measurementConfig = mc;
            if (refreshedDto.configuration) {
                refreshedDto.configuration.measurementConfig = mc;
            }
        }
        catch { }
        superAdminRealtimePublisher.broadcast({
            eventType: 'DAIRY_UPDATED',
            entityId: dairyId,
            payload: { dairyId },
        });
        res.json({
            success: true,
            data: refreshedDto,
        });
    }
    catch (err) {
        next(err);
    }
});
// 3b-2. Get Versioned Measurement & Rate-Matching Configuration (Super Admin or Dairy Staff)
router.get('/:id/measurement-config', authenticate, async (req, res, next) => {
    try {
        const dairyId = (Array.isArray(req.params.id) ? req.params.id[0] : req.params.id) || '';
        const callerRole = String(req.user?.role || '').trim().toUpperCase();
        const isPlatformStaff = callerRole === 'SUPER_ADMIN' || callerRole === 'PLATFORM_OPERATOR';
        if (!isPlatformStaff && req.user?.organizationId !== dairyId) {
            res.status(403).json({ success: false, error: 'Cross-dairy measurement config access forbidden.' });
            return;
        }
        const centerId = typeof req.query['centerId'] === 'string' && req.query['centerId'].trim()
            ? req.query['centerId'].trim()
            : null;
        const [activeDiagnostics, history] = await Promise.all([
            dairyMeasurementConfigService.getActiveConfigWithDiagnostics(dairyId, centerId),
            dairyMeasurementConfigService.listConfigHistory(dairyId, centerId),
        ]);
        res.json({
            success: true,
            data: {
                activeConfig: activeDiagnostics.config,
                history,
                source: activeDiagnostics.source,
                diagnostics: {
                    status: activeDiagnostics.source,
                    isSavedConfig: activeDiagnostics.isSavedConfig,
                    tenantFallbackReason: activeDiagnostics.tenantFallbackReason,
                    centerId,
                },
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 3b-3. Update Versioned Measurement & Rate-Matching Configuration (Super Admin or Dairy Admin)
router.put('/:id/measurement-config', authenticate, authorizeRoles('SUPER_ADMIN', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'), async (req, res, next) => {
    try {
        const dairyId = (Array.isArray(req.params.id) ? req.params.id[0] : req.params.id) || '';
        const callerRole = String(req.user?.role || '').trim().toUpperCase();
        if (callerRole !== 'SUPER_ADMIN' && req.user?.organizationId !== dairyId) {
            res.status(403).json({ success: false, error: 'Cross-dairy measurement config update forbidden.' });
            return;
        }
        const parsed = DairyMeasurementConfigUpdateSchema.safeParse(req.body || {});
        if (!parsed.success) {
            res.status(400).json({
                success: false,
                code: 'INVALID_MEASUREMENT_CONFIG',
                error: parsed.error.issues.map((i) => i.message).join('; '),
            });
            return;
        }
        const centerId = typeof req.body?.centerId === 'string' && req.body.centerId.trim()
            ? req.body.centerId.trim()
            : null;
        const saved = await dairyMeasurementConfigService.upsertConfig({
            organizationId: dairyId,
            centerId,
            ...parsed.data,
            updatedBy: req.user?.userId || null,
        });
        const conflictingCharts = [];
        const warnings = [];
        try {
            const tenantDb = await tenantDbManager.getStrictTenantDb(dairyId);
            let activeRows = [];
            try {
                const chartRes = await tenantDb.query(centerId
                    ? `SELECT rc.id AS chart_id, rc.name, rc.milk_category, rc.center_id, rc.pricing_type,
                        rcv.id AS version_id, rcv.version_number, rcv.formula_definition,
                        COALESCE(rcv.axes_mode, rc.axes_mode, rcv.formula_definition->>'axesMode') AS chart_axes_mode
                 FROM rate_charts rc
                 LEFT JOIN rate_chart_versions rcv
                   ON rcv.rate_chart_id = rc.id AND (rcv.status IN ('PUBLISHED', 'APPROVED') OR rcv.is_approved = TRUE)
                 WHERE rc.organization_id = $1 AND rc.is_active = TRUE AND rc.center_id = $2
                 ORDER BY rcv.version_number DESC NULLS LAST;`
                    : `SELECT rc.id AS chart_id, rc.name, rc.milk_category, rc.center_id, rc.pricing_type,
                        rcv.id AS version_id, rcv.version_number, rcv.formula_definition,
                        COALESCE(rcv.axes_mode, rc.axes_mode, rcv.formula_definition->>'axesMode') AS chart_axes_mode
                 FROM rate_charts rc
                 LEFT JOIN rate_chart_versions rcv
                   ON rcv.rate_chart_id = rc.id AND (rcv.status IN ('PUBLISHED', 'APPROVED') OR rcv.is_approved = TRUE)
                 WHERE rc.organization_id = $1 AND rc.is_active = TRUE AND rc.center_id IS NULL
                 ORDER BY rcv.version_number DESC NULLS LAST;`, centerId ? [dairyId, centerId] : [dairyId]);
                activeRows = chartRes.rows || [];
            }
            catch (err) {
                if (!isMissingSchemaError(err))
                    throw err;
                const fallbackRes = await tenantDb.query(centerId
                    ? `SELECT rc.id AS chart_id, rc.name, rc.milk_category, rc.center_id, rc.pricing_type,
                        rcv.id AS version_id, rcv.version_number, rcv.formula_definition,
                        rcv.formula_definition->>'axesMode' AS chart_axes_mode
                 FROM rate_charts rc
                 LEFT JOIN rate_chart_versions rcv
                   ON rcv.rate_chart_id = rc.id AND rcv.is_approved = TRUE
                 WHERE rc.organization_id = $1 AND rc.is_active = TRUE AND rc.center_id = $2
                 ORDER BY rcv.version_number DESC NULLS LAST;`
                    : `SELECT rc.id AS chart_id, rc.name, rc.milk_category, rc.center_id, rc.pricing_type,
                        rcv.id AS version_id, rcv.version_number, rcv.formula_definition,
                        rcv.formula_definition->>'axesMode' AS chart_axes_mode
                 FROM rate_charts rc
                 LEFT JOIN rate_chart_versions rcv
                   ON rcv.rate_chart_id = rc.id AND rcv.is_approved = TRUE
                 WHERE rc.organization_id = $1 AND rc.is_active = TRUE AND rc.center_id IS NULL
                 ORDER BY rcv.version_number DESC NULLS LAST;`, centerId ? [dairyId, centerId] : [dairyId]);
                activeRows = fallbackRes.rows || [];
            }
            const seenChartIds = new Set();
            for (const row of activeRows) {
                if (seenChartIds.has(row.chart_id))
                    continue;
                seenChartIds.add(row.chart_id);
                const formulaDef = row.formula_definition && typeof row.formula_definition === 'object' ? row.formula_definition : null;
                const axesRes = resolveRateChartAxesMode({
                    chartId: row.chart_id,
                    versionId: row.version_id || null,
                    versionNumber: row.version_number != null ? Number(row.version_number) : null,
                    milkCategory: row.milk_category,
                    axesMode: row.chart_axes_mode || null,
                    pricingType: row.pricing_type,
                    formulaDefinition: formulaDef,
                });
                if (!axesRes.isResolved || !axesRes.axesMode) {
                    conflictingCharts.push({
                        code: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
                        chartId: row.chart_id,
                        versionId: row.version_id || null,
                        versionNumber: row.version_number != null ? Number(row.version_number) : null,
                        name: row.name,
                        milkCategory: row.milk_category,
                        centerId: row.center_id || null,
                        chartAxesMode: null,
                    });
                    warnings.push(`Active ${row.milk_category} rate chart "${row.name}" is missing an explicit pricing axesMode (LEGACY_RATE_CHART_AXES_UNCONFIGURED).`);
                    continue;
                }
                const chartAxesMode = axesRes.axesMode;
                const compat = validateChartAxesAgainstMeasurementConfig(chartAxesMode, saved, {
                    milkCategory: row.milk_category,
                    rateChartId: row.chart_id,
                    rateChartVersionId: row.version_id || null,
                    rateChartVersion: row.version_number != null ? Number(row.version_number) : null,
                    organizationId: dairyId,
                    centerId: row.center_id || null,
                    scope: row.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
                });
                if (!compat.isCompatible) {
                    conflictingCharts.push({
                        code: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
                        chartId: row.chart_id,
                        versionId: row.version_id || null,
                        versionNumber: row.version_number != null ? Number(row.version_number) : null,
                        name: row.name,
                        milkCategory: row.milk_category,
                        centerId: row.center_id || null,
                        chartAxesMode,
                        details: compat.details,
                    });
                    warnings.push(`Active ${row.milk_category} rate chart "${row.name}" requires ${compat.requiredField} capture ('${chartAxesMode}'), but ${compat.requiredField} capture is disabled (RATE_CHART_REQUIRES_DISABLED_MEASUREMENT).`);
                }
            }
        }
        catch {
            // Non-fatal: tenant DB may not yet be provisioned during initial onboarding.
        }
        res.json({
            success: true,
            data: saved,
            ...(conflictingCharts.length > 0
                ? { conflictingCharts, mismatchedCharts: conflictingCharts, warnings }
                : {}),
        });
    }
    catch (err) {
        next(err);
    }
});
// 3b. Retry Failed Tenant Database Provisioning (Super Admin Only)
router.post('/:id/retry-provisioning', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        let dairy = null;
        try {
            const orgRes = await db.query(`SELECT id, code, name FROM organizations WHERE id = $1 LIMIT 1;`, [dairyId]);
            dairy = orgRes.rows[0] || null;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'retry-provisioning dairy lookup');
        }
        if (!dairy) {
            res.status(404).json({ success: false, error: `Dairy with ID "${dairyId}" not found.` });
            return;
        }
        try {
            const mapping = await tenantDbManager.provisionTenantDatabase({
                dairyId: dairy.id,
                dairyCode: dairy.code,
                dairyName: dairy.name,
                verifyFoundationIfActive: true,
            });
            const syncSummary = await syncTenantFoundationData(dairy.id, {
                trigger: 'RETRY_PROVISIONING',
            });
            res.json({
                success: true,
                message: 'Tenant database provisioning and center synchronization completed.',
                data: mapping,
                foundationSync: syncSummary,
            });
        }
        catch (err) {
            const currentMapping = tenantDbManager.getTenantMapping(dairy.id) ||
                (await tenantDbManager.resolveTenantMapping(dairy.id).catch(() => null));
            const statusCode = err instanceof DomainError ? err.statusCode : 500;
            res.status(statusCode).json({
                success: false,
                code: err instanceof DomainError ? err.code : 'TENANT_PROVISIONING_FAILED',
                error: err?.message || 'Tenant database provisioning failed.',
                data: currentMapping,
            });
        }
    }
    catch (err) {
        next(err);
    }
});
// 3c. Re-initialize / Synchronize Authoritative Foundation Data for Tenant DB (Super Admin Only)
router.post('/:id/sync-foundation', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        let dairy = null;
        try {
            const orgRes = await db.query(`SELECT id, code, name FROM organizations WHERE id = $1 LIMIT 1;`, [dairyId]);
            dairy = orgRes.rows[0] || null;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'sync-foundation dairy lookup');
        }
        if (!dairy) {
            res.status(404).json({ success: false, error: `Dairy with ID "${dairyId}" not found.` });
            return;
        }
        try {
            const syncSummary = await syncTenantFoundationData(dairy.id, {
                trigger: 'SUPER_ADMIN_REINIT',
            });
            res.json({
                success: true,
                message: 'Tenant foundation synchronization verified.',
                data: tenantDbManager.getTenantMapping(dairy.id),
                foundationSync: syncSummary,
            });
        }
        catch (err) {
            const statusCode = err instanceof DomainError ? err.statusCode : 500;
            res.status(statusCode).json({
                success: false,
                code: err instanceof DomainError ? err.code : 'TENANT_FOUNDATION_SYNC_FAILED',
                error: err?.message || 'Tenant foundation synchronization failed.',
                data: tenantDbManager.getTenantMapping(dairy.id),
            });
        }
    }
    catch (err) {
        next(err);
    }
});
// 4. Create New Dairy with Real Coordinates & Address (Super Admin Only)
router.post('/', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const { name, businessPhone, businessEmail, addressLine1, district, state, pincode, latitude, longitude, formattedAddress, placeId, villageLocality, city, primaryAdminName, primaryAdminMobile, bankDetails, hasOwnShop: rawHasOwnShop, timezone: rawTimezone, morningShiftStartHour: rawShiftStart, morningShiftEndHour: rawShiftEnd, measurementConfig: rawMeasurementConfig, } = req.body || {};
        if (!name || typeof name !== 'string' || name.trim().length < 3) {
            res.status(400).json({ success: false, error: 'Dairy name must be at least 3 characters long.' });
            return;
        }
        if (latitude !== undefined && (typeof latitude !== 'number' || latitude < -90 || latitude > 90)) {
            res.status(400).json({ success: false, error: 'Latitude must be between -90.0 and 90.0.' });
            return;
        }
        if (longitude !== undefined && (typeof longitude !== 'number' || longitude < -180 || longitude > 180)) {
            res.status(400).json({ success: false, error: 'Longitude must be between -180.0 and 180.0.' });
            return;
        }
        const normalizedEmail = (businessEmail || '').trim().toLowerCase();
        if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
            res.status(400).json({
                success: false,
                error: 'Primary Admin / Business Email is required and must be a valid email address for activation delivery.',
            });
            return;
        }
        const cleanedMobile = (primaryAdminMobile || '').replace(/\D/g, '').slice(-10);
        if (!/^[6-9]\d{9}$/.test(cleanedMobile)) {
            res.status(400).json({
                success: false,
                error: 'Primary Dairy Admin mobile number must be a valid 10-digit Indian mobile number starting with 6-9.',
            });
            return;
        }
        const trimmedAdminName = (primaryAdminName || '').trim();
        if (trimmedAdminName.length < 2) {
            res.status(400).json({
                success: false,
                error: 'Primary Dairy Admin full name is required (minimum 2 characters).',
            });
            return;
        }
        const activationBaseUrl = resolveInvitationActivationBaseUrl(req);
        // Authoritative duplicate checks in control-plane PostgreSQL
        try {
            const existingOrgRes = await db.query(`SELECT id, code, name, status FROM organizations
         WHERE LOWER(name) = LOWER($1)
           AND NOT (UPPER(COALESCE(status, '')) = 'INACTIVE' AND SUBSTRING(UPPER(COALESCE(code, '')) FROM 1 FOR 4) = 'DEL_')
         LIMIT 1;`, [name.trim()]);
            if (existingOrgRes.rows.length > 0) {
                const existingOrg = existingOrgRes.rows[0];
                res.status(409).json({
                    success: false,
                    error: `A dairy named "${name.trim()}" already exists on the platform.`,
                    data: {
                        existingDairyId: existingOrg.id,
                        existingDairyCode: existingOrg.code,
                        name: existingOrg.name,
                        status: (existingOrg.status || 'active').toLowerCase(),
                    },
                });
                return;
            }
            const conflictAdminRes = await db.query(`SELECT id, email, COALESCE(mobile_number, phone_number) AS mobile
         FROM users
         WHERE status IN ('ACTIVE', 'INACTIVE')
           AND (user_role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN', 'DAIRY_OWNER') OR role IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_ADMIN', 'DAIRY_OWNER'))
           AND (
             normalized_mobile_number = $1 OR phone_number = $1 OR mobile_number = $1
             OR LOWER(COALESCE(email, '')) = LOWER($2)
           )
         LIMIT 1;`, [`+91${cleanedMobile}`, normalizedEmail]);
            if (conflictAdminRes.rows.length > 0) {
                res.status(409).json({
                    success: false,
                    error: 'Primary Dairy Admin mobile number or email is already associated with an active administrator account.',
                });
                return;
            }
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy duplicate validation');
        }
        const orgId = crypto.randomUUID();
        const centerId = crypto.randomUUID();
        const adminId = crypto.randomUUID();
        const invitationId = crypto.randomUUID();
        const districtCode = (district || 'GEN').replace(/[^a-zA-Z]/g, '').substring(0, 3).toUpperCase() || 'GEN';
        const randomSuffix = crypto.randomInt(1000, 10000);
        const orgCode = `DF-${districtCode}-${randomSuffix}`;
        const centerCode = 'C-01';
        const adminUsername = `admin_${cleanedMobile}_${orgId.slice(0, 6)}`;
        // Validate measurementConfig upfront BEFORE opening dairy creation transaction
        let parsedMcData = {};
        if (rawMeasurementConfig !== undefined && rawMeasurementConfig !== null) {
            const parsedMc = DairyMeasurementConfigSchema.safeParse(rawMeasurementConfig);
            if (!parsedMc.success) {
                res.status(400).json({
                    success: false,
                    code: 'INVALID_MEASUREMENT_CONFIG',
                    error: `Invalid measurementConfig: ${parsedMc.error.issues.map((i) => i.message).join('; ')}`,
                });
                return;
            }
            parsedMcData = parsedMc.data;
        }
        // Validate explicit Dairy own-shop selection BEFORE opening dairy creation transaction
        if (typeof rawHasOwnShop !== 'boolean') {
            res.status(400).json({
                success: false,
                code: 'SHOP_CONFIG_REQUIRED',
                error: 'Please explicitly select whether this Dairy has its own shop (hasOwnShop must be true or false).',
            });
            return;
        }
        const hasOwnShop = rawHasOwnShop;
        const resolvedShiftStart = rawShiftStart !== undefined && rawShiftStart !== null && rawShiftStart !== '' && Number.isInteger(Number(rawShiftStart))
            ? Number(rawShiftStart)
            : (parsedMcData.morningShiftStartHour ?? DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftStartHour);
        const resolvedShiftEnd = rawShiftEnd !== undefined && rawShiftEnd !== null && rawShiftEnd !== '' && Number.isInteger(Number(rawShiftEnd))
            ? Number(rawShiftEnd)
            : (parsedMcData.morningShiftEndHour ?? DEFAULT_DAIRY_MEASUREMENT_CONFIG.morningShiftEndHour);
        const initialMcCandidate = dairyMeasurementConfigService.buildValidatedCandidate({
            organizationId: orgId,
            centerId: null,
            ...parsedMcData,
            morningShiftStartHour: resolvedShiftStart,
            morningShiftEndHour: resolvedShiftEnd,
        });
        const now = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = sha256Hex(rawToken);
        const activationUrlForEmail = `${activationBaseUrl}?token=${encodeURIComponent(rawToken)}&dairyCode=${encodeURIComponent(orgCode)}`;
        const portalUrl = `${activationBaseUrl}?dairyCode=${encodeURIComponent(orgCode)}`;
        // 4. Transactional DB creation BEFORE dispatching invitation email (atomic with initial measurementConfig)
        let persistedMeasurementConfig = initialMcCandidate;
        try {
            await db.withTransaction(async (client) => {
                const dairyTz = typeof rawTimezone === 'string' && rawTimezone.trim() ? rawTimezone.trim() : 'Asia/Kolkata';
                await client.query(`INSERT INTO organizations (
            id, name, code, status, primary_admin_activated, activated_at,
            latitude, longitude, formatted_address,
            place_id, address_line1, village_locality, city, district, state,
            postal_code, country, business_phone, business_email, timezone,
            morning_shift_start_hour, morning_shift_end_hour, has_own_shop, location_updated_at
          ) VALUES (
            $1, $2, $3, 'ACTIVE', FALSE, NULL,
            $4, $5, $6,
            $7, $8, $9, $10, $11, $12,
            $13, 'India', $14, $15, $16,
            $17, $18, $19, NOW()
          );`, [
                    orgId,
                    name.trim(),
                    orgCode,
                    latitude !== undefined ? latitude : null,
                    longitude !== undefined ? longitude : null,
                    formattedAddress || addressLine1 || null,
                    placeId || null,
                    addressLine1 || null,
                    villageLocality || null,
                    city || null,
                    district || '',
                    state || '',
                    pincode || '',
                    businessPhone || cleanedMobile,
                    normalizedEmail,
                    dairyTz,
                    resolvedShiftStart,
                    resolvedShiftEnd,
                    hasOwnShop,
                ]);
                await client.query(`INSERT INTO dairy_centers (
            id, organization_id, code, name, address_line1, village_town,
            district, state, postal_code, contact_phone, contact_email,
            latitude, longitude, formatted_address, place_id, country, location_updated_at, status
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'India', NOW(), 'ACTIVE'
          );`, [
                    centerId,
                    orgId,
                    centerCode,
                    `${name.trim()} Main Center`,
                    addressLine1 || 'Main Road',
                    villageLocality || district || 'Main Center',
                    district || '',
                    state || '',
                    pincode || '',
                    businessPhone || cleanedMobile,
                    normalizedEmail,
                    latitude !== undefined ? latitude : null,
                    longitude !== undefined ? longitude : null,
                    formattedAddress || null,
                    placeId || null,
                ]);
                // Primary Dairy Admin starts INACTIVE with activated_at = NULL until 2FA Email+OTP activation completes
                await client.query(`INSERT INTO users (
            id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, activated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $6, $7, 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'INACTIVE', NULL
          );`, [
                    adminId,
                    orgId,
                    adminUsername,
                    trimmedAdminName,
                    normalizedEmail,
                    `+91${cleanedMobile}`,
                    `+91${cleanedMobile}`,
                ]);
                await client.query(`INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
           VALUES (gen_random_uuid(), $1, $2, TRUE)
           ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = TRUE;`, [adminId, centerId]);
                await client.query(`INSERT INTO dairy_admin_invitations (
            id, dairy_id, admin_id, email, token_hash, status, delivery_status,
            created_by, created_at, expires_at
          ) VALUES ($1, $2, $3, $4, $5, 'PENDING', 'PENDING', $6, NOW(), $7::timestamptz);`, [invitationId, orgId, adminId, normalizedEmail, tokenHash, req.user?.userId || null, expiresAt]);
                const cpSavedMc = await dairyMeasurementConfigService.persistConfigInTransaction(client, initialMcCandidate, { updatedBy: req.user?.userId || null, isControlPlane: true, skipOrganizationUpdate: true });
                if (!cpSavedMc) {
                    throw new DomainError('Failed persisting initial dairy measurement configuration in control-plane transaction.', 'MEASUREMENT_CONFIG_PERSISTENCE_FAILED', 500);
                }
                persistedMeasurementConfig = cpSavedMc;
            });
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy creation');
        }
        // 5-6. Provision isolated tenant DB + save encrypted bank details FIRST (SA-BUG-018).
        // Never dispatch the activation invitation email if tenant DB provisioning failed.
        const [tenantDbMapping, savedBankDetails] = await Promise.all([
            (async () => {
                let mapping = null;
                try {
                    mapping = await tenantDbManager.provisionTenantDatabase({
                        dairyId: orgId,
                        dairyCode: orgCode,
                        dairyName: name.trim(),
                        verifyFoundationIfActive: true,
                    });
                }
                catch (err) {
                    logger.error({ error: err?.message, orgId, orgCode }, 'Tenant database provisioning or center synchronization failed; keeping failed setup state for authorized retry');
                    mapping =
                        tenantDbManager.getTenantMapping(orgId) ||
                            (await tenantDbManager.resolveTenantMapping(orgId).catch(() => null)) || {
                            dairyId: orgId,
                            dairyCode: orgCode,
                            provisioningStatus: 'FAILED',
                            provisioningError: err?.message || 'Tenant database provisioning or center sync failed',
                        };
                }
                return mapping;
            })(),
            (async () => {
                if (bankDetails && bankDetails.accountNumber && bankDetails.bankName) {
                    try {
                        return await superAdminRepo.saveDairyBankDetails({
                            organizationId: orgId,
                            bankName: bankDetails.bankName,
                            accountNumber: bankDetails.accountNumber,
                            ifscCode: bankDetails.ifscCode || 'DFRM0001001',
                            accountHolderName: bankDetails.accountHolderName || name.trim(),
                        }, req.user?.userId);
                    }
                    catch (err) {
                        logger.warn({ error: err.message, orgId }, 'Failed to save bank details during dairy creation');
                    }
                }
                return null;
            })(),
        ]);
        // 7. Dispatch invitation email ONLY when tenant DB provisioning succeeded (SA-BUG-018).
        const isProvisionedActive = Boolean(tenantDbMapping) && tenantDbMapping.provisioningStatus === 'ACTIVE';
        const emailResult = isProvisionedActive
            ? await emailService.sendActivationInvitation({
                recipientEmail: normalizedEmail,
                adminName: trimmedAdminName,
                dairyName: name.trim(),
                dairyCode: orgCode,
                adminMobile: cleanedMobile,
                activationUrl: activationUrlForEmail,
                expiresInHours: 48,
            })
            : {
                success: false,
                status: 'FAILED',
                provider: 'none',
                messageId: undefined,
                error: 'Activation email deferred until tenant database provisioning succeeds.',
                timestamp: new Date().toISOString(),
                recipient: normalizedEmail,
            };
        // Persist initial versioned measurement & rate-matching configuration into tenant DB when provisioned
        let measurementConfigSyncStatus = 'PENDING_TENANT_PROVISIONING';
        if (isProvisionedActive) {
            const tenantDb = await tenantDbManager.getStrictTenantDb(orgId);
            const tenantSavedMc = await tenantDb.withTransaction((tx) => dairyMeasurementConfigService.persistConfigInTransaction(tx, initialMcCandidate, {
                updatedBy: req.user?.userId || null,
                isControlPlane: false,
            }));
            if (!tenantSavedMc) {
                throw new DomainError('Initial dairy measurement configuration could not be persisted to tenant database.', 'MEASUREMENT_CONFIG_PERSISTENCE_FAILED', 500);
            }
            persistedMeasurementConfig = tenantSavedMc;
            measurementConfigSyncStatus = 'SYNCED';
        }
        try {
            await db.query(`UPDATE dairy_admin_invitations
         SET delivery_status = $2,
             delivery_provider = $3,
             delivery_message_id = $4,
             delivery_error = $5
         WHERE id = $1;`, [
                invitationId,
                emailResult.status,
                emailResult.provider,
                emailResult.messageId || null,
                emailResult.error || null,
            ]);
        }
        catch (updErr) {
            logger.error({ invitationId, error: updErr?.message }, 'Failed recording post-commit email delivery status');
        }
        // 8. Record Immutable Platform Audit Log
        try {
            await superAdminRepo.logAudit({
                actorId: req.user.userId,
                actorRole: req.user.role,
                actorName: req.user.fullName || 'Super Administrator',
                action: 'DAIRY_CREATED',
                entityType: 'ORGANIZATION',
                entityId: orgId,
                details: {
                    dairyName: name.trim(),
                    dairyCode: orgCode,
                    district: district || '',
                    state: state || '',
                    hasOwnShop,
                    hasBankDetails: !!savedBankDetails,
                },
                ipAddress: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
            });
        }
        catch (auditErr) {
            logger.warn({ error: auditErr?.message, orgId }, 'Failed recording DAIRY_CREATED audit log');
        }
        const adminRecord = {
            id: adminId,
            dairyId: orgId,
            dairyName: name.trim(),
            dairyCode: orgCode,
            fullName: trimmedAdminName,
            mobile: cleanedMobile,
            email: normalizedEmail,
            status: 'pending_verification',
            verificationStatus: 'unverified',
            role: 'primary_admin',
            invitationSentAt: now,
            invitationExpiresAt: expiresAt,
            invitationChannel: 'email',
            createdAt: now,
        };
        const dairyRecord = {
            id: orgId,
            code: orgCode,
            name: name.trim(),
            status: 'active',
            hasOwnShop,
            databaseName: tenantDbMapping?.databaseName || undefined,
            provisioningStatus: tenantDbMapping?.provisioningStatus || 'PENDING',
            provisioningError: tenantDbMapping?.provisioningError || undefined,
            primaryAdminId: adminId,
            primaryAdminName: trimmedAdminName,
            primaryAdminMobile: cleanedMobile,
            location: {
                addressLine1: addressLine1 || '',
                villageLocality,
                city,
                district: district || '',
                state: state || '',
                pincode: pincode || '',
                latitude,
                longitude,
                formattedAddress,
                placeId,
            },
            contact: {
                businessPhone: businessPhone || cleanedMobile,
                businessEmail: normalizedEmail,
            },
            operationalReadiness: {
                businessProfileComplete: true,
                primaryAdminActivated: false,
                hardwareSynced: false,
                collectionStaffTrained: false,
                readinessScore: 25,
            },
            measurementConfig: persistedMeasurementConfig,
            measurementConfigSyncStatus,
            createdAt: now,
            updatedAt: now,
        };
        superAdminRealtimePublisher.broadcast({
            eventType: 'DAIRY_CREATED',
            entityId: orgId,
            payload: {
                dairyId: orgId,
                status: dairyRecord.status,
                primaryAdminActivated: false,
            },
        });
        res.status(201).json({
            success: true,
            data: {
                id: orgId,
                dairy: dairyRecord,
                admin: adminRecord,
                bankDetails: savedBankDetails,
                measurementConfig: persistedMeasurementConfig,
                measurementConfigSyncStatus,
                activationPortalUrl: portalUrl,
                emailDelivery: emailResult,
                tenantDatabase: tenantDbMapping,
                invitation: {
                    id: invitationId,
                    dairyId: orgId,
                    deliveryStatus: emailResult.status,
                    provider: emailResult.provider,
                    expiresAt,
                },
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 5. Update Dairy Location Coordinates & Address (Super Admin or owning Dairy Admin)
router.patch('/:id/location', authenticate, authorizeRoles('SUPER_ADMIN', 'DAIRY_ADMIN', 'PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        const callerRole = String(req.user?.role || '').trim().toUpperCase();
        if (callerRole !== 'SUPER_ADMIN' && req.user?.organizationId !== dairyId) {
            res.status(403).json({
                success: false,
                error: 'Forbidden: Cross-tenant dairy location modification is not permitted.',
            });
            return;
        }
        const { latitude, longitude, formattedAddress, placeId, addressLine1, district, state, pincode, villageLocality } = req.body || {};
        // Validate coordinates strictly before writing (SA-BUG-020).
        if (latitude !== undefined && latitude !== null && latitude !== '') {
            const latNum = Number(latitude);
            if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
                res.status(400).json({ success: false, code: 'INVALID_LATITUDE', error: 'latitude must be a valid number between -90 and 90.' });
                return;
            }
        }
        if (longitude !== undefined && longitude !== null && longitude !== '') {
            const lngNum = Number(longitude);
            if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
                res.status(400).json({ success: false, code: 'INVALID_LONGITUDE', error: 'longitude must be a valid number between -180 and 180.' });
                return;
            }
        }
        let foundOrg = false;
        try {
            await db.withTransaction(async (client) => {
                const updRes = await client.query(`UPDATE organizations
             SET 
               latitude = COALESCE($2, latitude),
               longitude = COALESCE($3, longitude),
               formatted_address = COALESCE($4, formatted_address),
               place_id = COALESCE($5, place_id),
               address_line1 = COALESCE($6, address_line1),
               district = COALESCE($7, district),
               state = COALESCE($8, state),
               postal_code = COALESCE($9, postal_code),
               village_locality = COALESCE($10, village_locality),
               location_updated_at = NOW(),
               updated_at = NOW()
             WHERE id = $1
             RETURNING id;`, [
                    dairyId,
                    latitude !== undefined ? Number(latitude) : null,
                    longitude !== undefined ? Number(longitude) : null,
                    formattedAddress || null,
                    placeId || null,
                    addressLine1 || null,
                    district || null,
                    state || null,
                    pincode || null,
                    villageLocality || null,
                ]);
                if (updRes.rows.length === 0) {
                    return;
                }
                foundOrg = true;
                await client.query(`UPDATE dairy_centers
             SET 
               latitude = COALESCE($2, latitude),
               longitude = COALESCE($3, longitude),
               formatted_address = COALESCE($4, formatted_address),
               place_id = COALESCE($5, place_id),
               address_line1 = COALESCE($6, address_line1),
               district = COALESCE($7, district),
               state = COALESCE($8, state),
               postal_code = COALESCE($9, postal_code),
               village_town = COALESCE($10, village_town),
               location_updated_at = NOW(),
               updated_at = NOW()
             WHERE organization_id = $1;`, [
                    dairyId,
                    latitude !== undefined ? Number(latitude) : null,
                    longitude !== undefined ? Number(longitude) : null,
                    formattedAddress || null,
                    placeId || null,
                    addressLine1 || null,
                    district || null,
                    state || null,
                    pincode || null,
                    villageLocality || null,
                ]);
            });
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy location update');
        }
        if (!foundOrg) {
            res.status(404).json({ success: false, error: `Dairy with ID "${dairyId}" not found.` });
            return;
        }
        // Propagate location update to active tenant operational DB center record
        try {
            const mapping = await tenantDbManager.resolveTenantMapping(dairyId);
            if (mapping && mapping.provisioningStatus === 'ACTIVE') {
                const tenantDb = await tenantDbManager.getStrictTenantDb(dairyId);
                await tenantDb.query(`UPDATE dairy_centers
             SET 
               latitude = COALESCE($2, latitude),
               longitude = COALESCE($3, longitude),
               formatted_address = COALESCE($4, formatted_address),
               place_id = COALESCE($5, place_id),
               address_line1 = COALESCE($6, address_line1),
               district = COALESCE($7, district),
               state = COALESCE($8, state),
               postal_code = COALESCE($9, postal_code),
               village_town = COALESCE($10, village_town),
               location_updated_at = NOW(),
               updated_at = NOW()
             WHERE organization_id = $1;`, [
                    dairyId,
                    latitude !== undefined ? Number(latitude) : null,
                    longitude !== undefined ? Number(longitude) : null,
                    formattedAddress || null,
                    placeId || null,
                    addressLine1 || null,
                    district || null,
                    state || null,
                    pincode || null,
                    villageLocality || null,
                ]);
            }
        }
        catch (syncErr) {
            logger.warn({ dairyId, error: syncErr?.message }, 'Tenant center location propagation skipped');
        }
        superAdminRealtimePublisher.broadcast({
            eventType: 'DAIRY_UPDATED',
            entityId: dairyId,
            payload: { dairyId },
        });
        res.json({
            success: true,
            message: 'Dairy location updated successfully across platform directory and collection centers.',
            dairyId,
            location: {
                latitude: latitude !== undefined ? Number(latitude) : undefined,
                longitude: longitude !== undefined ? Number(longitude) : undefined,
                formattedAddress,
                placeId,
                addressLine1,
                district,
                state,
                pincode,
                villageLocality,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 5a. Suspend Dairy Tenant (Super Admin Only)
router.post('/:id/suspend', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        if (tenantDbManager.isPlatformFederationDairy(dairyId)) {
            res.status(403).json({
                success: false,
                code: 'PLATFORM_ORG_FORBIDDEN',
                error: 'The Platform Federation organization cannot be suspended.',
            });
            return;
        }
        const rawReason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
        if (rawReason.length < 10) {
            res.status(400).json({
                success: false,
                code: 'SUSPENSION_REASON_REQUIRED',
                error: 'A suspension reason of at least 10 characters is required.',
            });
            return;
        }
        const reason = rawReason;
        logger.info({ dairyId, reason, actorId: req.user.userId }, 'Suspending dairy tenant');
        let updated;
        try {
            const updRes = await db.query(`UPDATE organizations
         SET status = 'SUSPENDED', updated_at = NOW()
         WHERE id = $1
         RETURNING id, status;`, [dairyId]);
            updated = updRes.rows[0] || null;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy suspension');
        }
        if (!updated) {
            res.status(404).json({ success: false, error: `Dairy with ID "${dairyId}" not found.` });
            return;
        }
        try {
            await superAdminRepo.logAudit({
                actorId: req.user.userId,
                actorRole: req.user.role,
                actorName: req.user.fullName || 'Super Administrator',
                action: 'DAIRY_SUSPENDED',
                entityType: 'ORGANIZATION',
                entityId: dairyId,
                details: { reason: reason || 'Suspended by Super Admin' },
                ipAddress: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
            });
        }
        catch { }
        superAdminRealtimePublisher.broadcast({
            eventType: 'DAIRY_SUSPENDED',
            entityId: dairyId,
            payload: { id: dairyId, dairyId, status: 'suspended' },
        });
        res.json({
            success: true,
            message: 'Dairy tenant suspended successfully.',
            data: { id: dairyId, status: 'suspended', reason },
        });
    }
    catch (err) {
        next(err);
    }
});
// 5b. Reactivate Dairy Tenant (Super Admin Only)
router.post('/:id/reactivate', authenticate, authorizeRoles('SUPER_ADMIN'), async (req, res, next) => {
    try {
        const id = req.params.id;
        const dairyId = (Array.isArray(id) ? id[0] : id) || '';
        if (tenantDbManager.isPlatformFederationDairy(dairyId)) {
            res.status(403).json({
                success: false,
                code: 'PLATFORM_ORG_FORBIDDEN',
                error: 'The Platform Federation organization cannot be modified via tenant reactivation.',
            });
            return;
        }
        const { reason } = req.body || {};
        logger.info({ dairyId, reason, actorId: req.user.userId }, 'Reactivating dairy tenant');
        let updated;
        try {
            const updRes = await db.query(`UPDATE organizations
         SET status = 'ACTIVE', updated_at = NOW()
         WHERE id = $1
         RETURNING id, status;`, [dairyId]);
            updated = updRes.rows[0] || null;
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'dairy reactivation');
        }
        if (!updated) {
            res.status(404).json({ success: false, error: `Dairy with ID "${dairyId}" not found.` });
            return;
        }
        try {
            await superAdminRepo.logAudit({
                actorId: req.user.userId,
                actorRole: req.user.role,
                actorName: req.user.fullName || 'Super Administrator',
                action: 'DAIRY_REACTIVATED',
                entityType: 'ORGANIZATION',
                entityId: dairyId,
                details: { reason: reason || 'Reactivated by Super Admin' },
                ipAddress: req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1',
            });
        }
        catch { }
        superAdminRealtimePublisher.broadcast({
            eventType: 'DAIRY_REACTIVATED',
            entityId: dairyId,
            payload: { id: dairyId, dairyId, status: 'active' },
        });
        res.json({
            success: true,
            message: 'Dairy tenant reactivated successfully.',
            data: { id: dairyId, status: 'active', reason },
        });
    }
    catch (err) {
        next(err);
    }
});
/**
 * Administrative Cleanup Endpoint: Purge All Records by Mobile Number
 * Test-only utility (permanently disabled outside NODE_ENV=test).
 */
const purgeAdminByPhoneHandler = async (req, res, next) => {
    try {
        if (process.env.NODE_ENV !== 'test') {
            res.status(403).json({
                success: false,
                error: 'Forbidden: Administrative purge endpoint is permanently disabled in production',
            });
            return;
        }
        const rawParam = req.params.phone;
        const rawPhone = (Array.isArray(rawParam) ? rawParam[0] : rawParam) || '';
        const cleanDigits = rawPhone.replace(/\D/g, '').slice(-10);
        if (cleanDigits.length !== 10) {
            res.status(400).json({ success: false, error: 'A valid 10-digit mobile number is required.' });
            return;
        }
        doveOtpService.unregisterAuthorizedAdminPhone(cleanDigits);
        let adminCount = 0;
        let dairyCount = 0;
        let invitationCount = 0;
        try {
            await db.withTransaction(async (client) => {
                const userRes = await client.query(`SELECT id, organization_id FROM users 
           WHERE normalized_mobile_number LIKE $1 
              OR mobile_number LIKE $1 
              OR phone_number LIKE $1
              OR username LIKE $2;`, [`%${cleanDigits}`, `%${cleanDigits}%`]);
                const dbUserIds = userRes.rows.map((r) => r.id);
                const dbOrgIds = userRes.rows.map((r) => r.organization_id).filter(Boolean);
                adminCount = dbUserIds.length;
                dairyCount = dbOrgIds.length;
                if (dbUserIds.length || dbOrgIds.length) {
                    const invDel = await client.query(`DELETE FROM dairy_admin_invitations 
             WHERE admin_id = ANY($1::uuid[]) 
                OR dairy_id = ANY($2::uuid[])
             RETURNING id;`, [
                        dbUserIds.length ? dbUserIds : ['00000000-0000-0000-0000-000000000000'],
                        dbOrgIds.length ? dbOrgIds : ['00000000-0000-0000-0000-000000000000'],
                    ]);
                    invitationCount = invDel.rows.length;
                }
                if (dbUserIds.length) {
                    await client.query(`DELETE FROM user_center_assignments WHERE user_id = ANY($1::uuid[]);`, [dbUserIds]).catch(() => { });
                    await client.query(`DELETE FROM users WHERE id = ANY($1::uuid[]);`, [dbUserIds]);
                }
                if (dbOrgIds.length) {
                    await client.query(`DELETE FROM dairy_centers WHERE organization_id = ANY($1::uuid[]);`, [dbOrgIds]).catch(() => { });
                    await client.query(`DELETE FROM organizations WHERE id = ANY($1::uuid[]);`, [dbOrgIds]).catch(() => { });
                }
            });
        }
        catch (err) {
            throw wrapDbUnavailableError(err, 'test phone purge');
        }
        res.json({
            success: true,
            message: `All records associated with phone number +91 ${cleanDigits} have been permanently removed.`,
            purged: {
                mobile: cleanDigits,
                adminCount,
                dairyCount,
                invitationCount,
            },
        });
    }
    catch (err) {
        next(err);
    }
};
const guardPurgeEndpoint = (req, res, next) => {
    if (process.env.NODE_ENV !== 'test') {
        res.status(403).json({
            success: false,
            error: 'Forbidden: Administrative purge endpoint is permanently disabled in production',
        });
        return;
    }
    authenticate(req, res, (authErr) => {
        if (authErr)
            return next(authErr);
        try {
            authorizeRoles('SUPER_ADMIN')(req, res, next);
        }
        catch (roleErr) {
            next(roleErr);
        }
    });
};
router.delete('/admin/by-phone/:phone', guardPurgeEndpoint, purgeAdminByPhoneHandler);
router.delete('/purge/phone/:phone', guardPurgeEndpoint, purgeAdminByPhoneHandler);
/**
 * Permanent Dairy Deletion & Deprovisioning (Super Admin Only)
 */
const deprovisionDairyHandler = async (req, res, next) => {
    try {
        const rawId = req.params.dairyId || req.params.id;
        const dairyId = (Array.isArray(rawId) ? rawId[0] : rawId) || '';
        if (!dairyId) {
            res.status(400).json({ success: false, error: 'dairyId is required.' });
            return;
        }
        if (tenantDbManager.isPlatformFederationDairy(dairyId)) {
            res.status(403).json({
                success: false,
                code: 'PLATFORM_ORG_FORBIDDEN',
                error: 'Forbidden: The Platform Federation organization and central database cannot be deprovisioned.',
            });
            return;
        }
        const isSuperAdmin = req.user?.role === 'SUPER_ADMIN';
        if (!isSuperAdmin) {
            res.status(403).json({
                success: false,
                error: 'Forbidden: Only Super Administrators can deprovision a Dairy and its physical database.',
            });
            return;
        }
        const { confirmDairyCode } = req.body || {};
        const controlDb = tenantDbManager.getControlPlaneDb();
        const orgRes = await controlDb.query('SELECT id, name, code FROM organizations WHERE id = $1 LIMIT 1;', [dairyId]);
        if (orgRes.rows.length === 0) {
            res.status(404).json({ success: false, error: `Dairy ${dairyId} not found.` });
            return;
        }
        const org = orgRes.rows[0];
        if (typeof confirmDairyCode !== 'string' ||
            confirmDairyCode.trim().length === 0) {
            res.status(400).json({
                success: false,
                code: 'CONFIRMATION_CODE_REQUIRED',
                error: `confirmDairyCode matching '${org.code}' is required to permanently deprovision this Dairy.`,
            });
            return;
        }
        if (confirmDairyCode.trim().toUpperCase() !== org.code.trim().toUpperCase()) {
            res.status(400).json({
                success: false,
                code: 'CONFIRMATION_CODE_MISMATCH',
                error: `Confirmation code '${confirmDairyCode}' does not match Dairy code '${org.code}'. Permanent deletion rejected.`,
            });
            return;
        }
        const result = await tenantDbManager.deprovisionTenantDatabase(dairyId, { force: true });
        await superAdminRepo
            .logAudit({
            actorId: req.user?.userId || '00000000-0000-0000-0000-000000000000',
            actorRole: req.user?.role || 'SUPER_ADMIN',
            actorName: req.user?.fullName || 'Super Admin',
            action: 'DAIRY_DEPROVISIONED',
            entityType: 'ORGANIZATION',
            entityId: dairyId,
            details: {
                dairyCode: org.code,
                dairyName: org.name,
                reason: typeof req.body?.reason === 'string' ? req.body.reason.trim() : undefined,
                droppedDbNames: result.droppedDbNames,
                deletedRecords: result.deletedRecords,
                removedFiles: result.removedFiles,
            },
            ipAddress: req.ip,
            status: 'SUCCESS',
        })
            .catch((auditErr) => {
            logger.warn({ dairyId, error: auditErr?.message }, 'Failed to write DAIRY_DEPROVISIONED audit log');
        });
        superAdminRealtimePublisher.broadcast({
            eventType: 'DAIRY_DEPROVISIONED',
            entityId: dairyId,
            payload: { dairyId },
        });
        res.json({
            success: true,
            message: `Dairy '${org.name}' (${org.code}), its physical database, uploaded files, and central profile records were permanently deprovisioned.`,
            data: result,
        });
    }
    catch (err) {
        next(err);
    }
};
router.delete('/:id/deprovision', authenticate, authorizeRoles('SUPER_ADMIN'), deprovisionDairyHandler);
router.delete('/:id', authenticate, authorizeRoles('SUPER_ADMIN'), deprovisionDairyHandler);
// Tenant Database Management & Dynamic Catalog Explorer (Super Admin / Platform Operator only)
router.use('/:dairyId/database', authenticate, authorizeRoles('SUPER_ADMIN', 'PLATFORM_OPERATOR'), tenantDatabaseRoutes);
export const dairiesRoutes = router;
//# sourceMappingURL=dairies.routes.js.map