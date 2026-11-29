import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { getStrictPaymentTenantDb } from '../../modules/payments/tenant-payment-context.js';
const router = Router();
router.get('/', authenticate, async (req, res, next) => {
    try {
        const customerId = req.user.userId;
        const organizationId = req.user.organizationId;
        if (!organizationId || tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.json({ success: true, count: 0, data: [] });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(`SELECT id, title, message, notification_type AS type, is_read AS read, created_at
       FROM customer_notifications
       WHERE customer_id = $1
       ORDER BY created_at DESC LIMIT 50;`, [customerId]);
        const notifs = result.rows.map((r) => ({
            id: r.id,
            title: r.title,
            message: r.message,
            type: r.type,
            read: Boolean(r.read),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }));
        res.json({ success: true, count: notifs.length, data: notifs });
    }
    catch (err) {
        next(err);
    }
});
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
router.post('/:id/read', authenticate, async (req, res, next) => {
    try {
        const id = String(req.params.id || '');
        const customerId = req.user.userId;
        const organizationId = req.user.organizationId;
        if (!UUID_REGEX.test(id)) {
            res.status(400).json({ success: false, error: 'Invalid notification ID format' });
            return;
        }
        if (!organizationId || tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.status(400).json({ success: false, error: 'Dairy tenant context is required' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const updateRes = await client.query(`UPDATE customer_notifications
       SET is_read = TRUE, read_at = NOW()
       WHERE id = $1 AND customer_id = $2
       RETURNING id;`, [id, customerId]);
        if (updateRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Notification not found' });
            return;
        }
        res.json({ success: true, message: 'Notification marked as read' });
    }
    catch (err) {
        next(err);
    }
});
export const notificationsRoutes = router;
//# sourceMappingURL=notifications.routes.js.map