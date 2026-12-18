import crypto from 'node:crypto';
import { buildPdfReportBuffer } from './reporting/ReportPdfGenerator.js';
import { formatReportCurrency, formatReportNumber, normalizeReportLocale, tr, trStatus, } from './reporting/ReportLocalization.js';
import { BonusAllocationStatus, roundHalfUp, } from '@dfarm/shared-types';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, } from '../../shared/errors/app-error.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
import { calculateFarmerBonusAllocation, reproduceCalculationFromSnapshot, } from './BonusCalculationEngine.js';
const BONUS_OWNER_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER']);
const BONUS_APPROVE_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN']);
const BONUS_POST_ROLES = new Set(['PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN', 'ACCOUNTANT']);
const CENTER_SCOPED_BONUS_ROLES = new Set([
    'CENTER_MANAGER',
    'SUPERVISOR',
    'OPERATOR',
    'COLLECTION_AGENT',
    'COLLECTION_OPERATOR',
]);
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
function toNullableIso(v) {
    if (!v)
        return null;
    return toIso(v);
}
function parseJsonColumn(v, fallback) {
    if (v == null)
        return fallback;
    if (typeof v === 'string') {
        try {
            return JSON.parse(v);
        }
        catch {
            return fallback;
        }
    }
    return v;
}
function hashRequestPayload(payload) {
    return crypto.createHash('sha256').update(JSON.stringify(payload ?? {})).digest('hex');
}
function normalizeActor(actorOrId) {
    if (typeof actorOrId === 'string') {
        return { userId: actorOrId };
    }
    return actorOrId;
}
function mapPeriodRow(r) {
    return {
        id: r.id,
        organizationId: r.organization_id,
        periodCode: r.period_code,
        name: r.name,
        periodType: (r.period_type || 'ANNUAL'),
        financialYear: r.financial_year,
        startDate: toDateOnly(r.start_date),
        endDate: toDateOnly(r.end_date),
        status: (r.status || 'OPEN'),
        createdBy: r.created_by,
        closedBy: r.closed_by ?? null,
        closedAt: toNullableIso(r.closed_at),
        closureNotes: r.closure_notes ?? null,
        reopenedBy: r.reopened_by ?? null,
        reopenedAt: toNullableIso(r.reopened_at),
        reopenReason: r.reopen_reason ?? null,
        schemeCount: r.scheme_count != null ? Number(r.scheme_count) : undefined,
        postedExpense: r.posted_expense != null ? Number(r.posted_expense) : undefined,
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at),
    };
}
function mapRuleRow(r) {
    return {
        id: r.id,
        centerId: r.center_id ?? null,
        centerName: r.center_name ?? null,
        milkCategory: (r.milk_category || 'ALL'),
        minCollectionLiters: Number(r.min_collection_liters ?? 0),
        minActiveDays: Number(r.min_active_days ?? 0),
        minCollectionCount: Number(r.min_collection_count ?? 0),
        minAvgFat: r.min_avg_fat != null ? Number(r.min_avg_fat) : null,
        minAvgSnf: r.min_avg_snf != null ? Number(r.min_avg_snf) : null,
        fixedAmount: Number(r.fixed_amount ?? 0),
        ratePerLiter: Number(r.rate_per_liter ?? 0),
        qualityBonusPerLiter: Number(r.quality_bonus_per_liter ?? 0),
        bonusPercentage: Number(r.bonus_percentage ?? 0),
        isActive: r.is_active !== false,
    };
}
function mapSchemeRow(r, rules) {
    return {
        id: r.id,
        organizationId: r.organization_id,
        periodId: r.period_id ?? null,
        periodName: r.period_name ?? null,
        periodStatus: r.period_status ?? null,
        parentSchemeId: r.parent_scheme_id ?? null,
        centerId: r.center_id ?? null,
        centerName: r.center_name ?? null,
        schemeCode: r.scheme_code,
        name: r.name,
        schemeType: (r.scheme_type || 'ANNUAL_BONUS'),
        periodType: (r.period_type || 'ANNUAL'),
        description: r.description ?? null,
        financialYear: r.financial_year,
        startDate: toDateOnly(r.start_date),
        endDate: toDateOnly(r.end_date),
        milkCategoryFilter: (r.milk_category_filter || 'ALL'),
        calculationModel: r.calculation_model,
        ledgerTransactionType: (r.ledger_transaction_type || 'CUSTOMER_INCENTIVE_CREDIT'),
        fixedAmountPerFarmer: Number(r.fixed_amount_per_farmer ?? 0),
        ratePerLiter: Number(r.rate_per_liter ?? 0),
        minAvgFat: r.min_avg_fat != null ? Number(r.min_avg_fat) : null,
        minAvgSnf: r.min_avg_snf != null ? Number(r.min_avg_snf) : null,
        qualityBonusPerLiter: Number(r.quality_bonus_per_liter ?? 0),
        bonusPercentage: Number(r.bonus_percentage ?? 0),
        maxBonusPerFarmer: r.max_bonus_per_farmer != null ? Number(r.max_bonus_per_farmer) : null,
        minCollectionLiters: Number(r.min_collection_liters ?? 0),
        minActiveDays: Number(r.min_active_days ?? 0),
        minCollectionCount: Number(r.min_collection_count ?? 0),
        qualityGateMode: (r.quality_gate_mode || 'COMPONENT_ONLY'),
        missingMeasurementPolicy: (r.missing_measurement_policy || 'REJECT_IF_REQUIRED'),
        roundingMode: r.rounding_mode || 'ROUND_HALF_UP',
        cowRatePerLiter: r.cow_rate_per_liter != null ? Number(r.cow_rate_per_liter) : null,
        buffaloRatePerLiter: r.buffalo_rate_per_liter != null ? Number(r.buffalo_rate_per_liter) : null,
        cowQualityBonusPerLiter: r.cow_quality_bonus_per_liter != null ? Number(r.cow_quality_bonus_per_liter) : null,
        buffaloQualityBonusPerLiter: r.buffalo_quality_bonus_per_liter != null ? Number(r.buffalo_quality_bonus_per_liter) : null,
        cowMinAvgFat: r.cow_min_avg_fat != null ? Number(r.cow_min_avg_fat) : null,
        buffaloMinAvgFat: r.buffalo_min_avg_fat != null ? Number(r.buffalo_min_avg_fat) : null,
        cowMinAvgSnf: r.cow_min_avg_snf != null ? Number(r.cow_min_avg_snf) : null,
        buffaloMinAvgSnf: r.buffalo_min_avg_snf != null ? Number(r.buffalo_min_avg_snf) : null,
        eligibilityRules: rules,
        version: Number(r.version ?? 1),
        calculationRunNo: Number(r.calculation_run_no ?? 0),
        lastCalculatedBy: r.last_calculated_by ?? null,
        lastCalculatedAt: toNullableIso(r.last_calculated_at),
        status: (r.status || 'DRAFT'),
        eligibleFarmersCount: Number(r.eligible_farmers_count ?? 0),
        ineligibleFarmersCount: r.ineligible_farmers_count != null ? Number(r.ineligible_farmers_count) : undefined,
        postedAllocationsCount: Number(r.posted_allocations_count ?? 0),
        failedAllocationsCount: Number(r.failed_allocations_count ?? 0),
        totalEstimatedPayout: Number(r.total_estimated_payout ?? 0),
        totalPostedAmount: Number(r.total_posted_amount ?? 0),
        totalReversedAmount: r.total_reversed_amount != null ? Number(r.total_reversed_amount) : undefined,
        createdBy: r.created_by,
        submittedBy: r.submitted_by ?? null,
        reviewedBy: r.reviewed_by ?? null,
        reviewedAt: toNullableIso(r.reviewed_at),
        reviewNotes: r.review_notes ?? null,
        approvedBy: r.approved_by ?? null,
        approvedAt: toNullableIso(r.approved_at),
        makerCheckerOverrideReason: r.maker_checker_override_reason ?? null,
        rejectedBy: r.rejected_by ?? null,
        rejectedAt: toNullableIso(r.rejected_at),
        rejectionReason: r.rejection_reason ?? null,
        cancelledBy: r.cancelled_by ?? null,
        cancelledAt: toNullableIso(r.cancelled_at),
        cancellationReason: r.cancellation_reason ?? null,
        postedBy: r.posted_by ?? null,
        postedAt: toNullableIso(r.posted_at),
        reversedBy: r.reversed_by ?? null,
        reversedAt: toNullableIso(r.reversed_at),
        reversalReason: r.reversal_reason ?? null,
        snapshotLockedAt: toNullableIso(r.snapshot_locked_at),
        createdAt: toIso(r.created_at),
        updatedAt: toIso(r.updated_at),
    };
}
function mapAllocationRow(r) {
    return {
        id: r.id,
        schemeId: r.scheme_id,
        centerId: r.center_id ?? null,
        centerName: r.center_name_snapshot ?? r.center_name ?? null,
        customerId: r.customer_id,
        farmerCode: r.farmer_code_snapshot ?? r.farmer_code ?? null,
        customerName: r.customer_name_snapshot ?? r.customer_name ?? null,
        calculationRunNo: Number(r.calculation_run_no ?? 1),
        totalLiters: Number(r.total_liters ?? 0),
        cowLiters: Number(r.cow_liters ?? 0),
        buffaloLiters: Number(r.buffalo_liters ?? 0),
        activeDays: Number(r.active_days ?? 0),
        collectionCount: Number(r.collection_count ?? 0),
        eligibleMilkAmount: Number(r.eligible_milk_amount ?? 0),
        avgFat: r.avg_fat != null ? Number(r.avg_fat) : null,
        avgSnf: r.avg_snf != null ? Number(r.avg_snf) : null,
        missingFatCount: Number(r.missing_fat_count ?? 0),
        missingSnfCount: Number(r.missing_snf_count ?? 0),
        invalidMeasurementCount: Number(r.invalid_measurement_count ?? 0),
        missingMeasurementCount: Number(r.missing_fat_count ?? 0) +
            Number(r.missing_snf_count ?? 0) +
            Number(r.invalid_measurement_count ?? 0),
        qualityBasis: r.quality_basis ?? null,
        appliedRatePerLiter: Number(r.applied_rate_per_liter ?? 0),
        appliedPercentage: Number(r.applied_percentage ?? 0),
        appliedFixedAmount: Number(r.applied_fixed_amount ?? 0),
        fixedComponent: Number(r.fixed_component ?? 0),
        volumeComponent: Number(r.volume_component ?? 0),
        qualityComponent: Number(r.quality_component ?? 0),
        percentageComponent: Number(r.percentage_component ?? 0),
        calculatedAmount: Number(r.calculated_amount ?? 0),
        adjustedAmount: Number(r.adjusted_amount ?? 0),
        finalBonusAmount: Number(r.final_bonus_amount ?? 0),
        overrideReason: r.override_reason ?? null,
        adjustedBy: r.adjusted_by ?? null,
        adjustedAt: toNullableIso(r.adjusted_at),
        isEligible: Boolean(r.is_eligible),
        ineligibilityReason: r.ineligibility_reason ?? null,
        ledgerTransactionId: r.ledger_transaction_id ?? null,
        ledgerTransactionType: r.ledger_transaction_type ?? null,
        reversalLedgerTransactionId: r.reversal_ledger_transaction_id ?? null,
        reversalReason: r.reversal_reason ?? null,
        postedAt: toNullableIso(r.posted_at),
        reversedAt: toNullableIso(r.reversed_at),
        postingAttempts: Number(r.posting_attempts ?? 0),
        postingErrorCode: r.posting_error_code ?? null,
        postingErrorMessage: r.posting_error_message ?? null,
        isSnapshotLocked: Boolean(r.is_snapshot_locked),
        calculatedAt: toNullableIso(r.calculated_at ?? r.created_at),
        payoutStatus: (r.payout_status || 'PREVIEW'),
    };
}
function mapSnapshotRow(r) {
    return {
        id: r.id,
        schemeId: r.scheme_id,
        allocationId: r.allocation_id,
        customerId: r.customer_id,
        calculationRunNo: Number(r.calculation_run_no ?? 1),
        snapshotPhase: (r.snapshot_phase || 'PREVIEW'),
        schemeConfigSnapshot: parseJsonColumn(r.scheme_config_snapshot, {}),
        customerSnapshot: parseJsonColumn(r.customer_snapshot, {}),
        collectionsSnapshot: parseJsonColumn(r.collections_snapshot, {}),
        formulaBreakdown: parseJsonColumn(r.formula_breakdown, {}),
        calculatedAmount: Number(r.calculated_amount ?? 0),
        isEligible: Boolean(r.is_eligible),
        exclusionReason: r.exclusion_reason ?? null,
        snapshotHash: r.snapshot_hash,
        calculatedBy: r.calculated_by ?? null,
        createdAt: toIso(r.created_at),
    };
}
function mapApprovalRow(r) {
    return {
        id: r.id,
        schemeId: r.scheme_id,
        fromStatus: r.from_status ?? null,
        toStatus: r.to_status,
        decision: r.decision,
        actorId: r.actor_id,
        actorName: r.actor_name ?? null,
        actorRole: r.actor_role ?? null,
        notes: r.notes ?? null,
        overrideReason: r.override_reason ?? null,
        metadataJson: parseJsonColumn(r.metadata_json, {}),
        createdAt: toIso(r.created_at),
    };
}
function mapPostingFailureRow(r) {
    return {
        id: r.id,
        schemeId: r.scheme_id,
        allocationId: r.allocation_id,
        customerId: r.customer_id,
        customerName: r.customer_name ?? null,
        farmerCode: r.farmer_code ?? null,
        attemptNumber: Number(r.attempt_number ?? 1),
        errorCode: r.error_code,
        errorMessage: r.error_message,
        idempotencyKey: r.idempotency_key ?? null,
        actorId: r.actor_id ?? null,
        resolvedAt: toNullableIso(r.resolved_at),
        resolvedLedgerTransactionId: r.resolved_ledger_transaction_id ?? null,
        createdAt: toIso(r.created_at),
    };
}
export class AnnualBonusService {
    async resolveStaffActorInTx(tx, organizationId, actor) {
        const actorRes = await tx.query(`SELECT id, organization_id, full_name, role, user_role, status
       FROM users WHERE id = $1 LIMIT 1;`, [actor.userId]);
        if (actorRes.rows.length > 0) {
            const row = actorRes.rows[0];
            const effectiveRole = String(row.user_role || row.role || actor.role || '')
                .trim()
                .toUpperCase();
            if (effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'PLATFORM_OPERATOR') {
                throw new ForbiddenError('Platform roles cannot perform dairy bonus approvals or ledger postings.');
            }
            if (String(row.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
                throw new ForbiddenError('Inactive staff user cannot perform bonus actions.');
            }
            if (row.organization_id && row.organization_id !== organizationId) {
                throw new ForbiddenError('Cross-tenant staff actor rejected for bonus operation.');
            }
            return {
                userId: row.id,
                fullName: row.full_name || actor.fullName || 'Dairy Staff',
                effectiveRole: effectiveRole || 'STAFF',
            };
        }
        // Fallback check against control-plane users when tenant user row is synced lazily
        try {
            const cp = tenantDbManager.getControlPlaneDb();
            const cpRes = await cp.query(`SELECT id, organization_id, full_name, role, user_role, status FROM users WHERE id = $1 LIMIT 1;`, [actor.userId]);
            if (cpRes.rows.length > 0) {
                const row = cpRes.rows[0];
                const effectiveRole = String(row.user_role || row.role || actor.role || '')
                    .trim()
                    .toUpperCase();
                if (effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'PLATFORM_OPERATOR') {
                    throw new ForbiddenError('Platform roles cannot perform dairy bonus approvals or ledger postings.');
                }
                if (row.organization_id && row.organization_id !== organizationId) {
                    throw new ForbiddenError('Cross-tenant staff actor rejected for bonus operation.');
                }
                if (String(row.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
                    throw new ForbiddenError('Inactive staff user cannot perform bonus actions.');
                }
                return {
                    userId: row.id,
                    fullName: row.full_name || actor.fullName || 'Dairy Staff',
                    effectiveRole: effectiveRole || 'STAFF',
                };
            }
        }
        catch (err) {
            if (err instanceof ForbiddenError)
                throw err;
        }
        const fallbackRole = String(actor.role || 'STAFF').trim().toUpperCase();
        if (fallbackRole === 'SUPER_ADMIN' || fallbackRole === 'PLATFORM_OPERATOR') {
            throw new ForbiddenError('Platform roles cannot perform dairy bonus approvals or ledger postings.');
        }
        return {
            userId: actor.userId,
            fullName: actor.fullName || 'Dairy Staff',
            effectiveRole: fallbackRole,
        };
    }
    async countOtherApprovers(organizationId, actorId) {
        try {
            const cp = tenantDbManager.getControlPlaneDb();
            const res = await cp.query(`SELECT id FROM users
         WHERE organization_id = $1
           AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
           AND UPPER(COALESCE(user_role, role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
           AND id::text <> $2;`, [organizationId, actorId]);
            return res.rows.length;
        }
        catch {
            return 0;
        }
    }
    async checkOrClaimIdempotency(tx, params) {
        const requestHash = hashRequestPayload(params.requestPayload);
        const key = params.idempotencyKey?.trim();
        if (!key) {
            return { isReplay: false, requestHash };
        }
        const existing = await tx.query(`SELECT * FROM annual_bonus_idempotency_records
       WHERE organization_id = $1 AND operation_type = $2 AND idempotency_key = $3
       LIMIT 1 FOR UPDATE;`, [params.organizationId, params.operationType, key]);
        if (existing.rows.length > 0) {
            const row = existing.rows[0];
            if (row.request_hash !== requestHash) {
                throw new ConflictError(`Idempotency key '${key}' was already used for a different bonus payload.`, 'IDEMPOTENCY_CONFLICT');
            }
            return {
                isReplay: true,
                responseSnapshot: parseJsonColumn(row.response_snapshot, null),
                requestHash,
            };
        }
        return { isReplay: false, requestHash };
    }
    async recordIdempotencyResult(tx, params) {
        const key = params.idempotencyKey?.trim();
        if (!key)
            return;
        await tx.query(`INSERT INTO annual_bonus_idempotency_records (
        organization_id, operation_type, idempotency_key, request_hash,
        scheme_id, allocation_id, status, response_snapshot, created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, 'COMPLETED', $7::jsonb, $8)
      ON CONFLICT (organization_id, operation_type, idempotency_key)
      DO UPDATE SET response_snapshot = EXCLUDED.response_snapshot, status = 'COMPLETED', updated_at = NOW();`, [
            params.organizationId,
            params.operationType,
            key,
            params.requestHash,
            params.schemeId || null,
            params.allocationId || null,
            JSON.stringify(params.responseSnapshot ?? {}),
            params.actorId || null,
        ]);
    }
    async writeAuditAndApprovalInTx(tx, params) {
        await tx.query(`INSERT INTO annual_bonus_audit_logs (
        scheme_id, organization_id, allocation_id, actor_id, actor_name, actor_role, action, notes, metadata_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb);`, [
            params.schemeId,
            params.organizationId,
            params.allocationId || null,
            params.actorId,
            params.actorName,
            params.actorRole,
            params.action,
            params.notes,
            JSON.stringify(params.metadata || {}),
        ]);
        if (params.approvalDecision) {
            await tx.query(`INSERT INTO annual_bonus_approvals (
          organization_id, scheme_id, from_status, to_status, decision,
          actor_id, actor_name, actor_role, notes, override_reason, metadata_json
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb);`, [
                params.organizationId,
                params.schemeId,
                params.approvalDecision.fromStatus,
                params.approvalDecision.toStatus,
                params.approvalDecision.decision,
                params.actorId,
                params.actorName,
                params.actorRole,
                params.notes,
                params.approvalDecision.overrideReason || null,
                JSON.stringify(params.metadata || {}),
            ]);
        }
    }
    async listPeriods(organizationId, financialYear) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const params = [organizationId];
        const fySql = financialYear ? (params.push(financialYear), `AND p.financial_year = $${params.length}`) : '';
        const res = await db.query(`SELECT p.*,
              COALESCE(agg.scheme_count, 0) AS scheme_count,
              COALESCE(agg.posted_expense, 0) AS posted_expense
       FROM annual_bonus_periods p
       LEFT JOIN (
         SELECT period_id,
                COUNT(*)::int AS scheme_count,
                COALESCE(SUM(CASE WHEN status = 'POSTED' THEN total_posted_amount ELSE 0 END), 0) AS posted_expense
         FROM annual_bonus_schemes
         WHERE organization_id = $1
         GROUP BY period_id
       ) agg ON agg.period_id = p.id
       WHERE p.organization_id = $1 ${fySql}
       ORDER BY p.start_date DESC, p.created_at DESC;`, params);
        return res.rows.map(mapPeriodRow);
    }
    async createPeriod(organizationId, actorOrId, input) {
        if (input.startDate > input.endDate) {
            throw new BadRequestError('Bonus period startDate must be <= endDate.');
        }
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        return db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const code = input.periodCode?.trim() ||
                `BPRD-${input.financialYear.replace(/[^0-9A-Za-z]/g, '')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
            const ins = await tx.query(`INSERT INTO annual_bonus_periods (
          organization_id, period_code, name, period_type, financial_year, start_date, end_date, status, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN', $8)
        RETURNING *;`, [
                organizationId,
                code,
                input.name.trim(),
                input.periodType || 'ANNUAL',
                input.financialYear.trim(),
                input.startDate,
                input.endDate,
                resolvedActor.userId,
            ]);
            return mapPeriodRow(ins.rows[0]);
        });
    }
    async closePeriod(organizationId, periodId, actorOrId, input) {
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        return db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_APPROVE_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError('Only dairy admin/owner can close a bonus period.');
            }
            const pRes = await tx.query(`SELECT * FROM annual_bonus_periods WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [periodId, organizationId]);
            if (pRes.rows.length === 0) {
                throw new NotFoundError('Bonus period not found.', 'BONUS_PERIOD_NOT_FOUND');
            }
            const period = pRes.rows[0];
            if (period.status === 'CLOSED') {
                return mapPeriodRow(period);
            }
            const openSchemes = await tx.query(`SELECT id, scheme_code, status FROM annual_bonus_schemes
         WHERE period_id = $1 AND organization_id = $2
           AND status IN ('DRAFT', 'CALCULATED', 'REVIEWED', 'APPROVED');`, [periodId, organizationId]);
            if (openSchemes.rows.length > 0) {
                throw new ConflictError(`Cannot close bonus period while unfinalized schemes remain (${openSchemes.rows.map((r) => `${r.scheme_code}:${r.status}`).join(', ')}).`, 'BONUS_PERIOD_HAS_OPEN_SCHEMES');
            }
            const upd = await tx.query(`UPDATE annual_bonus_periods
         SET status = 'CLOSED', closed_by = $1, closed_at = NOW(), closure_notes = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING *;`, [resolvedActor.userId, input?.closureNotes?.trim() || null, periodId]);
            return mapPeriodRow(upd.rows[0]);
        });
    }
    async reopenPeriod(organizationId, periodId, actorOrId, reason) {
        if (!reason || reason.trim().length < 5) {
            throw new BadRequestError('Reopen reason (minimum 5 characters) is required.');
        }
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        return db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_OWNER_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError('Only Primary Dairy Admin / Dairy Owner can reopen a closed bonus period.');
            }
            const pRes = await tx.query(`SELECT * FROM annual_bonus_periods WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [periodId, organizationId]);
            if (pRes.rows.length === 0) {
                throw new NotFoundError('Bonus period not found.', 'BONUS_PERIOD_NOT_FOUND');
            }
            if (pRes.rows[0].status === 'OPEN') {
                return mapPeriodRow(pRes.rows[0]);
            }
            const upd = await tx.query(`UPDATE annual_bonus_periods
         SET status = 'OPEN', reopened_by = $1, reopened_at = NOW(), reopen_reason = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING *;`, [resolvedActor.userId, reason.trim(), periodId]);
            return mapPeriodRow(upd.rows[0]);
        });
    }
    async listSchemes(organizationId, financialYear) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const params = [organizationId];
        const fyWhere = financialYear ? (params.push(financialYear), `AND s.financial_year = $${params.length}`) : '';
        const res = await db.query(`SELECT s.*, dc.name AS center_name, p.name AS period_name, p.status AS period_status
       FROM annual_bonus_schemes s
       LEFT JOIN dairy_centers dc ON dc.id = s.center_id
       LEFT JOIN annual_bonus_periods p ON p.id = s.period_id
       WHERE s.organization_id = $1 ${fyWhere}
       ORDER BY s.created_at DESC;`, params);
        return res.rows.map((r) => mapSchemeRow(r));
    }
    async getSchemeDetail(organizationId, schemeId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const sRes = await db.query(`SELECT s.*, dc.name AS center_name, p.name AS period_name, p.status AS period_status
       FROM annual_bonus_schemes s
       LEFT JOIN dairy_centers dc ON dc.id = s.center_id
       LEFT JOIN annual_bonus_periods p ON p.id = s.period_id
       WHERE s.id = $1 AND s.organization_id = $2 LIMIT 1;`, [schemeId, organizationId]);
        if (sRes.rows.length === 0) {
            throw new NotFoundError('Annual bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
        }
        const rulesRes = await db.query(`SELECT r.*, dc.name AS center_name
       FROM annual_bonus_eligibility_rules r
       LEFT JOIN dairy_centers dc ON dc.id = r.center_id
       WHERE r.scheme_id = $1 AND r.organization_id = $2
       ORDER BY r.created_at ASC;`, [schemeId, organizationId]);
        const rules = rulesRes.rows.map(mapRuleRow);
        const allocsRes = await db.query(`SELECT a.*, c.full_name AS customer_name, c.farmer_code, dc.name AS center_name
       FROM annual_bonus_allocations a
       JOIN customers c ON c.id = a.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = a.center_id
       WHERE a.scheme_id = $1 AND a.organization_id = $2
       ORDER BY a.is_eligible DESC, a.final_bonus_amount DESC, c.farmer_code ASC;`, [schemeId, organizationId]);
        const snapshotsRes = await db.query(`SELECT *
       FROM annual_bonus_calculation_snapshots
       WHERE scheme_id = $1 AND organization_id = $2
       ORDER BY calculation_run_no DESC, created_at DESC;`, [schemeId, organizationId]);
        const approvalsRes = await db.query(`SELECT *
       FROM annual_bonus_approvals
       WHERE scheme_id = $1 AND organization_id = $2
       ORDER BY created_at DESC;`, [schemeId, organizationId]);
        const failuresRes = await db.query(`SELECT f.*, c.full_name AS customer_name, c.farmer_code
       FROM annual_bonus_posting_failures f
       JOIN customers c ON c.id = f.customer_id
       WHERE f.scheme_id = $1 AND f.organization_id = $2
       ORDER BY f.created_at DESC;`, [schemeId, organizationId]);
        const auditRes = await db.query(`SELECT l.*, COALESCE(l.actor_name, u.full_name) AS actor_name
       FROM annual_bonus_audit_logs l
       LEFT JOIN users u ON u.id = l.actor_id
       WHERE l.scheme_id = $1 AND l.organization_id = $2
       ORDER BY l.created_at DESC;`, [schemeId, organizationId]);
        const allocations = allocsRes.rows.map(mapAllocationRow);
        const scheme = mapSchemeRow(sRes.rows[0], rules);
        scheme.ineligibleFarmersCount = allocations.filter((a) => !a.isEligible).length;
        scheme.totalReversedAmount = roundHalfUp(allocations.filter((a) => a.payoutStatus === 'REVERSED').reduce((sum, a) => sum + a.finalBonusAmount, 0), 2);
        return {
            scheme,
            eligibilityRules: rules,
            allocations,
            snapshots: snapshotsRes.rows.map(mapSnapshotRow),
            approvals: approvalsRes.rows.map(mapApprovalRow),
            postingFailures: failuresRes.rows.map(mapPostingFailureRow),
            auditTrail: auditRes.rows,
        };
    }
    async listFarmerBonusStatements(organizationId, customerIdOrGlobal) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await db.query(`SELECT a.*, c.full_name AS customer_name, c.farmer_code,
              dc.name AS center_name,
              s.scheme_code, s.name AS scheme_name, s.scheme_type, s.period_type,
              s.financial_year, s.start_date, s.end_date,
              s.calculation_model, s.status AS scheme_status, s.posted_at AS scheme_posted_at,
              snap.snapshot_hash, snap.formula_breakdown
       FROM annual_bonus_allocations a
       JOIN customers c ON c.id = a.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = a.center_id
       JOIN annual_bonus_schemes s ON s.id = a.scheme_id
       LEFT JOIN annual_bonus_calculation_snapshots snap
         ON snap.allocation_id = a.id
        AND snap.calculation_run_no = a.calculation_run_no
       WHERE a.organization_id = $1
         AND (c.id = $2 OR c.global_customer_id = $2)
         AND s.status IN ('APPROVED', 'POSTED', 'REVERSED')
       ORDER BY s.start_date DESC, a.created_at DESC;`, [organizationId, customerIdOrGlobal]);
        const seen = new Set();
        const statements = [];
        for (const r of res.rows) {
            if (seen.has(r.id))
                continue;
            seen.add(r.id);
            const base = mapAllocationRow(r);
            const breakdown = parseJsonColumn(r.formula_breakdown, null);
            const parts = [];
            if (base.fixedComponent > 0)
                parts.push(`Fixed ₹${base.fixedComponent.toFixed(2)}`);
            if (base.volumeComponent > 0)
                parts.push(`Volume ₹${base.volumeComponent.toFixed(2)}`);
            if (base.qualityComponent > 0)
                parts.push(`Quality ₹${base.qualityComponent.toFixed(2)}`);
            if (base.percentageComponent > 0)
                parts.push(`Value % ₹${base.percentageComponent.toFixed(2)}`);
            if (base.adjustedAmount !== 0) {
                parts.push(`Adjustment ${base.adjustedAmount > 0 ? '+' : ''}₹${base.adjustedAmount.toFixed(2)}`);
            }
            const formulaSummary = base.isEligible
                ? parts.join(' + ') || `Calculated ₹${base.finalBonusAmount.toFixed(2)}`
                : `Ineligible: ${base.ineligibilityReason || 'Criteria not met'}`;
            const explanationText = base.isEligible
                ? `Credited ₹${base.finalBonusAmount.toFixed(2)} across ${base.totalLiters.toFixed(2)} L (${base.activeDays} active days). ${formulaSummary}.`
                : `Not eligible for ${r.scheme_name}: ${base.ineligibilityReason || 'Eligibility criteria not satisfied'}.`;
            statements.push({
                ...base,
                schemeCode: r.scheme_code,
                schemeName: r.scheme_name,
                schemeType: (r.scheme_type || 'ANNUAL_BONUS'),
                periodType: (r.period_type || 'ANNUAL'),
                financialYear: r.financial_year,
                startDate: toDateOnly(r.start_date),
                endDate: toDateOnly(r.end_date),
                calculationModel: r.calculation_model,
                schemeStatus: r.scheme_status,
                postedAt: base.postedAt ?? toNullableIso(r.scheme_posted_at),
                explanationText,
                formulaSummary,
                snapshotHash: r.snapshot_hash ?? null,
                formulaBreakdown: breakdown,
            });
        }
        return statements;
    }
    async getFarmerBonusStatementById(organizationId, allocationId, customerIdOrGlobal) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await db.query(`SELECT a.*, c.full_name AS customer_name, c.farmer_code,
              c.id AS matched_customer_id, c.global_customer_id AS matched_global_id,
              dc.name AS center_name,
              s.scheme_code, s.name AS scheme_name, s.scheme_type, s.period_type,
              s.financial_year, s.start_date, s.end_date,
              s.calculation_model, s.status AS scheme_status, s.posted_at AS scheme_posted_at,
              snap.snapshot_hash, snap.formula_breakdown
       FROM annual_bonus_allocations a
       JOIN customers c ON c.id = a.customer_id
       LEFT JOIN dairy_centers dc ON dc.id = a.center_id
       JOIN annual_bonus_schemes s ON s.id = a.scheme_id
       LEFT JOIN annual_bonus_calculation_snapshots snap
         ON snap.allocation_id = a.id
        AND snap.calculation_run_no = a.calculation_run_no
       WHERE a.organization_id = $1 AND a.id = $2
       LIMIT 1;`, [organizationId, allocationId]);
        if (res.rows.length === 0) {
            throw new ForbiddenError('Bonus statement is unavailable or not accessible.');
        }
        const r = res.rows[0];
        const belongsToFarmer = r.customer_id === customerIdOrGlobal ||
            r.matched_customer_id === customerIdOrGlobal ||
            (r.matched_global_id && r.matched_global_id === customerIdOrGlobal);
        if (!belongsToFarmer || !['APPROVED', 'POSTED', 'REVERSED'].includes(String(r.scheme_status))) {
            throw new ForbiddenError('Farmers can only inspect their own approved or posted bonus statements.');
        }
        const base = mapAllocationRow(r);
        const breakdown = parseJsonColumn(r.formula_breakdown, null);
        const parts = [];
        if (base.fixedComponent > 0)
            parts.push(`Fixed Rs ${base.fixedComponent.toFixed(2)}`);
        if (base.volumeComponent > 0)
            parts.push(`Volume Rs ${base.volumeComponent.toFixed(2)}`);
        if (base.qualityComponent > 0)
            parts.push(`Quality Rs ${base.qualityComponent.toFixed(2)}`);
        if (base.percentageComponent > 0)
            parts.push(`Value % Rs ${base.percentageComponent.toFixed(2)}`);
        if (base.adjustedAmount !== 0) {
            parts.push(`Adjustment ${base.adjustedAmount > 0 ? '+' : ''}Rs ${base.adjustedAmount.toFixed(2)}`);
        }
        const formulaSummary = base.isEligible
            ? parts.join(' + ') || `Calculated Rs ${base.finalBonusAmount.toFixed(2)}`
            : `Ineligible: ${base.ineligibilityReason || 'Criteria not met'}`;
        const explanationText = base.isEligible
            ? `Credited Rs ${base.finalBonusAmount.toFixed(2)} across ${base.totalLiters.toFixed(2)} L (${base.activeDays} active days). ${formulaSummary}.`
            : `Not eligible for ${r.scheme_name}: ${base.ineligibilityReason || 'Eligibility criteria not satisfied'}.`;
        return {
            ...base,
            schemeCode: r.scheme_code,
            schemeName: r.scheme_name,
            schemeType: (r.scheme_type || 'ANNUAL_BONUS'),
            periodType: (r.period_type || 'ANNUAL'),
            financialYear: r.financial_year,
            startDate: toDateOnly(r.start_date),
            endDate: toDateOnly(r.end_date),
            calculationModel: r.calculation_model,
            schemeStatus: r.scheme_status,
            postedAt: base.postedAt ?? toNullableIso(r.scheme_posted_at),
            explanationText,
            formulaSummary,
            snapshotHash: r.snapshot_hash ?? null,
            formulaBreakdown: breakdown,
        };
    }
    async generateFarmerBonusStatementPdf(organizationId, allocationId, customerIdOrGlobal, localeRaw) {
        const stmt = await this.getFarmerBonusStatementById(organizationId, allocationId, customerIdOrGlobal);
        const locale = normalizeReportLocale(localeRaw);
        const safeCode = (stmt.schemeCode || 'BONUS').replace(/[^A-Za-z0-9_-]/g, '');
        const buffer = await buildPdfReportBuffer({
            documentType: 'ANNUAL_BONUS',
            title: tr(locale, 'doc_ANNUAL_BONUS'),
            subtitle: `${stmt.schemeName} (${stmt.schemeCode})`,
            referenceNumber: `${safeCode}-${allocationId.slice(0, 8).toUpperCase()}`,
            dairyName: 'DFarm Cooperative Dairy',
            centerLabel: stmt.centerName || tr(locale, 'authorizedCenter'),
            periodLabel: `${stmt.financialYear} (${stmt.startDate} – ${stmt.endDate})`,
            generatedAtIso: new Date().toISOString(),
            locale,
            orientation: 'portrait',
            partyInfo: [
                { label: tr(locale, 'farmerLabel'), value: String(stmt.customerName || stmt.customerId) },
                { label: tr(locale, 'farmerCodeLabel'), value: String(stmt.farmerCode || '—') },
                { label: tr(locale, 'authorizedCenter'), value: String(stmt.centerName || '—') },
                { label: tr(locale, 'colStatus'), value: trStatus(locale, stmt.payoutStatus) },
            ],
            kpis: [
                { label: tr(locale, 'colQuantity'), value: `${formatReportNumber(stmt.totalLiters, locale, 3)}` },
                { label: tr(locale, 'colFat'), value: stmt.avgFat != null ? `${stmt.avgFat}%` : '—' },
                { label: tr(locale, 'colSnf'), value: stmt.avgSnf != null ? `${stmt.avgSnf}%` : '—' },
                { label: tr(locale, 'colAmount'), value: formatReportCurrency(stmt.finalBonusAmount, locale), tone: 'good' },
            ],
            sheets: [
                {
                    name: 'Bonus Breakdown',
                    title: tr(locale, 'doc_ANNUAL_BONUS'),
                    columns: [
                        { key: 'component', header: tr(locale, 'colType'), type: 'string', widthRatio: 2.0 },
                        { key: 'basis', header: tr(locale, 'colDescription'), type: 'string', widthRatio: 1.5 },
                        { key: 'amount', header: tr(locale, 'colAmount'), type: 'currency', widthRatio: 1.2 },
                    ],
                    rows: [
                        { component: 'Fixed Incentive Component', basis: `${stmt.activeDays} days`, amount: stmt.fixedComponent },
                        { component: 'Volume Bonus Component', basis: `${stmt.totalLiters.toFixed(3)} (Cow ${stmt.cowLiters.toFixed(2)} / Buff ${stmt.buffaloLiters.toFixed(2)})`, amount: stmt.volumeComponent },
                        { component: 'Quality Incentive Component', basis: `FAT ${stmt.avgFat ?? '—'}% / SNF ${stmt.avgSnf ?? '—'}%`, amount: stmt.qualityComponent },
                        { component: 'Value % Component', basis: `${stmt.collectionCount} tx`, amount: stmt.percentageComponent },
                        { component: 'Manual Adjustment', basis: stmt.overrideReason || '—', amount: stmt.adjustedAmount },
                    ],
                    totalsRow: {
                        component: tr(locale, 'totalsRowLabel'),
                        basis: trStatus(locale, stmt.payoutStatus),
                        amount: stmt.finalBonusAmount,
                    },
                },
            ],
            notes: [
                stmt.explanationText,
                ...(stmt.snapshotHash ? [`Snapshot Hash: ${stmt.snapshotHash}`] : []),
            ],
        });
        return {
            buffer,
            filename: `dfarm-bonus-${safeCode}-${allocationId.slice(0, 8)}.pdf`,
        };
    }
    async assertCenterScopeInTx(tx, actor, effectiveRole, resolvedUserId, targetCenterId) {
        if (!CENTER_SCOPED_BONUS_ROLES.has(effectiveRole))
            return;
        const cAssignRes = await tx.query(`SELECT center_id FROM user_center_assignments WHERE user_id = $1;`, [resolvedUserId]);
        const allowedCenters = new Set([
            ...cAssignRes.rows.map((r) => String(r.center_id)),
            ...(actor.centerIds || []).map(String),
            ...(actor.centerId ? [String(actor.centerId)] : []),
        ]);
        if (!targetCenterId || !allowedCenters.has(targetCenterId)) {
            throw new ForbiddenError('Center-scoped staff cannot create or modify bonus schemes outside their assigned center.');
        }
    }
    async upsertEligibilityRulesInTx(tx, organizationId, schemeId, rules) {
        if (!rules)
            return;
        await tx.query(`DELETE FROM annual_bonus_eligibility_rules WHERE scheme_id = $1 AND organization_id = $2;`, [schemeId, organizationId]);
        for (const rule of rules) {
            if (rule.centerId) {
                const cCheck = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [rule.centerId, organizationId]);
                if (cCheck.rows.length === 0) {
                    throw new BadRequestError(`Eligibility rule centerId ${rule.centerId} does not belong to this dairy.`);
                }
            }
            await tx.query(`INSERT INTO annual_bonus_eligibility_rules (
          organization_id, scheme_id, center_id, milk_category,
          min_collection_liters, min_active_days, min_collection_count,
          min_avg_fat, min_avg_snf, fixed_amount, rate_per_liter,
          quality_bonus_per_liter, bonus_percentage, is_active
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14);`, [
                organizationId,
                schemeId,
                rule.centerId || null,
                rule.milkCategory || 'ALL',
                roundHalfUp(Number(rule.minCollectionLiters || 0), 3),
                Number(rule.minActiveDays || 0),
                Number(rule.minCollectionCount || 0),
                rule.minAvgFat ?? null,
                rule.minAvgSnf ?? null,
                roundHalfUp(Number(rule.fixedAmount || 0), 2),
                roundHalfUp(Number(rule.ratePerLiter || 0), 2),
                roundHalfUp(Number(rule.qualityBonusPerLiter || 0), 2),
                roundHalfUp(Number(rule.bonusPercentage || 0), 2),
                rule.isActive !== false,
            ]);
        }
    }
    async computeAllocationsInTx(tx, organizationId, scheme, actorId) {
        const nextRunNo = Number(scheme.calculation_run_no || 0) + 1;
        const rulesRes = await tx.query(`SELECT * FROM annual_bonus_eligibility_rules
       WHERE scheme_id = $1 AND organization_id = $2 AND is_active = TRUE
       ORDER BY created_at ASC;`, [scheme.id, organizationId]);
        const rules = rulesRes.rows.map((r) => ({
            centerId: r.center_id ?? null,
            milkCategory: (r.milk_category || 'ALL'),
            minCollectionLiters: Number(r.min_collection_liters ?? 0),
            minActiveDays: Number(r.min_active_days ?? 0),
            minCollectionCount: Number(r.min_collection_count ?? 0),
            minAvgFat: r.min_avg_fat != null ? Number(r.min_avg_fat) : null,
            minAvgSnf: r.min_avg_snf != null ? Number(r.min_avg_snf) : null,
            fixedAmount: Number(r.fixed_amount ?? 0),
            ratePerLiter: Number(r.rate_per_liter ?? 0),
            qualityBonusPerLiter: Number(r.quality_bonus_per_liter ?? 0),
            bonusPercentage: Number(r.bonus_percentage ?? 0),
            isActive: true,
        }));
        const schemeConfig = {
            schemeId: scheme.id,
            schemeCode: scheme.scheme_code,
            name: scheme.name,
            schemeType: (scheme.scheme_type || 'ANNUAL_BONUS'),
            periodType: (scheme.period_type || 'ANNUAL'),
            financialYear: scheme.financial_year,
            startDate: toDateOnly(scheme.start_date),
            endDate: toDateOnly(scheme.end_date),
            centerId: scheme.center_id ?? null,
            milkCategoryFilter: (scheme.milk_category_filter || 'ALL'),
            calculationModel: scheme.calculation_model,
            fixedAmountPerFarmer: Number(scheme.fixed_amount_per_farmer ?? 0),
            ratePerLiter: Number(scheme.rate_per_liter ?? 0),
            minAvgFat: scheme.min_avg_fat != null ? Number(scheme.min_avg_fat) : null,
            minAvgSnf: scheme.min_avg_snf != null ? Number(scheme.min_avg_snf) : null,
            qualityBonusPerLiter: Number(scheme.quality_bonus_per_liter ?? 0),
            bonusPercentage: Number(scheme.bonus_percentage ?? 0),
            maxBonusPerFarmer: scheme.max_bonus_per_farmer != null ? Number(scheme.max_bonus_per_farmer) : null,
            minCollectionLiters: Number(scheme.min_collection_liters ?? 0),
            minActiveDays: Number(scheme.min_active_days ?? 0),
            minCollectionCount: Number(scheme.min_collection_count ?? 0),
            qualityGateMode: (scheme.quality_gate_mode || 'COMPONENT_ONLY'),
            missingMeasurementPolicy: (scheme.missing_measurement_policy ||
                'REJECT_IF_REQUIRED'),
            cowRatePerLiter: scheme.cow_rate_per_liter != null ? Number(scheme.cow_rate_per_liter) : null,
            buffaloRatePerLiter: scheme.buffalo_rate_per_liter != null ? Number(scheme.buffalo_rate_per_liter) : null,
            cowQualityBonusPerLiter: scheme.cow_quality_bonus_per_liter != null ? Number(scheme.cow_quality_bonus_per_liter) : null,
            buffaloQualityBonusPerLiter: scheme.buffalo_quality_bonus_per_liter != null ? Number(scheme.buffalo_quality_bonus_per_liter) : null,
            cowMinAvgFat: scheme.cow_min_avg_fat != null ? Number(scheme.cow_min_avg_fat) : null,
            buffaloMinAvgFat: scheme.buffalo_min_avg_fat != null ? Number(scheme.buffalo_min_avg_fat) : null,
            cowMinAvgSnf: scheme.cow_min_avg_snf != null ? Number(scheme.cow_min_avg_snf) : null,
            buffaloMinAvgSnf: scheme.buffalo_min_avg_snf != null ? Number(scheme.buffalo_min_avg_snf) : null,
            eligibilityRules: rules,
        };
        const params = [organizationId, schemeConfig.startDate, schemeConfig.endDate];
        let extraWhere = '';
        if (scheme.center_id) {
            params.push(scheme.center_id);
            extraWhere += ` AND mc.center_id = $${params.length}`;
        }
        if (schemeConfig.milkCategoryFilter !== 'ALL') {
            params.push(schemeConfig.milkCategoryFilter);
            extraWhere += ` AND mc.milk_category = $${params.length}`;
        }
        const collRows = await tx.query(`SELECT mc.id, mc.customer_id, mc.center_id, mc.business_date, mc.milk_category,
              mc.net_weight, mc.fat_percentage, mc.snf_percentage, mc.total_amount,
              mc.rate_chart_version_id, mc.measurement_config_version, mc.transaction_status
       FROM milk_collections mc
       JOIN dairy_centers dc ON dc.id = mc.center_id
       WHERE dc.organization_id = $1
         AND mc.business_date >= $2::date
         AND mc.business_date <= $3::date
         AND COALESCE(mc.transaction_status, 'COMPLETED') NOT IN ('REVERSED', 'CANCELLED')
         ${extraWhere}
       ORDER BY mc.business_date ASC, mc.created_at ASC;`, params);
        const collectionsByCust = new Map();
        for (const r of collRows.rows) {
            const custId = String(r.customer_id);
            const arr = collectionsByCust.get(custId) ?? [];
            arr.push({
                id: r.id,
                centerId: r.center_id,
                businessDate: toDateOnly(r.business_date),
                milkCategory: (r.milk_category || 'COW'),
                netWeight: r.net_weight != null ? Number(r.net_weight) : null,
                fatPercentage: r.fat_percentage != null ? Number(r.fat_percentage) : null,
                snfPercentage: r.snf_percentage != null ? Number(r.snf_percentage) : null,
                totalAmount: r.total_amount != null ? Number(r.total_amount) : null,
                rateChartVersionId: r.rate_chart_version_id ?? null,
                measurementConfigVersion: r.measurement_config_version != null ? Number(r.measurement_config_version) : null,
                transactionStatus: r.transaction_status ?? 'COMPLETED',
            });
            collectionsByCust.set(custId, arr);
        }
        const custIds = Array.from(collectionsByCust.keys());
        const customerMap = new Map();
        if (custIds.length > 0) {
            const custRes = await tx.query(`SELECT c.id, c.farmer_code, c.full_name, c.primary_center_id, dc.name AS center_name,
                c.status, COALESCE(c.is_deleted, FALSE) AS is_deleted
         FROM customers c
         LEFT JOIN dairy_centers dc ON dc.id = c.primary_center_id
         WHERE c.organization_id = $1 AND c.id = ANY($2::uuid[]);`, [organizationId, custIds]);
            for (const c of custRes.rows) {
                customerMap.set(c.id, {
                    customerId: c.id,
                    farmerCode: c.farmer_code ?? null,
                    fullName: c.full_name,
                    centerId: c.primary_center_id ?? null,
                    centerName: c.center_name ?? null,
                    status: c.status || 'ACTIVE',
                    isDeleted: Boolean(c.is_deleted),
                });
            }
        }
        const existingAllocsRes = await tx.query(`SELECT * FROM annual_bonus_allocations WHERE scheme_id = $1 AND organization_id = $2 FOR UPDATE;`, [scheme.id, organizationId]);
        const existingByCustomer = new Map();
        for (const a of existingAllocsRes.rows) {
            if (a.is_snapshot_locked || ['APPROVED', 'POSTED', 'REVERSED'].includes(a.payout_status)) {
                throw new ConflictError('Cannot recalculate locked, approved, posted, or reversed bonus allocations.');
            }
            existingByCustomer.set(a.customer_id, a);
        }
        let eligibleCount = 0;
        let totalEstimated = 0;
        const activeCustomersInRun = new Set();
        for (const customerId of custIds.sort()) {
            const customer = customerMap.get(customerId);
            if (!customer)
                continue;
            if (customer.isDeleted || String(customer.status || '').toUpperCase() !== 'ACTIVE')
                continue;
            activeCustomersInRun.add(customerId);
            const calc = calculateFarmerBonusAllocation({
                schemeConfig,
                customer,
                collections: collectionsByCust.get(customerId) || [],
            });
            const prevAlloc = existingByCustomer.get(customerId);
            const prevAdjustment = prevAlloc ? Number(prevAlloc.adjusted_amount || 0) : 0;
            const finalAmt = calc.isEligible ? roundHalfUp(Math.max(0, calc.calculatedAmount + prevAdjustment), 2) : 0;
            const isEligible = calc.isEligible && finalAmt > 0;
            const payoutStatus = isEligible
                ? BonusAllocationStatus.CALCULATED
                : BonusAllocationStatus.INELIGIBLE;
            if (isEligible) {
                eligibleCount += 1;
                totalEstimated = roundHalfUp(totalEstimated + finalAmt, 2);
            }
            let allocationId;
            if (prevAlloc) {
                const upd = await tx.query(`UPDATE annual_bonus_allocations
           SET center_id = $1,
               calculation_run_no = $2,
               farmer_code_snapshot = $3,
               customer_name_snapshot = $4,
               center_name_snapshot = $5,
               customer_status_snapshot = $6,
               total_liters = $7,
               cow_liters = $8,
               buffalo_liters = $9,
               active_days = $10,
               collection_count = $11,
               eligible_milk_amount = $12,
               avg_fat = $13,
               avg_snf = $14,
               missing_fat_count = $15,
               missing_snf_count = $16,
               invalid_measurement_count = $17,
               quality_basis = $18,
               applied_rate_per_liter = $19,
               applied_percentage = $20,
               applied_fixed_amount = $21,
               fixed_component = $22,
               volume_component = $23,
               quality_component = $24,
               percentage_component = $25,
               calculated_amount = $26,
               final_bonus_amount = $27,
               is_eligible = $28,
               ineligibility_reason = $29,
               payout_status = $30,
               calculated_at = NOW(),
               updated_at = NOW()
           WHERE id = $31
           RETURNING id;`, [
                    calc.centerId,
                    nextRunNo,
                    customer.farmerCode || null,
                    customer.fullName,
                    customer.centerName || null,
                    customer.status,
                    calc.eligibleQuantityLiters,
                    calc.cowLiters,
                    calc.buffaloLiters,
                    calc.eligibleDays,
                    calc.collectionCount,
                    calc.eligibleMilkAmount,
                    calc.avgFat,
                    calc.avgSnf,
                    calc.missingFatCount,
                    calc.missingSnfCount,
                    calc.invalidMeasurementCount,
                    calc.qualityBasis,
                    calc.appliedRatePerLiter,
                    calc.appliedPercentage,
                    calc.appliedFixedAmount,
                    calc.fixedComponent,
                    calc.volumeComponent,
                    calc.qualityComponent,
                    calc.percentageComponent,
                    calc.calculatedAmount,
                    finalAmt,
                    isEligible,
                    calc.exclusionReason,
                    payoutStatus,
                    prevAlloc.id,
                ]);
                allocationId = upd.rows[0].id;
            }
            else {
                const ins = await tx.query(`INSERT INTO annual_bonus_allocations (
            scheme_id, organization_id, center_id, customer_id, calculation_run_no,
            farmer_code_snapshot, customer_name_snapshot, center_name_snapshot, customer_status_snapshot,
            total_liters, cow_liters, buffalo_liters, active_days, collection_count, eligible_milk_amount,
            avg_fat, avg_snf, missing_fat_count, missing_snf_count, invalid_measurement_count, quality_basis,
            applied_rate_per_liter, applied_percentage, applied_fixed_amount,
            fixed_component, volume_component, quality_component, percentage_component,
            calculated_amount, adjusted_amount, final_bonus_amount,
            is_eligible, ineligibility_reason, payout_status, idempotency_key, calculated_at
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, $13, $14, $15,
            $16, $17, $18, $19, $20, $21,
            $22, $23, $24,
            $25, $26, $27, $28,
            $29, 0.00, $29,
            $30, $31, $32, $33, NOW()
          ) RETURNING id;`, [
                    scheme.id,
                    organizationId,
                    calc.centerId,
                    customerId,
                    nextRunNo,
                    customer.farmerCode || null,
                    customer.fullName,
                    customer.centerName || null,
                    customer.status,
                    calc.eligibleQuantityLiters,
                    calc.cowLiters,
                    calc.buffaloLiters,
                    calc.eligibleDays,
                    calc.collectionCount,
                    calc.eligibleMilkAmount,
                    calc.avgFat,
                    calc.avgSnf,
                    calc.missingFatCount,
                    calc.missingSnfCount,
                    calc.invalidMeasurementCount,
                    calc.qualityBasis,
                    calc.appliedRatePerLiter,
                    calc.appliedPercentage,
                    calc.appliedFixedAmount,
                    calc.fixedComponent,
                    calc.volumeComponent,
                    calc.qualityComponent,
                    calc.percentageComponent,
                    calc.calculatedAmount,
                    isEligible,
                    calc.exclusionReason,
                    payoutStatus,
                    `BONUS-${scheme.id}-v${scheme.version}-${customerId}`,
                ]);
                allocationId = ins.rows[0].id;
            }
            await tx.query(`INSERT INTO annual_bonus_calculation_snapshots (
          organization_id, scheme_id, allocation_id, customer_id,
          calculation_run_no, snapshot_phase, scheme_config_snapshot,
          customer_snapshot, collections_snapshot, formula_breakdown,
          calculated_amount, is_eligible, exclusion_reason, snapshot_hash, calculated_by
        ) VALUES (
          $1, $2, $3, $4,
          $5, 'PREVIEW', $6::jsonb,
          $7::jsonb, $8::jsonb, $9::jsonb,
          $10, $11, $12, $13, $14
        );`, [
                organizationId,
                scheme.id,
                allocationId,
                customerId,
                nextRunNo,
                JSON.stringify(schemeConfig),
                JSON.stringify(customer),
                JSON.stringify(calc.collectionsSnapshot),
                JSON.stringify(calc.formulaBreakdown),
                calc.calculatedAmount,
                calc.isEligible,
                calc.exclusionReason,
                calc.snapshotHash,
                actorId,
            ]);
        }
        // Remove stale unlocked allocations for farmers no longer in the filtered collection set
        for (const [custId, prevAlloc] of existingByCustomer.entries()) {
            if (!activeCustomersInRun.has(custId)) {
                const hasSnapshot = await tx.query(`SELECT 1 FROM annual_bonus_calculation_snapshots WHERE allocation_id = $1 LIMIT 1;`, [prevAlloc.id]);
                if (hasSnapshot.rows.length > 0) {
                    await tx.query(`UPDATE annual_bonus_allocations
             SET is_eligible = FALSE, final_bonus_amount = 0.00, calculated_amount = 0.00,
                 adjusted_amount = 0.00, payout_status = 'INELIGIBLE',
                 ineligibility_reason = 'No qualifying collections in updated scope',
                 calculation_run_no = $1, updated_at = NOW()
             WHERE id = $2;`, [nextRunNo, prevAlloc.id]);
                }
                else {
                    await tx.query(`DELETE FROM annual_bonus_allocations WHERE id = $1;`, [prevAlloc.id]);
                }
            }
        }
        await tx.query(`UPDATE annual_bonus_schemes
       SET status = 'CALCULATED',
           calculation_run_no = $1,
           last_calculated_by = $2,
           last_calculated_at = NOW(),
           eligible_farmers_count = $3,
           total_estimated_payout = $4,
           updated_at = NOW()
       WHERE id = $5;`, [nextRunNo, actorId, eligibleCount, totalEstimated, scheme.id]);
        return { eligibleCount, totalEstimated, calculationRunNo: nextRunNo };
    }
    async createScheme(organizationId, actorOrId, input) {
        if (input.startDate > input.endDate) {
            throw new BadRequestError('Bonus scheme startDate must be <= endDate.');
        }
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const outcome = await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            await this.assertCenterScopeInTx(tx, actor, resolvedActor.effectiveRole, resolvedActor.userId, input.centerId ?? null);
            const idem = await this.checkOrClaimIdempotency(tx, {
                organizationId,
                operationType: 'CREATE_SCHEME',
                idempotencyKey: input.idempotencyKey,
                requestPayload: input,
                actorId: resolvedActor.userId,
            });
            if (idem.isReplay && idem.responseSnapshot?.schemeId) {
                return { schemeId: String(idem.responseSnapshot.schemeId), isReplay: true };
            }
            if (input.periodId) {
                const pRes = await tx.query(`SELECT id, status FROM annual_bonus_periods WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [input.periodId, organizationId]);
                if (pRes.rows.length === 0) {
                    throw new NotFoundError('Referenced bonus period not found.');
                }
                if (pRes.rows[0].status === 'CLOSED') {
                    throw new ConflictError('Cannot create a bonus scheme inside a CLOSED bonus period.');
                }
            }
            if (input.centerId) {
                const cRes = await tx.query(`SELECT id FROM dairy_centers WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [input.centerId, organizationId]);
                if (cRes.rows.length === 0) {
                    throw new BadRequestError('Target centerId does not belong to this dairy.');
                }
            }
            const schemeCode = `BON-${input.financialYear.replace(/[^0-9A-Za-z]/g, '')}-${crypto
                .randomBytes(3)
                .toString('hex')
                .toUpperCase()}`;
            const ledgerType = input.ledgerTransactionType ||
                (input.schemeType === 'INCENTIVE' ? 'CUSTOMER_INCENTIVE_CREDIT' : 'ANNUAL_BONUS_CREDIT');
            const qualityGateMode = input.qualityGateMode || (input.calculationModel === 'QUALITY_BASED' ? 'FULL_SCHEME_GATE' : 'COMPONENT_ONLY');
            const ins = await tx.query(`INSERT INTO annual_bonus_schemes (
          organization_id, period_id, center_id, scheme_code, name, scheme_type, period_type, description,
          financial_year, start_date, end_date, milk_category_filter, calculation_model, ledger_transaction_type,
          fixed_amount_per_farmer, rate_per_liter, min_avg_fat, min_avg_snf, quality_bonus_per_liter,
          bonus_percentage, max_bonus_per_farmer, min_collection_liters, min_active_days, min_collection_count,
          quality_gate_mode, missing_measurement_policy,
          cow_rate_per_liter, buffalo_rate_per_liter, cow_quality_bonus_per_liter, buffalo_quality_bonus_per_liter,
          cow_min_avg_fat, buffalo_min_avg_fat, cow_min_avg_snf, buffalo_min_avg_snf,
          version, status, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8,
          $9, $10, $11, $12, $13, $14,
          $15, $16, $17, $18, $19,
          $20, $21, $22, $23, $24,
          $25, $26,
          $27, $28, $29, $30,
          $31, $32, $33, $34,
          1, 'DRAFT', $35
        ) RETURNING *;`, [
                organizationId,
                input.periodId || null,
                input.centerId || null,
                schemeCode,
                input.name.trim(),
                input.schemeType || 'ANNUAL_BONUS',
                input.periodType || 'ANNUAL',
                input.description?.trim() || null,
                input.financialYear.trim(),
                input.startDate,
                input.endDate,
                input.milkCategoryFilter || 'ALL',
                input.calculationModel,
                ledgerType,
                roundHalfUp(Number(input.fixedAmountPerFarmer ?? 0), 2),
                roundHalfUp(Number(input.ratePerLiter ?? 0), 2),
                input.minAvgFat ?? null,
                input.minAvgSnf ?? null,
                roundHalfUp(Number(input.qualityBonusPerLiter ?? 0), 2),
                roundHalfUp(Number(input.bonusPercentage ?? 0), 2),
                input.maxBonusPerFarmer ?? null,
                roundHalfUp(Number(input.minCollectionLiters ?? 0), 2),
                Number(input.minActiveDays ?? 0),
                Number(input.minCollectionCount ?? 0),
                qualityGateMode,
                input.missingMeasurementPolicy || 'REJECT_IF_REQUIRED',
                input.cowRatePerLiter ?? null,
                input.buffaloRatePerLiter ?? null,
                input.cowQualityBonusPerLiter ?? null,
                input.buffaloQualityBonusPerLiter ?? null,
                input.cowMinAvgFat ?? null,
                input.buffaloMinAvgFat ?? null,
                input.cowMinAvgSnf ?? null,
                input.buffaloMinAvgSnf ?? null,
                resolvedActor.userId,
            ]);
            const created = ins.rows[0];
            await this.upsertEligibilityRulesInTx(tx, organizationId, created.id, input.eligibilityRules);
            let calcSummary = null;
            if (input.autoCalculate !== false) {
                calcSummary = await this.computeAllocationsInTx(tx, organizationId, created, resolvedActor.userId);
            }
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId: created.id,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_CREATED',
                notes: `Created ${input.name.trim()} (${schemeCode})`,
                metadata: calcSummary || undefined,
                approvalDecision: calcSummary
                    ? {
                        fromStatus: 'DRAFT',
                        toStatus: 'CALCULATED',
                        decision: 'CALCULATED',
                    }
                    : undefined,
            });
            await this.recordIdempotencyResult(tx, {
                organizationId,
                operationType: 'CREATE_SCHEME',
                idempotencyKey: input.idempotencyKey,
                requestHash: idem.requestHash,
                schemeId: created.id,
                responseSnapshot: { schemeId: created.id },
                actorId: resolvedActor.userId,
            });
            return { schemeId: created.id, isReplay: false };
        });
        return this.getSchemeDetail(organizationId, outcome.schemeId);
    }
    async updateScheme(organizationId, schemeId, actorOrId, input) {
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0) {
                throw new NotFoundError('Bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
            }
            const scheme = sRes.rows[0];
            if (!['DRAFT', 'CALCULATED'].includes(scheme.status)) {
                throw new ConflictError(`Cannot modify bonus scheme in status ${scheme.status}.`);
            }
            const nextStart = input.startDate ?? toDateOnly(scheme.start_date);
            const nextEnd = input.endDate ?? toDateOnly(scheme.end_date);
            if (nextStart > nextEnd) {
                throw new BadRequestError('startDate must be on or before endDate.');
            }
            const upd = await tx.query(`UPDATE annual_bonus_schemes
         SET period_id = COALESCE($1, period_id),
             center_id = COALESCE($2, center_id),
             name = COALESCE($3, name),
             scheme_type = COALESCE($4, scheme_type),
             period_type = COALESCE($5, period_type),
             description = COALESCE($6, description),
             financial_year = COALESCE($7, financial_year),
             start_date = $8,
             end_date = $9,
             milk_category_filter = COALESCE($10, milk_category_filter),
             calculation_model = COALESCE($11, calculation_model),
             ledger_transaction_type = COALESCE($12, ledger_transaction_type),
             fixed_amount_per_farmer = COALESCE($13, fixed_amount_per_farmer),
             rate_per_liter = COALESCE($14, rate_per_liter),
             min_avg_fat = $15,
             min_avg_snf = $16,
             quality_bonus_per_liter = COALESCE($17, quality_bonus_per_liter),
             bonus_percentage = COALESCE($18, bonus_percentage),
             max_bonus_per_farmer = $19,
             min_collection_liters = COALESCE($20, min_collection_liters),
             min_active_days = COALESCE($21, min_active_days),
             min_collection_count = COALESCE($22, min_collection_count),
             quality_gate_mode = COALESCE($23, quality_gate_mode),
             missing_measurement_policy = COALESCE($24, missing_measurement_policy),
             cow_rate_per_liter = $25,
             buffalo_rate_per_liter = $26,
             cow_quality_bonus_per_liter = $27,
             buffalo_quality_bonus_per_liter = $28,
             cow_min_avg_fat = $29,
             buffalo_min_avg_fat = $30,
             cow_min_avg_snf = $31,
             buffalo_min_avg_snf = $32,
             updated_at = NOW()
         WHERE id = $33
         RETURNING *;`, [
                input.periodId !== undefined ? input.periodId : scheme.period_id,
                input.centerId !== undefined ? input.centerId : scheme.center_id,
                input.name?.trim() || null,
                input.schemeType || null,
                input.periodType || null,
                input.description !== undefined ? input.description : scheme.description,
                input.financialYear?.trim() || null,
                nextStart,
                nextEnd,
                input.milkCategoryFilter || null,
                input.calculationModel || null,
                input.ledgerTransactionType || null,
                input.fixedAmountPerFarmer != null ? roundHalfUp(input.fixedAmountPerFarmer, 2) : null,
                input.ratePerLiter != null ? roundHalfUp(input.ratePerLiter, 2) : null,
                input.minAvgFat !== undefined ? input.minAvgFat : scheme.min_avg_fat,
                input.minAvgSnf !== undefined ? input.minAvgSnf : scheme.min_avg_snf,
                input.qualityBonusPerLiter != null ? roundHalfUp(input.qualityBonusPerLiter, 2) : null,
                input.bonusPercentage != null ? roundHalfUp(input.bonusPercentage, 2) : null,
                input.maxBonusPerFarmer !== undefined ? input.maxBonusPerFarmer : scheme.max_bonus_per_farmer,
                input.minCollectionLiters != null ? roundHalfUp(input.minCollectionLiters, 2) : null,
                input.minActiveDays != null ? input.minActiveDays : null,
                input.minCollectionCount != null ? input.minCollectionCount : null,
                input.qualityGateMode || null,
                input.missingMeasurementPolicy || null,
                input.cowRatePerLiter !== undefined ? input.cowRatePerLiter : scheme.cow_rate_per_liter,
                input.buffaloRatePerLiter !== undefined ? input.buffaloRatePerLiter : scheme.buffalo_rate_per_liter,
                input.cowQualityBonusPerLiter !== undefined
                    ? input.cowQualityBonusPerLiter
                    : scheme.cow_quality_bonus_per_liter,
                input.buffaloQualityBonusPerLiter !== undefined
                    ? input.buffaloQualityBonusPerLiter
                    : scheme.buffalo_quality_bonus_per_liter,
                input.cowMinAvgFat !== undefined ? input.cowMinAvgFat : scheme.cow_min_avg_fat,
                input.buffaloMinAvgFat !== undefined ? input.buffaloMinAvgFat : scheme.buffalo_min_avg_fat,
                input.cowMinAvgSnf !== undefined ? input.cowMinAvgSnf : scheme.cow_min_avg_snf,
                input.buffaloMinAvgSnf !== undefined ? input.buffaloMinAvgSnf : scheme.buffalo_min_avg_snf,
                schemeId,
            ]);
            if (input.eligibilityRules !== undefined) {
                await this.upsertEligibilityRulesInTx(tx, organizationId, schemeId, input.eligibilityRules);
            }
            if (input.recalculate !== false) {
                await this.computeAllocationsInTx(tx, organizationId, upd.rows[0], resolvedActor.userId);
            }
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_UPDATED',
                notes: 'Updated bonus scheme parameters',
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async recalculatePreview(organizationId, schemeId, actorOrId, idempotencyKey) {
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const idem = await this.checkOrClaimIdempotency(tx, {
                organizationId,
                operationType: 'CALCULATE',
                idempotencyKey,
                requestPayload: { schemeId },
                schemeId,
                actorId: resolvedActor.userId,
            });
            if (idem.isReplay)
                return;
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0) {
                throw new NotFoundError('Bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
            }
            const scheme = sRes.rows[0];
            if (!['DRAFT', 'CALCULATED', 'REVIEWED'].includes(scheme.status)) {
                throw new BadRequestError(`Cannot recalculate scheme in status ${scheme.status}.`);
            }
            const calcSummary = await this.computeAllocationsInTx(tx, organizationId, scheme, resolvedActor.userId);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'PREVIEW_RECALCULATED',
                notes: `Recomputed farmer bonus allocations (Run #${calcSummary.calculationRunNo})`,
                metadata: calcSummary,
                approvalDecision: {
                    fromStatus: scheme.status,
                    toStatus: 'CALCULATED',
                    decision: 'CALCULATED',
                },
            });
            await this.recordIdempotencyResult(tx, {
                organizationId,
                operationType: 'CALCULATE',
                idempotencyKey,
                requestHash: idem.requestHash,
                schemeId,
                responseSnapshot: calcSummary,
                actorId: resolvedActor.userId,
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async adjustAllocationAmount(organizationId, schemeId, allocationId, actorOrId, adjustedAmount, reason) {
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 5) {
            throw new BadRequestError('Explicit override reason (minimum 5 characters) is mandatory for manual adjustment.');
        }
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0) {
                throw new NotFoundError('Bonus scheme not found.', 'BONUS_SCHEME_NOT_FOUND');
            }
            const scheme = sRes.rows[0];
            if (!['DRAFT', 'CALCULATED', 'REVIEWED'].includes(scheme.status)) {
                throw new ConflictError('Manual adjustments are only permitted before approval or posting.');
            }
            const aRes = await tx.query(`SELECT * FROM annual_bonus_allocations
         WHERE id = $1 AND scheme_id = $2 AND organization_id = $3
         LIMIT 1 FOR UPDATE;`, [allocationId, schemeId, organizationId]);
            if (aRes.rows.length === 0) {
                throw new NotFoundError('Allocation row not found.', 'BONUS_ALLOCATION_NOT_FOUND');
            }
            const row = aRes.rows[0];
            if (row.is_snapshot_locked || ['APPROVED', 'POSTED', 'REVERSED'].includes(row.payout_status)) {
                throw new ConflictError('Locked, approved, posted, or reversed allocations cannot be modified.');
            }
            const adj = roundHalfUp(Number(adjustedAmount), 2);
            const finalAmt = roundHalfUp(Math.max(0, Number(row.calculated_amount) + adj), 2);
            const isEligible = finalAmt > 0;
            const nextPayoutStatus = isEligible ? 'CALCULATED' : 'INELIGIBLE';
            await tx.query(`UPDATE annual_bonus_allocations
         SET adjusted_amount = $1,
             final_bonus_amount = $2,
             is_eligible = $3,
             payout_status = $4,
             override_reason = $5,
             adjusted_by = $6,
             adjusted_at = NOW(),
             updated_at = NOW()
         WHERE id = $7;`, [adj, finalAmt, isEligible, nextPayoutStatus, cleanReason, resolvedActor.userId, allocationId]);
            const totals = await tx.query(`SELECT COALESCE(SUM(CASE WHEN is_eligible = TRUE AND final_bonus_amount > 0 THEN 1 ELSE 0 END), 0)::int AS cnt,
                COALESCE(SUM(CASE WHEN is_eligible = TRUE THEN final_bonus_amount ELSE 0 END), 0) AS sum_amt
         FROM annual_bonus_allocations WHERE scheme_id = $1;`, [schemeId]);
            await tx.query(`UPDATE annual_bonus_schemes
         SET eligible_farmers_count = $1,
             total_estimated_payout = $2,
             status = CASE WHEN status = 'REVIEWED' THEN 'CALCULATED' ELSE status END,
             updated_at = NOW()
         WHERE id = $3;`, [Number(totals.rows[0]?.cnt || 0), roundHalfUp(Number(totals.rows[0]?.sum_amt || 0), 2), schemeId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                allocationId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'ALLOCATION_MANUALLY_ADJUSTED',
                notes: cleanReason,
                metadata: {
                    allocationId,
                    customerId: row.customer_id,
                    previousCalculatedAmount: Number(row.calculated_amount),
                    adjustedAmount: adj,
                    finalBonusAmount: finalAmt,
                },
                approvalDecision: {
                    fromStatus: scheme.status,
                    toStatus: scheme.status,
                    decision: 'OVERRIDE_ADJUSTED',
                    overrideReason: cleanReason,
                },
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async submitScheme(organizationId, schemeId, actorOrId, reviewNotes) {
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const scheme = sRes.rows[0];
            if (!['DRAFT', 'CALCULATED'].includes(scheme.status)) {
                throw new BadRequestError(`Only DRAFT or CALCULATED schemes can be submitted/reviewed (current: ${scheme.status}).`);
            }
            if (scheme.status === 'DRAFT' && Number(scheme.calculation_run_no || 0) === 0) {
                await this.computeAllocationsInTx(tx, organizationId, scheme, resolvedActor.userId);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'REVIEWED',
             submitted_by = COALESCE(submitted_by, $1),
             submitted_at = COALESCE(submitted_at, NOW()),
             reviewed_by = $1,
             reviewed_at = NOW(),
             review_notes = $2,
             updated_at = NOW()
         WHERE id = $3;`, [resolvedActor.userId, reviewNotes?.trim() || null, schemeId]);
            await tx.query(`UPDATE annual_bonus_allocations
         SET payout_status = 'REVIEWED', updated_at = NOW()
         WHERE scheme_id = $1 AND organization_id = $2 AND is_eligible = TRUE AND payout_status IN ('PREVIEW', 'CALCULATED');`, [schemeId, organizationId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_REVIEWED',
                notes: reviewNotes?.trim() || 'Submitted for checker review and approval',
                approvalDecision: {
                    fromStatus: scheme.status,
                    toStatus: 'REVIEWED',
                    decision: 'REVIEWED',
                },
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async approveScheme(organizationId, schemeId, actor, input) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const otherApprovers = await this.countOtherApprovers(organizationId, actor.userId);
        const overrideReason = input?.makerCheckerOverrideReason?.trim() || null;
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_APPROVE_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError(`Role ${resolvedActor.effectiveRole} is not authorized to approve annual bonus schemes.`);
            }
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const s = sRes.rows[0];
            if (['DRAFT', 'CALCULATED'].includes(s.status)) {
                throw new ConflictError(`Bonus scheme must be submitted/reviewed before approval (current: ${s.status}).`, 'BONUS_APPROVAL_REQUIRES_REVIEW');
            }
            if (!['REVIEWED', 'PENDING_APPROVAL'].includes(s.status)) {
                throw new ConflictError(`Cannot approve scheme in status ${s.status}.`);
            }
            const isSelfApproval = s.created_by === resolvedActor.userId ||
                s.submitted_by === resolvedActor.userId ||
                s.reviewed_by === resolvedActor.userId;
            const isOwner = BONUS_OWNER_ROLES.has(resolvedActor.effectiveRole);
            if (isSelfApproval) {
                if (!isOwner || otherApprovers > 0) {
                    throw new ForbiddenError('Maker-checker rule: creator/submitter/reviewer cannot self-approve this bonus scheme when other checkers exist.', 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED');
                }
                if (!overrideReason || overrideReason.length < 5) {
                    throw new BadRequestError('Explicit makerCheckerOverrideReason (minimum 5 characters) is required for solo owner self-approval.', 'MAKER_CHECKER_OVERRIDE_REASON_REQUIRED');
                }
            }
            if (s.status === 'DRAFT' && Number(s.calculation_run_no || 0) === 0) {
                await this.computeAllocationsInTx(tx, organizationId, s, resolvedActor.userId);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'APPROVED',
             approved_by = $1,
             approved_at = NOW(),
             maker_checker_override_reason = $2,
             snapshot_locked_at = NOW(),
             updated_at = NOW()
         WHERE id = $3;`, [resolvedActor.userId, overrideReason, schemeId]);
            await tx.query(`UPDATE annual_bonus_allocations
         SET payout_status = 'APPROVED',
             is_snapshot_locked = TRUE,
             updated_at = NOW()
         WHERE scheme_id = $1 AND organization_id = $2
           AND is_eligible = TRUE AND final_bonus_amount > 0;`, [schemeId, organizationId]);
            await tx.query(`UPDATE annual_bonus_allocations
         SET is_snapshot_locked = TRUE,
             updated_at = NOW()
         WHERE scheme_id = $1 AND organization_id = $2 AND is_eligible = FALSE;`, [schemeId, organizationId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_APPROVED',
                notes: input?.approvalNotes?.trim() || 'Checker approved and locked annual bonus calculations',
                metadata: overrideReason ? { makerCheckerOverrideReason: overrideReason } : undefined,
                approvalDecision: {
                    fromStatus: s.status,
                    toStatus: 'APPROVED',
                    decision: 'APPROVED',
                    overrideReason,
                },
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async rejectScheme(organizationId, schemeId, actor, reason) {
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 3) {
            throw new BadRequestError('Rejection reason (minimum 3 characters) is required.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_APPROVE_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError('Insufficient permissions to reject bonus scheme.');
            }
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const s = sRes.rows[0];
            if (!['DRAFT', 'CALCULATED', 'REVIEWED'].includes(s.status)) {
                throw new ConflictError(`Cannot reject bonus scheme in status ${s.status}.`);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'REJECTED', rejected_by = $1, rejected_at = NOW(), rejection_reason = $2, updated_at = NOW()
         WHERE id = $3;`, [resolvedActor.userId, cleanReason, schemeId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_REJECTED',
                notes: cleanReason,
                approvalDecision: {
                    fromStatus: s.status,
                    toStatus: 'REJECTED',
                    decision: 'REJECTED',
                },
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async cancelScheme(organizationId, schemeId, actor, reason) {
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 3) {
            throw new BadRequestError('Cancellation reason (minimum 3 characters) is required.');
        }
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const s = sRes.rows[0];
            if (!['DRAFT', 'CALCULATED', 'REVIEWED', 'APPROVED', 'REJECTED'].includes(s.status)) {
                throw new ConflictError(`Cannot cancel bonus scheme in status ${s.status}. Use reversal for POSTED schemes.`);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'CANCELLED', cancelled_by = $1, cancelled_at = NOW(), cancellation_reason = $2, updated_at = NOW()
         WHERE id = $3;`, [resolvedActor.userId, cleanReason, schemeId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_CANCELLED',
                notes: cleanReason,
                approvalDecision: {
                    fromStatus: s.status,
                    toStatus: 'CANCELLED',
                    decision: 'CANCELLED',
                },
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async postSchemeToLedger(organizationId, schemeId, actorOrId, options) {
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const result = await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_POST_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError(`Role ${resolvedActor.effectiveRole} is not authorized to post bonus ledger credits.`);
            }
            const idemKey = options?.idempotencyKey?.trim() || null;
            const idem = await this.checkOrClaimIdempotency(tx, {
                organizationId,
                operationType: 'POST_SCHEME',
                idempotencyKey: idemKey,
                requestPayload: { schemeId, retryFailedOnly: Boolean(options?.retryFailedOnly) },
                schemeId,
                actorId: resolvedActor.userId,
            });
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const scheme = sRes.rows[0];
            if (idem.isReplay) {
                return {
                    isReplay: true,
                    totalPosted: Number(scheme.total_posted_amount || 0),
                    postedCount: Number(scheme.posted_allocations_count || 0),
                    failedCount: Number(scheme.failed_allocations_count || 0),
                };
            }
            if (scheme.status === 'POSTED' && !options?.retryFailedOnly) {
                throw new ConflictError('Bonus scheme is already POSTED to farmer ledgers.', 'BONUS_ALREADY_POSTED');
            }
            if (scheme.status !== 'APPROVED' && !(scheme.status === 'POSTED' && options?.retryFailedOnly)) {
                throw new BadRequestError(`Bonus scheme must be APPROVED before bulk posting (current: ${scheme.status}).`);
            }
            const statusFilter = options?.retryFailedOnly ? `AND a.payout_status = 'FAILED'` : '';
            const allocs = await tx.query(`SELECT a.*, c.primary_center_id, c.status AS customer_status, COALESCE(c.is_deleted, FALSE) AS customer_deleted
         FROM annual_bonus_allocations a
         JOIN customers c ON c.id = a.customer_id
         WHERE a.scheme_id = $1 AND a.organization_id = $2
           AND a.is_eligible = TRUE AND a.final_bonus_amount > 0
           ${statusFilter}
         ORDER BY a.customer_id ASC FOR UPDATE;`, [schemeId, organizationId]);
            let fallbackCenterId = scheme.center_id;
            if (!fallbackCenterId) {
                const cRes = await tx.query(`SELECT id FROM dairy_centers WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;`, [organizationId]);
                fallbackCenterId = cRes.rows[0]?.id || null;
            }
            const txnType = scheme.ledger_transaction_type === 'CUSTOMER_INCENTIVE_CREDIT'
                ? 'CUSTOMER_INCENTIVE_CREDIT'
                : 'ANNUAL_BONUS_CREDIT';
            const refEntity = txnType === 'CUSTOMER_INCENTIVE_CREDIT' ? 'CUSTOMER_INCENTIVE' : 'ANNUAL_BONUS';
            let postedCount = 0;
            let failedCount = 0;
            let totalPosted = 0;
            for (const alloc of allocs.rows) {
                if (alloc.payout_status === 'POSTED' && alloc.ledger_transaction_id) {
                    postedCount += 1;
                    totalPosted = roundHalfUp(totalPosted + Number(alloc.final_bonus_amount), 2);
                    continue;
                }
                const amount = roundHalfUp(Number(alloc.final_bonus_amount), 2);
                const centerId = alloc.center_id || alloc.primary_center_id || fallbackCenterId;
                const attempts = Number(alloc.posting_attempts || 0) + 1;
                if (!centerId || alloc.customer_deleted || String(alloc.customer_status || 'ACTIVE').toUpperCase() !== 'ACTIVE') {
                    const errCode = !centerId ? 'MISSING_CENTER_ID' : 'INACTIVE_OR_DELETED_CUSTOMER';
                    const errMsg = !centerId
                        ? `Unable to resolve center ID for farmer ${alloc.customer_id}.`
                        : `Farmer ${alloc.customer_id} is inactive or deleted at posting time.`;
                    await tx.query(`UPDATE annual_bonus_allocations
             SET payout_status = 'FAILED',
                 posting_attempts = $1,
                 last_posting_attempt_at = NOW(),
                 posting_error_code = $2,
                 posting_error_message = $3,
                 updated_at = NOW()
             WHERE id = $4;`, [attempts, errCode, errMsg, alloc.id]);
                    await tx.query(`INSERT INTO annual_bonus_posting_failures (
              organization_id, scheme_id, allocation_id, customer_id, attempt_number, error_code, error_message, idempotency_key, actor_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`, [organizationId, schemeId, alloc.id, alloc.customer_id, attempts, errCode, errMsg, alloc.idempotency_key, resolvedActor.userId]);
                    failedCount += 1;
                    continue;
                }
                const existingTxn = await tx.query(`SELECT id FROM ledger_transactions WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [organizationId, alloc.idempotency_key]);
                if (existingTxn.rows.length > 0) {
                    await tx.query(`UPDATE annual_bonus_allocations
             SET payout_status = 'POSTED',
                 ledger_transaction_id = $1,
                 ledger_transaction_type = $2,
                 posted_at = COALESCE(posted_at, NOW()),
                 posted_by = COALESCE(posted_by, $3),
                 posting_attempts = $4,
                 last_posting_attempt_at = NOW(),
                 posting_error_code = NULL,
                 posting_error_message = NULL,
                 updated_at = NOW()
             WHERE id = $5;`, [existingTxn.rows[0].id, txnType, resolvedActor.userId, attempts, alloc.id]);
                    postedCount += 1;
                    totalPosted = roundHalfUp(totalPosted + amount, 2);
                    continue;
                }
                const acctRes = await tx.query(`SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [alloc.customer_id, organizationId]);
                if (acctRes.rows.length === 0) {
                    const errCode = 'MISSING_LEDGER_ACCOUNT';
                    const errMsg = `Customer ledger account not found for farmer ${alloc.customer_id}.`;
                    await tx.query(`UPDATE annual_bonus_allocations
             SET payout_status = 'FAILED',
                 posting_attempts = $1,
                 last_posting_attempt_at = NOW(),
                 posting_error_code = $2,
                 posting_error_message = $3,
                 updated_at = NOW()
             WHERE id = $4;`, [attempts, errCode, errMsg, alloc.id]);
                    await tx.query(`INSERT INTO annual_bonus_posting_failures (
              organization_id, scheme_id, allocation_id, customer_id, attempt_number, error_code, error_message, idempotency_key, actor_id
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);`, [organizationId, schemeId, alloc.id, alloc.customer_id, attempts, errCode, errMsg, alloc.idempotency_key, resolvedActor.userId]);
                    failedCount += 1;
                    continue;
                }
                const acctId = acctRes.rows[0].id;
                const nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) + amount, 2);
                await tx.query(`UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`, [nextBal, acctId]);
                const txnId = crypto.randomUUID();
                await tx.query(`INSERT INTO ledger_transactions (
            id, organization_id, center_id, customer_id, transaction_type,
            direction, amount, balance_after, reference_entity, reference_id,
            description, idempotency_key, created_by, created_at
          ) VALUES (
            $1, $2, $3, $4, $5,
            'CREDIT', $6, $7, $8, $9,
            $10, $11, $12, NOW()
          );`, [
                    txnId,
                    organizationId,
                    centerId,
                    alloc.customer_id,
                    txnType,
                    amount,
                    nextBal,
                    refEntity,
                    scheme.id,
                    `Annual Bonus Credit: ${scheme.name} (${scheme.financial_year})`,
                    alloc.idempotency_key,
                    resolvedActor.userId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'INCENTIVE_EXPENSE', 'DEBIT', $3),
                  ($1, $4, 'CUSTOMER_PAYABLE', 'CREDIT', $3);`, [txnId, scheme.id, amount, acctId]);
                await tx.query(`UPDATE annual_bonus_allocations
           SET payout_status = 'POSTED',
               ledger_transaction_id = $1,
               ledger_transaction_type = $2,
               posted_at = NOW(),
               posted_by = $3,
               posting_attempts = $4,
               last_posting_attempt_at = NOW(),
               posting_error_code = NULL,
               posting_error_message = NULL,
               is_snapshot_locked = TRUE,
               updated_at = NOW()
           WHERE id = $5;`, [txnId, txnType, resolvedActor.userId, attempts, alloc.id]);
                await tx.query(`UPDATE annual_bonus_posting_failures
           SET resolved_at = NOW(), resolved_ledger_transaction_id = $1
           WHERE allocation_id = $2 AND resolved_at IS NULL;`, [txnId, alloc.id]);
                postedCount += 1;
                totalPosted = roundHalfUp(totalPosted + amount, 2);
            }
            const aggRes = await tx.query(`SELECT
           COALESCE(SUM(CASE WHEN payout_status = 'POSTED' THEN 1 ELSE 0 END), 0)::int AS total_posted_cnt,
           COALESCE(SUM(CASE WHEN payout_status = 'FAILED' THEN 1 ELSE 0 END), 0)::int AS total_failed_cnt,
           COALESCE(SUM(CASE WHEN payout_status = 'POSTED' THEN final_bonus_amount ELSE 0 END), 0) AS sum_posted
         FROM annual_bonus_allocations
         WHERE scheme_id = $1 AND organization_id = $2;`, [schemeId, organizationId]);
            const agg = aggRes.rows[0] || {};
            const allPostedCount = Number(agg.total_posted_cnt ?? postedCount);
            const allFailedCount = Number(agg.total_failed_cnt ?? failedCount);
            const allPostedAmount = roundHalfUp(Number(agg.sum_posted ?? totalPosted), 2);
            const nextSchemeStatus = allFailedCount > 0 ? 'APPROVED' : 'POSTED';
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = $6,
             total_posted_amount = $1,
             posted_allocations_count = $2,
             failed_allocations_count = $3,
             posted_by = CASE WHEN $3 = 0 THEN COALESCE(posted_by, $4) ELSE posted_by END,
             posted_at = CASE WHEN $3 = 0 THEN COALESCE(posted_at, NOW()) ELSE posted_at END,
             post_idempotency_key = COALESCE(post_idempotency_key, $5),
             updated_at = NOW()
         WHERE id = $7;`, [allPostedAmount, allPostedCount, allFailedCount, resolvedActor.userId, idemKey, nextSchemeStatus, schemeId]);
            const postSummary = {
                isReplay: false,
                postedCount: allPostedCount,
                failedCount: allFailedCount,
                totalPosted: allPostedAmount,
            };
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_POSTED_TO_LEDGER',
                notes: `Posted ₹${allPostedAmount.toFixed(2)} across ${allPostedCount} farmer ledger accounts (${allFailedCount} failed)`,
                metadata: postSummary,
                approvalDecision: {
                    fromStatus: scheme.status,
                    toStatus: 'POSTED',
                    decision: 'POSTED',
                },
            });
            await this.recordIdempotencyResult(tx, {
                organizationId,
                operationType: 'POST_SCHEME',
                idempotencyKey: idemKey,
                requestHash: idem.requestHash,
                schemeId,
                responseSnapshot: postSummary,
                actorId: resolvedActor.userId,
            });
            return postSummary;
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
    async reverseScheme(organizationId, schemeId, actorOrId, reason, idempotencyKey) {
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 3) {
            throw new BadRequestError('A reversal reason (minimum 3 characters) is mandatory.');
        }
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_APPROVE_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError('Only dairy admin/owner can reverse posted annual bonus schemes.');
            }
            const idemKey = idempotencyKey?.trim() || null;
            const idem = await this.checkOrClaimIdempotency(tx, {
                organizationId,
                operationType: 'REVERSE_SCHEME',
                idempotencyKey: idemKey,
                requestPayload: { schemeId, reason: cleanReason },
                schemeId,
                actorId: resolvedActor.userId,
            });
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const scheme = sRes.rows[0];
            if (idem.isReplay || scheme.status === 'REVERSED') {
                return;
            }
            if (scheme.status !== 'POSTED') {
                throw new ConflictError(`Only POSTED bonus schemes can be reversed (current: ${scheme.status}).`);
            }
            if (scheme.period_id) {
                const pRes = await tx.query(`SELECT status FROM annual_bonus_periods WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [scheme.period_id, organizationId]);
                if (pRes.rows.length > 0 && pRes.rows[0].status === 'CLOSED') {
                    throw new ConflictError('Cannot reverse a bonus scheme inside a CLOSED bonus period.');
                }
            }
            const postedAllocs = await tx.query(`SELECT a.*, c.primary_center_id
         FROM annual_bonus_allocations a
         JOIN customers c ON c.id = a.customer_id
         WHERE a.scheme_id = $1 AND a.organization_id = $2 AND a.payout_status = 'POSTED'
         ORDER BY a.customer_id ASC
         FOR UPDATE;`, [schemeId, organizationId]);
            for (const alloc of postedAllocs.rows) {
                const amount = roundHalfUp(Number(alloc.final_bonus_amount), 2);
                const centerId = alloc.center_id || alloc.primary_center_id;
                if (!centerId)
                    continue;
                const revIdemKey = `REV-${alloc.idempotency_key}`;
                const existingRev = await tx.query(`SELECT id FROM ledger_transactions WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [organizationId, revIdemKey]);
                let revTxnId;
                if (existingRev.rows.length > 0) {
                    revTxnId = existingRev.rows[0].id;
                }
                else {
                    const acctRes = await tx.query(`SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [alloc.customer_id, organizationId]);
                    if (acctRes.rows.length === 0)
                        continue;
                    const acctId = acctRes.rows[0].id;
                    const nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) - amount, 2);
                    await tx.query(`UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`, [nextBal, acctId]);
                    revTxnId = crypto.randomUUID();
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
                        `Reversal of Annual Bonus (${scheme.scheme_code}): ${cleanReason}`,
                        revIdemKey,
                        resolvedActor.userId,
                    ]);
                    await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
             VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                    ($1, $4, 'INCENTIVE_EXPENSE', 'CREDIT', $3);`, [revTxnId, acctId, amount, schemeId]);
                }
                await tx.query(`UPDATE annual_bonus_allocations
           SET payout_status = 'REVERSED',
               reversal_ledger_transaction_id = $1,
               reversal_idempotency_key = $2,
               reversed_at = NOW(),
               reversed_by = $3,
               reversal_reason = $4,
               updated_at = NOW()
           WHERE id = $5;`, [revTxnId, revIdemKey, resolvedActor.userId, cleanReason, alloc.id]);
            }
            await tx.query(`UPDATE annual_bonus_schemes
         SET status = 'REVERSED',
             reversed_by = $1,
             reversed_at = NOW(),
             reversal_reason = $2,
             reversal_idempotency_key = COALESCE(reversal_idempotency_key, $3),
             updated_at = NOW()
         WHERE id = $4;`, [resolvedActor.userId, cleanReason, idemKey, schemeId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_REVERSED',
                notes: `Reversed posted bonus: ${cleanReason}`,
                approvalDecision: {
                    fromStatus: scheme.status,
                    toStatus: 'REVERSED',
                    decision: 'REVERSED',
                },
            });
            await this.recordIdempotencyResult(tx, {
                organizationId,
                operationType: 'REVERSE_SCHEME',
                idempotencyKey: idemKey,
                requestHash: idem.requestHash,
                schemeId,
                responseSnapshot: { schemeId, status: 'REVERSED' },
                actorId: resolvedActor.userId,
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async listPostingFailures(organizationId, schemeId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const res = await db.query(`SELECT f.*, c.full_name AS customer_name, c.farmer_code
       FROM annual_bonus_posting_failures f
       JOIN customers c ON c.id = f.customer_id
       WHERE f.organization_id = $1 AND f.scheme_id = $2
       ORDER BY f.created_at DESC;`, [organizationId, schemeId]);
        return res.rows.map(mapPostingFailureRow);
    }
    async createNewSchemeVersion(organizationId, schemeId, actorOrId) {
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const newId = await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Source bonus scheme not found.');
            const src = sRes.rows[0];
            await this.assertCenterScopeInTx(tx, actor, resolvedActor.effectiveRole, resolvedActor.userId, src.center_id ?? null);
            if (src.period_id) {
                const pRes = await tx.query(`SELECT status FROM annual_bonus_periods WHERE id = $1 AND organization_id = $2 LIMIT 1;`, [src.period_id, organizationId]);
                if (pRes.rows.length > 0 && pRes.rows[0].status === 'CLOSED') {
                    throw new ConflictError('Cannot version a scheme inside a CLOSED period.');
                }
            }
            const nextVersion = Number(src.version || 1) + 1;
            const newCode = `${String(src.scheme_code).split('-V')[0]}-V${nextVersion}-${crypto
                .randomBytes(2)
                .toString('hex')
                .toUpperCase()}`;
            const ins = await tx.query(`INSERT INTO annual_bonus_schemes (
          organization_id, period_id, parent_scheme_id, center_id, scheme_code, name, scheme_type, period_type, description,
          financial_year, start_date, end_date, milk_category_filter, calculation_model, ledger_transaction_type,
          fixed_amount_per_farmer, rate_per_liter, min_avg_fat, min_avg_snf, quality_bonus_per_liter,
          bonus_percentage, max_bonus_per_farmer, min_collection_liters, min_active_days, min_collection_count,
          quality_gate_mode, missing_measurement_policy,
          cow_rate_per_liter, buffalo_rate_per_liter, cow_quality_bonus_per_liter, buffalo_quality_bonus_per_liter,
          cow_min_avg_fat, buffalo_min_avg_fat, cow_min_avg_snf, buffalo_min_avg_snf,
          version, status, created_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          $10, $11, $12, $13, $14, $15,
          $16, $17, $18, $19, $20,
          $21, $22, $23, $24, $25,
          $26, $27,
          $28, $29, $30, $31,
          $32, $33, $34, $35,
          $36, 'DRAFT', $37
        ) RETURNING id;`, [
                organizationId,
                src.period_id ?? null,
                src.id,
                src.center_id ?? null,
                newCode,
                `${src.name} (v${nextVersion})`,
                src.scheme_type || 'ANNUAL_BONUS',
                src.period_type || 'ANNUAL',
                src.description ?? null,
                src.financial_year,
                toDateOnly(src.start_date),
                toDateOnly(src.end_date),
                src.milk_category_filter || 'ALL',
                src.calculation_model,
                src.ledger_transaction_type || 'CUSTOMER_INCENTIVE_CREDIT',
                src.fixed_amount_per_farmer ?? 0,
                src.rate_per_liter ?? 0,
                src.min_avg_fat ?? null,
                src.min_avg_snf ?? null,
                src.quality_bonus_per_liter ?? 0,
                src.bonus_percentage ?? 0,
                src.max_bonus_per_farmer ?? null,
                src.min_collection_liters ?? 0,
                src.min_active_days ?? 0,
                src.min_collection_count ?? 0,
                src.quality_gate_mode || 'COMPONENT_ONLY',
                src.missing_measurement_policy || 'REJECT_IF_REQUIRED',
                src.cow_rate_per_liter ?? null,
                src.buffalo_rate_per_liter ?? null,
                src.cow_quality_bonus_per_liter ?? null,
                src.buffalo_quality_bonus_per_liter ?? null,
                src.cow_min_avg_fat ?? null,
                src.buffalo_min_avg_fat ?? null,
                src.cow_min_avg_snf ?? null,
                src.buffalo_min_avg_snf ?? null,
                nextVersion,
                resolvedActor.userId,
            ]);
            const clonedId = ins.rows[0].id;
            const rulesRes = await tx.query(`SELECT * FROM annual_bonus_eligibility_rules WHERE scheme_id = $1 AND organization_id = $2;`, [schemeId, organizationId]);
            if (rulesRes.rows.length > 0) {
                await this.upsertEligibilityRulesInTx(tx, organizationId, clonedId, rulesRes.rows.map(mapRuleRow));
            }
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId: clonedId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'SCHEME_VERSION_CREATED',
                notes: `Cloned version ${nextVersion} from ${src.scheme_code}`,
                metadata: { parentSchemeId: src.id, version: nextVersion },
            });
            return clonedId;
        });
        return this.getSchemeDetail(organizationId, newId);
    }
    async reverseAllocation(organizationId, schemeId, allocationId, actorOrId, reason, idempotencyKey) {
        const cleanReason = String(reason || '').trim();
        if (cleanReason.length < 3) {
            throw new BadRequestError('A reversal reason (minimum 3 characters) is mandatory.');
        }
        const actor = normalizeActor(actorOrId);
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        await db.withTransaction(async (tx) => {
            const resolvedActor = await this.resolveStaffActorInTx(tx, organizationId, actor);
            if (!BONUS_APPROVE_ROLES.has(resolvedActor.effectiveRole)) {
                throw new ForbiddenError('Only dairy admin/owner can reverse posted bonus allocations.');
            }
            const sRes = await tx.query(`SELECT * FROM annual_bonus_schemes WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [schemeId, organizationId]);
            if (sRes.rows.length === 0)
                throw new NotFoundError('Bonus scheme not found.');
            const scheme = sRes.rows[0];
            if (scheme.period_id) {
                const pRes = await tx.query(`SELECT status FROM annual_bonus_periods WHERE id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [scheme.period_id, organizationId]);
                if (pRes.rows.length > 0 && pRes.rows[0].status === 'CLOSED') {
                    throw new ConflictError('Cannot reverse bonus allocation inside a CLOSED period.');
                }
            }
            const aRes = await tx.query(`SELECT a.*, c.primary_center_id
         FROM annual_bonus_allocations a
         JOIN customers c ON c.id = a.customer_id
         WHERE a.id = $1 AND a.scheme_id = $2 AND a.organization_id = $3
         LIMIT 1 FOR UPDATE;`, [allocationId, schemeId, organizationId]);
            if (aRes.rows.length === 0)
                throw new NotFoundError('Bonus allocation not found.');
            const alloc = aRes.rows[0];
            if (alloc.payout_status === 'REVERSED')
                return;
            if (alloc.payout_status !== 'POSTED') {
                throw new ConflictError(`Only POSTED allocation can be reversed (current: ${alloc.payout_status}).`);
            }
            const amount = roundHalfUp(Number(alloc.final_bonus_amount), 2);
            const centerId = alloc.center_id || alloc.primary_center_id;
            if (!centerId) {
                throw new ConflictError('Unable to determine centerId for allocation reversal ledger entry.');
            }
            const revIdemKey = idempotencyKey?.trim() || `REV-${alloc.idempotency_key}`;
            const existingRev = await tx.query(`SELECT id FROM ledger_transactions WHERE organization_id = $1 AND idempotency_key = $2 LIMIT 1;`, [organizationId, revIdemKey]);
            let revTxnId;
            if (existingRev.rows.length > 0) {
                revTxnId = existingRev.rows[0].id;
            }
            else {
                const acctRes = await tx.query(`SELECT * FROM customer_ledger_accounts WHERE customer_id = $1 AND organization_id = $2 LIMIT 1 FOR UPDATE;`, [alloc.customer_id, organizationId]);
                if (acctRes.rows.length === 0) {
                    throw new ConflictError('Customer ledger account missing for reversal.');
                }
                const acctId = acctRes.rows[0].id;
                const nextBal = roundHalfUp(Number(acctRes.rows[0].current_balance || 0) - amount, 2);
                await tx.query(`UPDATE customer_ledger_accounts SET current_balance = $1, last_transaction_at = NOW(), updated_at = NOW() WHERE id = $2;`, [nextBal, acctId]);
                revTxnId = crypto.randomUUID();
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
                    `Allocation Reversal (${scheme.scheme_code}): ${cleanReason}`,
                    revIdemKey,
                    resolvedActor.userId,
                ]);
                await tx.query(`INSERT INTO ledger_entries (transaction_id, account_id, account_type, entry_type, amount)
           VALUES ($1, $2, 'CUSTOMER_PAYABLE', 'DEBIT', $3),
                  ($1, $4, 'INCENTIVE_EXPENSE', 'CREDIT', $3);`, [revTxnId, acctId, amount, schemeId]);
            }
            await tx.query(`UPDATE annual_bonus_allocations
         SET payout_status = 'REVERSED',
             reversal_ledger_transaction_id = $1,
             reversal_idempotency_key = $2,
             reversed_at = NOW(),
             reversed_by = $3,
             reversal_reason = $4,
             updated_at = NOW()
         WHERE id = $5;`, [revTxnId, revIdemKey, resolvedActor.userId, cleanReason, alloc.id]);
            const aggRes = await tx.query(`SELECT
           COALESCE(SUM(CASE WHEN payout_status = 'POSTED' THEN 1 ELSE 0 END), 0)::int AS rem_posted_cnt,
           COALESCE(SUM(CASE WHEN payout_status = 'POSTED' THEN final_bonus_amount ELSE 0 END), 0) AS rem_posted_amt
         FROM annual_bonus_allocations
         WHERE scheme_id = $1 AND organization_id = $2;`, [schemeId, organizationId]);
            const remCnt = Number(aggRes.rows[0]?.rem_posted_cnt || 0);
            const remAmt = roundHalfUp(Number(aggRes.rows[0]?.rem_posted_amt || 0), 2);
            await tx.query(`UPDATE annual_bonus_schemes
         SET total_posted_amount = $1,
             posted_allocations_count = $2,
             status = CASE WHEN $2 = 0 THEN 'REVERSED' ELSE status END,
             reversed_by = CASE WHEN $2 = 0 THEN COALESCE(reversed_by, $3) ELSE reversed_by END,
             reversed_at = CASE WHEN $2 = 0 THEN COALESCE(reversed_at, NOW()) ELSE reversed_at END,
             reversal_reason = CASE WHEN $2 = 0 THEN COALESCE(reversal_reason, $4) ELSE reversal_reason END,
             updated_at = NOW()
         WHERE id = $5;`, [remAmt, remCnt, resolvedActor.userId, cleanReason, schemeId]);
            await this.writeAuditAndApprovalInTx(tx, {
                organizationId,
                schemeId,
                allocationId,
                actorId: resolvedActor.userId,
                actorName: resolvedActor.fullName,
                actorRole: resolvedActor.effectiveRole,
                action: 'ALLOCATION_REVERSED',
                notes: `Reversed allocation ${allocationId} (${amount.toFixed(2)}): ${cleanReason}`,
                metadata: { allocationId, reversalLedgerTransactionId: revTxnId, amount },
            });
        });
        return this.getSchemeDetail(organizationId, schemeId);
    }
    async verifyAllocationSnapshot(organizationId, schemeId, allocationId) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const snapRes = await db.query(`SELECT *
       FROM annual_bonus_calculation_snapshots
       WHERE organization_id = $1 AND scheme_id = $2 AND allocation_id = $3
       ORDER BY calculation_run_no DESC, created_at DESC
       LIMIT 1;`, [organizationId, schemeId, allocationId]);
        if (snapRes.rows.length === 0) {
            throw new NotFoundError('Calculation snapshot not found for allocation.', 'BONUS_SNAPSHOT_NOT_FOUND');
        }
        const snap = mapSnapshotRow(snapRes.rows[0]);
        const verification = reproduceCalculationFromSnapshot({
            schemeConfigSnapshot: snap.schemeConfigSnapshot,
            customerSnapshot: snap.customerSnapshot,
            collectionsSnapshot: snap.collectionsSnapshot,
            storedCalculatedAmount: snap.calculatedAmount,
            storedIsEligible: snap.isEligible,
            storedSnapshotHash: snap.snapshotHash,
        });
        return {
            snapshot: snap,
            verification: {
                matchesStoredAmount: verification.matchesStoredAmount,
                matchesStoredEligibility: verification.matchesStoredEligibility,
                matchesSnapshotHash: verification.matchesSnapshotHash,
                reproducedAmount: verification.reproduced.calculatedAmount,
                reproducedFormulaSummary: verification.reproduced.formulaSummary,
            },
            matchesStoredAmount: verification.matchesStoredAmount,
            matchesStoredEligibility: verification.matchesStoredEligibility,
            matchesSnapshotHash: verification.matchesSnapshotHash,
            reproducedAmount: verification.reproduced.calculatedAmount,
            reproducedFormulaSummary: verification.reproduced.formulaSummary,
        };
    }
    async getBonusAnalyticsReport(organizationId, filters) {
        const base = await this.getBonusReportSummary(organizationId, filters?.financialYear);
        if (!filters?.periodId && !filters?.centerId) {
            return base;
        }
        const filteredSchemes = base.schemes.filter((s) => {
            if (filters.periodId && s.periodId !== filters.periodId)
                return false;
            if (filters.centerId && s.centerId !== filters.centerId)
                return false;
            return true;
        });
        return {
            ...base,
            schemes: filteredSchemes,
        };
    }
    async getBonusReportSummary(organizationId, financialYear) {
        const db = await tenantDbManager.getStrictTenantDb(organizationId);
        const schemes = await this.listSchemes(organizationId, financialYear);
        const params = [organizationId];
        const fySql = financialYear ? (params.push(financialYear), `AND s.financial_year = $${params.length}`) : '';
        const allocRes = await db.query(`SELECT a.center_id,
              COALESCE(dc.name, a.center_name_snapshot, 'All / Unassigned Center') AS center_name,
              s.financial_year,
              a.scheme_id,
              a.is_eligible,
              a.payout_status,
              a.final_bonus_amount
       FROM annual_bonus_allocations a
       JOIN annual_bonus_schemes s ON s.id = a.scheme_id
       LEFT JOIN dairy_centers dc ON dc.id = a.center_id
       WHERE a.organization_id = $1 ${fySql};`, params);
        const totalPostedAllocs = roundHalfUp(allocRes.rows
            .filter((r) => r.payout_status === 'POSTED')
            .reduce((acc, r) => acc + Number(r.final_bonus_amount || 0), 0), 2);
        const totalReversedAllocs = roundHalfUp(allocRes.rows
            .filter((r) => r.payout_status === 'REVERSED')
            .reduce((acc, r) => acc + Number(r.final_bonus_amount || 0), 0), 2);
        const summary = {
            schemeCount: schemes.length,
            draftOrPreviewCount: schemes.filter((s) => s.status === 'DRAFT' || s.status === 'CALCULATED').length,
            pendingApprovalCount: schemes.filter((s) => s.status === 'REVIEWED' || s.status === 'PENDING_APPROVAL').length,
            approvedUnpostedCount: schemes.filter((s) => s.status === 'APPROVED').length,
            postedSchemeCount: schemes.filter((s) => s.status === 'POSTED').length,
            reversedSchemeCount: schemes.filter((s) => s.status === 'REVERSED').length,
            totalEstimated: roundHalfUp(schemes.reduce((acc, s) => acc + s.totalEstimatedPayout, 0), 2),
            totalPosted: totalPostedAllocs,
            totalReversed: totalReversedAllocs,
            postingFailuresCount: 0,
            unresolvedFailuresCount: 0,
        };
        const periodGroups = new Map();
        for (const s of schemes) {
            const key = `${s.financialYear}::${s.periodType}::${s.startDate}::${s.endDate}`;
            const cur = periodGroups.get(key) ?? {
                financialYear: s.financialYear,
                periodType: s.periodType,
                startDate: s.startDate,
                endDate: s.endDate,
                schemeCount: 0,
                totalEstimated: 0,
                totalPosted: 0,
                totalReversed: 0,
            };
            cur.schemeCount += 1;
            cur.totalEstimated = roundHalfUp(cur.totalEstimated + s.totalEstimatedPayout, 2);
            if (s.status === 'POSTED') {
                cur.totalPosted = roundHalfUp(cur.totalPosted + s.totalPostedAmount, 2);
            }
            if (s.status === 'REVERSED') {
                cur.totalReversed = roundHalfUp(cur.totalReversed + s.totalPostedAmount, 2);
            }
            periodGroups.set(key, cur);
        }
        const centerGroups = new Map();
        for (const r of allocRes.rows) {
            const cId = r.center_id || 'ALL';
            const key = `${cId}::${r.financial_year}`;
            const existing = centerGroups.get(key) ?? {
                centerId: r.center_id ?? null,
                centerName: r.center_name,
                financialYear: r.financial_year,
                schemesCount: 0,
                eligibleAllocationsCount: 0,
                postedAllocationsCount: 0,
                failedAllocationsCount: 0,
                reversedAllocationsCount: 0,
                totalAllocatedAmount: 0,
                totalPostedAmount: 0,
                totalReversedAmount: 0,
                _schemes: new Set(),
            };
            existing._schemes.add(r.scheme_id);
            existing.schemesCount = existing._schemes.size;
            const amt = Number(r.final_bonus_amount || 0);
            if (r.is_eligible) {
                existing.eligibleAllocationsCount += 1;
                existing.totalAllocatedAmount = roundHalfUp(existing.totalAllocatedAmount + amt, 2);
            }
            if (r.payout_status === 'POSTED') {
                existing.postedAllocationsCount += 1;
                existing.totalPostedAmount = roundHalfUp(existing.totalPostedAmount + amt, 2);
            }
            else if (r.payout_status === 'FAILED') {
                existing.failedAllocationsCount += 1;
            }
            else if (r.payout_status === 'REVERSED') {
                existing.reversedAllocationsCount += 1;
                existing.totalReversedAmount = roundHalfUp(existing.totalReversedAmount + amt, 2);
            }
            centerGroups.set(key, existing);
        }
        const failuresRes = await db.query(`SELECT f.*, c.full_name AS customer_name, c.farmer_code
       FROM annual_bonus_posting_failures f
       JOIN customers c ON c.id = f.customer_id
       WHERE f.organization_id = $1
       ORDER BY f.created_at DESC LIMIT 100;`, [organizationId]);
        const postingFailures = failuresRes.rows.map(mapPostingFailureRow);
        summary.postingFailuresCount = postingFailures.length;
        summary.unresolvedFailuresCount = postingFailures.filter((f) => !f.resolvedAt).length;
        return {
            summary,
            byPeriod: Array.from(periodGroups.values()),
            byCenter: Array.from(centerGroups.values()).map(({ _schemes, ...rest }) => rest),
            schemes,
            postingFailures,
        };
    }
}
export const annualBonusService = new AnnualBonusService();
//# sourceMappingURL=AnnualBonusService.js.map