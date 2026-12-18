import crypto from 'node:crypto';
import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { AppError, ForbiddenError, NotFoundError } from '../../../shared/errors/app-error.js';
import { resolveStaffCenterScope, } from '../../../presentation/middleware/centerScope.js';
import { formatReportCurrency, formatReportDate, formatReportNumber, maskAccountNumber, maskPhoneNumber, normalizeReportLocale, tr, trStatus, } from './ReportLocalization.js';
import { buildPdfReportBuffer } from './ReportPdfGenerator.js';
import { buildCsvReportBuffer, buildXlsxReportBuffer } from './ReportSpreadsheetExporter.js';
export const FARMER_DOCUMENT_TYPES = [
    'ACCOUNT_STATEMENT',
    'MILK_COLLECTION',
    'MONTHLY_BILL',
    'PAYMENT_RECEIPT',
    'ADVANCE_STATEMENT',
    'ADVANCE_RECOVERY',
    'ANNUAL_BONUS',
    'OUTSTANDING_BALANCE',
];
export function parseFarmerDocumentType(raw) {
    const s = String(raw || '').trim().toUpperCase().replace(/-/g, '_');
    return FARMER_DOCUMENT_TYPES.includes(s)
        ? s
        : null;
}
export async function recordReportAuditEvent(db, params) {
    try {
        // Only record non-sensitive operational metadata; never persist customer PII or document contents.
        await db.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
       VALUES ($1, $2, $3, $4, $5, $6, $7);`, [
            params.organizationId,
            params.centerId || null,
            params.userId || null,
            params.action,
            params.entityType,
            params.entityId || crypto.randomUUID(),
            JSON.stringify(params.metadata),
        ]);
    }
    catch {
        // Non-blocking audit persistence in case test pg-mem lacks nullable FK rows
    }
}
export async function sendCanonicalExportResponse(res, doc, format, filenameBase, extraJson) {
    const safeBase = filenameBase.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (format === 'pdf') {
        const buf = await buildPdfReportBuffer(doc);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${safeBase}.pdf"`);
        res.send(buf);
        return;
    }
    if (format === 'xlsx') {
        const buf = buildXlsxReportBuffer(doc);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="${safeBase}.xlsx"`);
        res.send(buf);
        return;
    }
    if (format === 'csv') {
        const buf = buildCsvReportBuffer(doc);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${safeBase}.csv"`);
        res.send(buf);
        return;
    }
    res.json({
        success: true,
        document: doc,
        ...(extraJson || {}),
    });
}
function resolveDocPermissions(docType) {
    switch (docType) {
        case 'MILK_COLLECTION':
            return ['collections:read', 'collections:view_all', 'collections:view_session', 'reports:dairy_read'];
        case 'MONTHLY_BILL':
            return ['billing:read', 'billing:manage', 'reports:dairy_read'];
        case 'PAYMENT_RECEIPT':
            return ['payments:read', 'payments:manage', 'reports:dairy_read'];
        case 'ADVANCE_STATEMENT':
        case 'ADVANCE_RECOVERY':
            return ['ledger:read', 'advances:read', 'advances:manage', 'reports:dairy_read'];
        case 'ANNUAL_BONUS':
            return ['bonus:read', 'ledger:read', 'reports:dairy_read'];
        case 'ACCOUNT_STATEMENT':
        case 'OUTSTANDING_BALANCE':
        default:
            return ['ledger:read', 'billing:read', 'reports:dairy_read', 'customers:read'];
    }
}
async function resolveTargetCustomerForRequest(req, tenantDb, organizationId, requestedCustomerId, docType) {
    const isCustomer = req.user?.role === 'FARMER_CUSTOMER' || req.user?.actorType === 'CUSTOMER';
    let effectiveCustomerId = requestedCustomerId?.trim() || undefined;
    let centerScope;
    if (isCustomer) {
        const tokenUserId = req.user?.userId ? String(req.user.userId).trim() : undefined;
        const tokenGlobalId = req.user?.globalCustomerId ? String(req.user.globalCustomerId).trim() : undefined;
        const allowedSelfIds = new Set([tokenUserId, tokenGlobalId].filter(Boolean));
        if (effectiveCustomerId && !allowedSelfIds.has(effectiveCustomerId)) {
            throw new ForbiddenError('Farmers can only access their own documents and statements.', 'CROSS_FARMER_DOCUMENT_BLOCKED');
        }
        effectiveCustomerId = tokenUserId || tokenGlobalId;
        centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            allowCustomerSelfCenter: true,
            requiredCenterPermissions: resolveDocPermissions(docType),
        });
    }
    else {
        centerScope = await resolveStaffCenterScope(req, {
            organizationId,
            db: tenantDb,
            allowSuperAdmin: true,
            verifyDbAssignments: true,
            requiredOrgPermissions: resolveDocPermissions(docType),
            requiredCenterPermissions: resolveDocPermissions(docType),
        });
        if (!effectiveCustomerId) {
            throw new AppError('customerId query parameter is required when generating a farmer document as staff.', 400, 'CUSTOMER_ID_REQUIRED');
        }
    }
    if (!effectiveCustomerId) {
        throw new AppError('Unable to resolve farmer account context.', 400, 'CUSTOMER_ID_REQUIRED');
    }
    // Strictly avoid PII columns like aadhaar_number_encrypted / biometric blobs / full bank numbers
    const custRes = await tenantDb.query(`SELECT c.id, c.organization_id, c.primary_center_id, c.farmer_code, c.full_name,
            c.normalized_mobile_number, c.status, c.registration_status, c.is_deleted,
            c.bank_ifsc_code AS bank_ifsc, c.bank_account_mask, c.bank_verification_status,
            dc.name AS center_name, dc.code AS center_code,
            o.name AS organization_name
     FROM customers c
     LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
     LEFT JOIN organizations o ON o.id = c.organization_id
     WHERE c.organization_id = $1
       AND (c.id = $2 OR c.global_customer_id = $2)
       AND COALESCE(c.is_deleted, FALSE) = FALSE
     LIMIT 1;`, [organizationId, effectiveCustomerId]);
    if (custRes.rows.length === 0) {
        throw new NotFoundError('Farmer record not found in authorized dairy.', 'FARMER_NOT_FOUND');
    }
    const c = custRes.rows[0];
    const regStatus = String(c.registration_status || '').toUpperCase();
    const acctStatus = String(c.status || '').toUpperCase();
    if (isCustomer &&
        (regStatus === 'PENDING_APPROVAL' ||
            regStatus === 'PENDING' ||
            regStatus === 'REJECTED' ||
            acctStatus === 'PENDING' ||
            acctStatus === 'PENDING_APPROVAL')) {
        throw new ForbiddenError('Statements are available after your farmer registration is approved.', 'PENDING_FARMER_DOCUMENT_RESTRICTED');
    }
    if (!isCustomer && !centerScope.isOrganizationWide) {
        const allowed = new Set(centerScope.allowedCenterIds);
        if (!c.primary_center_id || !allowed.has(String(c.primary_center_id))) {
            throw new ForbiddenError('Cannot generate statement for a farmer outside your authorized collection center.', 'CENTER_SCOPE_DENIED');
        }
    }
    return { customerRow: c, centerScope };
}
export async function buildFarmerDocument(req, options) {
    if (tenantDbManager.isPlatformFederationDairy(options.organizationId)) {
        throw new ForbiddenError('Farmer documents require an isolated operational dairy tenant.', 'INVALID_TENANT_CONTEXT');
    }
    const tenantDb = await tenantDbManager.getStrictTenantDb(options.organizationId);
    const locale = normalizeReportLocale(options.locale);
    const { customerRow } = await resolveTargetCustomerForRequest(req, tenantDb, options.organizationId, options.customerId, options.docType);
    const customerId = String(customerRow.id);
    const dairyName = String(customerRow.organization_name || 'DDFarm Dairy');
    const centerLabel = customerRow.center_name
        ? `${customerRow.center_name}${customerRow.center_code ? ` (${customerRow.center_code})` : ''}`
        : tr(locale, 'authorizedCenter');
    const generatedAtIso = new Date().toISOString();
    const fromDate = options.fromDate?.trim().slice(0, 10) || null;
    const toDate = options.toDate?.trim().slice(0, 10) || null;
    const periodLabel = fromDate && toDate
        ? `${formatReportDate(fromDate, locale)} – ${formatReportDate(toDate, locale)}`
        : fromDate
            ? `>= ${formatReportDate(fromDate, locale)}`
            : toDate
                ? `<= ${formatReportDate(toDate, locale)}`
                : formatReportDate(generatedAtIso, locale);
    const basePartyInfo = [
        { label: tr(locale, 'farmerLabel'), value: `${customerRow.full_name} (${maskPhoneNumber(customerRow.normalized_mobile_number)})` },
        { label: tr(locale, 'farmerCodeLabel'), value: String(customerRow.farmer_code || customerId.slice(0, 8)) },
        { label: tr(locale, 'authorizedCenter'), value: centerLabel },
        { label: tr(locale, 'colStatus'), value: trStatus(locale, customerRow.status) },
    ];
    const refNo = `DF-${options.docType.slice(0, 4)}-${String(customerRow.farmer_code || customerId.slice(0, 6))}-${generatedAtIso.slice(0, 10).replace(/-/g, '')}`;
    const privacyNotes = [tr(locale, 'privacyNote'), tr(locale, 'mixedUnitNote')];
    switch (options.docType) {
        case 'ACCOUNT_STATEMENT': {
            const ledgerAccRes = await tenantDb.query(`SELECT current_balance, updated_at
         FROM customer_ledger_accounts
         WHERE organization_id = $1 AND customer_id = $2
         LIMIT 1;`, [options.organizationId, customerId]);
            const acct = ledgerAccRes.rows[0] || {};
            const currentBalance = Number(acct.current_balance || 0);
            const txParams = [options.organizationId, customerId];
            let dateSql = '';
            if (fromDate) {
                txParams.push(`${fromDate}T00:00:00+05:30`);
                dateSql += ` AND created_at >= $${txParams.length}`;
            }
            if (toDate) {
                txParams.push(`${toDate}T23:59:59+05:30`);
                dateSql += ` AND created_at <= $${txParams.length}`;
            }
            const txRes = await tenantDb.query(`SELECT id, created_at, transaction_type, direction, amount, balance_after,
                reference_entity, reference_id, description
         FROM ledger_transactions
         WHERE organization_id = $1 AND customer_id = $2 ${dateSql}
         ORDER BY created_at DESC
         LIMIT 2000;`, txParams);
            let totalCredit = 0;
            let totalDebit = 0;
            let totalMilkEarnings = 0;
            let totalDeductions = 0;
            let totalAdvances = 0;
            let totalPayouts = 0;
            const rows = txRes.rows.map((r) => {
                const dir = String(r.direction || '').toUpperCase();
                const txType = String(r.transaction_type || '').toUpperCase();
                const amt = Number(r.amount || 0);
                if (dir === 'CREDIT') {
                    totalCredit += amt;
                    if (txType === 'MILK_COLLECTION_CREDIT')
                        totalMilkEarnings += amt;
                }
                else {
                    totalDebit += amt;
                    if (txType === 'PAYOUT_SETTLEMENT_DEBIT' || txType === 'PAYMENT_PAYOUT_DEBIT')
                        totalPayouts += amt;
                    else if (txType === 'CUSTOMER_ADVANCE_DEBIT' || txType === 'ADVANCE_DEBIT')
                        totalAdvances += amt;
                    else
                        totalDeductions += amt;
                }
                return {
                    date: r.created_at ? new Date(r.created_at).toISOString() : '',
                    type: String(r.transaction_type || r.reference_entity || 'ENTRY').replace(/_/g, ' '),
                    reference: r.reference_id ? String(r.reference_id).slice(0, 8) : String(r.id).slice(0, 8),
                    description: r.description || String(r.transaction_type || ''),
                    debit: dir === 'DEBIT' ? amt : null,
                    credit: dir === 'CREDIT' ? amt : null,
                    balance: Number(r.balance_after || 0),
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_ACCOUNT_STATEMENT'),
                referenceNumber: refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'portrait',
                partyInfo: basePartyInfo,
                kpis: [
                    {
                        label: tr(locale, 'colBalance'),
                        value: formatReportCurrency(currentBalance, locale),
                        tone: currentBalance >= 0 ? 'good' : 'warn',
                    },
                    {
                        label: tr(locale, 'colCredit'),
                        value: formatReportCurrency(totalCredit, locale),
                    },
                    {
                        label: tr(locale, 'colDebit'),
                        value: formatReportCurrency(totalDebit, locale),
                    },
                    {
                        label: tr(locale, 'status_PAID'),
                        value: formatReportCurrency(totalPayouts, locale),
                    },
                ],
                sheets: [
                    {
                        name: 'Account Statement',
                        title: tr(locale, 'doc_ACCOUNT_STATEMENT'),
                        columns: [
                            { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 1.1 },
                            { key: 'type', header: tr(locale, 'colType'), type: 'string', widthRatio: 1.3 },
                            { key: 'reference', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.1 },
                            { key: 'description', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 2.2 },
                            { key: 'debit', header: tr(locale, 'colDebit'), type: 'currency', widthRatio: 1.1 },
                            { key: 'credit', header: tr(locale, 'colCredit'), type: 'currency', widthRatio: 1.1 },
                            { key: 'balance', header: tr(locale, 'colBalance'), type: 'currency', widthRatio: 1.2 },
                        ],
                        rows,
                        totalsRow: {
                            date: '',
                            type: tr(locale, 'totalsRowLabel'),
                            reference: `${rows.length} tx`,
                            description: '',
                            debit: Number(totalDebit.toFixed(2)),
                            credit: Number(totalCredit.toFixed(2)),
                            balance: Number(currentBalance.toFixed(2)),
                        },
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    currentBalance,
                    totalCredit: Number(totalCredit.toFixed(2)),
                    totalDebit: Number(totalDebit.toFixed(2)),
                    totalMilkEarnings: Number(totalMilkEarnings.toFixed(2)),
                    totalDeductions: Number(totalDeductions.toFixed(2)),
                    totalAdvances: Number(totalAdvances.toFixed(2)),
                    totalPayouts: Number(totalPayouts.toFixed(2)),
                    entryCount: rows.length,
                },
            };
        }
        case 'MILK_COLLECTION': {
            const params = [options.organizationId, customerId];
            let filterSql = '';
            if (fromDate) {
                params.push(fromDate);
                filterSql += ` AND mc.business_date >= $${params.length}`;
            }
            if (toDate) {
                params.push(toDate);
                filterSql += ` AND mc.business_date <= $${params.length}`;
            }
            const colRes = await tenantDb.query(`SELECT mc.id, mc.business_date, mc.shift_type, mc.milk_category,
                mc.measurement_unit, mc.net_weight, mc.fat_percentage, mc.snf_percentage,
                mc.clr_density, mc.applied_rate_per_unit, mc.total_amount, mc.transaction_status,
                dc.name AS center_name,
                rc.name AS rate_chart_name, rcv.version_number AS rate_chart_version
         FROM milk_collections mc
         JOIN dairy_centers dc ON dc.id = mc.center_id
         LEFT JOIN rate_chart_versions rcv ON rcv.id = mc.rate_chart_version_id
         LEFT JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
         WHERE dc.organization_id = $1
           AND mc.customer_id = $2
           ${filterSql}
         ORDER BY mc.business_date DESC, mc.created_at DESC
         LIMIT 3000;`, params);
            let totalKg = 0;
            let totalLiters = 0;
            let totalAmount = 0;
            let completedCount = 0;
            let cancelledCount = 0;
            const rows = colRes.rows.map((r) => {
                const unit = String(r.measurement_unit || 'UNKNOWN').toUpperCase();
                const wt = Number(r.net_weight || 0);
                const amt = Number(r.total_amount || 0);
                const statusUpper = String(r.transaction_status || 'COMPLETED').toUpperCase();
                const countsInFinancialTotals = statusUpper !== 'CANCELLED' && statusUpper !== 'REJECTED' && statusUpper !== 'REVERSED';
                if (countsInFinancialTotals) {
                    completedCount++;
                    totalAmount += amt;
                    if (unit === 'KG')
                        totalKg += wt;
                    else if (unit === 'LITERS')
                        totalLiters += wt;
                }
                else {
                    cancelledCount++;
                }
                return {
                    date: r.business_date ? new Date(r.business_date).toISOString().slice(0, 10) : '',
                    shift: trStatus(locale, r.shift_type),
                    category: trStatus(locale, r.milk_category),
                    qtyKg: unit === 'KG' ? wt : null,
                    qtyLiters: unit === 'LITERS' ? wt : null,
                    unit,
                    fat: r.fat_percentage != null ? Number(r.fat_percentage) : null,
                    snf: r.snf_percentage != null ? Number(r.snf_percentage) : null,
                    rate: Number(r.applied_rate_per_unit || 0),
                    amount: amt,
                    rateChart: r.rate_chart_name
                        ? `${r.rate_chart_name} v${r.rate_chart_version ?? 1}`
                        : '—',
                    status: trStatus(locale, statusUpper),
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_MILK_COLLECTION'),
                referenceNumber: refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'landscape',
                partyInfo: basePartyInfo,
                kpis: [
                    { label: tr(locale, 'colQuantityLiters'), value: `${formatReportNumber(totalLiters, locale, 3)} ${tr(locale, 'unitLiters')}` },
                    { label: tr(locale, 'colQuantityKg'), value: `${formatReportNumber(totalKg, locale, 3)} ${tr(locale, 'unitKg')}` },
                    { label: tr(locale, 'colAmount'), value: formatReportCurrency(totalAmount, locale), tone: 'good' },
                    { label: tr(locale, 'status_COMPLETED'), value: String(completedCount) },
                ],
                sheets: [
                    {
                        name: 'Milk Collections',
                        title: tr(locale, 'doc_MILK_COLLECTION'),
                        columns: [
                            { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                            { key: 'shift', header: tr(locale, 'colShift'), type: 'string', widthRatio: 0.9 },
                            { key: 'category', header: tr(locale, 'colCategory'), type: 'string', widthRatio: 0.9 },
                            { key: 'qtyLiters', header: tr(locale, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                            { key: 'qtyKg', header: tr(locale, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                            { key: 'fat', header: tr(locale, 'colFat'), type: 'percent', decimals: 1, widthRatio: 0.7 },
                            { key: 'snf', header: tr(locale, 'colSnf'), type: 'percent', decimals: 1, widthRatio: 0.7 },
                            { key: 'rate', header: tr(locale, 'colRate'), type: 'currency', widthRatio: 0.9 },
                            { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                            { key: 'rateChart', header: tr(locale, 'colRateChart'), type: 'string', widthRatio: 1.4 },
                            { key: 'status', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 1.0 },
                        ],
                        rows,
                        totalsRow: {
                            date: '',
                            shift: tr(locale, 'totalsRowLabel'),
                            category: `${completedCount}`,
                            qtyLiters: Number(totalLiters.toFixed(3)),
                            qtyKg: Number(totalKg.toFixed(3)),
                            fat: '',
                            snf: '',
                            rate: '',
                            amount: Number(totalAmount.toFixed(2)),
                            rateChart: '',
                            status: cancelledCount > 0 ? `${cancelledCount} cancelled/rejected excluded` : '',
                        },
                    },
                ],
                notes: privacyNotes,
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    completedCount,
                    cancelledCount,
                    totalKg: Number(totalKg.toFixed(3)),
                    totalLiters: Number(totalLiters.toFixed(3)),
                    totalAmount: Number(totalAmount.toFixed(2)),
                },
            };
        }
        case 'MONTHLY_BILL': {
            const params = [options.organizationId, customerId];
            let filterSql = '';
            if (options.recordId) {
                params.push(options.recordId);
                filterSql += ` AND mb.id = $${params.length}`;
            }
            if (fromDate) {
                params.push(fromDate);
                filterSql += ` AND bp.start_date >= $${params.length}`;
            }
            if (toDate) {
                params.push(toDate);
                filterSql += ` AND bp.end_date <= $${params.length}`;
            }
            const billRes = await tenantDb.query(`SELECT mb.*, bp.period_name AS period_name, bp.start_date, bp.end_date, bp.cycle_type
         FROM monthly_bills mb
         LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
         WHERE mb.organization_id = $1 AND mb.customer_id = $2 ${filterSql}
         ORDER BY mb.created_at DESC
         LIMIT 120;`, params);
            let totalGross = 0;
            let totalDeductions = 0;
            let totalNet = 0;
            let totalPaid = 0;
            let totalDue = 0;
            const billRows = billRes.rows.map((b) => {
                const status = String(b.bill_status || 'GENERATED').toUpperCase();
                const payStatus = String(b.payment_status || 'UNPAID').toUpperCase();
                const gross = Number(b.gross_milk_amount || 0);
                const ded = Number(b.total_debits || 0);
                const net = Number(b.net_payable_amount || 0);
                const paid = Number(b.amount_paid ?? b.settled_payouts_amount ?? 0);
                const due = Number(b.remaining_payable ?? Math.max(0, net - paid));
                if (status !== 'CANCELLED') {
                    totalGross += gross;
                    totalDeductions += ded;
                    totalNet += net;
                    totalPaid += paid;
                    totalDue += due;
                }
                return {
                    billNumber: b.bill_number,
                    period: b.period_name || `${String(b.start_date || '').slice(0, 10)} – ${String(b.end_date || '').slice(0, 10)}`,
                    grossMilk: gross,
                    deductions: ded,
                    advancesDebit: Number(b.advances_debit || 0),
                    netPayable: net,
                    paidAmount: paid,
                    remainingDue: due,
                    billStatus: trStatus(locale, status),
                    paymentStatus: trStatus(locale, payStatus),
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_MONTHLY_BILL'),
                referenceNumber: options.recordId && billRes.rows[0]?.bill_number ? String(billRes.rows[0].bill_number) : refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'landscape',
                partyInfo: basePartyInfo,
                kpis: [
                    { label: tr(locale, 'colAmount'), value: formatReportCurrency(totalNet, locale) },
                    { label: tr(locale, 'colPaidAmount'), value: formatReportCurrency(totalPaid, locale), tone: 'good' },
                    { label: tr(locale, 'colRemainingDue'), value: formatReportCurrency(totalDue, locale), tone: totalDue > 0 ? 'warn' : 'good' },
                    { label: tr(locale, 'colBillNumber'), value: String(billRows.length) },
                ],
                sheets: [
                    {
                        name: 'Monthly Bills',
                        title: tr(locale, 'doc_MONTHLY_BILL'),
                        columns: [
                            { key: 'billNumber', header: tr(locale, 'colBillNumber'), type: 'string', widthRatio: 1.2 },
                            { key: 'period', header: tr(locale, 'periodLabel'), type: 'string', widthRatio: 1.5 },
                            { key: 'grossMilk', header: tr(locale, 'colCredit'), type: 'currency', widthRatio: 1.0 },
                            { key: 'deductions', header: tr(locale, 'colDebit'), type: 'currency', widthRatio: 1.0 },
                            { key: 'netPayable', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                            { key: 'paidAmount', header: tr(locale, 'colPaidAmount'), type: 'currency', widthRatio: 1.0 },
                            { key: 'remainingDue', header: tr(locale, 'colRemainingDue'), type: 'currency', widthRatio: 1.0 },
                            { key: 'billStatus', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 1.0 },
                            { key: 'paymentStatus', header: tr(locale, 'colPaymentStatus'), type: 'string', widthRatio: 1.1 },
                        ],
                        rows: billRows,
                        totalsRow: {
                            billNumber: tr(locale, 'totalsRowLabel'),
                            period: `${billRows.length} bills`,
                            grossMilk: Number(totalGross.toFixed(2)),
                            deductions: Number(totalDeductions.toFixed(2)),
                            netPayable: Number(totalNet.toFixed(2)),
                            paidAmount: Number(totalPaid.toFixed(2)),
                            remainingDue: Number(totalDue.toFixed(2)),
                            billStatus: '',
                            paymentStatus: '',
                        },
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    billCount: billRows.length,
                    totalGross: Number(totalGross.toFixed(2)),
                    totalDeductions: Number(totalDeductions.toFixed(2)),
                    totalNetPayable: Number(totalNet.toFixed(2)),
                    totalPaid: Number(totalPaid.toFixed(2)),
                    totalRemainingDue: Number(totalDue.toFixed(2)),
                },
            };
        }
        case 'PAYMENT_RECEIPT': {
            const params = [options.organizationId, customerId];
            let filterSql = '';
            if (options.recordId) {
                params.push(options.recordId);
                filterSql += ` AND cp.id = $${params.length}`;
            }
            if (fromDate) {
                params.push(`${fromDate}T00:00:00+05:30`);
                filterSql += ` AND cp.created_at >= $${params.length}`;
            }
            if (toDate) {
                params.push(`${toDate}T23:59:59+05:30`);
                filterSql += ` AND cp.created_at <= $${params.length}`;
            }
            const payRes = await tenantDb.query(`SELECT cp.id, cp.amount, cp.currency, cp.payment_method, cp.status,
                cp.reference_number, cp.bank_account_mask, cp.bank_ifsc,
                cp.settled_at, cp.created_at, cp.notes, cp.linked_bill_id
         FROM customer_payouts cp
         WHERE cp.organization_id = $1 AND cp.customer_id = $2 ${filterSql}
         ORDER BY COALESCE(cp.settled_at, cp.created_at) DESC
         LIMIT 500;`, params);
            let settledTotal = 0;
            let pendingTotal = 0;
            const rows = payRes.rows.map((p) => {
                const status = String(p.status || '').toUpperCase();
                const amt = Number(p.amount || 0);
                if (status === 'SETTLED')
                    settledTotal += amt;
                else if (['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SUBMITTED'].includes(status))
                    pendingTotal += amt;
                return {
                    date: (p.settled_at || p.created_at) ? new Date(p.settled_at || p.created_at).toISOString() : '',
                    voucherRef: p.reference_number || String(p.id).slice(0, 12).toUpperCase(),
                    mode: String(p.payment_method || 'CASH').replace(/_/g, ' '),
                    accountMask: p.bank_account_mask ? `${maskAccountNumber(p.bank_account_mask)} (${p.bank_ifsc || ''})` : 'Counter Cash',
                    amount: amt,
                    status: trStatus(locale, status),
                    notes: p.notes || '',
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_PAYMENT_RECEIPT'),
                referenceNumber: options.recordId && payRes.rows[0]?.reference_number ? String(payRes.rows[0].reference_number) : refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'portrait',
                partyInfo: [
                    ...basePartyInfo,
                    { label: tr(locale, 'colChannel'), value: maskAccountNumber(customerRow.bank_account_mask) },
                ],
                kpis: [
                    { label: tr(locale, 'status_SETTLED'), value: formatReportCurrency(settledTotal, locale), tone: 'good' },
                    { label: tr(locale, 'status_PENDING'), value: formatReportCurrency(pendingTotal, locale), tone: pendingTotal > 0 ? 'warn' : 'neutral' },
                    { label: tr(locale, 'colReference'), value: String(rows.length) },
                ],
                sheets: [
                    {
                        name: 'Payment Receipts',
                        title: tr(locale, 'doc_PAYMENT_RECEIPT'),
                        columns: [
                            { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                            { key: 'voucherRef', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.4 },
                            { key: 'mode', header: tr(locale, 'colMode'), type: 'string', widthRatio: 1.0 },
                            { key: 'accountMask', header: tr(locale, 'colChannel'), type: 'string', widthRatio: 1.5 },
                            { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                            { key: 'status', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 1.0 },
                        ],
                        rows,
                        totalsRow: {
                            date: '',
                            voucherRef: tr(locale, 'totalsRowLabel'),
                            mode: `${rows.length}`,
                            accountMask: '',
                            amount: Number(settledTotal.toFixed(2)),
                            status: pendingTotal > 0 ? `Pending: ${formatReportCurrency(pendingTotal, locale)}` : trStatus(locale, 'SETTLED'),
                        },
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    receiptCount: rows.length,
                    settledTotal: Number(settledTotal.toFixed(2)),
                    pendingTotal: Number(pendingTotal.toFixed(2)),
                },
            };
        }
        case 'ADVANCE_STATEMENT': {
            const advRes = await tenantDb.query(`SELECT ca.id, ca.advance_date, ca.requested_amount, ca.approved_amount,
                ca.principal_amount, ca.total_recovered_amount, ca.outstanding_amount,
                ca.recovery_type, ca.disbursement_channel, ca.disbursement_reference,
                ca.reason, ca.status
         FROM customer_advances ca
         WHERE ca.organization_id = $1 AND ca.customer_id = $2
         ORDER BY ca.advance_date DESC, ca.created_at DESC
         LIMIT 500;`, [options.organizationId, customerId]);
            let totalPrincipal = 0;
            let totalRecovered = 0;
            let totalOutstanding = 0;
            const rows = advRes.rows.map((a) => {
                const status = String(a.status || 'PENDING_APPROVAL').toUpperCase();
                const principal = Number(a.principal_amount ?? a.approved_amount ?? a.requested_amount ?? 0);
                const recovered = Number(a.total_recovered_amount || 0);
                const outstanding = Number(a.outstanding_amount || 0);
                if (['ACTIVE', 'APPROVED', 'DISBURSED', 'PARTIALLY_RECOVERED', 'FULLY_RECOVERED', 'RECOVERED'].includes(status)) {
                    totalPrincipal += principal;
                    totalRecovered += recovered;
                    totalOutstanding += outstanding;
                }
                return {
                    date: a.advance_date ? String(a.advance_date).slice(0, 10) : '',
                    reference: a.disbursement_reference || `ADV-${String(a.id).slice(0, 8).toUpperCase()}`,
                    mode: String(a.recovery_type || 'MANUAL').replace(/_/g, ' '),
                    principal,
                    recovered,
                    outstanding,
                    status: trStatus(locale, status),
                    reason: a.reason || '',
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_ADVANCE_STATEMENT'),
                referenceNumber: refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'landscape',
                partyInfo: basePartyInfo,
                kpis: [
                    { label: tr(locale, 'colPrincipal'), value: formatReportCurrency(totalPrincipal, locale) },
                    { label: tr(locale, 'colRecovered'), value: formatReportCurrency(totalRecovered, locale), tone: 'good' },
                    { label: tr(locale, 'colOutstanding'), value: formatReportCurrency(totalOutstanding, locale), tone: totalOutstanding > 0 ? 'warn' : 'good' },
                ],
                sheets: [
                    {
                        name: 'Advance Statement',
                        title: tr(locale, 'doc_ADVANCE_STATEMENT'),
                        columns: [
                            { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                            { key: 'reference', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.2 },
                            { key: 'mode', header: tr(locale, 'colMode'), type: 'string', widthRatio: 1.3 },
                            { key: 'principal', header: tr(locale, 'colPrincipal'), type: 'currency', widthRatio: 1.1 },
                            { key: 'recovered', header: tr(locale, 'colRecovered'), type: 'currency', widthRatio: 1.1 },
                            { key: 'outstanding', header: tr(locale, 'colOutstanding'), type: 'currency', widthRatio: 1.1 },
                            { key: 'status', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 1.1 },
                            { key: 'reason', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 1.5 },
                        ],
                        rows,
                        totalsRow: {
                            date: '',
                            reference: tr(locale, 'totalsRowLabel'),
                            mode: `${rows.length}`,
                            principal: Number(totalPrincipal.toFixed(2)),
                            recovered: Number(totalRecovered.toFixed(2)),
                            outstanding: Number(totalOutstanding.toFixed(2)),
                            status: '',
                            reason: '',
                        },
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    advanceCount: rows.length,
                    totalPrincipal: Number(totalPrincipal.toFixed(2)),
                    totalRecovered: Number(totalRecovered.toFixed(2)),
                    totalOutstanding: Number(totalOutstanding.toFixed(2)),
                },
            };
        }
        case 'ADVANCE_RECOVERY': {
            const recParams = [options.organizationId, customerId];
            let dateFilter = '';
            if (fromDate) {
                recParams.push(`${fromDate}T00:00:00+05:30`);
                dateFilter += ` AND r.recovered_at >= $${recParams.length}`;
            }
            if (toDate) {
                recParams.push(`${toDate}T23:59:59+05:30`);
                dateFilter += ` AND r.recovered_at <= $${recParams.length}`;
            }
            const recRes = await tenantDb.query(`SELECT r.id, r.advance_id, r.amount, r.recovery_mode, r.reference_number,
                r.recovered_at, r.notes, ca.principal_amount, ca.outstanding_amount
         FROM customer_advance_recoveries r
         JOIN customer_advances ca ON ca.id = r.advance_id
         WHERE r.organization_id = $1 AND r.customer_id = $2 ${dateFilter}
         ORDER BY r.recovered_at DESC
         LIMIT 500;`, recParams);
            let totalRecoveredPeriod = 0;
            const rows = recRes.rows.map((r) => {
                const amt = Number(r.amount || 0);
                totalRecoveredPeriod += amt;
                return {
                    date: r.recovered_at ? new Date(r.recovered_at).toISOString() : '',
                    advanceRef: `ADV-${String(r.advance_id).slice(0, 8).toUpperCase()}`,
                    reference: r.reference_number || String(r.id).slice(0, 8).toUpperCase(),
                    mode: String(r.recovery_mode || 'MANUAL_CASH').replace(/_/g, ' '),
                    amount: amt,
                    remainingPrincipal: Number(r.outstanding_amount || 0),
                    notes: r.notes || '',
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_ADVANCE_RECOVERY'),
                referenceNumber: refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'portrait',
                partyInfo: basePartyInfo,
                kpis: [
                    { label: tr(locale, 'colRecovered'), value: formatReportCurrency(totalRecoveredPeriod, locale), tone: 'good' },
                    { label: tr(locale, 'colReference'), value: String(rows.length) },
                ],
                sheets: [
                    {
                        name: 'Advance Recoveries',
                        title: tr(locale, 'doc_ADVANCE_RECOVERY'),
                        columns: [
                            { key: 'date', header: tr(locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                            { key: 'advanceRef', header: tr(locale, 'colType'), type: 'string', widthRatio: 1.1 },
                            { key: 'reference', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.2 },
                            { key: 'mode', header: tr(locale, 'colMode'), type: 'string', widthRatio: 1.2 },
                            { key: 'amount', header: tr(locale, 'colRecovered'), type: 'currency', widthRatio: 1.1 },
                            { key: 'remainingPrincipal', header: tr(locale, 'colOutstanding'), type: 'currency', widthRatio: 1.1 },
                        ],
                        rows,
                        totalsRow: {
                            date: '',
                            advanceRef: tr(locale, 'totalsRowLabel'),
                            reference: `${rows.length}`,
                            mode: '',
                            amount: Number(totalRecoveredPeriod.toFixed(2)),
                            remainingPrincipal: '',
                        },
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    recoveryCount: rows.length,
                    totalRecoveredPeriod: Number(totalRecoveredPeriod.toFixed(2)),
                },
            };
        }
        case 'ANNUAL_BONUS': {
            const bonRes = await tenantDb.query(`SELECT aba.*, abs.name AS scheme_name, abs.scheme_code, abs.calculation_model,
                COALESCE(abp.financial_year, abs.financial_year) AS financial_year,
                COALESCE(abp.start_date, abs.start_date) AS start_date,
                COALESCE(abp.end_date, abs.end_date) AS end_date
         FROM annual_bonus_allocations aba
         JOIN annual_bonus_schemes abs ON abs.id = aba.scheme_id
         LEFT JOIN annual_bonus_periods abp ON abp.id = abs.period_id
         WHERE aba.organization_id = $1 AND aba.customer_id = $2
         ORDER BY COALESCE(abp.end_date, abs.end_date) DESC, aba.created_at DESC
         LIMIT 100;`, [options.organizationId, customerId]);
            let totalBonus = 0;
            const rows = bonRes.rows.map((b) => {
                const finalAmt = Number(b.final_bonus_amount || 0);
                if (String(b.payout_status || '').toUpperCase() !== 'REVERSED') {
                    totalBonus += finalAmt;
                }
                return {
                    fy: String(b.financial_year || ''),
                    scheme: `${b.scheme_name} (${b.scheme_code || ''})`,
                    quantity: Number(b.total_liters || 0),
                    activeDays: Number(b.active_days || 0),
                    fixed: Number(b.fixed_component || 0),
                    volume: Number(b.volume_component || 0),
                    quality: Number(b.quality_component || 0),
                    finalBonus: finalAmt,
                    status: trStatus(locale, b.payout_status),
                };
            });
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_ANNUAL_BONUS'),
                referenceNumber: refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'landscape',
                partyInfo: basePartyInfo,
                kpis: [
                    { label: tr(locale, 'colAmount'), value: formatReportCurrency(totalBonus, locale), tone: 'good' },
                    { label: tr(locale, 'colType'), value: String(rows.length) },
                ],
                sheets: [
                    {
                        name: 'Annual Bonus',
                        title: tr(locale, 'doc_ANNUAL_BONUS'),
                        columns: [
                            { key: 'fy', header: tr(locale, 'periodLabel'), type: 'string', widthRatio: 0.9 },
                            { key: 'scheme', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 1.8 },
                            { key: 'quantity', header: tr(locale, 'colQuantity'), type: 'quantity', decimals: 2, widthRatio: 1.0 },
                            { key: 'activeDays', header: tr(locale, 'colDate'), type: 'number', widthRatio: 0.7 },
                            { key: 'fixed', header: tr(locale, 'colType'), type: 'currency', widthRatio: 0.9 },
                            { key: 'volume', header: tr(locale, 'colQuantityLiters'), type: 'currency', widthRatio: 1.0 },
                            { key: 'quality', header: tr(locale, 'colFat'), type: 'currency', widthRatio: 1.0 },
                            { key: 'finalBonus', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                            { key: 'status', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 1.0 },
                        ],
                        rows,
                        totalsRow: {
                            fy: tr(locale, 'totalsRowLabel'),
                            scheme: `${rows.length}`,
                            quantity: '',
                            activeDays: '',
                            fixed: '',
                            volume: '',
                            quality: '',
                            finalBonus: Number(totalBonus.toFixed(2)),
                            status: '',
                        },
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    allocationCount: rows.length,
                    totalBonusAmount: Number(totalBonus.toFixed(2)),
                },
            };
        }
        case 'OUTSTANDING_BALANCE':
        default: {
            const [acctRes, unpaidBillsRes, activeAdvRes] = await Promise.all([
                tenantDb.query(`SELECT current_balance, updated_at
           FROM customer_ledger_accounts
           WHERE organization_id = $1 AND customer_id = $2 LIMIT 1;`, [options.organizationId, customerId]),
                tenantDb.query(`SELECT bill_number, bill_status, payment_status, net_payable_amount,
                  COALESCE(amount_paid, settled_payouts_amount, 0) AS paid_amount,
                  COALESCE(
                    remaining_payable,
                    CASE WHEN (net_payable_amount - COALESCE(settled_payouts_amount, 0)) > 0
                         THEN (net_payable_amount - COALESCE(settled_payouts_amount, 0))
                         ELSE 0 END
                  ) AS remaining_due
           FROM monthly_bills
           WHERE organization_id = $1 AND customer_id = $2
             AND UPPER(COALESCE(bill_status, '')) <> 'CANCELLED'
             AND COALESCE(payment_status, 'UNPAID') <> 'PAID'
           ORDER BY created_at DESC LIMIT 100;`, [options.organizationId, customerId]),
                tenantDb.query(`SELECT id, advance_date, principal_amount, total_recovered_amount, outstanding_amount, status
           FROM customer_advances
           WHERE organization_id = $1 AND customer_id = $2
             AND UPPER(COALESCE(status, '')) IN ('ACTIVE', 'APPROVED', 'DISBURSED', 'PARTIALLY_RECOVERED')
             AND outstanding_amount > 0
           ORDER BY advance_date DESC LIMIT 100;`, [options.organizationId, customerId]),
            ]);
            const ledgerBal = Number(acctRes.rows[0]?.current_balance || 0);
            const totalUnpaidBillsDue = unpaidBillsRes.rows.reduce((s, r) => s + Number(r.remaining_due || 0), 0);
            const totalAdvancesDue = activeAdvRes.rows.reduce((s, r) => s + Number(r.outstanding_amount || 0), 0);
            const summaryRows = [
                {
                    item: tr(locale, 'doc_ACCOUNT_STATEMENT'),
                    reference: customerRow.farmer_code || customerId.slice(0, 8),
                    status: ledgerBal >= 0 ? trStatus(locale, 'CREDIT') : trStatus(locale, 'DEBIT'),
                    amount: ledgerBal,
                },
                ...unpaidBillsRes.rows.map((b) => ({
                    item: `${tr(locale, 'doc_MONTHLY_BILL')} (${b.bill_number})`,
                    reference: b.bill_number,
                    status: trStatus(locale, b.payment_status),
                    amount: Number(b.remaining_due || 0),
                })),
                ...activeAdvRes.rows.map((a) => ({
                    item: tr(locale, 'doc_ADVANCE_STATEMENT'),
                    reference: `ADV-${String(a.id).slice(0, 8).toUpperCase()}`,
                    status: trStatus(locale, a.status),
                    amount: Number(a.outstanding_amount || 0),
                })),
            ];
            const doc = {
                documentType: options.docType,
                title: tr(locale, 'doc_OUTSTANDING_BALANCE'),
                referenceNumber: refNo,
                dairyName,
                centerLabel,
                periodLabel,
                generatedAtIso,
                locale,
                orientation: 'portrait',
                partyInfo: basePartyInfo,
                kpis: [
                    {
                        label: tr(locale, 'colBalance'),
                        value: formatReportCurrency(ledgerBal, locale),
                        tone: ledgerBal >= 0 ? 'good' : 'bad',
                    },
                    {
                        label: tr(locale, 'colRemainingDue'),
                        value: formatReportCurrency(totalUnpaidBillsDue, locale),
                        tone: totalUnpaidBillsDue > 0 ? 'warn' : 'good',
                    },
                    {
                        label: tr(locale, 'colOutstanding'),
                        value: formatReportCurrency(totalAdvancesDue, locale),
                        tone: totalAdvancesDue > 0 ? 'warn' : 'neutral',
                    },
                ],
                sheets: [
                    {
                        name: 'Outstanding Summary',
                        title: tr(locale, 'doc_OUTSTANDING_BALANCE'),
                        columns: [
                            { key: 'item', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 2.0 },
                            { key: 'reference', header: tr(locale, 'colReference'), type: 'string', widthRatio: 1.2 },
                            { key: 'status', header: tr(locale, 'colStatus'), type: 'string', widthRatio: 1.1 },
                            { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.2 },
                        ],
                        rows: summaryRows,
                    },
                ],
                notes: [tr(locale, 'privacyNote')],
            };
            return {
                document: doc,
                customerId,
                centerId: customerRow.primary_center_id || null,
                summary: {
                    ledgerBalance: Number(ledgerBal.toFixed(2)),
                    unpaidBillsCount: unpaidBillsRes.rows.length,
                    totalUnpaidBillsDue: Number(totalUnpaidBillsDue.toFixed(2)),
                    activeAdvancesCount: activeAdvRes.rows.length,
                    totalAdvancesOutstanding: Number(totalAdvancesDue.toFixed(2)),
                },
            };
        }
    }
}
//# sourceMappingURL=FarmerDocumentService.js.map