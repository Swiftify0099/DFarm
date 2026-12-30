import { db } from '../../infrastructure/database/PostgresPool.js';
import { logger } from '../../shared/logger/index.js';
export class BuyerNotificationService {
    /**
     * Durable, idempotent in-app notification outbox insert.
     * Never claims SMS/push delivery unless a verified provider confirms it.
     */
    async emit(input) {
        try {
            const res = await db.query(`INSERT INTO buyer_notification_outbox (
           dedupe_key, recipient_type, recipient_org_id, recipient_buyer_membership_id,
           event_type, title, message, payload_json, delivery_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'IN_APP_STORED')
         ON CONFLICT (dedupe_key) DO NOTHING
         RETURNING id;`, [
                input.dedupeKey.slice(0, 160),
                input.recipientType,
                input.recipientOrgId || null,
                input.recipientBuyerMembershipId || null,
                input.eventType.slice(0, 64),
                input.title.slice(0, 160),
                input.message,
                JSON.stringify(input.payload || {}),
            ]);
            return { created: res.rows.length > 0 };
        }
        catch (err) {
            logger.warn({ err: err?.message, eventType: input.eventType }, 'Buyer notification outbox write failed');
            return { created: false };
        }
    }
    async listForBuyer(buyerMembershipId) {
        const res = await db.query(`SELECT id, event_type, title, message, is_read, payload_json, created_at
       FROM buyer_notification_outbox
       WHERE recipient_type = 'BUYER' AND recipient_buyer_membership_id = $1
       ORDER BY created_at DESC
       LIMIT 50;`, [buyerMembershipId]);
        return res.rows.map((r) => ({
            id: r.id,
            type: r.event_type,
            title: r.title,
            message: r.message,
            read: Boolean(r.is_read),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }));
    }
    async markReadForBuyer(buyerMembershipId, notificationId) {
        const res = await db.query(`UPDATE buyer_notification_outbox
       SET is_read = TRUE, read_at = NOW()
       WHERE id = $1 AND recipient_type = 'BUYER' AND recipient_buyer_membership_id = $2
       RETURNING id;`, [notificationId, buyerMembershipId]);
        return res.rows.length > 0;
    }
    async listForDairy(organizationId) {
        const res = await db.query(`SELECT id, event_type, title, message, is_read, payload_json, created_at
       FROM buyer_notification_outbox
       WHERE recipient_type = 'DAIRY_ADMIN' AND recipient_org_id = $1
       ORDER BY created_at DESC
       LIMIT 50;`, [organizationId]);
        return res.rows.map((r) => ({
            id: r.id,
            eventType: r.event_type,
            title: r.title,
            message: r.message,
            isRead: Boolean(r.is_read),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }));
    }
    async listForPlatform() {
        const res = await db.query(`SELECT id, event_type, title, message, is_read, payload_json, created_at
       FROM buyer_notification_outbox
       WHERE recipient_type = 'PLATFORM_ADMIN' AND recipient_org_id IS NULL
       ORDER BY created_at DESC
       LIMIT 50;`);
        return res.rows.map((r) => ({
            id: r.id,
            eventType: r.event_type,
            title: r.title,
            message: r.message,
            isRead: Boolean(r.is_read),
            createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        }));
    }
}
export const buyerNotificationService = new BuyerNotificationService();
//# sourceMappingURL=BuyerNotificationService.js.map