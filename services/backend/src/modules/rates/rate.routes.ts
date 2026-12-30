// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// MILK RATE MANAGEMENT & PRICING ROUTES (PHASE 11)
// ==============================================================================

import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { RateService } from './rate.service.js';
import { authenticate } from '../../middleware/authenticate.js';
import { requirePermission } from '../../middleware/authorize.js';
import { validateRequest } from '../../middleware/validate-request.js';
import { ApiResponse } from '../../shared/response/api-response.js';
import { SYNTHETIC_FALLBACK_CENTER_ID } from '../../infrastructure/database/tenant-mirror.js';
import { MilkCategory, UserRole } from '@dfarm/shared-types';
import { ForbiddenError } from '../../shared/errors/app-error.js';
import {
  CreateRateChartSchema,
  CreateRateVersionSchema,
  RateMatrixSubmissionSchema,
  RateCalculationRequestSchema,
  RatePreviewCalculationSchema,
} from '@dfarm/shared-validation';
import { z } from 'zod';

export const rateRouter = Router();

rateRouter.use(authenticate);
rateRouter.use((req: Request, _res: Response, next: NextFunction): void => {
  if (req.auth?.role === UserRole.MILK_BUYER) {
    return next(
      new ForbiddenError('Milk Buyer accounts cannot access dairy rate management endpoints.', 'STAFF_OR_FARMER_REQUIRED')
    );
  }
  next();
});

const RateChartIdParamSchema = z.object({
  rateChartId: z.string().uuid('Rate Chart ID must be a valid UUID'),
});

const RateVersionIdParamSchema = z.object({
  rateChartId: z.string().uuid('Rate Chart ID must be a valid UUID'),
  versionId: z.string().uuid('Version ID must be a valid UUID'),
});

// 1. GET /api/v1/rates/active - Get currently applicable rate chart version
rateRouter.get('/active', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const rawCenterId = (req.query['centerId'] as string) || req.auth?.primaryCenterId || '';
    const centerId = rawCenterId.trim() === SYNTHETIC_FALLBACK_CENTER_ID ? '' : rawCenterId.trim();
    const organizationId = req.auth?.organizationId || '';
    const milkCategory = (req.query['milkCategory'] as string) as MilkCategory;
    const businessDate = req.query['businessDate'] as string | undefined;

    const version = await RateService.getActiveRateVersion(centerId, organizationId, milkCategory, businessDate);
    ApiResponse.success(res, version);
  } catch (err) {
    next(err);
  }
});

