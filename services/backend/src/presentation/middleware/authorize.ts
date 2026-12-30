import { Request, Response, NextFunction } from 'express';
import { UnauthorizedError, ForbiddenError } from '../../domain/errors/index.js';
import {
  checkEffectivePermission,
  isMilkBuyerActor,
  LEGACY_DEFAULT_ROLE_MAP_PROXY,
} from './authorizeHelpers.js';

export { LEGACY_DEFAULT_ROLE_MAP_PROXY as ROLE_PERMISSIONS, isMilkBuyerActor };

/**
 * Checks whether a given role (or resolved effective permissions array) satisfies requiredPermission.
 */
export function hasPermission(
  role?: string,
  requiredPermission?: string,
  effectivePermissions?: readonly string[]
): boolean {
  if (!requiredPermission) return false;
  if (!role && (!effectivePermissions || effectivePermissions.length === 0)) return false;
  return checkEffectivePermission(role, effectivePermissions, requiredPermission);
}

const ACTIVE_APPROVED_CUSTOMER_ONLY_PERMISSIONS = new Set<string>([
  'collections:read',
  'ledger:read',
  'billing:read',
  'advances:read',
  'advances:request',
  'bonus:read',
  'passbook:view_own',
  'bills:view_own',
  'feed:view_own',
  'profile:update_bank',
]);

function isUnapprovedCustomerSession(user: Request['user'] | undefined): boolean {
  if (!user) return false;
  if (user.actorType !== 'CUSTOMER' && user.role !== 'FARMER_CUSTOMER' && user.role !== 'GUEST_FARMER') {
    return false;
  }
  if (user.role === 'GUEST_FARMER') return true;
  if (!user.registrationStatus) return false;
  const normalized = String(user.registrationStatus).trim().toUpperCase();
  return normalized !== 'APPROVED' && normalized !== 'COMPLETED';
}

/**
 * Granular Server-Side Permission Authorization Middleware.
 * Evaluates effective DB-backed permissions attached to req.user.permissions alongside role defaults.
 */
export function authorizePermission(...requiredPermissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }

    if (requiredPermissions.length === 0) {
      throw new ForbiddenError('Forbidden: Missing required permission policy');
    }

    const role = String(req.user.role || '').trim().toUpperCase();
    const effective = req.user.permissions;
    const unapprovedCustomer = isUnapprovedCustomerSession(req.user);
    const allowedPermissions = unapprovedCustomer
      ? requiredPermissions.filter((p) => !ACTIVE_APPROVED_CUSTOMER_ONLY_PERMISSIONS.has(p))
      : requiredPermissions;

    const isAuthorized = allowedPermissions.some((p) =>
      checkEffectivePermission(role, effective, p)
    );
    if (!isAuthorized) {
      if (
        unapprovedCustomer &&
        requiredPermissions.some((p) => ACTIVE_APPROVED_CUSTOMER_ONLY_PERMISSIONS.has(p))
      ) {
        throw new ForbiddenError(
          'Forbidden: Farmer membership is pending dairy approval. Operational portal access requires an APPROVED membership.',
          'CUSTOMER_PENDING_APPROVAL'
        );
      }
      throw new ForbiddenError(
        `Forbidden: Actor with role '${role}' lacks required permission [${requiredPermissions.join(', ')}]`
      );
    }

    next();
  };
}

export const requirePermission = authorizePermission;

export function authorizeRoles(...allowedRoles: string[]) {
  const normalizedAllowed = allowedRoles.map((r) => r.trim().toUpperCase()).filter(Boolean);
  return (req: Request, _res: Response, next: NextFunction): void => {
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

export function authorizeActor(actorType: 'STAFF' | 'CUSTOMER') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }

    if (req.user.actorType !== actorType) {
      throw new ForbiddenError(`Forbidden: Actor type '${req.user.actorType}' is not allowed`);
    }

    next();
  };
}
