import { normalizeRoleKey } from '@dfarm/shared-types';
import { checkEffectivePermission } from '../../application/services/PermissionService.js';
import { DomainError, DomainValidationError, ForbiddenError } from '../../domain/errors/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Roles eligible for dairy-wide (organization-wide) visibility even when
 * an initial main collection center row exists in user_center_assignments.
 * Note: actual endpoint access STILL requires explicit server-issued permissions.
 */
const ALWAYS_ORG_ELIGIBLE_ROLES = new Set([
    'PRIMARY_DAIRY_ADMIN',
    'DAIRY_OWNER',
]);
/**
 * Roles eligible for dairy-wide visibility ONLY when NOT pinned to any
 * collection center (centerIds empty AND no session centerId).
 * Whenever assigned to one or more centers, they remain strictly center-bound.
 */
const UNPINNED_ORG_ELIGIBLE_ROLES = new Set([
    'DAIRY_ADMIN',
    'ACCOUNTANT',
    'INVENTORY_MANAGER',
]);
export function isValidUuid(value) {
    return typeof value === 'string' && UUID_REGEX.test(value.trim());
}
export function parseRequestedCenterParam(rawCenterId, explicitAll = false) {
    if (explicitAll) {
        return { requestedAll: true, requestedCenterId: null };
    }
    if (typeof rawCenterId !== 'string') {
        return { requestedAll: false, requestedCenterId: null };
    }
    const trimmed = rawCenterId.trim();
    if (!trimmed) {
        return { requestedAll: false, requestedCenterId: null };
    }
    const upper = trimmed.toUpperCase();
    if (upper === 'ALL' || upper === '*' || upper === 'ORG' || upper === 'ORGANIZATION') {
        return { requestedAll: true, requestedCenterId: null };
    }
    return { requestedAll: false, requestedCenterId: trimmed };
}
export function hasEffectiveStaffPermission(user, requiredPermissions) {
    if (!user)
        return false;
    if (requiredPermissions.length === 0)
        return true;
    return requiredPermissions.some((permission) => checkEffectivePermission(user.role, user.permissions, permission));
}
/**
 * Verifies against the authoritative dairy_centers table that a centerId exists,
 * belongs to the caller's organization, and is ACTIVE.
 */
