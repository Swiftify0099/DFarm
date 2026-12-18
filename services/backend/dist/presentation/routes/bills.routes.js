import { Router } from 'express';
import { GetCustomerBillsUseCase } from '../../application/use-cases/index.js';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { resolveStaffCenterScope } from '../middleware/centerScope.js';
import { getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { advanceService } from '../../application/services/AdvanceService.js';
import { buildPdfReportBuffer } from '../../application/services/reporting/ReportPdfGenerator.js';
import { formatReportCurrency, formatReportNumber, maskPhoneNumber, normalizeReportLocale, tr, trStatus, } from '../../application/services/reporting/ReportLocalization.js';
const router = Router();
const getBillsUseCase = new GetCustomerBillsUseCase();
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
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
        mb.total_milk_weight,
        mb.gross_milk_amount,
        mb.feed_purchases_debit,
        mb.other_credits_amount,
        mb.other_debits_amount,
        mb.total_debits,
        mb.settled_payouts_amount,
        mb.closing_balance,
        mb.net_payable_amount,
        mb.generated_at,
        mb.generated_by,
        mb.created_at,
        bp.period_name,
        bp.start_date,
        bp.end_date,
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
            const grossMilkAmount = Number(b.gross_milk_amount ?? 0);
            const feedPurchasesDebit = Number(b.feed_purchases_debit ?? 0);
            const netPayableAmount = Number(b.net_payable_amount ?? 0);
            const amountPaid = b.amount_paid != null ? Number(b.amount_paid) : 0;
            const remainingPayable = b.remaining_payable != null
                ? Number(b.remaining_payable)
                : Math.max(0, netPayableAmount - amountPaid);
            const paymentStatus = String(b.payment_status ?? (netPayableAmount <= 0 ? 'PAID' : amountPaid >= netPayableAmount ? 'PAID' : amountPaid > 0 ? 'PARTIALLY_PAID' : 'UNPAID'));
            const billStatus = String(b.bill_status ?? 'GENERATED');
            const otherAdjustments = Number(b.other_credits_amount ?? 0) - Number(b.other_debits_amount ?? 0);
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
                cycleName: b.period_name ?? (periodStart && periodEnd ? `${periodStart} to ${periodEnd}` : 'Settlement Cycle'),
                totalMilkWeight,
                grossMilkAmount,
                feedPurchasesDebit,
                totalDebits: Number(b.total_debits ?? feedPurchasesDebit),
                otherAdjustments,
                netPayableAmount,
                settledPayoutsAmount: Number(b.settled_payouts_amount ?? 0),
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
                totalMilkWeight: Number(b.total_milk_weight ?? 0),
                grossMilkAmount: Number(b.gross_milk_amount ?? 0),
                feedPurchasesDebit: Number(b.feed_purchases_debit ?? 0),
                totalCredits: undefined,
                bonusCreditsAmount: Number(b.bonus_credits_amount ?? 0),
                otherDebits: Number(b.advances_debit ?? 0) + Number(b.deductions_debit ?? 0) + Number(b.other_debits_amount ?? 0),
                advancesDebit: Number(b.advances_debit ?? 0),
                deductionsDebit: Number(b.deductions_debit ?? 0),
                otherCreditsAmount: Number(b.other_credits_amount ?? 0),
                cancellationReason: b.cancellation_reason ?? null,
                totalDebits: Number(b.total_debits ?? 0),
                netPayableAmount,
                settledPayoutsAmount: Number(b.settled_payouts_amount ?? 0),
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
            // Opening balance carried from before periodStart
            const opBalRes = await tx.query(`SELECT COALESCE(SUM(CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END), 0.00) AS opening_balance
         FROM ledger_transactions
         WHERE customer_id = $1
           AND organization_id = $2
           AND created_at::date < $3::date;`, [resolvedTenantCustomerId, organizationId, effectiveStart]);
            const openingBalancePaise = Math.round((Number(opBalRes.rows[0]?.opening_balance || 0) + Number.EPSILON) * 100);
            // Sum period debits, credits & settled payouts from immutable ledger_transactions
            const ledgerPeriodRes = await tx.query(`SELECT
           COALESCE(SUM(CASE WHEN transaction_type = 'FEED_PURCHASE_DEBIT' THEN amount ELSE 0 END), 0) AS feed_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('ADVANCE_DEBIT', 'CUSTOMER_ADVANCE_DEBIT') THEN amount ELSE 0 END), 0) AS advance_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('DEDUCTION_DEBIT', 'AUTHORIZED_DEDUCTION_DEBIT', 'RETAIL_MILK_SALE_DEBIT', 'DAIRY_MILK_SALE_DEBIT') THEN amount ELSE 0 END), 0) AS deduction_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('LEDGER_ADJUSTMENT_DEBIT', 'APPROVED_ADJUSTMENT_DEBIT', 'ANNUAL_BONUS_REVERSAL_DEBIT') AND COALESCE(reference_entity, '') <> 'MILK_COLLECTION' THEN amount ELSE 0 END), 0) AS other_debits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('LEDGER_ADJUSTMENT_CREDIT', 'APPROVED_ADJUSTMENT_CREDIT', 'RETAIL_MILK_RETURN_CREDIT', 'RETAIL_MILK_PAYMENT_CREDIT', 'RETAIL_MILK_SALE_REVERSAL_CREDIT', 'ADVANCE_RECOVERY_CREDIT') AND COALESCE(reference_entity, '') <> 'MILK_COLLECTION' THEN amount ELSE 0 END), 0) AS other_credits,
           COALESCE(SUM(CASE WHEN transaction_type IN ('CUSTOMER_INCENTIVE_CREDIT', 'ANNUAL_BONUS_CREDIT') THEN amount ELSE 0 END), 0) AS bonus_credits,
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
            const bonusCreditsPaise = Math.round((Number(lp.bonus_credits || 0) + Number.EPSILON) * 100);
            const otherCreditsPaise = Math.round((Number(lp.other_credits || 0) + Number.EPSILON) * 100) + bonusCreditsPaise;
            const settledPayoutsPaise = Math.round((Number(lp.settled_payouts || 0) + Number.EPSILON) * 100);
            const totalCreditsPaise = grossMilkPaise + otherCreditsPaise;
            const totalDebitsPaise = feedDebitPaise + advanceDebitPaise + deductionDebitPaise + otherDebitPaise;
            const closingBalancePaise = openingBalancePaise + totalCreditsPaise - totalDebitsPaise - settledPayoutsPaise;
            const netPayablePaise = Math.max(0, closingBalancePaise);
            const initialPaymentStatus = netPayablePaise <= 0 ? 'PAID' : 'UNPAID';
            const billRes = await tx.query(`INSERT INTO monthly_bills (
          billing_period_id, customer_id, center_id, organization_id, bill_number, bill_status,
          payment_status, amount_paid, remaining_payable,
          opening_balance,
          total_cow_milk_weight, total_cow_milk_amount, cow_collections_count,
          total_buffalo_milk_weight, total_buffalo_milk_amount, buffalo_collections_count,
          total_milk_collections_count, total_milk_weight, gross_milk_amount,
          bonus_credits_amount, other_credits_amount, total_credits,
          feed_purchases_debit, advances_debit, deductions_debit, other_debits_amount, total_debits,
          settled_payouts_amount, closing_balance, net_payable_amount, is_negative_balance,
          generated_at, generated_by
         ) VALUES (
          $1, $2, $3, $4, $5, 'GENERATED',
          $6, 0, $7,
          $29,
          $8, $9, $10,
          $11, $12, $13,
          $14, $15, $16,
          $30, $17, $18,
          $19, $20, $21, $22, $23,
          $24, $25, $26, $27,
          NOW(), $28
         ) RETURNING id;`, [
                billingPeriodId,
                resolvedTenantCustomerId,
                centerId,
                organizationId,
                billNumber,
                initialPaymentStatus,
                netPayablePaise / 100,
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
                openingBalancePaise / 100,
                bonusCreditsPaise / 100,
            ]);
            const createdBillId = billRes.rows[0].id;
            // Recover active MONTHLY_BILL_DEDUCTION advances tracked for this farmer (without double-debiting ledger)
            if (applyAdvanceRecovery !== false && (advanceRecoveryAmount == null || Number(advanceRecoveryAmount) > 0)) {
                const activeAdvs = await tx.query(`SELECT id, outstanding_amount, recovery_type FROM customer_advances
           WHERE customer_id = $1 AND organization_id = $2
             AND status = 'ACTIVE' AND outstanding_amount > 0
             AND recovery_type IN ('MONTHLY_BILL_DEDUCTION', 'INSTALLMENTS')
           ORDER BY advance_date ASC FOR UPDATE;`, [resolvedTenantCustomerId, organizationId]);
                let budget = advanceRecoveryAmount != null
                    ? Number(advanceRecoveryAmount)
                    : netPayablePaise / 100;
                for (const adv of activeAdvs.rows) {
                    if (budget <= 0)
                        break;
                    const recoverAmt = Math.min(budget, Number(adv.outstanding_amount || 0));
                    if (recoverAmt > 0) {
                        await advanceService.recoverAdvanceInTransaction(tx, organizationId, adv.id, {
                            userId: req.user.userId,
                            role: req.user.role,
                            actorType: req.user.actorType,
                            centerId: req.user.centerId,
                            centerIds: req.user.centerIds,
                        }, {
                            amount: recoverAmt,
                            recoveryMode: 'BILL_DEDUCTION',
                            referenceBillId: createdBillId,
                            referenceNumber: billNumber,
                            notes: `Auto-recovered during bill ${billNumber} (${effectiveStart} to ${effectiveEnd})`,
                            idempotencyKey: `BILL-ADV-REC-${createdBillId}-${adv.id}`,
                        });
                        budget -= recoverAmt;
                    }
                }
            }
            // Populate date-wise itemized milk collection statements
            const milkItemsRes = await tx.query(`SELECT id, business_date, shift_type, milk_category, net_weight,
                COALESCE(measurement_unit, CASE WHEN pricing_unit = 'PER_LITER' THEN 'LITERS' ELSE 'KG' END) AS measurement_unit,
                fat_percentage, snf_percentage, applied_rate_per_unit, total_amount
         FROM milk_collections
         WHERE customer_id = $1
           AND business_date BETWEEN $2 AND $3
           AND COALESCE(transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
         ORDER BY business_date ASC, created_at ASC;`, [resolvedTenantCustomerId, effectiveStart, effectiveEnd]);
            for (const mc of milkItemsRes.rows) {
                const unit = mc.measurement_unit === 'LITERS' ? 'LITERS' : 'KG';
                const itemDate = toIsoDateOnly(mc.business_date) ?? effectiveStart;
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
                    itemDate,
                    mc.shift_type || null,
                    mc.milk_category || null,
                    Number(mc.net_weight ?? 0),
                    unit,
                    mc.fat_percentage != null ? Number(mc.fat_percentage) : null,
                    mc.snf_percentage != null ? Number(mc.snf_percentage) : null,
                    mc.applied_rate_per_unit != null ? Number(mc.applied_rate_per_unit) : null,
                    Number(mc.total_amount ?? 0),
                    `${mc.milk_category || 'Milk'} collection (${itemDate})`,
                ]);
            }
            // Populate non-milk ledger debits/credits for complete date-wise itemized accountability
            const ledgerItemsRes = await tx.query(`SELECT id, transaction_type, amount, description, created_at
         FROM ledger_transactions
         WHERE customer_id = $1
           AND organization_id = $2
           AND created_at::date BETWEEN $3 AND $4
           AND COALESCE(reference_entity, '') <> 'MILK_COLLECTION'
           AND transaction_type IN (
             'FEED_PURCHASE_DEBIT', 'ADVANCE_DEBIT', 'CUSTOMER_ADVANCE_DEBIT',
             'DEDUCTION_DEBIT', 'AUTHORIZED_DEDUCTION_DEBIT',
             'LEDGER_ADJUSTMENT_DEBIT', 'APPROVED_ADJUSTMENT_DEBIT', 'RETAIL_MILK_SALE_DEBIT', 'DAIRY_MILK_SALE_DEBIT',
             'ANNUAL_BONUS_REVERSAL_DEBIT',
             'LEDGER_ADJUSTMENT_CREDIT', 'APPROVED_ADJUSTMENT_CREDIT', 'CUSTOMER_INCENTIVE_CREDIT', 'ANNUAL_BONUS_CREDIT',
             'RETAIL_MILK_RETURN_CREDIT', 'RETAIL_MILK_PAYMENT_CREDIT', 'RETAIL_MILK_SALE_REVERSAL_CREDIT', 'ADVANCE_RECOVERY_CREDIT',
             'PAYMENT_PAYOUT_DEBIT', 'PAYOUT_SETTLEMENT_DEBIT'
           )
         ORDER BY created_at ASC;`, [resolvedTenantCustomerId, organizationId, effectiveStart, effectiveEnd]);
            for (const lt of ledgerItemsRes.rows) {
                const txType = String(lt.transaction_type || '');
                const itemType = txType === 'FEED_PURCHASE_DEBIT' ? 'FEED_PURCHASE' :
                    txType.includes('ADVANCE') ? 'ADVANCE_RECOVERY' :
                        txType.includes('DEDUCTION') || txType.includes('MILK_SALE') ? 'DEDUCTION' :
                            txType.includes('PAYOUT') ? 'SETTLED_PAYMENT' :
                                txType === 'CUSTOMER_INCENTIVE_CREDIT' || txType === 'ANNUAL_BONUS_CREDIT' ? 'INCENTIVE_CREDIT' :
                                    'LEDGER_ADJUSTMENT';
                const direction = txType.endsWith('_CREDIT') ? 'CREDIT' : 'DEBIT';
                await tx.query(`INSERT INTO monthly_bill_items (
            bill_id, item_type, reference_id, item_date, quantity, measurement_unit,
            amount, direction, description
          ) VALUES (
            $1, $2, $3, $4, 1, 'COUNT',
            $5, $6, $7
          );`, [
                    createdBillId,
                    itemType,
                    lt.id,
                    toIsoDateOnly(lt.created_at) ?? effectiveStart,
                    Number(lt.amount ?? 0),
                    direction,
                    lt.description || itemType,
                ]);
            }
            return {
                ok: true,
                id: createdBillId,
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
                remainingPayable: netPayablePaise / 100,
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
                    billNumber,
                    customerId: outcome.customerId,
                    totalMilkWeight: outcome.totalMilkWeight,
                    netPayableAmount: outcome.netPayableAmount,
                },
            });
        }
        catch { }
        res.status(201).json({
            success: true,
            message: `Bill ${billNumber} generated for ${outcome.customerName}`,
            data: {
                id: outcome.id,
                dairyId: organizationId,
                billNumber,
                billStatus: outcome.billStatus,
                paymentStatus: outcome.paymentStatus,
                status: outcome.paymentStatus === 'PAID' ? 'PAID' : outcome.billStatus,
                customerId: outcome.customerId,
                customerCode: outcome.customerCode,
                customerName: outcome.customerName,
                periodStart: outcome.periodStart,
                periodEnd: outcome.periodEnd,
                cycleName: outcome.cycleName,
                totalMilkWeight: outcome.totalMilkWeight,
                grossMilkAmount: outcome.grossMilkAmount,
                feedPurchasesDebit: outcome.feedPurchasesDebit,
                totalDebits: outcome.totalDebits,
                netPayableAmount: outcome.netPayableAmount,
                amountPaid: outcome.amountPaid,
                remainingPayable: outcome.remainingPayable,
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