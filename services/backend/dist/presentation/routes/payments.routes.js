import crypto from 'node:crypto';
import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope } from '../middleware/centerScope.js';
import { paymentRouter } from '../../modules/payments/payment.routes.js';
import { payoutService } from '../../modules/payments/payout.service.js';
import { ensureAuthorizedSuperAdminInTenantDb, getStrictPaymentTenantDb, } from '../../modules/payments/tenant-payment-context.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { getServerNow } from '../../shared/time/serverClock.js';
import { toPaiseHalfUp, fromPaise } from '@dfarm/shared-types';
import { buildPdfReportBuffer } from '../../application/services/reporting/ReportPdfGenerator.js';
import { formatReportCurrency, maskAccountNumber, maskPhoneNumber, normalizeReportLocale, tr, trStatus, } from '../../application/services/reporting/ReportLocalization.js';
const router = Router();
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function resolvePaymentCheckerCapability(organizationId, actorId, actorRole, tenantDb) {
    const roleUpper = String(actorRole || '').trim().toUpperCase();
    const isOwnerOrPlatform = roleUpper === 'SUPER_ADMIN' ||
        roleUpper === 'PRIMARY_DAIRY_ADMIN' ||
        roleUpper === 'DAIRY_OWNER';
    const isDairyAdmin = roleUpper === 'DAIRY_ADMIN';
    let otherCheckersCount = 0;
    try {
        const checkerIds = new Set();
        const controlDb = tenantDbManager.getControlPlaneDb();
        const cpRes = await controlDb.query(`SELECT id FROM users
       WHERE organization_id = $1
         AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
         AND UPPER(COALESCE(user_role, role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
         AND ($2::text IS NULL OR id::text <> $2);`, [organizationId, actorId || null]);
        for (const r of cpRes.rows) {
            if (r.id)
                checkerIds.add(String(r.id));
        }
        if (tenantDb) {
            const tRes = await tenantDb
                .query(`SELECT id FROM users
           WHERE organization_id = $1
             AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
             AND UPPER(role) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
             AND ($2::text IS NULL OR id::text <> $2);`, [organizationId, actorId || null])
                .catch(() => ({ rows: [] }));
            for (const r of tRes.rows) {
                if (r.id)
                    checkerIds.add(String(r.id));
            }
        }
        otherCheckersCount = checkerIds.size;
    }
    catch {
        otherCheckersCount = 0;
    }
    const canSelfApprove = isOwnerOrPlatform || (isDairyAdmin && otherCheckersCount === 0);
    return {
        otherCheckersCount,
        canSelfApprove,
        requiresCheckerApproval: !canSelfApprove,
    };
}
function normalizeBillAllocationsInput(rawAllocations, linkedBillId, paymentAmountPaise) {
    if (Array.isArray(rawAllocations) && rawAllocations.length > 0) {
        const seen = new Set();
        const normalized = [];
        let totalAllocPaise = 0;
        for (const entry of rawAllocations) {
            const billId = typeof entry?.billId === 'string' ? entry.billId.trim() : '';
            const rawAmt = Number(entry?.amount);
            const amtPaise = toPaiseHalfUp(rawAmt);
            if (!UUID_REGEX.test(billId)) {
                return { ok: false, code: 'INVALID_BILL_ID', error: 'Each bill allocation must have a valid billId UUID.' };
            }
            if (seen.has(billId)) {
                return { ok: false, code: 'DUPLICATE_BILL_ALLOCATION', error: `Duplicate allocation for bill '${billId}'.` };
            }
            if (!Number.isFinite(rawAmt) || amtPaise <= 0) {
                return { ok: false, code: 'INVALID_ALLOCATION_AMOUNT', error: 'Each bill allocation amount must be positive.' };
            }
            seen.add(billId);
            totalAllocPaise += amtPaise;
            normalized.push({ billId, amountPaise: amtPaise, amount: fromPaise(amtPaise) });
        }
        if (totalAllocPaise > paymentAmountPaise) {
            return {
                ok: false,
                code: 'BILL_ALLOCATION_SUM_EXCEEDS_PAYMENT',
                error: `Allocated bill sum ₹${fromPaise(totalAllocPaise).toFixed(2)} exceeds payment amount ₹${fromPaise(paymentAmountPaise).toFixed(2)}.`,
            };
        }
        normalized.sort((a, b) => a.billId.localeCompare(b.billId));
        return { ok: true, allocations: normalized };
    }
    if (typeof linkedBillId === 'string' && linkedBillId.trim().length > 0) {
        const cleanId = linkedBillId.trim();
        if (!UUID_REGEX.test(cleanId)) {
            return { ok: false, code: 'INVALID_BILL_ID', error: 'linkedBillId must be a valid bill UUID.' };
        }
        return {
            ok: true,
            allocations: [{ billId: cleanId, amountPaise: paymentAmountPaise, amount: fromPaise(paymentAmountPaise) }],
        };
    }
    return { ok: true, allocations: [] };
}
function serializeAllocationsSignature(allocations) {
    return JSON.stringify([...allocations]
        .sort((a, b) => String(a.billId).localeCompare(String(b.billId)))
        .map((a) => `${a.billId}:${toPaiseHalfUp(Number(a.amount))}`));
}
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
// 1. Get Payment Records for Dairy (Consolidated onto customer_payouts lifecycle, excluding MANUAL_ADJUSTMENT)
router.get('/', authenticate, authorizePermission('billing:read', 'billing:manage', 'passbook:view_own'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictPaymentsOrgId(req, res);
        if (!organizationId)
            return;
        const filterCustomerId = (req.user?.role === 'FARMER_CUSTOMER' ? req.user.userId : req.query['customerId']);
        const statusFilter = typeof req.query['status'] === 'string' && req.query['status'].trim() ? req.query['status'].trim().toUpperCase() : null;
        const client = await getStrictPaymentTenantDb(organizationId);
        let payoutsRows = [];
        try {
            const params = [organizationId];
            let query = `
        SELECT
          cp.id,
          cp.customer_id,
          cp.amount,
          cp.payment_method,
          cp.reference_number,
          cp.status,
          cp.notes,
          cp.batch_id,
          cp.linked_bill_id,
          cp.bill_allocations,
          cp.created_by,
          cp.settled_at,
          cp.created_at,
          cp.approved_at,
          cp.failure_reason,
          c.farmer_code,
          c.full_name,
          pb.batch_number,
          u.full_name AS verified_by_name
        FROM customer_payouts cp
        JOIN customers c ON c.id = cp.customer_id
        LEFT JOIN payment_batches pb ON pb.id = cp.batch_id
        LEFT JOIN users u ON u.id = cp.approved_by
        WHERE cp.organization_id = $1
      `;
            if (filterCustomerId) {
                params.push(filterCustomerId);
                query += ` AND (cp.customer_id = $${params.length} OR c.global_customer_id = $${params.length})`;
            }
            if (statusFilter) {
                params.push(statusFilter);
                query += ` AND UPPER(cp.status) = $${params.length}`;
            }
            query += ` ORDER BY COALESCE(cp.settled_at, cp.created_at) DESC LIMIT 150;`;
            const resPayouts = await client.query(query, params);
            payoutsRows = resPayouts.rows;
        }
        catch (err) {
            if (err?.code !== '42703')
                throw err;
            const params = [organizationId];
            let query = `
        SELECT
          cp.id,
          cp.customer_id,
          cp.amount,
          cp.payment_method,
          cp.reference_number,
          cp.status,
          cp.notes,
          cp.batch_id,
          cp.settled_at,
          cp.created_at,
          c.farmer_code,
          c.full_name
        FROM customer_payouts cp
        JOIN customers c ON c.id = cp.customer_id
        WHERE cp.organization_id = $1
      `;
            if (filterCustomerId) {
                params.push(filterCustomerId);
                query += ` AND (cp.customer_id = $${params.length} OR c.global_customer_id = $${params.length})`;
            }
            query += ` ORDER BY COALESCE(cp.settled_at, cp.created_at) DESC LIMIT 150;`;
            const resPayouts = await client.query(query, params);
            payoutsRows = resPayouts.rows;
        }
        const payments = payoutsRows.map((p) => {
            const parsedAllocs = Array.isArray(p.bill_allocations)
                ? p.bill_allocations
                : typeof p.bill_allocations === 'string'
                    ? (() => { try {
                        return JSON.parse(p.bill_allocations);
                    }
                    catch {
                        return [];
                    } })()
                    : [];
            return {
                id: p.id,
                receiptNumber: `RCP-PAY-${String(p.id).slice(0, 8).toUpperCase()}`,
                customerId: p.customer_id,
                customerCode: p.farmer_code ?? null,
                customerName: p.full_name ?? null,
                amount: Number(p.amount),
                paymentMethod: p.payment_method || 'BANK_TRANSFER',
                transactionReference: p.reference_number || null,
                status: String(p.status || 'DRAFT').toUpperCase(),
                linkedBillId: p.linked_bill_id || null,
                billAllocations: parsedAllocs,
                createdBy: p.created_by || null,
                batchId: p.batch_id || null,
                batchNumber: p.batch_number || null,
                paymentDate: (p.settled_at || p.created_at) ? new Date(p.settled_at || p.created_at).toISOString().slice(0, 10) : '',
                disbursedAt: (p.settled_at || p.created_at) ? new Date(p.settled_at || p.created_at).toISOString() : new Date().toISOString(),
                verifiedBy: p.verified_by_name || (p.status === 'SETTLED' ? 'Authorized Staff' : 'Pending Approval'),
                failureReason: p.failure_reason || null,
                notes: p.notes || null,
            };
        });
        res.json({ success: true, count: payments.length, data: payments });
    }
    catch (err) {
        next(err);
    }
});
// 1b. Payable Customers View — strictly lists farmers with positive payable balance (> 0) and open bills
router.get('/payable-customers', authenticate, authorizePermission('billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictPaymentsOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        const requestedAll = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
            String(req.query['scope'] || '').toUpperCase() === 'ALL';
        const payableScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll,
            allowSuperAdmin: false,
            requiredOrgPermissions: ['billing:read', 'billing:manage'],
            requiredCenterPermissions: ['billing:read', 'billing:manage'],
        });
        const payableParams = [organizationId];
        let centerFilterClause = '';
        if (!payableScope.isOrganizationWide) {
            centerFilterClause = ` AND ${buildSqlInClause('c.primary_center_id', payableScope.allowedCenterIds, payableParams)}`;
        }
        else if (payableScope.effectiveCenterId) {
            payableParams.push(payableScope.effectiveCenterId);
            centerFilterClause = ` AND c.primary_center_id = $${payableParams.length}`;
        }
        const resCust = await client.query(`SELECT
         c.id AS customer_id,
         c.farmer_code,
         c.full_name,
         c.normalized_mobile_number AS mobile_number,
         c.primary_center_id,
         c.bank_verification_status,
         cla.current_balance,
         cla.last_transaction_at
       FROM customer_ledger_accounts cla
       JOIN customers c ON c.id = cla.customer_id
       WHERE cla.organization_id = $1
         AND cla.current_balance > 0.005
         AND COALESCE(c.is_deleted, FALSE) = FALSE
         ${centerFilterClause}
       ORDER BY cla.current_balance DESC, c.farmer_code ASC;`, payableParams);
        const openBillsMap = new Map();
        try {
            const billsRes = await client.query(`SELECT mb.id, mb.customer_id, bp.start_date AS billing_period_start, bp.end_date AS billing_period_end,
                mb.net_payable_amount,
                COALESCE(mb.amount_paid, 0) AS amount_paid,
                COALESCE(mb.remaining_payable, mb.net_payable_amount) AS remaining_payable,
                COALESCE(mb.payment_status, 'UNPAID') AS payment_status
         FROM monthly_bills mb
         LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
         WHERE mb.organization_id = $1
           AND mb.bill_status IN ('APPROVED', 'FINALIZED', 'GENERATED')
           AND COALESCE(mb.remaining_payable, mb.net_payable_amount) > 0.005
         ORDER BY COALESCE(bp.end_date, mb.created_at::date) DESC;`, [organizationId]);
            for (const b of billsRes.rows) {
                const cid = String(b.customer_id);
                if (!openBillsMap.has(cid))
                    openBillsMap.set(cid, []);
                openBillsMap.get(cid).push({
                    id: b.id,
                    periodStart: b.billing_period_start,
                    periodEnd: b.billing_period_end,
                    netPayable: Number(b.net_payable_amount),
                    amountPaid: Number(b.amount_paid || 0),
                    remainingPayable: Number(b.remaining_payable),
                    paymentStatus: b.payment_status,
                });
            }
        }
        catch { }
        const payableCustomers = resCust.rows.map((r) => {
            const openBills = openBillsMap.get(String(r.customer_id)) || [];
            return {
                customerId: r.customer_id,
                farmerCode: r.farmer_code,
                fullName: r.full_name,
                mobileNumber: r.mobile_number,
                centerId: r.primary_center_id,
                payableBalance: Number(Number(r.current_balance).toFixed(2)),
                bankVerificationStatus: r.bank_verification_status || 'UNVERIFIED',
                lastTransactionAt: r.last_transaction_at ? new Date(r.last_transaction_at).toISOString() : null,
                openBills,
                openBillsCount: openBills.length,
            };
        });
        const checkerPolicy = await resolvePaymentCheckerCapability(organizationId, req.user?.userId, req.user?.role, client);
        res.json({ success: true, count: payableCustomers.length, data: payableCustomers, makerCheckerPolicy: checkerPolicy });
    }
    catch (err) {
        next(err);
    }
});
// 1c. List Payment Settlement Batches for Dairy Admin Register
router.get('/batches', authenticate, authorizePermission('billing:read', 'billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictPaymentsOrgId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictPaymentTenantDb(organizationId);
        await resolveStaffCenterScope(req, {
            organizationId,
            db: client,
            requestedCenterId: req.query['centerId'],
            requestedAll: String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
                String(req.query['scope'] || '').toUpperCase() === 'ALL',
            requireOrganizationWide: true,
            allowSuperAdmin: false,
            requiredOrgPermissions: ['billing:read', 'billing:manage'],
        });
        const resBatches = await client.query(`SELECT
         pb.id,
         pb.batch_number,
         pb.status,
         pb.total_amount,
         pb.total_beneficiaries,
         pb.billing_period_start,
         pb.billing_period_end,
         pb.payment_method,
         pb.bank_submission_id,
         pb.bank_batch_reference,
         pb.bank_channel,
         pb.created_at,
         pb.approved_at,
         pb.submitted_at,
         pb.completed_at,
         bs.file_name,
         bs.file_format,
         bs.file_hash_sha256
       FROM payment_batches pb
       LEFT JOIN bank_submissions bs ON bs.id = pb.bank_submission_id
       WHERE pb.organization_id = $1
       ORDER BY pb.created_at DESC
       LIMIT 50;`, [organizationId]);
        res.json({
            success: true,
            count: resBatches.rows.length,
            data: resBatches.rows.map((b) => ({
                id: b.id,
                batchNumber: b.batch_number,
                status: b.status,
                totalAmount: Number(b.total_amount || 0),
                totalBeneficiaries: Number(b.total_beneficiaries || 0),
                billingPeriodStart: b.billing_period_start,
                billingPeriodEnd: b.billing_period_end,
                paymentMethod: b.payment_method,
                bankSubmissionId: b.bank_submission_id || null,
                bankBatchReference: b.bank_batch_reference || null,
                bankChannel: b.bank_channel || null,
                fileName: b.file_name || null,
                fileFormat: b.file_format || null,
                fileHashSha256: b.file_hash_sha256 || null,
                createdAt: b.created_at,
                approvedAt: b.approved_at,
                submittedAt: b.submitted_at,
                completedAt: b.completed_at,
            })),
        });
    }
    catch (err) {
        next(err);
    }
});
// 2. Record Customer Payment / Payout (Consolidated onto customer_payouts lifecycle + overpayment guard + linkedBillId)
router.post('/', authenticate, authorizePermission('billing:manage'), async (req, res, next) => {
    try {
        const { customerId, amount, paymentMethod, transactionReference, referenceNumber, linkedBillId, billAllocations, confirmImmediate: rawConfirmImmediate, allowOverpaymentAdvance = false, notes, idempotencyKey: bodyIdempotencyKey, organizationId: bodyOrganizationId, } = req.body;
        if (!customerId || amount === undefined || amount === null) {
            res.status(400).json({ success: false, error: 'customerId and amount are required' });
            return;
        }
        const numAmount = Number(amount);
        const amountPaise = toPaiseHalfUp(numAmount);
        if (!Number.isFinite(numAmount) || amountPaise <= 0) {
            res.status(400).json({ success: false, error: 'Payment amount must be a positive finite number' });
            return;
        }
        const roundedAmount = fromPaise(amountPaise);
        const normalizedMethod = String(paymentMethod || 'BANK_TRANSFER').trim().toUpperCase();
        const rawRef = String(transactionReference || referenceNumber || '').trim();
        const allocResult = normalizeBillAllocationsInput(billAllocations, linkedBillId, amountPaise);
        if (!allocResult.ok) {
            res.status(400).json({ success: false, code: allocResult.code, error: allocResult.error });
            return;
        }
        const normalizedAllocations = allocResult.allocations;
        const organizationId = resolveStrictPaymentsOrgId(req, res, bodyOrganizationId);
        if (!organizationId)
            return;
        const tenantDb = await getStrictPaymentTenantDb(organizationId);
        const checkerPolicy = await resolvePaymentCheckerCapability(organizationId, req.user?.userId, req.user?.role, tenantDb);
        if (rawConfirmImmediate === true && !checkerPolicy.canSelfApprove) {
            res.status(403).json({
                success: false,
                code: 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED',
                error: checkerPolicy.otherCheckersCount > 0
                    ? 'Maker-Checker segregation of duties: Another authorized checker exists in this dairy. Submit the payout for independent checker approval.'
                    : `Role '${req.user?.role}' cannot create and immediately settle a payout without checker approval.`,
            });
            return;
        }
        const effectiveConfirmImmediate = typeof rawConfirmImmediate === 'boolean'
            ? rawConfirmImmediate
            : checkerPolicy.canSelfApprove && checkerPolicy.otherCheckersCount === 0;
        if (effectiveConfirmImmediate && !rawRef) {
            res.status(400).json({
                success: false,
                code: 'MISSING_PAYMENT_REFERENCE',
                error: 'A genuine transaction reference / bank UTR / cash voucher number is required to confirm payment settlement.',
            });
            return;
        }
        const callerIdempKey = typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim().length > 0
            ? bodyIdempotencyKey.trim()
            : null;
        const payoutId = crypto.randomUUID();
        const effectiveIdempKey = callerIdempKey || `PAYOUT-${payoutId}`;
        const outcome = await tenantDb.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const custRes = await tx.query(`SELECT id, organization_id, primary_center_id, farmer_code, full_name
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
                const existingPayout = await tx.query(`SELECT cp.id, cp.amount, cp.customer_id, cp.status, cp.payment_method, cp.reference_number,
                  cp.linked_bill_id, cp.bill_allocations, cla.current_balance
           FROM customer_payouts cp
           LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = cp.customer_id
           WHERE cp.idempotency_key = $1 AND cp.organization_id = $2
           LIMIT 1;`, [callerIdempKey, organizationId]).catch(async (err) => {
                    if (err?.code !== '42703')
                        throw err;
                    return tx.query(`SELECT cp.id, cp.amount, cp.customer_id, cp.status, cp.payment_method, cp.reference_number,
                    cp.linked_bill_id, cla.current_balance
             FROM customer_payouts cp
             LEFT JOIN customer_ledger_accounts cla ON cla.customer_id = cp.customer_id
             WHERE cp.idempotency_key = $1 AND cp.organization_id = $2
             LIMIT 1;`, [callerIdempKey, organizationId]);
                });
                if (existingPayout.rows.length > 0) {
                    const ep = existingPayout.rows[0];
                    const existingAllocs = Array.isArray(ep.bill_allocations)
                        ? ep.bill_allocations
                        : typeof ep.bill_allocations === 'string'
                            ? (() => { try {
                                return JSON.parse(ep.bill_allocations);
                            }
                            catch {
                                return [];
                            } })()
                            : ep.linked_bill_id
                                ? [{ billId: String(ep.linked_bill_id), amount: Number(ep.amount) }]
                                : [];
                    const samePayload = String(ep.customer_id) === effectiveCustomerId &&
                        toPaiseHalfUp(Number(ep.amount)) === amountPaise &&
                        String(ep.payment_method || '').toUpperCase() === normalizedMethod &&
                        serializeAllocationsSignature(existingAllocs) ===
                            serializeAllocationsSignature(normalizedAllocations.map((a) => ({ billId: a.billId, amount: a.amount })));
                    if (!samePayload) {
                        return {
                            ok: false,
                            errorStatus: 409,
                            code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
                            error: 'IDEMPOTENCY_PAYLOAD_MISMATCH: This idempotencyKey was already used for a different payment amount, farmer, method, or bill allocation.',
                        };
                    }
                    return {
                        ok: true,
                        isReplay: true,
                        id: ep.id,
                        customerId: ep.customer_id,
                        centerId,
                        amount: Number(ep.amount),
                        balanceAfter: Number(ep.current_balance || 0),
                        status: ep.status,
                        paymentMethod: ep.payment_method,
                        transactionReference: ep.reference_number,
                        linkedBillId: ep.linked_bill_id || null,
                        billAllocations: existingAllocs,
                    };
                }
            }
            const accRes = await tx.query(`SELECT id, current_balance
         FROM customer_ledger_accounts
         WHERE customer_id = $1 AND organization_id = $2
         FOR UPDATE;`, [effectiveCustomerId, organizationId]);
            const oldBalancePaise = accRes.rows.length > 0 ? toPaiseHalfUp(Number(accRes.rows[0].current_balance || 0)) : 0;
            if (!allowOverpaymentAdvance && amountPaise > oldBalancePaise) {
                return {
                    ok: false,
                    errorStatus: 409,
                    error: `OVERPAYMENT_NOT_ALLOWED: Payout amount ₹${roundedAmount.toFixed(2)} exceeds customer payable balance ₹${fromPaise(oldBalancePaise > 0 ? oldBalancePaise : 0).toFixed(2)}.`,
                };
            }
            if (normalizedAllocations.length > 0) {
                const targetBillIds = normalizedAllocations.map((a) => a.billId);
                const billsRes = await tx.query(`SELECT id, customer_id, net_payable_amount, COALESCE(remaining_payable, net_payable_amount) AS remaining_payable
           FROM monthly_bills
           WHERE id = ANY($1::uuid[]) AND organization_id = $2
           ORDER BY id ASC
           FOR UPDATE;`, [targetBillIds, organizationId]);
                const billMap = new Map(billsRes.rows.map((r) => [String(r.id), r]));
                for (const alloc of normalizedAllocations) {
                    const bill = billMap.get(alloc.billId);
                    if (!bill) {
                        return { ok: false, errorStatus: 404, error: `Linked monthly bill '${alloc.billId}' not found` };
                    }
                    if (bill.customer_id !== effectiveCustomerId) {
                        return { ok: false, errorStatus: 403, error: `Linked bill '${alloc.billId}' belongs to a different customer` };
                    }
                    const remPaise = toPaiseHalfUp(Number(bill.remaining_payable));
                    if (alloc.amountPaise > remPaise) {
                        return {
                            ok: false,
                            errorStatus: 409,
                            error: `OVERPAYMENT_NOT_ALLOWED: Allocated amount ₹${alloc.amount.toFixed(2)} exceeds bill '${alloc.billId}' remaining payable ₹${fromPaise(remPaise).toFixed(2)}.`,
                        };
                    }
                }
            }
            const storedLinkedBillId = normalizedAllocations.length === 1 ? normalizedAllocations[0].billId : (linkedBillId || null);
            const serializedAllocsJson = normalizedAllocations.length > 0
                ? JSON.stringify(normalizedAllocations.map((a) => ({ billId: a.billId, amount: a.amount })))
                : null;
            const initialStatus = effectiveConfirmImmediate ? 'APPROVED' : 'SUBMITTED';
            const nowIso = getServerNow().toISOString();
            await tx.query(`INSERT INTO customer_payouts (
           id, organization_id, center_id, customer_id, amount, currency,
           payment_method, reference_number, status, notes, linked_bill_id, bill_allocations,
           idempotency_key, created_by, approved_by, approved_at, submitted_at, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, 'INR',
           $6, $7, $8, $9, $10, $11::jsonb,
           $12, $13, $14, CASE WHEN $15 THEN $16::timestamptz ELSE NULL END, $16::timestamptz, $16::timestamptz, $16::timestamptz
         );`, [
                payoutId,
                organizationId,
                centerId,
                effectiveCustomerId,
                roundedAmount,
                normalizedMethod,
                rawRef || null,
                initialStatus,
                notes || null,
                storedLinkedBillId,
                serializedAllocsJson,
                effectiveIdempKey,
                req.user.userId,
                effectiveConfirmImmediate ? req.user.userId : null,
                effectiveConfirmImmediate,
                nowIso,
            ]).catch(async (err) => {
                if (err?.code !== '42703')
                    throw err;
                await tx.query(`INSERT INTO customer_payouts (
             id, organization_id, center_id, customer_id, amount, currency,
             payment_method, reference_number, status, notes,
             idempotency_key, created_by, approved_by, approved_at, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, 'INR',
             $6, $7, $8, $9,
             $10, $11, $12, CASE WHEN $13 THEN $14::timestamptz ELSE NULL END, $14::timestamptz, $14::timestamptz
           );`, [
                    payoutId,
                    organizationId,
                    centerId,
                    effectiveCustomerId,
                    roundedAmount,
                    normalizedMethod,
                    rawRef || null,
                    initialStatus,
                    notes || null,
                    effectiveIdempKey,
                    req.user.userId,
                    effectiveConfirmImmediate ? req.user.userId : null,
                    effectiveConfirmImmediate,
                    nowIso,
                ]);
            });
            if (normalizedAllocations.length > 0) {
                for (const alloc of normalizedAllocations) {
                    await tx.query(`INSERT INTO payment_bill_allocations (id, organization_id, payout_id, bill_id, allocated_amount)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (payout_id, bill_id) DO NOTHING;`, [crypto.randomUUID(), organizationId, payoutId, alloc.billId, alloc.amount]).catch((allocErr) => {
                        if (allocErr?.code !== '42P01')
                            throw allocErr;
                    });
                }
            }
            if (!effectiveConfirmImmediate) {
                await tx.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
           VALUES ($1, $2, $3, 'SINGLE_PAYOUT_SUBMITTED_FOR_APPROVAL', 'CUSTOMER_PAYOUT', $4, $5);`, [
                    organizationId,
                    centerId,
                    req.user.userId,
                    payoutId,
                    JSON.stringify({
                        customerId: effectiveCustomerId,
                        amount: roundedAmount,
                        paymentMethod: normalizedMethod,
                        billAllocations: normalizedAllocations.map((a) => ({ billId: a.billId, amount: a.amount })),
                    }),
                ]).catch(() => { });
                return {
                    ok: true,
                    isReplay: false,
                    id: payoutId,
                    centerId,
                    customerId: effectiveCustomerId,
                    amount: roundedAmount,
                    balanceAfter: fromPaise(oldBalancePaise),
                    status: 'SUBMITTED',
                    paymentMethod: normalizedMethod,
                    transactionReference: rawRef || null,
                    linkedBillId: storedLinkedBillId,
                    billAllocations: normalizedAllocations.map((a) => ({ billId: a.billId, amount: a.amount })),
                };
            }
            const settled = await payoutService.confirmPayoutInTransaction(tx, payoutId, {
                userId: req.user.userId,
                role: req.user.role,
                organizationId,
                centerId,
            }, organizationId, rawRef, getServerNow());
            await tx.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
         VALUES ($1, $2, $3, 'SINGLE_PAYOUT_IMMEDIATE_SETTLEMENT', 'CUSTOMER_PAYOUT', $4, $5);`, [
                organizationId,
                centerId,
                req.user.userId,
                payoutId,
                JSON.stringify({
                    customerId: effectiveCustomerId,
                    amount: roundedAmount,
                    paymentMethod: normalizedMethod,
                    transactionReference: rawRef,
                    billAllocations: normalizedAllocations.map((a) => ({ billId: a.billId, amount: a.amount })),
                }),
            ]).catch(() => { });
            return {
                ok: true,
                isReplay: false,
                id: payoutId,
                centerId,
                customerId: effectiveCustomerId,
                amount: roundedAmount,
                balanceAfter: Number(settled.customerBalanceAfter ?? fromPaise(oldBalancePaise - amountPaise)),
                status: 'SETTLED',
                paymentMethod: normalizedMethod,
                transactionReference: rawRef,
                linkedBillId: storedLinkedBillId,
                billAllocations: normalizedAllocations.map((a) => ({ billId: a.billId, amount: a.amount })),
            };
        });
        if (!outcome.ok) {
            res.status(outcome.errorStatus).json({
                success: false,
                code: outcome.code || undefined,
                error: outcome.error,
            });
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
                        status: outcome.status,
                        paymentMethod: outcome.paymentMethod,
                        transactionReference: outcome.transactionReference,
                    },
                });
            }
            catch { }
        }
        res.status(outcome.isReplay ? 200 : 201).json({
            success: true,
            isIdempotentReplay: outcome.isReplay,
            message: outcome.isReplay
                ? `Payout of ₹${outcome.amount} already recorded (idempotent replay)`
                : `Payout of ₹${outcome.amount} (${outcome.status}) recorded successfully`,
            data: {
                id: outcome.id,
                receiptNumber: `RCP-PAY-${String(outcome.id).slice(0, 8).toUpperCase()}`,
                customerId: outcome.customerId,
                amount: outcome.amount,
                balanceAfter: outcome.balanceAfter,
                paymentMethod: outcome.paymentMethod,
                status: outcome.status,
                linkedBillId: outcome.linkedBillId,
                billAllocations: outcome.billAllocations || [],
                isIdempotentReplay: outcome.isReplay,
                transactionReference: outcome.transactionReference,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// Explicit Portal-Upload Confirmation (FILE_EXPORTED -> SUBMITTED_TO_BANK)
router.post('/batches/:batchId/mark-submitted', authenticate, authorizePermission('billing:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveStrictPaymentsOrgId(req, res, req.body?.organizationId);
        if (!organizationId)
            return;
        const { batchId } = req.params;
        const { bankAcknowledgementRef, notes } = req.body || {};
        const client = await getStrictPaymentTenantDb(organizationId);
        const updated = await client.withTransaction(async (tx) => {
            await ensureAuthorizedSuperAdminInTenantDb(tx, organizationId, req.user);
            const bRes = await tx.query(`SELECT id, organization_id, status, bank_submission_id
         FROM payment_batches WHERE id = $1 FOR UPDATE;`, [batchId]);
            if (bRes.rows.length === 0) {
                return { ok: false, errorStatus: 404, error: 'Payment batch not found' };
            }
            const batch = bRes.rows[0];
            if (batch.organization_id !== organizationId) {
                return { ok: false, errorStatus: 403, error: 'Cross-organization access prohibited' };
            }
            if (!['FILE_EXPORTED', 'FILE_READY', 'SUBMITTED_TO_BANK'].includes(batch.status)) {
                return {
                    ok: false,
                    errorStatus: 400,
                    error: `Batch must be in FILE_EXPORTED status before marking submitted to bank (current: '${batch.status}')`,
                };
            }
            if (batch.status === 'SUBMITTED_TO_BANK') {
                return { ok: true, status: 'SUBMITTED_TO_BANK', batchId, alreadySubmitted: true };
            }
            await tx.query(`UPDATE payment_batches
         SET status = 'SUBMITTED_TO_BANK', submitted_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND organization_id = $2;`, [batchId, organizationId]);
            await tx.query(`UPDATE payment_batch_items
         SET status = 'SUBMITTED_TO_BANK', updated_at = NOW()
         WHERE batch_id = $1 AND status IN ('FILE_EXPORTED', 'FILE_READY', 'APPROVED');`, [batchId]);
            await tx.query(`UPDATE customer_payouts
         SET status = 'SUBMITTED', submitted_at = NOW(), updated_at = NOW()
         WHERE batch_id = $1 AND organization_id = $2 AND status IN ('APPROVED', 'DRAFT', 'PENDING_APPROVAL');`, [batchId, organizationId]);
            if (batch.bank_submission_id) {
                await tx.query(`UPDATE bank_submissions
           SET status = 'SUBMITTED_TO_BANK',
               bank_acknowledgement_ref = COALESCE($1, bank_acknowledgement_ref),
               updated_at = NOW()
           WHERE id = $2 AND organization_id = $3;`, [bankAcknowledgementRef || null, batch.bank_submission_id, organizationId]);
            }
            await tx.query(`INSERT INTO payment_approvals (organization_id, entity_type, entity_id, approver_id, action, comments)
         VALUES ($1, 'BATCH', $2, $3, 'SUBMITTED', $4);`, [
                organizationId,
                batchId,
                req.user.userId,
                notes || `Manual portal upload confirmed to Union Bank${bankAcknowledgementRef ? ` (Ref: ${bankAcknowledgementRef})` : ''}`,
            ]).catch(() => { });
            return { ok: true, status: 'SUBMITTED_TO_BANK', batchId, alreadySubmitted: false };
        });
        if (!updated.ok) {
            res.status(updated.errorStatus).json({ success: false, error: updated.error });
            return;
        }
        res.json({ success: true, data: updated });
    }
    catch (err) {
        next(err);
    }
});
router.get('/payouts/:payoutId/receipt', authenticate, authorizePermission('billing:read', 'payouts:maker', 'payouts:approve', 'ledger:read'), async (req, res, next) => {
    try {
        const payoutId = String(req.params['payoutId']);
        const explicitOrg = req.headers['x-dairy-tenant-id'] ||
            req.headers['x-dairy-id'] ||
            req.query['organizationId'];
        if (explicitOrg &&
            req.user?.organizationId &&
            explicitOrg !== req.user.organizationId &&
            req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy payout receipt access blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? explicitOrg || req.user?.organizationId
            : req.user?.organizationId;
        if (!organizationId || tenantDbManager.isPlatformFederationDairy(organizationId)) {
            res.status(403).json({ success: false, error: 'Payout receipts require an isolated dairy tenant.' });
            return;
        }
        const client = await getStrictPaymentTenantDb(organizationId);
        const pRes = await client.query(`SELECT cp.*, c.full_name, c.farmer_code, c.normalized_mobile_number AS phone_number,
                dc.name AS center_name, dc.code AS center_code,
                o.name AS organization_name
         FROM customer_payouts cp
         JOIN customers c ON c.id = cp.customer_id
         LEFT JOIN dairy_centers dc ON dc.id = cp.center_id
         LEFT JOIN organizations o ON o.id = cp.organization_id
         WHERE cp.id = $1 AND cp.organization_id = $2
         LIMIT 1;`, [payoutId, organizationId]);
        if (pRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Payout record not found.' });
            return;
        }
        const p = pRes.rows[0];
        const selfCustomerId = req.user?.userId;
        if ((req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER') &&
            p.customer_id !== selfCustomerId &&
            p.customer_id !== req.user?.globalCustomerId) {
            res.status(403).json({ success: false, error: 'Farmers can only view their own payment receipts.' });
            return;
        }
        if (String(req.query['format'] || '').toLowerCase() === 'pdf') {
            const locale = normalizeReportLocale(req.query['locale'] || req.headers['accept-language']);
            const refId = String(p.reference_number || p.id.slice(0, 12).toUpperCase());
            const pdfBuf = await buildPdfReportBuffer({
                documentType: 'PAYMENT_RECEIPT',
                title: tr(locale, 'doc_PAYMENT_RECEIPT'),
                subtitle: `${tr(locale, 'colReference')}: ${refId} • ${trStatus(locale, p.status)}`,
                referenceNumber: refId,
                dairyName: String(p.organization_name || 'DFarm Cooperative Dairy'),
                centerLabel: `${p.center_name || 'Main Center'}${p.center_code ? ` (${p.center_code})` : ''}`,
                periodLabel: (p.settled_at || p.created_at) ? new Date(p.settled_at || p.created_at).toISOString().slice(0, 10) : '',
                generatedAtIso: new Date().toISOString(),
                locale,
                orientation: 'portrait',
                partyInfo: [
                    { label: tr(locale, 'farmerLabel'), value: `${p.full_name} (${maskPhoneNumber(p.phone_number)})` },
                    { label: tr(locale, 'farmerCodeLabel'), value: String(p.farmer_code || '—') },
                    { label: tr(locale, 'colMode'), value: String(p.payment_method || 'CASH').replace(/_/g, ' ') },
                    { label: tr(locale, 'colChannel'), value: p.bank_account_mask ? `${maskAccountNumber(p.bank_account_mask)} (${p.bank_ifsc || ''})` : 'Counter Cash' },
                ],
                kpis: [
                    { label: tr(locale, 'colAmount'), value: formatReportCurrency(Number(p.amount || 0), locale), tone: 'good' },
                    { label: tr(locale, 'colStatus'), value: trStatus(locale, p.status) },
                ],
                sheets: [
                    {
                        name: 'Payment Voucher',
                        title: tr(locale, 'doc_PAYMENT_RECEIPT'),
                        columns: [
                            { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                            { key: 'reference', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.3 },
                            { key: 'mode', header: tr(locale, 'colMode'), type: 'string', widthRatio: 1.0 },
                            { key: 'notes', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 1.8 },
                            { key: 'status', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 0.9 },
                            { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                        ],
                        rows: [
                            {
                                date: (p.settled_at || p.created_at) ? new Date(p.settled_at || p.created_at).toISOString() : '',
                                reference: refId,
                                mode: String(p.payment_method || 'CASH').replace(/_/g, ' '),
                                notes: p.notes || tr(locale, 'doc_PAYMENT_RECEIPT'),
                                status: trStatus(locale, p.status),
                                amount: Number(p.amount || 0),
                            },
                        ],
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            });
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `inline; filename="Payment-Voucher-${p.id.slice(0, 8)}.pdf"`);
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            res.send(pdfBuf);
            return;
        }
        res.json({
            success: true,
            data: {
                id: p.id,
                organizationId: p.organization_id,
                organizationName: p.organization_name,
                centerName: p.center_name,
                centerCode: p.center_code,
                customerId: p.customer_id,
                farmerName: p.full_name,
                farmerCode: p.farmer_code,
                amount: Number(p.amount || 0),
                currency: p.currency || 'INR',
                paymentMethod: p.payment_method,
                status: p.status,
                referenceNumber: p.reference_number,
                bankAccountMask: p.bank_account_mask,
                bankIfsc: p.bank_ifsc,
                notes: p.notes,
                settledAt: p.settled_at ? new Date(p.settled_at).toISOString() : null,
                createdAt: p.created_at ? new Date(p.created_at).toISOString() : null,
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