export async function verifyCenterBelongsToOrg(centerId, organizationId, db) {
    if (!isValidUuid(centerId) || !organizationId) {
        return false;
    }
    let controlDb = null;
    try {
        controlDb = tenantDbManager.getControlPlaneDb();
    }
    catch {
        controlDb = null;
    }
    const queryText = `
    SELECT id
    FROM dairy_centers
    WHERE id::text = $1
      AND organization_id::text = $2
      AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
    LIMIT 1;
  `;
    try {
        if (controlDb) {
            const controlRes = await controlDb.query(queryText, [
                centerId.trim(),
                organizationId,
            ]);
            if (controlRes.rows.length > 0) {
                return true;
            }
            if (!db || db === controlDb) {
                return false;
            }
        }
        if (db) {
            const tenantRes = await db.query(queryText, [
                centerId.trim(),
                organizationId,
            ]);
            return tenantRes.rows.length > 0;
        }
    }
    catch (err) {
        if (err instanceof DomainError) {
            throw err;
        }
        throw new DomainError('Unable to verify collection-center ownership.', 'CENTER_ASSIGNMENT_VERIFICATION_FAILED', 503);
    }
    return false;
}
async function verifyActiveStaffAssignmentsInDb(userId, organizationId, db) {
    let controlDb = null;
    try {
        controlDb = tenantDbManager.getControlPlaneDb();
    }
    catch {
        controlDb = null;
    }
    const dbsToCheck = [];
    if (db)
        dbsToCheck.push(db);
    if (controlDb && controlDb !== db)
        dbsToCheck.push(controlDb);
    if (dbsToCheck.length === 0) {
        throw new DomainError('Unable to verify collection-center assignments.', 'CENTER_ASSIGNMENT_VERIFICATION_FAILED', 503);
    }
    const activeSql = `
    SELECT uca.center_id
    FROM user_center_assignments uca
    INNER JOIN dairy_centers dc ON dc.id = uca.center_id
    WHERE uca.user_id::text = $1
      AND dc.organization_id::text = $2
      AND UPPER(COALESCE(dc.status, '')) = 'ACTIVE';
  `;
    const rawSql = `
    SELECT 1 AS has_row
    FROM user_center_assignments
    WHERE user_id::text = $1
    LIMIT 1;
  `;
    try {
        let intersectedIds = null;
        let hasAnyRawAssignment = false;
        for (const targetDb of dbsToCheck) {
            const [activeRes, rawRes] = await Promise.all([
                targetDb.query(activeSql, [userId, organizationId]),
                targetDb.query(rawSql, [userId]),
            ]);
            if (rawRes.rows.length > 0) {
                hasAnyRawAssignment = true;
            }
            const dbIds = new Map();
            for (const row of activeRes.rows) {
                const cid = typeof row.center_id === 'string' ? row.center_id.trim() : '';
                if (cid) {
                    dbIds.set(cid.toLowerCase(), cid);
                }
            }
            if (intersectedIds === null) {
                intersectedIds = Array.from(dbIds.values());
            }
            else {
                intersectedIds = intersectedIds.filter((id) => dbIds.has(id.toLowerCase()));
            }
        }
        return {
            activeCenterIds: intersectedIds ?? [],
            hasAnyRawAssignment,
        };
    }
    catch (err) {
        if (err instanceof DomainError) {
            throw err;
        }
        throw new DomainError('Unable to verify collection-center assignment.', 'CENTER_ASSIGNMENT_VERIFICATION_FAILED', 503);
    }
}
/**
 * Builds a parameterized SQL `IN (...)` predicate compatible with both PostgreSQL
 * and pg-mem. Fails closed (`1 = 0`) if `values` is empty.
 */
export function buildSqlInClause(columnExpr, values, params, castSuffix = '') {
    if (values.length === 0) {
        return '1 = 0';
    }
    const placeholders = values.map((val) => {
        params.push(val);
        return `$${params.length}${castSuffix}`;
    });
    return `${columnExpr} IN (${placeholders.join(', ')})`;
}
/**
 * Authoritative server-side center authorization and scope resolver.
 * Never trusts client-provided centerId without verifying against server-issued
 * staff center assignments (or tenant center ownership for org-wide callers).
 * Fails closed on unknown roles, missing assignments, revoked assignments, or
 * missing server-issued permissions.
 */
