import { Router } from 'express';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { PostgresRateChartRepository } from '../../infrastructure/repositories/PostgresRateChartRepository.js';
import { handleRateSync } from '../../modules/rates/rate.routes.js';
import { financialPolicyResolutionService } from '../../domain/services/FinancialPolicyResolutionService.js';
import { DomainError } from '../../domain/errors/index.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
const router = Router();
const rateChartRepo = new PostgresRateChartRepository();
const getStrictRateTenantDb = async (organizationId) => {
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        throw new DomainError('Operational rate charts require a concrete dairy organization context', 'INVALID_TENANT_CONTEXT', 400);
    }
    return tenantDbManager.getStrictTenantDb(organizationId);
};
// 1. List Rate Charts for Dairy
router.get('/', authenticate, authorizePermission('rate_charts:read', 'policies:rate_read', 'collections:view_all', 'collections:intake'), async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.query['organizationId'];
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy rate chart access blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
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
          rcv.formula_definition,
          rcv.effective_from,
          rcv.effective_to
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
          rcv.effective_to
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
            if (err?.code === '42703' || String(err?.message || '').includes('status')) {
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
                : (row.is_active && row.is_approved ? 'ACTIVE' : 'DRAFT');
            const normalizedUiStatus = versionStatus === 'PUBLISHED' || versionStatus === 'APPROVED' || (row.is_active && row.is_approved && versionStatus !== 'DRAFT')
                ? 'ACTIVE'
                : versionStatus;
            return {
                id: row.chart_id,
                chartId: row.chart_id,
                versionId: row.version_id || null,
                title: row.name,
                name: row.name,
                milkCategory: row.milk_category,
                pricingType: row.pricing_type,
                centerId: row.center_id || null,
                version: row.version_number ?? null,
                versionNumber: row.version_number ?? null,
                baseRatePerLiter: row.base_rate !== null && row.base_rate !== undefined ? Number(row.base_rate) : null,
                baseRate: row.base_rate !== null && row.base_rate !== undefined ? Number(row.base_rate) : null,
                baseFat: row.base_fat !== null && row.base_fat !== undefined ? Number(row.base_fat) : null,
                baseSnf: row.base_snf !== null && row.base_snf !== undefined ? Number(row.base_snf) : null,
                fatFactor: formula && formula.fatFactor !== undefined && formula.fatFactor !== null ? Number(formula.fatFactor) : null,
                snfFactor: formula && formula.snfFactor !== undefined && formula.snfFactor !== null ? Number(formula.snfFactor) : null,
                formulaDefinition: formula,
                isApproved: Boolean(row.is_approved),
                status: normalizedUiStatus,
                isActive: Boolean(row.is_active),
                effectiveDate: row.effective_from ? new Date(row.effective_from).toISOString().split('T')[0] : null,
                effectiveFrom: row.effective_from ? new Date(row.effective_from).toISOString().split('T')[0] : null,
                effectiveTo: row.effective_to ? new Date(row.effective_to).toISOString().split('T')[0] : null,
                changeNotes: row.version_number ? `Revision v${row.version_number}` : null,
            };
        });
        res.json({ success: true, count: charts.length, data: charts });
    }
    catch (err) {
        next(err);
    }
});
// 1b. GET & POST /api/v1/rate-charts/sync - Harmonized Authoritative Rate Matrix Delivery (Prompt 4 & 5.2.1)
router.get('/sync', authenticate, handleRateSync);
router.post('/sync', authenticate, handleRateSync);
// 2. Create Draft Rate Chart Version with Backend Range & Field Validation
router.post('/draft', authenticate, authorizePermission('rate_charts:manage'), async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.body?.dairyId || req.body?.organizationId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy rate chart creation blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const { title, milkCategory, baseRatePerLiter, baseFat: rawBaseFat, minFat, baseSnf: rawBaseSnf, minSnf, effectiveDate, changeNotes, pricingType: rawPricingType, fatFactor: rawFatFactor, snfFactor: rawSnfFactor, formulaDefinition: rawFormulaDef, cells: rawCells, centerId: rawCenterId, } = req.body || {};
        if (!milkCategory || (milkCategory !== 'COW' && milkCategory !== 'BUFFALO')) {
            res.status(400).json({ success: false, error: 'Valid milkCategory (COW or BUFFALO) is required.' });
            return;
        }
        const baseRate = Number(baseRatePerLiter);
        if (!Number.isFinite(baseRate) || baseRate <= 0) {
            res.status(400).json({ success: false, error: 'baseRatePerLiter must be a positive number.' });
            return;
        }
        const fatInput = rawBaseFat ?? minFat;
        const snfInput = rawBaseSnf ?? minSnf;
        if (fatInput === undefined || fatInput === null || snfInput === undefined || snfInput === null) {
            res.status(400).json({
                success: false,
                error: 'Explicit baseline Fat (baseFat/minFat) and SNF (baseSnf/minSnf) percentages are required.',
            });
            return;
        }
        const fat = Number(fatInput);
        const snf = Number(snfInput);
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
                res.status(400).json({ success: false, error: 'Formula fatFactor and snfFactor must be finite non-negative numbers (fatFactor > 0).' });
                return;
            }
        }
        const hasCells = Array.isArray(rawCells) && rawCells.length > 0;
        const pricingType = rawPricingType === 'TWO_AXIS_FORMULA' || (!hasCells && hasFormulaFactors)
            ? 'TWO_AXIS_FORMULA'
            : 'GRID';
        const formulaJson = hasFormulaFactors
            ? JSON.stringify({ fatFactor: Number(fatFactorVal), snfFactor: Number(snfFactorVal) })
            : null;
        const client = await getStrictRateTenantDb(organizationId);
        const effectiveFromVal = effectiveDate || new Date().toISOString();
        const created = await client.withTransaction(async (tx) => {
            const targetCenterId = typeof rawCenterId === 'string' && rawCenterId.trim() ? rawCenterId.trim() : null;
            const existingChart = await tx.query(targetCenterId
                ? `SELECT id FROM rate_charts WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 LIMIT 1;`
                : `SELECT id FROM rate_charts WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL LIMIT 1;`, targetCenterId ? [organizationId, milkCategory, targetCenterId] : [organizationId, milkCategory]);
            let chartId;
            if (existingChart.rows.length > 0) {
                chartId = existingChart.rows[0].id;
                await tx.query(`UPDATE rate_charts SET pricing_type = $2, name = COALESCE($3, name) WHERE id = $1;`, [chartId, pricingType, title || null]);
            }
            else {
                const inserted = await tx.query(`INSERT INTO rate_charts (organization_id, center_id, name, milk_category, pricing_type, is_active)
           VALUES ($1, $2, $3, $4, $5, FALSE) RETURNING id;`, [organizationId, targetCenterId, title || `${milkCategory} Rate Chart`, milkCategory, pricingType]);
                chartId = inserted.rows[0].id;
            }
            let versionRes;
            try {
                versionRes = await tx.query(`INSERT INTO rate_chart_versions (
             rate_chart_id, version_number, base_rate, base_fat, base_snf, formula_definition, effective_from, is_approved, status
           )
           VALUES (
             $1,
             (SELECT COALESCE(MAX(version_number), 0) + 1 FROM rate_chart_versions WHERE rate_chart_id = $1),
             $2, $3, $4, $5::jsonb, $6::timestamptz, FALSE, 'DRAFT'
           )
           RETURNING id, version_number;`, [chartId, baseRate, fat, snf, formulaJson, effectiveFromVal]);
            }
            catch (colErr) {
                if (colErr?.code === '42703' || String(colErr?.message || '').includes('status')) {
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
                for (const cell of rawCells) {
                    const cFat = Number(cell.fatPercentage ?? cell.fat);
                    const cSnf = Number(cell.snfPercentage ?? cell.snf);
                    const cRate = Number(cell.ratePerUnit ?? cell.ratePerLiter ?? cell.rate);
                    if (!Number.isFinite(cFat) || !Number.isFinite(cSnf) || !Number.isFinite(cRate) || cRate <= 0) {
                        throw new DomainError('All rate matrix cells must contain finite positive fat, snf, and rate.', 'INVALID_RATE_CELL', 400);
                    }
                    await tx.query(`INSERT INTO rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (rate_chart_version_id, fat_percentage, snf_percentage) DO UPDATE SET rate_per_unit = EXCLUDED.rate_per_unit;`, [versionId, cFat, cSnf, cRate]);
                }
            }
            return { chartId, versionId, versionNum };
        });
        res.status(201).json({
            success: true,
            message: 'Draft rate chart version created successfully',
            data: {
                id: created.chartId,
                chartId: created.chartId,
                versionId: created.versionId,
                versionNumber: created.versionNum,
                version: created.versionNum,
                status: 'DRAFT',
                isApproved: false,
                title: title || `${milkCategory} Rate Chart v${created.versionNum}`,
                changeNotes: changeNotes || 'Draft revision created by Dairy Admin',
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 3. Activate Rate Chart Version (Preserving Historical Versions)
router.post('/:id/activate', authenticate, authorizePermission('rate_charts:manage'), async (req, res, next) => {
    try {
        const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
        const requestedOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.query?.organizationId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy rate chart activation blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
        const client = await getStrictRateTenantDb(organizationId);
        const requestedVersionId = typeof req.body?.versionId === 'string' && req.body.versionId.trim() ? req.body.versionId.trim() : null;
        const activation = await client.withTransaction(async (tx) => {
            const chartRes = await tx.query(`SELECT id, organization_id, center_id, milk_category FROM rate_charts WHERE id = $1 LIMIT 1;`, [id]);
            if (chartRes.rows.length === 0) {
                return { notFound: true };
            }
            const chart = chartRes.rows[0];
            if (chart.organization_id && chart.organization_id !== organizationId && req.user?.role !== 'SUPER_ADMIN') {
                return { forbidden: true };
            }
            const versionLookup = requestedVersionId
                ? await tx.query(`SELECT id, version_number FROM rate_chart_versions WHERE id = $1 AND rate_chart_id = $2 LIMIT 1;`, [requestedVersionId, id])
                : await tx.query(`SELECT id, version_number FROM rate_chart_versions WHERE rate_chart_id = $1 ORDER BY version_number DESC LIMIT 1;`, [id]);
            if (versionLookup.rows.length === 0) {
                return { noVersion: true };
            }
            const targetVersion = versionLookup.rows[0];
            // Deactivate sibling active charts for the same organization + category + center scope
            if (chart.center_id) {
                await tx.query(`UPDATE rate_charts SET is_active = FALSE WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 AND id <> $4;`, [chart.organization_id, chart.milk_category, chart.center_id, id]);
            }
            else {
                await tx.query(`UPDATE rate_charts SET is_active = FALSE WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL AND id <> $3;`, [chart.organization_id, chart.milk_category, id]);
            }
            await tx.query(`UPDATE rate_charts SET is_active = TRUE WHERE id = $1;`, [id]);
            const approverId = req.user?.userId || null;
            const isMissingColumnErr = (err) => err?.code === '42703' ||
                /column .* does not exist|published_by|published_at|status/i.test(String(err?.message || ''));
            try {
                await tx.query(`UPDATE rate_chart_versions SET status = 'SUPERSEDED' WHERE rate_chart_id = $1 AND id <> $2 AND status IN ('PUBLISHED', 'APPROVED');`, [id, targetVersion.id]);
            }
            catch (err) {
                if (!isMissingColumnErr(err))
                    throw err;
            }
            const publishQueries = [
                `UPDATE rate_chart_versions SET is_approved = TRUE, approved_by = $2, approved_at = NOW(), status = 'PUBLISHED', published_by = $2, published_at = NOW() WHERE id = $1;`,
                `UPDATE rate_chart_versions SET is_approved = TRUE, approved_by = $2, approved_at = NOW(), status = 'PUBLISHED' WHERE id = $1;`,
                `UPDATE rate_chart_versions SET is_approved = TRUE, approved_by = $2, approved_at = NOW() WHERE id = $1;`,
            ];
            for (let i = 0; i < publishQueries.length; i++) {
                try {
                    await tx.query(publishQueries[i], [targetVersion.id, approverId]);
                    break;
                }
                catch (err) {
                    if (i === publishQueries.length - 1 || !isMissingColumnErr(err)) {
                        throw err;
                    }
                }
            }
            return { notFound: false, forbidden: false, noVersion: false, versionId: targetVersion.id, versionNumber: targetVersion.version_number };
        });
        if (activation.notFound) {
            res.status(404).json({ success: false, error: 'Rate chart not found.' });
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
        res.json({
            success: true,
            message: `Rate chart ${id} activated successfully`,
            data: {
                chartId: id,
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
router.post('/preview', authenticate, authorizePermission('rate_charts:read', 'policies:rate_read', 'collections:view_all', 'collections:intake'), async (req, res, next) => {
    try {
        const requestedOrgId = req.headers['x-dairy-tenant-id'] || req.headers['x-dairy-id'] || req.body?.organizationId;
        if (requestedOrgId && req.user?.organizationId && requestedOrgId !== req.user.organizationId && req.user?.role !== 'SUPER_ADMIN') {
            res.status(403).json({ success: false, error: 'Cross-dairy rate preview blocked.' });
            return;
        }
        const organizationId = req.user?.role === 'SUPER_ADMIN'
            ? (requestedOrgId || req.user?.organizationId)
            : req.user?.organizationId;
        if (!organizationId) {
            res.status(400).json({ success: false, error: 'Dairy context (organizationId) is required' });
            return;
        }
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
        const targetCenterId = typeof centerId === 'string' && centerId.trim()
            ? centerId.trim()
            : (req.user?.centerId || '');
        const evalDate = typeof businessDate === 'string' && businessDate.trim()
            ? businessDate.trim()
            : new Date().toISOString();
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