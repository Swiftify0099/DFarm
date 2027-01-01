import { getAuthoritativeServerTimeContext } from './DairyTimeService.js';
export function maskCustomerMobile(mobile) {
    const digits = String(mobile || '').replace(/\D/g, '');
    if (digits.length >= 10) {
        const last10 = digits.slice(-10);
        return `+91 ${last10.slice(0, 2)}*** ***${last10.slice(8)}`;
    }
    if (digits.length >= 4) {
        return `***${digits.slice(-4)}`;
    }
    return '******';
}
export function normalizeShiftFilter(raw) {
    const s = String(raw || 'ALL').trim().toUpperCase();
    if (s === 'MORNING' || s === 'EVENING')
        return s;
    return 'ALL';
}
export function normalizeMilkCategoryFilter(raw) {
    const c = String(raw || 'ALL').trim().toUpperCase();
    if (c === 'COW' || c === 'BUFFALO')
        return c;
    return 'ALL';
}
export function buildStatusPredicate(columnExpr, transactionStatus) {
    const norm = String(transactionStatus || 'COMPLETED').trim().toUpperCase();
    if (norm === 'ALL') {
        return {
            clause: `COALESCE(${columnExpr}, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')`,
        };
    }
    if (norm === 'COMPLETED' || norm === 'ACCEPTED' || norm === 'VERIFIED' || norm === 'SETTLED') {
        return {
            clause: `COALESCE(${columnExpr}, 'COMPLETED') IN ('COMPLETED', 'ACCEPTED', 'VERIFIED', 'SETTLED')`,
        };
    }
    return {
        clause: `COALESCE(${columnExpr}, 'COMPLETED') = $STATUS`,
        paramValue: norm,
    };
}
export class CustomerParticipationService {
    async getSummary(tenantDb, options) {
        const { organizationId } = options;
        const serverCtx = await getAuthoritativeServerTimeContext({ organizationId });
        const businessDate = (options.businessDate || '').trim().slice(0, 10) || serverCtx.businessDate;
        const fromDate = (options.fromDate || '').trim().slice(0, 10) || null;
        const toDate = (options.toDate || '').trim().slice(0, 10) || null;
        const shift = normalizeShiftFilter(options.shift);
        const milkCategory = normalizeMilkCategoryFilter(options.milkCategory);
        const centerId = options.centerId && options.centerId !== 'ALL' ? options.centerId.trim() : null;
        const allowedCenterIds = Array.isArray(options.allowedCenterIds)
            ? Array.from(new Set(options.allowedCenterIds.filter(Boolean)))
            : null;
        const includeCustomers = options.includeCustomers !== false;
        // 1. Authoritative active/approved customer denominator (excluding deleted/rejected/suspended/pending)
        const custParams = [organizationId];
        let custCenterClause = '';
        if (centerId) {
            custParams.push(centerId);
            custCenterClause = `AND c.primary_center_id = $${custParams.length}`;
        }
        else if (allowedCenterIds && allowedCenterIds.length > 0) {
            const ph = allowedCenterIds.map((id) => {
                custParams.push(id);
                return `$${custParams.length}`;
            });
            custCenterClause = `AND c.primary_center_id IN (${ph.join(', ')})`;
        }
        const custRes = await tenantDb.query(`SELECT
         c.id AS customer_id,
         c.farmer_code,
         c.full_name,
         c.normalized_mobile_number AS mobile_number,
         COALESCE(ca.village, '') AS village,
         c.primary_center_id AS center_id,
         dc.name AS center_name
       FROM customers c
       LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
       LEFT JOIN customer_addresses ca ON ca.customer_id = c.id
       WHERE c.organization_id = $1
         AND c.is_deleted = FALSE
         AND c.status = 'ACTIVE'
         AND c.registration_status = 'APPROVED'
         ${custCenterClause}
       ORDER BY c.farmer_code ASC;`, custParams);
        const catByCustomer = new Map();
        if (includeCustomers && custRes.rows.length > 0) {
            const custIds = custRes.rows.map((r) => String(r.customer_id));
            const placeholders = custIds.map((_, idx) => `$${idx + 1}`).join(',');
            const catRes = await tenantDb.query(`SELECT customer_id, milk_category
         FROM customer_milk_categories
         WHERE customer_id IN (${placeholders}) AND is_authorized = TRUE;`, custIds);
            for (const r of catRes.rows) {
                const cid = String(r.customer_id);
                const list = catByCustomer.get(cid) || [];
                list.push(String(r.milk_category || '').toUpperCase());
                catByCustomer.set(cid, list);
            }
        }
        // 2. Aggregated collections per customer, category, and shift
        const colParams = [organizationId];
        const colFilters = [];
        if (fromDate && toDate) {
            colParams.push(fromDate);
            colFilters.push(`mc.business_date >= $${colParams.length}::date`);
            colParams.push(toDate);
            colFilters.push(`mc.business_date <= $${colParams.length}::date`);
        }
        else {
            colParams.push(businessDate);
            colFilters.push(`mc.business_date = $${colParams.length}::date`);
        }
        if (centerId) {
            colParams.push(centerId);
            colFilters.push(`mc.center_id = $${colParams.length}`);
        }
        else if (allowedCenterIds && allowedCenterIds.length > 0) {
            const ph = allowedCenterIds.map((id) => {
                colParams.push(id);
                return `$${colParams.length}`;
            });
            colFilters.push(`mc.center_id IN (${ph.join(', ')})`);
        }
        if (shift !== 'ALL') {
            colParams.push(shift);
            colFilters.push(`mc.shift_type = $${colParams.length}`);
        }
        if (milkCategory !== 'ALL') {
            colParams.push(milkCategory);
            colFilters.push(`mc.milk_category = $${colParams.length}`);
        }
        const statusPred = buildStatusPredicate('mc.transaction_status', options.transactionStatus || 'COMPLETED');
        if (statusPred.paramValue) {
            colParams.push(statusPred.paramValue);
            colFilters.push(statusPred.clause.replace('$STATUS', `$${colParams.length}`));
        }
        else {
            colFilters.push(statusPred.clause);
        }
        const colRes = await tenantDb.query(`SELECT
         mc.customer_id,
         mc.milk_category,
         mc.shift_type,
         COUNT(*) AS collection_count,
         COALESCE(SUM(mc.net_weight), 0) AS total_liters,
         COALESCE(SUM(mc.total_amount), 0) AS total_amount,
         MAX(mc.created_at) AS last_collection_at
       FROM milk_collections mc
       JOIN customers c ON c.id = mc.customer_id
       WHERE mc.organization_id = $1
         AND c.organization_id = $1
         AND c.is_deleted = FALSE
         AND c.status = 'ACTIVE'
         AND c.registration_status = 'APPROVED'
         ${colFilters.length > 0 ? `AND ${colFilters.join(' AND ')}` : ''}
       GROUP BY mc.customer_id, mc.milk_category, mc.shift_type;`, colParams);
        const byCustomer = new Map();
        let totalCollectionCount = 0;
        let totalCowLiters = 0;
        let totalBuffaloLiters = 0;
        let totalAmountAll = 0;
        for (const row of colRes.rows) {
            const custId = String(row.customer_id);
            const count = Number(row.collection_count || 0);
            const liters = Number(row.total_liters || 0);
            const amount = Number(row.total_amount || 0);
            const cat = String(row.milk_category || '').toUpperCase();
            const rowShift = String(row.shift_type || '').toUpperCase();
            const lastAt = row.last_collection_at ? new Date(row.last_collection_at).toISOString() : null;
            totalCollectionCount += count;
            totalAmountAll += amount;
            if (cat === 'COW')
                totalCowLiters += liters;
            if (cat === 'BUFFALO')
                totalBuffaloLiters += liters;
            let entry = byCustomer.get(custId);
            if (!entry) {
                entry = {
                    collectionCount: 0,
                    cowLiters: 0,
                    buffaloLiters: 0,
                    totalLiters: 0,
                    totalAmount: 0,
                    shifts: new Set(),
                    lastCollectionAt: null,
                };
                byCustomer.set(custId, entry);
            }
            entry.collectionCount += count;
            entry.totalLiters += liters;
            entry.totalAmount += amount;
            if (cat === 'COW')
                entry.cowLiters += liters;
            if (cat === 'BUFFALO')
                entry.buffaloLiters += liters;
            if (rowShift === 'MORNING' || rowShift === 'EVENING') {
                entry.shifts.add(rowShift);
            }
            if (lastAt && (!entry.lastCollectionAt || lastAt > entry.lastCollectionAt)) {
                entry.lastCollectionAt = lastAt;
            }
        }
        let deliveredCount = 0;
        let cowDeliveringCustomers = 0;
        let buffaloDeliveringCustomers = 0;
        const customers = [];
        for (const c of custRes.rows) {
            const custId = String(c.customer_id);
            const stats = byCustomer.get(custId);
            const delivered = Boolean(stats && stats.collectionCount > 0);
            if (delivered)
                deliveredCount++;
            if (stats && stats.cowLiters > 0)
                cowDeliveringCustomers++;
            if (stats && stats.buffaloLiters > 0)
                buffaloDeliveringCustomers++;
            if (includeCustomers) {
                const rawCats = catByCustomer.get(custId) || ['COW'];
                const permittedCategories = rawCats.filter((cat) => cat === 'COW' || cat === 'BUFFALO');
                customers.push({
                    customerId: custId,
                    farmerCode: String(c.farmer_code || ''),
                    fullName: String(c.full_name || 'Farmer'),
                    maskedMobile: maskCustomerMobile(c.mobile_number),
                    village: String(c.village || ''),
                    centerId: String(c.center_id || ''),
                    centerName: String(c.center_name || 'Main Center'),
                    permittedCategories: permittedCategories.length > 0 ? permittedCategories : ['COW'],
                    delivered,
                    collectionCount: stats?.collectionCount || 0,
                    cowLiters: Number((stats?.cowLiters || 0).toFixed(2)),
                    buffaloLiters: Number((stats?.buffaloLiters || 0).toFixed(2)),
                    totalLiters: Number((stats?.totalLiters || 0).toFixed(2)),
                    totalAmount: Number((stats?.totalAmount || 0).toFixed(2)),
                    shiftsDelivered: stats ? Array.from(stats.shifts) : [],
                    lastCollectionAt: stats?.lastCollectionAt || null,
                });
            }
        }
        const totalApprovedCustomers = custRes.rows.length;
        const notDeliveredCount = Math.max(0, totalApprovedCustomers - deliveredCount);
        return {
            organizationId,
            centerId,
            businessDate,
            shift,
            totalApprovedCustomers,
            deliveredCount,
            notDeliveredCount,
            collectionCount: totalCollectionCount,
            cowDeliveringCustomers,
            buffaloDeliveringCustomers,
            cowLiters: Number(totalCowLiters.toFixed(2)),
            buffaloLiters: Number(totalBuffaloLiters.toFixed(2)),
            totalLiters: Number((totalCowLiters + totalBuffaloLiters).toFixed(2)),
            totalAmount: Number(totalAmountAll.toFixed(2)),
            generatedAt: new Date().toISOString(),
            customers,
        };
    }
}
export const customerParticipationService = new CustomerParticipationService();
//# sourceMappingURL=CustomerParticipationService.js.map