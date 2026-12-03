import { Router } from 'express';
import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { isMissingSchemaError } from '../../shared/errors/postgres-error.js';
import { ensureOrganizationInTenantDb, ensureStaffActorInTenantDb, resolveAuthoritativeTenantCenterId, SYNTHETIC_FALLBACK_CENTER_ID, } from '../../infrastructure/database/tenant-mirror.js';
import { PostgresRateChartRepository } from '../../infrastructure/repositories/PostgresRateChartRepository.js';
import { handleRateSync } from '../../modules/rates/rate.routes.js';
import { financialPolicyResolutionService } from '../../domain/services/FinancialPolicyResolutionService.js';
import { DomainError } from '../../domain/errors/index.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { formatDateInTimeZone, roundHalfUp } from '@dfarm/shared-types';
import { resolveDairyTimezone } from '../../application/services/DairyTimeService.js';
const router = Router();
const rateChartRepo = new PostgresRateChartRepository();
const getStrictRateTenantDb = async (organizationId) => {
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        throw new DomainError('Operational rate charts require a concrete dairy organization context', 'INVALID_TENANT_CONTEXT', 400);
    }
    return tenantDbManager.getStrictTenantDb(organizationId);
};
async function batchInsertRateCells(queryFn, versionId, cells, onConflictUpdate = false) {
    if (cells.length === 0)
        return;
    const CHUNK_SIZE = 250;
    const conflictAction = onConflictUpdate
        ? 'ON CONFLICT (rate_chart_version_id, fat_percentage, snf_percentage) DO UPDATE SET rate_per_unit = EXCLUDED.rate_per_unit'
        : 'ON CONFLICT (rate_chart_version_id, fat_percentage, snf_percentage) DO NOTHING';
    for (let i = 0; i < cells.length; i += CHUNK_SIZE) {
        const chunk = cells.slice(i, i + CHUNK_SIZE);
        const params = [versionId];
        const placeholders = [];
        for (const c of chunk) {
            const fIdx = params.push(c.fat);
            const sIdx = params.push(c.snf);
            const rIdx = params.push(c.rate);
            placeholders.push(`($1, $${fIdx}, $${sIdx}, $${rIdx})`);
        }
        await queryFn.query(`INSERT INTO rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
       VALUES ${placeholders.join(', ')}
       ${conflictAction};`, params);
    }
}
async function resolveCheckerCapability(organizationId, actorId, actorRole, tenantDb) {
    const controlDb = tenantDbManager.getControlPlaneDb();
    const normalizedRole = String(actorRole || '').trim().toUpperCase();
    const isPrimaryOrPlatform = normalizedRole === 'SUPER_ADMIN' ||
        normalizedRole === 'PRIMARY_DAIRY_ADMIN' ||
        normalizedRole === 'DAIRY_OWNER';
    let otherCheckersCount = 0;
    try {
        const checkerIds = new Set();
        const cpCheckers = await controlDb.query(`SELECT id FROM users
       WHERE organization_id = $1
         AND UPPER(COALESCE(status, 'ACTIVE')) = 'ACTIVE'
         AND UPPER(COALESCE(user_role, role, '')) IN ('PRIMARY_DAIRY_ADMIN', 'DAIRY_OWNER', 'DAIRY_ADMIN')
         AND ($2::text IS NULL OR id::text <> $2);`, [organizationId, actorId || null]);
        for (const r of cpCheckers.rows) {
            if (r.id)
                checkerIds.add(String(r.id));
        }
        if (tenantDb) {
            const ovRes = await tenantDb
                .query(`SELECT DISTINCT user_id FROM staff_permission_overrides
           WHERE organization_id = $1
             AND grant_type = 'GRANT'
             AND is_active = TRUE
             AND (expires_at IS NULL OR expires_at > NOW())
             AND permission_key IN ('APPROVE_RATE_CHART', 'rate_charts:manage')
             AND ($2::text IS NULL OR user_id::text <> $2);`, [organizationId, actorId || null])
                .catch(() => ({ rows: [] }));
            for (const r of ovRes.rows) {
                if (r.user_id)
                    checkerIds.add(String(r.user_id));
            }
        }
        otherCheckersCount = checkerIds.size;
    }
    catch {
        otherCheckersCount = 0;
    }
    return {
        otherCheckersCount,
        canSelfApprove: otherCheckersCount === 0 || isPrimaryOrPlatform,
    };
}
function resolveRateOrganizationId(req, res) {
    const requestedOrgId = req.headers['x-dairy-tenant-id'] ||
        req.headers['x-dairy-id'] ||
        req.body?.dairyId ||
        req.body?.organizationId ||
        req.query['organizationId'];
    if (requestedOrgId &&
        req.user?.organizationId &&
        requestedOrgId !== req.user.organizationId &&
        req.user?.role !== 'SUPER_ADMIN') {
        res.status(403).json({ success: false, error: 'Cross-dairy rate chart access blocked.' });
        return null;
    }
    const organizationId = req.user?.role === 'SUPER_ADMIN'
        ? requestedOrgId || req.user?.organizationId
        : req.user?.organizationId;
    if (!organizationId) {
        res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
        return null;
    }
    return organizationId;
}
// 1. List Rate Charts & Versions for Dairy
router.get('/', authenticate, authorizePermission('VIEW_RATE_CHARTS', 'rate_charts:read', 'policies:rate_read', 'collections:view_all', 'collections:intake'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const tz = await resolveDairyTimezone(organizationId);
        const client = await getStrictRateTenantDb(organizationId);
        const richQuery = `
        SELECT 
          rc.id AS chart_id,
          rc.organization_id,
          rc.center_id,
          rc.name,
          rc.milk_category,
          rc.pricing_type,
          rc.is_active,
          rcv.id AS version_id,
          rcv.version_number,
          rcv.status AS version_status,
          rcv.is_approved,
          rcv.base_rate,
          rcv.base_fat,
          rcv.base_snf,
          rcv.fat_min,
          rcv.fat_max,
          rcv.snf_min,
          rcv.snf_max,
          rcv.formula_definition,
          rcv.effective_from,
          rcv.effective_to,
          rcv.submitted_by,
          rcv.submitted_at,
          rcv.approved_by,
          rcv.approved_at,
          rcv.published_by,
          rcv.published_at,
          rcv.notes,
          COALESCE((SELECT COUNT(*)::int FROM rate_chart_cells rcc WHERE rcc.rate_chart_version_id = rcv.id), 0) AS cell_count
        FROM rate_charts rc
        LEFT JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
        WHERE rc.organization_id = $1
        ORDER BY rc.milk_category ASC, rcv.version_number DESC;
      `;
        const baseQuery = `
        SELECT 
          rc.id AS chart_id,
          rc.organization_id,
          rc.center_id,
          rc.name,
          rc.milk_category,
          rc.pricing_type,
          rc.is_active,
          rcv.id AS version_id,
          rcv.version_number,
          rcv.is_approved,
          rcv.base_rate,
          rcv.base_fat,
          rcv.base_snf,
          rcv.formula_definition,
          rcv.effective_from,
          rcv.effective_to,
          0 AS cell_count
        FROM rate_charts rc
        LEFT JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
        WHERE rc.organization_id = $1
        ORDER BY rc.milk_category ASC, rcv.version_number DESC;
      `;
        let result;
        try {
            result = await client.query(richQuery, [organizationId]);
        }
        catch (err) {
            if (isMissingSchemaError(err)) {
                result = await client.query(baseQuery, [organizationId]);
            }
            else {
                throw err;
            }
        }
        const charts = result.rows.map((row) => {
            const formula = row.formula_definition || null;
            const versionStatus = row.version_status
                ? String(row.version_status).toUpperCase()
                : (row.is_active && row.is_approved ? 'PUBLISHED' : 'DRAFT');
            return {
                // Unique composite row id guarantees zero duplicate React table keys across versions
                id: row.version_id || row.chart_id,
                chartId: row.chart_id,
                versionId: row.version_id || null,
                title: formula?.versionTitle || row.name,
                name: row.name,
                milkCategory: row.milk_category,
                pricingType: formula?.pricingType || row.pricing_type,
                centerScope: row.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
                centerId: row.center_id || null,
                version: row.version_number ?? null,
                versionNumber: row.version_number ?? null,
                baseRatePerLiter: row.base_rate !== null && row.base_rate !== undefined ? Number(row.base_rate) : null,
                baseRate: row.base_rate !== null && row.base_rate !== undefined ? Number(row.base_rate) : null,
                baseFat: row.base_fat !== null && row.base_fat !== undefined ? Number(row.base_fat) : null,
                baseSnf: row.base_snf !== null && row.base_snf !== undefined ? Number(row.base_snf) : null,
                minFat: row.fat_min !== null && row.fat_min !== undefined ? Number(row.fat_min) : (formula?.minFat ?? null),
                maxFat: row.fat_max !== null && row.fat_max !== undefined ? Number(row.fat_max) : (formula?.maxFat ?? null),
                fatStep: formula?.fatStep ?? 0.2,
                minSnf: row.snf_min !== null && row.snf_min !== undefined ? Number(row.snf_min) : (formula?.minSnf ?? null),
                maxSnf: row.snf_max !== null && row.snf_max !== undefined ? Number(row.snf_max) : (formula?.maxSnf ?? null),
                snfStep: formula?.snfStep ?? 0.1,
                fatFactor: formula && formula.fatFactor !== undefined && formula.fatFactor !== null ? Number(formula.fatFactor) : null,
                snfFactor: formula && formula.snfFactor !== undefined && formula.snfFactor !== null ? Number(formula.snfFactor) : null,
                formulaDefinition: formula,
                isApproved: Boolean(row.is_approved),
                status: versionStatus === 'PUBLISHED' && row.is_active ? 'ACTIVE' : versionStatus,
                lifecycleStatus: versionStatus,
                isActive: Boolean(row.is_active) && (versionStatus === 'PUBLISHED' || versionStatus === 'ACTIVE'),
                effectiveDate: row.effective_from ? formatDateInTimeZone(row.effective_from, tz) : null,
                effectiveFrom: row.effective_from ? formatDateInTimeZone(row.effective_from, tz) : null,
                effectiveTo: row.effective_to ? formatDateInTimeZone(row.effective_to, tz) : null,
                changeNotes: row.notes || (row.version_number ? `Revision v${row.version_number}` : null),
                createdBy: formula?.createdBy || row.submitted_by || null,
                createdByName: formula?.createdByName || null,
                submittedBy: row.submitted_by || null,
                submittedAt: row.submitted_at ? new Date(row.submitted_at).toISOString() : null,
                approvedBy: row.approved_by || null,
                approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
                publishedBy: row.published_by || null,
                publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
                cellCount: Number(row.cell_count || 0),
            };
        });
        const checkerCapability = await resolveCheckerCapability(organizationId, req.user?.userId, req.user?.role, client);
        res.json({
            success: true,
            count: charts.length,
            data: charts,
            meta: checkerCapability,
        });
    }
    catch (err) {
        next(err);
    }
});
// 1b. GET & POST /api/v1/rate-charts/sync
router.get('/sync', authenticate, handleRateSync);
router.post('/sync', authenticate, handleRateSync);
// 2. Create Draft Rate Chart Version (CREATE_RATE_CHART permission)
router.post('/draft', authenticate, authorizePermission('CREATE_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const { title, milkCategory, baseRatePerLiter, baseFat: rawBaseFat, minFat: rawMinFat, maxFat: rawMaxFat, fatStep: rawFatStep, baseSnf: rawBaseSnf, minSnf: rawMinSnf, maxSnf: rawMaxSnf, snfStep: rawSnfStep, effectiveDate, changeNotes, pricingType: rawPricingType, fatFactor: rawFatFactor, snfFactor: rawSnfFactor, formulaDefinition: rawFormulaDef, cells: rawCells, centerId: rawCenterId, } = req.body || {};
        if (!milkCategory || (milkCategory !== 'COW' && milkCategory !== 'BUFFALO')) {
            res.status(400).json({ success: false, error: 'Valid milkCategory (COW or BUFFALO) is required.' });
            return;
        }
        const baseRate = Number(baseRatePerLiter);
        if (!Number.isFinite(baseRate) || baseRate <= 0) {
            res.status(400).json({ success: false, error: 'baseRatePerLiter must be a positive number.' });
            return;
        }
        const fatInput = rawBaseFat ?? rawMinFat;
        const snfInput = rawBaseSnf ?? rawMinSnf;
        if (fatInput === undefined || fatInput === null || snfInput === undefined || snfInput === null) {
            res.status(400).json({
                success: false,
                error: 'Explicit baseline Fat (baseFat/minFat) and SNF (baseSnf/minSnf) percentages are required.',
            });
            return;
        }
        const fat = Number(fatInput);
        const snf = Number(snfInput);
        const minFat = rawMinFat !== undefined ? Number(rawMinFat) : fat;
        const maxFat = rawMaxFat !== undefined ? Number(rawMaxFat) : null;
        const fatStep = rawFatStep !== undefined ? Number(rawFatStep) : 0.2;
        const minSnf = rawMinSnf !== undefined ? Number(rawMinSnf) : snf;
        const maxSnf = rawMaxSnf !== undefined ? Number(rawMaxSnf) : null;
        const snfStep = rawSnfStep !== undefined ? Number(rawSnfStep) : 0.1;
        if (!Number.isFinite(fat) || fat < 2.0 || fat > 15.0) {
            res.status(400).json({ success: false, error: 'Fat percentage must be between 2.0% and 15.0%.' });
            return;
        }
        if (!Number.isFinite(snf) || snf < 5.0 || snf > 12.0) {
            res.status(400).json({ success: false, error: 'SNF percentage must be between 5.0% and 12.0%.' });
            return;
        }
        const fatFactorVal = rawFatFactor ?? rawFormulaDef?.fatFactor;
        const snfFactorVal = rawSnfFactor ?? rawFormulaDef?.snfFactor;
        const hasFormulaFactors = fatFactorVal !== undefined &&
            fatFactorVal !== null &&
            snfFactorVal !== undefined &&
            snfFactorVal !== null;
        if (hasFormulaFactors) {
            const fNum = Number(fatFactorVal);
            const sNum = Number(snfFactorVal);
            if (!Number.isFinite(fNum) || fNum <= 0 || !Number.isFinite(sNum) || sNum < 0) {
                res.status(400).json({
                    success: false,
                    error: 'Formula fatFactor and snfFactor must be finite non-negative numbers (fatFactor > 0).',
                });
                return;
            }
        }
        const hasCells = Array.isArray(rawCells) && rawCells.length > 0;
        const pricingType = rawPricingType === 'TWO_AXIS_FORMULA' || (!hasCells && hasFormulaFactors)
            ? 'TWO_AXIS_FORMULA'
            : 'GRID';
        const creatorId = req.user?.userId || null;
        const creatorName = req.user?.fullName || 'Dairy Operator';
        const formulaMeta = {
            pricingType,
            fatFactor: hasFormulaFactors ? Number(fatFactorVal) : (milkCategory === 'COW' ? 4.2 : 5.5),
            snfFactor: hasFormulaFactors ? Number(snfFactorVal) : (milkCategory === 'COW' ? 1.8 : 2.1),
            minFat,
            maxFat,
            fatStep: Number.isFinite(fatStep) && fatStep > 0 ? fatStep : 0.1,
            minSnf,
            maxSnf,
            snfStep: Number.isFinite(snfStep) && snfStep > 0 ? snfStep : 0.1,
            versionTitle: title || null,
            createdBy: creatorId,
            createdByName: creatorName,
        };
        const formulaJson = JSON.stringify(formulaMeta);
        const client = await getStrictRateTenantDb(organizationId);
        await ensureOrganizationInTenantDb(client, organizationId);
        const mirroredCreator = creatorId ? await ensureStaffActorInTenantDb(client, organizationId, creatorId) : null;
        const safeCreatorId = mirroredCreator?.id || null;
        let targetCenterId = null;
        if (typeof rawCenterId === 'string' && rawCenterId.trim()) {
            const resolved = await resolveAuthoritativeTenantCenterId(client, organizationId, rawCenterId.trim());
            if (!resolved) {
                res.status(400).json({
                    success: false,
                    error: `Target collection center '${rawCenterId}' does not exist in this dairy.`,
                });
                return;
            }
            targetCenterId = resolved;
        }
        const tz = await resolveDairyTimezone(organizationId, targetCenterId);
        const effDateStr = typeof effectiveDate === 'string' && effectiveDate.trim()
            ? effectiveDate.trim()
            : formatDateInTimeZone(new Date(), tz);
        // Store effective_from anchored at start of day in dairy timezone so it applies immediately on effectiveDate
        const effectiveFromVal = /^\d{4}-\d{2}-\d{2}$/.test(effDateStr)
            ? `${effDateStr}T00:00:00+05:30`
            : effDateStr;
        const created = await client.withTransaction(async (tx) => {
            const existingChart = await tx.query(targetCenterId
                ? `SELECT id, pricing_type FROM rate_charts WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 LIMIT 1;`
                : `SELECT id, pricing_type FROM rate_charts WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL LIMIT 1;`, targetCenterId ? [organizationId, milkCategory, targetCenterId] : [organizationId, milkCategory]);
            let chartId;
            if (existingChart.rows.length > 0) {
                chartId = existingChart.rows[0].id;
                // Do NOT overwrite an active chart's live pricing_type while saving a DRAFT version!
            }
            else {
                const inserted = await tx.query(`INSERT INTO rate_charts (organization_id, center_id, name, milk_category, pricing_type, is_active)
             VALUES ($1, $2, $3, $4, $5, FALSE) RETURNING id;`, [organizationId, targetCenterId, title || `${milkCategory} Rate Chart`, milkCategory, pricingType]);
                chartId = inserted.rows[0].id;
            }
            let versionRes;
            try {
                versionRes = await tx.query(`INSERT INTO rate_chart_versions (
               rate_chart_id, version_number, base_rate, base_fat, base_snf,
               fat_min, fat_max, snf_min, snf_max, formula_definition,
               effective_from, notes, is_approved, status
             )
             VALUES (
               $1,
               (SELECT COALESCE(MAX(version_number), 0) + 1 FROM rate_chart_versions WHERE rate_chart_id = $1),
               $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11, FALSE, 'DRAFT'
             )
             RETURNING id, version_number;`, [
                    chartId,
                    baseRate,
                    fat,
                    snf,
                    minFat,
                    maxFat,
                    minSnf,
                    maxSnf,
                    formulaJson,
                    effectiveFromVal,
                    changeNotes || null,
                ]);
            }
            catch (colErr) {
                if (colErr?.code === '42703' || String(colErr?.message || '').includes('does not exist')) {
                    versionRes = await tx.query(`INSERT INTO rate_chart_versions (
                 rate_chart_id, version_number, base_rate, base_fat, base_snf, formula_definition, effective_from, is_approved
               )
               VALUES (
                 $1,
                 (SELECT COALESCE(MAX(version_number), 0) + 1 FROM rate_chart_versions WHERE rate_chart_id = $1),
                 $2, $3, $4, $5::jsonb, $6::timestamptz, FALSE
               )
               RETURNING id, version_number;`, [chartId, baseRate, fat, snf, formulaJson, effectiveFromVal]);
                }
                else {
                    throw colErr;
                }
            }
            const versionId = versionRes.rows[0].id;
            const versionNum = versionRes.rows[0].version_number;
            if (hasCells) {
                const parsedCells = [];
                for (const cell of rawCells) {
                    const cFat = Number(cell.fatPercentage ?? cell.fat);
                    const cSnf = Number(cell.snfPercentage ?? cell.snf);
                    const cRate = Number(cell.ratePerUnit ?? cell.ratePerLiter ?? cell.rate);
                    if (!Number.isFinite(cFat) || !Number.isFinite(cSnf) || !Number.isFinite(cRate) || cRate <= 0) {
                        throw new DomainError('All rate matrix cells must contain finite positive fat, snf, and rate.', 'INVALID_RATE_CELL', 400);
                    }
                    parsedCells.push({ fat: cFat, snf: cSnf, rate: cRate });
                }
                await batchInsertRateCells(tx, versionId, parsedCells, true);
            }
            else if (maxFat && maxSnf && maxFat >= minFat && maxSnf >= minSnf) {
                // Persist deterministic grid cells in batches matching configured step bounds
                const safeFatStep = formulaMeta.fatStep;
                const safeSnfStep = formulaMeta.snfStep;
                const generatedCells = [];
                for (let f = minFat; f <= maxFat + 0.001 && generatedCells.length < 5000; f += safeFatStep) {
                    const rf = roundHalfUp(f, 1);
                    for (let s = minSnf; s <= maxSnf + 0.001 && generatedCells.length < 5000; s += safeSnfStep) {
                        const rs = roundHalfUp(s, 1);
                        const computed = roundHalfUp(Math.max(1, baseRate + (rf - fat) * formulaMeta.fatFactor + (rs - snf) * formulaMeta.snfFactor), 2);
                        generatedCells.push({ fat: rf, snf: rs, rate: computed });
                    }
                }
                await batchInsertRateCells(tx, versionId, generatedCells, false);
            }
            if (safeCreatorId) {
                await tx.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
             VALUES ($1, $2, $3, 'RATE_CHART_VERSION_DRAFTED', 'RATE_CHART_VERSION', $4, $5::jsonb);`, [
                    organizationId,
                    targetCenterId,
                    safeCreatorId,
                    versionId,
                    JSON.stringify({ chartId, versionNum, title, milkCategory, pricingType, changeNotes }),
                ]).catch(() => { });
            }
            return { chartId, versionId, versionNum, targetPricingType: pricingType };
        });
        res.status(201).json({
            success: true,
            message: 'Draft rate chart version created successfully',
            data: {
                id: created.versionId,
                chartId: created.chartId,
                versionId: created.versionId,
                versionNumber: created.versionNum,
                version: created.versionNum,
                pricingType: created.targetPricingType,
                status: 'DRAFT',
                isApproved: false,
                title: title || `${milkCategory} Rate Chart v${created.versionNum}`,
                changeNotes: changeNotes || 'Draft revision created',
                createdBy: creatorId,
                createdByName: creatorName,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 2b. Edit Unsubmitted Draft Version (EDIT_RATE_CHART permission)
router.put('/:versionId', authenticate, authorizePermission('EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const versionId = String(req.params.versionId || '').trim();
        const client = await getStrictRateTenantDb(organizationId);
        const existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, rcv.status, rcv.is_approved, rcv.base_rate, rcv.base_fat, rcv.base_snf, rcv.formula_definition
         FROM rate_chart_versions rcv
         JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
         WHERE rcv.id = $1 AND rc.organization_id = $2
         LIMIT 1;`, [versionId, organizationId]);
        if (existing.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Rate chart draft version not found.' });
            return;
        }
        const ver = existing.rows[0];
        if (ver.is_approved || !['DRAFT'].includes(String(ver.status || 'DRAFT').toUpperCase())) {
            res.status(409).json({
                success: false,
                code: 'RATE_CHART_IMMUTABLE',
                error: `Only DRAFT versions can be edited (current status: ${ver.status}). Create a new version instead.`,
            });
            return;
        }
        const body = req.body || {};
        const nextBaseRate = body.baseRatePerLiter !== undefined ? Number(body.baseRatePerLiter) : Number(ver.base_rate);
        const nextBaseFat = body.baseFat !== undefined ? Number(body.baseFat) : Number(ver.base_fat);
        const nextBaseSnf = body.baseSnf !== undefined ? Number(body.baseSnf) : Number(ver.base_snf);
        const existingFormula = ver.formula_definition || {};
        const nextFormula = {
            ...existingFormula,
            ...(body.fatFactor !== undefined ? { fatFactor: Number(body.fatFactor) } : {}),
            ...(body.snfFactor !== undefined ? { snfFactor: Number(body.snfFactor) } : {}),
            ...(body.title ? { versionTitle: body.title } : {}),
        };
        try {
            await client.query(`UPDATE rate_chart_versions
           SET base_rate = $2,
               base_fat = $3,
               base_snf = $4,
               formula_definition = $5::jsonb,
               notes = COALESCE($6, notes),
               updated_at = NOW()
           WHERE id = $1;`, [versionId, nextBaseRate, nextBaseFat, nextBaseSnf, JSON.stringify(nextFormula), body.changeNotes || null]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            await client.query(`UPDATE rate_chart_versions
           SET base_rate = $2,
               base_fat = $3,
               base_snf = $4,
               formula_definition = $5::jsonb
           WHERE id = $1;`, [versionId, nextBaseRate, nextBaseFat, nextBaseSnf, JSON.stringify(nextFormula)]);
        }
        if (Array.isArray(body.cells) && body.cells.length > 0) {
            await client.query(`DELETE FROM rate_chart_cells WHERE rate_chart_version_id = $1;`, [versionId]);
            const updatedCells = body.cells.map((cell) => ({
                fat: Number(cell.fatPercentage ?? cell.fat),
                snf: Number(cell.snfPercentage ?? cell.snf),
                rate: Number(cell.ratePerUnit ?? cell.ratePerLiter ?? cell.rate),
            }));
            await batchInsertRateCells(client, versionId, updatedCells, true);
        }
        res.json({ success: true, message: 'Draft rate chart version updated.', data: { versionId } });
    }
    catch (err) {
        next(err);
    }
});
// 2c. Submit Draft Version for Checker Approval (SUBMIT_RATE_CHART permission)
router.post('/:versionId/submit', authenticate, authorizePermission('SUBMIT_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const versionId = String(req.params.versionId || '').trim();
        const actorId = req.user?.userId;
        const client = await getStrictRateTenantDb(organizationId);
        const existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, rcv.status, rcv.version_number
         FROM rate_chart_versions rcv
         JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
         WHERE rcv.id = $1 AND rc.organization_id = $2
         LIMIT 1;`, [versionId, organizationId]);
        if (existing.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Rate chart version not found.' });
            return;
        }
        const ver = existing.rows[0];
        if (String(ver.status || 'DRAFT').toUpperCase() !== 'DRAFT') {
            res.status(400).json({
                success: false,
                error: `Only DRAFT versions can be submitted for approval (current status: ${ver.status}).`,
            });
            return;
        }
        const mirroredSubmitter = actorId ? await ensureStaffActorInTenantDb(client, organizationId, actorId) : null;
        const safeSubmitterId = mirroredSubmitter?.id || null;
        try {
            await client.query(`UPDATE rate_chart_versions
           SET status = 'SUBMITTED', submitted_by = $2, submitted_at = NOW(), updated_at = NOW()
           WHERE id = $1;`, [versionId, safeSubmitterId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            try {
                await client.query(`UPDATE rate_chart_versions
             SET status = 'SUBMITTED'
             WHERE id = $1;`, [versionId]);
            }
            catch (err2) {
                if (!isMissingSchemaError(err2))
                    throw err2;
            }
        }
        if (safeSubmitterId) {
            await client.query(`INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, new_values)
           VALUES ($1, $2, 'RATE_CHART_VERSION_SUBMITTED', 'RATE_CHART_VERSION', $3, $4::jsonb);`, [organizationId, safeSubmitterId, versionId, JSON.stringify({ versionNumber: ver.version_number })]).catch(() => { });
        }
        res.json({
            success: true,
            message: `Rate chart version v${ver.version_number} submitted for checker approval.`,
            data: { versionId, status: 'SUBMITTED', submittedBy: actorId },
        });
    }
    catch (err) {
        next(err);
    }
});
// 2d. Approve Submitted Version (APPROVE_RATE_CHART permission + STRICT MAKER-CHECKER)
router.post('/:versionId/approve', authenticate, authorizePermission('APPROVE_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const versionId = String(req.params.versionId || '').trim();
        const actorId = req.user?.userId;
        const client = await getStrictRateTenantDb(organizationId);
        let existing;
        try {
            existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, rcv.status, rcv.version_number, rcv.submitted_by, rcv.formula_definition
           FROM rate_chart_versions rcv
           JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
           WHERE rcv.id = $1 AND rc.organization_id = $2
           LIMIT 1;`, [versionId, organizationId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            try {
                existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, rcv.status, rcv.version_number, NULL::uuid AS submitted_by, rcv.formula_definition
             FROM rate_chart_versions rcv
             JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.id = $1 AND rc.organization_id = $2
             LIMIT 1;`, [versionId, organizationId]);
            }
            catch (err2) {
                if (!isMissingSchemaError(err2))
                    throw err2;
                existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, CASE WHEN COALESCE(rcv.is_approved, FALSE) THEN 'APPROVED' ELSE 'DRAFT' END AS status, rcv.version_number, NULL::uuid AS submitted_by, rcv.formula_definition
             FROM rate_chart_versions rcv
             JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.id = $1 AND rc.organization_id = $2
             LIMIT 1;`, [versionId, organizationId]);
            }
        }
        if (existing.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Rate chart version not found.' });
            return;
        }
        const ver = existing.rows[0];
        if (String(ver.status || '').toUpperCase() !== 'SUBMITTED') {
            res.status(400).json({
                success: false,
                error: `Only SUBMITTED rate chart versions can be approved (current status: ${ver.status}).`,
            });
            return;
        }
        const creatorId = ver.formula_definition?.createdBy || null;
        const isSelfMaker = Boolean(actorId && ((ver.submitted_by && ver.submitted_by === actorId) || (creatorId && creatorId === actorId)));
        const checkerCapability = await resolveCheckerCapability(organizationId, actorId, req.user?.role, client);
        if (isSelfMaker && !checkerCapability.canSelfApprove) {
            res.status(403).json({
                success: false,
                code: 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED',
                error: 'Maker-checker violation: another authorized admin/checker must approve this submitted rate chart.',
            });
            return;
        }
        const mirroredApprover = actorId ? await ensureStaffActorInTenantDb(client, organizationId, actorId) : null;
        const safeApproverId = mirroredApprover?.id || null;
        try {
            await client.query(`UPDATE rate_chart_versions
           SET status = 'APPROVED', is_approved = TRUE, approved_by = $2, approved_at = NOW(), updated_at = NOW()
           WHERE id = $1;`, [versionId, safeApproverId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            try {
                await client.query(`UPDATE rate_chart_versions
             SET status = 'APPROVED', is_approved = TRUE, approved_by = $2, approved_at = NOW()
             WHERE id = $1;`, [versionId, safeApproverId]);
            }
            catch (err2) {
                if (!isMissingSchemaError(err2))
                    throw err2;
                await client.query(`UPDATE rate_chart_versions
             SET is_approved = TRUE, approved_by = $2, approved_at = NOW()
             WHERE id = $1;`, [versionId, safeApproverId]);
            }
        }
        const makerCheckerMode = !isSelfMaker
            ? 'INDEPENDENT_CHECKER'
            : checkerCapability.otherCheckersCount === 0
                ? 'SOLE_ADMIN_ALLOWED'
                : 'PRIMARY_ADMIN_OVERRIDE';
        if (safeApproverId) {
            await client.query(`INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, new_values)
           VALUES ($1, $2, 'RATE_CHART_VERSION_APPROVED', 'RATE_CHART_VERSION', $3, $4::jsonb);`, [
                organizationId,
                safeApproverId,
                versionId,
                JSON.stringify({ versionNumber: ver.version_number, makerCheckerMode }),
            ]).catch(() => { });
        }
        res.json({
            success: true,
            message: `Rate chart version v${ver.version_number} approved${makerCheckerMode !== 'INDEPENDENT_CHECKER' ? ' (Primary / Sole Admin authorization)' : ' by checker'}.`,
            data: { versionId, status: 'APPROVED', isApproved: true, approvedBy: safeApproverId, makerCheckerMode },
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Publish / Activate Approved Rate Chart Version (PUBLISH_RATE_CHART permission)
router.post('/:id/activate', authenticate, authorizePermission('PUBLISH_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const paramId = String(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id || '').trim();
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const client = await getStrictRateTenantDb(organizationId);
        const rawPublisherId = req.user?.userId || null;
        const mirroredPublisher = rawPublisherId
            ? await ensureStaffActorInTenantDb(client, organizationId, rawPublisherId)
            : null;
        const safePublisherId = mirroredPublisher?.id || null;
        const requestedVersionId = typeof req.body?.versionId === 'string' && req.body.versionId.trim() ? req.body.versionId.trim() : null;
        const activation = await client.withTransaction(async (tx) => {
            // Resolve either chartId (+ optional versionId) OR direct versionId
            let targetChartId = paramId;
            let versionRow = null;
            if (requestedVersionId) {
                const vRes = await tx.query(`SELECT rcv.*, rc.organization_id, rc.center_id, rc.milk_category
             FROM rate_chart_versions rcv
             JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.id = $1 AND rc.id = $2
             LIMIT 1;`, [requestedVersionId, paramId]);
                if (vRes.rows.length > 0) {
                    versionRow = vRes.rows[0];
                }
            }
            if (!versionRow) {
                // Check if paramId itself is a versionId
                const directVersionRes = await tx.query(`SELECT rcv.*, rc.organization_id, rc.center_id, rc.milk_category
             FROM rate_chart_versions rcv
             JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.id = $1
             LIMIT 1;`, [paramId]);
                if (directVersionRes.rows.length > 0) {
                    versionRow = directVersionRes.rows[0];
                    targetChartId = versionRow.rate_chart_id;
                }
            }
            if (!versionRow) {
                const chartRes = await tx.query(`SELECT id, organization_id, center_id, milk_category FROM rate_charts WHERE id = $1 LIMIT 1;`, [paramId]);
                if (chartRes.rows.length === 0) {
                    return { notFound: true };
                }
                if (chartRes.rows[0].organization_id !== organizationId && req.user?.role !== 'SUPER_ADMIN') {
                    return { forbidden: true };
                }
                const latestApproved = await tx.query(`SELECT rcv.*, rc.organization_id, rc.center_id, rc.milk_category
             FROM rate_chart_versions rcv
             JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.rate_chart_id = $1
             ORDER BY (CASE WHEN rcv.status = 'APPROVED' THEN 0 ELSE 1 END), rcv.version_number DESC
             LIMIT 1;`, [paramId]);
                if (latestApproved.rows.length === 0) {
                    return { noVersion: true };
                }
                versionRow = latestApproved.rows[0];
            }
            if (versionRow.organization_id && versionRow.organization_id !== organizationId && req.user?.role !== 'SUPER_ADMIN') {
                return { forbidden: true };
            }
            const currentStatus = String(versionRow.status || '').toUpperCase();
            if (currentStatus !== 'APPROVED' && !versionRow.is_approved) {
                return { approvalRequired: true, currentStatus };
            }
            // Update pricing_type cleanly from formula metadata when activating
            const formula = versionRow.formula_definition;
            const desiredPricingType = formula?.pricingType ||
                (formula?.fatFactor !== undefined && formula?.fatFactor !== null && formula?.snfFactor !== undefined && formula?.snfFactor !== null
                    ? 'TWO_AXIS_FORMULA'
                    : null);
            if (desiredPricingType) {
                await tx.query(`UPDATE rate_charts SET pricing_type = $2 WHERE id = $1;`, [targetChartId, desiredPricingType]);
            }
            if (formula?.versionTitle && String(formula.versionTitle).trim()) {
                await tx.query(`UPDATE rate_charts SET name = $2 WHERE id = $1;`, [targetChartId, String(formula.versionTitle).trim()]);
            }
            // Deactivate sibling active charts for same org + category + center scope
            if (versionRow.center_id) {
                await tx.query(`UPDATE rate_charts SET is_active = FALSE WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 AND id <> $4;`, [versionRow.organization_id, versionRow.milk_category, versionRow.center_id, targetChartId]);
            }
            else {
                await tx.query(`UPDATE rate_charts SET is_active = FALSE WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL AND id <> $3;`, [versionRow.organization_id, versionRow.milk_category, targetChartId]);
            }
            await tx.query(`UPDATE rate_charts SET is_active = TRUE WHERE id = $1;`, [targetChartId]);
            await tx.query(`UPDATE rate_chart_versions
           SET status = 'SUPERSEDED', updated_at = NOW()
           WHERE rate_chart_id = $1 AND id <> $2 AND status IN ('PUBLISHED', 'APPROVED');`, [targetChartId, versionRow.id]).catch(() => { });
            await tx.query(`UPDATE rate_chart_versions
           SET is_approved = TRUE,
               status = 'PUBLISHED',
               published_by = COALESCE($2, published_by),
               published_at = NOW(),
               updated_at = NOW()
           WHERE id = $1;`, [versionRow.id, safePublisherId]).catch(async () => tx.query(`UPDATE rate_chart_versions SET is_approved = TRUE WHERE id = $1;`, [versionRow.id]));
            await tx.query(`INSERT INTO sync_events (id, organization_id, center_id, entity_type, entity_id, action, payload)
           VALUES ($1, $2, $3, 'RATE_CHART', $4, 'UPDATE', $5::jsonb);`, [
                crypto.randomUUID(),
                organizationId,
                versionRow.center_id || null,
                versionRow.id,
                JSON.stringify({ chartId: targetChartId, versionNumber: versionRow.version_number, milkCategory: versionRow.milk_category }),
            ]).catch(() => { });
            if (safePublisherId) {
                await tx.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
             VALUES ($1, $2, $3, 'RATE_CHART_VERSION_PUBLISHED', 'RATE_CHART_VERSION', $4, $5::jsonb);`, [
                    organizationId,
                    versionRow.center_id || null,
                    safePublisherId,
                    versionRow.id,
                    JSON.stringify({ chartId: targetChartId, versionNumber: versionRow.version_number }),
                ]).catch(() => { });
            }
            return {
                notFound: false,
                forbidden: false,
                noVersion: false,
                approvalRequired: false,
                chartId: targetChartId,
                versionId: versionRow.id,
                versionNumber: versionRow.version_number,
            };
        });
        if (activation.notFound) {
            res.status(404).json({ success: false, error: 'Rate chart or version not found.' });
            return;
        }
        if (activation.forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy rate chart activation blocked.' });
            return;
        }
        if (activation.noVersion) {
            res.status(404).json({ success: false, error: 'No rate chart version exists to activate.' });
            return;
        }
        if (activation.approvalRequired) {
            res.status(400).json({
                success: false,
                code: 'APPROVAL_REQUIRED_BEFORE_PUBLISH',
                error: `Rate chart version must be submitted and approved by a checker before publishing (current status: ${activation.currentStatus}).`,
            });
            return;
        }
        res.json({
            success: true,
            message: `Rate chart version v${activation.versionNumber} published successfully`,
            data: {
                chartId: activation.chartId,
                versionId: activation.versionId,
                versionNumber: activation.versionNumber,
                status: 'PUBLISHED',
                isApproved: true,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 4. Rate Preview Calculation Endpoint (Pure Calculation, Zero Financial Mutation)
router.post('/preview', authenticate, authorizePermission('VIEW_RATE_CHARTS', 'rate_charts:read', 'policies:rate_read', 'collections:view_all', 'collections:intake'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const { milkCategory, fatPercentage, fat, snfPercentage, snf, weightLiters, volume, centerId, businessDate } = req.body || {};
        if (milkCategory !== 'COW' && milkCategory !== 'BUFFALO') {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'Explicit milkCategory (COW or BUFFALO) is required.' });
            return;
        }
        const rawFat = fatPercentage ?? fat;
        const rawSnf = snfPercentage ?? snf;
        const rawVol = weightLiters ?? volume;
        if (rawFat === undefined || rawFat === null || rawSnf === undefined || rawSnf === null || rawVol === undefined || rawVol === null) {
            res.status(400).json({
                success: false,
                code: 'INVALID_RATE_PREVIEW_INPUT',
                error: 'Explicit fatPercentage (or fat), snfPercentage (or snf), and weightLiters (or volume) are required.',
            });
            return;
        }
        const effFat = Number(rawFat);
        const effSnf = Number(rawSnf);
        const effVol = Number(rawVol);
        if (!Number.isFinite(effFat) || effFat < 2.0 || effFat > 15.0) {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'Fat percentage must be a finite number between 2.0% and 15.0%.' });
            return;
        }
        if (!Number.isFinite(effSnf) || effSnf < 5.0 || effSnf > 12.0) {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'SNF percentage must be a finite number between 5.0% and 12.0%.' });
            return;
        }
        if (!Number.isFinite(effVol) || effVol <= 0) {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'Milk weightLiters/volume must be a finite positive number.' });
            return;
        }
        const requestedCenterId = typeof centerId === 'string' && centerId.trim()
            ? centerId.trim()
            : (req.user?.centerId || '');
        const targetCenterId = requestedCenterId === SYNTHETIC_FALLBACK_CENTER_ID ? '' : requestedCenterId;
        const dairyTz = await resolveDairyTimezone(organizationId, targetCenterId);
        const evalDate = typeof businessDate === 'string' && businessDate.trim()
            ? businessDate.trim()
            : formatDateInTimeZone(new Date(), dairyTz);
        const activeChart = await rateChartRepo.getActiveRateChart(targetCenterId, organizationId, milkCategory, evalDate);
        const calculation = await financialPolicyResolutionService.calculateAuthoritativePrice({
            rateChart: activeChart,
            milkCategory,
            weightLiters: effVol,
            fatPercentage: effFat,
            snfPercentage: effSnf,
            businessDate: evalDate,
        });
        res.json({
            success: true,
            data: {
                milkCategory,
                rateChartVersionId: activeChart.versionId,
                rateChartVersion: activeChart.version,
                fatPercentage: effFat,
                snfPercentage: effSnf,
                weightLiters: effVol,
                ratePerLiter: calculation.ratePerLiter,
                totalPayable: calculation.totalAmount,
                snapshot: calculation.snapshot,
                isPreview: true,
            },
        });
    }
    catch (err) {
        next(err);
    }
});
export const rateChartsRoutes = router;
//# sourceMappingURL=rate-charts.routes.js.map