// 1b. GET & POST /api/v1/rates/sync - Complete Authoritative Rate Matrix Delivery (Prompt 4 & 5.2.1)
export const handleRateSync = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const userOrgId = req.auth?.organizationId || req.user?.organizationId;
    if (!userOrgId) {
      res.status(401).json({ success: false, error: 'Authenticated organization context is required' });
      return;
    }

    const requestedOrgId =
      (req.headers['x-dairy-tenant-id'] as string) ||
      (req.headers['x-dairy-id'] as string) ||
      (req.headers['x-organization-id'] as string) ||
      (req.body?.organizationId as string) ||
      (req.body?.dairyId as string) ||
      (req.query['organizationId'] as string) ||
      (req.query['dairyId'] as string);

    if (requestedOrgId && requestedOrgId.trim().toLowerCase() !== userOrgId.trim().toLowerCase()) {
      res.status(403).json({ success: false, error: 'Cross-tenant rate access forbidden: Organization ID mismatch' });
      return;
    }

    const rawScope = (
      req.body?.scope ||
      req.query['scope'] ||
      req.headers['x-rate-scope']
    ) as string | undefined;

    if (!rawScope || typeof rawScope !== 'string' || !rawScope.trim()) {
      res.status(400).json({
        success: false,
        error: 'Explicit rate scope ("ORGANIZATION_WIDE" | "CENTER_SPECIFIC") is required. Missing centerId never implies organization-wide.',
      });
      return;
    }

    const scope = rawScope.trim();
    if (scope !== 'ORGANIZATION_WIDE' && scope !== 'CENTER_SPECIFIC') {
      res.status(400).json({
        success: false,
        error: 'Invalid rate scope: must be "ORGANIZATION_WIDE" or "CENTER_SPECIFIC"',
      });
      return;
    }

    const explicitCenterId = (
      (req.body?.centerId as string) ||
      (req.query['centerId'] as string) ||
      (req.headers['x-center-id'] as string) ||
      ''
    ).trim();

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (scope === 'ORGANIZATION_WIDE') {
      if (explicitCenterId.length > 0) {
        res.status(400).json({
          success: false,
          error: 'Contradictory scope: centerId cannot be provided for ORGANIZATION_WIDE rate scope',
        });
        return;
      }
    } else if (scope === 'CENTER_SPECIFIC') {
      if (!explicitCenterId) {
        res.status(400).json({
          success: false,
          error: 'Missing centerId: centerId is required for CENTER_SPECIFIC rate scope',
        });
        return;
      }
      if (!uuidRegex.test(explicitCenterId)) {
        res.status(400).json({
          success: false,
          error: 'Invalid centerId UUID format',
        });
        return;
      }
    }

    const callerRole = String(req.auth?.role || req.user?.role || '').trim().toUpperCase();
    const isOrgWideCaller =
      callerRole === 'SUPER_ADMIN' ||
      callerRole === 'DAIRY_OWNER' ||
      callerRole === 'DAIRY_ADMIN' ||
      callerRole === 'PRIMARY_DAIRY_ADMIN';

    const callerCenterIds: string[] = [
      ...(Array.isArray(req.auth?.centerIds) ? req.auth.centerIds : []),
      ...(req.auth?.primaryCenterId ? [req.auth.primaryCenterId] : []),
      ...(req.auth?.centerId ? [req.auth.centerId] : []),
      ...(req.user?.centerId ? [req.user.centerId] : []),
      ...(Array.isArray((req.auth as any)?.assignedCenters) ? (req.auth as any).assignedCenters : []),
    ]
      .filter(Boolean)
      .map((c) => c.trim().toLowerCase());

    if (scope === 'CENTER_SPECIFIC' && !isOrgWideCaller) {
      if (explicitCenterId.toLowerCase() !== SYNTHETIC_FALLBACK_CENTER_ID && !callerCenterIds.includes(explicitCenterId.toLowerCase())) {
        res.status(403).json({
          success: false,
          error: 'Cross-centre rate access forbidden: caller is not assigned to requested centerId',
        });
        return;
      }
    }

    const organizationId = userOrgId;
    const targetCenterId = scope === 'CENTER_SPECIFIC' ? explicitCenterId : null;
    const businessDate = (req.body?.businessDate as string) || (req.query['businessDate'] as string) || undefined;
    const includeOrgWide =
      req.query['includeOrgWide'] === 'true' ||
      req.body?.includeOrgWide === true ||
      req.headers['x-rate-fallback-org-wide'] === 'true';

    const payload = await RateService.getSyncRateCharts(
      organizationId,
      targetCenterId,
      businessDate,
      scope,
      includeOrgWide
    );

    // Strict ambiguous metadata verification
    for (const chart of payload.charts) {
      if (scope === 'ORGANIZATION_WIDE') {
        if (chart.centerScope !== 'ORGANIZATION_WIDE' || chart.centerId !== null) {
          res.status(500).json({
            success: false,
            error: 'Ambiguous chart metadata: server returned center-specific chart for ORGANIZATION_WIDE scope',
          });
          return;
        }
      } else if (scope === 'CENTER_SPECIFIC') {
        const isExactCenter =
          chart.centerScope === 'CENTER_SPECIFIC' &&
          Boolean(chart.centerId) &&
          chart.centerId!.toLowerCase() === explicitCenterId.toLowerCase();
        const isAllowedOrgFallback =
          includeOrgWide &&
          chart.centerScope === 'ORGANIZATION_WIDE' &&
          chart.centerId === null;
        if (!isExactCenter && !isAllowedOrgFallback) {
          res.status(500).json({
            success: false,
            error: 'Ambiguous chart metadata: server returned mismatched center chart for CENTER_SPECIFIC scope',
          });
          return;
        }
      }
    }

    // Cryptographic SHA-256 ETag over tenant, center, scope, active measurement config, metadata, formula factors, policy snapshot, and grid cells
    const mc = payload.measurementConfig;
    const hashInput = JSON.stringify({
      organizationId,
      centerId: payload.centerId,
      scope,
      measurementConfig: mc
        ? {
            id: mc.id ?? null,
            organizationId: mc.organizationId ?? organizationId,
            centerId: mc.centerId ?? null,
            versionNumber: mc.versionNumber ?? 1,
            source: mc.source ?? null,
            pricingAxesMode: mc.pricingAxesMode,
            fatEnabled: mc.fatEnabled,
            fatRequired: mc.fatRequired,
            fatUsedForRate: mc.fatUsedForRate,
            snfEnabled: mc.snfEnabled,
            snfRequired: mc.snfRequired,
            snfUsedForRate: mc.snfUsedForRate,
            degreeEnabled: mc.degreeEnabled,
            degreeRequired: mc.degreeRequired,
            degreeUsedForRate: mc.degreeUsedForRate,
            morningShiftStartHour: mc.morningShiftStartHour,
            morningShiftEndHour: mc.morningShiftEndHour,
            eveningShiftStartHour: mc.eveningShiftStartHour ?? 16,
            eveningShiftEndHour: mc.eveningShiftEndHour ?? 23,
            fatMin: mc.fatMin ?? null,
            fatMax: mc.fatMax ?? null,
            snfMin: mc.snfMin ?? null,
            snfMax: mc.snfMax ?? null,
            degreeMin: mc.degreeMin ?? null,
            degreeMax: mc.degreeMax ?? null,
            updatedAt: mc.updatedAt ?? null,
          }
        : null,
      charts: payload.charts.map((c: any) => ({
        chartId: c.chartId,
        versionId: c.versionId,
        versionNumber: c.versionNumber,
        centerScope: c.centerScope,
        centerId: c.centerId,
        pricingType: c.pricingType,
        axesMode: c.axesMode,
        effectiveFrom: c.effectiveFrom,
        effectiveTo: c.effectiveTo,
        baseRate: c.baseRate,
        baseFat: c.baseFat,
        baseSnf: c.baseSnf,
        baseDegree: c.baseDegree ?? null,
        fatFactor: c.fatFactor,
        snfFactor: c.snfFactor,
        degreeFactor: c.degreeFactor ?? null,
        fatMin: c.fatMin,
        fatMax: c.fatMax,
        snfMin: c.snfMin,
        snfMax: c.snfMax,
        degreeMin: c.degreeMin ?? null,
        degreeMax: c.degreeMax ?? null,
        formulaDefinition: c.formulaDefinition ?? null,
        globalPolicySnapshot: c.globalPolicySnapshot ?? null,
        cells: c.cells,
      })),
    });
    // Cryptographic SHA-256 ETag (64 hex characters)
    const digest = crypto.createHash('sha256').update(hashInput).digest('hex');
    const etag = `"${digest}"`;

    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache, must-revalidate');

    const ifNoneMatchRaw = req.headers['if-none-match'];
    if (ifNoneMatchRaw) {
      const tags = String(ifNoneMatchRaw)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (tags.includes('*') || tags.includes(etag) || tags.includes(`W/${etag}`)) {
        res.status(304).end();
        return;
      }
    }

    res.json({
      success: true,
      data: payload,
    });
  } catch (err) {
    next(err);
  }
};

