import { Router } from 'express';
import { z } from 'zod';
import { buyerPaymentService } from '../../application/services/BuyerPaymentService.js';
const router = Router();
const WebhookPayloadSchema = z.object({
    eventId: z.string().trim().min(2).max(128),
    eventType: z.string().trim().min(2).max(80),
    providerOrderRef: z.string().trim().min(2).max(128),
    providerPaymentRef: z.string().trim().max(128).optional().nullable(),
    amount: z.number().finite().positive(),
    currency: z.string().trim().length(3),
    outcome: z.enum(['CAPTURED', 'FAILED']),
});
router.post('/', async (req, res, next) => {
    try {
        const rawBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
        const signature = String(req.headers['x-dfarm-payment-signature'] || '');
        buyerPaymentService.verifyWebhookSignature(rawBody, signature);
        const parsed = WebhookPayloadSchema.parse(typeof req.body === 'string' ? JSON.parse(req.body) : req.body);
        const provider = buyerPaymentService.getProviderConfig().provider || 'EXTERNAL';
        const result = await buyerPaymentService.processVerifiedWebhook({
            provider,
            eventId: parsed.eventId,
            eventType: parsed.eventType,
            rawBody,
            providerOrderRef: parsed.providerOrderRef,
            providerPaymentRef: parsed.providerPaymentRef,
            amount: parsed.amount,
            currency: parsed.currency,
            outcome: parsed.outcome,
        });
        res.status(200).json({ success: true, data: result });
    }
    catch (err) {
        next(err);
    }
});
export const buyerPaymentWebhookRoutes = router;
export default router;
//# sourceMappingURL=buyer-payment-webhook.routes.js.map