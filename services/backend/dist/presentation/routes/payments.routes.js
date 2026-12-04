import crypto from 'node:crypto';
import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { paymentRouter } from '../../modules/payments/payment.routes.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
const router = Router();
function resolveStrictPaymentsOrgId(req, res, bodyOrgId) {
    const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.headers['x-organization-id'] ||
        bodyOrgId ||
        req.query['organizationId'];
    if (requestedOrgId &&
        req.user?.organizationId &&
        requestedOrgId !== req.user.organizationId &&
        req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({ success: false, error: 'Cross-dairy payments access blocked.' });
        return null;
    }
    const organizationId = req.user?.role === 'SUPER_ADMIN'
        ? (requestedOrgId || req.user?.organizationId)
        : req.user?.organizationId;
    if (!organizationId || !req.user?.userId) {
        res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
        return null;
    }
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        res.status(403).json({
            success: false,
            error: 'Operational payments are strictly isolated to individual dairy tenant databases.',
        });
        return null;
    }
    return organizationId;
}
// 1. Get Payment Records for Dairy
router.get('/', authenticate, authorizePermission('billing:read', 'billing:manage', 'passbook:view_own'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictPaymentsOrgId(req, res);
        if (!organizationId)
            return;
        const filterCustomerId = (req.user?.role === 'FARMER_CUSTOMER' ? req.user.userId : req.query['customerId']);
        // Query ledger payments strictly on target dairy tenant DB
        let query = `
      SELECT 
        lt.id,
        lt.customer_id,
        lt.amount,
        lt.description,
        lt.created_at,
        c.farmer_code,
        c.full_name
      FROM ledger_transactions lt
      JOIN customers c ON c.id = lt.customer_id
      WHERE c.organization_id = $1 AND lt.direction = 'DEBIT' AND lt.reference_entity IN ('CUSTOMER_PAYMENT', 'MANUAL_ADJUSTMENT', 'CUSTOMER_PAYOUT', 'PAYMENT_BATCH')
    `;
        const params = [organizationId];
        if (filterCustomerId) {
            query += ` AND (lt.customer_id = $2 OR c.global_customer_id = $2)`;
            params.push(filterCustomerId);
        }
        query += `
      ORDER BY lt.created_at DESC
      LIMIT 100;
    `;
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(query, params);
        const payments = result.rows.map((p) => ({
            id: p.id,
            customerId: p.customer_id,
            customerCode: p.farmer_code ?? null,
            customerName: p.full_name ?? null,
            amount: Number(p.amount),
            paymentMethod: 'BANK_TRANSFER',
            transactionReference: `PAY-${p.id.slice(0, 8)}`,
            status: 'COMPLETED',
            disbursedAt: p.created_at ? new Date(p.created_at).toISOString() : new Date().toISOString(),
            notes: p.description,
        }));
        res.json({ success: true, count: payments.length, data: payments });
    }
    catch (err) {
        next(err);
    }
});
// 2. Record Customer Payment / Payout
router.post('/', authenticate, authorizePermission('billing:manage'), async (req, res, next) => {
    try {
        const { customerId, amount, paymentMethod, transactionReference, notes, operatorName, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body;
        if (!customerId || amount === undefined || amount === null) {
            res.status(400).json({ success: false, error: 'customerId and amount are required' });
            return;
        }
        const numAmount = Number(amount);
        const amountPaise = Math.round((numAmount + Number.EPSILON) * 100);
        if (!Number.isFinite(numAmount) || amountPaise <= 0) {
            res.status(400).json({ success: false, error: 'Payment amount must be a positive finite number' });
            return;
        }
        const roundedAmount = amountPaise / 100;
        const organizationId = resolveStrictPaymentsOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const callerIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? bodyIdempotencyKey.trim()
            : null;
        const paymentId = crypto.randomUUID();
        const effectiveIdempKey = callerIdempKey || `PAY-${paymentId}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const custRes = await tx.query(`SELECT id, organization_id, primary_center_id
         FROM customers
         WHERE (id = $1 OR global_customer_id = $1)
         LIMIT 1;`, [customerId]);
            if (custRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Customer not found in dairy tenant database' };
            }
            if (custRes.rows[0].organization_id !== organizationId) {
                return { ok: false, errorStatus: 403, error: 'Cross-dairy customer payout blocked.' };
            }
            const effectiveCustomerId = custRes.rows[0].id;
            const centerId = (custRes.rows[0].primary_center_id || req.user?.centerId);
            if (!centerId) {
                return { ok: false, errorStatus: 400, error: 'Customer or operator centerId could not be resolved' };
            }
            if (callerIdempKey) {
                const existingRes = await tx.query(`SELECT id, amount, customer_id, balance_after
           FROM ledger_transactions
           WHERE idempotency_key = $1 AND organization_id = $2
           LIMIT 1;`, [callerIdempKey, organizationId]);
                if (existingRes.rows.length > 0) {
                    const existing = existingRes.rows[0];
                    return {
                        ok: true,
                        isReplay: true,
                        id: existing.id,
                        customerId: existing.customer_id,
                        amount: Number(existing.amount),
                        balanceAfter: Number(existing.balance_after),
                    };
                }
            }
            let accRes = await tx.query(`SELECT id, current_balance
         FROM customer_ledger_accounts
         WHERE customer_id = $1 AND organization_id = $2
         FOR UPDATE;`, [effectiveCustomerId, organizationId]);
            if (accRes.rows.length === 0) {
                accRes = await tx.query(`INSERT INTO customer_ledger_accounts (id, customer_id, organization_id, current_balance)
           VALUES (gen_random_uuid(), $1, $2, 0.00)
           ON CONFLICT (customer_id) DO UPDATE SET updated_at = NOW()
           RETURNING id, current_balance;`, [effectiveCustomerId, organizationId]);
            }
            const accountId = accRes.rows[0].id;
            const oldBalancePaise = Math.round((Number(accRes.rows[0].current_balance || 0) + Number.EPSILON) * 100);
            const balanceAfter = (oldBalancePaise - amountPaise) / 100;
            await tx.query(`INSERT INTO ledger_transactions (
           id, organization_id, center_id, customer_id, transaction_type,
           direction, amount, balance_after, reference_entity, reference_id,
           description, idempotency_key, created_by
         ) VALUES (
           $1, $2, $3, $4, 'PAYMENT_PAYOUT_DEBIT',
           'DEBIT', $5, $6, 'CUSTOMER_PAYMENT', $1,
           $7, $8, $9
         );`, [
                paymentId,
                organizationId,
                centerId,
                effectiveCustomerId,
                roundedAmount,
                balanceAfter,
                `Disbursed ₹${roundedAmount} via ${paymentMethod || 'BANK_TRANSFER'} Ref: ${transactionReference || 'N/A'} by ${operatorName || req.user?.fullName || 'Admin'}: ${notes || ''}`,
                effectiveIdempKey,
                req.user.userId,
            ]);
            await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
         VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $4),
                ($1, $3, 'CASH_BANK', 'CREDIT', $4);`, [paymentId, accountId, centerId, roundedAmount]);
            await tx.query(`UPDATE customer_ledger_accounts
         SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW()
         WHERE id = $2 AND organization_id = $3;`, [balanceAfter, accountId, organizationId]);
            return {
                ok: true,
                isReplay: false,
                id: paymentId,
                centerId,
                customerId: effectiveCustomerId,
                amount: roundedAmount,
                balanceAfter,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        if (!outcome.isReplay) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-PAY-${outcome.id}`,
                    eventType: 'PAYMENT_RECORDED',
                    schemaVersion: 1,
                    organizationId,
                    centerId: outcome.centerId || null,
                    entityId: outcome.id,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: {
                        paymentId: outcome.id,
                        customerId: outcome.customerId,
                        amount: outcome.amount,
                        balanceAfter: outcome.balanceAfter,
                        paymentMethod: paymentMethod || 'BANK_TRANSFER',
                        transactionReference: transactionReference || `PAY-${outcome.id.slice(0, 8)}`,
                    },
                });
            }
            catch { }
        }
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            message: outcome.isReplay
                ? `Payment of ₹${outcome.amount} already recorded (idempotent replay)`
                : `Payment of ₹${outcome.amount} recorded successfully`,
            data: {
                id: outcome.id,
                customerId: outcome.customerId,
                amount: outcome.amount,
                balanceAfter: outcome.balanceAfter,
                status: 'COMPLETED',
                isIdempotentReplay: outcome.isReplay,
                transactionReference: transactionReference || `PAY-${outcome.id.slice(0, 8)}`,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.use('/', paymentRouter);
export const paymentsRoutes = router;
//# sourceMappingURL=payments.routes.js.map