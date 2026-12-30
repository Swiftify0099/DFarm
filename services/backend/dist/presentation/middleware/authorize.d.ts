import { Request, Response, NextFunction } from 'express';
import { isMilkBuyerActor, LEGACY_DEFAULT_ROLE_MAP_PROXY } from './authorizeHelpers.js';
export { LEGACY_DEFAULT_ROLE_MAP_PROXY as ROLE_PERMISSIONS, isMilkBuyerActor };
/**
 * Checks whether a given role (or resolved effective permissions array) satisfies requiredPermission.
 */
export declare function hasPermission(role?: string, requiredPermission?: string, effectivePermissions?: readonly string[]): boolean;
/**
 * Granular Server-Side Permission Authorization Middleware.
 * Evaluates effective DB-backed permissions attached to req.user.permissions alongside role defaults.
 */
export declare function authorizePermission(...requiredPermissions: string[]): (req: Request, _res: Response, next: NextFunction) => void;
export declare const requirePermission: typeof authorizePermission;
export declare function authorizeRoles(...allowedRoles: string[]): (req: Request, _res: Response, next: NextFunction) => void;
export declare function authorizeActor(actorType: 'STAFF' | 'CUSTOMER'): (req: Request, _res: Response, next: NextFunction) => void;
//# sourceMappingURL=authorize.d.ts.map