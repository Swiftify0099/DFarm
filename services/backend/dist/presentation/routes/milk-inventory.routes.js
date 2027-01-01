import crypto from 'node:crypto';
import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { requirePermission } from '../middleware/authorize.js';
import { createStrictTenantMiddleware } from '../../modules/shared/strict-tenant-context.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { resolveStaffCenterScope } from '../middleware/centerScope.js';
import { milkInventoryService, } from '../../application/services/MilkInventoryService.js';
export const milkInventoryRoutes = Router();
milkInventoryRoutes.use(authenticate);
milkInventoryRoutes.use(createStrictTenantMiddleware());
function toActor(req) {
    return {
        userId: String(req.user?.userId || ''),
        role: req.user?.role ?? null,
        actorType: req.user?.actorType ?? null,
        centerId: req.user?.centerId ?? null,
        centerIds: req.user?.centerIds ?? undefined,
    };
}
function resolveOrgId(req) {
    return String(req.auth?.organizationId || req.user?.organizationId || '');
}
async function resolveInventoryReadScope(req, organizationId) {
    const db = await tenantDbManager.getStrictTenantDb(organizationId);
    const requestedCenterId = req.query['centerId']?.trim() || undefined;
    const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
        String(req.query['scope'] || '').toUpperCase() === 'ALL';
    return resolveStaffCenterScope(req, {
        organizationId,
        db,
        requestedCenterId,
        requestedAll,
        allowSuperAdmin: false,
        requiredOrgPermissions: ['dispatch:read', 'dispatch:manage', 'sales:retail', 'sales:read', 'reports:dairy_read', 'collections:intake', 'billing:manage'],
        requiredCenterPermissions: ['dispatch:read', 'dispatch:manage', 'sales:retail', 'sales:read', 'reports:dairy_read', 'collections:intake', 'billing:manage'],
    });
}
milkInventoryRoutes.get('/tanks', requirePermission('dispatch:read', 'dispatch:manage', 'sales:retail', 'sales:read', 'reports:dairy_read', 'collections:intake'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const scope = await resolveInventoryReadScope(req, organizationId);
        const tanks = await milkInventoryService.listTanks(organizationId, {
            centerId: scope.effectiveCenterId ?? undefined,
            allowedCenterIds: scope.isOrganizationWide ? undefined : scope.allowedCenterIds,
            unit: req.query['unit'],
            includeInactive: req.query['includeInactive'] === 'true',
        });
        res.json({ success: true, count: tanks.length, data: tanks });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.post('/tanks', requirePermission('dispatch:manage', 'settings:manage', 'sales:retail'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const tank = await milkInventoryService.createTank(organizationId, toActor(req), {
            centerId: req.body?.centerId || req.user?.centerId || '',
            tankCode: req.body?.tankCode,
            tankName: req.body?.tankName,
            tankType: req.body?.tankType,
            milkCategory: req.body?.milkCategory,
            measurementUnit: req.body?.measurementUnit,
            capacityQuantity: Number(req.body?.capacityQuantity),
        });
        res.status(201).json({ success: true, data: tank });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.post('/tanks/:tankId/receive', requirePermission('dispatch:manage', 'sales:retail', 'collections:intake'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
            ? req.body.idempotencyKey.trim()
            : `RCV-${crypto.randomUUID()}`;
        const outcome = await milkInventoryService.receiveFromCollections(organizationId, toActor(req), {
            idempotencyKey,
            tankId: String(req.params['tankId']),
            collectionIds: Array.isArray(req.body?.collectionIds) ? req.body.collectionIds : undefined,
            businessDate: req.body?.businessDate,
            shiftType: req.body?.shiftType,
            milkCategory: req.body?.milkCategory,
            temperatureCelsius: req.body?.temperatureCelsius != null ? Number(req.body.temperatureCelsius) : null,
            notes: req.body?.notes,
        });
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            isIdempotentReplay: outcome.isReplay,
            data: outcome,
        });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.post('/transfers', requirePermission('dispatch:manage', 'sales:retail'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
            ? req.body.idempotencyKey.trim()
            : `TRF-${crypto.randomUUID()}`;
        const outcome = await milkInventoryService.transferBetweenTanks(organizationId, toActor(req), {
            idempotencyKey,
            sourceTankId: req.body?.sourceTankId,
            destinationTankId: req.body?.destinationTankId,
            sourceBatchId: req.body?.sourceBatchId,
            quantity: Number(req.body?.quantity),
            reason: req.body?.reason,
        });
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            isIdempotentReplay: outcome.isReplay,
            data: outcome,
        });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.post('/wastage-quality', requirePermission('dispatch:manage', 'sales:retail', 'collections:intake'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
            ? req.body.idempotencyKey.trim()
            : `WQ-${crypto.randomUUID()}`;
        const outcome = await milkInventoryService.recordWastageOrQualityAction(organizationId, toActor(req), {
            idempotencyKey,
            tankId: req.body?.tankId,
            batchId: req.body?.batchId,
            actionType: req.body?.actionType,
            quantity: Number(req.body?.quantity),
            reason: req.body?.reason,
        });
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            isIdempotentReplay: outcome.isReplay,
            data: outcome,
        });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.post('/verify', requirePermission('dispatch:manage', 'reports:dairy_read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const idempotencyKey = typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
            ? req.body.idempotencyKey.trim()
            : `VER-${crypto.randomUUID()}`;
        const outcome = await milkInventoryService.recordPhysicalVerification(organizationId, toActor(req), {
            idempotencyKey,
            tankId: req.body?.tankId,
            physicalObservedQuantity: Number(req.body?.physicalObservedQuantity),
            reason: req.body?.reason,
        });
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            isIdempotentReplay: outcome.isReplay,
            data: outcome,
        });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.post('/movements/:movementId/reverse', requirePermission('dispatch:manage', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const outcome = await milkInventoryService.reverseMovement(organizationId, toActor(req), {
            movementId: String(req.params['movementId']),
            reason: req.body?.reason,
            idempotencyKey: req.body?.idempotencyKey,
        });
        res.status(201).json({ success: true, data: outcome });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.get('/batches', requirePermission('dispatch:read', 'dispatch:manage', 'sales:retail', 'sales:read', 'reports:dairy_read'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const scope = await resolveInventoryReadScope(req, organizationId);
        const batches = await milkInventoryService.listBatches(organizationId, {
            tankId: req.query['tankId'],
            centerId: scope.effectiveCenterId ?? undefined,
            allowedCenterIds: scope.isOrganizationWide ? undefined : scope.allowedCenterIds,
            qualityStatus: req.query['qualityStatus'],
            limit: req.query['limit'] ? Number(req.query['limit']) : undefined,
        });
        res.json({ success: true, count: batches.length, data: batches });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.get('/movements', requirePermission('dispatch:read', 'dispatch:manage', 'sales:retail', 'sales:read', 'reports:dairy_read'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const scope = await resolveInventoryReadScope(req, organizationId);
        const movements = await milkInventoryService.listMovements(organizationId, {
            tankId: req.query['tankId'],
            centerId: scope.effectiveCenterId ?? undefined,
            allowedCenterIds: scope.isOrganizationWide ? undefined : scope.allowedCenterIds,
            movementType: req.query['movementType'],
            limit: req.query['limit'] ? Number(req.query['limit']) : undefined,
        });
        res.json({ success: true, count: movements.length, data: movements });
    }
    catch (err) {
        next(err);
    }
});
milkInventoryRoutes.get('/reconciliation', requirePermission('dispatch:read', 'dispatch:manage', 'reports:dairy_read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveOrgId(req);
        const scope = await resolveInventoryReadScope(req, organizationId);
        const summary = await milkInventoryService.getReconciliationSummary(organizationId, scope.effectiveCenterId ?? undefined, scope.isOrganizationWide ? undefined : scope.allowedCenterIds);
        res.json({ success: true, data: summary });
    }
    catch (err) {
        next(err);
    }
});
//# sourceMappingURL=milk-inventory.routes.js.map