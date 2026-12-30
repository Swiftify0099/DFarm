import { Request, Response, NextFunction } from 'express';
import { HmacJwtTokenService } from '../../infrastructure/security/HmacJwtTokenService.js';
import { UnauthorizedError, ForbiddenError, DomainError } from '../../domain/errors/index.js';
import { sseTicketService, type SseTicketAudience } from '../../infrastructure/security/SseTicketService.js';
import { tokenRevocationService } from '../../infrastructure/security/TokenRevocationService.js';
import { accountAuthorityService } from '../../infrastructure/security/AccountAuthorityService.js';
import { permissionService } from '../../application/services/PermissionService.js';
import { personalDeviceService, type MobileDeviceSlot } from '../../application/services/PersonalDeviceService.js';
import { getDefaultPermissionsForRole } from '@dfarm/shared-types';

const tokenService = new HmacJwtTokenService();

export interface AuthenticatedUser {
  userId: string;
  organizationId?: string;
  centerId?: string;
  globalCustomerId?: string;
  buyerMembershipId?: string;
  role: string;
  actorType: 'STAFF' | 'CUSTOMER';
  fullName?: string;
  phoneNumber?: string;
  personId?: string;
  deviceId?: string;
  mobileDeviceId?: string;
  mobileDeviceSlot?: MobileDeviceSlot;
  mobileSessionVersion?: number;
  tokenType?: 'access' | 'refresh';
  jti?: string;
  exp?: number;
  centerIds?: string[];
  permissions?: string[];
  registrationStatus?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export async function resolveVerifiedPresentationUser(
  token: string
): Promise<AuthenticatedUser> {
  const claims = tokenService.verifyToken(token);
  if (claims.tokenType === 'refresh') {
    throw new UnauthorizedError('Refresh tokens cannot be used as access tokens', 'INVALID_TOKEN_TYPE');
  }
  if (
    claims.tokenType === 'unified_proof' ||
    claims.tokenType === 'device_recovery' ||
    claims.role === 'UNIFIED_AUTH_PROOF' ||
    claims.role === 'DEVICE_RECOVERY_ONLY'
  ) {
    throw new UnauthorizedError('Verification proof tokens cannot access operational endpoints', 'INVALID_TOKEN_TYPE');
  }
  if (await tokenRevocationService.isRevoked(token, claims.jti)) {
    throw new UnauthorizedError('Authentication token has been revoked', 'TOKEN_REVOKED');
  }
  if (claims.mobileDeviceId) {
    await personalDeviceService.verifyActiveMobileDeviceSession({
      mobileDeviceId: claims.mobileDeviceId,
      personId: claims.personId,
      mobileSessionVersion: claims.mobileSessionVersion,
      jti: claims.jti,
      tokenType: 'access',
    });
  }

  if (claims.actorType === 'STAFF') {
    const staff = await accountAuthorityService.verifyStaff({
      userId: claims.userId,
      claimedOrganizationId: claims.organizationId,
      loadCenterAssignments: true,
    });
    if (!staff) {
      throw new UnauthorizedError('Staff account no longer exists', 'USER_NOT_FOUND');
    }
    const isPlatformStaff = staff.role === 'SUPER_ADMIN' || staff.role === 'PLATFORM_OPERATOR';
    const isOwnerOrgWideRole =
      isPlatformStaff ||
      staff.role === 'PRIMARY_DAIRY_ADMIN' ||
      staff.role === 'DAIRY_OWNER';
    const isConditionalOrgRole =
      staff.role === 'DAIRY_ADMIN' ||
      staff.role === 'ACCOUNTANT' ||
      staff.role === 'INVENTORY_MANAGER';
    // Reject immediately if a center-bound session claims a centerId whose DB assignment was
    // revoked or deleted, OR if any non-owner staff claims a centerId not in active assignments.
    if (
      !isOwnerOrgWideRole &&
      claims.centerId &&
      ((staff.centerIds.length > 0 &&
        !staff.centerIds.some((id) => id.toLowerCase() === claims.centerId!.toLowerCase())) ||
        (staff.centerIds.length === 0 && (isConditionalOrgRole || !isPlatformStaff)))
    ) {
      throw new ForbiddenError(
        'Staff collection-center assignment is no longer valid for this session.',
        'CENTER_ACCESS_REVOKED'
      );
    }
    const resolvedOrgId = isPlatformStaff ? claims.organizationId : (staff.organizationId || claims.organizationId);
    const permSummary = await permissionService.getUserEffectivePermissions({
      userId: staff.userId,
      organizationId: resolvedOrgId,
      role: staff.role,
    });
    return {
      ...claims,
      userId: staff.userId,
      organizationId: resolvedOrgId,
      centerId: claims.centerId || staff.primaryCenterId,
      centerIds: staff.centerIds,
      role: staff.role,
      actorType: 'STAFF',
      fullName: staff.fullName || claims.fullName,
      phoneNumber: staff.phoneNumber || claims.phoneNumber,
      personId: claims.personId,
      mobileDeviceId: claims.mobileDeviceId,
      mobileDeviceSlot: claims.mobileDeviceSlot,
      mobileSessionVersion: claims.mobileSessionVersion,
      tokenType: 'access',
      permissions: permSummary.effectivePermissions,
    };
  }

  if (String(claims.role || '').trim().toUpperCase() === 'MILK_BUYER') {
    const buyer = await accountAuthorityService.verifyBuyer({
      buyerMembershipId: claims.buyerMembershipId || claims.userId,
      claimedOrganizationId: claims.organizationId,
      claimedGlobalCustomerId: claims.globalCustomerId,
      strictActiveOnly: true,
    });

    if (!buyer) {
      throw new UnauthorizedError('Milk Buyer membership no longer exists', 'USER_NOT_FOUND');
    }

    return {
      ...claims,
      userId: buyer.buyerMembershipId,
      buyerMembershipId: buyer.buyerMembershipId,
      organizationId: buyer.organizationId,
      centerId: undefined,
      centerIds: undefined,
      globalCustomerId: buyer.globalCustomerId,
      role: 'MILK_BUYER',
      actorType: 'CUSTOMER',
      fullName: buyer.fullName || claims.fullName,
      phoneNumber: buyer.phoneNumber || claims.phoneNumber,
      personId: claims.personId,
      mobileDeviceId: claims.mobileDeviceId,
      mobileDeviceSlot: claims.mobileDeviceSlot,
      mobileSessionVersion: claims.mobileSessionVersion,
      tokenType: 'access',
      permissions: getDefaultPermissionsForRole('MILK_BUYER'),
      registrationStatus: buyer.membershipStatus,
    };
  }

  const customer = await accountAuthorityService.verifyCustomer({
    userId: claims.userId,
    claimedRole: claims.role,
    organizationId: claims.organizationId,
    globalCustomerId: claims.globalCustomerId,
    allowGuestFarmer: true,
    strictActiveOnly: false,
  });

  if (!customer) {
    throw new UnauthorizedError('Customer account or identity no longer exists', 'USER_NOT_FOUND');
  }

  return {
    ...claims,
    userId: customer.userId,
    organizationId: customer.organizationId || claims.organizationId,
    centerId: customer.centerId || claims.centerId,
    globalCustomerId: customer.globalCustomerId || claims.globalCustomerId,
    role: customer.role,
    actorType: 'CUSTOMER',
    fullName: customer.fullName || claims.fullName,
    phoneNumber: customer.phoneNumber || claims.phoneNumber,
    personId: claims.personId,
    mobileDeviceId: claims.mobileDeviceId,
    mobileDeviceSlot: claims.mobileDeviceSlot,
    mobileSessionVersion: claims.mobileSessionVersion,
    tokenType: 'access',
    registrationStatus: customer.registrationStatus,
  };
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    // Never accept query token on standard API endpoints
    const authHeader = req.headers.authorization || (req.headers['x-access-token'] as string);

    if (!authHeader) {
      throw new UnauthorizedError('Authorization token required');
    }

    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    req.user = await resolveVerifiedPresentationUser(token);
    next();
  } catch (err) {
    next(err);
  }
}

