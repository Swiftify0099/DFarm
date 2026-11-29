import { Router } from 'express';
import { GetCustomerBillsUseCase } from '../../application/use-cases/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
const router = Router();
const getBillsUseCase = new GetCustomerBillsUseCase();
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
router.get('/', authenticate, authorizePermission('bills:view_own', 'billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        let customerId = req.query['customerId'];
        if (req.user?.role === 'FARMER_CUSTOMER') {
            if (customerId && customerId !== req.user.userId) {
                res.status(403).json({
                    success: false,
                    error: 'Cross-customer query blocked: customer can only view their own bills.',
                });
                return;
            }
            customerId = req.user.userId;
        }
        const explicitOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.query['organizationId'];
        if (explicitOrg && req.user?.organizationId && explicitOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy bills access blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (explicitOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (organizationId && tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.status(403).json({
                success: false,
                error: 'Operational bills are strictly isolated to individual dairy tenant databases.',
            });
            return;
        }
        if (customerId) {
            const limit = req.query['limit'] ? Number(req.query['limit']) : 12;
            const data = await getBillsUseCase.execute(customerId, limit, organizationId);
            res.json({ success: true, count: data.length, data });
            return;
        }
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) or customerId is required' });
            return;
        }
        const query = `
      SELECT 
        mb.id,
        mb.bill_number,
        mb.bill_status,
        mb.customer_id,
        mb.total_milk_weight,
        mb.gross_milk_amount,
        mb.feed_purchases_debit,
        mb.net_payable_amount,
        mb.created_at,
        c.farmer_code,
        c.full_name
      FROM monthly_bills mb
      JOIN customers c ON c.id = mb.customer_id
      WHERE mb.organization_id = $1
      ORDER BY mb.created_at DESC
      LIMIT 100;
    `;
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(query, [organizationId]);
        const bills = result.rows.map((b) => ({
            id: b.id,
            billNumber: b.bill_number,
            status: b.bill_status,
            customerId: b.customer_id,
            customerCode: b.farmer_code || 'C-100',
            customerName: b.full_name || 'Farmer',
            totalMilkWeight: Number(b.total_milk_weight),
            grossMilkAmount: Number(b.gross_milk_amount),
            feedPurchasesDebit: Number(b.feed_purchases_debit),
            netPayableAmount: Number(b.net_payable_amount),
            generatedAt: b.created_at ? new Date(b.created_at).toISOString() : new Date().toISOString(),
        }));
        res.json({ success: true, count: bills.length, data: bills });
    }
    catch (err) {
        next(err);
    }
});
router.post('/generate', authenticate, authorizePermission('billing:manage'), async (req, res, next) => {
    try {
        const { customerId, periodStart, periodEnd, cycleName: _cycleName } = req.body;
        const explicitOrg = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.body.organizationId || req.query?.['organizationId'];
        if (explicitOrg && req.user?.organizationId && explicitOrg !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy bill generation blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (explicitOrg || req.user?.organizationId)
            : req.user?.organizationId;
        if (!customerId || !organizationId) {
            res.status(400).json({ success: false, error: 'customerId and organizationId are required' });
            return;
        }
        if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.status(403).json({
                success: false,
                error: 'Bill generation is strictly isolated to individual dairy tenant databases.',
            });
            return;
        }
        const effectiveStart = typeof periodStart === 'string' && periodStart.trim() ? periodStart.trim() : '2026-01-01';
        const effectiveEnd = typeof periodEnd === 'string' && periodEnd.trim() ? periodEnd.trim() : '2026-12-31';
        if (!ISO_DATE_RE.test(effectiveStart) || !ISO_DATE_RE.test(effectiveEnd) || effectiveStart > effectiveEnd) {
            res.status(400).json({
                success: false,
                error: 'Valid YYYY-MM-DD periodStart and periodEnd with periodStart <= periodEnd are required.',
            });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const billNumber = `BILL-${Date.now().toString().slice(-6)}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            // Resolve and lock customer inside tenant DB
            const custRes = await tx.query(`SELECT id, organization_id, primary_center_id, farmer_code, full_name
         FROM customers
         WHERE (id = $1 OR global_customer_id = $1)
         LIMIT 1
         FOR UPDATE;`, [customerId]);
            if (custRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Customer not found' };
            }
            const customer = custRes.rows[0];
            if (customer.organization_id !== organizationId) {
                return { ok: false, errorStatus: 403, error: 'Cross-dairy bill generation blocked.' };
            }
            const resolvedTenantCustomerId = customer.id;
            const centerId = (customer.primary_center_id || req.user?.centerId);
            if (!centerId) {
                return { ok: false, errorStatus: 400, error: 'Customer centerId could not be resolved' };
            }
            // Ensure billing period exists (serializing concurrent period lookups per center)
            let billingPeriodId;
            const bpRes = await tx.query(`SELECT id FROM billing_periods WHERE center_id = $1 AND start_date = $2 AND end_date = $3 LIMIT 1 FOR UPDATE;`, [centerId, effectiveStart, effectiveEnd]);
            if (bpRes.rows.length > 0) {
                billingPeriodId = bpRes.rows[0].id;
            }
            else {
                const newBp = await tx.query(`INSERT INTO billing_periods (
            organization_id, center_id, period_name, start_date, end_date, cycle_type, status, generated_by
          ) VALUES (
            $1, $2, $3, $4, $5, 'CALENDAR_MONTH', 'GENERATED', $6
          ) RETURNING id;`, [organizationId, centerId, _cycleName || 'Monthly Settlement', effectiveStart, effectiveEnd, req.user?.userId || null]);
                billingPeriodId = newBp.rows[0].id;
            }
            const existingBillRes = await tx.query(`SELECT id, bill_number FROM monthly_bills WHERE customer_id = $1 AND billing_period_id = $2 LIMIT 1;`, [resolvedTenantCustomerId, billingPeriodId]);
            if (existingBillRes.rows.length > 0) {
                return {
                    ok: false,
                    errorStatus: 409,
                    error: `Monthly bill ${existingBillRes.rows[0].bill_number} already exists for this customer and billing period.`,
                };
            }
            // Sum non-reversed, non-cancelled collections for this customer inside tenant DB
            const collRes = await tx.query(`SELECT
           COALESCE(SUM(net_weight), 0) AS total_weight,
           COALESCE(SUM(total_amount), 0) AS total_amount,
           COUNT(*)::int AS total_count,
           COALESCE(SUM(CASE WHEN milk_category = 'COW' THEN net_weight ELSE 0 END), 0) AS cow_weight,
           COALESCE(SUM(CASE WHEN milk_category = 'COW' THEN total_amount ELSE 0 END), 0) AS cow_amount,
           COUNT(*) FILTER (WHERE milk_category = 'COW')::int AS cow_count,
           COALESCE(SUM(CASE WHEN milk_category = 'BUFFALO' THEN net_weight ELSE 0 END), 0) AS buffalo_weight,
           COALESCE(SUM(CASE WHEN milk_category = 'BUFFALO' THEN total_amount ELSE 0 END), 0) AS buffalo_amount,
           COUNT(*) FILTER (WHERE milk_category = 'BUFFALO')::int AS buffalo_count
         FROM milk_collections
         WHERE customer_id = $1
           AND business_date BETWEEN $2 AND $3
           AND COALESCE(transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED');`, [resolvedTenantCustomerId, effectiveStart, effectiveEnd]);
            const collRow = collRes.rows[0] || {};
            const totalWeight = Number(collRow.total_weight || 0);
            const grossMilkPaise = Math.round((Number(collRow.total_amount || 0) + Number.EPSILON) * 100);
            // Sum period debits, credits & settled payouts from immutable ledger_transactions
            const ledgerPeriodRes = await tx.query(`SELECT
           COALESCE(SUM(CASE WHEN transaction_type = 'FEED_PURCHASE_DEBIT' THEN amount ELSE 0 END), 0) AS feed_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('ADVANCE_DEBIT', 'CUSTOMER_ADVANCE_DEBIT') THEN amount ELSE 0 END), 0) AS advance_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('DEDUCTION_DEBIT', 'AUTHORIZED_DEDUCTION_DEBIT') THEN amount ELSE 0 END), 0) AS deduction_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('LEDGER_ADJUSTMENT_DEBIT', 'APPROVED_ADJUSTMENT_DEBIT') AND COALESCE(reference_entity, '') <> 'MILK_COLLECTION' THEN amount ELSE 0 END), 0) AS other_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('LEDGER_ADJUSTMENT_CREDIT', 'APPROVED_ADJUSTMENT_CREDIT', 'CUSTOMER_INCENTIVE_CREDIT') AND COALESCE(reference_entity, '') <> 'MILK_COLLECTION' THEN amount ELSE 0 END), 0) AS other_credits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('PAYMENT_PAYOUT_DEBIT', 'PAYOUT_SETTLEMENT_DEBIT') THEN amount ELSE 0 END), 0) AS settled_payouts
         FROM ledger_transactions
         WHERE customer_id = $1
           AND organization_id = $2
           AND created_at::date BETWEEN $3 AND $4;`, [resolvedTenantCustomerId, organizationId, effectiveStart, effectiveEnd]);
            const lp = ledgerPeriodRes.rows[0] || {};
            const feedDebitPaise = Math.round((Number(lp.feed_debits || 0) + Number.EPSILON) * 100);
            const advanceDebitPaise = Math.round((Number(lp.advance_debits || 0) + Number.EPSILON) * 100);
            const deductionDebitPaise = Math.round((Number(lp.deduction_debits || 0) + Number.EPSILON) * 100);
            const otherDebitPaise = Math.round((Number(lp.other_debits || 0) + Number.EPSILON) * 100);
            const otherCreditsPaise = Math.round((Number(lp.other_credits || 0) + Number.EPSILON) * 100);
            const settledPayoutsPaise = Math.round((Number(lp.settled_payouts || 0) + Number.EPSILON) * 100);
            const totalCreditsPaise = grossMilkPaise + otherCreditsPaise;
            const totalDebitsPaise = feedDebitPaise + advanceDebitPaise + deductionDebitPaise + otherDebitPaise;
            const closingBalancePaise = totalCreditsPaise - totalDebitsPaise - settledPayoutsPaise;
            const netPayablePaise = Math.max(0, closingBalancePaise);
            const billRes = await tx.query(`INSERT INTO monthly_bills (
          billing_period_id, customer_id, center_id, organization_id, bill_number, bill_status,
          total_cow_milk_weight, total_cow_milk_amount, cow_collections_count,
          total_buffalo_milk_weight, total_buffalo_milk_amount, buffalo_collections_count,
          total_milk_collections_count, total_milk_weight, gross_milk_amount,
          other_credits_amount, total_credits,
          feed_purchases_debit, advances_debit, deductions_debit, other_debits_amount, total_debits,
          settled_payouts_amount, closing_balance, net_payable_amount, is_negative_balance,
          generated_at, generated_by
         ) VALUES (
          $1, $2, $3, $4, $5, 'GENERATED',
          $6, $7, $8,
          $9, $10, $11,
          $12, $13, $14,
          $15, $16,
          $17, $18, $19, $20, $21,
          $22, $23, $24, $25,
          NOW(), $26
         ) RETURNING id;`, [
                billingPeriodId,
                resolvedTenantCustomerId,
                centerId,
                organizationId,
                billNumber,
                Number(collRow.cow_weight || 0),
                Number(collRow.cow_amount || 0),
                Number(collRow.cow_count || 0),
                Number(collRow.buffalo_weight || 0),
                Number(collRow.buffalo_amount || 0),
                Number(collRow.buffalo_count || 0),
                Number(collRow.total_count || 0),
                totalWeight,
                grossMilkPaise / 100,
                otherCreditsPaise / 100,
                totalCreditsPaise / 100,
                feedDebitPaise / 100,
                advanceDebitPaise / 100,
                deductionDebitPaise / 100,
                otherDebitPaise / 100,
                totalDebitsPaise / 100,
                settledPayoutsPaise / 100,
                closingBalancePaise / 100,
                netPayablePaise / 100,
                closingBalancePaise < 0,
                req.user?.userId || null,
            ]);
            return {
                ok: true,
                id: billRes.rows[0].id,
                customerName: customer.full_name,
                customerId: resolvedTenantCustomerId,
                totalMilkWeight: totalWeight,
                grossMilkAmount: grossMilkPaise / 100,
                feedPurchasesDebit: feedDebitPaise / 100,
                totalDebits: totalDebitsPaise / 100,
                netPayableAmount: netPayablePaise / 100,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        res.status(201).json({
            success: true,
            message: `Bill ${billNumber} generated for ${outcome.customerName}`,
            data: {
                id: outcome.id,
                billNumber,
                customerId: outcome.customerId,
                totalMilkWeight: outcome.totalMilkWeight,
                grossMilkAmount: outcome.grossMilkAmount,
                feedPurchasesDebit: outcome.feedPurchasesDebit,
                totalDebits: outcome.totalDebits,
                netPayableAmount: outcome.netPayableAmount,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
export const billsRoutes = router;
//# sourceMappingURL=bills.routes.js.map