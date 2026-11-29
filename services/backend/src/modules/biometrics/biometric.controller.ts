// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// BIOMETRICS REST API CONTROLLER
// ==============================================================================

import type { Request, Response, NextFunction } from 'express';
import { UserRole } from '@dfarm/shared-types';
import { BiometricService } from './biometric.service.js';
import { ApiResponse } from '../../shared/response/api-response.js';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../../shared/errors/app-error.js';
import type { AuthContext } from '../../middleware/authenticate.js';
import {
  tenantDbManager,
  TenantDatabaseUnavailableError,
} from '../../infrastructure/database/TenantDatabaseManager.js';
import { hasPermission } from '../../presentation/middleware/authorize.js';

const TENANT_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class BiometricController {
  /**
   * Validates and resolves explicit tenant selection headers (`X-Dairy-Tenant-Id`,
   * `X-Dairy-Id`, `X-Organization-Id`) with strict consistency checks and platform
   * authorization verification before forwarding to BiometricService.
   */
  public static async resolveValidatedTenantOrganizationId(
    req: Request,
    authContext: AuthContext
  ): Promise<string | undefined> {
    const headerSources: Array<[string, unknown]> = [
      ['x-dairy-tenant-id', req.headers?.['x-dairy-tenant-id']],
      ['x-dairy-id', req.headers?.['x-dairy-id']],
      ['x-organization-id', req.headers?.['x-organization-id']],
    ];
    const explicitValues: string[] = [];

    for (const [headerName, rawValue] of headerSources) {
      if (rawValue === undefined) {
        continue;
      }
      if (Array.isArray(rawValue)) {
        const cleaned = rawValue.map((v) => String(v || '').trim()).filter(Boolean);
        if (cleaned.length === 0 || new Set(cleaned.map((v) => v.toLowerCase())).size > 1) {
          throw new BadRequestError(
            `Invalid or conflicting ${headerName} header`,
            'INVALID_TENANT_HEADER'
          );
        }
        explicitValues.push(cleaned[0]!);
      } else {
        const trimmed = String(rawValue).trim();
        if (!trimmed) {
          throw new BadRequestError(
            `Selected tenant header ${headerName} must not be empty`,
            'INVALID_TENANT_HEADER'
          );
        }
        explicitValues.push(trimmed);
      }
    }

    const auxSources = [
      req.body?.organizationId,
      req.body?.dairyId,
      req.query?.['organizationId'],
      req.query?.['dairyId'],
    ];
    for (const rawAux of auxSources) {
      if (typeof rawAux === 'string' && rawAux.trim().length > 0) {
        explicitValues.push(rawAux.trim());
      }
    }

    if (explicitValues.length === 0) {
      return undefined;
    }

    const distinctLower = new Set(explicitValues.map((v) => v.toLowerCase()));
    if (distinctLower.size > 1) {
      throw new ForbiddenError(
        'Conflicting tenant organization identifiers supplied',
        'CONFLICTING_TENANT_HEADER'
      );
    }

    const selectedOrgId = explicitValues[0]!;
    if (tenantDbManager.isPlatformFederationDairy(selectedOrgId)) {
      throw new ForbiddenError(
        'Platform federation organization cannot be selected for tenant biometric operations',
        'CONTROL_PLANE_TARGET_FORBIDDEN'
      );
    }
    if (!TENANT_UUID_REGEX.test(selectedOrgId)) {
      throw new BadRequestError(
        'Invalid selected tenant organization ID format',
        'INVALID_TENANT_HEADER'
      );
    }

    const role = String(authContext.role || '').trim().toUpperCase();
    if (role === UserRole.SUPER_ADMIN) {
      if (authContext.actorType !== 'STAFF' || !hasPermission(role, 'biometrics:manage')) {
        throw new ForbiddenError(
          'Explicit platform SUPER_ADMIN authorization is required for cross-tenant biometric selection',
          'SUPER_ADMIN_AUTHORIZATION_REQUIRED'
        );
      }

      const mapping = await tenantDbManager.resolveTenantMapping(selectedOrgId, {
        bypassCache: true,
      });
      if (!mapping) {
        throw new BadRequestError(
          `Selected tenant organization '${selectedOrgId}' does not exist or is not provisioned`,
          'INVALID_TENANT_HEADER'
        );
      }
      if (mapping.provisioningError?.startsWith('ORGANIZATION_INACTIVE:')) {
        throw new ForbiddenError(
          `Selected tenant organization '${selectedOrgId}' is inactive`,
          'TENANT_ORGANIZATION_INACTIVE'
        );
      }
      if (mapping.provisioningStatus !== 'ACTIVE') {
        throw new TenantDatabaseUnavailableError(
          selectedOrgId,
          mapping.provisioningStatus,
          mapping.provisioningError
        );
      }
      if (
        mapping.databaseName &&
        (mapping.databaseName.toLowerCase() === 'postgres' ||
          mapping.databaseName.toLowerCase() === 'dfarm_control_plane')
      ) {
        throw new ForbiddenError(
          'Control-plane database cannot be selected as an operational biometric tenant',
          'CONTROL_PLANE_TARGET_FORBIDDEN'
        );
      }

      return mapping.dairyId;
    }

    if (role === 'PLATFORM_OPERATOR') {
      throw new ForbiddenError(
        'PLATFORM_OPERATOR is not authorized to select operational dairy tenants',
        'FORBIDDEN_PLATFORM_ROLE'
      );
    }

    const actorOrgId = typeof authContext.organizationId === 'string' ? authContext.organizationId.trim() : '';
    if (!actorOrgId || actorOrgId.toLowerCase() !== selectedOrgId.toLowerCase()) {
      throw new ForbiddenError(
        'Cross-organization access is strictly prohibited',
        'CROSS_ORGANIZATION_ACCESS_DENIED'
      );
    }
    return selectedOrgId;
  }

  /**
   * POST /api/v1/customers/:customerId/face-enroll
   */
  public static async enrollFace(req: Request, res: Response, next: NextFunction): Promise<Response | void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const { customerId } = req.params as { customerId: string };
      const selectedOrganizationId = await BiometricController.resolveValidatedTenantOrganizationId(
        req,
        req.auth
      );
      const result = await BiometricService.enrollCustomerFace(
        customerId,
        req.body,
        req.auth,
        selectedOrganizationId
      );
      return ApiResponse.success(res, result, 201);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/customers/:customerId/face-status
   */
  public static async getFaceStatus(req: Request, res: Response, next: NextFunction): Promise<Response | void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const { customerId } = req.params as { customerId: string };
      const selectedOrganizationId = await BiometricController.resolveValidatedTenantOrganizationId(
        req,
        req.auth
      );
      const result = await BiometricService.getCustomerFaceStatus(
        customerId,
        req.auth,
        selectedOrganizationId
      );
      return ApiResponse.success(res, result, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/customers/:customerId/face-revoke
   */
  public static async revokeFace(req: Request, res: Response, next: NextFunction): Promise<Response | void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const { customerId } = req.params as { customerId: string };
      const selectedOrganizationId = await BiometricController.resolveValidatedTenantOrganizationId(
        req,
        req.auth
      );
      const result = await BiometricService.revokeCustomerFace(
        customerId,
        req.body,
        req.auth,
        selectedOrganizationId
      );
      return ApiResponse.success(res, result, 200);
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/identity/face-models
   */
  public static async listModels(req: Request, res: Response, next: NextFunction): Promise<Response | void> {
    try {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication required', 'UNAUTHORIZED');
      }
      const selectedOrganizationId = await BiometricController.resolveValidatedTenantOrganizationId(
        req,
        req.auth
      );
      const result = await BiometricService.listModels(req.auth, selectedOrganizationId);
      return ApiResponse.success(res, result, 200);
    } catch (err) {
      next(err);
    }
  }
}