export async function optionalAuthenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  // Never accept query token on standard API endpoints
  const authHeader = req.headers.authorization || (req.headers['x-access-token'] as string);
  if (!authHeader) {
    return next();
  }

  try {
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
    req.user = await resolveVerifiedPresentationUser(token);
  } catch (err: any) {
    // Fail closed if the authoritative authentication DB is unavailable
    if (err instanceof DomainError && err.statusCode === 503) {
      return next(err);
    }
    // Ignore invalid/expired token in optional auth only
  }
  next();
}

const DAIRY_ADMIN_SSE_ROLES = [
  'PRIMARY_DAIRY_ADMIN',
  'DAIRY_OWNER',
  'DAIRY_ADMIN',
  'CENTER_MANAGER',
  'SUPERVISOR',
  'ACCOUNTANT',
  'INVENTORY_MANAGER',
  'COLLECTION_OPERATOR',
  'REGISTRATION_OFFICER',
  'BRANCH_MANAGER',
] as const;

const SUPER_ADMIN_SSE_ROLES = ['SUPER_ADMIN', 'PLATFORM_OPERATOR'] as const;

const CUSTOMER_SSE_ROLES = ['FARMER_CUSTOMER', 'GUEST_FARMER'] as const;

async function authenticateSseRequest(
  req: Request,
  res: Response,
  options: {
    expectedAudience: SseTicketAudience;
    allowedRoles: readonly string[];
    requireStaffActor?: boolean;
    streamLabel: string;
  }
): Promise<AuthenticatedUser | null> {
  if (req.query.token) {
    res.status(400).json({
      success: false,
      errorCode: 'EXPOSED_QUERY_TOKEN_FORBIDDEN',
      error: 'Long-lived access tokens are strictly forbidden in URL query parameters. Use an SSE ticket or Authorization header.',
    });
    return null;
  }

  const authHeader = req.headers.authorization || (req.headers['x-access-token'] as string);
  const ticketQuery = (req.query.ticket as string) || (req.headers['x-sse-ticket'] as string);

  let user: AuthenticatedUser | null = null;

  try {
    if (authHeader) {
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim();
      user = await resolveVerifiedPresentationUser(token);
    } else if (ticketQuery) {
      user = await sseTicketService.verifyAndConsumeTicket(ticketQuery, options.expectedAudience);
    } else {
      throw new UnauthorizedError('Authentication token or SSE ticket required');
    }
  } catch (err: any) {
    if (err instanceof DomainError && err.statusCode === 503) {
      res.status(503).json({
        success: false,
        errorCode: err.code || 'AUTH_DB_UNAVAILABLE',
        error: err.message,
      });
      return null;
    }
    if (err instanceof ForbiddenError) {
      res.status(403).json({ success: false, errorCode: err.code || 'FORBIDDEN', error: err.message });
      return null;
    }
    res.status(401).json({ success: false, errorCode: err?.code || 'UNAUTHORIZED', error: err?.message || 'Unauthorized' });
    return null;
  }

  const normalizedRole = (user.role || '').toUpperCase();
  if (
    (options.requireStaffActor && user.actorType !== 'STAFF') ||
    !options.allowedRoles.includes(normalizedRole)
  ) {
    res.status(403).json({
      success: false,
      errorCode: 'ROLE_UNAUTHORIZED',
      error: `Role '${user.role}' is not authorized for ${options.streamLabel}.`,
    });
    return null;
  }

  return user;
}

