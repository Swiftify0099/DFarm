import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { PhoneNumber } from '../../domain/value-objects/index.js';
import { logger } from '../../shared/logger/index.js';
import { permissionService } from '../../application/services/PermissionService.js';
import { formatDateInTimeZone, normalizeRoleKey } from '@dfarm/shared-types';
import { StaffPermissionGrantSchema } from '@dfarm/shared-validation';
import { resolveDairyTimezone } from '../../application/services/DairyTimeService.js';
import { DoveOtpService, doveOtpService, PLATFORM_ADMIN_ROLES } from '../../infrastructure/otp/DoveOtpService.js';
import { personalDeviceService } from '../../application/services/PersonalDeviceService.js';
import { unifiedAccountResolutionService, verifyDeviceInstallationPayload, } from '../../application/services/UnifiedAccountResolutionService.js';
const STAFF_INVITATION_ALLOWED_ROLES = [
    'COLLECTION_OPERATOR',
    'SUPERVISOR',
    'ACCOUNTANT',
    'CENTER_MANAGER',
    'REGISTRATION_OFFICER',
    'INVENTORY_MANAGER',
    'DAIRY_ADMIN',
];
function hashInvitationToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}
function maskMobileNumber(phone) {
    const digits = String(phone || '').replace(/\D/g, '').slice(-10);
    if (digits.length < 4)
        return '******';
    return `******${digits.slice(-4)}`;
}
async function findStaffInvitationByToken(rawToken) {
    const tokenHash = hashInvitationToken(rawToken);
    const res = await db.query(`SELECT si.*, o.name AS org_name, o.code AS org_code, o.status AS org_status,
            dc.name AS center_name, dc.code AS center_code
     FROM staff_invitations si
     JOIN organizations o ON o.id = si.organization_id
     LEFT JOIN dairy_centers dc ON dc.id = si.center_id
     WHERE si.token_hash = $1
     LIMIT 1;`, [tokenHash]);
    return res.rows[0] || null;
}
function getStaffInvitationFailure(inv) {
    const status = String(inv.status || '').toUpperCase();
    if (status === 'CONSUMED') {
        return { statusCode: 400, code: 'INVITATION_ALREADY_USED', error: 'This staff invitation has already been activated.' };
    }
    if (status === 'REVOKED') {
        return { statusCode: 400, code: 'INVITATION_REVOKED', error: 'This staff invitation was revoked by an administrator.' };
    }
    if (status === 'EXPIRED' || (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now())) {
        return { statusCode: 400, code: 'INVITATION_EXPIRED', error: 'This staff invitation has expired. Ask your Dairy Admin to issue a new invite.' };
    }
    if (String(inv.org_status || '').toUpperCase() !== 'ACTIVE') {
        return { statusCode: 403, code: 'ORG_SUSPENDED', error: 'This dairy organization is currently inactive or suspended.' };
    }
    return null;
}
const router = Router();
function resolveScopedOrganizationId(req, res) {
    const requestedOrg = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.query['organizationId'] ||
        req.query['dairyId'] ||
        req.body?.organizationId;
    if (requestedOrg &&
        req.user?.organizationId &&
        requestedOrg !== req.user.organizationId &&
        req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({ success: false, error: 'Cross-dairy staff access blocked.' });
        return null;
    }
    const organizationId = req.user?.role === 'SUPER_ADMIN'
        ? requestedOrg || req.user?.organizationId
        : req.user?.organizationId;
    if (!organizationId) {
        res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
        return null;
    }
    return organizationId;
}
// ============================================================================
// 0. Permission Catalog & Audit Trail Endpoints
// ============================================================================
router.get('/permissions/catalog', authenticate, authorizePermission('dairy:read_staff', 'dairy:manage_staff', 'MANAGE_RATE_CHART_PERMISSIONS', 'VIEW_RATE_CHARTS'), (_req, res) => {
    res.json({
        success: true,
        data: permissionService.getCatalog(),
    });
});
router.get('/permissions/audit', authenticate, authorizePermission('dairy:read_staff', 'dairy:manage_staff', 'MANAGE_RATE_CHART_PERMISSIONS', 'audit:read'), async (req, res, next) => {
    try {
        const organizationId = resolveScopedOrganizationId(req, res);
        if (!organizationId)
            return;
        const targetUserId = typeof req.query['userId'] === 'string' ? req.query['userId'].trim() : undefined;
        const logs = await permissionService.getPermissionAuditTrail(organizationId, targetUserId);
        res.json({ success: true, count: logs.length, data: logs });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 1. GET /api/v1/staff - List all staff members for dairy with effective permissions
// ============================================================================
router.get('/', authenticate, authorizePermission('dairy:read_staff', 'dairy:manage_staff', 'MANAGE_RATE_CHART_PERMISSIONS', 'sessions:open', 'collections:view_all'), async (req, res, next) => {
    try {
        const organizationId = resolveScopedOrganizationId(req, res);
        if (!organizationId)
            return;
        const tz = await resolveDairyTimezone(organizationId);
        const buildStaffQuery = (hasCounterName, hasLastLoginAt) => `
        SELECT 
          u.id, 
          u.full_name, 
          COALESCE(u.phone_number, u.mobile_number, u.normalized_mobile_number) AS phone_number, 
          COALESCE(u.user_role, u.role) AS effective_role,
          u.role,
          u.user_role,
          u.status, 
          ${hasCounterName ? 'u.counter_name' : 'NULL AS counter_name'},
          u.created_at, 
          ${hasLastLoginAt ? 'u.last_login_at' : 'NULL::timestamptz AS last_login_at'},
          uca.center_id,
          dc.name AS center_name,
          dc.code AS center_code
        FROM users u
        LEFT JOIN user_center_assignments uca ON uca.user_id = u.id AND uca.is_primary = TRUE
        LEFT JOIN dairy_centers dc ON dc.id = uca.center_id
        WHERE u.organization_id = $1
          AND COALESCE(u.user_role, u.role) NOT IN ('FARMER_CUSTOMER', 'GUEST_FARMER', 'SUPER_ADMIN', 'PLATFORM_OPERATOR')
        ORDER BY u.full_name ASC;
      `;
        let includeCounterName = true;
        let includeLastLoginAt = true;
        let result;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                result = await db.query(buildStaffQuery(includeCounterName, includeLastLoginAt), [organizationId]);
                break;
            }
            catch (err) {
                const msg = String(err?.message || '');
                const isMissingCounter = includeCounterName && /counter_name/i.test(msg);
                const isMissingLastLogin = includeLastLoginAt && /last_login_at/i.test(msg);
                if ((err?.code === '42703' || isMissingCounter || isMissingLastLogin) && (isMissingCounter || isMissingLastLogin || attempt === 0)) {
                    if (isMissingCounter)
                        includeCounterName = false;
                    if (isMissingLastLogin)
                        includeLastLoginAt = false;
                    if (!isMissingCounter && !isMissingLastLogin) {
                        includeCounterName = false;
                        includeLastLoginAt = false;
                    }
                    continue;
                }
                throw err;
            }
        }
        if (!result) {
            result = await db.query(buildStaffQuery(false, false), [organizationId]);
        }
        const staff = await Promise.all(result.rows.map(async (u) => {
            const effRole = normalizeRoleKey(u.effective_role || u.role);
            const permSummary = await permissionService.getUserEffectivePermissions({
                userId: u.id,
                organizationId,
                role: effRole,
            });
            return {
                id: u.id,
                dairyId: organizationId,
                fullName: u.full_name,
                mobileNumber: String(u.phone_number || '').replace(/^\+91/, ''),
                role: effRole,
                isPrimaryAdmin: effRole === 'PRIMARY_DAIRY_ADMIN' || effRole === 'DAIRY_OWNER',
                permissions: permSummary.effectivePermissions,
                roleDefaultPermissions: permSummary.roleDefaults,
                permissionOverrides: permSummary.overrides,
                isActive: u.status === 'ACTIVE',
                status: u.status,
                centerId: u.center_id || null,
                centerName: u.center_name || 'All Centers',
                centerCode: u.center_code || 'ALL',
                counterName: u.counter_name || null,
                joinedAt: u.created_at ? formatDateInTimeZone(u.created_at, tz) : formatDateInTimeZone(new Date(), tz),
                createdAt: u.created_at ? new Date(u.created_at).toISOString() : new Date().toISOString(),
                lastLoginAt: u.last_login_at ? new Date(u.last_login_at).toISOString() : undefined,
            };
        }));
        res.json({ success: true, count: staff.length, data: staff });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 2. GET /api/v1/staff/centers - List active centers for staff assignment
// ============================================================================
router.get('/centers', authenticate, authorizePermission('dairy:read_staff', 'dairy:manage_staff', 'sessions:open', 'collections:view_all'), async (req, res, next) => {
    try {
        const organizationId = resolveScopedOrganizationId(req, res);
        if (!organizationId)
            return;
        const result = await db.query(`SELECT id, code, name, village_town, district, status 
         FROM dairy_centers 
         WHERE organization_id = $1 AND status = 'ACTIVE'
         ORDER BY name ASC;`, [organizationId]);
        res.json({ success: true, count: result.rows.length, data: result.rows });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 2b. Staff Permission Management Endpoints
// ============================================================================
router.get('/:id/permissions', authenticate, authorizePermission('dairy:read_staff', 'dairy:manage_staff', 'MANAGE_RATE_CHART_PERMISSIONS'), async (req, res, next) => {
    try {
        const organizationId = resolveScopedOrganizationId(req, res);
        if (!organizationId)
            return;
        const targetUserId = String(req.params.id || '').trim();
        const userRes = await db.query(`SELECT id, full_name, organization_id, COALESCE(user_role, role) AS effective_role
         FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [targetUserId, organizationId]);
        if (userRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Staff member not found in this Dairy.' });
            return;
        }
        const target = userRes.rows[0];
        const permSummary = await permissionService.getUserEffectivePermissions({
            userId: target.id,
            organizationId,
            role: target.effective_role,
        });
        res.json({
            success: true,
            data: {
                userId: target.id,
                fullName: target.full_name,
                role: normalizeRoleKey(target.effective_role),
                roleDefaults: permSummary.roleDefaults,
                overrides: permSummary.overrides,
                effectivePermissions: permSummary.effectivePermissions,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/permissions', authenticate, authorizePermission('MANAGE_RATE_CHART_PERMISSIONS', 'dairy:manage_staff'), async (req, res, next) => {
    try {
        const caller = req.user;
        if (!caller) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }
        const organizationId = resolveScopedOrganizationId(req, res);
        if (!organizationId)
            return;
        const parsed = StaffPermissionGrantSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({
                success: false,
                error: parsed.error.errors.map((e) => e.message).join('; '),
            });
            return;
        }
        const targetUserId = String(req.params.id || '').trim();
        if (!targetUserId) {
            res.status(400).json({ success: false, error: 'Target staff user ID is required.' });
            return;
        }
        const updated = await permissionService.grantOrRevokePermission({
            organizationId,
            targetUserId,
            actorUserId: caller.userId,
            actorRole: caller.role,
            permissionKey: parsed.data.permissionKey,
            grantType: parsed.data.grantType,
            reason: parsed.data.reason,
            expiresAt: parsed.data.expiresAt || null,
        });
        res.json({
            success: true,
            message: `Permission '${parsed.data.permissionKey}' ${parsed.data.grantType === 'GRANT' ? 'granted' : 'revoked'} successfully.`,
            data: updated,
        });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 3. POST /api/v1/staff - Onboard/Register a new staff member
// ============================================================================
router.post('/', authenticate, authorizePermission('dairy:manage_staff', 'MANAGE_STAFF'), async (req, res, next) => {
    try {
        const caller = req.user;
        if (!caller) {
            res.status(401).json({ success: false, error: 'Unauthorized: missing authentication context' });
            return;
        }
        const { fullName, mobileNumber, role, centerId, counterName, email } = req.body;
        if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
            res.status(400).json({ success: false, error: 'Full name is required (at least 2 characters).' });
            return;
        }
        if (!mobileNumber || typeof mobileNumber !== 'string') {
            res.status(400).json({ success: false, error: 'Mobile number is required.' });
            return;
        }
        let phone;
        try {
            phone = new PhoneNumber(mobileNumber);
        }
        catch {
            res.status(400).json({ success: false, error: 'Invalid 10-digit Indian mobile number.' });
            return;
        }
        const clean10 = phone.e164.replace(/\D/g, '').slice(-10);
        // Normalize SHIFT_SUPERVISOR alias to DB-valid SUPERVISOR (chk_user_role)
        const normalizedInputRole = normalizeRoleKey(role || 'COLLECTION_OPERATOR');
        const allowedTargetRoles = [
            'COLLECTION_OPERATOR',
            'SUPERVISOR',
            'ACCOUNTANT',
            'CENTER_MANAGER',
            'REGISTRATION_OFFICER',
            'INVENTORY_MANAGER',
            'DAIRY_ADMIN',
        ];
        if (!allowedTargetRoles.includes(normalizedInputRole)) {
            res.status(400).json({
                success: false,
                error: `Invalid role '${normalizedInputRole}'. Allowed staff roles: ${allowedTargetRoles.join(', ')}`,
            });
            return;
        }
        const targetOrgId = resolveScopedOrganizationId(req, res);
        if (!targetOrgId)
            return;
        let assignedCenterId = centerId;
        let assignedCenterName = 'Main Collection Center';
        let assignedCenterCode = 'C-01';
        let assignedCenterRow = null;
        if (assignedCenterId) {
            const centerCheck = await db.query(`SELECT id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
           FROM dairy_centers WHERE id = $1 AND organization_id = $2;`, [assignedCenterId, targetOrgId]);
            if (centerCheck.rows.length === 0) {
                res.status(400).json({ success: false, error: `Center '${assignedCenterId}' does not belong to this Dairy.` });
                return;
            }
            assignedCenterRow = centerCheck.rows[0];
            assignedCenterName = assignedCenterRow.name;
            assignedCenterCode = assignedCenterRow.code;
        }
        else {
            const defaultCenter = await db.query(`SELECT id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
           FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1;`, [targetOrgId]);
            if (defaultCenter.rows.length > 0) {
                assignedCenterRow = defaultCenter.rows[0];
                assignedCenterId = assignedCenterRow.id;
                assignedCenterName = assignedCenterRow.name;
                assignedCenterCode = assignedCenterRow.code;
            }
        }
        // Strictly prevent cross-tenant account hijack: check if phone belongs to another org or platform admin
        const existingUser = await db.query(`SELECT id, organization_id, COALESCE(user_role, role) AS effective_role, status
         FROM users 
         WHERE phone_number = $1 OR mobile_number = $1 OR normalized_mobile_number = $1
            OR phone_number LIKE $2 OR mobile_number LIKE $2
         LIMIT 1;`, [phone.e164, `%${clean10}`]);
        let newUserId;
        const cleanCounter = typeof counterName === 'string' && counterName.trim() ? counterName.trim() : null;
        if (existingUser.rows.length > 0) {
            const ex = existingUser.rows[0];
            const exOrg = ex.organization_id ? String(ex.organization_id).toLowerCase() : null;
            if (exOrg && exOrg !== targetOrgId.toLowerCase()) {
                res.status(409).json({
                    success: false,
                    error: `Mobile number ${clean10} is already registered with another Dairy or platform account. Cross-tenant reassignment is prohibited.`,
                });
                return;
            }
            const exRole = normalizeRoleKey(ex.effective_role);
            if (exRole === 'SUPER_ADMIN' || exRole === 'PLATFORM_OPERATOR' || exRole === 'PRIMARY_DAIRY_ADMIN' || exRole === 'DAIRY_OWNER') {
                res.status(409).json({
                    success: false,
                    error: `Cannot overwrite privileged role (${exRole}) via staff onboarding.`,
                });
                return;
            }
            if (ex.status === 'ACTIVE' && exRole === normalizedInputRole) {
                res.status(409).json({
                    success: false,
                    error: `An active staff member with mobile number ${clean10} is already registered in this Dairy.`,
                });
                return;
            }
            newUserId = ex.id;
            await db.query(`UPDATE users 
           SET organization_id = $1, full_name = $2, role = $3, user_role = $3, status = 'ACTIVE', counter_name = COALESCE($4, counter_name), updated_at = NOW()
           WHERE id = $5;`, [targetOrgId, fullName.trim(), normalizedInputRole, cleanCounter, newUserId]).catch(async () => db.query(`UPDATE users SET organization_id = $1, full_name = $2, role = $3, user_role = $3, status = 'ACTIVE', updated_at = NOW() WHERE id = $4;`, [targetOrgId, fullName.trim(), normalizedInputRole, newUserId]));
        }
        else {
            newUserId = crypto.randomUUID();
            const username = `op_${clean10}`;
            const staffEmail = email?.trim() || `${username}@dfarm.local`;
            await db.query(`INSERT INTO users (
             id, organization_id, username, full_name, email,
             phone_number, mobile_number, normalized_mobile_number,
             role, user_role, status, counter_name, activated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'ACTIVE', $10, NOW());`, [
                newUserId,
                targetOrgId,
                username,
                fullName.trim(),
                staffEmail,
                phone.e164,
                clean10,
                phone.e164,
                normalizedInputRole,
                cleanCounter,
            ]).catch(async () => db.query(`INSERT INTO users (
               id, organization_id, username, full_name, email,
               phone_number, mobile_number, normalized_mobile_number,
               role, user_role, status, activated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'ACTIVE', NOW());`, [
                newUserId,
                targetOrgId,
                username,
                fullName.trim(),
                staffEmail,
                phone.e164,
                clean10,
                phone.e164,
                normalizedInputRole,
            ]));
        }
        if (assignedCenterId) {
            await db.query(`INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = TRUE;`, [crypto.randomUUID(), newUserId, assignedCenterId]);
        }
        try {
            const tenantClient = await tenantDbManager.getStrictTenantDb(targetOrgId);
            if (tenantClient) {
                await tenantClient.query(`INSERT INTO users (id, organization_id, username, full_name, email, phone_number, mobile_number, normalized_mobile_number, role, user_role, status, activated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'ACTIVE', NOW())
             ON CONFLICT (id) DO UPDATE SET
               full_name = EXCLUDED.full_name,
               role = EXCLUDED.role,
               user_role = EXCLUDED.user_role,
               status = EXCLUDED.status;`, [
                    newUserId,
                    targetOrgId,
                    `op_${clean10}`,
                    fullName.trim(),
                    email?.trim() || `op_${clean10}@dfarm.local`,
                    phone.e164,
                    clean10,
                    phone.e164,
                    normalizedInputRole,
                ]);
                if (assignedCenterId) {
                    if (assignedCenterRow) {
                        await tenantClient.query(`INSERT INTO dairy_centers (
                   id, organization_id, code, name, address_line1, village_town, district, state, postal_code, contact_phone, status
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 ON CONFLICT (id) DO NOTHING;`, [
                            assignedCenterRow.id,
                            targetOrgId,
                            assignedCenterRow.code || 'C-01',
                            assignedCenterRow.name || 'Main Collection Center',
                            assignedCenterRow.address_line1 || 'Main Road',
                            assignedCenterRow.village_town || 'Town',
                            assignedCenterRow.district || 'District',
                            assignedCenterRow.state || 'Maharashtra',
                            assignedCenterRow.postal_code || '000000',
                            assignedCenterRow.contact_phone || '+910000000000',
                            assignedCenterRow.status || 'ACTIVE',
                        ]);
                    }
                    await tenantClient.query(`INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
               VALUES ($1, $2, $3, TRUE)
               ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = TRUE;`, [crypto.randomUUID(), newUserId, assignedCenterId]);
                }
            }
        }
        catch (tErr) {
            logger.warn({ error: tErr.message, orgId: targetOrgId }, 'Tenant DB sync skipped or pending provisioning');
        }
        const permSummary = await permissionService.getUserEffectivePermissions({
            userId: newUserId,
            organizationId: targetOrgId,
            role: normalizedInputRole,
        });
        res.status(201).json({
            success: true,
            message: `Staff member ${fullName.trim()} successfully onboarded as ${normalizedInputRole.replace(/_/g, ' ')}.`,
            data: {
                id: newUserId,
                dairyId: targetOrgId,
                fullName: fullName.trim(),
                mobileNumber: clean10,
                role: normalizedInputRole,
                isPrimaryAdmin: false,
                permissions: permSummary.effectivePermissions,
                roleDefaultPermissions: permSummary.roleDefaults,
                permissionOverrides: permSummary.overrides,
                isActive: true,
                status: 'ACTIVE',
                centerId: assignedCenterId,
                centerName: assignedCenterName,
                centerCode: assignedCenterCode,
                counterName: cleanCounter || 'Counter 1',
                createdAt: new Date().toISOString(),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 3B. Authorized Staff Invitations & OTP Activation
// ============================================================================
router.post('/invitations', authenticate, authorizePermission('dairy:manage_staff', 'MANAGE_STAFF'), async (req, res, next) => {
    try {
        const targetOrgId = resolveScopedOrganizationId(req, res);
        if (!targetOrgId)
            return;
        const { fullName, mobileNumber, role, centerId, counterName, email, expiresInHours } = req.body || {};
        if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
            res.status(400).json({ success: false, code: 'INVALID_FULL_NAME', error: 'Full name is required (min 2 characters).' });
            return;
        }
        if (!mobileNumber || typeof mobileNumber !== 'string') {
            res.status(400).json({ success: false, code: 'INVALID_PHONE', error: 'Mobile number is required.' });
            return;
        }
        let phone;
        try {
            phone = new PhoneNumber(mobileNumber);
        }
        catch {
            res.status(400).json({ success: false, code: 'INVALID_PHONE', error: 'Valid 10-digit Indian mobile number is required.' });
            return;
        }
        const normalizedRole = normalizeRoleKey(role || 'COLLECTION_OPERATOR');
        if (!STAFF_INVITATION_ALLOWED_ROLES.includes(normalizedRole) || PLATFORM_ADMIN_ROLES.has(normalizedRole)) {
            res.status(400).json({
                success: false,
                code: 'INVALID_STAFF_ROLE',
                error: `Role '${normalizedRole}' is not permitted for staff invitations.`,
            });
            return;
        }
        const orgRes = await db.query(`SELECT id, name, code, status FROM organizations WHERE id = $1 LIMIT 1;`, [targetOrgId]);
        if (orgRes.rows.length === 0 || String(orgRes.rows[0].status || '').toUpperCase() !== 'ACTIVE') {
            res.status(403).json({ success: false, code: 'ORG_SUSPENDED', error: 'Dairy cooperative is inactive or not found.' });
            return;
        }
        let resolvedCenterId = centerId ? String(centerId).trim() : null;
        let resolvedCenterName = null;
        if (resolvedCenterId) {
            const cRes = await db.query(`SELECT id, name FROM dairy_centers WHERE id = $1 AND organization_id = $2 AND status = 'ACTIVE' LIMIT 1;`, [resolvedCenterId, targetOrgId]);
            if (cRes.rows.length === 0) {
                res.status(400).json({ success: false, code: 'INVALID_CENTER', error: 'Selected collection center does not belong to this Dairy.' });
                return;
            }
            resolvedCenterName = String(cRes.rows[0].name);
        }
        else {
            const defaultCenterRes = await db.query(`SELECT id, name FROM dairy_centers WHERE organization_id = $1 AND status = 'ACTIVE' LIMIT 1;`, [targetOrgId]);
            if (defaultCenterRes.rows.length > 0) {
                resolvedCenterId = String(defaultCenterRes.rows[0].id);
                resolvedCenterName = String(defaultCenterRes.rows[0].name);
            }
        }
        const rawToken = crypto.randomBytes(24).toString('base64url');
        const tokenHash = hashInvitationToken(rawToken);
        const ttlHours = Number.isFinite(Number(expiresInHours))
            ? Math.min(168, Math.max(1, Number(expiresInHours)))
            : 48;
        const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
        const invitationId = crypto.randomUUID();
        // Revoke older unused pending invitations for the same org + phone
        await db.query(`UPDATE staff_invitations
         SET status = 'REVOKED', revoked_at = NOW(), revoked_reason = 'Superseded by new staff invitation', updated_at = NOW()
         WHERE organization_id = $1 AND normalized_mobile_number = $2 AND status = 'PENDING';`, [targetOrgId, phone.e164]);
        await db.query(`INSERT INTO staff_invitations (
           id, organization_id, center_id, invited_by_user_id,
           full_name, normalized_mobile_number, role, counter_name, email,
           token_hash, status, expires_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING', $11::timestamptz);`, [
            invitationId,
            targetOrgId,
            resolvedCenterId,
            req.user?.userId || null,
            fullName.trim(),
            phone.e164,
            normalizedRole,
            typeof counterName === 'string' && counterName.trim() ? counterName.trim() : null,
            typeof email === 'string' && email.trim() ? email.trim() : null,
            tokenHash,
            expiresAt,
        ]);
        res.status(201).json({
            success: true,
            message: 'Staff invitation created successfully.',
            data: {
                invitationId,
                organizationId: targetOrgId,
                dairyName: String(orgRes.rows[0].name),
                dairyCode: String(orgRes.rows[0].code || ''),
                centerId: resolvedCenterId,
                centerName: resolvedCenterName,
                fullName: fullName.trim(),
                maskedMobile: maskMobileNumber(phone.e164),
                role: normalizedRole,
                expiresAt,
                activationToken: rawToken,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/invitations/validate', async (req, res, next) => {
    try {
        const rawToken = String(req.query['token'] || '').trim();
        if (!rawToken) {
            res.status(400).json({ success: false, code: 'MISSING_TOKEN', error: 'Staff activation token is required.' });
            return;
        }
        const invitation = await findStaffInvitationByToken(rawToken);
        if (!invitation) {
            res.status(404).json({ success: false, code: 'INVALID_TOKEN', error: 'Staff invitation link is invalid or unavailable.' });
            return;
        }
        const failure = getStaffInvitationFailure(invitation);
        if (failure) {
            res.status(failure.statusCode).json({ success: false, code: failure.code, error: failure.error });
            return;
        }
        res.json({
            success: true,
            code: 'VALID',
            data: {
                invitationId: String(invitation.id),
                organizationId: String(invitation.organization_id),
                dairyName: String(invitation.org_name),
                dairyCode: String(invitation.org_code || ''),
                centerId: invitation.center_id ? String(invitation.center_id) : null,
                centerName: invitation.center_name ? String(invitation.center_name) : null,
                fullName: String(invitation.full_name),
                role: String(invitation.role),
                maskedMobile: maskMobileNumber(invitation.normalized_mobile_number),
                expiresAt: invitation.expires_at?.toISOString?.() || String(invitation.expires_at),
                status: String(invitation.status),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/invitations/otp/request', async (req, res, next) => {
    try {
        const rawToken = String(req.body?.token || '').trim();
        if (!rawToken) {
            res.status(400).json({ success: false, code: 'MISSING_TOKEN', error: 'Staff activation token is required.' });
            return;
        }
        const invitation = await findStaffInvitationByToken(rawToken);
        if (!invitation) {
            res.status(404).json({ success: false, code: 'INVALID_TOKEN', error: 'Invalid or unknown staff invitation.' });
            return;
        }
        const failure = getStaffInvitationFailure(invitation);
        if (failure) {
            res.status(failure.statusCode).json({ success: false, code: failure.code, error: failure.error });
            return;
        }
        const otpResult = await doveOtpService.sendOtp(String(invitation.normalized_mobile_number), 'STAFF_INVITATION', req.ip || req.socket.remoteAddress, { verifiedInvitationId: String(invitation.id) });
        const payload = {
            success: Boolean(otpResult.success),
            message: otpResult.message,
            ...(otpResult.cooldownSeconds !== undefined ? { cooldownSeconds: otpResult.cooldownSeconds } : {}),
            ...(otpResult.expiresAt !== undefined ? { expiresAt: otpResult.expiresAt } : {}),
            ...(DoveOtpService.isStrictTestMode() && typeof otpResult.previewOtp === 'string'
                ? { previewOtp: otpResult.previewOtp }
                : {}),
        };
        res.json(payload);
    }
    catch (err) {
        next(err);
    }
});
router.post('/invitations/activate', async (req, res, next) => {
    try {
        const rawToken = String(req.body?.token || '').trim();
        const otp = String(req.body?.otp || '').trim();
        if (!rawToken) {
            res.status(400).json({ success: false, code: 'MISSING_TOKEN', error: 'Staff activation token is required.' });
            return;
        }
        if (!/^\d{6}$/.test(otp)) {
            res.status(400).json({ success: false, code: 'INVALID_OTP_FORMAT', error: 'A valid 6-digit OTP is required.' });
            return;
        }
        const invitation = await findStaffInvitationByToken(rawToken);
        if (!invitation) {
            res.status(404).json({ success: false, code: 'INVALID_TOKEN', error: 'Staff invitation link is invalid or unavailable.' });
            return;
        }
        const failure = getStaffInvitationFailure(invitation);
        if (failure) {
            res.status(failure.statusCode).json({ success: false, code: failure.code, error: failure.error });
            return;
        }
        // Strictly reject any client attempt to override invitation-bound org, role, center, or mobile
        if (req.body?.role &&
            normalizeRoleKey(String(req.body.role)) !== normalizeRoleKey(String(invitation.role))) {
            res.status(403).json({
                success: false,
                code: 'INVITATION_OVERRIDE_FORBIDDEN',
                error: 'Client-supplied role cannot override the invited staff role.',
            });
            return;
        }
        const clientOrg = req.body?.organizationId || req.body?.dairyId;
        if (clientOrg && String(clientOrg).trim().toLowerCase() !== String(invitation.organization_id).toLowerCase()) {
            res.status(403).json({
                success: false,
                code: 'INVITATION_OVERRIDE_FORBIDDEN',
                error: 'Client-supplied organization cannot override the invited dairy.',
            });
            return;
        }
        if (req.body?.mobileNumber || req.body?.phone) {
            try {
                const claimedPhone = new PhoneNumber(String(req.body.mobileNumber || req.body.phone)).e164;
                if (claimedPhone !== String(invitation.normalized_mobile_number)) {
                    res.status(403).json({
                        success: false,
                        code: 'INVITATION_OVERRIDE_FORBIDDEN',
                        error: 'Client-supplied phone number does not match the invited mobile number.',
                    });
                    return;
                }
            }
            catch {
                res.status(400).json({ success: false, code: 'INVALID_PHONE', error: 'Invalid mobile number format.' });
                return;
            }
        }
        const isOtpValid = await doveOtpService.verifyOtp(String(invitation.normalized_mobile_number), otp, 'STAFF_INVITATION');
        if (!isOtpValid) {
            res.status(400).json({ success: false, code: 'INVALID_OR_EXPIRED_OTP', error: 'Invalid or expired OTP.' });
            return;
        }
        const clean10 = String(invitation.normalized_mobile_number).replace(/\D/g, '').slice(-10);
        const invOrgId = String(invitation.organization_id);
        const invRole = String(invitation.role);
        const invFullName = String(invitation.full_name);
        let activatedUserId = '';
        let generatedUsername = `op_${clean10}`;
        let atomicConflict = null;
        await db.withTransaction(async (client) => {
            const consumeRes = await client.query(`UPDATE staff_invitations
         SET status = 'CONSUMED', consumed_at = NOW(), updated_at = NOW()
         WHERE id = $1
           AND token_hash = $2
           AND status = 'PENDING'
           AND expires_at > NOW()
         RETURNING id;`, [invitation.id, invitation.token_hash]);
            if (consumeRes.rows.length === 0) {
                atomicConflict = {
                    statusCode: 409,
                    code: 'INVITATION_ALREADY_USED',
                    error: 'This staff invitation has already been used or has expired.',
                };
                return;
            }
            const existingSameOrg = await client.query(`SELECT id, username, COALESCE(user_role, role) AS effective_role
         FROM users
         WHERE organization_id = $1
           AND (normalized_mobile_number = $2 OR phone_number = $2 OR mobile_number = $3)
         LIMIT 1;`, [invOrgId, invitation.normalized_mobile_number, clean10]);
            if (existingSameOrg.rows.length > 0) {
                const ex = existingSameOrg.rows[0];
                const exRole = normalizeRoleKey(ex.effective_role);
                if (exRole === 'PRIMARY_DAIRY_ADMIN' || exRole === 'DAIRY_OWNER' || PLATFORM_ADMIN_ROLES.has(exRole)) {
                    atomicConflict = {
                        statusCode: 409,
                        code: 'PRIVILEGED_ROLE_PROTECTED',
                        error: `Cannot overwrite privileged role '${exRole}' via staff invitation.`,
                    };
                    return;
                }
                activatedUserId = String(ex.id);
                generatedUsername = String(ex.username || generatedUsername);
                await client.query(`UPDATE users
           SET full_name = $1, role = $2, user_role = $2, status = 'ACTIVE',
               counter_name = COALESCE($3, counter_name), activated_at = NOW(), updated_at = NOW()
           WHERE id = $4;`, [invFullName, invRole, invitation.counter_name || null, activatedUserId]);
            }
            else {
                // Check if op_<clean10> username is taken by another dairy (supports authorized multi-dairy staff)
                const unameRes = await client.query(`SELECT id FROM users WHERE username = $1 LIMIT 1;`, [generatedUsername]);
                if (unameRes.rows.length > 0) {
                    generatedUsername = `staff_${clean10}_${invOrgId.replace(/-/g, '').slice(0, 8)}`;
                    const unameCheck2 = await client.query(`SELECT id FROM users WHERE username = $1 LIMIT 1;`, [generatedUsername]);
                    if (unameCheck2.rows.length > 0) {
                        generatedUsername = `staff_${clean10}_${crypto.randomBytes(3).toString('hex')}`;
                    }
                }
                activatedUserId = crypto.randomUUID();
                const staffEmail = invitation.email || `${generatedUsername}@dfarm.local`;
                await client.query(`INSERT INTO users (
             id, organization_id, username, full_name, email,
             phone_number, mobile_number, normalized_mobile_number,
             role, user_role, status, counter_name, activated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'ACTIVE', $10, NOW());`, [
                    activatedUserId,
                    invOrgId,
                    generatedUsername,
                    invFullName,
                    staffEmail,
                    invitation.normalized_mobile_number,
                    clean10,
                    invitation.normalized_mobile_number,
                    invRole,
                    invitation.counter_name || null,
                ]);
            }
            if (invitation.center_id) {
                await client.query(`INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = TRUE;`, [crypto.randomUUID(), activatedUserId, invitation.center_id]);
            }
            await client.query(`UPDATE staff_invitations SET consumed_user_id = $1, updated_at = NOW() WHERE id = $2;`, [activatedUserId, invitation.id]);
        });
        if (atomicConflict) {
            res.status(atomicConflict.statusCode).json({
                success: false,
                code: atomicConflict.code,
                error: atomicConflict.error,
            });
            return;
        }
        // Sync into Tenant DB when provisioned
        try {
            const tenantClient = await tenantDbManager.getStrictTenantDb(invOrgId);
            await tenantClient.query(`INSERT INTO users (
           id, organization_id, username, full_name, email,
           phone_number, mobile_number, normalized_mobile_number,
           role, user_role, status, activated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'ACTIVE', NOW())
         ON CONFLICT (id) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           role = EXCLUDED.role,
           user_role = EXCLUDED.user_role,
           status = 'ACTIVE';`, [
                activatedUserId,
                invOrgId,
                generatedUsername,
                invFullName,
                invitation.email || `${generatedUsername}@dfarm.local`,
                invitation.normalized_mobile_number,
                clean10,
                invitation.normalized_mobile_number,
                invRole,
            ]);
            if (invitation.center_id) {
                await tenantClient.query(`INSERT INTO user_center_assignments (id, user_id, center_id, is_primary)
           VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (user_id, center_id) DO UPDATE SET is_primary = TRUE;`, [crypto.randomUUID(), activatedUserId, invitation.center_id]);
            }
        }
        catch (tErr) {
            logger.warn({ error: tErr?.message, orgId: invOrgId }, 'Tenant DB sync skipped during staff invitation activation');
        }
        const personIdentity = await personalDeviceService.ensurePersonIdentity({
            phone: String(invitation.normalized_mobile_number),
            markAuthenticated: true,
        });
        const installationInput = verifyDeviceInstallationPayload(req.body?.deviceInstallation);
        let deviceRegistration = null;
        if (installationInput) {
            deviceRegistration = await personalDeviceService.registerOrVerifyPersonalDevice({
                phone: personIdentity.phoneE164,
                globalCustomerId: personIdentity.globalCustomerId,
                installation: installationInput,
                ipAddress: req.ip || req.socket.remoteAddress,
            });
        }
        const proofToken = unifiedAccountResolutionService.signUnifiedProofToken({
            personId: personIdentity.personId,
            phoneE164: personIdentity.phoneE164,
            globalCustomerId: personIdentity.globalCustomerId,
            mobileDeviceId: deviceRegistration?.device?.id,
            mobileDeviceSlot: deviceRegistration?.slot,
            mobileSessionVersion: deviceRegistration?.sessionVersion,
        });
        res.json({
            success: true,
            message: 'Staff account activated cleanly. Sign in with DDFarm using your verified mobile number.',
            data: {
                userId: activatedUserId,
                organizationId: invOrgId,
                dairyName: String(invitation.org_name),
                dairyCode: String(invitation.org_code || ''),
                centerId: invitation.center_id ? String(invitation.center_id) : null,
                centerName: invitation.center_name ? String(invitation.center_name) : null,
                fullName: invFullName,
                role: invRole,
                mobileNumber: personIdentity.phoneE164,
                personId: personIdentity.personId,
                proofToken,
                ...(deviceRegistration ? { device: deviceRegistration.device, activeDevices: deviceRegistration.activeDevices } : {}),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// ============================================================================
// 4. PATCH /api/v1/staff/:id/status - Toggle staff member status (ACTIVE/SUSPENDED)
// ============================================================================
router.patch('/:id/status', authenticate, authorizePermission('dairy:manage_staff', 'MANAGE_STAFF'), async (req, res, next) => {
    try {
        const caller = req.user;
        if (!caller) {
            res.status(401).json({ success: false, error: 'Unauthorized' });
            return;
        }
        const { status } = req.body;
        if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
            res.status(400).json({ success: false, error: "Status must be 'ACTIVE' or 'SUSPENDED'" });
            return;
        }
        const staffId = String(req.params.id || '');
        const targetOrgId = resolveScopedOrganizationId(req, res);
        if (!targetOrgId)
            return;
        const targetCheck = await db.query(`SELECT id, COALESCE(user_role, role) AS effective_role FROM users WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [staffId, targetOrgId]);
        if (targetCheck.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Staff member not found in this Dairy' });
            return;
        }
        const targetRole = normalizeRoleKey(targetCheck.rows[0].effective_role);
        if ((targetRole === 'PRIMARY_DAIRY_ADMIN' || targetRole === 'DAIRY_OWNER') && status === 'SUSPENDED') {
            res.status(403).json({
                success: false,
                error: 'Cannot suspend the Primary Dairy Administrator account.',
            });
            return;
        }
        const resUpdate = await db.query(`UPDATE users SET status = $1, updated_at = NOW()
         WHERE id = $2 AND organization_id = $3
         RETURNING id, full_name, status;`, [status, staffId, targetOrgId]);
        if (!tenantDbManager.isPlatformFederationDairy(targetOrgId)) {
            const tenantClient = await tenantDbManager.getStrictTenantDb(targetOrgId);
            await tenantClient.query(`UPDATE users SET status = $1, updated_at = NOW() WHERE id = $2 AND organization_id = $3;`, [status, staffId, targetOrgId]);
        }
        res.json({
            success: true,
            message: `Staff member status updated to ${status}.`,
            data: resUpdate.rows[0],
        });
    }
    catch (err) {
        next(err);
    }
});
export const staffRoutes = router;
//# sourceMappingURL=staff.routes.js.map