rateRouter.get('/sync', handleRateSync);
rateRouter.post('/sync', handleRateSync);

// 2. POST /api/v1/rates/calculate - Authoritative backend calculation
rateRouter.post(
  '/calculate',
  validateRequest({ body: RateCalculationRequestSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { centerId, milkCategory, fat, snf, degree, netWeight, quantity, measurementUnit, businessDate, versionId } = req.body;
      const organizationId = req.auth?.organizationId || '';
      const weight = Number(netWeight ?? quantity);

      const result = await RateService.calculateRate(
        centerId || req.auth?.primaryCenterId,
        organizationId,
        milkCategory as MilkCategory,
        Number(fat),
        snf !== undefined && snf !== null ? Number(snf) : null,
        weight,
        versionId,
        businessDate,
        measurementUnit,
        degree !== undefined && degree !== null ? Number(degree) : null
      );
      ApiResponse.success(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 3. GET /api/v1/rates - List all rate charts for organization
rateRouter.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const organizationId = req.auth?.organizationId || '';
    const centerId = req.query['centerId'] as string | undefined;
    const milkCategory = req.query['milkCategory'] as MilkCategory | undefined;

    const charts = await RateService.listRateCharts(organizationId, centerId, milkCategory);
    ApiResponse.success(res, charts);
  } catch (err) {
    next(err);
  }
});

// 4. POST /api/v1/rates - Create a new rate chart
rateRouter.post(
  '/',
  requirePermission('CREATE_RATE_CHART', 'rate_charts:manage'),
  validateRequest({ body: CreateRateChartSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const chart = await RateService.createRateChart(
        organizationId,
        req.body,
        req.auth?.userId || ''
      );
      ApiResponse.created(res, chart);
    } catch (err) {
      next(err);
    }
  }
);

// 5. GET /api/v1/rates/:rateChartId - Get rate chart details
rateRouter.get(
  '/:rateChartId',
  validateRequest({ params: RateChartIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const chart = await RateService.getRateChartById(req.params['rateChartId'] as string, organizationId);
      ApiResponse.success(res, chart);
    } catch (err) {
      next(err);
    }
  }
);

// 6. GET /api/v1/rates/:rateChartId/versions - List all versions of rate chart
rateRouter.get(
  '/:rateChartId/versions',
  validateRequest({ params: RateChartIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const versions = await RateService.listRateChartVersions(req.params['rateChartId'] as string, organizationId);
      ApiResponse.success(res, versions);
    } catch (err) {
      next(err);
    }
  }
);

// 7. POST /api/v1/rates/:rateChartId/versions - Create a new version for rate chart
rateRouter.post(
  '/:rateChartId/versions',
  requirePermission('CREATE_RATE_CHART', 'rate_charts:manage'),
  validateRequest({ params: RateChartIdParamSchema, body: CreateRateVersionSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const version = await RateService.createRateChartVersion(
        req.params['rateChartId'] as string,
        organizationId,
        req.body,
        req.auth?.userId || ''
      );
      ApiResponse.created(res, version);
    } catch (err) {
      next(err);
    }
  }
);

// 8. GET /api/v1/rates/:rateChartId/versions/:versionId - Get specific version with matrix cells
rateRouter.get(
  '/:rateChartId/versions/:versionId',
  validateRequest({ params: RateVersionIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const version = await RateService.getRateChartVersion(
        req.params['rateChartId'] as string,
        req.params['versionId'] as string,
        organizationId
      );
      ApiResponse.success(res, version);
    } catch (err) {
      next(err);
    }
  }
);

// 9. PUT /api/v1/rates/:rateChartId/versions/:versionId/matrix - Configure matrix cells for draft version
rateRouter.put(
  '/:rateChartId/versions/:versionId/matrix',
  requirePermission('EDIT_RATE_CHART', 'rate_charts:manage'),
  validateRequest({ params: RateVersionIdParamSchema, body: RateMatrixSubmissionSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const result = await RateService.updateMatrixCells(
        req.params['rateChartId'] as string,
        req.params['versionId'] as string,
        organizationId,
        req.body.cells,
        req.auth?.userId || ''
      );
      ApiResponse.success(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 10. POST /api/v1/rates/:rateChartId/versions/:versionId/preview - Preview rate calculation against version
rateRouter.post(
  '/:rateChartId/versions/:versionId/preview',
  validateRequest({ params: RateVersionIdParamSchema, body: RatePreviewCalculationSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await RateService.previewCalculation(
        req.params['rateChartId'] as string,
        req.params['versionId'] as string,
        req.body,
        req.auth?.organizationId
      );
      ApiResponse.success(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 11. POST /api/v1/rates/:rateChartId/versions/:versionId/submit - Submit version for approval
rateRouter.post(
  '/:rateChartId/versions/:versionId/submit',
  requirePermission('SUBMIT_RATE_CHART', 'rate_charts:manage'),
  validateRequest({ params: RateVersionIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const result = await RateService.submitForApproval(
        req.params['rateChartId'] as string,
        req.params['versionId'] as string,
        organizationId,
        req.auth?.userId || ''
      );
      ApiResponse.success(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 12. POST /api/v1/rates/:rateChartId/versions/:versionId/approve - Approve rate version (Checker only)
rateRouter.post(
  '/:rateChartId/versions/:versionId/approve',
  requirePermission('APPROVE_RATE_CHART', 'rate_charts:manage'),
  validateRequest({ params: RateVersionIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const result = await RateService.approveVersion(
        req.params['rateChartId'] as string,
        req.params['versionId'] as string,
        organizationId,
        req.auth?.userId || ''
      );
      ApiResponse.success(res, result);
    } catch (err) {
      next(err);
    }
  }
);

// 13. POST /api/v1/rates/:rateChartId/versions/:versionId/publish - Publish rate version (Publisher only)
rateRouter.post(
  '/:rateChartId/versions/:versionId/publish',
  requirePermission('PUBLISH_RATE_CHART', 'rate_charts:manage'),
  validateRequest({ params: RateVersionIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizationId = req.auth?.organizationId || '';
      const result = await RateService.publishVersion(
        req.params['rateChartId'] as string,
        req.params['versionId'] as string,
        organizationId,
        req.auth?.userId || ''
      );
      ApiResponse.success(res, result);
    } catch (err) {
      next(err);
    }
  }
);
