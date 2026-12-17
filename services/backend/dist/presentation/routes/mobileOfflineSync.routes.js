import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/authenticate.js';
import { mobileOfflineSyncService } from '../../application/services/MobileOfflineSyncService.js';
import { BadRequestError } from '../../domain/errors/index.js';
const router = Router();
const OutboxEventItemSchema = z.object({
    eventId: z.string().min(1).max(120),
    idempotencyKey: z.string().min(4).max(255),
    aggregateType: z.string().min(1).max(80),
    aggregateId: z.string().min(1).max(160),
    operationType: z.enum(['CREATE', 'UPDATE', 'UPSERT', 'DELETE']),
    sequenceNumber: z.number().int().min(1),
    payload: z.record(z.string(), z.unknown()),
    expectedServerVersion: z.number().int().nullable().optional(),
    actorType: z.enum(['CUSTOMER', 'STAFF']),
    actorId: z.string().min(1).max(120),
    organizationId: z.string().uuid(),
    dairyId: z.string().uuid().nullable().optional(),
    centerId: z.string().uuid().nullable().optional(),
    deviceId: z.string().min(1).max(160),
});
const OutboxBatchSchema = z.object({
    events: z.array(OutboxEventItemSchema).min(1).max(50),
});
router.post('/batch', authenticate, async (req, res, next) => {
    try {
        const parsed = OutboxBatchSchema.safeParse(req.body);
        if (!parsed.success) {
            throw new BadRequestError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '), 'INVALID_OUTBOX_BATCH');
        }
        const outcome = await mobileOfflineSyncService.processBatch(req, parsed.data.events);
        if (outcome.httpStatus !== 200) {
            res.status(outcome.httpStatus).json({
                success: false,
                error: {
                    code: outcome.errorCode || 'OUTBOX_BATCH_FAILED',
                    message: outcome.errorMessage || 'Offline outbox batch rejected',
                },
                data: {
                    results: outcome.results,
                },
                timestamp: new Date().toISOString(),
            });
            return;
        }
        res.status(200).json({
            success: true,
            data: {
                results: outcome.results,
            },
            timestamp: new Date().toISOString(),
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/status', authenticate, async (req, res, next) => {
    try {
        const deviceId = typeof req.query.deviceId === 'string' && req.query.deviceId.trim()
            ? req.query.deviceId.trim()
            : undefined;
        const status = await mobileOfflineSyncService.getActorSyncStatus(req, deviceId);
        res.status(200).json({
            success: true,
            data: status,
            timestamp: new Date().toISOString(),
        });
    }
    catch (err) {
        next(err);
    }
});
export const mobileOfflineSyncRouter = router;
//# sourceMappingURL=mobileOfflineSync.routes.js.map