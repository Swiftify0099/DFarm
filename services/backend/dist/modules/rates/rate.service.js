// ==============================================================================
// DFARM - SMART DAIRY MANAGEMENT SYSTEM
// MILK RATE MANAGEMENT BUSINESS SERVICE (BACKEND AUTHORITATIVE)
// ==============================================================================
import { AppError } from '../../shared/errors/app-error.js';
import { isMissingSchemaError } from '../../shared/errors/postgres-error.js';
import { formatDateInTimeZone, resolveRateChartAxesMode, validateMeasurementCaptureAgainstConfig, validateCategoryPricingMeasurements, toPaiseHalfUp, } from '@dfarm/shared-types';
import { validateRateMatrix } from '@dfarm/shared-validation';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { financialPolicyResolutionService, } from '../../domain/services/FinancialPolicyResolutionService.js';
import { RateChart } from '../../domain/entities/RateChart.js';
import { dairyMeasurementConfigService } from '../../application/services/DairyMeasurementConfigService.js';
import { getTimeZoneDayBounds, resolveDairyTimezone } from '../../application/services/DairyTimeService.js';
async function getTenantRateDb(organizationId) {
    return tenantDbManager.getStrictTenantDb(organizationId);
}
export class RateService {
    /**
     * List rate charts with center scope, version counts, and active version info.
     */
    static async listRateCharts(organizationId, centerId, milkCategory) {
        const client = await getTenantRateDb(organizationId);
        const params = [organizationId];
        let filterSql = '';
        if (centerId) {
            params.push(centerId);
            filterSql += ` AND (rc.center_id = $${params.length} OR rc.center_id IS NULL)`;
        }
        if (milkCategory) {
            params.push(milkCategory);
            filterSql += ` AND rc.milk_category = $${params.length}`;
        }
        let res;
        try {
            res = await client.query(`SELECT rc.id, rc.organization_id, rc.center_id, rc.name, rc.milk_category,
                rc.pricing_type, rc.axes_mode, rc.is_active, rc.created_at,
                CASE WHEN rc.center_id IS NULL THEN 'ORGANIZATION_WIDE' ELSE 'CENTER_SPECIFIC' END as center_scope,
                COUNT(rcv.id)::int as versions_count
         FROM rate_charts rc
         LEFT JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
         WHERE rc.organization_id = $1${filterSql}
         GROUP BY rc.id ORDER BY rc.center_id NULLS FIRST, rc.name ASC;`, params);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            res = await client.query(`SELECT rc.id, rc.organization_id, rc.center_id, rc.name, rc.milk_category,
                rc.pricing_type, NULL::varchar AS axes_mode, rc.is_active, rc.created_at,
                CASE WHEN rc.center_id IS NULL THEN 'ORGANIZATION_WIDE' ELSE 'CENTER_SPECIFIC' END as center_scope,
                COUNT(rcv.id)::int as versions_count
         FROM rate_charts rc
         LEFT JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
         WHERE rc.organization_id = $1${filterSql}
         GROUP BY rc.id ORDER BY rc.center_id NULLS FIRST, rc.name ASC;`, params);
        }
        return res.rows.map(r => ({
            id: r.id,
            organizationId: r.organization_id,
            centerId: r.center_id,
            name: r.name,
            milkCategory: r.milk_category,
            pricingType: r.pricing_type,
            ...(r.axes_mode ? { axesMode: r.axes_mode } : {}),
            centerScope: r.center_scope,
            isActive: r.is_active,
            createdAt: r.created_at.toISOString(),
            versionsCount: r.versions_count,
        }));
    }
    /**
     * Get single rate chart by ID.
     */
    static async getRateChartById(rateChartId, organizationId) {
        const client = await getTenantRateDb(organizationId);
        let res;
        try {
            res = await client.query(`SELECT rc.id, rc.organization_id, rc.center_id, rc.name, rc.milk_category,
                rc.pricing_type, rc.axes_mode, rc.is_active, rc.created_at,
                CASE WHEN rc.center_id IS NULL THEN 'ORGANIZATION_WIDE' ELSE 'CENTER_SPECIFIC' END as center_scope
         FROM rate_charts rc
         WHERE rc.id = $1 AND rc.organization_id = $2;`, [rateChartId, organizationId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            res = await client.query(`SELECT rc.id, rc.organization_id, rc.center_id, rc.name, rc.milk_category,
                rc.pricing_type, NULL::varchar AS axes_mode, rc.is_active, rc.created_at,
                CASE WHEN rc.center_id IS NULL THEN 'ORGANIZATION_WIDE' ELSE 'CENTER_SPECIFIC' END as center_scope
         FROM rate_charts rc
         WHERE rc.id = $1 AND rc.organization_id = $2;`, [rateChartId, organizationId]);
        }
        if (res.rows.length === 0) {
            throw new AppError(`Rate chart ${rateChartId} not found`, 404, 'RATE_CHART_NOT_FOUND');
        }
        const r = res.rows[0];
        return {
            id: r.id,
            organizationId: r.organization_id,
            centerId: r.center_id,
            name: r.name,
            milkCategory: r.milk_category,
            pricingType: r.pricing_type,
            ...(r.axes_mode ? { axesMode: r.axes_mode } : {}),
            centerScope: r.center_scope,
            isActive: r.is_active,
            createdAt: r.created_at.toISOString(),
        };
    }
    /**
     * Create a new rate chart.
     */
    static async createRateChart(organizationId, dto, createdBy) {
        // Explicit discriminated scope validation: FAIL CLOSED
        let resolvedCenterId = null;
        if (dto.centerScope === 'CENTER_SPECIFIC') {
            if (!dto.centerId || !dto.centerId.trim()) {
                throw new AppError('CENTER_SPECIFIC rate chart scope requires a valid centerId', 400, 'INVALID_RATE_CHART_SCOPE');
            }
            resolvedCenterId = dto.centerId.trim();
        }
        else if (dto.centerScope === 'ORGANIZATION_WIDE') {
            if (dto.centerId && dto.centerId.trim()) {
                throw new AppError('ORGANIZATION_WIDE rate chart cannot specify a centerId', 400, 'INVALID_RATE_CHART_SCOPE');
            }
            resolvedCenterId = null;
        }
        else if (dto.centerId && dto.centerId.trim()) {
            // Explicit centerId without centerScope resolves strictly to CENTER_SPECIFIC
            resolvedCenterId = dto.centerId.trim();
        }
        else {
            // Missing centerId must NEVER automatically become organization-wide scope
            throw new AppError('Missing centerId requires explicit centerScope: ORGANIZATION_WIDE', 400, 'INVALID_RATE_CHART_SCOPE');
        }
        const resolvedAxesMode = dto.axesMode === 'FAT_ONLY' || dto.axesMode === 'FAT_SNF' || dto.axesMode === 'FAT_SNF_DEGREE'
            ? dto.axesMode
            : 'FAT_SNF';
        const client = await getTenantRateDb(organizationId);
        let res;
        try {
            res = await client.query(`INSERT INTO rate_charts (organization_id, center_id, name, milk_category, pricing_type, axes_mode, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE)
         RETURNING id, organization_id, center_id, name, milk_category, pricing_type, axes_mode, is_active, created_at;`, [
                organizationId,
                resolvedCenterId,
                dto.name.trim(),
                dto.milkCategory,
                dto.pricingType || 'GRID',
                resolvedAxesMode,
            ]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            res = await client.query(`INSERT INTO rate_charts (organization_id, center_id, name, milk_category, pricing_type, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         RETURNING id, organization_id, center_id, name, milk_category, pricing_type, NULL::varchar AS axes_mode, is_active, created_at;`, [
                organizationId,
                resolvedCenterId,
                dto.name.trim(),
                dto.milkCategory,
                dto.pricingType || 'GRID',
            ]);
        }
        const r = res.rows[0];
        // Audit log
        await client.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
       VALUES ($1, $2, $3, 'RATE_CHART_CREATED', 'RATE_CHART', $4, $5);`, [
            organizationId,
            resolvedCenterId,
            createdBy,
            r.id,
            JSON.stringify({ name: r.name, milkCategory: r.milk_category, centerId: r.center_id, axesMode: r.axes_mode || resolvedAxesMode }),
        ]);
        return {
            id: r.id,
            organizationId: r.organization_id,
            centerId: r.center_id,
            name: r.name,
            milkCategory: r.milk_category,
            pricingType: r.pricing_type,
            axesMode: (r.axes_mode || resolvedAxesMode),
            centerScope: r.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
            isActive: r.is_active,
            createdAt: r.created_at.toISOString(),
        };
    }
    /**
     * List versions of a rate chart.
     */
    static async listRateChartVersions(rateChartId, organizationId) {
        // Verify chart belongs to organization
        await this.getRateChartById(rateChartId, organizationId);
        const client = await getTenantRateDb(organizationId);
        const res = await client.query(`SELECT rcv.id, rcv.rate_chart_id, rcv.version_number, rcv.status,
              rcv.effective_from, rcv.effective_to, rcv.pricing_unit, rcv.measurement_unit,
              rcv.fat_min, rcv.fat_max, rcv.snf_min, rcv.snf_max,
              rcv.is_approved, rcv.approved_by, rcv.approved_at,
              rcv.submitted_by, rcv.submitted_at, rcv.published_by, rcv.published_at,
              rcv.notes, rcv.created_at, rcv.updated_at,
              COUNT(rcc.id)::int as cell_count
       FROM rate_chart_versions rcv
       LEFT JOIN rate_chart_cells rcc ON rcc.rate_chart_version_id = rcv.id
       WHERE rcv.rate_chart_id = $1
       GROUP BY rcv.id
       ORDER BY rcv.version_number DESC;`, [rateChartId]);
        return res.rows.map(r => ({
            id: r.id,
            rateChartId: r.rate_chart_id,
            versionNumber: r.version_number,
            status: r.status,
            effectiveFrom: r.effective_from.toISOString(),
            effectiveTo: r.effective_to ? r.effective_to.toISOString() : null,
            pricingUnit: r.pricing_unit,
            measurementUnit: r.measurement_unit,
            fatMin: r.fat_min ? Number(r.fat_min) : null,
            fatMax: r.fat_max ? Number(r.fat_max) : null,
            snfMin: r.snf_min ? Number(r.snf_min) : null,
            snfMax: r.snf_max ? Number(r.snf_max) : null,
            isApproved: r.is_approved,
            approvedBy: r.approved_by,
            approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
            submittedBy: r.submitted_by,
            submittedAt: r.submitted_at ? r.submitted_at.toISOString() : null,
            publishedBy: r.published_by,
            publishedAt: r.published_at ? r.published_at.toISOString() : null,
            notes: r.notes,
            cellCount: r.cell_count,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
        }));
    }
    /**
     * Get single rate chart version with its complete cell matrix.
     */
    static async getRateChartVersion(rateChartId, versionId, organizationId) {
        await this.getRateChartById(rateChartId, organizationId);
        const client = await getTenantRateDb(organizationId);
        const vRes = await client.query(`SELECT rcv.*
       FROM rate_chart_versions rcv
       WHERE rcv.id = $1 AND rcv.rate_chart_id = $2;`, [versionId, rateChartId]);
        if (vRes.rows.length === 0) {
            throw new AppError(`Rate chart version ${versionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
        }
        const r = vRes.rows[0];
        // Fetch cells
        const cellRes = await client.query(`SELECT id, rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit
       FROM rate_chart_cells
       WHERE rate_chart_version_id = $1
       ORDER BY fat_percentage ASC, snf_percentage ASC;`, [versionId]);
        const cells = cellRes.rows.map(c => ({
            id: c.id,
            rateChartVersionId: c.rate_chart_version_id,
            fatPercentage: Number(c.fat_percentage),
            snfPercentage: Number(c.snf_percentage),
            ratePerUnit: Number(c.rate_per_unit),
        }));
        return {
            id: r.id,
            rateChartId: r.rate_chart_id,
            versionNumber: r.version_number,
            status: r.status,
            effectiveFrom: r.effective_from.toISOString(),
            effectiveTo: r.effective_to ? r.effective_to.toISOString() : null,
            pricingUnit: r.pricing_unit,
            measurementUnit: r.measurement_unit,
            fatMin: r.fat_min ? Number(r.fat_min) : null,
            fatMax: r.fat_max ? Number(r.fat_max) : null,
            snfMin: r.snf_min ? Number(r.snf_min) : null,
            snfMax: r.snf_max ? Number(r.snf_max) : null,
            isApproved: r.is_approved,
            approvedBy: r.approved_by,
            approvedAt: r.approved_at ? r.approved_at.toISOString() : null,
            submittedBy: r.submitted_by,
            submittedAt: r.submitted_at ? r.submitted_at.toISOString() : null,
            publishedBy: r.published_by,
            publishedAt: r.published_at ? r.published_at.toISOString() : null,
            notes: r.notes,
            cellCount: cells.length,
            cells,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
        };
    }
    /**
     * Create a new version for a rate chart. Starts in DRAFT status.
     */
    static async createRateChartVersion(rateChartId, organizationId, dto, createdBy) {
        const chart = await this.getRateChartById(rateChartId, organizationId);
        const resolvedAxesMode = dto.axesMode === 'FAT_ONLY' || dto.axesMode === 'FAT_SNF' || dto.axesMode === 'FAT_SNF_DEGREE'
            ? dto.axesMode
            : (chart.axesMode || 'FAT_SNF');
        const formulaJson = JSON.stringify({ axesMode: resolvedAxesMode });
        const client = await getTenantRateDb(organizationId);
        // Calculate next version number
        const numRes = await client.query(`SELECT COALESCE(MAX(version_number), 0) + 1 as next_version
       FROM rate_chart_versions
       WHERE rate_chart_id = $1;`, [rateChartId]);
        const nextVersionNumber = numRes.rows[0].next_version;
        const snfMinVal = resolvedAxesMode === 'FAT_ONLY' ? null : (dto.snfMin ?? null);
        const snfMaxVal = resolvedAxesMode === 'FAT_ONLY' ? null : (dto.snfMax ?? null);
        let res;
        try {
            res = await client.query(`INSERT INTO rate_chart_versions (
           rate_chart_id, version_number, status, effective_from, effective_to,
           pricing_unit, measurement_unit, fat_min, fat_max, snf_min, snf_max,
           axes_mode, formula_definition, is_approved, notes, created_at, updated_at
         ) VALUES ($1, $2, 'DRAFT', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, FALSE, $13, NOW(), NOW())
         RETURNING *;`, [
                rateChartId,
                nextVersionNumber,
                dto.effectiveFrom,
                dto.effectiveTo || null,
                dto.pricingUnit || 'PER_KG',
                dto.measurementUnit || 'KG',
                dto.fatMin ?? null,
                dto.fatMax ?? null,
                snfMinVal,
                snfMaxVal,
                resolvedAxesMode,
                formulaJson,
                dto.notes || null,
            ]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            res = await client.query(`INSERT INTO rate_chart_versions (
           rate_chart_id, version_number, status, effective_from, effective_to,
           pricing_unit, measurement_unit, fat_min, fat_max, snf_min, snf_max,
           is_approved, notes, created_at, updated_at
         ) VALUES ($1, $2, 'DRAFT', $3, $4, $5, $6, $7, $8, $9, $10, FALSE, $11, NOW(), NOW())
         RETURNING *;`, [
                rateChartId,
                nextVersionNumber,
                dto.effectiveFrom,
                dto.effectiveTo || null,
                dto.pricingUnit || 'PER_KG',
                dto.measurementUnit || 'KG',
                dto.fatMin ?? null,
                dto.fatMax ?? null,
                snfMinVal,
                snfMaxVal,
                dto.notes || null,
            ]);
        }
        const r = res.rows[0];
        // Audit log
        await client.query(`INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, new_values)
       VALUES ($1, $2, 'RATE_CHART_VERSION_CREATED', 'RATE_CHART_VERSION', $3, $4);`, [
            organizationId,
            createdBy,
            r.id,
            JSON.stringify({ rateChartId, versionNumber: nextVersionNumber, effectiveFrom: dto.effectiveFrom }),
        ]);
        return {
            id: r.id,
            rateChartId: r.rate_chart_id,
            versionNumber: r.version_number,
            status: 'DRAFT',
            effectiveFrom: r.effective_from.toISOString(),
            effectiveTo: r.effective_to ? r.effective_to.toISOString() : null,
            pricingUnit: r.pricing_unit,
            measurementUnit: r.measurement_unit,
            isApproved: false,
            notes: r.notes,
            cellCount: 0,
            cells: [],
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
        };
    }
    /**
     * Configure matrix cells for a DRAFT version.
     * STRICT IMMUTABILITY: Cannot modify an already PUBLISHED version!
     */
    static async queryRateCellsWithFallback(client, versionId) {
        let cellsRes;
        try {
            cellsRes = await client.query(`SELECT fat_percentage, snf_percentage, degree_percentage, rate_per_unit
         FROM rate_chart_cells
         WHERE rate_chart_version_id = $1
         ORDER BY fat_percentage ASC, snf_percentage ASC NULLS FIRST, degree_percentage ASC NULLS FIRST;`, [versionId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            cellsRes = await client.query(`SELECT fat_percentage, snf_percentage, NULL::numeric AS degree_percentage, rate_per_unit
         FROM rate_chart_cells
         WHERE rate_chart_version_id = $1
         ORDER BY fat_percentage ASC, snf_percentage ASC;`, [versionId]);
        }
        return (cellsRes.rows || []).map((c) => ({
            fat: Number(c.fat_percentage),
            snf: c.snf_percentage !== null && c.snf_percentage !== undefined ? Number(c.snf_percentage) : null,
            degree: c.degree_percentage !== null && c.degree_percentage !== undefined ? Number(c.degree_percentage) : null,
            ratePerLiter: Number(c.rate_per_unit),
        }));
    }
    static async queryVersionWithChartFallback(client, whereAndOrderClause, params) {
        try {
            return await client.query(`SELECT rcv.*, rc.organization_id, rc.center_id, rc.milk_category, rc.pricing_type, rc.axes_mode AS chart_axes_mode, rc.name AS chart_name
         FROM rate_chart_versions rcv
         JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
         ${whereAndOrderClause};`, params);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            return client.query(`SELECT rcv.*, rc.organization_id, rc.center_id, rc.milk_category, rc.pricing_type, NULL::varchar AS chart_axes_mode, rc.name AS chart_name
         FROM rate_chart_versions rcv
         JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
         ${whereAndOrderClause};`, params);
        }
    }
    static buildRateChartEntity(row, cells) {
        const formula = row.formula_definition || {};
        const validPricingTypes = new Set(['GRID', 'TWO_AXIS_FORMULA', 'TOTAL_SOLIDS_FORMULA', 'FORMULA']);
        const pricingType = validPricingTypes.has(formula.pricingType)
            ? formula.pricingType
            : validPricingTypes.has(row.pricing_type)
                ? row.pricing_type
                : 'FORMULA';
        const axesMode = row.axes_mode ||
            row.version_axes_mode ||
            row.chart_axes_mode ||
            formula.axesMode ||
            'FAT_SNF';
        return new RateChart({
            id: row.rate_chart_id || row.chart_id || row.id,
            organizationId: row.organization_id,
            centerId: row.center_id || null,
            name: row.chart_name || row.name || 'Rate Chart',
            milkCategory: row.milk_category,
            pricingType,
            axesMode,
            version: Number(row.version_number || 1),
            versionId: row.version_id || row.id,
            baseRatePerLiter: row.base_rate !== null && row.base_rate !== undefined && Number.isFinite(Number(row.base_rate))
                ? Number(row.base_rate)
                : (cells[0]?.ratePerLiter ?? 0),
            baseFat: row.base_fat !== null && row.base_fat !== undefined ? Number(row.base_fat) : undefined,
            baseSnf: row.base_snf !== null && row.base_snf !== undefined ? Number(row.base_snf) : undefined,
            baseDegree: formula.baseDegree !== null && formula.baseDegree !== undefined ? Number(formula.baseDegree) : undefined,
            fatFactor: formula.fatFactor !== null && formula.fatFactor !== undefined ? Number(formula.fatFactor) : undefined,
            snfFactor: formula.snfFactor !== null && formula.snfFactor !== undefined ? Number(formula.snfFactor) : undefined,
            degreeFactor: formula.degreeFactor !== null && formula.degreeFactor !== undefined
                ? Number(formula.degreeFactor)
                : undefined,
            fatMin: row.fat_min !== null && row.fat_min !== undefined ? Number(row.fat_min) : null,
            fatMax: row.fat_max !== null && row.fat_max !== undefined ? Number(row.fat_max) : null,
            snfMin: row.snf_min !== null && row.snf_min !== undefined ? Number(row.snf_min) : null,
            snfMax: row.snf_max !== null && row.snf_max !== undefined ? Number(row.snf_max) : null,
            degreeMin: row.degree_min !== null && row.degree_min !== undefined ? Number(row.degree_min) : null,
            degreeMax: row.degree_max !== null && row.degree_max !== undefined ? Number(row.degree_max) : null,
            cells,
            isActive: true,
            effectiveFrom: row.effective_from instanceof Date ? row.effective_from.toISOString() : String(row.effective_from || ''),
        });
    }
    static async updateMatrixCells(rateChartId, versionId, organizationId, cells, updatedBy) {
        const chart = await this.getRateChartById(rateChartId, organizationId);
        const tenantDb = await getTenantRateDb(organizationId);
        let vRes;
        try {
            vRes = await tenantDb.query(`SELECT id, status, version_number, axes_mode FROM rate_chart_versions WHERE id = $1 AND rate_chart_id = $2;`, [versionId, rateChartId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            vRes = await tenantDb.query(`SELECT id, status, version_number, NULL::varchar AS axes_mode FROM rate_chart_versions WHERE id = $1 AND rate_chart_id = $2;`, [versionId, rateChartId]);
        }
        if (vRes.rows.length === 0) {
            throw new AppError(`Rate chart version ${versionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
        }
        const version = vRes.rows[0];
        // Immutability Check: published charts cannot be modified
        if (['PUBLISHED', 'SUPERSEDED', 'ARCHIVED'].includes(version.status)) {
            throw new AppError(`RATE_CHART_IMMUTABLE: Cannot modify cells in a ${version.status} rate chart version. Create a new version instead.`, 400, 'RATE_CHART_IMMUTABLE');
        }
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, chart.centerId || null);
        const explicitOrInferred = resolveRateChartAxesMode({
            chartId: chart.id,
            versionId,
            versionNumber: version.version_number,
            milkCategory: chart.milkCategory,
            axesMode: version.axes_mode || chart.axesMode,
            pricingType: chart.pricingType,
            cells: cells.map((c) => ({
                fat: c.fatPercentage,
                snf: c.snfPercentage ?? null,
                degree: c.degreePercentage ?? null,
            })),
        });
        const axesMode = explicitOrInferred.axesMode || 'FAT_SNF';
        // Validate cells using shared validation engine
        const validation = validateRateMatrix(cells, chart.milkCategory, axesMode, {
            fatMin: measurementConfig.fatMin,
            fatMax: measurementConfig.fatMax,
            snfMin: measurementConfig.snfMin,
            snfMax: measurementConfig.snfMax,
            degreeMin: measurementConfig.degreeMin,
            degreeMax: measurementConfig.degreeMax,
        });
        if (!validation.isValid) {
            throw new AppError(`Matrix validation failed: ${validation.errors.join('; ')}`, 400, 'MATRIX_VALIDATION_FAILED');
        }
        return tenantDb.withTransaction(async (client) => {
            await client.query('DELETE FROM rate_chart_cells WHERE rate_chart_version_id = $1;', [versionId]);
            const hasDegreeColRes = await client.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'rate_chart_cells' AND column_name = 'degree_percentage' LIMIT 1;`);
            const hasDegreeCol = hasDegreeColRes.rows.length > 0;
            for (const cell of cells) {
                const snfVal = axesMode === 'FAT_ONLY' ? null : (cell.snfPercentage ?? null);
                if (hasDegreeCol) {
                    const degreeVal = axesMode === 'FAT_SNF_DEGREE' ? (cell.degreePercentage ?? null) : null;
                    await client.query(`INSERT INTO rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, degree_percentage, rate_per_unit)
             VALUES ($1, $2, $3, $4, $5);`, [versionId, cell.fatPercentage, snfVal, degreeVal, cell.ratePerUnit]);
                }
                else {
                    await client.query(`INSERT INTO rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
             VALUES ($1, $2, $3, $4);`, [versionId, cell.fatPercentage, snfVal ?? 0, cell.ratePerUnit]);
                }
            }
            await client.query('UPDATE rate_chart_versions SET updated_at = NOW() WHERE id = $1;', [versionId]);
            await client.query(`INSERT INTO audit_logs (organization_id, user_id, action, entity_type, entity_id, new_values)
         VALUES ($1, $2, 'RATE_CHART_MATRIX_UPDATED', 'RATE_CHART_VERSION', $3, $4);`, [
                organizationId,
                updatedBy,
                versionId,
                JSON.stringify({ cellCount: cells.length, versionNumber: version.version_number, axesMode }),
            ]);
            return {
                versionId,
                cellCount: cells.length,
                isValid: true,
            };
        });
    }
    /**
     * Preview calculation against a specific version (DRAFT or published) using authoritative pricing engine.
     */
    static async previewCalculation(rateChartId, versionId, dto, organizationId) {
        if (!organizationId) {
            throw new AppError('Organization context required for rate preview calculation', 400, 'MISSING_ORGANIZATION_ID');
        }
        await this.getRateChartById(rateChartId, organizationId);
        const client = await getTenantRateDb(organizationId);
        const vRes = await this.queryVersionWithChartFallback(client, `WHERE rcv.id = $1 AND rcv.rate_chart_id = $2 AND rc.organization_id = $3`, [versionId, rateChartId, organizationId]);
        if (vRes.rows.length === 0) {
            throw new AppError(`Rate chart version ${versionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
        }
        const versionRow = vRes.rows[0];
        const cells = await this.queryRateCellsWithFallback(client, versionId);
        const rateChart = this.buildRateChartEntity(versionRow, cells);
        const dairyTz = await resolveDairyTimezone(organizationId, versionRow.center_id);
        const bizDate = formatDateInTimeZone(new Date(), dairyTz);
        const { ratePerLiter, totalAmount, snapshot } = await financialPolicyResolutionService.calculateAuthoritativePrice({
            rateChart,
            milkCategory: versionRow.milk_category,
            weightLiters: dto.netWeight,
            fatPercentage: dto.fat,
            snfPercentage: dto.snf ?? null,
            degreeValue: dto.degree ?? null,
            businessDate: bizDate,
        });
        return {
            versionId,
            fat: snapshot.rawFat,
            snf: snapshot.rawSnf,
            degree: snapshot.rawDegree ?? null,
            netWeight: dto.netWeight,
            measurementUnit: dto.measurementUnit || versionRow.measurement_unit || 'LITERS',
            pricingUnit: versionRow.pricing_unit || 'PER_LITER',
            appliedRate: ratePerLiter,
            totalAmount,
            calculationRule: snapshot.calculationRule,
            roundingMode: snapshot.roundingMode,
        };
    }
    /**
     * Submit version for approval (transitions DRAFT -> SUBMITTED).
     */
    static async submitForApproval(rateChartId, versionId, organizationId, submittedBy) {
        await this.getRateChartById(rateChartId, organizationId);
        const client = await getTenantRateDb(organizationId);
        const vRes = await client.query(`SELECT rcv.*, COUNT(rcc.id)::int as cell_count
       FROM rate_chart_versions rcv
       LEFT JOIN rate_chart_cells rcc ON rcc.rate_chart_version_id = rcv.id
       WHERE rcv.id = $1 AND rcv.rate_chart_id = $2
       GROUP BY rcv.id;`, [versionId, rateChartId]);
        if (vRes.rows.length === 0) {
            throw new AppError(`Rate chart version ${versionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
        }
        const version = vRes.rows[0];
        if (version.status !== 'DRAFT') {
            throw new AppError(`Only DRAFT versions can be submitted for approval (current status: ${version.status})`, 400, 'INVALID_STATUS_TRANSITION');
        }
        if (version.cell_count === 0) {
            throw new AppError('Cannot submit a rate chart version with 0 matrix cells for approval', 400, 'EMPTY_RATE_MATRIX');
        }
        const updateRes = await client.query(`UPDATE rate_chart_versions
       SET status = 'SUBMITTED',
           submitted_by = $1,
           submitted_at = NOW(),
           updated_at = NOW()
       WHERE id = $2
       RETURNING *;`, [submittedBy, versionId]);
        const r = updateRes.rows[0];
        return {
            id: r.id,
            rateChartId: r.rate_chart_id,
            versionNumber: r.version_number,
            status: 'SUBMITTED',
            effectiveFrom: r.effective_from.toISOString(),
            effectiveTo: r.effective_to ? r.effective_to.toISOString() : null,
            pricingUnit: r.pricing_unit,
            measurementUnit: r.measurement_unit,
            isApproved: false,
            submittedBy: r.submitted_by,
            submittedAt: r.submitted_at.toISOString(),
            cellCount: version.cell_count,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
        };
    }
    /**
     * Approve rate chart version (requires Dairy Owner / Admin role).
     */
    static async approveVersion(rateChartId, versionId, organizationId, approvedBy) {
        await this.getRateChartById(rateChartId, organizationId);
        const client = await getTenantRateDb(organizationId);
        const vRes = await client.query(`SELECT rcv.*, rc.pricing_type, COUNT(rcc.id)::int as cell_count
       FROM rate_chart_versions rcv
       JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
       LEFT JOIN rate_chart_cells rcc ON rcc.rate_chart_version_id = rcv.id
       WHERE rcv.id = $1 AND rcv.rate_chart_id = $2
       GROUP BY rcv.id, rc.pricing_type;`, [versionId, rateChartId]);
        if (vRes.rows.length === 0) {
            throw new AppError(`Rate chart version ${versionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
        }
        const version = vRes.rows[0];
        if (version.status !== 'SUBMITTED') {
            throw new AppError(`Only SUBMITTED versions can be approved (current status: ${version.status}). Submit for approval first.`, 400, 'INVALID_STATUS_TRANSITION');
        }
        if (version.submitted_by && approvedBy && version.submitted_by === approvedBy) {
            throw new AppError('Maker-checker violation: the operator who submitted this rate chart cannot approve it.', 403, 'MAKER_CHECKER_SELF_APPROVAL_PROHIBITED');
        }
        if (version.pricing_type === 'GRID' && version.cell_count === 0) {
            throw new AppError('Cannot approve a GRID version with 0 rate cells', 400, 'EMPTY_RATE_MATRIX');
        }
        const updateRes = await client.query(`UPDATE rate_chart_versions
       SET status = 'APPROVED',
           is_approved = TRUE,
           approved_by = $1,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE id = $2
       RETURNING *;`, [approvedBy, versionId]);
        const r = updateRes.rows[0];
        return {
            id: r.id,
            rateChartId: r.rate_chart_id,
            versionNumber: r.version_number,
            status: 'APPROVED',
            effectiveFrom: r.effective_from.toISOString(),
            effectiveTo: r.effective_to ? r.effective_to.toISOString() : null,
            pricingUnit: r.pricing_unit,
            measurementUnit: r.measurement_unit,
            isApproved: true,
            approvedBy: r.approved_by,
            approvedAt: r.approved_at.toISOString(),
            cellCount: version.cell_count,
            createdAt: r.created_at.toISOString(),
            updatedAt: r.updated_at.toISOString(),
        };
    }
    /**
     * Publish rate chart version:
     * Calls publish_rate_chart_version RPC, supersedes earlier versions,
     * enforces immutability, and emits sync event.
     */
    static async publishVersion(rateChartId, versionId, organizationId, publishedBy) {
        const chart = await this.getRateChartById(rateChartId, organizationId);
        const client = await getTenantRateDb(organizationId);
        let vCheck;
        try {
            vCheck = await client.query(`SELECT id, status, submitted_by, approved_by, is_approved, axes_mode, formula_definition
         FROM rate_chart_versions WHERE id = $1 AND rate_chart_id = $2 LIMIT 1;`, [versionId, rateChartId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            vCheck = await client.query(`SELECT id, status, submitted_by, approved_by, is_approved, NULL::varchar AS axes_mode, NULL::jsonb AS formula_definition
         FROM rate_chart_versions WHERE id = $1 AND rate_chart_id = $2 LIMIT 1;`, [versionId, rateChartId]);
        }
        if (vCheck.rows.length === 0) {
            throw new AppError(`Rate chart version ${versionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
        }
        const ver = vCheck.rows[0];
        if (ver.status !== 'APPROVED' && !ver.is_approved) {
            throw new AppError(`Version must be APPROVED before publishing (current status: ${ver.status}).`, 400, 'APPROVAL_REQUIRED_BEFORE_PUBLISH');
        }
        const rpcRes = await client.query(`SELECT public.publish_rate_chart_version($1, $2, $3) as result;`, [rateChartId, versionId, publishedBy]);
        const desiredPricingType = ver.formula_definition?.pricingType ||
            (ver.formula_definition?.fatFactor !== undefined && ver.formula_definition?.fatFactor !== null
                ? 'TWO_AXIS_FORMULA'
                : null);
        if (desiredPricingType) {
            await client
                .query(`UPDATE rate_charts SET pricing_type = $2 WHERE id = $1;`, [rateChartId, desiredPricingType])
                .catch(() => { });
        }
        const desiredAxesMode = (ver.axes_mode || ver.formula_definition?.axesMode || chart.axesMode || null);
        if (desiredAxesMode) {
            await client
                .query(`UPDATE rate_charts SET axes_mode = $2 WHERE id = $1;`, [rateChartId, desiredAxesMode])
                .catch(() => { });
        }
        if (chart.centerId) {
            await client
                .query(`UPDATE rate_charts SET is_active = FALSE WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 AND id <> $4;`, [organizationId, chart.milkCategory, chart.centerId, rateChartId])
                .catch(() => { });
        }
        else {
            await client
                .query(`UPDATE rate_charts SET is_active = FALSE WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL AND id <> $3;`, [organizationId, chart.milkCategory, rateChartId])
                .catch(() => { });
        }
        return rpcRes.rows[0].result;
    }
    static async getActiveRateVersion(centerId, organizationId, milkCategory, effectiveDate) {
        const client = await getTenantRateDb(organizationId);
        const dairyTz = await resolveDairyTimezone(organizationId, centerId);
        const cleanDate = effectiveDate && /^\d{4}-\d{2}-\d{2}/.test(effectiveDate)
            ? effectiveDate.slice(0, 10)
            : formatDateInTimeZone(effectiveDate || new Date(), dairyTz);
        const { startUtcIso, endUtcIso } = getTimeZoneDayBounds(cleanDate, dairyTz);
        let res;
        const params = [organizationId, centerId, milkCategory, endUtcIso, startUtcIso];
        try {
            res = await client.query(`SELECT rc.id as rate_chart_id, rc.name, rc.milk_category, rc.pricing_type,
                rc.axes_mode as chart_axes_mode,
                rcv.id as version_id, rcv.version_number, rcv.status, rcv.effective_from, rcv.effective_to,
                rcv.pricing_unit, rcv.measurement_unit, rcv.axes_mode as version_axes_mode, rcv.formula_definition, rcv.is_approved
         FROM rate_charts rc
         JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
         LEFT JOIN rate_applicability_rules rar ON rar.rate_chart_id = rc.id AND rar.center_id = $2 AND rar.is_active = TRUE
         WHERE rc.organization_id = $1
           AND (rc.center_id = $2 OR rc.center_id IS NULL OR rar.id IS NOT NULL)
           AND rc.milk_category = $3
           AND rc.is_active = TRUE
           AND rcv.is_approved = TRUE
           AND (rcv.status IN ('PUBLISHED', 'ACTIVE') OR rcv.status IS NULL)
           AND (rcv.status IS NULL OR rcv.status NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'ARCHIVED', 'DEACTIVATED', 'INACTIVE', 'CANCELLED'))
           AND rcv.effective_from <= $4::timestamptz
           AND (rcv.effective_to IS NULL OR rcv.effective_to >= $5::timestamptz)
         ORDER BY rar.priority NULLS LAST, (rc.center_id IS NOT NULL) DESC, rcv.version_number DESC
         LIMIT 1;`, params);
        }
        catch (err059) {
            if (!isMissingSchemaError(err059))
                throw err059;
            try {
                // Pre-059 fallback: omit axes_mode columns from rate_charts & rate_chart_versions
                res = await client.query(`SELECT rc.id as rate_chart_id, rc.name, rc.milk_category, rc.pricing_type,
                  NULL::varchar as chart_axes_mode,
                  rcv.id as version_id, rcv.version_number, rcv.status, rcv.effective_from, rcv.effective_to,
                  rcv.pricing_unit, rcv.measurement_unit, NULL::varchar as version_axes_mode, rcv.formula_definition, rcv.is_approved
           FROM rate_charts rc
           JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
           LEFT JOIN rate_applicability_rules rar ON rar.rate_chart_id = rc.id AND rar.center_id = $2 AND rar.is_active = TRUE
           WHERE rc.organization_id = $1
             AND (rc.center_id = $2 OR rc.center_id IS NULL OR rar.id IS NOT NULL)
             AND rc.milk_category = $3
             AND rc.is_active = TRUE
             AND rcv.is_approved = TRUE
             AND (rcv.status IN ('PUBLISHED', 'ACTIVE') OR rcv.status IS NULL)
             AND (rcv.status IS NULL OR rcv.status NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'ARCHIVED', 'DEACTIVATED', 'INACTIVE', 'CANCELLED'))
             AND rcv.effective_from <= $4::timestamptz
             AND (rcv.effective_to IS NULL OR rcv.effective_to >= $5::timestamptz)
           ORDER BY rar.priority NULLS LAST, (rc.center_id IS NOT NULL) DESC, rcv.version_number DESC
           LIMIT 1;`, params);
            }
            catch (errLegacy) {
                if (!isMissingSchemaError(errLegacy))
                    throw errLegacy;
                // Minimal legacy schema fallback (without rate_applicability_rules / status / unit columns)
                res = await client.query(`SELECT rc.id as rate_chart_id, rc.name, rc.milk_category, rc.pricing_type,
                  NULL::varchar as chart_axes_mode,
                  rcv.id as version_id, rcv.version_number, 'APPROVED' as status, rcv.effective_from, rcv.effective_to,
                  'PER_LITER' as pricing_unit, 'LITERS' as measurement_unit, NULL::varchar as version_axes_mode, rcv.formula_definition, rcv.is_approved
           FROM rate_charts rc
           JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
           WHERE rc.organization_id = $1
             AND (rc.center_id = $2 OR rc.center_id IS NULL)
             AND rc.milk_category = $3
             AND rc.is_active = TRUE
             AND rcv.is_approved = TRUE
             AND rcv.effective_from <= $4::timestamptz
             AND (rcv.effective_to IS NULL OR rcv.effective_to >= $5::timestamptz)
           ORDER BY (CASE WHEN rc.center_id IS NOT NULL THEN 1 ELSE 2 END) ASC, rcv.version_number DESC
           LIMIT 1;`, params);
            }
        }
        if (res.rows.length === 0) {
            throw new AppError(`No approved active rate chart found for center ${centerId} and milk category ${milkCategory}`, 404, 'RATE_CHART_NOT_FOUND');
        }
        return res.rows[0];
    }
    /**
     * Authoritative backend rate calculation.
     * Uses identical shared pricing engine (`calculateAuthoritativeMilkPrice`) + Dairy Measurement Config.
     */
    static async calculateRate(centerId, organizationId, milkCategory, fat, snf, netWeight, overrideVersionId, businessDate, explicitUnit, degree) {
        if (netWeight <= 0) {
            throw new AppError('Net weight must be greater than 0', 400, 'INVALID_NET_WEIGHT');
        }
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, centerId);
        const normalizedSnf = snf !== undefined && snf !== null ? Number(snf) : null;
        const normalizedDegree = degree !== undefined && degree !== null ? Number(degree) : null;
        const client = await getTenantRateDb(organizationId);
        let version;
        if (overrideVersionId) {
            const vRes = await this.queryVersionWithChartFallback(client, `WHERE rcv.id = $1 AND rc.organization_id = $2`, [overrideVersionId, organizationId]);
            if (vRes.rows.length === 0) {
                throw new AppError(`Rate chart version ${overrideVersionId} not found`, 404, 'RATE_VERSION_NOT_FOUND');
            }
            version = vRes.rows[0];
        }
        else {
            const activeMeta = await this.getActiveRateVersion(centerId, organizationId, milkCategory, businessDate);
            const vRes = await this.queryVersionWithChartFallback(client, `WHERE rcv.id = $1 AND rc.organization_id = $2`, [activeMeta.version_id, organizationId]);
            version = vRes.rows[0] || activeMeta;
        }
        const versionUnit = String(version.measurement_unit || 'LITERS').toUpperCase();
        if (explicitUnit && explicitUnit.trim()) {
            const normReq = explicitUnit.trim().toUpperCase().replace(/^KILOGRAMS?$/, 'KG').replace(/^LITRE?S?$|^L$/, 'LITERS');
            const normChart = versionUnit.replace(/^KILOGRAMS?$/, 'KG').replace(/^LITRE?S?$|^L$/, 'LITERS');
            if (normReq !== normChart) {
                throw new AppError(`CANONICAL_UNIT_MISMATCH: Rate chart measurement unit is '${normChart}', received '${explicitUnit}'. Never assume 1 KG = 1 Liter.`, 400, 'MEASUREMENT_UNIT_MISMATCH');
            }
        }
        const cells = await this.queryRateCellsWithFallback(client, version.id || version.version_id);
        const rateChart = this.buildRateChartEntity(version, cells);
        const chartAxesMode = rateChart.requireResolvedAxesMode();
        const captureValidation = validateMeasurementCaptureAgainstConfig({
            config: measurementConfig,
            milkCategory,
            weightLiters: netWeight,
            fatPercentage: fat,
            snfPercentage: normalizedSnf,
            degreeValue: normalizedDegree,
        });
        if (!captureValidation.isValid) {
            throw new AppError(captureValidation.errors.join('; ') || 'Invalid measurement inputs for dairy configuration', 400, captureValidation.errorCode || 'MEASUREMENT_CONFIG_VIOLATION', captureValidation.conflictDetails);
        }
        const pricingValidation = validateCategoryPricingMeasurements({
            config: measurementConfig,
            chart: {
                ...rateChart.toAuthoritativeChartInput(),
                axesMode: chartAxesMode,
                organizationId,
                centerId: version.center_id || centerId || null,
                centerScope: version.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
            },
            milkCategory,
            fatPercentage: captureValidation.normalized.fatPercentage,
            snfPercentage: captureValidation.normalized.snfPercentage,
            degreeValue: captureValidation.normalized.degreeValue,
        });
        if (!pricingValidation.isValid) {
            throw new AppError(pricingValidation.errors.join('; ') || `Active ${milkCategory} rate chart requires incompatible measurements.`, 400, pricingValidation.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT', pricingValidation.conflictDetails);
        }
        const dairyTz = await resolveDairyTimezone(organizationId, centerId);
        const cleanDate = businessDate && /^\d{4}-\d{2}-\d{2}/.test(businessDate)
            ? businessDate.slice(0, 10)
            : formatDateInTimeZone(businessDate || new Date(), dairyTz);
        const { ratePerLiter, totalAmount, snapshot } = await financialPolicyResolutionService.calculateAuthoritativePrice({
            rateChart,
            milkCategory,
            weightLiters: netWeight,
            fatPercentage: fat,
            snfPercentage: pricingValidation.pricingInputs.snfPercentage,
            degreeValue: pricingValidation.pricingInputs.degreeValue,
            businessDate: cleanDate,
        });
        return {
            rateChartId: version.rate_chart_id,
            rateChartName: version.name,
            rateVersionId: version.id || version.version_id,
            rateVersionNumber: Number(version.version_number),
            milkCategory,
            fatPercentage: snapshot.rawFat,
            snfPercentage: snapshot.rawSnf,
            degreeValue: snapshot.rawDegree ?? null,
            axesMode: snapshot.axesMode,
            netWeight,
            appliedRate: ratePerLiter,
            pricingUnit: (version.pricing_unit || 'PER_LITER'),
            measurementUnit: (version.measurement_unit === 'KG' ? 'KG' : 'LITERS'),
            totalAmount,
            calculationRule: snapshot.calculationRule,
            roundingMode: 'ROUND_HALF_UP_2_DECIMALS',
        };
    }
    /**
     * Generates a deterministic, composite cache key for rate matrix caches.
     * Encodes: tenant (organizationId), explicit scope, center identity, chart identity, and version identity.
     * Guarantees strict isolation across organizations, scopes, centers, and published versions.
     */
    static getRateCacheKey(params) {
        const org = params.organizationId.trim().toLowerCase();
        const scope = params.scope;
        const center = scope === 'CENTER_SPECIFIC' && params.centerId ? params.centerId.trim().toLowerCase() : 'ORG_WIDE';
        const chart = params.chartId.trim().toLowerCase();
        const ver = params.versionNumber;
        const cat = params.milkCategory.toUpperCase();
        return `dfarm:rates:tenant:${org}:scope:${scope}:center:${center}:cat:${cat}:chart:${chart}:v:${ver}`;
    }
    /**
     * Complete Rate Matrix Delivery for Offline Sync (Prompt 4)
     * Fetches full active rate charts with exact GRID matrix cells or FORMULA factors.
     * Priority: Center-specific override first, dairy-wide fallback second.
     */
    static async getSyncRateCharts(organizationId, centerId, businessDate, scope, includeOrgWide = false) {
        const normalizedCenterId = centerId && centerId.trim() ? centerId.trim() : null;
        if (normalizedCenterId &&
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(normalizedCenterId)) {
            throw new AppError('Invalid centerId UUID format', 400, 'INVALID_CENTER_ID');
        }
        const dairyTz = await resolveDairyTimezone(organizationId, normalizedCenterId);
        const targetBusinessDate = businessDate && /^\d{4}-\d{2}-\d{2}/.test(businessDate)
            ? businessDate.slice(0, 10)
            : formatDateInTimeZone(businessDate || new Date(), dairyTz);
        const { startUtcIso, endUtcIso } = getTimeZoneDayBounds(targetBusinessDate, dairyTz);
        const categories = ['COW', 'BUFFALO'];
        const charts = [];
        const client = await tenantDbManager.getStrictTenantDb(organizationId);
        let centerCondition = '(rc.center_id = $3 OR rc.center_id IS NULL)';
        if (scope === 'ORGANIZATION_WIDE') {
            centerCondition = 'rc.center_id IS NULL AND ($3::text IS NULL OR TRUE)';
        }
        else if (scope === 'CENTER_SPECIFIC') {
            centerCondition = includeOrgWide
                ? '(rc.center_id = $3 OR rc.center_id IS NULL)'
                : 'rc.center_id = $3 AND rc.center_id IS NOT NULL';
        }
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, normalizedCenterId);
        for (const category of categories) {
            const chartQuery = `
        SELECT 
          rc.id AS chart_id,
          rc.organization_id,
          rc.center_id,
          rc.name,
          rc.milk_category,
          rc.pricing_type,
          rc.axes_mode AS chart_axes_mode,
          CASE WHEN rc.center_id IS NULL THEN 'ORGANIZATION_WIDE' ELSE 'CENTER_SPECIFIC' END as center_scope,
          rcv.id AS version_id,
          rcv.version_number,
          rcv.status,
          rcv.axes_mode AS version_axes_mode,
          rcv.base_rate,
          rcv.base_fat,
          rcv.base_snf,
          rcv.fat_min,
          rcv.fat_max,
          rcv.snf_min,
          rcv.snf_max,
          rcv.degree_min,
          rcv.degree_max,
          rcv.formula_definition,
          rcv.effective_from,
          rcv.effective_to
        FROM rate_charts rc
        JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
        WHERE rc.organization_id = $1
          AND rc.milk_category = $2
          AND rc.is_active = TRUE
          AND ${centerCondition}
          AND rcv.is_approved = TRUE
          AND (rcv.status IN ('PUBLISHED', 'ACTIVE') OR rcv.status IS NULL)
          AND (rcv.status IS NULL OR rcv.status NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'ARCHIVED', 'DEACTIVATED', 'INACTIVE', 'CANCELLED'))
          AND rcv.effective_from <= $4::timestamptz
          AND (rcv.effective_to IS NULL OR rcv.effective_to >= $5::timestamptz)
        ORDER BY (CASE WHEN rc.center_id IS NOT NULL THEN 1 ELSE 2 END) ASC, rcv.version_number DESC
        LIMIT 1;
      `;
            let chartRes;
            try {
                chartRes = await client.query(chartQuery, [organizationId, category, normalizedCenterId, endUtcIso, startUtcIso]);
            }
            catch (err) {
                if (isMissingSchemaError(err)) {
                    const fallbackChartQuery = `
            SELECT 
              rc.id AS chart_id,
              rc.organization_id,
              rc.center_id,
              rc.name,
              rc.milk_category,
              rc.pricing_type,
              CASE WHEN rc.center_id IS NULL THEN 'ORGANIZATION_WIDE' ELSE 'CENTER_SPECIFIC' END as center_scope,
              rcv.id AS version_id,
              rcv.version_number,
              'APPROVED' as status,
              rcv.base_rate,
              rcv.base_fat,
              rcv.base_snf,
              rcv.formula_definition,
              rcv.effective_from,
              rcv.effective_to
            FROM rate_charts rc
            JOIN rate_chart_versions rcv ON rcv.rate_chart_id = rc.id
            WHERE rc.organization_id = $1
              AND rc.milk_category = $2
              AND rc.is_active = TRUE
              AND ${centerCondition}
              AND rcv.is_approved = TRUE
              AND rcv.effective_from <= $4::timestamptz
              AND (rcv.effective_to IS NULL OR rcv.effective_to >= $5::timestamptz)
            ORDER BY (CASE WHEN rc.center_id IS NOT NULL THEN 1 ELSE 2 END) ASC, rcv.version_number DESC
            LIMIT 1;
          `;
                    chartRes = await client.query(fallbackChartQuery, [organizationId, category, normalizedCenterId, endUtcIso, startUtcIso]);
                }
                else {
                    throw err;
                }
            }
            if (chartRes.rows.length > 0) {
                const row = chartRes.rows[0];
                if (scope === 'ORGANIZATION_WIDE' && (row.center_id !== null || row.center_scope !== 'ORGANIZATION_WIDE')) {
                    throw new AppError('Ambiguous chart metadata: non-null center_id in ORGANIZATION_WIDE scope', 500, 'AMBIGUOUS_SCOPE_METADATA');
                }
                if (scope === 'CENTER_SPECIFIC' &&
                    !includeOrgWide &&
                    (!row.center_id ||
                        row.center_scope !== 'CENTER_SPECIFIC' ||
                        (normalizedCenterId && row.center_id.toLowerCase() !== normalizedCenterId.toLowerCase()))) {
                    throw new AppError('Ambiguous chart metadata: mismatched center_id in CENTER_SPECIFIC scope', 500, 'AMBIGUOUS_SCOPE_METADATA');
                }
                if (scope === 'CENTER_SPECIFIC' &&
                    includeOrgWide &&
                    row.center_id &&
                    normalizedCenterId &&
                    row.center_id.toLowerCase() !== normalizedCenterId.toLowerCase()) {
                    throw new AppError('Ambiguous chart metadata: mismatched center_id in CENTER_SPECIFIC scope', 500, 'AMBIGUOUS_SCOPE_METADATA');
                }
                const formula = row.formula_definition || {};
                const validSyncPricingTypes = new Set(['GRID', 'TWO_AXIS_FORMULA', 'TOTAL_SOLIDS_FORMULA', 'FORMULA']);
                const chartPricingType = validSyncPricingTypes.has(formula.pricingType)
                    ? formula.pricingType
                    : validSyncPricingTypes.has(row.pricing_type)
                        ? row.pricing_type
                        : 'FORMULA';
                const cells = [];
                const gridMatrix = {};
                if (chartPricingType === 'GRID' || row.pricing_type === 'GRID') {
                    const loadedCells = await this.queryRateCellsWithFallback(client, row.version_id);
                    for (const c of loadedCells) {
                        const fatNum = c.fat;
                        const snfNum = c.snf;
                        const degNum = c.degree;
                        const rateNum = c.ratePerLiter;
                        cells.push({
                            fat: fatNum,
                            snf: snfNum,
                            degree: degNum,
                            ratePerLiter: rateNum,
                        });
                        const fatKey = fatNum.toFixed(1);
                        const secKey = snfNum !== null
                            ? (degNum !== null ? `${snfNum.toFixed(1)}|${degNum.toFixed(1)}` : snfNum.toFixed(1))
                            : '__FAT_ONLY__';
                        if (!gridMatrix[fatKey]) {
                            gridMatrix[fatKey] = {};
                        }
                        gridMatrix[fatKey][secKey] = rateNum;
                    }
                }
                const parsedBaseRate = row.base_rate !== null && row.base_rate !== undefined && Number.isFinite(Number(row.base_rate))
                    ? Number(row.base_rate)
                    : (cells[0]?.ratePerLiter ?? 0);
                const parsedBaseFat = row.base_fat !== null && row.base_fat !== undefined && Number.isFinite(Number(row.base_fat))
                    ? Number(row.base_fat)
                    : (cells[0]?.fat ?? 0);
                const parsedBaseSnf = row.base_snf !== null && row.base_snf !== undefined && Number.isFinite(Number(row.base_snf))
                    ? Number(row.base_snf)
                    : (cells[0]?.snf ?? 0);
                const globalPolicySnapshot = await financialPolicyResolutionService.resolveCombinedGlobalPolicy({
                    businessDate: targetBusinessDate,
                    milkCategory: category,
                });
                const axesResolution = resolveRateChartAxesMode({
                    chartId: row.chart_id,
                    versionId: row.version_id,
                    versionNumber: row.version_number,
                    milkCategory: row.milk_category,
                    axesMode: row.version_axes_mode || row.chart_axes_mode || formula.axesMode || null,
                    pricingType: chartPricingType,
                    baseFat: parsedBaseFat,
                    baseSnf: parsedBaseSnf,
                    baseDegree: formula.baseDegree !== undefined && formula.baseDegree !== null ? Number(formula.baseDegree) : undefined,
                    fatFactor: formula.fatFactor !== undefined && formula.fatFactor !== null ? Number(formula.fatFactor) : undefined,
                    snfFactor: formula.snfFactor !== undefined && formula.snfFactor !== null ? Number(formula.snfFactor) : undefined,
                    degreeFactor: formula.degreeFactor !== undefined && formula.degreeFactor !== null ? Number(formula.degreeFactor) : undefined,
                    formulaDefinition: formula,
                    cells,
                });
                if (!axesResolution.isResolved || !axesResolution.axesMode) {
                    continue;
                }
                const chartAxesMode = axesResolution.axesMode;
                charts.push({
                    chartId: row.chart_id,
                    versionId: row.version_id,
                    versionNumber: row.version_number,
                    name: row.name,
                    milkCategory: row.milk_category,
                    pricingType: chartPricingType,
                    axesMode: chartAxesMode,
                    centerScope: row.center_scope,
                    centerId: row.center_id,
                    effectiveFrom: row.effective_from instanceof Date ? row.effective_from.toISOString() : String(row.effective_from),
                    effectiveTo: row.effective_to ? (row.effective_to instanceof Date ? row.effective_to.toISOString() : String(row.effective_to)) : null,
                    baseRate: parsedBaseRate,
                    baseFat: parsedBaseFat,
                    baseSnf: parsedBaseSnf,
                    baseDegree: formula.baseDegree !== undefined && formula.baseDegree !== null ? Number(formula.baseDegree) : undefined,
                    fatFactor: formula.fatFactor !== undefined && formula.fatFactor !== null ? Number(formula.fatFactor) : undefined,
                    snfFactor: formula.snfFactor !== undefined && formula.snfFactor !== null ? Number(formula.snfFactor) : undefined,
                    degreeFactor: formula.degreeFactor !== undefined && formula.degreeFactor !== null ? Number(formula.degreeFactor) : undefined,
                    fatMin: row.fat_min !== null && row.fat_min !== undefined ? Number(row.fat_min) : undefined,
                    fatMax: row.fat_max !== null && row.fat_max !== undefined ? Number(row.fat_max) : undefined,
                    snfMin: row.snf_min !== null && row.snf_min !== undefined ? Number(row.snf_min) : undefined,
                    snfMax: row.snf_max !== null && row.snf_max !== undefined ? Number(row.snf_max) : undefined,
                    degreeMin: row.degree_min !== null && row.degree_min !== undefined ? Number(row.degree_min) : undefined,
                    degreeMax: row.degree_max !== null && row.degree_max !== undefined ? Number(row.degree_max) : undefined,
                    formulaDefinition: row.formula_definition || null,
                    cells,
                    gridMatrix,
                    cellCount: cells.length,
                    globalPolicySnapshot,
                });
            }
        }
        return {
            organizationId,
            centerId: normalizedCenterId,
            scope,
            syncedAt: new Date().toISOString(),
            charts,
            measurementConfig,
        };
    }
    /**
     * Validate offline rate calculation against authoritative historical rate version (Prompt 4).
     * Strict invariants:
     * - Must belong to the organization
     * - Must be effective on collection businessDate
     * - Must match exact GRID cell if pricingType is GRID
     * - Must match formula if pricingType is FORMULA
     * - Total amount must match banker's rounding of netWeight * rate
     */
    static async validateHistoricalRate(params) {
        // Strict input finite & positive validation
        if (!Number.isFinite(params.fat) ||
            (params.snf !== null && params.snf !== undefined && (!Number.isFinite(params.snf) || params.snf <= 0)) ||
            (params.degree !== null && params.degree !== undefined && !Number.isFinite(params.degree)) ||
            !Number.isFinite(params.weightLiters) ||
            !Number.isFinite(params.ratePerLiter) ||
            !Number.isFinite(params.totalAmount) ||
            params.fat <= 0 ||
            params.weightLiters <= 0 ||
            params.ratePerLiter <= 0 ||
            params.totalAmount <= 0) {
            return {
                isValid: false,
                rateChartVersionId: params.rateChartVersionId || '',
                versionNumber: params.rateChartVersionNumber || 0,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'INVALID_FINANCIAL_VALUES',
                errorMessage: 'Financial and measurement values must be valid, finite, positive numbers',
            };
        }
        const client = await tenantDbManager.getStrictTenantDb(params.organizationId);
        // 1. Resolve rate version row
        let vRes;
        if (params.rateChartVersionId) {
            vRes = await this.queryVersionWithChartFallback(client, `WHERE rcv.id = $1 AND rc.organization_id = $2`, [params.rateChartVersionId, params.organizationId]);
        }
        else if (params.rateChartVersionNumber) {
            // RULE: If exact historical chart version is specified, strictly match that version number!
            if (params.rateChartId) {
                vRes = await this.queryVersionWithChartFallback(client, `WHERE rcv.rate_chart_id = $1 AND rcv.version_number = $2 AND rc.organization_id = $3`, [params.rateChartId, params.rateChartVersionNumber, params.organizationId]);
            }
            else {
                vRes = await this.queryVersionWithChartFallback(client, `WHERE rc.organization_id = $1
             AND rc.milk_category = $2
             AND rcv.version_number = $3
             AND (rc.center_id = $4 OR rc.center_id IS NULL)
           ORDER BY (CASE WHEN rc.center_id IS NOT NULL THEN 1 ELSE 2 END) ASC
           LIMIT 1`, [params.organizationId, params.milkCategory, params.rateChartVersionNumber, params.centerId || null]);
            }
        }
        else {
            const dairyTz = await resolveDairyTimezone(params.organizationId, params.centerId);
            const { startUtcIso, endUtcIso } = getTimeZoneDayBounds(params.businessDate, dairyTz);
            vRes = await this.queryVersionWithChartFallback(client, `WHERE rc.organization_id = $1
           AND rc.milk_category = $2
           AND rc.is_active = TRUE
           AND (rc.center_id = $3 OR rc.center_id IS NULL)
           AND rcv.is_approved = TRUE
           AND (rcv.status IN ('PUBLISHED', 'ACTIVE') OR rcv.status IS NULL)
           AND (rcv.status IS NULL OR rcv.status NOT IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'SUPERSEDED', 'ARCHIVED', 'DEACTIVATED', 'INACTIVE', 'CANCELLED'))
           AND rcv.effective_from <= $4::timestamptz
           AND (rcv.effective_to IS NULL OR rcv.effective_to >= $5::timestamptz)
         ORDER BY (CASE WHEN rc.center_id IS NOT NULL THEN 1 ELSE 2 END) ASC, rcv.version_number DESC
         LIMIT 1`, [params.organizationId, params.milkCategory, params.centerId || null, endUtcIso, startUtcIso]);
        }
        if (vRes.rows.length === 0) {
            return {
                isValid: false,
                rateChartVersionId: '',
                versionNumber: 0,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'RATE_VERSION_NOT_FOUND',
                errorMessage: `Rate chart version not found or not authorized for organization`,
            };
        }
        const version = vRes.rows[0];
        const verStatus = version.status ? String(version.status).toUpperCase() : null;
        if ((verStatus && ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED', 'DEACTIVATED', 'INACTIVE'].includes(verStatus)) ||
            (version.is_approved === false)) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'RATE_VERSION_NOT_APPROVED',
                errorMessage: `Rate chart version v${version.version_number} (${verStatus || 'UNAPPROVED'}) is not approved/published for milk collection`,
            };
        }
        // Verify center scope
        if (version.center_id && params.centerId && version.center_id !== params.centerId) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'CROSS_CENTER_RATE_CHART',
                errorMessage: `Rate chart belongs to a different center`,
            };
        }
        if (version.center_id && !params.centerId) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'CROSS_CENTER_RATE_CHART',
                errorMessage: `Center-specific rate chart cannot be applied without matching center scope`,
            };
        }
        // Verify milk category
        if (version.milk_category !== params.milkCategory) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'MILK_CATEGORY_MISMATCH',
                errorMessage: `Rate chart category ${version.milk_category} does not match collection category ${params.milkCategory}`,
            };
        }
        // Verify effective dates against businessDate inside dairy timezone
        const dairyTz = await resolveDairyTimezone(params.organizationId, params.centerId);
        const { startUtcIso, endUtcIso } = getTimeZoneDayBounds(params.businessDate, dairyTz);
        const dayStartMs = new Date(startUtcIso).getTime();
        const dayEndMs = new Date(endUtcIso).getTime();
        const effFrom = new Date(version.effective_from).getTime();
        const effTo = version.effective_to ? new Date(version.effective_to).getTime() : Infinity;
        if (dayEndMs < effFrom || dayStartMs > effTo) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: 'RATE_VERSION_NOT_EFFECTIVE',
                errorMessage: `Rate chart version was not effective on business date ${params.businessDate}`,
            };
        }
        const cells = await this.queryRateCellsWithFallback(client, version.id);
        const rateChart = this.buildRateChartEntity(version, cells);
        const axesResolution = rateChart.resolveAxesMode();
        if (!axesResolution.isResolved || !axesResolution.axesMode) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: axesResolution.errorCode || 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
                errorMessage: axesResolution.errorMessage ||
                    `Rate chart v${version.version_number} lacks configured pricing axes and cannot validate historical rate.`,
            };
        }
        const chartAxesMode = axesResolution.axesMode;
        if (params.measurementConfig) {
            const fullConfig = 'fatRequired' in params.measurementConfig
                ? params.measurementConfig
                : {
                    organizationId: params.organizationId,
                    centerId: params.centerId ?? null,
                    versionNumber: 1,
                    isActive: true,
                    fatEnabled: params.measurementConfig.fatEnabled,
                    fatRequired: true,
                    fatUsedForRate: true,
                    snfEnabled: params.measurementConfig.snfEnabled,
                    snfRequired: false,
                    snfUsedForRate: params.measurementConfig.snfEnabled,
                    degreeEnabled: params.measurementConfig.degreeEnabled,
                    degreeRequired: false,
                    degreeUsedForRate: params.measurementConfig.degreeEnabled,
                    degreeFieldMeaning: 'CLR_LACTOMETER_DEGREE',
                    degreeUnit: 'CLR',
                    pricingAxesMode: 'FAT_SNF',
                    morningShiftStartHour: 5,
                    morningShiftEndHour: 12,
                    eveningShiftStartHour: 16,
                    eveningShiftEndHour: 23,
                    fatMin: null,
                    fatMax: null,
                    snfMin: null,
                    snfMax: null,
                    degreeMin: null,
                    degreeMax: null,
                };
            const captureCheck = validateMeasurementCaptureAgainstConfig({
                config: fullConfig,
                milkCategory: params.milkCategory,
                weightLiters: params.weightLiters,
                fatPercentage: params.fat,
                snfPercentage: params.snf,
                degreeValue: params.degree,
                clrValue: params.clrValue ?? null,
                snfSource: params.snfSource ?? null,
                allowInternalClrHelper: params.snfSource === 'DERIVED' || (params.clrValue !== null && params.clrValue !== undefined),
            });
            if (!captureCheck.isValid) {
                return {
                    isValid: false,
                    rateChartVersionId: version.id,
                    versionNumber: version.version_number,
                    authoritativeRate: 0,
                    authoritativeTotal: 0,
                    errorCode: captureCheck.errorCode || 'MEASUREMENT_CONFIG_VIOLATION',
                    errorMessage: captureCheck.errors.join('; ') || 'Offline measurement payload violates dairy capture configuration',
                    details: captureCheck.conflictDetails,
                };
            }
            const pricingCheck = validateCategoryPricingMeasurements({
                config: fullConfig,
                chart: {
                    ...rateChart.toAuthoritativeChartInput(),
                    axesMode: chartAxesMode,
                    organizationId: params.organizationId,
                    centerId: version.center_id || params.centerId || null,
                    centerScope: version.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
                },
                milkCategory: params.milkCategory,
                fatPercentage: captureCheck.normalized.fatPercentage,
                snfPercentage: captureCheck.normalized.snfPercentage,
                degreeValue: captureCheck.normalized.degreeValue,
            });
            if (!pricingCheck.isValid) {
                return {
                    isValid: false,
                    rateChartVersionId: version.id,
                    versionNumber: version.version_number,
                    authoritativeRate: 0,
                    authoritativeTotal: 0,
                    errorCode: pricingCheck.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
                    errorMessage: pricingCheck.errors.join('; ') || `Rate chart axes '${chartAxesMode}' are incompatible with measurement configuration.`,
                    details: pricingCheck.conflictDetails,
                };
            }
        }
        // Resolve pinned global policy versions when present in offline snapshot (never overwrite historical calculation with newer policy)
        let pinnedGlobalPolicy;
        if (params.appliedRateSnapshot) {
            const snap = params.appliedRateSnapshot;
            if (!snap.globalRatePolicyVersionId && !snap.fatSnfPolicyVersionId) {
                pinnedGlobalPolicy = null;
            }
            else {
                pinnedGlobalPolicy = await financialPolicyResolutionService.resolveCombinedGlobalPolicy({
                    businessDate: params.businessDate,
                    milkCategory: params.milkCategory,
                    pinnedRatePolicyVersionId: snap.globalRatePolicyVersionId || null,
                    pinnedFatSnfPolicyVersionId: snap.fatSnfPolicyVersionId || null,
                });
            }
        }
        try {
            const calc = await financialPolicyResolutionService.calculateAuthoritativePrice({
                rateChart,
                milkCategory: params.milkCategory,
                weightLiters: params.weightLiters,
                fatPercentage: params.fat,
                snfPercentage: chartAxesMode === 'FAT_ONLY' ? null : params.snf,
                degreeValue: chartAxesMode === 'FAT_SNF_DEGREE' ? (params.degree ?? null) : null,
                businessDate: params.businessDate,
                pinnedGlobalPolicy,
            });
            const authoritativeRate = calc.ratePerLiter;
            const authoritativeTotal = calc.totalAmount;
            // Exact BigInt paise check (disallowing sub-paise drift or stale rates)
            const submittedRatePaise = toPaiseHalfUp(params.ratePerLiter);
            const authoritativeRatePaise = toPaiseHalfUp(authoritativeRate);
            if (submittedRatePaise !== authoritativeRatePaise || Math.abs(params.ratePerLiter - Number(authoritativeRatePaise) / 100) > 1e-6) {
                return {
                    isValid: false,
                    rateChartVersionId: version.id,
                    versionNumber: version.version_number,
                    authoritativeRate,
                    authoritativeTotal: 0,
                    errorCode: 'RATE_MISMATCH',
                    errorMessage: `Submitted rate ${params.ratePerLiter} does not match authoritative rate ${authoritativeRate} in rate version ${version.version_number}`,
                };
            }
            const submittedTotalPaise = toPaiseHalfUp(params.totalAmount);
            const authoritativeTotalPaise = toPaiseHalfUp(authoritativeTotal);
            if (submittedTotalPaise !== authoritativeTotalPaise || Math.abs(params.totalAmount - Number(authoritativeTotalPaise) / 100) > 1e-6) {
                return {
                    isValid: false,
                    rateChartVersionId: version.id,
                    versionNumber: version.version_number,
                    authoritativeRate,
                    authoritativeTotal,
                    errorCode: 'TOTAL_AMOUNT_MISMATCH',
                    errorMessage: `Submitted total amount ${params.totalAmount} does not match authoritative amount ${authoritativeTotal}`,
                };
            }
            return {
                isValid: true,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate,
                authoritativeTotal,
                snapshot: calc.snapshot,
            };
        }
        catch (calcErr) {
            return {
                isValid: false,
                rateChartVersionId: version.id,
                versionNumber: version.version_number,
                authoritativeRate: 0,
                authoritativeTotal: 0,
                errorCode: calcErr?.code || 'RATE_CALCULATION_FAILED',
                errorMessage: calcErr?.message || 'Historical rate verification failed',
            };
        }
    }
}
//# sourceMappingURL=rate.service.js.map