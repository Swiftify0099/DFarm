import crypto from 'node:crypto';
import { roundHalfUp, } from '@dfarm/shared-types';
import { db } from '../../infrastructure/database/PostgresPool.js';
import { AppError, BadRequestError, ConflictError, NotFoundError, UnauthorizedError, } from '../../shared/errors/app-error.js';
import { buyerNotificationService } from './BuyerNotificationService.js';
/**
 * Provider-agnostic Buyer Payment & Webhook Verification Service.
 *
 * IMPORTANT: No payment gateway SDK (Razorpay/Stripe/Cashfree/PhonePe) is installed
 * or configured in this repository. Online payment stays truthfully unavailable
 * (HTTP 503 PAYMENT_PROVIDER_NOT_CONFIGURED) until real BUYER_PAYMENT_PROVIDER and
 * BUYER_PAYMENT_WEBHOOK_SECRET credentials are provisioned. Never fabricates payment success.
 */
export class BuyerPaymentService {
    getProviderConfig() {
        const provider = String(process.env.BUYER_PAYMENT_PROVIDER || '').trim().toUpperCase();
        const secret = String(process.env.BUYER_PAYMENT_WEBHOOK_SECRET || '').trim();
        const configured = Boolean(provider && secret && secret.length >= 16);
        return {
            configured,
            provider: configured ? provider : null,
            webhookSecret: configured ? secret : null,
        };
    }
    isOnlinePaymentConfigured() {
        return this.getProviderConfig().configured;
    }
    getAvailablePaymentMethods(params) {
        const onlineCfg = this.getProviderConfig();
        return [
            {
                method: 'COD',
                available: params.allSellersSupportCod,
                reason: params.allSellersSupportCod
                    ? null
                    : 'Cash on Delivery is not enabled for every seller in this checkout.',
            },
            {
                method: 'ONLINE',
                available: onlineCfg.configured && params.allSellersSupportOnline,
                reason: !onlineCfg.configured
                    ? 'Online payment gateway is not configured on this server (missing BUYER_PAYMENT_PROVIDER / BUYER_PAYMENT_WEBHOOK_SECRET).'
                    : !params.allSellersSupportOnline
                        ? 'Online payment is not enabled for every seller in this checkout.'
                        : null,
            },
        ];
    }
    verifyWebhookSignature(rawBody, signatureHeader) {
        const cfg = this.getProviderConfig();
        if (!cfg.configured || !cfg.webhookSecret) {
            throw new AppError('Payment webhook handler is not configured.', 503, 'PAYMENT_PROVIDER_NOT_CONFIGURED');
        }
        const provided = String(signatureHeader || '').trim();
        if (!provided) {
            throw new UnauthorizedError('Missing payment webhook signature.', 'INVALID_WEBHOOK_SIGNATURE');
        }
        const expected = crypto
            .createHmac('sha256', cfg.webhookSecret)
            .update(rawBody, 'utf8')
            .digest('hex');
        const a = Buffer.from(provided);
        const b = Buffer.from(expected);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            throw new UnauthorizedError('Invalid payment webhook signature.', 'INVALID_WEBHOOK_SIGNATURE');
        }
    }
    /**
     * Processes a signature-verified webhook event with replay protection,
     * exact amount/currency validation, and late-payment-after-expiry refusal.
     */
    async processVerifiedWebhook(params) {
        const payloadSha = crypto.createHash('sha256').update(params.rawBody, 'utf8').digest('hex');
        const providerKey = params.provider.toUpperCase();
        const existingEvt = await db.query(`SELECT id FROM buyer_webhook_events WHERE provider = $1 AND event_id = $2 LIMIT 1;`, [providerKey, params.eventId]);
        if (existingEvt.rows.length > 0) {
            return { duplicate: true, status: 'DUPLICATE_IGNORED' };
        }
        const newEventRowId = crypto.randomUUID();
        const insEvt = await db.query(`INSERT INTO buyer_webhook_events (id, provider, event_id, event_type, payload_sha256, processing_status)
       VALUES ($1, $2, $3, $4, $5, 'RECEIVED')
       ON CONFLICT (provider, event_id) DO NOTHING
       RETURNING id;`, [newEventRowId, providerKey, params.eventId, params.eventType, payloadSha]);
        // Guard against both PG17 (0 rows on conflict) and pg-mem (returns existing row on DO NOTHING RETURNING)
        if (insEvt.rows.length === 0 || String(insEvt.rows[0].id) !== newEventRowId) {
            return { duplicate: true, status: 'DUPLICATE_IGNORED' };
        }
        const txRes = await db.query(`SELECT id, checkout_id, currency, amount FROM buyer_payment_transactions WHERE provider_order_ref = $1 LIMIT 1;`, [params.providerOrderRef]);
        if (txRes.rows.length === 0) {
            await db.query(`UPDATE buyer_webhook_events SET processing_status = 'UNMATCHED' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
            throw new NotFoundError('Referenced payment transaction not found.', 'PAYMENT_TX_NOT_FOUND');
        }
        const txRef = txRes.rows[0];
        if (String(params.currency || '').toUpperCase() !== String(txRef.currency || 'INR').toUpperCase()) {
            throw new BadRequestError('Webhook currency mismatch.', 'PAYMENT_CURRENCY_MISMATCH');
        }
        if (Math.abs(roundHalfUp(Number(params.amount), 2) - roundHalfUp(Number(txRef.amount), 2)) > 0.01) {
            throw new BadRequestError('Webhook amount mismatch.', 'PAYMENT_AMOUNT_MISMATCH');
        }
        // Canonical lock order matching expiry & cancellation paths to eliminate R1 payment-vs-expiry races
        // and prevent deadlocks: buyer_checkouts -> buyer_payment_transactions -> buyer_seller_orders -> buyer_inventory_reservations.
        const outcome = await db.withTransaction(async (client) => {
            const chkRes = await client.query(`SELECT * FROM buyer_checkouts WHERE id = $1 LIMIT 1 FOR UPDATE;`, [txRef.checkout_id]);
            const checkout = chkRes.rows[0];
            if (!checkout) {
                throw new NotFoundError('Parent checkout not found.', 'CHECKOUT_NOT_FOUND');
            }
            const lockedTxRes = await client.query(`SELECT * FROM buyer_payment_transactions WHERE id = $1 LIMIT 1 FOR UPDATE;`, [txRef.id]);
            const tx = lockedTxRes.rows[0];
            if (!tx) {
                throw new NotFoundError('Referenced payment transaction not found.', 'PAYMENT_TX_NOT_FOUND');
            }
            const ordRes = await client.query(`SELECT * FROM buyer_seller_orders WHERE checkout_id = $1 ORDER BY id ASC FOR UPDATE;`, [checkout.id]);
            const orders = ordRes.rows;
            const allReservations = [];
            for (const ord of orders) {
                const resvRes = await client.query(`SELECT * FROM buyer_inventory_reservations WHERE seller_order_id = $1 ORDER BY id ASC FOR UPDATE;`, [ord.id]);
                for (const r of resvRes.rows) {
                    allReservations.push(r);
                }
            }
            const allOrdersCancelled = orders.length > 0 &&
                orders.every((r) => r.order_status === 'CANCELLED' || r.order_status === 'REJECTED');
            const anyOrderCancelled = orders.some((r) => r.order_status === 'CANCELLED' || r.order_status === 'REJECTED');
            const hasReleasedReservation = allReservations.some((r) => r.status === 'RELEASED' || r.status === 'EXPIRED');
            if (params.outcome === 'CAPTURED') {
                const txStatus = String(tx.status).toUpperCase();
                if (txStatus === 'PAID') {
                    await client.query(`UPDATE buyer_webhook_events SET processing_status = 'ALREADY_PAID' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
                    return {
                        status: 'ALREADY_PAID',
                        checkoutId: String(checkout.id),
                        checkoutRef: String(checkout.checkout_ref),
                        buyerMembershipId: String(checkout.buyer_membership_id),
                        txId: String(tx.id),
                        notify: false,
                    };
                }
                if (txStatus === 'REFUND_PENDING' || txStatus === 'REFUNDED') {
                    await client.query(`UPDATE buyer_webhook_events SET processing_status = 'LATE_AFTER_EXPIRY' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
                    return {
                        status: 'LATE_PAYMENT_NEEDS_REFUND',
                        checkoutId: String(checkout.id),
                        checkoutRef: String(checkout.checkout_ref),
                        buyerMembershipId: String(checkout.buyer_membership_id),
                        txId: String(tx.id),
                        notify: false,
                    };
                }
                // Refuse to confirm paid order if checkout/order was cancelled/rejected OR any stock reservation
                // was already released/expired — NEVER allow a PAID order with released stock!
                if (checkout.checkout_status === 'CANCELLED' ||
                    allOrdersCancelled ||
                    anyOrderCancelled ||
                    hasReleasedReservation) {
                    await client.query(`UPDATE buyer_webhook_events SET processing_status = 'LATE_AFTER_EXPIRY' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
                    await client.query(`UPDATE buyer_payment_transactions
             SET status = 'REFUND_PENDING', provider_payment_ref = $1, updated_at = NOW()
             WHERE id = $2 AND status NOT IN ('PAID', 'REFUNDED');`, [params.providerPaymentRef || null, tx.id]);
                    return {
                        status: 'LATE_PAYMENT_NEEDS_REFUND',
                        checkoutId: String(checkout.id),
                        checkoutRef: String(checkout.checkout_ref),
                        buyerMembershipId: String(checkout.buyer_membership_id),
                        txId: String(tx.id),
                        notify: true,
                    };
                }
                // Atomically commit payment + order + RESERVED inventory reservations under the row locks.
                await client.query(`UPDATE buyer_payment_transactions
           SET status = 'PAID', provider_payment_ref = $1, verified_at = NOW(), updated_at = NOW()
           WHERE id = $2 AND status NOT IN ('PAID', 'REFUND_PENDING', 'REFUNDED');`, [params.providerPaymentRef || null, tx.id]);
                await client.query(`UPDATE buyer_payment_allocations
           SET allocation_status = 'PAID', updated_at = NOW()
           WHERE payment_transaction_id = $1;`, [tx.id]);
                await client.query(`UPDATE buyer_checkouts
           SET payment_status = 'PAID', checkout_status = 'PLACED', updated_at = NOW()
           WHERE id = $1 AND checkout_status <> 'CANCELLED';`, [checkout.id]);
                await client.query(`UPDATE buyer_seller_orders
           SET payment_status = 'PAID',
               order_status = CASE WHEN order_status = 'PENDING_PAYMENT' THEN 'PLACED' ELSE order_status END,
               updated_at = NOW()
           WHERE checkout_id = $1 AND order_status NOT IN ('CANCELLED', 'REJECTED');`, [checkout.id]);
                for (const ord of orders) {
                    await client.query(`UPDATE buyer_inventory_reservations
             SET status = 'COMMITTED',
                 committed_at = COALESCE(committed_at, NOW()),
                 expires_at = NULL,
                 updated_at = NOW()
             WHERE seller_order_id = $1 AND status = 'RESERVED';`, [ord.id]);
                    // Defense-in-depth invariant check inside the open transaction: zero RESERVED/RELEASED/EXPIRED left!
                    const verifyResv = await client.query(`SELECT id, status FROM buyer_inventory_reservations WHERE seller_order_id = $1;`, [ord.id]);
                    const badResv = verifyResv.rows.find((r) => String(r.status).toUpperCase() !== 'COMMITTED');
                    if (badResv) {
                        throw new ConflictError(`Reservation ${badResv.id} is in invalid state '${badResv.status}' after payment capture commit.`, 'RESERVATION_STATE_INVARIANT_VIOLATED');
                    }
                }
                await client.query(`UPDATE buyer_webhook_events SET processing_status = 'PROCESSED' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
                return {
                    status: 'CAPTURED',
                    checkoutId: String(checkout.id),
                    checkoutRef: String(checkout.checkout_ref),
                    buyerMembershipId: String(checkout.buyer_membership_id),
                    txId: String(tx.id),
                    notify: true,
                };
            }
            // FAILED outcome: never overwrite PAID or REFUND_PENDING/CANCELLED states
            const hasPaidOrder = orders.some((o) => String(o.payment_status).toUpperCase() === 'PAID');
            if (String(tx.status).toUpperCase() === 'PAID' ||
                String(checkout.payment_status).toUpperCase() === 'PAID' ||
                hasPaidOrder) {
                await client.query(`UPDATE buyer_webhook_events SET processing_status = 'IGNORED_AFTER_PAID' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
                return {
                    status: 'IGNORED_AFTER_PAID',
                    checkoutId: String(checkout.id),
                    checkoutRef: String(checkout.checkout_ref),
                    buyerMembershipId: String(checkout.buyer_membership_id),
                    txId: String(tx.id),
                    notify: false,
                };
            }
            if (checkout.checkout_status === 'CANCELLED' ||
                allOrdersCancelled ||
                String(tx.status).toUpperCase() === 'REFUND_PENDING') {
                await client.query(`UPDATE buyer_webhook_events SET processing_status = 'IGNORED_AFTER_CANCEL' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
                return {
                    status: 'IGNORED_AFTER_CANCEL',
                    checkoutId: String(checkout.id),
                    checkoutRef: String(checkout.checkout_ref),
                    buyerMembershipId: String(checkout.buyer_membership_id),
                    txId: String(tx.id),
                    notify: false,
                };
            }
            await client.query(`UPDATE buyer_payment_transactions
         SET status = 'FAILED', updated_at = NOW()
         WHERE id = $1 AND status NOT IN ('PAID', 'REFUND_PENDING', 'REFUNDED');`, [tx.id]);
            await client.query(`UPDATE buyer_payment_allocations
         SET allocation_status = 'FAILED', updated_at = NOW()
         WHERE payment_transaction_id = $1 AND allocation_status <> 'PAID';`, [tx.id]);
            await client.query(`UPDATE buyer_checkouts
         SET payment_status = 'FAILED', checkout_status = 'PAYMENT_FAILED', updated_at = NOW()
         WHERE id = $1 AND payment_status <> 'PAID' AND checkout_status <> 'CANCELLED';`, [checkout.id]);
            await client.query(`UPDATE buyer_seller_orders
         SET payment_status = 'FAILED', updated_at = NOW()
         WHERE checkout_id = $1 AND payment_status <> 'PAID' AND order_status NOT IN ('CANCELLED', 'REJECTED');`, [checkout.id]);
            await client.query(`UPDATE buyer_webhook_events SET processing_status = 'PROCESSED' WHERE provider = $1 AND event_id = $2;`, [providerKey, params.eventId]);
            return {
                status: 'FAILED',
                checkoutId: String(checkout.id),
                checkoutRef: String(checkout.checkout_ref),
                buyerMembershipId: String(checkout.buyer_membership_id),
                txId: String(tx.id),
                notify: true,
            };
        });
        if (outcome.notify) {
            if (outcome.status === 'CAPTURED') {
                await buyerNotificationService.emit({
                    dedupeKey: `pay-paid:${outcome.txId}`,
                    recipientType: 'BUYER',
                    recipientBuyerMembershipId: outcome.buyerMembershipId,
                    eventType: 'PAYMENT_CONFIRMED',
                    title: 'Payment confirmed',
                    message: `Payment verified for checkout ${outcome.checkoutRef}.`,
                });
            }
            else if (outcome.status === 'FAILED') {
                await buyerNotificationService.emit({
                    dedupeKey: `pay-failed:${outcome.txId}`,
                    recipientType: 'BUYER',
                    recipientBuyerMembershipId: outcome.buyerMembershipId,
                    eventType: 'PAYMENT_FAILED',
                    title: 'Payment failed',
                    message: `Payment failed for checkout ${outcome.checkoutRef}.`,
                });
            }
            else if (outcome.status === 'LATE_PAYMENT_NEEDS_REFUND') {
                await buyerNotificationService.emit({
                    dedupeKey: `pay-late-refund:${outcome.txId}`,
                    recipientType: 'PLATFORM_ADMIN',
                    recipientOrgId: null,
                    eventType: 'LATE_PAYMENT_NEEDS_REFUND',
                    title: 'Late payment requires refund',
                    message: `Captured payment arrived after checkout ${outcome.checkoutRef} was cancelled or its reservation expired.`,
                    payload: { checkoutId: outcome.checkoutId, txId: outcome.txId },
                });
            }
        }
        return { duplicate: false, status: outcome.status, checkoutId: outcome.checkoutId };
    }
    /**
     * Initiates an audited, idempotent refund for a specific seller order allocation.
     * Never marks refund COMPLETED prior to payment-provider confirmation.
     */
    async initiateRefund(params) {
        const cleanAmount = roundHalfUp(Number(params.amount), 2);
        if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
            throw new BadRequestError('Refund amount must be positive.', 'INVALID_REFUND_AMOUNT');
        }
        const cleanReason = String(params.reason || '').trim();
        if (cleanReason.length < 3) {
            throw new BadRequestError('Refund reason is required.', 'INVALID_REFUND_REASON');
        }
        const existing = await db.query(`SELECT * FROM buyer_refunds WHERE idempotency_key = $1 LIMIT 1;`, [params.idempotencyKey]);
        if (existing.rows.length > 0) {
            return { refund: existing.rows[0], isDuplicate: true };
        }
        const orderRes = await db.query(`SELECT * FROM buyer_seller_orders WHERE id = $1 LIMIT 1;`, [params.sellerOrderId]);
        if (orderRes.rows.length === 0) {
            throw new NotFoundError('Seller order not found.', 'ORDER_NOT_FOUND');
        }
        const order = orderRes.rows[0];
        if (order.seller_type !== params.sellerTypeScope) {
            throw new NotFoundError('Seller order not found in this seller scope.', 'ORDER_NOT_FOUND');
        }
        if (params.sellerTypeScope === 'DAIRY' &&
            String(order.organization_id || '') !== String(params.organizationId || '')) {
            throw new NotFoundError('Seller order not found for this Dairy.', 'ORDER_NOT_FOUND');
        }
        if (!['PAID', 'COD_COLLECTED', 'PARTIALLY_REFUNDED'].includes(String(order.payment_status))) {
            throw new ConflictError(`Cannot initiate refund while payment status is ${order.payment_status}.`, 'REFUND_NOT_ELIGIBLE');
        }
        const allocRes = await db.query(`SELECT * FROM buyer_payment_allocations WHERE seller_order_id = $1 LIMIT 1;`, [params.sellerOrderId]);
        const alloc = allocRes.rows[0] || null;
        const capturedCap = alloc ? roundHalfUp(Number(alloc.allocated_amount), 2) : roundHalfUp(Number(order.total_amount), 2);
        const prevRes = await db.query(`SELECT COALESCE(SUM(amount), 0) AS total_refunded
       FROM buyer_refunds
       WHERE seller_order_id = $1 AND status IN ('INITIATED', 'PROCESSING', 'COMPLETED');`, [params.sellerOrderId]);
        const alreadyRefunded = roundHalfUp(Number(prevRes.rows[0]?.total_refunded || 0), 2);
        if (alreadyRefunded + cleanAmount > capturedCap + 0.001) {
            throw new BadRequestError(`Refund amount ₹${cleanAmount.toFixed(2)} exceeds remaining refundable balance ₹${(capturedCap - alreadyRefunded).toFixed(2)}.`, 'REFUND_EXCEEDS_CAPTURED');
        }
        const refundRef = `RFD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const ins = await db.query(`INSERT INTO buyer_refunds (
         refund_ref, seller_order_id, payment_allocation_id, idempotency_key,
         amount, reason, status, initiated_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'INITIATED', $7)
       RETURNING *;`, [
            refundRef,
            params.sellerOrderId,
            alloc ? alloc.id : null,
            params.idempotencyKey,
            cleanAmount,
            cleanReason,
            params.actorUserId || null,
        ]);
        await db.query(`UPDATE buyer_seller_orders SET payment_status = 'REFUND_PENDING', updated_at = NOW() WHERE id = $1;`, [params.sellerOrderId]);
        // Mirror compensating Cash Book OUTFLOW when refunding a COD-collected Dairy order (fixes DA-BUG-015)
        if (params.sellerTypeScope === 'DAIRY' &&
            order.organization_id &&
            String(order.payment_status) === 'COD_COLLECTED') {
            const { buyerOrderService } = await import('./BuyerOrderService.js');
            await buyerOrderService.mirrorDairyOrderCodReversalToTenantCashBook({
                orderId: order.id,
                orderNumber: order.order_number,
                organizationId: String(order.organization_id),
                amount: cleanAmount,
                buyerName: order.buyer_name_snapshot || null,
                reason: cleanReason,
                actorUserId: params.actorUserId || null,
                entryType: 'BUYER_ORDER_REFUND',
                idempotencyKey: `BUYER-ORDER-REFUND-${ins.rows[0].id}`,
            });
        }
        await buyerNotificationService.emit({
            dedupeKey: `refund-init:${refundRef}`,
            recipientType: 'BUYER',
            recipientBuyerMembershipId: order.buyer_membership_id,
            eventType: 'REFUND_INITIATED',
            title: 'Refund initiated',
            message: `Refund ${refundRef} of ₹${cleanAmount.toFixed(2)} initiated for order ${order.order_number}.`,
        });
        return { refund: ins.rows[0], isDuplicate: false };
    }
}
export const buyerPaymentService = new BuyerPaymentService();
//# sourceMappingURL=BuyerPaymentService.js.map