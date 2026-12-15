import crypto from 'node:crypto';
import { roundHalfUp, } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, } from '../../shared/errors/app-error.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
function toDateOnly(v) {
    if (!v)
        return '';
    if (v instanceof Date)
        return v.toISOString().slice(0, 10);
    const s = String(v).trim();
    return s.length >= 10 ? s.slice(0, 10) : s;
}
function toIso(v) {
    if (!v)
        return new Date().toISOString();
    if (v instanceof Date)
        return v.toISOString();
    return String(v);
}
function mapSchemeRow(r) {
    return {
        id: r.id,
        organizationId: r.organization_id,
        centerId: r.center_id ?? null,
        centerName: r.center_name ?? null,
        schemeCode: r.scheme_code,
        name: r.name,
        financialYear: r.financial_year,
        startDate: toDateOnly(r.start_date),
        endDate: toDateOnly(r.end_date),
        milkCategoryFilter: (r.milk_category_filter || 'ALL'),
        calculationModel: r.calculation_model,
        fixedAmountPerFarmer: Number(r.fixed_amount_per_farmer || 0),
        ratePerLiter: Number(r.rate_per_liter || 0),
        minAvgFat: r.min_avg_fat != null ? Number(r.min_avg_fat) : null,
        minAvgSnf: r.min_avg_snf != null ? Number(r.min_avg_snf) : null,
        qualityBonusPerLiter: Number(r.quality_bonus_per_liter || 0),
        minCollectionLiters: Number(r.min_collection_liters || 0),
        minActiveDays: Number(r.min_active_days || 0),
        version: Number(r.version || 1),
        status: (r.status || 'DRAFT'),
        eligibleFarmersCount: Number(r.eligible_farmers_count || 0),
        totalEstimatedPayout: Number(r.total_estimated_payout || 0),
        totalPostedAmount: Number(r.total_posted_amount || 0),
        createdBy: r.created_by,
        submittedBy: r.submitted_by ?? null,
        approvedBy: r.approved_by ?? null,
        postedBy: r.posted_by ?? null,
        reversedBy: r.reversed_by ?? null,
        reversalReason: r.reversal_reason ?? null,
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at),
    };
}
function mapAllocationRow(r) {
    return {
        id: r.id,
        schemeId: r.scheme_id,
        customerId: r.customer_id,
        farmerCode: r.farmer_code ?? null,
        customerName: r.customer_name ?? null,
        totalLiters: Number(r.total_liters || 0),
        activeDays: Number(r.active_days || 0),
        avgFat: r.avg_fat != null ? Number(r.avg_fat) : null,
        avgSnf: r.avg_snf != null ? Number(r.avg_snf) : null,
        fixedComponent: Number(r.fixed_component || 0),
        volumeComponent: Number(r.volume_component || 0),
        qualityComponent: Number(r.quality_component || 0),
        calculatedAmount: Number(r.calculated_amount || 0),
        adjustedAmount: Number(r.adjusted_amount || 0),
        finalBonusAmount: Number(r.final_bonus_amount || 0),
        isEligible: Boolean(r.is_eligible),
        ineligibilityReason: r.ineligibility_reason ?? null,
        ledgerTransactionId: r.ledger_transaction_id ?? null,
        payoutStatus: r.payout_status || 'PREVIEW',
    };
}
export class AnnualBonusService {
    async countOtherApprovers(organizationId, actorId) {
        try {
            const cp = tenantDbManager.getControlPlaneDb();
            const res = await cp.query(`SELECT id FROM users
         WHERE organization_id = $1
           AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
           AND UPPER(COALESCE(user_role, role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT', 'CENTER_MANAGER')
           AND id::text <> $2;`, [organizationId, actorId]);
            return res.rows.length;
        }
        catch {
            return 0;
        }
    }
    async listSchemes(organizationId, financialYear) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const params = [organizationId];
        const fyWhere = financialYear ? (params.push(financialYear), `AND s.financial_year = $${params.length}`) : '';
        const res = await db.query(`SELECT s.*, dc.name AS center_name
       FROM annual_bonus_schemes s
       LEFT JOIN dairy_centers dc ON dc.id = s.center_id
       WHERE s.organization_id = $1 ${fyWhere}
       ORDER BY s.created_at DESC;`, params);
        return res.rows.map(mapSchemeRow);
    }
    async getSchemeDetail(organizationId, schemeId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const sRes = await db.query(`SELECT s.*, dc.name AS center_name
       FROM annual_bonus_schemes s
       LEFT JOIN dairy_centers dc ON dc.id = s.center_id
       WHERE s.id = $1 AND s.organization_id = $2 LIMIT 1;`, [schemeId, organizationId]);
        if (sRes.rows.length === 0) {
            throw new NotFoundError('Annual bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
        }
        const allocsRes = await db.query(`SELECT a.*, c.full_name AS customer_name, c.farmer_code
       FROM annual_bonus_allocations a
       JOIN customers c ON c.id = a.customer_id
       WHERE a.scheme_id = $1 AND a.organization_id = $2
       ORDER BY a.is_eligible DESC, a.final_bonus_amount DESC, c.farmer_code ASC;`, [schemeId, organizationId]);
        const auditRes = await db.query(`SELECT l.*, u.full_name AS actor_name
       FROM annual_bonus_audit_logs l
       LEFT JOIN users u ON u.id = l.actor_id
       WHERE l.scheme_id = $1 AND l.organization_id = $2
       ORDER BY l.created_at DESC;`, [schemeId, organizationId]);
        return {
            scheme: mapSchemeRow(sRes.rows[0]),
            allocations: allocsRes.rows.map(mapAllocationRow),
            auditTrail: auditRes.rows,
        };
    }
    async listFarmerBonusStatements(organizationId, customerIdOrGlobal) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await db.query(`SELECT a.*, c.full_name AS customer_name, c.farmer_code,
              s.scheme_code, s.name AS scheme_name, s.financial_year, s.start_date, s.end_date,
              s.calculation_model, s.status AS scheme_status, s.posted_at
       FROM annual_bonus_allocations a
       JOIN customers c ON c.id = a.customer_id
       JOIN annual_bonus_schemes s ON s.id = a.scheme_id
       WHERE a.organization_id = $1
         AND (c.id = $2 OR c.global_customer_id = $2)
         AND s.status IN ('APPROVED', 'POSTED', 'REVERSED')
       ORDER BY s.start_date DESC, a.created_at DESC;`, [organizationId, customerIdOrGlobal]);
        return res.rows.map((r) => ({
            ...mapAllocationRow(r),
            schemeCode: r.scheme_code,
            schemeName: r.scheme_name,
            financialYear: r.financial_year,
            startDate: toDateOnly(r.start_date),
            endDate: toDateOnly(r.end_date),
            calculationModel: r.calculation_model,
            schemeStatus: r.scheme_status,
            postedAt: r.posted_at ? toIso(r.posted_at) : null,
        }));
    }
    async computeAllocationsInTx(tx, organizationId, scheme) {
        const params = [organizationId, toDateOnly(scheme.start_date), toDateOnly(scheme.end_date)];
        let extraWhere = '';
        if (scheme.center_id) {
            params.push(scheme.center_id);
            extraWhere += ` AND mc.center_id = $${params.length}`;
        }
        if (scheme.milk_category_filter && scheme.milk_category_filter !== 'ALL') {
            params.push(scheme.milk_category_filter);
            extraWhere += ` AND mc.milk_category = $${params.length}`;
        }
        const dailyRows = await tx.query(`SELECT c.id AS customer_id,
              c.primary_center_id AS center_id,
              mc.business_date,
              COALESCE(SUM(mc.net_weight), 0) AS day_liters,
              COALESCE(SUM(mc.net_weight * COALESCE(mc.fat_percentage, 0)), 0) AS weighted_fat,
              COALESCE(SUM(mc.net_weight * COALESCE(mc.snf_percentage, 0)), 0) AS weighted_snf
       FROM milk_collections mc
       JOIN customers c ON c.id = mc.customer_id
       JOIN dairy_centers dc ON dc.id = mc.center_id
       WHERE dc.organization_id = $1
         AND mc.business_date >= $2::date
         AND mc.business_date <= $3::date
         AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
         AND c.status = 'ACTIVE'
         AND COALESCE(c.is_deleted, FALSE) = FALSE
         ${extraWhere}
       GROUP BY c.id, c.primary_center_id, mc.business_date;`, params);
        const byCustomer = new Map();
        for (const r of dailyRows.rows) {
            const custId = String(r.customer_id);
            let entry = byCustomer.get(custId);
            if (!entry) {
                entry = {
                    centerId: r.center_id || null,
                    days: new Set(),
                    totalLiters: 0,
                    wFat: 0,
                    wSnf: 0,
                };
                byCustomer.set(custId, entry);
            }
            entry.days.add(toDateOnly(r.business_date));
            entry.totalLiters += Number(r.day_liters || 0);
            entry.wFat += Number(r.weighted_fat || 0);
            entry.wSnf += Number(r.weighted_snf || 0);
        }
        await tx.query(`DELETE FROM annual_bonus_allocations WHERE scheme_id = $1 AND payout_status = 'PREVIEW';`, [
            scheme.id,
        ]);
        const minLiters = Number(scheme.min_collection_liters || 0);
        const minDays = Number(scheme.min_active_days || 0);
        const fixedAmt = Number(scheme.fixed_amount_per_farmer || 0);
        const ratePerL = Number(scheme.rate_per_liter || 0);
        const minFat = scheme.min_avg_fat != null ? Number(scheme.min_avg_fat) : null;
        const minSnf = scheme.min_avg_snf != null ? Number(scheme.min_avg_snf) : null;
        const qualBonusRate = Number(scheme.quality_bonus_per_liter || 0);
        const model = String(scheme.calculation_model);
        let eligibleCount = 0;
        let totalEstimated = 0;
        for (const [customerId, agg] of byCustomer.entries()) {
            const liters = roundHalfUp(agg.totalLiters, 3);
            const activeDays = agg.days.size;
            const avgFat = liters > 0 ? roundHalfUp(agg.wFat / liters, 2) : null;
            const avgSnf = liters > 0 ? roundHalfUp(agg.wSnf / liters, 2) : null;
            let isEligible = true;
            const reasons = [];
            if (liters < minLiters) {
                isEligible = false;
                reasons.push(`Liters ${liters} < min ${minLiters}`);
            }
            if (activeDays < minDays) {
                isEligible = false;
                reasons.push(`Active days ${activeDays} < min ${minDays}`);
            }
            let fixedComp = 0;
            let volumeComp = 0;
            let qualityComp = 0;
            if (isEligible) {
                if (model === 'FIXED_AMOUNT' || model === 'HYBRID') {
                    fixedComp = roundHalfUp(fixedAmt, 2);
                }
                if (model === 'PER_LITER' || model === 'HYBRID') {
                    volumeComp = roundHalfUp(liters * ratePerL, 2);
                }
                if (model === 'QUALITY_BASED' || model === 'HYBRID') {
                    const meetsFat = minFat == null || (avgFat != null && avgFat >= minFat);
                    const meetsSnf = minSnf == null || (avgSnf != null && avgSnf >= minSnf);
                    if (meetsFat && meetsSnf) {
                        qualityComp = roundHalfUp(liters * qualBonusRate, 2);
                    }
                    else if (model === 'QUALITY_BASED') {
                        isEligible = false;
                        reasons.push('Quality benchmark (FAT/SNF) not met');
                    }
                }
            }
            const calculated = isEligible ? roundHalfUp(fixedComp + volumeComp + qualityComp, 2) : 0;
            if (isEligible && calculated > 0) {
                eligibleCount += 1;
                totalEstimated = roundHalfUp(totalEstimated + calculated, 2);
            }
            await tx.query(`INSERT INTO annual_bonus_allocations (
          scheme_id, organization_id, center_id, customer_id,
          total_liters, active_days, avg_fat, avg_snf,
          fixed_component, volume_component, quality_component,
          calculated_amount, adjusted_amount, final_bonus_amount,
          is_eligible, ineligibility_reason, payout_status, idempotency_key
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8,
          $9, $10, $11,
          $12, 0.00, $12,
          $13, $14, 'PREVIEW', $15
        );`, [
                scheme.id,
                organizationId,
                agg.centerId || scheme.center_id || null,
                customerId,
                liters,
                activeDays,
                avgFat,
                avgSnf,
                fixedComp,
                volumeComp,
                qualityComp,
                calculated,
                isEligible && calculated > 0,
                reasons.length > 0 ? reasons.join('; ') : null,
                `BONUS-${scheme.id}-v${scheme.version}-${customerId}`,
            ]);
        }
        await tx.query(`UPDATE annual_bonus_schemes
       SET eligible_farmers_count = $1,
           total_estimated_payout = $2,
           updated_at = NOW()
       WHERE id = $3;`, [eligibleCount, totalEstimated, scheme.id]);
        return { eligibleCount, totalEstimated };
    }
    async createScheme(organizationId, actorId, input) {
        if (input.startDate > input.endDate) {
            throw new BadRequestError('Bonus scheme startDate must be <= endDate.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const schemeId = await db.withTransaction(async (tx) => {
            const schemeCode = `BON-${input.financialYear.replace(/[^0-9A-Za-z]/g, '')}-${crypto
                .randomBytes(2)
                .toString('hex')
                .toUpperCase()}`;
            const ins = await tx.query(`INSERT INTO annual_bonus_schemes (
          organization_id, center_id, scheme_code, name, financial_year,
          start_date, end_date, milk_category_filter, calculation_model,
          fixed_amount_per_farmer, rate_per_liter, min_avg_fat, min_avg_snf,
          quality_bonus_per_liter, min_collection_liters, min_active_days,
          version, status, created_by
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10, $11, $12, $13,
          $14, $15, $16,
          1, 'DRAFT', $17
        ) RETURNING *;`, [
                organizationId,
                input.centerId || null,
                schemeCode,
                input.name.trim(),
                input.financialYear.trim(),
                input.startDate,
                input.endDate,
                input.milkCategoryFilter,
                input.calculationModel,
                roundHalfUp(input.fixedAmountPerFarmer, 2),
                roundHalfUp(input.ratePerLiter, 2),
                input.minAvgFat ?? null,
                input.minAvgSnf ?? null,
                roundHalfUp(input.qualityBonusPerLiter, 2),
                roundHalfUp(input.minCollectionLiters, 2),
                input.minActiveDays,
                actorId,
            ]);
            const created = ins.rows[0];
            await this.computeAllocationsInTx(tx, organizationId, created);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes)
         VALUES ($1, $2, $3, 'SCHEME_CREATED', $4);`, [created.id, organizationId, actorId, `Created ${input.name} (${schemeCode})`]);
            return created.id;
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async recalculatePreview(organizationId, schemeId, actorId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0) {
                throw new NotFoundError('Bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
            }
            const scheme = sRes.rows[0];
            if (!['DRAFT', 'PENDING_APPROVAL'].includes(scheme.status)) {
                throw new BadRequestError(`Cannot recalculate scheme in status ${scheme.status}.`);
            }
            await this.computeAllocationsInTx(tx, organizationId, scheme);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes)
         VALUES ($1, $2, $3, 'PREVIEW_RECALCULATED', 'Recomputed farmer bonus preview from authoritative collections');`, [schemeId, organizationId, actorId]);
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async adjustAllocationAmount(organizationId, schemeId, allocationId, actorId, adjustedAmount, reason) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0) {
                throw new NotFoundError('Bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
            }
            if (!['DRAFT', 'PENDING_APPROVAL'].includes(sRes.rows[0].status)) {
                throw new BadRequestError('Can only manually adjust bonus allocations before approval/posting.');
            }
            const aRes = await tx.query(`SELECT * FROM annual_bonus_allocations WHERE id = $1 AND scheme_id = $2 AND organization_id = $3 LIMIT 1 FOR UPDATE;`, [allocationId, schemeId, organizationId]);
            if (aRes.rows.length === 0) {
                throw new NotFoundError('Allocation row not found.', 'BONUS_ALLOCATION_NOT_FOUND');
            }
            const row = aRes.rows[0];
            const adj = roundHalfUp(Number(adjustedAmount), 2);
            const finalAmt = roundHalfUp(Math.max(0, Number(row.calculated_amount) + adj), 2);
            const isEligible = finalAmt > 0;
            await tx.query(`UPDATE annual_bonus_allocations
         SET adjusted_amount = $1, final_bonus_amount = $2, is_eligible = $3, updated_at = NOW()
         WHERE id = $4;`, [adj, finalAmt, isEligible, allocationId]);
            const totals = await tx.query(`SELECT COUNT(*) FILTER (WHERE is_eligible = TRUE AND final_bonus_amount > 0)::int AS cnt,
                COALESCE(SUM(CASE WHEN is_eligible = TRUE THEN final_bonus_amount ELSE 0 END), 0) AS sum_amt
         FROM annual_bonus_allocations WHERE scheme_id = $1;`, [schemeId]);
            await tx.query(`UPDATE annual_bonus_schemes
         SET eligible_farmers_count = $1, total_estimated_payout = $2, updated_at = NOW()
         WHERE id = $3;`, [Number(totals.rows[0]?.cnt || 0), roundHalfUp(Number(totals.rows[0]?.sum_amt || 0), 2), schemeId]);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes, metadata_json)
         VALUES ($1, $2, $3, 'ALLOCATION_MANUALLY_ADJUSTED', $4, $5::jsonb);`, [
                schemeId,
                organizationId,
                actorId,
                reason || 'Manual review adjustment',
                JSON.stringify({ allocationId, customerId: row.customer_id, adjustedAmount: adj, finalBonusAmount: finalAmt }),
            ]);
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async submitScheme(organizationId, schemeId, actorId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            if (sRes.rows[0].status !== 'DRAFT') {
                throw new BadRequestError(`Only DRAFT schemes can be submitted (current: ${sRes.rows[0].status}).`);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'PENDING_APPROVAL', submitted_by = $1, submitted_at = NOW(), updated_at = NOW()
         WHERE id = $2;`, [actorId, schemeId]);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes)
         VALUES ($1, $2, $3, 'SCHEME_SUBMITTED', 'Submitted for checker review and approval');`, [schemeId, organizationId, actorId]);
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async approveScheme(organizationId, schemeId, actor) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const otherApprovers = await this.countOtherApprovers(organizationId, actor.userId);
        const isOwner = ['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'SUPER_ADMIN'].includes(String(actor.role || '').toUpperCase());
        await db.withTransaction(async (tx) => {
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const s = sRes.rows[0];
            if (!['PENDING_APPROVAL', 'DRAFT'].includes(s.status)) {
                throw new BadRequestError(`Cannot approve scheme in status ${s.status}.`);
            }
            if ((s.submitted_by === actor.userId || s.created_by === actor.userId) && !isOwner && otherApprovers > 0) {
                throw new ForbiddenError('Maker-checker rule: creator/submitter cannot self-approve this bonus scheme when other checkers exist.');
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'APPROVED', approved_by = $1, approved_at = NOW(), updated_at = NOW()
         WHERE id = $2;`, [actor.userId, schemeId]);
            await tx.query(`UPDATE annual_bonus_allocations
         SET payout_status = 'APPROVED', updated_at = NOW()
         WHERE scheme_id = $1 AND is_eligible = TRUE AND final_bonus_amount > 0;`, [schemeId]);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes)
         VALUES ($1, $2, $3, 'SCHEME_APPROVED', 'Checker approved annual bonus calculations');`, [schemeId, organizationId, actor.userId]);
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async postSchemeToLedger(organizationId, schemeId, actorId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const result = await db.withTransaction(async (tx) => {
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const scheme = sRes.rows[0];
            if (scheme.status === 'POSTED') {
                return { isReplay: true, totalPosted: Number(scheme.total_posted_amount || 0), postedCount: 0 };
            }
            if (scheme.status !== 'APPROVED') {
                throw new BadRequestError(`Bonus scheme must be APPROVED before bulk posting (current: ${scheme.status}).`);
            }
            const allocs = await tx.query(`SELECT a.*, c.primary_center_id
         FROM annual_bonus_allocations a
         JOIN customers c ON c.id = a.customer_id
         WHERE a.scheme_id = $1 AND a.organization_id = $2
           AND a.is_eligible = TRUE AND a.final_bonus_amount > 0
         ORDER BY a.customer_id ASC FOR UPDATE;`, [schemeId, organizationId]);
            let fallbackCenterId = scheme.center_id;
            if (!fallbackCenterId) {
                const cRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                fallbackCenterId = cRes.rows[0]?.id || null;
            }
            let postedCount = 0;
            let totalPosted = 0;
            for (const alloc of allocs.rows) {
                if (alloc.payout_status === 'POSTED' && alloc.ledger_transaction_id) {
                    postedCount += 1;
                    totalPosted = roundHalfUp(totalPosted + Number(alloc.final_bonus_amount), 2);
                    continue;
                }
                const amount = roundHalfUp(Number(alloc.final_bonus_amount), 2);
                const centerId = alloc.center_id || alloc.primary_center_id || fallbackCenterId;
                if (!centerId) {
                    throw new BadRequestError(`Unable to resolve center ID for farmer ${alloc.customer_id}.`);
                }
                const existingTxn = await tx.query(`SELECT id FROM ledger_transactions WHERE idempotency_key = $1 LIMIT 1;`, [alloc.idempotency_key]);
                if (existingTxn.rows.length > 0) {
                    await tx.query(`UPDATE annual_bonus_allocations
             SET payout_status = 'POSTED', ledger_transaction_id = $1, updated_at = NOW()
             WHERE id = $2;`, [existingTxn.rows[0].id, alloc.id]);
                    postedCount += 1;
                    totalPosted = roundHalfUp(totalPosted + amount, 2);
                    continue;
                }
                const acctRes = await tx.query(`SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [alloc.customer_id, organizationId]);
                let acctId;
                let nextBal = amount;
                if (acctRes.rows.length === 0) {
                    const insAcct = await tx.query(`INSERT INTO customer_ledger_accounts (
              customer_id, organization_id, currency, current_balance, status, last_transaction_at, updated_at
            ) VALUES ($1, $2, 'INR', $3, 'ACTIVE', NOW(), NOW()) RETURNING id;`, [alloc.customer_id, organizationId, nextBal]);
                    acctId = insAcct.rows[0].id;
                }
                else {
                    acctId = acctRes.rows[0].id;
                    nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) + amount, 2);
                    await tx.query(`UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`, [nextBal, acctId]);
                }
                const txnId = crypto.randomUUID();
                await tx.query(`INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'ANNUAL_BONUS_CREDIT',
            'CREDIT', $5, $6, 'ANNUAL_BONUS', $7,
            $8, $9, $10, NOW()
          );`, [
                    txnId,
                    organizationId,
                    centerId,
                    alloc.customer_id,
                    amount,
                    nextBal,
                    scheme.id,
                    `Annual Bonus Credit: ${scheme.name} (${scheme.financial_year})`,
                    alloc.idempotency_key,
                    actorId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'INCENTIVE_EXPENSE', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`, [txnId, scheme.id, amount, acctId]);
                await tx.query(`UPDATE annual_bonus_allocations
           SET payout_status = 'POSTED', ledger_transaction_id = $1, updated_at = NOW()
           WHERE id = $2;`, [txnId, alloc.id]);
                postedCount += 1;
                totalPosted = roundHalfUp(totalPosted + amount, 2);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'POSTED',
             total_posted_amount = $1,
             posted_by = $2,
             posted_at = NOW(),
             updated_at = NOW()
         WHERE id = $3;`, [totalPosted, actorId, schemeId]);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes, metadata_json)
         VALUES ($1, $2, $3, 'SCHEME_POSTED_TO_LEDGER', $4, $5::jsonb);`, [
                schemeId,
                organizationId,
                actorId,
                `Posted ₹${totalPosted.toFixed(2)} across ${postedCount} farmer ledger accounts`,
                JSON.stringify({ postedCount, totalPosted }),
            ]);
            return { isReplay: false, postedCount, totalPosted };
        });
        if (!result.isReplay) {
            try {
                realtimePublisher.broadcast({
                    eventId: `EVT-BONUS-${schemeId}`,
                    eventType: 'ANNUAL_BONUS_POSTED',
                    schemaVersion: 1,
                    organizationId,
                    entityId: schemeId,
                    aggregateVersion: 1,
                    occurredAt: new Date().toISOString(),
                    publishedAt: new Date().toISOString(),
                    payload: { schemeId, ...result },
                });
            }
            catch { }
        }
        return { ...(await this.getSchemeDetail(organizationId, schemeId)), postResult: result };
    }
    async reverseScheme(organizationId, schemeId, actorId, reason) {
        if (!reason || reason.trim().length < 3) {
            throw new BadRequestError('A reversal reason (minimum 3 characters) is mandatory.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const scheme = sRes.rows[0];
            if (scheme.status !== 'POSTED') {
                throw new ConflictError(`Only POSTED bonus schemes can be reversed (current: ${scheme.status}).`);
            }
            const postedAllocs = await tx.query(`SELECT a.*, c.primary_center_id
         FROM annual_bonus_allocations a
         JOIN customers c ON c.id = a.customer_id
         WHERE a.scheme_id = $1 AND a.organization_id = $2 AND a.payout_status = 'POSTED'
         FOR UPDATE;`, [schemeId, organizationId]);
            for (const alloc of postedAllocs.rows) {
                const amount = roundHalfUp(Number(alloc.final_bonus_amount), 2);
                const centerId = alloc.center_id || alloc.primary_center_id;
                if (!centerId)
                    continue;
                const acctRes = await tx.query(`SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [alloc.customer_id, organizationId]);
                if (acctRes.rows.length === 0)
                    continue;
                const acctId = acctRes.rows[0].id;
                const nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) - amount, 2);
                await tx.query(`UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`, [nextBal, acctId]);
                const revTxnId = crypto.randomUUID();
                await tx.query(`INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, 'ANNUAL_BONUS_REVERSAL_DEBIT',
            'DEBIT', $5, $6, 'ANNUAL_BONUS', $7,
            $8, $9, $10, NOW()
          );`, [
                    revTxnId,
                    organizationId,
                    centerId,
                    alloc.customer_id,
                    amount,
                    nextBal,
                    schemeId,
                    `Reversal of Annual Bonus (${scheme.scheme_code}): ${reason.trim()}`,
                    `REV-${alloc.idempotency_key}`,
                    actorId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                  ($1, $4, 'INCENTIVE_EXPENSE', 'CREDIT', $3);`, [revTxnId, acctId, amount, schemeId]);
                await tx.query(`UPDATE annual_bonus_allocations
           SET payout_status = 'REVERSED', reversal_ledger_transaction_id = $1, updated_at = NOW()
           WHERE id = $2;`, [revTxnId, alloc.id]);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'REVERSED',
             reversed_by = $1,
             reversed_at = NOW(),
             reversal_reason = $2,
             updated_at = NOW()
         WHERE id = $3;`, [actorId, reason.trim(), schemeId]);
            await tx.query(`INSERT INTO annual_bonus_audit_logs (scheme_id, organization_id, actor_id, action, notes)
         VALUES ($1, $2, $3, 'SCHEME_REVERSED', $4);`, [schemeId, organizationId, actorId, `Reversed posted bonus: ${reason.trim()}`]);
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
}
export const annualBonusService = new AnnualBonusService();
//# sourceMappingURL=AnnualBonusService.js.map