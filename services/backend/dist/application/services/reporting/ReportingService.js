import { tenantDbManager } from '../../../infrastructure/database/TenantDatabaseManager.js';
import { buildSqlInClause, parseRequestedCenterParam, resolveStaffCenterScope, } from '../../../presentation/middleware/centerScope.js';
import { ForbiddenError, AppError } from '../../../shared/errors/app-error.js';
import { formatReportCurrency, formatReportDate, formatReportNumber, maskPhoneNumber, normalizeReportLocale, tr, trStatus, } from './ReportLocalization.js';
function round2(n) {
    return Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
}
function round3(n) {
    return Math.round((Number(n || 0) + Number.EPSILON) * 1000) / 1000;
}
function toIsoDate(val) {
    if (!val)
        return '';
    if (val instanceof Date)
        return val.toISOString().slice(0, 10);
    const s = String(val).trim();
    return s.length >= 10 ? s.slice(0, 10) : s;
}
export async function resolveReportContext(req, requiredOrgPermissions, requiredCenterPermissions, options) {
    const tokenOrgId = req.user?.organizationId;
    const queryOrgId = req.query['organizationId'] || '';
    const headerOrgId = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        '';
    if (tokenOrgId && (queryOrgId || headerOrgId)) {
        const requestedOrg = queryOrgId || headerOrgId;
        if (requestedOrg !== tokenOrgId && req.user?.role !== 'SUPER_ADMIN') {
            throw new ForbiddenError('Cross-dairy report access blocked.', 'CROSS_TENANT_BLOCKED');
        }
    }
    const organizationId = req.user?.role === 'SUPER_ADMIN'
        ? queryOrgId || headerOrgId || tokenOrgId
        : tokenOrgId;
    if (!organizationId) {
        throw new AppError('Dairy organization context is required.', 400, 'ORGANIZATION_ID_REQUIRED');
    }
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        throw new ForbiddenError('Operational dairy reports require an isolated dairy tenant context.', 'INVALID_TENANT_CONTEXT');
    }
    const tenantDb = await tenantDbManager.getStrictTenantDb(organizationId);
    const requestedAllFlag = String(req.query['allCenters'] || '').toLowerCase() === 'true' ||
        String(req.query['scope'] || '').toUpperCase() === 'ALL';
    const parsedCenter = parseRequestedCenterParam(req.query['centerId'], requestedAllFlag);
    const centerScope = await resolveStaffCenterScope(req, {
        organizationId,
        db: tenantDb,
        requestedCenterId: parsedCenter.requestedCenterId,
        requestedAll: parsedCenter.requestedAll,
        requireOrganizationWide: options?.requireOrganizationWide,
        allowSuperAdmin: true,
        verifyDbAssignments: true,
        requiredOrgPermissions,
        requiredCenterPermissions,
    });
    const locale = normalizeReportLocale(req.query['locale'] || req.headers['accept-language']);
    const generatedAtIso = new Date().toISOString();
    let dairyName = 'DDFarm Dairy';
    try {
        const orgRes = await tenantDbManager.getControlPlaneDb().query(`SELECT name FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId]);
        if (orgRes.rows[0]?.name)
            dairyName = String(orgRes.rows[0].name);
    }
    catch {
        // Fallback to tenant DB organizations table
        try {
            const orgRes = await tenantDb.query(`SELECT name FROM organizations WHERE id = $1 LIMIT 1;`, [organizationId]);
            if (orgRes.rows[0]?.name)
                dairyName = String(orgRes.rows[0].name);
        }
        catch { }
    }
    let centerLabel = centerScope.isOrganizationWide
        ? tr(locale, 'allAuthorizedCenters')
        : tr(locale, 'authorizedCenter');
    if (centerScope.effectiveCenterId) {
        try {
            const cRes = await tenantDb.query(`SELECT name, code FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [centerScope.effectiveCenterId, organizationId]);
            if (cRes.rows[0]?.name) {
                centerLabel = `${cRes.rows[0].name}${cRes.rows[0].code ? ` (${cRes.rows[0].code})` : ''}`;
            }
        }
        catch { }
    }
    else if (!centerScope.isOrganizationWide && centerScope.allowedCenterIds.length > 0) {
        try {
            const p = [organizationId];
            const inSql = buildSqlInClause('id', centerScope.allowedCenterIds, p);
            const cRes = await tenantDb.query(`SELECT name, code FROM dairy_centers WHERE organization_id = $1 AND ${inSql} ORDER BY name ASC;`, p);
            if (cRes.rows.length > 0) {
                centerLabel = cRes.rows.map((r) => `${r.name}${r.code ? ` (${r.code})` : ''}`).join(', ');
            }
        }
        catch { }
    }
    const rawFrom = typeof req.query['fromDate'] === 'string' ? req.query['fromDate'].trim().slice(0, 10) : '';
    const rawTo = typeof req.query['toDate'] === 'string' ? req.query['toDate'].trim().slice(0, 10) : '';
    const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
    const fromDate = ISO_DATE.test(rawFrom)
        ? rawFrom
        : options?.defaultDays
            ? new Date(Date.now() - (options.defaultDays - 1) * 86400000).toISOString().slice(0, 10)
            : null;
    const toDate = ISO_DATE.test(rawTo)
        ? rawTo
        : options?.defaultDays
            ? generatedAtIso.slice(0, 10)
            : null;
    const periodLabel = fromDate && toDate
        ? `${formatReportDate(fromDate, locale)} – ${formatReportDate(toDate, locale)}`
        : fromDate
            ? `>= ${formatReportDate(fromDate, locale)}`
            : toDate
                ? `<= ${formatReportDate(toDate, locale)}`
                : formatReportDate(generatedAtIso, locale);
    return {
        organizationId,
        tenantDb,
        centerScope,
        dairyName,
        centerLabel,
        locale,
        fromDate,
        toDate,
        periodLabel,
        generatedAtIso,
    };
}
function appendCenterSql(columnExpr, scope, params) {
    if (!scope.isOrganizationWide) {
        return `AND ${buildSqlInClause(columnExpr, scope.allowedCenterIds, params)}`;
    }
    if (scope.effectiveCenterId) {
        params.push(scope.effectiveCenterId);
        return `AND ${columnExpr} = $${params.length}`;
    }
    return '';
}
function makeRef(prefix, ctx) {
    return `DF-${prefix}-${ctx.generatedAtIso.slice(0, 10).replace(/-/g, '')}`;
}
// ============================================================================
// 1. Shift Summary & Open/Closed Shift Sessions Report
// ============================================================================
export async function buildShiftSummaryReport(ctx, shiftFilter) {
    const params = [ctx.organizationId];
    let whereSql = appendCenterSql('mc.center_id', ctx.centerScope, params);
    if (ctx.fromDate) {
        params.push(ctx.fromDate);
        whereSql += ` AND mc.business_date >= $${params.length}`;
    }
    if (ctx.toDate) {
        params.push(ctx.toDate);
        whereSql += ` AND mc.business_date <= $${params.length}`;
    }
    if (shiftFilter === 'MORNING' || shiftFilter === 'EVENING') {
        params.push(shiftFilter);
        whereSql += ` AND UPPER(mc.shift_type) = $${params.length}`;
    }
    const colRes = await ctx.tenantDb.query(`SELECT UPPER(mc.shift_type) AS shift_type,
            UPPER(COALESCE(mc.milk_category, 'COW')) AS milk_category,
            UPPER(COALESCE(mc.measurement_unit, 'UNKNOWN')) AS unit,
            mc.net_weight, mc.fat_percentage, mc.snf_percentage, mc.clr_density,
            mc.total_amount, mc.customer_id
     FROM milk_collections mc
     JOIN dairy_centers dc ON dc.id = mc.center_id
     WHERE dc.organization_id = $1
       AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
       ${whereSql};`, params);
    const mkBucket = (shift) => ({
        shift,
        kgTotal: 0,
        litersTotal: 0,
        unknownUnitQty: 0,
        unknownUnitCount: 0,
        cowKg: 0,
        cowLiters: 0,
        buffaloKg: 0,
        buffaloLiters: 0,
        totalAmount: 0,
        txCount: 0,
        farmers: new Set(),
        fatWeightSum: 0,
        fatDivisor: 0,
        snfWeightSum: 0,
        snfDivisor: 0,
        clrWeightSum: 0,
        clrDivisor: 0,
    });
    const buckets = {
        MORNING: mkBucket('MORNING'),
        EVENING: mkBucket('EVENING'),
    };
    for (const r of colRes.rows) {
        const sh = r.shift_type === 'EVENING' ? 'EVENING' : 'MORNING';
        const b = buckets[sh];
        const wt = Number(r.net_weight || 0);
        const amt = Number(r.total_amount || 0);
        const unit = String(r.unit || 'UNKNOWN');
        const cat = String(r.milk_category || 'COW');
        b.txCount++;
        b.totalAmount += amt;
        if (r.customer_id)
            b.farmers.add(String(r.customer_id));
        if (unit === 'KG') {
            b.kgTotal += wt;
            if (cat === 'BUFFALO')
                b.buffaloKg += wt;
            else
                b.cowKg += wt;
        }
        else if (unit === 'LITERS') {
            b.litersTotal += wt;
            if (cat === 'BUFFALO')
                b.buffaloLiters += wt;
            else
                b.cowLiters += wt;
        }
        else {
            b.unknownUnitCount++;
            b.unknownUnitQty += wt;
        }
        if (r.fat_percentage != null) {
            b.fatWeightSum += Number(r.fat_percentage) * wt;
            b.fatDivisor += wt;
        }
        if (r.snf_percentage != null) {
            b.snfWeightSum += Number(r.snf_percentage) * wt;
            b.snfDivisor += wt;
        }
        if (r.clr_density != null) {
            b.clrWeightSum += Number(r.clr_density) * wt;
            b.clrDivisor += wt;
        }
    }
    const sessParams = [ctx.organizationId];
    let sessWhere = appendCenterSql('kss.center_id', ctx.centerScope, sessParams);
    if (ctx.fromDate) {
        sessParams.push(ctx.fromDate);
        sessWhere += ` AND kss.business_date >= $${sessParams.length}`;
    }
    if (ctx.toDate) {
        sessParams.push(ctx.toDate);
        sessWhere += ` AND kss.business_date <= $${sessParams.length}`;
    }
    let sessionRows = [];
    try {
        const sessRes = await ctx.tenantDb.query(`SELECT kss.id, kss.session_code, kss.business_date, kss.shift, kss.status,
              kss.opened_at, kss.closed_at, kss.device_name, kss.device_identifier,
              kss.total_liters, kss.transaction_count, kss.total_amount,
              dc.name AS center_name
       FROM kiosk_shift_sessions kss
       LEFT JOIN dairy_centers dc ON dc.id = kss.center_id
       WHERE kss.organization_id = $1 ${sessWhere}
       ORDER BY kss.business_date DESC, kss.opened_at DESC
       LIMIT 300;`, sessParams);
        sessionRows = sessRes.rows;
    }
    catch {
        sessionRows = [];
    }
    const shiftSummaries = ['MORNING', 'EVENING']
        .filter((s) => !shiftFilter || shiftFilter === 'ALL' || shiftFilter === s)
        .map((s) => {
        const b = buckets[s];
        return {
            shift: s,
            shiftLabel: trStatus(ctx.locale, s),
            collectionCount: b.txCount,
            distinctFarmers: b.farmers.size,
            totalKg: round3(b.kgTotal),
            totalLiters: round3(b.litersTotal),
            unknownUnitCount: b.unknownUnitCount,
            unknownUnitQty: round3(b.unknownUnitQty),
            cowKg: round3(b.cowKg),
            cowLiters: round3(b.cowLiters),
            buffaloKg: round3(b.buffaloKg),
            buffaloLiters: round3(b.buffaloLiters),
            weightedAvgFat: b.fatDivisor > 0 ? round2(b.fatWeightSum / b.fatDivisor) : null,
            weightedAvgSnf: b.snfDivisor > 0 ? round2(b.snfWeightSum / b.snfDivisor) : null,
            weightedAvgClr: b.clrDivisor > 0 ? round2(b.clrWeightSum / b.clrDivisor) : null,
            totalAmount: round2(b.totalAmount),
        };
    });
    const totalKg = round3(shiftSummaries.reduce((s, r) => s + r.totalKg, 0));
    const totalLiters = round3(shiftSummaries.reduce((s, r) => s + r.totalLiters, 0));
    const totalAmount = round2(shiftSummaries.reduce((s, r) => s + r.totalAmount, 0));
    const totalTx = shiftSummaries.reduce((s, r) => s + r.collectionCount, 0);
    const totalUnknown = shiftSummaries.reduce((s, r) => s + r.unknownUnitCount, 0);
    const openSessions = sessionRows.filter((s) => String(s.status || '').toUpperCase() === 'OPEN').length;
    const closedSessions = sessionRows.filter((s) => String(s.status || '').toUpperCase() === 'CLOSED').length;
    const doc = {
        documentType: 'SHIFT_SUMMARY',
        title: tr(ctx.locale, 'rpt_SHIFT_SUMMARY'),
        referenceNumber: makeRef('SHFT', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'colQuantityLiters'), value: `${formatReportNumber(totalLiters, ctx.locale, 3)} ${tr(ctx.locale, 'unitLiters')}` },
            { label: tr(ctx.locale, 'colQuantityKg'), value: `${formatReportNumber(totalKg, ctx.locale, 3)} ${tr(ctx.locale, 'unitKg')}` },
            { label: tr(ctx.locale, 'colAmount'), value: formatReportCurrency(totalAmount, ctx.locale), tone: 'good' },
            { label: `${trStatus(ctx.locale, 'OPEN')} / ${trStatus(ctx.locale, 'CLOSED')}`, value: `${openSessions} / ${closedSessions}` },
        ],
        sheets: [
            {
                name: 'Shift Summary',
                title: tr(ctx.locale, 'rpt_SHIFT_SUMMARY'),
                columns: [
                    { key: 'shiftLabel', header: tr(ctx.locale, 'colShift'), type: 'string', widthRatio: 1.0 },
                    { key: 'collectionCount', header: 'Tx Count', type: 'number', widthRatio: 0.8 },
                    { key: 'distinctFarmers', header: tr(ctx.locale, 'farmerLabel'), type: 'number', widthRatio: 0.8 },
                    { key: 'totalLiters', header: tr(ctx.locale, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'totalKg', header: tr(ctx.locale, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'weightedAvgFat', header: tr(ctx.locale, 'colFat'), type: 'percent', decimals: 2, widthRatio: 0.8 },
                    { key: 'weightedAvgSnf', header: tr(ctx.locale, 'colSnf'), type: 'percent', decimals: 2, widthRatio: 0.8 },
                    { key: 'totalAmount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                ],
                rows: shiftSummaries,
                totalsRow: {
                    shiftLabel: tr(ctx.locale, 'totalsRowLabel'),
                    collectionCount: totalTx,
                    distinctFarmers: '',
                    totalLiters,
                    totalKg,
                    weightedAvgFat: '',
                    weightedAvgSnf: '',
                    totalAmount,
                },
            },
            {
                name: 'Shift Sessions',
                title: 'Kiosk Collection Shift Sessions',
                columns: [
                    { key: 'date', header: tr(ctx.locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'code', header: tr(ctx.locale, 'colReference'), type: 'string', widthRatio: 1.3 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.2 },
                    { key: 'shiftLabel', header: tr(ctx.locale, 'colShift'), type: 'string', widthRatio: 0.9 },
                    { key: 'statusLabel', header: tr(ctx.locale, 'colStatus'), type: 'string', widthRatio: 0.9 },
                    { key: 'txCount', header: 'Tx', type: 'number', widthRatio: 0.7 },
                    { key: 'amount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                ],
                rows: sessionRows.map((s) => ({
                    date: toIsoDate(s.business_date),
                    code: s.session_code,
                    centerName: s.center_name || 'Main',
                    shiftLabel: trStatus(ctx.locale, s.shift),
                    statusLabel: trStatus(ctx.locale, s.status),
                    txCount: Number(s.transaction_count || 0),
                    amount: Number(s.total_amount || 0),
                })),
            },
        ],
        notes: [
            tr(ctx.locale, 'mixedUnitNote'),
            ...(totalUnknown > 0 ? [`Warning: ${totalUnknown} records had non-standard/unknown units and were excluded from KG and Liters totals.`] : []),
        ],
    };
    return {
        reportType: 'SHIFT_SUMMARY',
        summary: {
            totalKg,
            totalLiters,
            unknownUnitCount: totalUnknown,
            totalAmount,
            collectionCount: totalTx,
            openSessions,
            closedSessions,
        },
        data: {
            shifts: shiftSummaries,
            sessions: sessionRows,
        },
        document: doc,
    };
}
// ============================================================================
// 2. Period Collection Summary (Daily / Monthly / Yearly) with KG vs LITERS
// ============================================================================
export async function buildPeriodCollectionReport(ctx, granularity) {
    const params = [ctx.organizationId];
    let whereSql = appendCenterSql('mc.center_id', ctx.centerScope, params);
    if (ctx.fromDate) {
        params.push(ctx.fromDate);
        whereSql += ` AND mc.business_date >= $${params.length}`;
    }
    if (ctx.toDate) {
        params.push(ctx.toDate);
        whereSql += ` AND mc.business_date <= $${params.length}`;
    }
    const res = await ctx.tenantDb.query(`SELECT mc.business_date,
            UPPER(COALESCE(mc.milk_category, 'COW')) AS milk_category,
            UPPER(COALESCE(mc.measurement_unit, 'UNKNOWN')) AS unit,
            mc.net_weight, mc.fat_percentage, mc.snf_percentage, mc.total_amount, mc.customer_id
     FROM milk_collections mc
     JOIN dairy_centers dc ON dc.id = mc.center_id
     WHERE dc.organization_id = $1
       AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
       ${whereSql}
     ORDER BY mc.business_date ASC;`, params);
    const map = new Map();
    for (const r of res.rows) {
        const iso = toIsoDate(r.business_date);
        if (!iso)
            continue;
        const key = granularity === 'yearly'
            ? iso.slice(0, 4)
            : granularity === 'monthly'
                ? iso.slice(0, 7)
                : iso;
        let b = map.get(key);
        if (!b) {
            b = {
                periodKey: key,
                totalKg: 0,
                totalLiters: 0,
                cowKg: 0,
                cowLiters: 0,
                buffaloKg: 0,
                buffaloLiters: 0,
                unknownUnitCount: 0,
                totalAmount: 0,
                collectionCount: 0,
                farmers: new Set(),
                fatNum: 0,
                fatDen: 0,
                snfNum: 0,
                snfDen: 0,
            };
            map.set(key, b);
        }
        const wt = Number(r.net_weight || 0);
        const amt = Number(r.total_amount || 0);
        const unit = String(r.unit || 'UNKNOWN');
        const cat = String(r.milk_category || 'COW');
        b.collectionCount++;
        b.totalAmount += amt;
        if (r.customer_id)
            b.farmers.add(String(r.customer_id));
        if (unit === 'KG') {
            b.totalKg += wt;
            if (cat === 'BUFFALO')
                b.buffaloKg += wt;
            else
                b.cowKg += wt;
        }
        else if (unit === 'LITERS') {
            b.totalLiters += wt;
            if (cat === 'BUFFALO')
                b.buffaloLiters += wt;
            else
                b.cowLiters += wt;
        }
        else {
            b.unknownUnitCount++;
        }
        if (r.fat_percentage != null) {
            b.fatNum += Number(r.fat_percentage) * wt;
            b.fatDen += wt;
        }
        if (r.snf_percentage != null) {
            b.snfNum += Number(r.snf_percentage) * wt;
            b.snfDen += wt;
        }
    }
    const rows = Array.from(map.values())
        .sort((a, b) => a.periodKey.localeCompare(b.periodKey))
        .map((b) => ({
        period: b.periodKey,
        collectionCount: b.collectionCount,
        distinctFarmers: b.farmers.size,
        totalLiters: round3(b.totalLiters),
        totalKg: round3(b.totalKg),
        cowLiters: round3(b.cowLiters),
        buffaloLiters: round3(b.buffaloLiters),
        cowKg: round3(b.cowKg),
        buffaloKg: round3(b.buffaloKg),
        avgFat: b.fatDen > 0 ? round2(b.fatNum / b.fatDen) : null,
        avgSnf: b.snfDen > 0 ? round2(b.snfNum / b.snfDen) : null,
        unknownUnitCount: b.unknownUnitCount,
        totalAmount: round2(b.totalAmount),
    }));
    const totalKg = round3(rows.reduce((s, r) => s + r.totalKg, 0));
    const totalLiters = round3(rows.reduce((s, r) => s + r.totalLiters, 0));
    const totalAmount = round2(rows.reduce((s, r) => s + r.totalAmount, 0));
    const totalCount = rows.reduce((s, r) => s + r.collectionCount, 0);
    const doc = {
        documentType: `COLLECTION_${granularity.toUpperCase()}`,
        title: `${tr(ctx.locale, 'rpt_PERIOD_COLLECTION')} (${granularity.toUpperCase()})`,
        referenceNumber: makeRef('COLLP', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'colQuantityLiters'), value: `${formatReportNumber(totalLiters, ctx.locale, 3)} ${tr(ctx.locale, 'unitLiters')}` },
            { label: tr(ctx.locale, 'colQuantityKg'), value: `${formatReportNumber(totalKg, ctx.locale, 3)} ${tr(ctx.locale, 'unitKg')}` },
            { label: tr(ctx.locale, 'colAmount'), value: formatReportCurrency(totalAmount, ctx.locale), tone: 'good' },
            { label: 'Records', value: String(totalCount) },
        ],
        sheets: [
            {
                name: `${granularity} Summary`,
                title: tr(ctx.locale, 'rpt_PERIOD_COLLECTION'),
                columns: [
                    { key: 'period', header: tr(ctx.locale, 'periodLabel'), type: granularity === 'daily' ? 'date' : 'string', widthRatio: 1.0 },
                    { key: 'collectionCount', header: 'Tx', type: 'number', widthRatio: 0.7 },
                    { key: 'distinctFarmers', header: tr(ctx.locale, 'farmerLabel'), type: 'number', widthRatio: 0.8 },
                    { key: 'totalLiters', header: tr(ctx.locale, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'totalKg', header: tr(ctx.locale, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'cowLiters', header: `${trStatus(ctx.locale, 'COW')} (L)`, type: 'quantity', decimals: 3, widthRatio: 0.9 },
                    { key: 'buffaloLiters', header: `${trStatus(ctx.locale, 'BUFFALO')} (L)`, type: 'quantity', decimals: 3, widthRatio: 0.9 },
                    { key: 'avgFat', header: tr(ctx.locale, 'colFat'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'avgSnf', header: tr(ctx.locale, 'colSnf'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'totalAmount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                ],
                rows,
                totalsRow: {
                    period: tr(ctx.locale, 'totalsRowLabel'),
                    collectionCount: totalCount,
                    distinctFarmers: '',
                    totalLiters,
                    totalKg,
                    cowLiters: round3(rows.reduce((s, r) => s + r.cowLiters, 0)),
                    buffaloLiters: round3(rows.reduce((s, r) => s + r.buffaloLiters, 0)),
                    avgFat: '',
                    avgSnf: '',
                    totalAmount,
                },
            },
        ],
        notes: [tr(ctx.locale, 'mixedUnitNote')],
    };
    return {
        reportType: 'PERIOD_COLLECTION',
        granularity,
        summary: { totalKg, totalLiters, totalAmount, totalCount },
        data: rows,
        document: doc,
    };
}
// ============================================================================
// 3. Center-Wise Performance Report (Owner + Manager Center-Scoped)
// ============================================================================
export async function buildCenterPerformanceReport(ctx) {
    const params = [ctx.organizationId];
    let centerWhere = appendCenterSql('dc.id', ctx.centerScope, params);
    let dateJoin = '';
    if (ctx.fromDate) {
        params.push(ctx.fromDate);
        dateJoin += ` AND mc.business_date >= $${params.length}`;
    }
    if (ctx.toDate) {
        params.push(ctx.toDate);
        dateJoin += ` AND mc.business_date <= $${params.length}`;
    }
    const res = await ctx.tenantDb.query(`SELECT dc.id AS center_id, dc.name AS center_name, dc.code AS center_code,
            COUNT(mc.id)::int AS collection_count,
            COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS total_kg,
            COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS total_liters,
            COALESCE(SUM(mc.total_amount), 0) AS total_amount,
            AVG(mc.fat_percentage) AS avg_fat,
            AVG(mc.snf_percentage) AS avg_snf
     FROM dairy_centers dc
     LEFT JOIN milk_collections mc
       ON mc.center_id = dc.id
      AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
      ${dateJoin}
     WHERE dc.organization_id = $1 ${centerWhere}
     GROUP BY dc.id, dc.name, dc.code
     ORDER BY total_amount DESC, dc.name ASC;`, params);
    // Farmer counts per authorized center
    const custParams = [ctx.organizationId];
    const custCenterSql = appendCenterSql('primary_center_id', ctx.centerScope, custParams);
    const custCountRes = await ctx.tenantDb.query(`SELECT primary_center_id,
            COUNT(CASE WHEN UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE' THEN 1 END)::int AS active_farmers,
            COUNT(*)::int AS total_farmers
     FROM customers
     WHERE organization_id = $1 AND COALESCE(is_deleted, FALSE) = FALSE ${custCenterSql}
     GROUP BY primary_center_id;`, custParams);
    const custMap = new Map();
    for (const r of custCountRes.rows) {
        if (r.primary_center_id) {
            custMap.set(String(r.primary_center_id), {
                activeFarmers: Number(r.active_farmers || 0),
                totalFarmers: Number(r.total_farmers || 0),
            });
        }
    }
    const rows = res.rows.map((r) => {
        const fc = custMap.get(String(r.center_id)) || { activeFarmers: 0, totalFarmers: 0 };
        return {
            centerId: r.center_id,
            centerName: r.center_name,
            centerCode: r.center_code || '',
            activeFarmers: fc.activeFarmers,
            totalFarmers: fc.totalFarmers,
            collectionCount: Number(r.collection_count || 0),
            totalLiters: round3(Number(r.total_liters || 0)),
            totalKg: round3(Number(r.total_kg || 0)),
            avgFat: r.avg_fat != null ? round2(Number(r.avg_fat)) : null,
            avgSnf: r.avg_snf != null ? round2(Number(r.avg_snf)) : null,
            totalAmount: round2(Number(r.total_amount || 0)),
        };
    });
    const totalLiters = round3(rows.reduce((s, r) => s + r.totalLiters, 0));
    const totalKg = round3(rows.reduce((s, r) => s + r.totalKg, 0));
    const totalAmount = round2(rows.reduce((s, r) => s + r.totalAmount, 0));
    const totalTx = rows.reduce((s, r) => s + r.collectionCount, 0);
    const doc = {
        documentType: 'CENTER_PERFORMANCE',
        title: tr(ctx.locale, 'rpt_CENTER_PERFORMANCE'),
        referenceNumber: makeRef('CTR', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'colCenter'), value: String(rows.length) },
            { label: tr(ctx.locale, 'colQuantityLiters'), value: `${formatReportNumber(totalLiters, ctx.locale, 3)} ${tr(ctx.locale, 'unitLiters')}` },
            { label: tr(ctx.locale, 'colQuantityKg'), value: `${formatReportNumber(totalKg, ctx.locale, 3)} ${tr(ctx.locale, 'unitKg')}` },
            { label: tr(ctx.locale, 'colAmount'), value: formatReportCurrency(totalAmount, ctx.locale), tone: 'good' },
        ],
        sheets: [
            {
                name: 'Center Performance',
                title: tr(ctx.locale, 'rpt_CENTER_PERFORMANCE'),
                columns: [
                    { key: 'centerCode', header: tr(ctx.locale, 'colFarmerCode'), type: 'string', widthRatio: 0.8 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.5 },
                    { key: 'activeFarmers', header: trStatus(ctx.locale, 'ACTIVE'), type: 'number', widthRatio: 0.8 },
                    { key: 'collectionCount', header: 'Tx', type: 'number', widthRatio: 0.7 },
                    { key: 'totalLiters', header: tr(ctx.locale, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'totalKg', header: tr(ctx.locale, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'avgFat', header: tr(ctx.locale, 'colFat'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'avgSnf', header: tr(ctx.locale, 'colSnf'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'totalAmount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.2 },
                ],
                rows,
                totalsRow: {
                    centerCode: tr(ctx.locale, 'totalsRowLabel'),
                    centerName: `${rows.length} centers`,
                    activeFarmers: rows.reduce((s, r) => s + r.activeFarmers, 0),
                    collectionCount: totalTx,
                    totalLiters,
                    totalKg,
                    avgFat: '',
                    avgSnf: '',
                    totalAmount,
                },
            },
        ],
        notes: [tr(ctx.locale, 'mixedUnitNote')],
    };
    return {
        reportType: 'CENTER_PERFORMANCE',
        summary: { centerCount: rows.length, totalKg, totalLiters, totalAmount, collectionCount: totalTx },
        data: rows,
        document: doc,
    };
}
// ============================================================================
// 4. Farmer-Wise Collection Summary Report
// ============================================================================
export async function buildFarmerCollectionReport(ctx) {
    const params = [ctx.organizationId];
    let whereSql = appendCenterSql('mc.center_id', ctx.centerScope, params);
    if (ctx.fromDate) {
        params.push(ctx.fromDate);
        whereSql += ` AND mc.business_date >= $${params.length}`;
    }
    if (ctx.toDate) {
        params.push(ctx.toDate);
        whereSql += ` AND mc.business_date <= $${params.length}`;
    }
    const res = await ctx.tenantDb.query(`SELECT c.id AS customer_id, c.farmer_code, c.full_name, dc.name AS center_name,
            COUNT(mc.id)::int AS collection_count,
            COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'KG' THEN mc.net_weight ELSE 0 END), 0) AS total_kg,
            COALESCE(SUM(CASE WHEN UPPER(mc.measurement_unit) = 'LITERS' THEN mc.net_weight ELSE 0 END), 0) AS total_liters,
            COALESCE(SUM(CASE WHEN mc.milk_category = 'COW' THEN mc.total_amount ELSE 0 END), 0) AS cow_amount,
            COALESCE(SUM(CASE WHEN mc.milk_category = 'BUFFALO' THEN mc.total_amount ELSE 0 END), 0) AS buffalo_amount,
            AVG(mc.fat_percentage) AS avg_fat,
            AVG(mc.snf_percentage) AS avg_snf,
            COALESCE(SUM(mc.total_amount), 0) AS total_amount
     FROM milk_collections mc
     JOIN customers c ON c.id = mc.customer_id
     JOIN dairy_centers dc ON dc.id = mc.center_id
     WHERE dc.organization_id = $1
       AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
       AND COALESCE(c.is_deleted, FALSE) = FALSE
       ${whereSql}
     GROUP BY c.id, c.farmer_code, c.full_name, dc.name
     ORDER BY total_amount DESC, c.farmer_code ASC
     LIMIT 2000;`, params);
    const rows = res.rows.map((r) => ({
        customerId: r.customer_id,
        farmerCode: r.farmer_code || '—',
        farmerName: r.full_name,
        centerName: r.center_name || 'Main',
        collectionCount: Number(r.collection_count || 0),
        totalLiters: round3(Number(r.total_liters || 0)),
        totalKg: round3(Number(r.total_kg || 0)),
        cowAmount: round2(Number(r.cow_amount || 0)),
        buffaloAmount: round2(Number(r.buffalo_amount || 0)),
        avgFat: r.avg_fat != null ? round2(Number(r.avg_fat)) : null,
        avgSnf: r.avg_snf != null ? round2(Number(r.avg_snf)) : null,
        totalAmount: round2(Number(r.total_amount || 0)),
    }));
    const totalLiters = round3(rows.reduce((s, r) => s + r.totalLiters, 0));
    const totalKg = round3(rows.reduce((s, r) => s + r.totalKg, 0));
    const totalAmount = round2(rows.reduce((s, r) => s + r.totalAmount, 0));
    const doc = {
        documentType: 'FARMER_COLLECTION',
        title: tr(ctx.locale, 'rpt_FARMER_COLLECTION'),
        referenceNumber: makeRef('FRMC', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'farmerLabel'), value: String(rows.length) },
            { label: tr(ctx.locale, 'colQuantityLiters'), value: `${formatReportNumber(totalLiters, ctx.locale, 3)} ${tr(ctx.locale, 'unitLiters')}` },
            { label: tr(ctx.locale, 'colQuantityKg'), value: `${formatReportNumber(totalKg, ctx.locale, 3)} ${tr(ctx.locale, 'unitKg')}` },
            { label: tr(ctx.locale, 'colAmount'), value: formatReportCurrency(totalAmount, ctx.locale), tone: 'good' },
        ],
        sheets: [
            {
                name: 'Farmer Collections',
                title: tr(ctx.locale, 'rpt_FARMER_COLLECTION'),
                columns: [
                    { key: 'farmerCode', header: tr(ctx.locale, 'colFarmerCode'), type: 'string', widthRatio: 0.8 },
                    { key: 'farmerName', header: tr(ctx.locale, 'colFarmerName'), type: 'string', widthRatio: 1.5 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.1 },
                    { key: 'collectionCount', header: 'Tx', type: 'number', widthRatio: 0.6 },
                    { key: 'totalLiters', header: tr(ctx.locale, 'colQuantityLiters'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'totalKg', header: tr(ctx.locale, 'colQuantityKg'), type: 'quantity', decimals: 3, widthRatio: 1.0 },
                    { key: 'avgFat', header: tr(ctx.locale, 'colFat'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'avgSnf', header: tr(ctx.locale, 'colSnf'), type: 'percent', decimals: 2, widthRatio: 0.7 },
                    { key: 'totalAmount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.1 },
                ],
                rows,
                totalsRow: {
                    farmerCode: tr(ctx.locale, 'totalsRowLabel'),
                    farmerName: `${rows.length}`,
                    centerName: '',
                    collectionCount: rows.reduce((s, r) => s + r.collectionCount, 0),
                    totalLiters,
                    totalKg,
                    avgFat: '',
                    avgSnf: '',
                    totalAmount,
                },
            },
        ],
        notes: [tr(ctx.locale, 'mixedUnitNote')],
    };
    return {
        reportType: 'FARMER_COLLECTION',
        summary: { farmerCount: rows.length, totalKg, totalLiters, totalAmount },
        data: rows,
        document: doc,
    };
}
// ============================================================================
// 5. Billing Status & Farmer Payment Obligations Report
// ============================================================================
export async function buildBillingObligationsReport(ctx) {
    const params = [ctx.organizationId];
    let whereSql = appendCenterSql('mb.center_id', ctx.centerScope, params);
    if (ctx.fromDate) {
        params.push(ctx.fromDate);
        whereSql += ` AND bp.start_date >= $${params.length}`;
    }
    if (ctx.toDate) {
        params.push(ctx.toDate);
        whereSql += ` AND bp.end_date <= $${params.length}`;
    }
    const billsRes = await ctx.tenantDb.query(`SELECT mb.id, mb.bill_number, mb.bill_status, mb.payment_status,
            mb.gross_milk_amount, mb.total_debits, mb.advances_debit,
            mb.net_payable_amount,
            COALESCE(mb.amount_paid, mb.settled_payouts_amount, 0) AS paid_amount,
            COALESCE(
              mb.remaining_payable,
              CASE WHEN (mb.net_payable_amount - COALESCE(mb.settled_payouts_amount, 0)) > 0
                   THEN (mb.net_payable_amount - COALESCE(mb.settled_payouts_amount, 0))
                   ELSE 0 END
            ) AS remaining_due,
            c.farmer_code, c.full_name, dc.name AS center_name,
            bp.period_name AS period_name, bp.start_date, bp.end_date
     FROM monthly_bills mb
     JOIN customers c ON c.id = mb.customer_id
     LEFT JOIN dairy_centers dc ON dc.id = mb.center_id
     LEFT JOIN billing_periods bp ON bp.id = mb.billing_period_id
     WHERE mb.organization_id = $1 ${whereSql}
     ORDER BY mb.created_at DESC
     LIMIT 1500;`, params);
    let totalNetPayable = 0;
    let totalPaid = 0;
    let totalRemainingDue = 0;
    let paidCount = 0;
    let partialCount = 0;
    let unpaidCount = 0;
    let cancelledCount = 0;
    const rows = billsRes.rows.map((r) => {
        const bStatus = String(r.bill_status || 'GENERATED').toUpperCase();
        const pStatus = String(r.payment_status || 'UNPAID').toUpperCase();
        const net = Number(r.net_payable_amount || 0);
        const paid = Number(r.paid_amount || 0);
        const due = bStatus === 'CANCELLED' ? 0 : Number(r.remaining_due || 0);
        if (bStatus === 'CANCELLED') {
            cancelledCount++;
        }
        else {
            totalNetPayable += net;
            totalPaid += paid;
            totalRemainingDue += due;
            if (pStatus === 'PAID')
                paidCount++;
            else if (pStatus === 'PARTIALLY_PAID')
                partialCount++;
            else
                unpaidCount++;
        }
        return {
            billId: r.id,
            billNumber: r.bill_number,
            farmerCode: r.farmer_code || '—',
            farmerName: r.full_name,
            centerName: r.center_name || 'Main',
            period: r.period_name || `${toIsoDate(r.start_date)} – ${toIsoDate(r.end_date)}`,
            grossMilk: round2(Number(r.gross_milk_amount || 0)),
            deductions: round2(Number(r.total_debits || 0)),
            netPayable: round2(net),
            paidAmount: round2(paid),
            remainingDue: round2(due),
            billStatus: bStatus,
            billStatusLabel: trStatus(ctx.locale, bStatus),
            paymentStatus: pStatus,
            paymentStatusLabel: trStatus(ctx.locale, pStatus),
        };
    });
    const payParams = [ctx.organizationId];
    const payCenterSql = appendCenterSql('cp.center_id', ctx.centerScope, payParams);
    const payoutsRes = await ctx.tenantDb.query(`SELECT UPPER(cp.status) AS status, COUNT(*)::int AS cnt, COALESCE(SUM(cp.amount), 0) AS total_amt
     FROM customer_payouts cp
     WHERE cp.organization_id = $1 ${payCenterSql}
     GROUP BY UPPER(cp.status);`, payParams);
    const payoutStatusSummary = payoutsRes.rows.map((p) => ({
        status: String(p.status),
        statusLabel: trStatus(ctx.locale, p.status),
        count: Number(p.cnt || 0),
        totalAmount: round2(Number(p.total_amt || 0)),
    }));
    const doc = {
        documentType: 'BILLING_OBLIGATIONS',
        title: tr(ctx.locale, 'rpt_BILLING_OBLIGATIONS'),
        referenceNumber: makeRef('BILL', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'colAmount'), value: formatReportCurrency(totalNetPayable, ctx.locale) },
            { label: tr(ctx.locale, 'colPaidAmount'), value: formatReportCurrency(totalPaid, ctx.locale), tone: 'good' },
            { label: tr(ctx.locale, 'colRemainingDue'), value: formatReportCurrency(totalRemainingDue, ctx.locale), tone: totalRemainingDue > 0 ? 'warn' : 'good' },
            { label: `${trStatus(ctx.locale, 'PAID')} / ${trStatus(ctx.locale, 'UNPAID')}`, value: `${paidCount} / ${unpaidCount + partialCount}` },
        ],
        sheets: [
            {
                name: 'Bills Register',
                title: tr(ctx.locale, 'rpt_BILLING_OBLIGATIONS'),
                columns: [
                    { key: 'billNumber', header: tr(ctx.locale, 'colBillNumber'), type: 'string', widthRatio: 1.1 },
                    { key: 'farmerCode', header: tr(ctx.locale, 'colFarmerCode'), type: 'string', widthRatio: 0.7 },
                    { key: 'farmerName', header: tr(ctx.locale, 'colFarmerName'), type: 'string', widthRatio: 1.3 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.0 },
                    { key: 'period', header: tr(ctx.locale, 'periodLabel'), type: 'string', widthRatio: 1.2 },
                    { key: 'netPayable', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.0 },
                    { key: 'paidAmount', header: tr(ctx.locale, 'colPaidAmount'), type: 'currency', widthRatio: 1.0 },
                    { key: 'remainingDue', header: tr(ctx.locale, 'colRemainingDue'), type: 'currency', widthRatio: 1.0 },
                    { key: 'billStatusLabel', header: tr(ctx.locale, 'colStatus'), type: 'string', widthRatio: 0.9 },
                    { key: 'paymentStatusLabel', header: tr(ctx.locale, 'colPaymentStatus'), type: 'string', widthRatio: 1.0 },
                ],
                rows,
                totalsRow: {
                    billNumber: tr(ctx.locale, 'totalsRowLabel'),
                    farmerCode: `${rows.length}`,
                    farmerName: `${cancelledCount} cancelled excluded`,
                    centerName: '',
                    period: '',
                    netPayable: round2(totalNetPayable),
                    paidAmount: round2(totalPaid),
                    remainingDue: round2(totalRemainingDue),
                    billStatusLabel: '',
                    paymentStatusLabel: '',
                },
            },
            {
                name: 'Payout Queue Summary',
                title: 'Farmer Payout Status Summary',
                columns: [
                    { key: 'statusLabel', header: tr(ctx.locale, 'colStatus'), type: 'string', widthRatio: 1.4 },
                    { key: 'count', header: 'Count', type: 'number', widthRatio: 0.9 },
                    { key: 'totalAmount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.3 },
                ],
                rows: payoutStatusSummary,
            },
        ],
        notes: ['Cancelled bills are excluded from active payment obligations.'],
    };
    return {
        reportType: 'BILLING_OBLIGATIONS',
        summary: {
            totalBills: rows.length,
            paidCount,
            partialCount,
            unpaidCount,
            cancelledCount,
            totalNetPayable: round2(totalNetPayable),
            totalPaid: round2(totalPaid),
            totalRemainingDue: round2(totalRemainingDue),
        },
        payoutStatusSummary,
        data: rows,
        document: doc,
    };
}
// ============================================================================
// 6. Pending Approvals & Operational Queue Report
// ============================================================================
export async function buildPendingApprovalsReport(ctx) {
    const custParams = [ctx.organizationId];
    const custCenterSql = appendCenterSql('c.primary_center_id', ctx.centerScope, custParams);
    const [pendingFarmersRes, pendingAdvancesRes, pendingRateChartsRes] = await Promise.all([
        ctx.tenantDb.query(`SELECT c.id, c.farmer_code, c.full_name, c.normalized_mobile_number, c.registration_status,
              c.created_at, dc.name AS center_name
       FROM customers c
       LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
       WHERE c.organization_id = $1
         AND COALESCE(c.is_deleted, FALSE) = FALSE
         AND UPPER(COALESCE(c.registration_status, c.status, '')) IN ('PENDING', 'PENDING_APPROVAL', 'UNDER_REVIEW')
         ${custCenterSql}
       ORDER BY c.created_at DESC LIMIT 200;`, custParams),
        (async () => {
            const advParams = [ctx.organizationId];
            const advCenterSql = appendCenterSql('ca.center_id', ctx.centerScope, advParams);
            return ctx.tenantDb.query(`SELECT ca.id, ca.advance_date, ca.requested_amount, ca.reason, ca.status,
                c.farmer_code, c.full_name, dc.name AS center_name
         FROM customer_advances ca
         JOIN customers c ON c.id = ca.customer_id
         LEFT JOIN dairy_centers dc ON dc.id = ca.center_id
         WHERE ca.organization_id = $1
           AND UPPER(COALESCE(ca.status, '')) IN ('PENDING_APPROVAL', 'APPROVED')
           ${advCenterSql}
         ORDER BY ca.created_at DESC LIMIT 200;`, advParams);
        })(),
        (async () => {
            const rcParams = [ctx.organizationId];
            let rcCenterSql = '';
            if (!ctx.centerScope.isOrganizationWide) {
                rcCenterSql = `AND (rc.center_id IS NULL OR ${buildSqlInClause('rc.center_id', ctx.centerScope.allowedCenterIds, rcParams)})`;
            }
            else if (ctx.centerScope.effectiveCenterId) {
                rcParams.push(ctx.centerScope.effectiveCenterId);
                rcCenterSql = `AND (rc.center_id IS NULL OR rc.center_id = $${rcParams.length})`;
            }
            return ctx.tenantDb.query(`SELECT rcv.id, rc.name AS chart_name, rc.milk_category, rcv.version_number,
                rcv.status, rcv.effective_from, rcv.created_at, dc.name AS center_name
         FROM rate_chart_versions rcv
         JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
         LEFT JOIN dairy_centers dc ON dc.id = rc.center_id
         WHERE rc.organization_id = $1
           AND (rcv.is_approved = FALSE OR UPPER(COALESCE(rcv.status, '')) IN ('DRAFT', 'SUBMITTED'))
           ${rcCenterSql}
         ORDER BY rcv.created_at DESC LIMIT 100;`, rcParams).catch(() => ({ rows: [] }));
        })(),
    ]);
    const queueRows = [
        ...pendingFarmersRes.rows.map((f) => ({
            category: 'FARMER_REGISTRATION',
            date: toIsoDate(f.created_at),
            reference: f.farmer_code || String(f.id).slice(0, 8),
            subject: `${f.full_name} (${maskPhoneNumber(f.normalized_mobile_number)})`,
            centerName: f.center_name || 'Main',
            amount: null,
            status: trStatus(ctx.locale, f.registration_status || 'PENDING_APPROVAL'),
        })),
        ...pendingAdvancesRes.rows.map((a) => ({
            category: 'ADVANCE_APPROVAL',
            date: toIsoDate(a.advance_date),
            reference: `ADV-${String(a.id).slice(0, 8).toUpperCase()}`,
            subject: `${a.full_name} (${a.farmer_code || '—'}) — ${a.reason || ''}`,
            centerName: a.center_name || 'Main',
            amount: round2(Number(a.requested_amount || 0)),
            status: trStatus(ctx.locale, a.status),
        })),
        ...pendingRateChartsRes.rows.map((rc) => ({
            category: 'RATE_CHART_VERSION',
            date: toIsoDate(rc.effective_from || rc.created_at),
            reference: `v${rc.version_number || 1}`,
            subject: `${rc.chart_name} (${trStatus(ctx.locale, rc.milk_category)})`,
            centerName: rc.center_name || 'Org-Wide',
            amount: null,
            status: trStatus(ctx.locale, rc.status || 'SUBMITTED'),
        })),
    ];
    const doc = {
        documentType: 'PENDING_APPROVALS',
        title: tr(ctx.locale, 'rpt_PENDING_APPROVALS'),
        referenceNumber: makeRef('APRV', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'rpt_REGISTRATION_STATUS'), value: String(pendingFarmersRes.rows.length), tone: pendingFarmersRes.rows.length > 0 ? 'warn' : 'good' },
            { label: tr(ctx.locale, 'rpt_ADVANCES'), value: String(pendingAdvancesRes.rows.length), tone: pendingAdvancesRes.rows.length > 0 ? 'warn' : 'good' },
            { label: tr(ctx.locale, 'rpt_RATE_CHARTS'), value: String(pendingRateChartsRes.rows.length) },
            { label: 'Total Pending', value: String(queueRows.length) },
        ],
        sheets: [
            {
                name: 'Pending Approvals',
                title: tr(ctx.locale, 'rpt_PENDING_APPROVALS'),
                columns: [
                    { key: 'category', header: tr(ctx.locale, 'colType'), type: 'string', widthRatio: 1.2 },
                    { key: 'date', header: tr(ctx.locale, 'colDate'), type: 'date', widthRatio: 0.9 },
                    { key: 'reference', header: tr(ctx.locale, 'colReference'), type: 'string', widthRatio: 1.0 },
                    { key: 'subject', header: tr(ctx.locale, 'colDescription'), type: 'string', widthRatio: 2.0 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.1 },
                    { key: 'amount', header: tr(ctx.locale, 'colAmount'), type: 'currency', widthRatio: 1.0 },
                    { key: 'status', header: tr(ctx.locale, 'colStatus'), type: 'string', widthRatio: 1.1 },
                ],
                rows: queueRows,
            },
        ],
        notes: [tr(ctx.locale, 'privacyNote')],
    };
    return {
        reportType: 'PENDING_APPROVALS',
        summary: {
            pendingFarmers: pendingFarmersRes.rows.length,
            pendingAdvances: pendingAdvancesRes.rows.length,
            pendingRateCharts: pendingRateChartsRes.rows.length,
            totalPending: queueRows.length,
        },
        data: queueRows,
        document: doc,
    };
}
// ============================================================================
// 7. Rate Charts & Version History Report
// ============================================================================
export async function buildRateChartsReport(ctx) {
    const params = [ctx.organizationId];
    let centerWhere = '';
    if (!ctx.centerScope.isOrganizationWide) {
        centerWhere = `AND (rc.center_id IS NULL OR ${buildSqlInClause('rc.center_id', ctx.centerScope.allowedCenterIds, params)})`;
    }
    else if (ctx.centerScope.effectiveCenterId) {
        params.push(ctx.centerScope.effectiveCenterId);
        centerWhere = `AND (rc.center_id IS NULL OR rc.center_id = $${params.length})`;
    }
    const res = await ctx.tenantDb.query(`SELECT rc.id AS chart_id, rc.name, rc.milk_category, rc.pricing_type,
            COALESCE(rcv.axes_mode, rc.axes_mode, 'FAT_SNF') AS axes_mode,
            rc.is_active, rc.center_id, dc.name AS center_name,
            rcv.id AS version_id, rcv.version_number,
            COALESCE(rcv.status, CASE WHEN rcv.is_approved THEN 'PUBLISHED' ELSE 'DRAFT' END) AS version_status,
            rcv.measurement_unit, rcv.base_fat, rcv.base_snf, rcv.base_rate,
            rcv.effective_from, rcv.effective_to, rcv.is_approved, rcv.created_at
     FROM rate_charts rc
     LEFT JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
     LEFT JOIN dairy_centers dc ON dc.id = rc.center_id
     WHERE rc.organization_id = $1 ${centerWhere}
     ORDER BY rc.is_active DESC, rc.name ASC, COALESCE(rcv.version_number, 0) DESC
     LIMIT 500;`, params);
    const rows = res.rows.map((r) => ({
        chartName: r.name,
        category: trStatus(ctx.locale, r.milk_category),
        centerName: r.center_name || 'Organization-Wide',
        version: `v${r.version_number ?? 1}`,
        axesMode: String(r.axes_mode || 'FAT_SNF'),
        unit: String(r.measurement_unit || 'KG'),
        baseRate: r.base_rate != null ? round2(Number(r.base_rate)) : null,
        effectiveFrom: toIsoDate(r.effective_from || r.created_at),
        status: trStatus(ctx.locale, r.version_status || (r.is_active ? 'ACTIVE' : 'DRAFT')),
        rawStatus: String(r.version_status || 'DRAFT'),
        isApproved: Boolean(r.is_approved),
    }));
    const doc = {
        documentType: 'RATE_CHARTS',
        title: tr(ctx.locale, 'rpt_RATE_CHARTS'),
        referenceNumber: makeRef('RATE', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'colRateChart'), value: String(rows.length) },
            { label: trStatus(ctx.locale, 'APPROVED'), value: String(rows.filter((r) => r.isApproved).length), tone: 'good' },
        ],
        sheets: [
            {
                name: 'Rate Charts',
                title: tr(ctx.locale, 'rpt_RATE_CHARTS'),
                columns: [
                    { key: 'chartName', header: tr(ctx.locale, 'colRateChart'), type: 'string', widthRatio: 1.6 },
                    { key: 'category', header: tr(ctx.locale, 'colCategory'), type: 'string', widthRatio: 0.8 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.2 },
                    { key: 'version', header: tr(ctx.locale, 'colVersion'), type: 'string', widthRatio: 0.7 },
                    { key: 'axesMode', header: tr(ctx.locale, 'colType'), type: 'string', widthRatio: 1.0 },
                    { key: 'unit', header: tr(ctx.locale, 'colUnit'), type: 'string', widthRatio: 0.7 },
                    { key: 'baseRate', header: tr(ctx.locale, 'colRate'), type: 'currency', widthRatio: 0.9 },
                    { key: 'effectiveFrom', header: tr(ctx.locale, 'colEffectiveFrom'), type: 'date', widthRatio: 1.0 },
                    { key: 'status', header: tr(ctx.locale, 'colStatus'), type: 'string', widthRatio: 1.0 },
                ],
                rows,
            },
        ],
    };
    return {
        reportType: 'RATE_CHARTS',
        summary: {
            totalVersions: rows.length,
            approvedVersions: rows.filter((r) => r.isApproved).length,
        },
        data: rows,
        document: doc,
    };
}
// ============================================================================
// 8. Farmer Registration & Approval Directory Report (Registration Staff / Admin)
// ============================================================================
export async function buildRegistrationDirectoryReport(ctx) {
    const params = [ctx.organizationId];
    const centerSql = appendCenterSql('c.primary_center_id', ctx.centerScope, params);
    const res = await ctx.tenantDb.query(`SELECT c.id, c.farmer_code, c.full_name, c.normalized_mobile_number,
            c.status, c.registration_status, c.bank_verification_status,
            c.created_at, dc.name AS center_name
     FROM customers c
     LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
     WHERE c.organization_id = $1 AND COALESCE(c.is_deleted, FALSE) = FALSE ${centerSql}
     ORDER BY c.created_at DESC
     LIMIT 2000;`, params);
    let activeCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    const rows = res.rows.map((r) => {
        const reg = String(r.registration_status || r.status || 'ACTIVE').toUpperCase();
        if (reg === 'PENDING' || reg === 'PENDING_APPROVAL')
            pendingCount++;
        else if (reg === 'REJECTED')
            rejectedCount++;
        else
            activeCount++;
        return {
            farmerCode: r.farmer_code || '—',
            farmerName: r.full_name,
            phoneMask: maskPhoneNumber(r.normalized_mobile_number),
            centerName: r.center_name || 'Main',
            registrationStatus: trStatus(ctx.locale, reg),
            accountStatus: trStatus(ctx.locale, r.status || 'ACTIVE'),
            bankStatus: trStatus(ctx.locale, r.bank_verification_status || 'PENDING'),
            createdAt: toIsoDate(r.created_at),
        };
    });
    const doc = {
        documentType: 'REGISTRATION_DIRECTORY',
        title: tr(ctx.locale, 'rpt_REGISTRATION_STATUS'),
        referenceNumber: makeRef('REG', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [
            { label: tr(ctx.locale, 'farmerLabel'), value: String(rows.length) },
            { label: trStatus(ctx.locale, 'ACTIVE'), value: String(activeCount), tone: 'good' },
            { label: trStatus(ctx.locale, 'PENDING_APPROVAL'), value: String(pendingCount), tone: pendingCount > 0 ? 'warn' : 'good' },
            { label: trStatus(ctx.locale, 'REJECTED'), value: String(rejectedCount) },
        ],
        sheets: [
            {
                name: 'Farmer Directory',
                title: tr(ctx.locale, 'rpt_REGISTRATION_STATUS'),
                columns: [
                    { key: 'farmerCode', header: tr(ctx.locale, 'colFarmerCode'), type: 'string', widthRatio: 0.8 },
                    { key: 'farmerName', header: tr(ctx.locale, 'colFarmerName'), type: 'string', widthRatio: 1.5 },
                    { key: 'phoneMask', header: tr(ctx.locale, 'colChannel'), type: 'string', widthRatio: 1.0 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.2 },
                    { key: 'registrationStatus', header: tr(ctx.locale, 'colStatus'), type: 'string', widthRatio: 1.1 },
                    { key: 'bankStatus', header: 'Bank KYC', type: 'string', widthRatio: 1.0 },
                    { key: 'createdAt', header: tr(ctx.locale, 'colDate'), type: 'date', widthRatio: 0.9 },
                ],
                rows,
            },
        ],
        notes: [tr(ctx.locale, 'privacyNote')],
    };
    return {
        reportType: 'REGISTRATION_DIRECTORY',
        summary: { totalFarmers: rows.length, activeCount, pendingCount, rejectedCount },
        data: rows,
        document: doc,
    };
}
// ============================================================================
// 9. Audit History Report (Strict Center Scope + Safe Export Metadata)
// ============================================================================
export async function buildAuditHistoryReport(ctx) {
    const params = [ctx.organizationId];
    let whereSql = '';
    if (!ctx.centerScope.isOrganizationWide) {
        whereSql += ` AND ${buildSqlInClause('al.center_id', ctx.centerScope.allowedCenterIds, params)}`;
    }
    else if (ctx.centerScope.effectiveCenterId) {
        params.push(ctx.centerScope.effectiveCenterId);
        whereSql += ` AND al.center_id = $${params.length}`;
    }
    if (ctx.fromDate) {
        params.push(`${ctx.fromDate}T00:00:00+05:30`);
        whereSql += ` AND al.created_at >= $${params.length}`;
    }
    if (ctx.toDate) {
        params.push(`${ctx.toDate}T23:59:59+05:30`);
        whereSql += ` AND al.created_at <= $${params.length}`;
    }
    const res = await ctx.tenantDb.query(`SELECT al.id, al.action, al.entity_type, al.entity_id, al.center_id, al.created_at,
            u.full_name AS operator_name, u.role AS operator_role,
            dc.name AS center_name
     FROM audit_logs al
     LEFT JOIN users u ON u.id = al.user_id
     LEFT JOIN dairy_centers dc ON dc.id = al.center_id
     WHERE al.organization_id = $1 ${whereSql}
     ORDER BY al.created_at DESC
     LIMIT 1000;`, params);
    const rows = res.rows.map((r) => ({
        date: r.created_at ? new Date(r.created_at).toISOString() : '',
        action: String(r.action || ''),
        entityType: String(r.entity_type || ''),
        entityId: String(r.entity_id || '').slice(0, 12),
        operator: r.operator_name || 'System',
        role: r.operator_role || '—',
        centerName: r.center_name || (r.center_id ? String(r.center_id).slice(0, 8) : 'Organization'),
    }));
    const doc = {
        documentType: 'AUDIT_HISTORY',
        title: tr(ctx.locale, 'rpt_AUDIT_HISTORY'),
        referenceNumber: makeRef('AUD', ctx),
        dairyName: ctx.dairyName,
        centerLabel: ctx.centerLabel,
        periodLabel: ctx.periodLabel,
        generatedAtIso: ctx.generatedAtIso,
        locale: ctx.locale,
        orientation: 'landscape',
        kpis: [{ label: tr(ctx.locale, 'colAction'), value: String(rows.length) }],
        sheets: [
            {
                name: 'Audit History',
                title: tr(ctx.locale, 'rpt_AUDIT_HISTORY'),
                columns: [
                    { key: 'date', header: tr(ctx.locale, 'colDate'), type: 'date', widthRatio: 1.0 },
                    { key: 'action', header: tr(ctx.locale, 'colAction'), type: 'string', widthRatio: 1.5 },
                    { key: 'entityType', header: tr(ctx.locale, 'colType'), type: 'string', widthRatio: 1.2 },
                    { key: 'entityId', header: tr(ctx.locale, 'colReference'), type: 'string', widthRatio: 0.9 },
                    { key: 'operator', header: tr(ctx.locale, 'colOperator'), type: 'string', widthRatio: 1.3 },
                    { key: 'centerName', header: tr(ctx.locale, 'colCenter'), type: 'string', widthRatio: 1.2 },
                ],
                rows,
            },
        ],
        notes: [tr(ctx.locale, 'privacyNote')],
    };
    return {
        reportType: 'AUDIT_HISTORY',
        summary: { count: rows.length },
        data: rows,
        document: doc,
    };
}
//# sourceMappingURL=ReportingService.js.map