export async function resolveStaffCenterScope(req, options = {}) {
    const user = req.user;
    const organizationId = options.organizationId ?? user?.organizationId;
    if (!user || !organizationId) {
        throw new ForbiddenError('Authenticated tenant user context is required.', 'UNAUTHORIZED_CONTEXT');
    }
    const normRole = normalizeRoleKey(user.role);
    const { requestedAll, requestedCenterId } = parseRequestedCenterParam(options.requestedCenterId, Boolean(options.requestedAll));
    // 1. Platform operators are strictly separated from dairy tenant operations.
    if (normRole === 'PLATFORM_OPERATOR') {
        throw new ForbiddenError('Platform operators cannot access dairy tenant operational data.', 'PLATFORM_ROLE_FORBIDDEN');
    }
    if (normRole === 'SUPER_ADMIN') {
        if (!options.allowSuperAdmin) {
            throw new ForbiddenError('Super Admin cannot execute tenant-scoped dairy staff workflows directly.', 'PLATFORM_ROLE_FORBIDDEN');
        }
        if (requestedCenterId) {
            if (!isValidUuid(requestedCenterId)) {
                throw new DomainValidationError('Invalid centerId parameter format.');
            }
            const belongs = await verifyCenterBelongsToOrg(requestedCenterId, organizationId, options.db);
            if (!belongs) {
                throw new ForbiddenError('Requested collection center does not belong to this dairy or is inactive.', 'CROSS_CENTER_ACCESS_DENIED');
            }
            return {
                isOrganizationWide: false,
                effectiveCenterId: requestedCenterId,
                allowedCenterIds: [requestedCenterId],
                requestedCenterId,
            };
        }
        return {
            isOrganizationWide: true,
            effectiveCenterId: null,
            allowedCenterIds: [],
            requestedCenterId: null,
        };
    }
    // 2. Customer (Farmer) actor isolation.
    if (user.actorType === 'CUSTOMER' ||
        normRole === 'FARMER_CUSTOMER' ||
        normRole === 'GUEST_FARMER') {
        if (!options.allowCustomerSelfCenter) {
            throw new ForbiddenError('Farmer accounts cannot access staff collection-center endpoints.', 'ACTOR_FORBIDDEN');
        }
        const farmerCenterId = user.centerId?.trim() || null;
        if (!farmerCenterId) {
            throw new ForbiddenError('Farmer primary collection center is not configured.', 'CENTER_ASSIGNMENT_REQUIRED');
        }
        if (requestedAll) {
            throw new ForbiddenError('Farmer accounts cannot request organization-wide collection-center data.', 'CROSS_CENTER_ACCESS_DENIED');
        }
        if (requestedCenterId &&
            requestedCenterId.toLowerCase() !== farmerCenterId.toLowerCase()) {
            throw new ForbiddenError('Access to another collection center is prohibited.', 'CROSS_CENTER_ACCESS_DENIED');
        }
        return {
            isOrganizationWide: false,
            effectiveCenterId: farmerCenterId,
            allowedCenterIds: [farmerCenterId],
            requestedCenterId: farmerCenterId,
        };
    }
    // 3. Enforce verified STAFF actor.
    if (user.actorType !== 'STAFF') {
        throw new ForbiddenError('Authenticated staff actor context is required.', 'ACTOR_FORBIDDEN');
    }
    // Deduplicate DB-backed centerIds preserving original casing.
    const rawCenterIds = Array.isArray(user.centerIds) ? user.centerIds : [];
    const seenCenters = new Set();
    const assignedCenterIds = [];
    let hasAnyRawAssignment = false;
    if (options.verifyDbAssignments) {
        const dbCheck = await verifyActiveStaffAssignmentsInDb(user.userId, organizationId, options.db);
        hasAnyRawAssignment = dbCheck.hasAnyRawAssignment;
        const preVerifiedLower = new Set(rawCenterIds
            .map((id) => (typeof id === 'string' ? id.trim().toLowerCase() : ''))
            .filter(Boolean));
        for (const cid of dbCheck.activeCenterIds) {
            const lower = cid.toLowerCase();
            if (rawCenterIds.length > 0 && !preVerifiedLower.has(lower)) {
                continue;
            }
            if (!seenCenters.has(lower)) {
                seenCenters.add(lower);
                assignedCenterIds.push(cid);
            }
        }
    }
    else {
        for (const id of rawCenterIds) {
            const trimmed = typeof id === 'string' ? id.trim() : '';
            if (!trimmed)
                continue;
            const lower = trimmed.toLowerCase();
            if (!seenCenters.has(lower)) {
                seenCenters.add(lower);
                assignedCenterIds.push(trimmed);
            }
        }
    }
    const sessionCenterId = user.centerId?.trim() || null;
    const isAlwaysOrgEligible = ALWAYS_ORG_ELIGIBLE_ROLES.has(normRole);
    const isUnpinnedOrgEligible = UNPINNED_ORG_ELIGIBLE_ROLES.has(normRole);
    // Detect revoked/stale center binding on JWT when DB assignments are empty or mismatched.
    if (!isAlwaysOrgEligible && sessionCenterId) {
        if (assignedCenterIds.length === 0 || !seenCenters.has(sessionCenterId.toLowerCase())) {
            throw new ForbiddenError('Your collection-center assignment has been revoked or is no longer active.', 'CENTER_ACCESS_REVOKED');
        }
    }
    // Determine whether caller holds genuine organization-wide eligibility.
    // Conditional roles become strictly center-bound whenever ANY center assignment exists.
    const canBeOrganizationWide = isAlwaysOrgEligible ||
        (isUnpinnedOrgEligible &&
            assignedCenterIds.length === 0 &&
            !sessionCenterId &&
            rawCenterIds.length === 0 &&
            !hasAnyRawAssignment);
    if (options.requireOrganizationWide && !canBeOrganizationWide) {
        throw new ForbiddenError('Organization-wide authorization is required; center-scoped staff cannot access cross-center organization data.', 'ORGANIZATION_SCOPE_REQUIRED');
    }
    if (canBeOrganizationWide) {
        if (options.requiredOrgPermissions &&
            options.requiredOrgPermissions.length > 0 &&
            !hasEffectiveStaffPermission(user, options.requiredOrgPermissions)) {
            throw new ForbiddenError('Missing required server-issued organization permission.', 'PERMISSION_DENIED');
        }
        if (requestedCenterId && !requestedAll) {
            if (!isValidUuid(requestedCenterId)) {
                throw new DomainValidationError('Invalid centerId parameter format.');
            }
            const belongs = await verifyCenterBelongsToOrg(requestedCenterId, organizationId, options.db);
            if (!belongs) {
                throw new ForbiddenError('Requested collection center does not belong to your dairy organization or is inactive.', 'CROSS_CENTER_ACCESS_DENIED');
            }
            return {
                isOrganizationWide: false,
                effectiveCenterId: requestedCenterId,
                allowedCenterIds: [requestedCenterId],
                requestedCenterId,
            };
        }
        return {
            isOrganizationWide: true,
            effectiveCenterId: null,
            allowedCenterIds: [],
            requestedCenterId: null,
        };
    }
    // Strictly center-scoped branch:
    if (options.requiredCenterPermissions &&
        options.requiredCenterPermissions.length > 0 &&
        !hasEffectiveStaffPermission(user, options.requiredCenterPermissions)) {
        throw new ForbiddenError('Missing required server-issued permission for this center operation.', 'PERMISSION_DENIED');
    }
    if (requestedAll) {
        throw new ForbiddenError('Center-scoped staff cannot request organization-wide or all-center data.', 'ORGANIZATION_SCOPE_REQUIRED');
    }
    if (assignedCenterIds.length === 0) {
        throw new ForbiddenError('No active collection-center assignment found for this staff account.', 'CENTER_ASSIGNMENT_REQUIRED');
    }
    if (requestedCenterId) {
        const matchedCenter = assignedCenterIds.find((id) => id.toLowerCase() === requestedCenterId.toLowerCase());
        if (!matchedCenter) {
            throw new ForbiddenError('Access denied: you are not assigned to the requested collection center.', 'CROSS_CENTER_ACCESS_DENIED');
        }
        return {
            isOrganizationWide: false,
            effectiveCenterId: matchedCenter,
            allowedCenterIds: [matchedCenter],
            requestedCenterId: matchedCenter,
        };
    }
    if (options.requireExplicitCenterForCenterScoped) {
        throw new ForbiddenError('Unscoped organization-wide request denied for center-scoped staff. Provide an assigned centerId.', 'ORGANIZATION_SCOPE_REQUIRED');
    }
    const matchedSessionCenter = sessionCenterId && seenCenters.has(sessionCenterId.toLowerCase())
        ? assignedCenterIds.find((id) => id.toLowerCase() === sessionCenterId.toLowerCase()) ?? null
        : null;
    const defaultSingleCenter = matchedSessionCenter ?? (assignedCenterIds.length === 1 ? assignedCenterIds[0] ?? null : null);
    return {
        isOrganizationWide: false,
        effectiveCenterId: defaultSingleCenter,
        allowedCenterIds: assignedCenterIds,
        requestedCenterId: null,
    };
}
//# sourceMappingURL=centerScope.js.map