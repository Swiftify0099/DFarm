import { UnauthorizedError, ForbiddenError } from '../../domain/errors/index.js';
import { checkEffectivePermission, LEGACY_DEFAULT_ROLE_MAP_PROXY, } from './authorizeHelpers.js';
export { LEGACY_DEFAULT_ROLE_MAP_PROXY as ROLE_PERMISSIONS };
/**
 * Checks whether a given role (or resolved effective permissions array) satisfies requiredPermission.
 */
export function hasPermission(role, requiredPermission, effectivePermissions) {
    if (!requiredPermission)
        return false;
    if (!role && (!effectivePermissions || effectivePermissions.length === 0))
        return false;
    return checkEffectivePermission(role, effectivePermissions, requiredPermission);
}
/**
 * Granular Server-Side Permission Authorization Middleware.
 * Evaluates effective DB-backed permissions attached to req.user.permissions alongside role defaults.
 */
export function authorizePermission(...requiredPermissions) {
    return (req, _res, next) => {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required');
        }
        if (requiredPermissions.length === 0) {
            throw new ForbiddenError('Forbidden: Missing required permission policy');
        }
        const role = String(req.user.role || '').trim().toUpperCase();
        const effective = req.user.permissions;
        const isAuthorized = requiredPermissions.some((p) => checkEffectivePermission(role, effective, p));
        if (!isAuthorized) {
            throw new ForbiddenError(`Forbidden: Actor with role '${role}' lacks required permission [${requiredPermissions.join(', ')}]`);
        }
        next();
    };
}
export const requirePermission = authorizePermission;
export function authorizeRoles(...allowedRoles) {
    const normalizedAllowed = allowedRoles.map((r) => r.trim().toUpperCase()).filter(Boolean);
    return (req, _res, next) => {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required');
        }
        const userRole = String(req.user.role || '').trim().toUpperCase();
        if (normalizedAllowed.length === 0 || !normalizedAllowed.includes(userRole)) {
            throw new ForbiddenError(`Forbidden: Role '${req.user.role}' lacks permission`);
        }
        next();
    };
}
export function authorizeActor(actorType) {
    return (req, _res, next) => {
        if (!req.user) {
            throw new UnauthorizedError('Authentication required');
        }
        if (req.user.actorType !== actorType) {
            throw new ForbiddenError(`Forbidden: Actor type '${req.user.actorType}' is not allowed`);
        }
        next();
    };
}
//# sourceMappingURL=authorize.js.map