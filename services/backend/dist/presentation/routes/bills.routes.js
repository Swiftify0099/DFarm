import { Router } from 'express';
import { GetCustomerBillsUseCase } from '../../application/use-cases/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { resolveStaffCenterScope } from '../middleware/centerScope.js';
import { getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { advanceService } from '../../application/services/AdvanceService.js';
import { CanonicalFarmerAccountingService, validateStrictBillingPeriodDates, resolveDairyTimezone, } from '../../modules/billing/canonical-accounting.service.js';
import { fromPaise, toPaiseHalfUp } from '@dfarm/shared-types';
import { buildPdfReportBuffer } from '../../application/services/reporting/ReportPdfGenerator.js';
import { formatReportCurrency, formatReportNumber, maskPhoneNumber, normalizeReportLocale, tr, trStatus, } from '../../application/services/reporting/ReportLocalization.js';
const router = Router();
const getBillsUseCase = new GetCustomerBillsUseCase();
function resolveBillOrgId(req, res, options = {}) {
    const actorRole = String(req.user?.role || '').trim().toUpperCase();
    if (actorRole === 'SUPER_ADMIN' || actorRole === 'PLATFORM_OPERATOR') {
        res.status(403).json({
            success: false,
            error: 'Platform roles cannot access dairy operational bills.',
        });
        return { resolved: false };
    }
    const explicitOrg = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.query['organizationId'] ||
        (options.includeBody ? req.body?.organizationId : undefined);
    if (explicitOrg && req.user?.organizationId && explicitOrg !== req.user.organizationId) {
        res.status(403).json({ success: false, error: 'Cross-dairy bills access blocked.' });
        return { resolved: false };
    }
    const organizationId = req.user?.organizationId;
    if (organizationId && tenantDbManager.isPlatformFederationDairy(organizationId)) {
        res.status(403).json({
            success: false,
            error: 'Operational bills are strictly isolated to individual dairy tenant databases.',
        });
        return { resolved: false };
    }
    if (options.requireOrg && !organizationId) {
        res.status(400).json({
            success: false,
            error: 'Dairy organizationId context is required.',
        });
        return { resolved: false };
    }
    return { resolved: true, organizationId };
}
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
        const orgCheck = resolveBillOrgId(req, res);
        if (!orgCheck.resolved)
            return;
        const organizationId = orgCheck.organizationId;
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
        const includeItems = String(req.query['includeItems'] ?? '').toLowerCase() === 'true';
        const query = `
      SELECT 
        mb.id,
        mb.bill_number,
        mb.bill_status,
        mb.payment_status,
        mb.amount_paid,
        mb.remaining_payable,
        mb.paid_at,
        mb.last_payment_reference,
        mb.customer_id,
        mb.organization_id,
        mb.opening_balance,
        mb.total_milk_weight,
        mb.gross_milk_amount,
        mb.feed_purchases_debit,
        COALESCE(mb.feed_repayment_credits, 0.00) AS feed_repayment_credits,
        COALESCE(mb.feed_return_credits, 0.00) AS feed_return_credits,
        mb.advances_debit,
        COALESCE(mb.advance_installment_debit, 0.00) AS advance_installment_debit,
        mb.deductions_debit,
        mb.bonus_credits_amount,
        mb.other_credits_amount,
        mb.other_debits_amount,
        mb.total_credits,
        mb.total_debits,
        mb.settled_payouts_amount,
        COALESCE(mb.pending_payout_reservations, 0.00) AS pending_payout_reservations,
        mb.closing_balance,
        mb.net_payable_amount,
        COALESCE(mb.amount_due_to_dairy, GREATEST(0.00, -mb.closing_balance)) AS amount_due_to_dairy,
        mb.is_negative_balance,
        mb.generated_at,
        mb.generated_by,
        mb.created_at,
        bp.period_name,
        bp.start_date,
        bp.end_date,
        bp.cycle_type,
        c.farmer_code,
        c.full_name
      FROM monthly_bills mb
      LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
      JOIN customers c ON c.id = mb.customer_id
      WHERE mb.organization_id = $1
      ORDER BY mb.created_at DESC
      LIMIT 100;
    `;
        const client = await getStrictPaymentTenantDb(organizationId);
        const result = await client.query(query, [organizationId]);
        const itemsByBill = new Map();
        if (includeItems && result.rows.length > 0) {
            const billIds = result.rows.map((r) => r.id);
            const itemsRes = await client.query(`SELECT id, bill_id, item_type, reference_id, item_date, shift_type, milk_category,
                quantity, measurement_unit, fat_percentage, snf_percentage, rate_per_unit,
                amount, direction, description, created_at
         FROM monthly_bill_items
         WHERE bill_id = ANY($1::uuid[])
         ORDER BY item_date ASC, created_at ASC;`, [billIds]);
            for (const row of itemsRes.rows) {
                const list = itemsByBill.get(row.bill_id) ?? [];
                list.push(mapBillItemRow(row));
                itemsByBill.set(row.bill_id, list);
            }
        }
        const bills = result.rows.map((b) => {
            const periodStart = toIsoDateOnly(b.start_date) ?? '';
            const periodEnd = toIsoDateOnly(b.end_date) ?? '';
            const totalMilkWeight = Number(b.total_milk_weight ?? 0);
            const openingBalancePaise = toPaiseHalfUp(Number(b.opening_balance ?? 0));
            const grossMilkPaise = toPaiseHalfUp(Number(b.gross_milk_amount ?? 0));
            const feedPurchasesPaise = toPaiseHalfUp(Number(b.feed_purchases_debit ?? 0));
            const feedRepaymentPaise = toPaiseHalfUp(Number(b.feed_repayment_credits ?? 0));
            const feedReturnPaise = toPaiseHalfUp(Number(b.feed_return_credits ?? 0));
            const feedNetDebitPaise = feedPurchasesPaise - feedRepaymentPaise - feedReturnPaise;
            const advanceInstallmentPaise = toPaiseHalfUp(Number(b.advance_installment_debit ?? 0));
            const netPayablePaise = toPaiseHalfUp(Number(b.net_payable_amount ?? 0));
            const closingBalancePaise = toPaiseHalfUp(Number(b.closing_balance ?? 0));
            const amountDueToDairyPaise = toPaiseHalfUp(Number(b.amount_due_to_dairy ?? Math.max(0, -Number(b.closing_balance ?? 0))));
            const amountPaidPaise = b.amount_paid != null ? toPaiseHalfUp(Number(b.amount_paid)) : 0;
            const remainingPayablePaise = b.remaining_payable != null
                ? toPaiseHalfUp(Number(b.remaining_payable))
                : Math.max(0, netPayablePaise - amountPaidPaise);
            const netPayableAmount = fromPaise(netPayablePaise);
            const amountPaid = fromPaise(amountPaidPaise);
            const remainingPayable = fromPaise(remainingPayablePaise);
            const paymentStatus = String(b.payment_status ?? (netPayablePaise <= 0 ? 'PAID' : amountPaidPaise >= netPayablePaise ? 'PAID' : amountPaidPaise > 0 ? 'PARTIALLY_PAID' : 'UNPAID'));
            const billStatus = String(b.bill_status ?? 'GENERATED');
            const otherAdjustments = fromPaise(toPaiseHalfUp(Number(b.other_credits_amount ?? 0)) - toPaiseHalfUp(Number(b.other_debits_amount ?? 0)));
            return {
                id: b.id,
                dairyId: b.organization_id ?? organizationId,
                billNumber: b.bill_number,
                billStatus,
                paymentStatus,
                status: paymentStatus === 'PAID' ? 'PAID' : billStatus,
                customerId: b.customer_id,
                customerCode: b.farmer_code ?? null,
                customerName: b.full_name ?? null,
                periodStart,
                periodEnd,
                cycleType: b.cycle_type ?? null,
                cycleName: b.period_name ?? (periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : 'Settlement Cycle'),
                openingBalance: fromPaise(openingBalancePaise),
                totalMilkWeight,
                grossMilkAmount: fromPaise(grossMilkPaise),
                feedPurchasesDebit: fromPaise(feedPurchasesPaise),
                feedRepaymentCredits: fromPaise(feedRepaymentPaise),
                feedReturnCredits: fromPaise(feedReturnPaise),
                feedNetDebit: fromPaise(feedNetDebitPaise),
                advancesDebit: Number(b.advances_debit ?? 0),
                advanceInstallmentDebit: fromPaise(advanceInstallmentPaise),
                deductionsDebit: Number(b.deductions_debit ?? 0),
                bonusCreditsAmount: Number(b.bonus_credits_amount ?? 0),
                otherCreditsAmount: Number(b.other_credits_amount ?? 0),
                otherDebitsAmount: Number(b.other_debits_amount ?? 0),
                totalCredits: Number(b.total_credits ?? 0),
                totalDebits: Number(b.total_debits ?? fromPaise(feedPurchasesPaise)),
                otherAdjustments,
                closingBalance: fromPaise(closingBalancePaise),
                netPayableAmount,
                amountDueToDairy: fromPaise(amountDueToDairyPaise),
                isNegativeBalance: Boolean(b.is_negative_balance ?? closingBalancePaise < 0),
                settledPayoutsAmount: Number(b.settled_payouts_amount ?? 0),
                pendingPayoutReservations: Number(b.pending_payout_reservations ?? 0),
                amountPaid,
                remainingPayable,
                outstandingBalance: remainingPayable,
                paidAt: b.paid_at ? new Date(b.paid_at).toISOString() : null,
                lastPaymentReference: b.last_payment_reference ?? null,
                generatedBy: b.generated_by ?? 'System',
                generatedAt: b.generated_at
                    ? new Date(b.generated_at).toISOString()
                    : b.created_at
                        ? new Date(b.created_at).toISOString()
                        : new Date().toISOString(),
                ...(includeItems ? { items: itemsByBill.get(b.id) ?? [] } : {}),
            };
        });
        res.json({ success: true, count: bills.length, data: bills });
    }
    catch (err) {
        next(err);
    }
});
router.get('/:billId', authenticate, authorizePermission('bills:view_own', 'billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const billId = req.params['billId'];
        const orgCheck = resolveBillOrgId(req, res, { requireOrg: true });
        if (!orgCheck.resolved || !orgCheck.organizationId)
            return;
        const organizationId = orgCheck.organizationId;
        const client = await getStrictPaymentTenantDb(organizationId);
        const billRes = await client.query(`SELECT mb.*, bp.period_name, bp.start_date, bp.end_date, c.farmer_code, c.full_name
       FROM monthly_bills mb
       LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
       JOIN customers c ON c.id = mb.customer_id
       WHERE mb.id = $1 AND mb.organization_id = $2
       LIMIT 1;`, [billId, organizationId]);
        if (billRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Bill not found' });
            return;
        }
        const b = billRes.rows[0];
        if (req.user?.role === 'FARMER_CUSTOMER' && b.customer_id !== req.user.userId) {
            res.status(403).json({ success: false, error: 'Cross-customer bill access blocked.' });
            return;
        }
        const itemsRes = await client.query(`SELECT id, bill_id, item_type, reference_id, item_date, shift_type, milk_category,
              quantity, measurement_unit, fat_percentage, snf_percentage, rate_per_unit,
              amount, direction, description, created_at
       FROM monthly_bill_items
       WHERE bill_id = $1
       ORDER BY item_date ASC, created_at ASC;`, [billId]);
        const netPayableAmount = Number(b.net_payable_amount ?? 0);
        const amountPaid = b.amount_paid != null ? Number(b.amount_paid) : 0;
        const remainingPayable = b.remaining_payable != null ? Number(b.remaining_payable) : Math.max(0, netPayableAmount - amountPaid);
        const paymentStatus = String(b.payment_status ?? (netPayableAmount <= 0 ? 'PAID' : amountPaid >= netPayableAmount ? 'PAID' : amountPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID'));
        const billStatus = String(b.bill_status ?? 'GENERATED');
        const periodStart = toIsoDateOnly(b.start_date) ?? '';
        const periodEnd = toIsoDateOnly(b.end_date) ?? '';
        res.json({
            success: true,
            data: {
                id: b.id,
                dairyId: b.organization_id ?? organizationId,
                billNumber: b.bill_number,
                billStatus,
                paymentStatus,
                status: paymentStatus === 'PAID' ? 'PAID' : billStatus,
                customerId: b.customer_id,
                customerCode: b.farmer_code ?? null,
                customerName: b.full_name ?? null,
                periodStart,
                periodEnd,
                cycleName: b.period_name ?? (periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : 'Settlement Cycle'),
                openingBalance: Number(b.opening_balance ?? 0),
                totalMilkWeight: Number(b.total_milk_weight ?? 0),
                grossMilkAmount: Number(b.gross_milk_amount ?? 0),
                feedPurchasesDebit: Number(b.feed_purchases_debit ?? 0),
                feedRepaymentCredits: Number(b.feed_repayment_credits ?? 0),
                feedReturnCredits: Number(b.feed_return_credits ?? 0),
                feedNetDebit: fromPaise(toPaiseHalfUp(Number(b.feed_purchases_debit ?? 0)) -
                    toPaiseHalfUp(Number(b.feed_repayment_credits ?? 0)) -
                    toPaiseHalfUp(Number(b.feed_return_credits ?? 0))),
                totalCredits: Number(b.total_credits ?? 0),
                bonusCreditsAmount: Number(b.bonus_credits_amount ?? 0),
                otherDebits: fromPaise(toPaiseHalfUp(Number(b.advances_debit ?? 0)) +
                    toPaiseHalfUp(Number(b.advance_installment_debit ?? 0)) +
                    toPaiseHalfUp(Number(b.deductions_debit ?? 0)) +
                    toPaiseHalfUp(Number(b.other_debits_amount ?? 0))),
                advancesDebit: Number(b.advances_debit ?? 0),
                advanceInstallmentDebit: Number(b.advance_installment_debit ?? 0),
                deductionsDebit: Number(b.deductions_debit ?? 0),
                otherCreditsAmount: Number(b.other_credits_amount ?? 0),
                otherDebitsAmount: Number(b.other_debits_amount ?? 0),
                cancellationReason: b.cancellation_reason ?? null,
                totalDebits: Number(b.total_debits ?? 0),
                closingBalance: Number(b.closing_balance ?? 0),
                netPayableAmount,
                amountDueToDairy: Number(b.amount_due_to_dairy ?? Math.max(0, -Number(b.closing_balance ?? 0))),
                isNegativeBalance: Boolean(b.is_negative_balance ?? Number(b.closing_balance ?? 0) < 0),
                settledPayoutsAmount: Number(b.settled_payouts_amount ?? 0),
                pendingPayoutReservations: Number(b.pending_payout_reservations ?? 0),
                amountPaid,
                remainingPayable,
                paidAt: b.paid_at ? new Date(b.paid_at).toISOString() : null,
                lastPaymentReference: b.last_payment_reference ?? null,
                generatedAt: b.generated_at ? new Date(b.generated_at).toISOString() : new Date().toISOString(),
                items: itemsRes.rows.map(mapBillItemRow),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/:billId/pdf', authenticate, authorizePermission('bills:view_own', 'billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const billId = req.params['billId'];
        const orgCheck = resolveBillOrgId(req, res, { requireOrg: true });
        if (!orgCheck.resolved || !orgCheck.organizationId)
            return;
        const organizationId = orgCheck.organizationId;
        const client = await getStrictPaymentTenantDb(organizationId);
        const billRes = await client.query(`SELECT mb.*, bp.period_name, bp.start_date, bp.end_date, bp.cycle_type,
              c.farmer_code, c.full_name, c.normalized_mobile_number AS phone_number,
              dc.name AS center_name, dc.code AS center_code,
              o.name AS organization_name
       FROM monthly_bills mb
       LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
       JOIN customers c ON c.id = mb.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = mb.center_id
       LEFT JOIN organizations o ON o.id = mb.organization_id
       WHERE mb.id = $1 AND mb.organization_id = $2
       LIMIT 1;`, [billId, organizationId]);
        if (billRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Bill not found' });
            return;
        }
        const b = billRes.rows[0];
        const isCustomerCaller = req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER';
        if (isCustomerCaller && b.customer_id !== req.user?.userId && b.customer_id !== req.user?.globalCustomerId) {
            res.status(403).json({ success: false, error: 'Cross-customer bill PDF access blocked.' });
            return;
        }
        if (!isCustomerCaller) {
            const centerScope = await resolveStaffCenterScope(req, {
                organizationId,
                db: client,
                allowSuperAdmin: true,
                verifyDbAssignments: true,
                requiredOrgPermissions: ['billing:read', 'billing:manage', 'reports:dairy_read'],
                requiredCenterPermissions: ['billing:read', 'billing:manage', 'reports:dairy_read'],
            });
            if (!centerScope.isOrganizationWide && b.center_id && !centerScope.allowedCenterIds.includes(String(b.center_id))) {
                res.status(403).json({ success: false, error: 'Cross-center bill PDF access blocked.' });
                return;
            }
        }
        const itemsRes = await client.query(`SELECT item_type, item_date, shift_type, milk_category, quantity, measurement_unit,
              fat_percentage, snf_percentage, rate_per_unit, amount, direction, description
       FROM monthly_bill_items
       WHERE bill_id = $1
       ORDER BY item_date ASC, created_at ASC;`, [billId]);
        const locale = normalizeReportLocale(req.query['locale'] || req.headers['accept-language']);
        const netPayable = Number(b.net_payable_amount || 0);
        const amountPaid = Number(b.amount_paid ?? b.settled_payouts_amount ?? 0);
        const remainingDue = Number(b.remaining_payable ?? Math.max(0, netPayable - amountPaid));
        const unitSummary = itemsRes.rows.reduce((acc, r) => {
            if (String(r.item_type || '').includes('MILK')) {
                const u = String(r.measurement_unit || 'LITERS').toUpperCase();
                if (u === 'KG')
                    acc.kg += Number(r.quantity || 0);
                else if (u === 'LITERS')
                    acc.liters += Number(r.quantity || 0);
            }
            return acc;
        }, { kg: 0, liters: 0 });
        const pdfBuf = await buildPdfReportBuffer({
            documentType: 'MONTHLY_BILL',
            title: tr(locale, 'doc_MONTHLY_BILL'),
            subtitle: `${tr(locale, 'colBillNumber')}: ${b.bill_number} • ${trStatus(locale, b.bill_status)}`,
            referenceNumber: String(b.bill_number || billId.slice(0, 10)),
            dairyName: String(b.organization_name || 'DFarm Cooperative Dairy'),
            centerLabel: `${b.center_name || 'Main Center'}${b.center_code ? ` (${b.center_code})` : ''}`,
            periodLabel: `${toIsoDateOnly(b.start_date) || ''} – ${toIsoDateOnly(b.end_date) || ''}`,
            generatedAtIso: (b.generated_at ? new Date(b.generated_at) : new Date()).toISOString(),
            locale,
            orientation: 'portrait',
            partyInfo: [
                { label: tr(locale, 'farmerLabel'), value: `${b.full_name} (${maskPhoneNumber(b.phone_number)})` },
                { label: tr(locale, 'farmerCodeLabel'), value: String(b.farmer_code || '—') },
                { label: tr(locale, 'colStatus'), value: trStatus(locale, b.bill_status) },
                { label: tr(locale, 'colPaymentStatus'), value: trStatus(locale, b.payment_status) },
            ],
            kpis: [
                { label: tr(locale, 'colCredit'), value: formatReportCurrency(Number(b.gross_milk_amount || 0), locale) },
                { label: tr(locale, 'colDebit'), value: formatReportCurrency(Number(b.total_debits || 0), locale) },
                { label: tr(locale, 'colAmount'), value: formatReportCurrency(netPayable, locale) },
                { label: tr(locale, 'colRemainingDue'), value: formatReportCurrency(remainingDue, locale), tone: remainingDue > 0 ? 'warn' : 'good' },
            ],
            sheets: [
                {
                    name: 'Bill Summary & Items',
                    title: tr(locale, 'doc_MONTHLY_BILL'),
                    columns: [
                        { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 0.9 },
                        { key: 'description', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 2.0 },
                        { key: 'qty', header: tr(locale, 'colQuantity'), type: 'string', widthRatio: 0.9 },
                        { key: 'quality', header: `${tr(locale, 'colFat')} / ${tr(locale, 'colSnf')}`, type: 'string', widthRatio: 1.0 },
                        { key: 'direction', header: tr(locale, 'colType'), type: 'string', widthRatio: 0.8 },
                        { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                    ],
                    rows: itemsRes.rows.map((row) => {
                        const unitLabel = String(row.measurement_unit || '').toUpperCase();
                        return {
                            date: toIsoDateOnly(row.item_date) || '',
                            description: row.description || String(row.item_type || '').replace(/_/g, ' '),
                            qty: row.quantity != null ? `${formatReportNumber(Number(row.quantity), locale, 2)} ${unitLabel}` : '—',
                            quality: row.fat_percentage != null ? `${Number(row.fat_percentage).toFixed(1)} / ${Number(row.snf_percentage || 0).toFixed(1)}` : '—',
                            direction: trStatus(locale, row.direction || 'CREDIT'),
                            amount: Number(row.amount || 0),
                        };
                    }),
                    totalsRow: {
                        date: '',
                        description: `${tr(locale, 'totalsRowLabel')} (${tr(locale, 'colPaidAmount')}: ${formatReportCurrency(amountPaid, locale)})`,
                        qty: `${unitSummary.liters > 0 ? `${unitSummary.liters.toFixed(2)} L` : ''}${unitSummary.kg > 0 ? ` ${unitSummary.kg.toFixed(2)} KG` : ''}`.trim(),
                        quality: '',
                        direction: '',
                        amount: netPayable,
                    },
                },
            ],
            notes: [tr(locale, 'privacyNote'), tr(locale, 'mixedUnitNote')],
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="DFarm-Bill-${b.bill_number}.pdf"`);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        res.send(pdfBuf);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:billId/cancel', authenticate, authorizePermission('billing:manage'), async (req, res, next) => {
    try {
        const billId = req.params['billId'];
        const reason = String(req.body?.reason || '').trim();
        if (reason.length < 3) {
            res.status(400).json({ success: false, error: 'Cancellation reason (min 3 characters) is mandatory.' });
            return;
        }
        const orgCheck = resolveBillOrgId(req, res, { requireOrg: true, includeBody: true });
        if (!orgCheck.resolved || !orgCheck.organizationId)
            return;
        const organizationId = orgCheck.organizationId;
        if (!req.user?.userId) {
            res.status(401).json({ success: false, error: 'Authenticated operator context required.' });
            return;
        }
        const cancelActor = {
            userId: req.user.userId,
            role: req.user.role,
            actorType: req.user.actorType,
            centerId: req.user.centerId,
            centerIds: req.user.centerIds,
        };
        const client = await getStrictPaymentTenantDb(organizationId);
        const outcome = await client.withTransaction(async (tx) => {
            const bRes = await tx.query(`SELECT * FROM monthly_bills WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [billId, organizationId]);
            if (bRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Bill not found' };
            }
            const bill = bRes.rows[0];
            if (bill.bill_status === 'CANCELLED') {
                const advanceReversal = await advanceService.reverseBillAdvanceRecoveriesInTransaction(tx, organizationId, billId, cancelActor, reason, typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);
                return { ok: true, alreadyCancelled: true, bill, advanceReversal };
            }
            if (Number(bill.amount_paid || 0) > 0) {
                return {
                    ok: false,
                    errorStatus: 409,
                    error: `Cannot cancel bill ${bill.bill_number} while ₹${Number(bill.amount_paid).toFixed(2)} of settled payments are allocated. Reverse the payout allocation first.`,
                };
            }
            const upd = await tx.query(`UPDATE monthly_bills
         SET bill_status = 'CANCELLED',
             remaining_payable = 0.00,
             cancelled_at = NOW(),
             cancelled_by = $1,
             cancellation_reason = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *;`, [req.user.userId, reason, billId]);
            const advanceReversal = await advanceService.reverseBillAdvanceRecoveriesInTransaction(tx, organizationId, billId, cancelActor, reason, typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);
            await tx.query(`INSERT INTO audit_logs (
          organization_id, center_id, user_id, action, entity_type, entity_id, new_values
        ) VALUES ($1, $2, $3, 'MONTHLY_BILL_CANCELLED', 'MONTHLY_BILL', $4, $5::jsonb);`, [
                organizationId,
                bill.center_id,
                req.user.userId,
                billId,
                JSON.stringify({
                    billNumber: bill.bill_number,
                    reason,
                    previousNetPayable: Number(bill.net_payable_amount || 0),
                    advanceReversal,
                }),
            ]);
            return { ok: true, alreadyCancelled: false, bill: upd.rows[0], advanceReversal };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        res.json({
            success: true,
            message: `Bill ${outcome.bill.bill_number} cancelled with audit entry.`,
            data: outcome.bill,
            advanceReversal: outcome.advanceReversal,
        });
    }
    catch (err) {
        next(err);
    }
});
router.post('/generate', authenticate, authorizePermission('billing:manage'), async (req, res, next) => {
    try {
        const { customerId, periodStart, periodEnd, cycleName: _cycleName, cycleType: _cycleType, applyAdvanceRecovery, advanceRecoveryAmount, } = req.body;
        const orgCheck = resolveBillOrgId(req, res, { requireOrg: true, includeBody: true });
        if (!orgCheck.resolved || !orgCheck.organizationId)
            return;
        const organizationId = orgCheck.organizationId;
        if (!customerId) {
            res.status(400).json({ success: false, error: 'customerId and organizationId are required' });
            return;
        }
        if (!req.user?.userId) {
            res.status(401).json({ success: false, error: 'Authenticated operator context required.' });
            return;
        }
        let effectiveStart;
        let effectiveEnd;
        try {
            const validated = validateStrictBillingPeriodDates(periodStart, periodEnd);
            effectiveStart = validated.periodStart;
            effectiveEnd = validated.periodEnd;
        }
        catch (dateErr) {
            res.status(400).json({
                success: false,
                code: dateErr?.code || 'INVALID_BILLING_PERIOD_DATES',
                error: dateErr?.message || 'Valid YYYY-MM-DD periodStart and periodEnd with periodStart <= periodEnd are required.',
            });
            return;
        }
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const shortBillNonce = Math.random().toString(36).slice(2, 6).toUpperCase();
        const outcome = await tenantDb.withTransaction(async (tx) => {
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
            const cleanFarmerCode = String(customer.farmer_code || resolvedTenantCustomerId.slice(0, 8)).replace(/[^A-Za-z0-9]/g, '');
            const billNumber = `BILL-${effectiveStart.replace(/-/g, '')}-${cleanFarmerCode}-${shortBillNonce}`;
            const allowedCycle = ['DAILY', 'TEN_DAY', 'FIFTEEN_DAY', 'CALENDAR_MONTH', 'CUSTOM_PERIOD'].includes(String(_cycleType || '').toUpperCase())
                ? String(_cycleType).toUpperCase()
                : (effectiveStart === effectiveEnd ? 'DAILY' : 'CALENDAR_MONTH');
            // Ensure billing period exists (serializing concurrent period lookups per center)
            let billingPeriodId;
            let resolvedCycleName = typeof _cycleName === 'string' && _cycleName.trim() ? _cycleName.trim() : (allowedCycle === 'DAILY' ? 'Daily Settlement' : allowedCycle === 'FIFTEEN_DAY' ? 'Fortnightly Settlement' : 'Monthly Settlement');
            const bpRes = await tx.query(`SELECT id, period_name FROM billing_periods WHERE center_id = $1 AND start_date = $2 AND end_date = $3 LIMIT 1 FOR UPDATE;`, [centerId, effectiveStart, effectiveEnd]);
            if (bpRes.rows.length > 0) {
                billingPeriodId = bpRes.rows[0].id;
                if (bpRes.rows[0].period_name) {
                    resolvedCycleName = bpRes.rows[0].period_name;
                }
            }
            else {
                const newBp = await tx.query(`INSERT INTO billing_periods (
            organization_id, center_id, period_name, start_date, end_date, cycle_type, status, generated_by
          ) VALUES (
            $1, $2, $3, $4, $5, $6, 'GENERATED', $7
          ) RETURNING id;`, [organizationId, centerId, resolvedCycleName, effectiveStart, effectiveEnd, allowedCycle, req.user?.userId || null]);
                billingPeriodId = newBp.rows[0].id;
            }
            const existingBillRes = await tx.query(`SELECT id, bill_number FROM monthly_bills
         WHERE customer_id = $1 AND billing_period_id = $2 AND bill_status <> 'CANCELLED'
         LIMIT 1;`, [resolvedTenantCustomerId, billingPeriodId]);
            if (existingBillRes.rows.length > 0) {
                return {
                    ok: false,
                    errorStatus: 409,
                    error: `Monthly bill ${existingBillRes.rows[0].bill_number} already exists for this customer and billing period.`,
                };
            }
            const dairyTimezone = await resolveDairyTimezone(tx, organizationId);
            const canonical = await CanonicalFarmerAccountingService.calculateForFarmer(tx, {
                organizationId,
                customerId: resolvedTenantCustomerId,
                centerId,
                periodStart: effectiveStart,
                periodEnd: effectiveEnd,
                dairyTimezone,
                includePendingInstallments: applyAdvanceRecovery !== false,
            });
            const initialPaymentStatus = canonical.netPayablePaise <= 0 ? 'PAID' : 'UNPAID';
            const billRes = await tx.query(`INSERT INTO monthly_bills (
          billing_period_id, customer_id, center_id, organization_id, bill_number, bill_status,
          payment_status, amount_paid, remaining_payable,
          opening_balance,
          total_cow_milk_weight, total_cow_milk_amount, cow_collections_count,
          total_buffalo_milk_weight, total_buffalo_milk_amount, buffalo_collections_count,
          total_milk_collections_count, total_milk_weight, gross_milk_amount,
          bonus_credits_amount, other_credits_amount, total_credits,
          feed_purchases_debit, feed_repayment_credits, feed_return_credits,
          advances_debit, advance_installment_debit, deductions_debit, other_debits_amount, total_debits,
          settled_payouts_amount, pending_payout_reservations,
          closing_balance, net_payable_amount, amount_due_to_dairy, is_negative_balance,
          generated_at, generated_by
         ) VALUES (
          $1, $2, $3, $4, $5, 'GENERATED',
          $6, 0, $7,
          $8,
          $9, $10, $11,
          $12, $13, $14,
          $15, $16, $17,
          $18, $19, $20,
          $21, $22, $23,
          $24, $25, $26, $27, $28,
          $29, $30,
          $31, $32, $33, $34,
          NOW(), $35
         ) RETURNING id;`, [
                billingPeriodId,
                resolvedTenantCustomerId,
                centerId,
                organizationId,
                billNumber,
                initialPaymentStatus,
                canonical.netPayable,
                canonical.openingBalance,
                canonical.cowWeight,
                canonical.cowAmount,
                canonical.cowCount,
                canonical.buffaloWeight,
                canonical.buffaloAmount,
                canonical.buffaloCount,
                canonical.collectionCount,
                canonical.milkQuantity,
                canonical.milkCollectionCredits,
                canonical.bonusCredits,
                canonical.otherCredits,
                canonical.totalCredits,
                canonical.feedPurchaseDebits,
                canonical.feedRepaymentCredits,
                canonical.feedReturnCredits,
                canonical.legacyAdvanceDebits,
                canonical.advanceInstallmentDebits,
                canonical.otherAuthorizedDebits,
                canonical.otherDebits,
                canonical.totalDebits,
                canonical.settledPayouts,
                canonical.pendingPayoutReservations,
                canonical.closingBalance,
                canonical.netPayable,
                canonical.amountDueToDairy,
                canonical.isNegativeBalance,
                req.user?.userId || null,
            ]);
            const createdBillId = billRes.rows[0].id;
            // Mark any unbilled customer_deductions rows applied to this bill
            for (const dedId of canonical.unbilledDeductionIds) {
                await tx.query(`UPDATE customer_deductions SET is_applied_to_bill = TRUE, applied_bill_id = $1 WHERE id = $2;`, [createdBillId, dedId]);
            }
            const actorCtx = {
                userId: req.user.userId,
                role: req.user.role,
                actorType: req.user.actorType,
                centerId: req.user.centerId,
                centerIds: req.user.centerIds,
            };
            // A. Recover scheduled due INSTALLMENT_SCHEDULE advance installments (already included in canonical totalDebits & netPayable!)
            const postedInstallmentItems = [];
            if (applyAdvanceRecovery !== false) {
                for (const inst of canonical.pendingDueInstallments) {
                    const recOut = await advanceService.recoverInstallmentForBillInTransaction(tx, organizationId, inst.id, actorCtx, {
                        billId: createdBillId,
                        billNumber,
                        businessDate: inst.dueDate,
                        idempotencyKey: `BILL-INST-REC-${createdBillId}-${inst.id}`,
                    });
                    postedInstallmentItems.push({
                        refId: recOut.ledgerTransactionId,
                        date: inst.dueDate,
                        amount: recOut.amount,
                        desc: `Advance installment #${inst.installmentNumber} (${inst.advanceNumber || inst.advanceId.slice(0, 8)})`,
                    });
                }
            }
            // B. Backward-compatible recovery tracker for LEGACY_FULL_PRINCIPAL_DEBIT MONTHLY_BILL_DEDUCTION advances
            //    (does NOT double-debit CUSTOMER_PAYABLE — principal was already debited at disbursement!)
            if (applyAdvanceRecovery !== false && (advanceRecoveryAmount == null || Number(advanceRecoveryAmount) > 0)) {
                const activeLegacyAdvs = await tx.query(`SELECT id, outstanding_amount, recovery_type FROM customer_advances
           WHERE customer_id = $1 AND organization_id = $2
             AND status = 'ACTIVE' AND outstanding_amount > 0
             AND COALESCE(accounting_mode, 'LEGACY_FULL_PRINCIPAL_DEBIT') = 'LEGACY_FULL_PRINCIPAL_DEBIT'
             AND recovery_type IN ('MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS')
           ORDER BY advance_date ASC FOR UPDATE;`, [resolvedTenantCustomerId, organizationId]);
                let budgetPaise = advanceRecoveryAmount != null
                    ? toPaiseHalfUp(Number(advanceRecoveryAmount))
                    : canonical.netPayablePaise;
                for (const adv of activeLegacyAdvs.rows) {
                    if (budgetPaise <= 0)
                        break;
                    const outPaise = toPaiseHalfUp(Number(adv.outstanding_amount || 0));
                    const recoverPaise = Math.min(budgetPaise, outPaise);
                    if (recoverPaise > 0) {
                        await advanceService.recoverAdvanceInTransaction(tx, organizationId, adv.id, actorCtx, {
                            amount: fromPaise(recoverPaise),
                            recoveryMode: 'BILL_DEDUCTION',
                            referenceBillId: createdBillId,
                            referenceNumber: billNumber,
                            notes: `Auto-recovered during bill ${billNumber} (${effectiveStart} to ${effectiveEnd})`,
                            idempotencyKey: `BILL-ADV-REC-${createdBillId}-${adv.id}`,
                        });
                        budgetPaise -= recoverPaise;
                    }
                }
            }
            // Populate date-wise itemized milk collection statements
            for (const mc of canonical.milkCollections) {
                await tx.query(`INSERT INTO monthly_bill_items (
            bill_id, item_type, reference_id, item_date, shift_type, milk_category,
            quantity, measurement_unit, fat_percentage, snf_percentage, rate_per_unit,
            amount, direction, description
          ) VALUES (
            $1, 'MILK_COLLECTION', $2, $3, $4, $5,
            $6, $7, $8, $9, $10,
            $11, 'CREDIT', $12
          );`, [
                    createdBillId,
                    mc.id,
                    mc.businessDate,
                    mc.shiftType,
                    mc.milkCategory,
                    mc.netWeight,
                    mc.measurementUnit,
                    mc.fatPercentage,
                    mc.snfPercentage,
                    mc.appliedRatePerUnit,
                    mc.amount,
                    `${mc.milkCategory} Milk collection (${mc.businessDate})`,
                ]);
            }
            // Populate itemized non-milk ledger items (including FEED_PURCHASE, FEED_REPAYMENT, FEED_RETURN, etc.)
            for (const lt of canonical.ledgerLineItems) {
                await tx.query(`INSERT INTO monthly_bill_items (
            bill_id, item_type, reference_id, item_date, quantity, measurement_unit,
            amount, direction, description
          ) VALUES (
            $1, $2, $3, $4, 1, 'COUNT',
            $5, $6, $7
          );`, [
                    createdBillId,
                    lt.billItemType,
                    lt.id,
                    lt.businessDate,
                    lt.amount,
                    lt.direction,
                    lt.description,
                ]);
            }
            // Populate scheduled advance installment line items posted atomically with this bill
            for (const instItem of postedInstallmentItems) {
                await tx.query(`INSERT INTO monthly_bill_items (
            bill_id, item_type, reference_id, item_date, quantity, measurement_unit,
            amount, direction, description
          ) VALUES (
            $1, 'ADVANCE_RECOVERY', $2, $3, 1, 'COUNT',
            $4, 'DEBIT', $5
          );`, [createdBillId, instItem.refId, instItem.date, instItem.amount, instItem.desc]);
            }
            return {
                ok: true,
                id: createdBillId,
                billNumber,
                centerId,
                customerCode: customer.farmer_code || null,
                customerName: customer.full_name,
                customerId: resolvedTenantCustomerId,
                periodStart: effectiveStart,
                periodEnd: effectiveEnd,
                cycleName: resolvedCycleName,
                billStatus: 'GENERATED',
                paymentStatus: initialPaymentStatus,
                amountPaid: 0,
                remainingPayable: canonical.netPayable,
                openingBalance: canonical.openingBalance,
                totalMilkWeight: canonical.milkQuantity,
                grossMilkAmount: canonical.milkCollectionCredits,
                feedPurchasesDebit: canonical.feedPurchaseDebits,
                feedRepaymentCredits: canonical.feedRepaymentCredits,
                feedReturnCredits: canonical.feedReturnCredits,
                feedNetDebit: canonical.feedNetDebit,
                advancesDebit: canonical.legacyAdvanceDebits,
                advanceInstallmentDebit: canonical.advanceInstallmentDebits,
                bonusCreditsAmount: canonical.bonusCredits,
                otherCreditsAmount: canonical.otherCredits,
                otherDebitsAmount: canonical.otherDebits,
                settledPayoutsAmount: canonical.settledPayouts,
                pendingPayoutReservations: canonical.pendingPayoutReservations,
                totalCredits: canonical.totalCredits,
                totalDebits: canonical.totalDebits,
                closingBalance: canonical.closingBalance,
                netPayableAmount: canonical.netPayable,
                amountDueToDairy: canonical.amountDueToDairy,
                isNegativeBalance: canonical.isNegativeBalance,
                reconciliationErrors: canonical.reconciliationErrors,
                warnings: canonical.warnings,
                sourceCollectionIds: canonical.sourceCollectionIds,
                sourceLedgerTransactionIds: canonical.sourceLedgerTransactionIds,
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({ success: false, error: outcome.error });
            return;
        }
        try {
            realtimePublisher.broadcast({
                eventId: `EVT-BILL-${outcome.id}`,
                eventType: 'BILL_GENERATED',
                schemaVersion: 1,
                organizationId,
                centerId: outcome.centerId || null,
                entityId: outcome.id,
                aggregateVersion: 1,
                occurredAt: new Date().toISOString(),
                publishedAt: new Date().toISOString(),
                payload: {
                    billId: outcome.id,
                    billNumber: outcome.billNumber,
                    customerId: outcome.customerId,
                    totalMilkWeight: outcome.totalMilkWeight,
                    netPayableAmount: outcome.netPayableAmount,
                },
            });
        }
        catch { }
        res.status(201).json({
            success: true,
            message: `Bill ${outcome.billNumber} generated for ${outcome.customerName}`,
            data: {
                id: outcome.id,
                dairyId: organizationId,
                billNumber: outcome.billNumber,
                billStatus: outcome.billStatus,
                paymentStatus: outcome.paymentStatus,
                status: outcome.paymentStatus === 'PAID' ? 'PAID' : outcome.billStatus,
                customerId: outcome.customerId,
                customerCode: outcome.customerCode,
                customerName: outcome.customerName,
                periodStart: outcome.periodStart,
                periodEnd: outcome.periodEnd,
                cycleName: outcome.cycleName,
                openingBalance: outcome.openingBalance,
                totalMilkWeight: outcome.totalMilkWeight,
                grossMilkAmount: outcome.grossMilkAmount,
                feedPurchasesDebit: outcome.feedPurchasesDebit,
                feedRepaymentCredits: outcome.feedRepaymentCredits,
                feedReturnCredits: outcome.feedReturnCredits,
                feedNetDebit: outcome.feedNetDebit,
                advancesDebit: outcome.advancesDebit,
                advanceInstallmentDebit: outcome.advanceInstallmentDebit,
                bonusCreditsAmount: outcome.bonusCreditsAmount,
                otherCreditsAmount: outcome.otherCreditsAmount,
                otherDebitsAmount: outcome.otherDebitsAmount,
                settledPayoutsAmount: outcome.settledPayoutsAmount,
                pendingPayoutReservations: outcome.pendingPayoutReservations,
                totalCredits: outcome.totalCredits,
                totalDebits: outcome.totalDebits,
                closingBalance: outcome.closingBalance,
                netPayableAmount: outcome.netPayableAmount,
                amountDueToDairy: outcome.amountDueToDairy,
                isNegativeBalance: outcome.isNegativeBalance,
                amountPaid: outcome.amountPaid,
                remainingPayable: outcome.remainingPayable,
                reconciliationErrors: outcome.reconciliationErrors,
                warnings: outcome.warnings,
                sourceCollectionIds: outcome.sourceCollectionIds,
                sourceLedgerTransactionIds: outcome.sourceLedgerTransactionIds,
                generatedAt: new Date().toISOString(),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
function mapBillItemRow(row) {
    return {
        id: row.id,
        billId: row.bill_id,
        itemType: row.item_type,
        referenceId: row.reference_id ?? null,
        itemDate: toIsoDateOnly(row.item_date) ?? '',
        shiftType: row.shift_type ?? null,
        milkCategory: row.milk_category ?? null,
        quantity: Number(row.quantity ?? 0),
        measurementUnit: row.measurement_unit ?? 'KG',
        fatPercentage: row.fat_percentage != null ? Number(row.fat_percentage) : null,
        snfPercentage: row.snf_percentage != null ? Number(row.snf_percentage) : null,
        ratePerUnit: row.rate_per_unit != null ? Number(row.rate_per_unit) : null,
        amount: Number(row.amount ?? 0),
        direction: row.direction ?? 'CREDIT',
        description: row.description ?? null,
    };
}
function toIsoDateOnly(value) {
    if (!value)
        return null;
    if (value instanceof Date)
        return value.toISOString().split('T')[0] ?? null;
    const s = String(value).trim();
    if (!s)
        return null;
    return s.length >= 10 ? s.slice(0, 10) : s;
}
export const billsRoutes = router;
//# sourceMappingURL=bills.routes.js.map