/**
 * Dedicated authentication middleware for Dairy Admin SSE streaming endpoints (/dairy-admin/events).
 * Rejects raw access tokens in URL query strings (400/401).
 */
export async function authenticateSseStream(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = await authenticateSseRequest(req, res, {
    expectedAudience: 'dairy-admin-sse',
    allowedRoles: DAIRY_ADMIN_SSE_ROLES,
    streamLabel: 'dairy admin SSE streaming',
  });
  if (!user) return;
  req.user = user;
  next();
}

/**
 * Dedicated authentication middleware for Super Admin SSE streaming endpoints (/super-admin/events).
 * Rejects raw access tokens in URL query strings and enforces platform staff roles + super-admin-sse audience.
 */
export async function authenticateSuperAdminSseStream(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await authenticateSseRequest(req, res, {
    expectedAudience: 'super-admin-sse',
    allowedRoles: SUPER_ADMIN_SSE_ROLES,
    requireStaffActor: true,
    streamLabel: 'super admin SSE streaming',
  });
  if (!user) return;
  req.user = user;
  next();
}

/**
 * Dedicated authentication middleware for Customer App SSE streaming endpoints (/customers/events).
 * Supports short-lived customer-sse tickets (web EventSource) or Bearer token header (React Native XHR/fetch).
 */
export async function authenticateCustomerSseStream(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await authenticateSseRequest(req, res, {
    expectedAudience: 'customer-sse',
    allowedRoles: CUSTOMER_SSE_ROLES,
    streamLabel: 'customer SSE streaming',
  });
  if (!user) return;
  req.user = user;
  next();
}
