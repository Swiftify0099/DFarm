import type { Request, Response, NextFunction } from 'express';
import { UserRole } from '@dfarm/shared-types';
import { UnauthorizedError, ForbiddenError } from '../shared/errors/app-error.js';
import { checkEffectivePermission } from '../application/services/PermissionService.js';

export function requireAuthenticated(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
  }
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }

    if (req.auth.role === UserRole.SUPER_ADMIN) {
      return next();
    }

    const rawRole = String(req.auth.role || '').trim().toUpperCase();
    const ownerEquivalent =
      rawRole === 'PRIMARY_DAIRY_ADMIN' || rawRole === 'DAIRY_OWNER'
        ? [UserRole.PRIMARY_DAIRY_ADMIN, UserRole.DAIRY_OWNER, UserRole.DAIRY_ADMIN]
        : rawRole === 'DAIRY_ADMIN'
          ? [UserRole.DAIRY_ADMIN]
          : [req.auth.role];

    const matches = ownerEquivalent.some((r) => allowedRoles.includes(r));
    if (!matches) {
      return next(
        new ForbiddenError(
          `Actor with role '${req.auth.role}' is not authorized to perform this operation. Required: [${allowedRoles.join(', ')}]`,
          'FORBIDDEN'
        )
      );
    }

    next();
  };
}

export function requirePermission(...requiredPermissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }
    const role = String(req.auth.role || '').trim().toUpperCase();
    const isAuthorized = requiredPermissions.some((p) =>
      checkEffectivePermission(role, req.auth?.permissions, p)
    );
    if (!isAuthorized) {
      return next(
        new ForbiddenError(
          `Actor with role '${role}' lacks required permission [${requiredPermissions.join(', ')}]`,
          'FORBIDDEN'
        )
      );
    }
    next();
  };
}

export function requireOrganizationAccess(getOrgId: (req: Request) => string | undefined) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }

    if (req.auth.role === UserRole.SUPER_ADMIN) {
      return next();
    }

    const targetOrgId = getOrgId(req);
    if (!targetOrgId) {
      return next();
    }

    if (req.auth.organizationId !== targetOrgId) {
      return next(
        new ForbiddenError(
          'Cross-organization access is strictly prohibited',
          'CROSS_ORGANIZATION_ACCESS_DENIED'
        )
      );
    }

    next();
  };
}

export function requireCenterAccess(getCenterId: (req: Request) => string | undefined) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }

    if (
      req.auth.role === UserRole.SUPER_ADMIN ||
      req.auth.role === UserRole.DAIRY_OWNER ||
      req.auth.role === UserRole.PRIMARY_DAIRY_ADMIN ||
      req.auth.role === UserRole.DAIRY_ADMIN
    ) {
      return next();
    }

    const targetCenterId = getCenterId(req);
    if (!targetCenterId) {
      return next();
    }

    if (!req.auth.centerIds.includes(targetCenterId)) {
      return next(
        new ForbiddenError(
          `Actor does not have assigned access to center '${targetCenterId}'`,
          'CENTER_ACCESS_DENIED'
        )
      );
    }

    next();
  };
}

export function requireCustomerOwnership(
  getCustomerId: (req: Request) => string,
  allowedStaffRoles?: UserRole[]
) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required', 'UNAUTHORIZED'));
    }

    // Staff roles check with least-privilege enforcement
    if (req.auth.actorType === 'STAFF') {
      if (allowedStaffRoles && !allowedStaffRoles.includes(req.auth.role as UserRole)) {
        return next(
          new ForbiddenError(
            `Staff role '${req.auth.role}' is not authorized to access customer financial records`,
            'STAFF_FINANCIAL_ACCESS_DENIED'
          )
        );
      }
      return next();
    }

    const targetCustomerId = getCustomerId(req);
    if (req.auth.userId !== targetCustomerId) {
      return next(
        new ForbiddenError(
          'Customer accounts may only access their own profile and records',
          'CUSTOMER_ISOLATION_VIOLATION'
        )
      );
    }

    next();
  };
}

