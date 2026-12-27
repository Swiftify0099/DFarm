import { Router } from 'express';
import crypto from 'node:crypto';
import { tenantDbManager } from '../../infrastructure/database/TenantDatabaseManager.js';
import { isMissingSchemaError } from '../../shared/errors/postgres-error.js';
import { ensureOrganizationInTenantDb, ensureStaffActorInTenantDb, resolveAuthoritativeTenantCenterId, SYNTHETIC_FALLBACK_CENTER_ID, } from '../../infrastructure/database/tenant-mirror.js';
import { PostgresRateChartRepository } from '../../infrastructure/repositories/PostgresRateChartRepository.js';
import { handleRateSync } from '../../modules/rates/rate.routes.js';
import { RateChart } from '../../domain/entities/RateChart.js';
import { financialPolicyResolutionService } from '../../domain/services/FinancialPolicyResolutionService.js';
import { DomainError } from '../../domain/errors/index.js';
import { authenticate, authenticateSseStream } from '../middleware/authenticate.js';
import { authorizePermission } from '../middleware/authorize.js';
import { buildSqlInClause, resolveStaffCenterScope } from '../middleware/centerScope.js';
import { formatDateInTimeZone, roundHalfUp, resolveRateChartAxesMode, validateChartAxesAgainstMeasurementConfig, validateMeasurementCaptureAgainstConfig, validateCategoryPricingMeasurements, } from '@dfarm/shared-types';
import { validateRateMatrix } from '@dfarm/shared-validation';
import { getTimeZoneDayBounds, resolveDairyTimezone } from '../../application/services/DairyTimeService.js';
import { dairyMeasurementConfigService } from '../../application/services/DairyMeasurementConfigService.js';
import { visionOcrService } from '../../integrations/vision/VisionOcrProvider.js';
import { ocrExtractionJobService } from '../../application/services/OcrExtractionJobService.js';
import { sseTicketService } from '../../infrastructure/security/SseTicketService.js';
import { isOriginAllowed } from '../../config/cors.js';
import { AppError } from '../../shared/errors/app-error.js';
import { logger } from '../../shared/logger/index.js';
import { realtimePublisher } from '../../infrastructure/realtime/RealtimeEventPublisher.js';
const router = Router();
const rateChartRepo = new PostgresRateChartRepository();
const getStrictRateTenantDb = async (organizationId) => {
    if (tenantDbManager.isPlatformFederationDairy(organizationId)) {
        throw new DomainError('Operational rate charts require a concrete dairy organization context', 'INVALID_TENANT_CONTEXT', 400);
    }
    return tenantDbManager.getStrictTenantDb(organizationId);
};
async function getRateSchemaCapabilities(queryFn) {
    try {
        const res = await queryFn.query(`SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_name IN ('rate_charts', 'rate_chart_versions', 'rate_chart_cells')
         AND column_name IN ('axes_mode', 'degree_min', 'ocr_source_metadata', 'degree_percentage', 'status');`);
        const cols = new Set((res.rows || []).map((r) => `${r.table_name}.${r.column_name}`));
        return {
            hasChartAxesMode: cols.has('rate_charts.axes_mode'),
            hasVersionAxesMode: cols.has('rate_chart_versions.axes_mode'),
            hasVersionDegreeBounds: cols.has('rate_chart_versions.degree_min'),
            hasVersionOcrMetadata: cols.has('rate_chart_versions.ocr_source_metadata'),
            hasCellDegreePercentage: cols.has('rate_chart_cells.degree_percentage'),
            hasVersionStatus: cols.has('rate_chart_versions.status'),
        };
    }
    catch {
        return {
            hasChartAxesMode: true,
            hasVersionAxesMode: true,
            hasVersionDegreeBounds: true,
            hasVersionOcrMetadata: true,
            hasCellDegreePercentage: true,
            hasVersionStatus: true,
        };
    }
}
async function batchInsertRateCells(queryFn, versionId, cells, replaceExisting = false) {
    if (cells.length === 0)
        return;
    // Deduplicate cells in memory so partial unique indexes in migration 059 never reject duplicates
    const deduped = new Map();
    for (const c of cells) {
        const f = roundHalfUp(c.fat, 2);
        const s = c.snf !== null && c.snf !== undefined ? roundHalfUp(c.snf, 2) : null;
        const d = c.degree !== null && c.degree !== undefined ? roundHalfUp(c.degree, 2) : null;
        const key = `${f}|${s === null ? 'NULL' : s}|${d === null ? 'NULL' : d}`;
        deduped.set(key, { fat: f, snf: s, degree: d, rate: roundHalfUp(c.rate, 2) });
    }
    const uniqueCells = Array.from(deduped.values());
    if (replaceExisting) {
        await queryFn.query(`DELETE FROM rate_chart_cells WHERE rate_chart_version_id = $1;`, [versionId]);
    }
    const schemaCaps = await getRateSchemaCapabilities(queryFn);
    const CHUNK_SIZE = 200;
    for (let i = 0; i < uniqueCells.length; i += CHUNK_SIZE) {
        const chunk = uniqueCells.slice(i, i + CHUNK_SIZE);
        if (schemaCaps.hasCellDegreePercentage) {
            const params = [versionId];
            const placeholders = [];
            for (const c of chunk) {
                const fIdx = params.push(c.fat);
                const sIdx = params.push(c.snf);
                const dIdx = params.push(c.degree);
                const rIdx = params.push(c.rate);
                placeholders.push(`($1, $${fIdx}, $${sIdx}, $${dIdx}, $${rIdx})`);
            }
            await queryFn.query(`INSERT INTO rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, degree_percentage, rate_per_unit)
         VALUES ${placeholders.join(', ')};`, params);
        }
        else {
            const legacyParams = [versionId];
            const legacyPlaceholders = [];
            for (const c of chunk) {
                const fIdx = legacyParams.push(c.fat);
                const sIdx = legacyParams.push(c.snf ?? 0);
                const rIdx = legacyParams.push(c.rate);
                legacyPlaceholders.push(`($1, $${fIdx}, $${sIdx}, $${rIdx})`);
            }
            await queryFn.query(`INSERT INTO rate_chart_cells (rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit)
         VALUES ${legacyPlaceholders.join(', ')};`, legacyParams);
        }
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
        const rateReadPermissions = [
            'VIEW_RATE_CHARTS',
            'rate_charts:read',
            'policies:rate_read',
            'collections:view_all',
            'collections:intake',
        ];
        const rawRequestedCenterId = req.query['centerId'] ||
            req.headers['x-center-id'];
        const requestedAll = String(req.query['allCenters'] || '').trim().toLowerCase() === 'true' ||
            String(req.query['scope'] || '').trim().toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            requestedCenterId: rawRequestedCenterId,
            requestedAll,
            organizationId,
            db: client,
            requiredOrgPermissions: rateReadPermissions,
            requiredCenterPermissions: rateReadPermissions,
            allowSuperAdmin: true,
        });
        const queryParams = [organizationId];
        let centerWhereClause = '';
        if (!centerScope.isOrganizationWide) {
            if (!centerScope.allowedCenterIds || centerScope.allowedCenterIds.length === 0) {
                res.status(403).json({
                    success: false,
                    code: 'CENTER_ASSIGNMENT_REQUIRED',
                    error: 'No verified collection-center assignment found for rate chart access.',
                });
                return;
            }
            const centerInClause = buildSqlInClause('rc.center_id::text', centerScope.allowedCenterIds, queryParams);
            centerWhereClause = ` AND (rc.center_id IS NULL OR ${centerInClause})`;
        }
        const richQuery = `
        SELECT 
          rc.id AS chart_id,
          rc.organization_id,
          rc.center_id,
          rc.name,
          rc.milk_category,
          rc.pricing_type,
          rc.axes_mode AS chart_axes_mode,
          rc.is_active,
          rcv.id AS version_id,
          rcv.version_number,
          rcv.status AS version_status,
          rcv.axes_mode AS version_axes_mode,
          rcv.is_approved,
          rcv.base_rate,
          rcv.base_fat,
          rcv.base_snf,
          rcv.fat_min,
          rcv.fat_max,
          rcv.snf_min,
          rcv.snf_max,
          rcv.degree_min,
          rcv.degree_max,
          rcv.ocr_source_metadata,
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
        WHERE rc.organization_id = $1${centerWhereClause}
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
        WHERE rc.organization_id = $1${centerWhereClause}
        ORDER BY rc.milk_category ASC, rcv.version_number DESC;
      `;
        let result;
        try {
            result = await client.query(richQuery, queryParams);
        }
        catch (err) {
            if (isMissingSchemaError(err)) {
                result = await client.query(baseQuery, queryParams);
            }
            else {
                throw err;
            }
        }
        const versionIds = result.rows
            .map((r) => r.version_id)
            .filter((v) => typeof v === 'string' && v.length > 0);
        const cellsByVersionId = new Map();
        if (versionIds.length > 0) {
            const placeholders = versionIds.map((_, idx) => `$${idx + 1}`).join(', ');
            let cellRows = [];
            try {
                const cRes = await client.query(`SELECT rate_chart_version_id, fat_percentage, snf_percentage, degree_percentage, rate_per_unit
             FROM rate_chart_cells
             WHERE rate_chart_version_id IN (${placeholders})
             ORDER BY fat_percentage ASC, snf_percentage ASC NULLS FIRST, degree_percentage ASC NULLS FIRST;`, versionIds);
                cellRows = cRes.rows;
            }
            catch (err) {
                if (isMissingSchemaError(err)) {
                    const cRes = await client.query(`SELECT rate_chart_version_id, fat_percentage, snf_percentage, rate_per_unit
               FROM rate_chart_cells
               WHERE rate_chart_version_id IN (${placeholders})
               ORDER BY fat_percentage ASC, snf_percentage ASC;`, versionIds);
                    cellRows = cRes.rows;
                }
            }
            for (const cr of cellRows) {
                const vid = String(cr.rate_chart_version_id);
                if (!cellsByVersionId.has(vid)) {
                    cellsByVersionId.set(vid, []);
                }
                cellsByVersionId.get(vid).push({
                    fat: Number(cr.fat_percentage),
                    snf: cr.snf_percentage !== null && cr.snf_percentage !== undefined ? Number(cr.snf_percentage) : null,
                    degree: cr.degree_percentage !== null && cr.degree_percentage !== undefined ? Number(cr.degree_percentage) : null,
                    ratePerLiter: Number(cr.rate_per_unit),
                });
            }
        }
        const charts = result.rows.map((row) => {
            const formula = row.formula_definition || null;
            const versionStatus = row.version_status
                ? String(row.version_status).toUpperCase()
                : (row.is_active && row.is_approved ? 'PUBLISHED' : 'DRAFT');
            const versionCells = row.version_id ? cellsByVersionId.get(String(row.version_id)) || [] : [];
            const resolvedAxesMode = row.version_axes_mode || row.chart_axes_mode || formula?.axesMode || 'FAT_SNF';
            return {
                // Unique composite row id guarantees zero duplicate React table keys across versions
                id: row.version_id || row.chart_id,
                chartId: row.chart_id,
                versionId: row.version_id || null,
                title: formula?.versionTitle || row.name,
                name: row.name,
                milkCategory: row.milk_category,
                pricingType: formula?.pricingType || row.pricing_type,
                axesMode: resolvedAxesMode,
                pricingMode: formula?.pricingMode || ((formula?.pricingType || row.pricing_type) === 'GRID' ? 'MANUAL_MATRIX' : 'FORMULA'),
                centerScope: row.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
                centerId: row.center_id || null,
                version: row.version_number ?? null,
                versionNumber: row.version_number ?? null,
                baseRatePerLiter: row.base_rate !== null && row.base_rate !== undefined ? Number(row.base_rate) : null,
                baseRate: row.base_rate !== null && row.base_rate !== undefined ? Number(row.base_rate) : null,
                baseFat: row.base_fat !== null && row.base_fat !== undefined ? Number(row.base_fat) : null,
                baseSnf: row.base_snf !== null && row.base_snf !== undefined ? Number(row.base_snf) : null,
                baseDegree: formula?.baseDegree ?? null,
                minFat: row.fat_min !== null && row.fat_min !== undefined ? Number(row.fat_min) : (formula?.minFat ?? null),
                maxFat: row.fat_max !== null && row.fat_max !== undefined ? Number(row.fat_max) : (formula?.maxFat ?? null),
                fatStep: formula?.fatStep ?? 0.2,
                minSnf: row.snf_min !== null && row.snf_min !== undefined ? Number(row.snf_min) : (formula?.minSnf ?? null),
                maxSnf: row.snf_max !== null && row.snf_max !== undefined ? Number(row.snf_max) : (formula?.maxSnf ?? null),
                snfStep: formula?.snfStep ?? 0.1,
                minDegree: row.degree_min !== null && row.degree_min !== undefined ? Number(row.degree_min) : (formula?.minDegree ?? null),
                maxDegree: row.degree_max !== null && row.degree_max !== undefined ? Number(row.degree_max) : (formula?.maxDegree ?? null),
                degreeStep: formula?.degreeStep ?? 1,
                fatFactor: formula && formula.fatFactor !== undefined && formula.fatFactor !== null ? Number(formula.fatFactor) : null,
                snfFactor: formula && formula.snfFactor !== undefined && formula.snfFactor !== null ? Number(formula.snfFactor) : null,
                degreeFactor: formula && formula.degreeFactor !== undefined && formula.degreeFactor !== null ? Number(formula.degreeFactor) : null,
                formulaDefinition: formula,
                ocrSourceMetadata: row.ocr_source_metadata || null,
                cells: versionCells,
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
                cellCount: versionCells.length || Number(row.cell_count || 0),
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
// 1c. GET /api/v1/rate-charts/versions/:versionId/cells - Fetch persisted cells for a specific version
router.get('/versions/:versionId/cells', authenticate, authorizePermission('VIEW_RATE_CHARTS', 'rate_charts:read', 'policies:rate_read'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const versionId = String(req.params.versionId || '').trim();
        const client = await getStrictRateTenantDb(organizationId);
        const cellReadPermissions = [
            'VIEW_RATE_CHARTS',
            'rate_charts:read',
            'policies:rate_read',
        ];
        const rawRequestedCenterId = req.query['centerId'] ||
            req.headers['x-center-id'];
        const requestedAll = String(req.query['allCenters'] || '').trim().toLowerCase() === 'true' ||
            String(req.query['scope'] || '').trim().toUpperCase() === 'ALL';
        const centerScope = await resolveStaffCenterScope(req, {
            requestedCenterId: rawRequestedCenterId,
            requestedAll,
            organizationId,
            db: client,
            requiredOrgPermissions: cellReadPermissions,
            requiredCenterPermissions: cellReadPermissions,
            allowSuperAdmin: true,
        });
        let verRes;
        try {
            verRes = await client.query(`SELECT rcv.id, rc.center_id, COALESCE(rcv.axes_mode, rc.axes_mode, rcv.formula_definition->>'axesMode', 'FAT_SNF') AS axes_mode, rc.milk_category
           FROM rate_chart_versions rcv
           JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
           WHERE rcv.id = $1 AND rc.organization_id = $2
           LIMIT 1;`, [versionId, organizationId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            verRes = await client.query(`SELECT rcv.id, rc.center_id, COALESCE(rcv.formula_definition->>'axesMode', 'FAT_SNF') AS axes_mode, rc.milk_category
           FROM rate_chart_versions rcv
           JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
           WHERE rcv.id = $1 AND rc.organization_id = $2
           LIMIT 1;`, [versionId, organizationId]);
        }
        if (verRes.rows.length === 0) {
            res.status(404).json({ success: false, error: 'Rate chart version not found.' });
            return;
        }
        const chartCenterId = verRes.rows[0].center_id ? String(verRes.rows[0].center_id) : null;
        if (!centerScope.isOrganizationWide &&
            chartCenterId !== null &&
            !centerScope.allowedCenterIds.some((c) => c.toLowerCase() === chartCenterId.toLowerCase())) {
            res.status(403).json({
                success: false,
                code: 'CROSS_CENTER_ACCESS_DENIED',
                error: 'Access denied: rate chart version belongs to another collection center.',
            });
            return;
        }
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
        res.json({
            success: true,
            data: {
                versionId,
                axesMode: verRes.rows[0].axes_mode,
                milkCategory: verRes.rows[0].milk_category,
                cells: cellsRes.rows.map((c) => ({
                    fat: Number(c.fat_percentage),
                    snf: c.snf_percentage !== null && c.snf_percentage !== undefined ? Number(c.snf_percentage) : null,
                    degree: c.degree_percentage !== null && c.degree_percentage !== undefined ? Number(c.degree_percentage) : null,
                    ratePerLiter: Number(c.rate_per_unit),
                })),
            },
        });
    }
    catch (err) {
        next(err);
    }
});
// 1d. POST /api/v1/rate-charts/ocr-extract - Vision OCR extraction (preview only; supports JSON or SSE keep-alive streaming)
router.post('/ocr-extract', authenticate, authorizePermission('CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    const disconnectController = new AbortController();
    const onClose = () => {
        if (!res.writableEnded) {
            disconnectController.abort();
        }
    };
    res.on('close', onClose);
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const { fileBase64, mimeType, fileName, milkCategory, targetAxesMode, centerId } = req.body || {};
        if (!fileBase64 || !mimeType) {
            res.status(400).json({
                success: false,
                code: 'OCR_DOCUMENT_REQUIRED',
                error: 'fileBase64 and mimeType (JPG, PNG, WebP, or PDF) are required for rate chart OCR extraction.',
            });
            return;
        }
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, typeof centerId === 'string' && centerId.trim() ? centerId.trim() : null);
        const wantsSse = String(req.headers['accept'] || '').toLowerCase().includes('text/event-stream') ||
            String(req.query['stream'] || '').toLowerCase() === 'true';
        const routeTimeoutOverride = !wantsSse && Boolean(process.env['RENDER']) && !process.env['VISION_OCR_TIMEOUT_MS']
            ? { timeoutMs: 85000 }
            : undefined;
        const explicitMilkCategory = milkCategory === 'BUFFALO' || milkCategory === 'COW' ? milkCategory : undefined;
        // Preserve undefined when caller omits targetAxesMode so Vision OCR detects source chart axes
        // independently of the dairy's global target configuration.
        const explicitTargetAxesMode = targetAxesMode === 'FAT_ONLY' || targetAxesMode === 'FAT_SNF' || targetAxesMode === 'FAT_SNF_DEGREE'
            ? targetAxesMode
            : undefined;
        if (!wantsSse) {
            const extracted = await visionOcrService.extractRateMatrix({
                fileBase64: String(fileBase64),
                mimeType: String(mimeType),
                fileName: typeof fileName === 'string' ? fileName : undefined,
                milkCategoryHint: explicitMilkCategory,
                targetAxesMode: explicitTargetAxesMode,
                measurementConfig,
                signal: disconnectController.signal,
            }, routeTimeoutOverride);
            res.json({
                success: true,
                data: {
                    ...extracted,
                    requiresAdminReview: true,
                    autoPublished: false,
                },
            });
            return;
        }
        const requestOrigin = req.headers.origin;
        const sseHeaders = {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
        };
        if (requestOrigin && isOriginAllowed(requestOrigin)) {
            sseHeaders['Access-Control-Allow-Origin'] = requestOrigin;
            sseHeaders['Access-Control-Allow-Credentials'] = 'true';
            sseHeaders['Vary'] = 'Origin';
        }
        res.writeHead(200, sseHeaders);
        res.flushHeaders?.();
        const writeSse = (event, payload) => {
            if (res.writableEnded || res.destroyed)
                return;
            res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
            res.flush?.();
        };
        const heartbeat = setInterval(() => {
            if (res.writableEnded || res.destroyed) {
                clearInterval(heartbeat);
                return;
            }
            try {
                res.write(': keepalive\n\n');
                res.flush?.();
            }
            catch {
                clearInterval(heartbeat);
            }
        }, 15_000);
        heartbeat.unref?.();
        writeSse('progress', { stage: 'STARTED', progressPercent: 10 });
        try {
            const extracted = await visionOcrService.extractRateMatrix({
                fileBase64: String(fileBase64),
                mimeType: String(mimeType),
                fileName: typeof fileName === 'string' ? fileName : undefined,
                milkCategoryHint: explicitMilkCategory,
                targetAxesMode: explicitTargetAxesMode,
                measurementConfig,
                signal: disconnectController.signal,
                onProgress: (prog) => writeSse('progress', prog),
            }, routeTimeoutOverride);
            writeSse('completed', {
                success: true,
                data: {
                    ...extracted,
                    requiresAdminReview: true,
                    autoPublished: false,
                },
            });
        }
        catch (streamErr) {
            const code = streamErr instanceof AppError ? streamErr.code : String(streamErr?.code || 'OCR_EXTRACTION_FAILED');
            const message = streamErr instanceof Error ? streamErr.message : 'Vision OCR extraction failed.';
            const details = streamErr instanceof AppError ? streamErr.details : streamErr?.details;
            writeSse('error', {
                success: false,
                error: { code, message, details },
            });
        }
        finally {
            clearInterval(heartbeat);
            if (!res.writableEnded)
                res.end();
        }
    }
    catch (err) {
        next(err);
    }
    finally {
        res.off('close', onClose);
    }
});
// 1e. Asynchronous OCR Job Endpoints (prevents Render 100s ingress timeout on long-running Vision OCR)
router.post('/ocr-jobs/sse-ticket', authenticate, authorizePermission('CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res) => {
    const organizationId = resolveRateOrganizationId(req, res);
    if (!organizationId || !req.user)
        return;
    const ticket = sseTicketService.issueTicket(req.user, 30);
    res.json({
        success: true,
        ticket,
        expiresInSeconds: 30,
        organizationId,
        data: {
            ticket,
            expiresInSeconds: 30,
            organizationId,
        },
    });
});
router.post('/ocr-jobs', authenticate, authorizePermission('CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const { fileBase64, mimeType, fileName, milkCategory, targetAxesMode, centerId, idempotencyKey: bodyIdempotencyKey, sourceWidth, sourceHeight, preprocessingDurationMs, } = req.body || {};
        if (!fileBase64 || !mimeType) {
            res.status(400).json({
                success: false,
                code: 'OCR_DOCUMENT_REQUIRED',
                error: 'fileBase64 and mimeType (JPG, PNG, WebP, or PDF) are required for rate chart OCR extraction.',
            });
            return;
        }
        let resolvedCenterId = null;
        if (typeof centerId === 'string' && centerId.trim()) {
            const client = await getStrictRateTenantDb(organizationId);
            const authoritativeCenterId = await resolveAuthoritativeTenantCenterId(client, organizationId, centerId.trim());
            if (!authoritativeCenterId) {
                res.status(400).json({
                    success: false,
                    code: 'INVALID_CENTER_SCOPE',
                    error: `Target collection center '${centerId}' does not exist in this dairy.`,
                });
                return;
            }
            resolvedCenterId = authoritativeCenterId;
        }
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, resolvedCenterId);
        const headerIdempotencyKey = req.headers['idempotency-key'] ||
            req.headers['x-idempotency-key'] ||
            undefined;
        const idempotencyKey = (typeof bodyIdempotencyKey === 'string' && bodyIdempotencyKey.trim()) ||
            (typeof headerIdempotencyKey === 'string' && headerIdempotencyKey.trim()) ||
            undefined;
        const requestId = String(req.id || req.headers['x-request-id'] || '').trim() || crypto.randomUUID();
        const normalizedCategory = milkCategory === 'BUFFALO' ? 'BUFFALO' : 'COW';
        const explicitTargetAxesMode = targetAxesMode === 'FAT_ONLY' || targetAxesMode === 'FAT_SNF' || targetAxesMode === 'FAT_SNF_DEGREE'
            ? targetAxesMode
            : undefined;
        const { job, deduplicated } = await ocrExtractionJobService.createOrReuseJob({
            organizationId,
            centerId: resolvedCenterId,
            createdBy: req.user?.userId || null,
            requestId,
            idempotencyKey,
            fileBase64: String(fileBase64),
            mimeType: String(mimeType),
            fileName: typeof fileName === 'string' ? fileName : undefined,
            milkCategory: normalizedCategory,
            targetAxesMode: explicitTargetAxesMode,
            measurementConfig,
            sourceWidth: Number.isFinite(Number(sourceWidth)) ? Number(sourceWidth) : null,
            sourceHeight: Number.isFinite(Number(sourceHeight)) ? Number(sourceHeight) : null,
            preprocessingDurationMs: Number.isFinite(Number(preprocessingDurationMs))
                ? Math.max(0, Math.round(Number(preprocessingDurationMs)))
                : null,
        });
        res.status(deduplicated ? 200 : 202).json({
            success: true,
            deduplicated,
            data: ocrExtractionJobService.toPublicJobView(job),
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/ocr-jobs/:jobId', authenticate, authorizePermission('CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const jobId = String(req.params['jobId'] || '').trim();
        const job = await ocrExtractionJobService.getJob(organizationId, jobId);
        if (!job) {
            res.status(404).json({
                success: false,
                code: 'OCR_JOB_NOT_FOUND',
                error: 'OCR extraction job was not found or has expired for this organization.',
            });
            return;
        }
        res.json({
            success: true,
            data: ocrExtractionJobService.toPublicJobView(job),
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/ocr-jobs/:jobId/events', authenticateSseStream, authorizePermission('CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res) => {
    const requestOrigin = req.headers.origin;
    if (requestOrigin && !isOriginAllowed(requestOrigin)) {
        res.status(403).json({
            success: false,
            code: 'CORS_ORIGIN_FORBIDDEN',
            error: 'Origin is not allowed by CORS policy',
        });
        return;
    }
    const organizationId = resolveRateOrganizationId(req, res);
    if (!organizationId)
        return;
    const jobId = String(req.params['jobId'] || '').trim();
    const job = await ocrExtractionJobService.getJob(organizationId, jobId);
    if (!job) {
        res.status(404).json({
            success: false,
            code: 'OCR_JOB_NOT_FOUND',
            error: 'OCR extraction job was not found or has expired for this organization.',
        });
        return;
    }
    const sseHeaders = {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    };
    if (requestOrigin) {
        sseHeaders['Access-Control-Allow-Origin'] = requestOrigin;
        sseHeaders['Access-Control-Allow-Credentials'] = 'true';
        sseHeaders['Vary'] = 'Origin';
    }
    res.writeHead(200, sseHeaders);
    res.flushHeaders?.();
    const subscribed = await ocrExtractionJobService.subscribeJobEvents(organizationId, jobId, res);
    if (!subscribed && !res.writableEnded) {
        res.end();
    }
});
router.post('/ocr-jobs/:jobId/cancel', authenticate, authorizePermission('CREATE_RATE_CHART', 'EDIT_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const jobId = String(req.params['jobId'] || '').trim();
        const job = await ocrExtractionJobService.cancelJob(organizationId, jobId);
        if (!job) {
            res.status(404).json({
                success: false,
                code: 'OCR_JOB_NOT_FOUND',
                error: 'OCR extraction job was not found for this organization.',
            });
            return;
        }
        logger.info({
            requestId: job.requestId,
            jobId: job.jobId,
            organizationId,
            status: job.status,
        }, 'OCR extraction job cancelled');
        res.json({
            success: true,
            data: ocrExtractionJobService.toPublicJobView(job),
        });
    }
    catch (err) {
        next(err);
    }
});
// 2. Create Draft Rate Chart Version (CREATE_RATE_CHART permission)
router.post('/draft', authenticate, authorizePermission('CREATE_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const { title, milkCategory, pricingMode: rawPricingMode, axesMode: rawAxesMode, baseRatePerLiter, baseFat: rawBaseFat, minFat: rawMinFat, maxFat: rawMaxFat, fatStep: rawFatStep, baseSnf: rawBaseSnf, minSnf: rawMinSnf, maxSnf: rawMaxSnf, snfStep: rawSnfStep, baseDegree: rawBaseDegree, minDegree: rawMinDegree, maxDegree: rawMaxDegree, degreeStep: rawDegreeStep, effectiveDate, changeNotes, pricingType: rawPricingType, fatFactor: rawFatFactor, snfFactor: rawSnfFactor, degreeFactor: rawDegreeFactor, formulaDefinition: rawFormulaDef, cells: rawCells, ocrSourceMetadata, centerId: rawCenterId, } = req.body || {};
        if (!milkCategory || (milkCategory !== 'COW' && milkCategory !== 'BUFFALO')) {
            res.status(400).json({ success: false, error: 'Valid milkCategory (COW or BUFFALO) is required.' });
            return;
        }
        if (ocrSourceMetadata &&
            typeof ocrSourceMetadata === 'object' &&
            ocrSourceMetadata.detectedMilkCategory &&
            (ocrSourceMetadata.detectedMilkCategory === 'COW' ||
                ocrSourceMetadata.detectedMilkCategory === 'BUFFALO') &&
            ocrSourceMetadata.detectedMilkCategory !== milkCategory &&
            ocrSourceMetadata.categoryMismatchConfirmed !== true) {
            res.status(400).json({
                success: false,
                code: 'OCR_CATEGORY_MISMATCH_CONFIRMATION_REQUIRED',
                error: `Source document was detected as ${ocrSourceMetadata.detectedMilkCategory} milk, but draft category is ${milkCategory}. Switch category or explicitly confirm the mismatch override before saving.`,
            });
            return;
        }
        const client = await getStrictRateTenantDb(organizationId);
        await ensureOrganizationInTenantDb(client, organizationId);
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
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, targetCenterId);
        const inferredFromPayload = resolveRateChartAxesMode({
            pricingType: rawPricingType,
            fatFactor: rawFatFactor,
            snfFactor: rawSnfFactor,
            degreeFactor: rawDegreeFactor,
            formulaDefinition: rawFormulaDef,
            cells: Array.isArray(rawCells)
                ? rawCells.map((c) => ({
                    fat: c?.fat ?? c?.fatPercentage,
                    snf: c?.snf ?? c?.snfPercentage ?? null,
                    degree: c?.degree ?? c?.degreePercentage ?? null,
                }))
                : [],
        });
        const axesMode = rawAxesMode === 'FAT_ONLY' || rawAxesMode === 'FAT_SNF' || rawAxesMode === 'FAT_SNF_DEGREE'
            ? rawAxesMode
            : inferredFromPayload.axesMode || 'FAT_SNF';
        const isManualOrOcrMatrix = rawPricingMode === 'MANUAL_MATRIX' ||
            rawPricingMode === 'VISION_OCR' ||
            rawPricingType === 'GRID';
        const hasCells = Array.isArray(rawCells) && rawCells.length > 0;
        if (isManualOrOcrMatrix && !hasCells) {
            res.status(400).json({
                success: false,
                code: 'MANUAL_MATRIX_CELLS_REQUIRED',
                error: 'Manual Matrix / Vision OCR draft requires explicit positive matrix cells. Formula auto-generation is disabled in Matrix mode.',
            });
            return;
        }
        const parsedInputCells = [];
        if (hasCells) {
            for (const cell of rawCells) {
                const cFat = Number(cell.fatPercentage ?? cell.fat);
                const rawCellSnf = cell.snfPercentage !== undefined ? cell.snfPercentage : cell.snf;
                const cSnf = axesMode === 'FAT_ONLY'
                    ? null
                    : rawCellSnf !== undefined && rawCellSnf !== null && rawCellSnf !== ''
                        ? Number(rawCellSnf)
                        : NaN;
                const rawCellDeg = cell.degreePercentage !== undefined ? cell.degreePercentage : cell.degree;
                const cDeg = axesMode === 'FAT_SNF_DEGREE'
                    ? rawCellDeg !== undefined && rawCellDeg !== null && rawCellDeg !== ''
                        ? Number(rawCellDeg)
                        : NaN
                    : null;
                const cRate = Number(cell.ratePerUnit ?? cell.ratePerLiter ?? cell.rate);
                if (!Number.isFinite(cFat) ||
                    (cSnf !== null && !Number.isFinite(cSnf)) ||
                    (cDeg !== null && !Number.isFinite(cDeg)) ||
                    !Number.isFinite(cRate) ||
                    cRate <= 0) {
                    res.status(400).json({
                        success: false,
                        code: 'INVALID_RATE_CELL',
                        error: `All rate matrix cells must contain finite positive values matching axesMode=${axesMode}.`,
                    });
                    return;
                }
                parsedInputCells.push({ fat: cFat, snf: cSnf, degree: cDeg, rate: cRate });
            }
            const matrixValidation = validateRateMatrix(parsedInputCells.map((c) => ({
                fatPercentage: c.fat,
                snfPercentage: c.snf,
                degreePercentage: c.degree,
                ratePerUnit: c.rate,
            })), milkCategory, axesMode, {
                fatMin: measurementConfig.fatMin,
                fatMax: measurementConfig.fatMax,
                snfMin: measurementConfig.snfMin,
                snfMax: measurementConfig.snfMax,
                degreeMin: measurementConfig.degreeMin,
                degreeMax: measurementConfig.degreeMax,
            });
            if (!matrixValidation.isValid) {
                res.status(400).json({
                    success: false,
                    code: 'MATRIX_VALIDATION_FAILED',
                    error: `Matrix validation failed: ${matrixValidation.errors.join('; ')}`,
                });
                return;
            }
        }
        const rawBaseRate = baseRatePerLiter !== undefined && baseRatePerLiter !== null
            ? Number(baseRatePerLiter)
            : (parsedInputCells[0]?.rate ?? NaN);
        if (!Number.isFinite(rawBaseRate) || rawBaseRate <= 0) {
            res.status(400).json({ success: false, error: 'baseRatePerLiter must be a positive number.' });
            return;
        }
        const baseRate = rawBaseRate;
        const fatInput = rawBaseFat ?? rawMinFat ?? parsedInputCells[0]?.fat;
        const snfInput = axesMode === 'FAT_ONLY' ? null : (rawBaseSnf ?? rawMinSnf ?? parsedInputCells[0]?.snf);
        const degInput = axesMode === 'FAT_SNF_DEGREE' ? (rawBaseDegree ?? rawMinDegree ?? parsedInputCells[0]?.degree) : null;
        if (fatInput === undefined || fatInput === null) {
            res.status(400).json({
                success: false,
                error: 'Explicit baseline Fat (baseFat/minFat) percentage is required.',
            });
            return;
        }
        if (axesMode !== 'FAT_ONLY' && (snfInput === undefined || snfInput === null)) {
            res.status(400).json({
                success: false,
                error: 'Explicit baseline SNF (baseSnf/minSnf) percentage is required for SNF-enabled rate charts.',
            });
            return;
        }
        const fat = Number(fatInput);
        const snf = snfInput !== null && snfInput !== undefined ? Number(snfInput) : null;
        const degree = degInput !== null && degInput !== undefined ? Number(degInput) : null;
        const fatValues = parsedInputCells.map((c) => c.fat);
        const snfValues = parsedInputCells.map((c) => c.snf).filter((v) => v !== null);
        const degValues = parsedInputCells.map((c) => c.degree).filter((v) => v !== null);
        const minFat = rawMinFat !== undefined ? Number(rawMinFat) : (fatValues.length ? Math.min(...fatValues) : fat);
        const maxFat = rawMaxFat !== undefined ? Number(rawMaxFat) : (fatValues.length ? Math.max(...fatValues) : null);
        const fatStep = rawFatStep !== undefined ? Number(rawFatStep) : 0.2;
        const minSnf = axesMode === 'FAT_ONLY' ? null : (rawMinSnf !== undefined ? Number(rawMinSnf) : (snfValues.length ? Math.min(...snfValues) : snf));
        const maxSnf = axesMode === 'FAT_ONLY' ? null : (rawMaxSnf !== undefined ? Number(rawMaxSnf) : (snfValues.length ? Math.max(...snfValues) : null));
        const snfStep = rawSnfStep !== undefined ? Number(rawSnfStep) : 0.1;
        const minDegree = axesMode === 'FAT_SNF_DEGREE' ? (rawMinDegree !== undefined ? Number(rawMinDegree) : (degValues.length ? Math.min(...degValues) : degree)) : null;
        const maxDegree = axesMode === 'FAT_SNF_DEGREE' ? (rawMaxDegree !== undefined ? Number(rawMaxDegree) : (degValues.length ? Math.max(...degValues) : null)) : null;
        const degreeStep = rawDegreeStep !== undefined ? Number(rawDegreeStep) : 1;
        if (!Number.isFinite(fat) || fat < 1.0 || fat > 15.0) {
            res.status(400).json({ success: false, error: 'Fat percentage must be between 1.0% and 15.0%.' });
            return;
        }
        if (snf !== null && (!Number.isFinite(snf) || snf < 4.0 || snf > 15.0)) {
            res.status(400).json({ success: false, error: 'SNF percentage must be between 4.0% and 15.0%.' });
            return;
        }
        const fatFactorVal = rawFatFactor ?? rawFormulaDef?.fatFactor;
        const snfFactorVal = rawSnfFactor ?? rawFormulaDef?.snfFactor;
        const degreeFactorVal = rawDegreeFactor ?? rawFormulaDef?.degreeFactor;
        const hasFormulaFactors = !isManualOrOcrMatrix &&
            fatFactorVal !== undefined &&
            fatFactorVal !== null;
        if (hasFormulaFactors) {
            const fNum = Number(fatFactorVal);
            const sNum = snfFactorVal !== undefined && snfFactorVal !== null ? Number(snfFactorVal) : 0;
            if (!Number.isFinite(fNum) || fNum <= 0 || !Number.isFinite(sNum) || sNum < 0) {
                res.status(400).json({
                    success: false,
                    error: 'Formula fatFactor (> 0) and snfFactor (>= 0) must be finite numbers.',
                });
                return;
            }
        }
        if (!isManualOrOcrMatrix && !hasCells && axesMode === 'FAT_SNF_DEGREE') {
            const dNum = degreeFactorVal !== undefined && degreeFactorVal !== null && degreeFactorVal !== '' ? Number(degreeFactorVal) : NaN;
            if (degree === null || !Number.isFinite(degree) || degree < 10 || degree > 50) {
                res.status(400).json({
                    success: false,
                    code: 'DEGREE_FORMULA_PARAMS_REQUIRED',
                    error: 'FAT_SNF_DEGREE formula mode requires a finite baseDegree (10 - 50 CLR).',
                });
                return;
            }
            if (!Number.isFinite(dNum) || dNum <= 0) {
                res.status(400).json({
                    success: false,
                    code: 'DEGREE_FORMULA_PARAMS_REQUIRED',
                    error: 'FAT_SNF_DEGREE formula mode requires a finite positive degreeFactor (> 0).',
                });
                return;
            }
        }
        const pricingType = isManualOrOcrMatrix || hasCells
            ? 'GRID'
            : rawPricingType === 'TOTAL_SOLIDS_FORMULA'
                ? 'TOTAL_SOLIDS_FORMULA'
                : 'TWO_AXIS_FORMULA';
        const creatorId = req.user?.userId || null;
        const creatorName = req.user?.fullName || 'Dairy Operator';
        const formulaMeta = {
            pricingType,
            axesMode,
            pricingMode: rawPricingMode || (pricingType === 'GRID' ? 'MANUAL_MATRIX' : 'FORMULA'),
            fatFactor: pricingType === 'GRID' ? null : (hasFormulaFactors ? Number(fatFactorVal) : (milkCategory === 'COW' ? 4.2 : 5.5)),
            snfFactor: pricingType === 'GRID' ? null : (axesMode === 'FAT_ONLY' ? 0 : (hasFormulaFactors && snfFactorVal != null ? Number(snfFactorVal) : (milkCategory === 'COW' ? 1.8 : 2.1))),
            degreeFactor: axesMode === 'FAT_SNF_DEGREE' && degreeFactorVal != null ? Number(degreeFactorVal) : null,
            baseDegree: degree,
            minFat,
            maxFat,
            fatStep: Number.isFinite(fatStep) && fatStep > 0 ? fatStep : 0.1,
            minSnf,
            maxSnf,
            snfStep: Number.isFinite(snfStep) && snfStep > 0 ? snfStep : 0.1,
            minDegree,
            maxDegree,
            degreeStep: Number.isFinite(degreeStep) && degreeStep > 0 ? degreeStep : 1,
            versionTitle: title || null,
            createdBy: creatorId,
            createdByName: creatorName,
        };
        const formulaJson = JSON.stringify(formulaMeta);
        const mirroredCreator = creatorId ? await ensureStaffActorInTenantDb(client, organizationId, creatorId) : null;
        const safeCreatorId = mirroredCreator?.id || null;
        const tz = await resolveDairyTimezone(organizationId, targetCenterId);
        const effDateStr = typeof effectiveDate === 'string' && effectiveDate.trim()
            ? effectiveDate.trim()
            : formatDateInTimeZone(new Date(), tz);
        // Anchor effective_from at exact start of business day in the Dairy's configured DB timezone (never hardcode +05:30)
        const effectiveFromVal = /^\d{4}-\d{2}-\d{2}$/.test(effDateStr)
            ? getTimeZoneDayBounds(effDateStr, tz).startUtcIso
            : effDateStr;
        const created = await client.withTransaction(async (tx) => {
            const schemaCaps = await getRateSchemaCapabilities(tx);
            const existingChart = await tx.query(targetCenterId
                ? `SELECT id, pricing_type FROM rate_charts WHERE organization_id = $1 AND milk_category = $2 AND center_id = $3 ORDER BY is_active DESC, created_at DESC LIMIT 1;`
                : `SELECT id, pricing_type FROM rate_charts WHERE organization_id = $1 AND milk_category = $2 AND center_id IS NULL ORDER BY is_active DESC, created_at DESC LIMIT 1;`, targetCenterId ? [organizationId, milkCategory, targetCenterId] : [organizationId, milkCategory]);
            let chartId;
            if (existingChart.rows.length > 0) {
                chartId = existingChart.rows[0].id;
                // Do NOT overwrite an active chart's live pricing_type while saving a DRAFT version!
            }
            else {
                const inserted = schemaCaps.hasChartAxesMode
                    ? await tx.query(`INSERT INTO rate_charts (organization_id, center_id, name, milk_category, pricing_type, axes_mode, is_active)
                 VALUES ($1, $2, $3, $4, $5, $6, FALSE) RETURNING id;`, [organizationId, targetCenterId, title || `${milkCategory} Rate Chart`, milkCategory, pricingType, axesMode])
                    : await tx.query(`INSERT INTO rate_charts (organization_id, center_id, name, milk_category, pricing_type, is_active)
                 VALUES ($1, $2, $3, $4, $5, FALSE) RETURNING id;`, [organizationId, targetCenterId, title || `${milkCategory} Rate Chart`, milkCategory, pricingType]);
                chartId = inserted.rows[0].id;
            }
            let versionRes;
            if (schemaCaps.hasVersionAxesMode && schemaCaps.hasVersionDegreeBounds && schemaCaps.hasVersionOcrMetadata && schemaCaps.hasVersionStatus) {
                versionRes = await tx.query(`INSERT INTO rate_chart_versions (
               rate_chart_id, version_number, base_rate, base_fat, base_snf,
               fat_min, fat_max, snf_min, snf_max, degree_min, degree_max, axes_mode, ocr_source_metadata,
               formula_definition, effective_from, notes, is_approved, status
             )
             VALUES (
               $1,
               (SELECT COALESCE(MAX(version_number), 0) + 1 FROM rate_chart_versions WHERE rate_chart_id = $1),
               $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::timestamptz, $15, FALSE, 'DRAFT'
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
                    minDegree,
                    maxDegree,
                    axesMode,
                    ocrSourceMetadata ? JSON.stringify(ocrSourceMetadata) : null,
                    formulaJson,
                    effectiveFromVal,
                    changeNotes || null,
                ]);
            }
            else if (schemaCaps.hasVersionStatus) {
                versionRes = await tx.query(`INSERT INTO rate_chart_versions (
               rate_chart_id, version_number, base_rate, base_fat, base_snf,
               fat_min, fat_max, snf_min, snf_max,
               formula_definition, effective_from, notes, is_approved, status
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
                    snf ?? 0,
                    minFat,
                    maxFat,
                    minSnf,
                    maxSnf,
                    formulaJson,
                    effectiveFromVal,
                    changeNotes || null,
                ]);
            }
            else {
                versionRes = await tx.query(`INSERT INTO rate_chart_versions (
               rate_chart_id, version_number, base_rate, base_fat, base_snf, formula_definition, effective_from, is_approved
             )
             VALUES (
               $1,
               (SELECT COALESCE(MAX(version_number), 0) + 1 FROM rate_chart_versions WHERE rate_chart_id = $1),
               $2, $3, $4, $5::jsonb, $6::timestamptz, FALSE
             )
             RETURNING id, version_number;`, [chartId, baseRate, fat, snf ?? 0, formulaJson, effectiveFromVal]);
            }
            const versionId = versionRes.rows[0].id;
            const versionNum = versionRes.rows[0].version_number;
            if (hasCells) {
                await batchInsertRateCells(tx, versionId, parsedInputCells, true);
            }
            else if (!isManualOrOcrMatrix && maxFat && maxFat >= minFat && (axesMode === 'FAT_ONLY' || (maxSnf !== null && minSnf !== null && maxSnf >= minSnf))) {
                // Persist deterministic grid cells ONLY in Formula mode (NEVER silently auto-generate in Manual Matrix mode)
                const safeFatStep = formulaMeta.fatStep;
                const safeSnfStep = formulaMeta.snfStep;
                const safeDegStep = formulaMeta.degreeStep;
                const generatedCells = [];
                const effFatFactor = formulaMeta.fatFactor ?? 4.2;
                const effSnfFactor = formulaMeta.snfFactor ?? 0;
                const effDegreeFactor = formulaMeta.degreeFactor ?? 0;
                if (axesMode === 'FAT_ONLY') {
                    for (let f = minFat; f <= maxFat + 0.001 && generatedCells.length < 5000; f += safeFatStep) {
                        const rf = roundHalfUp(f, 1);
                        const computed = roundHalfUp(Math.max(1, baseRate + (rf - fat) * effFatFactor), 2);
                        generatedCells.push({ fat: rf, snf: null, degree: null, rate: computed });
                    }
                }
                else if (axesMode === 'FAT_SNF_DEGREE' && minDegree !== null && maxDegree !== null && maxDegree >= minDegree) {
                    for (let d = minDegree; d <= maxDegree + 0.001 && generatedCells.length < 5000; d += safeDegStep) {
                        const rd = roundHalfUp(d, 1);
                        for (let f = minFat; f <= maxFat + 0.001 && generatedCells.length < 5000; f += safeFatStep) {
                            const rf = roundHalfUp(f, 1);
                            for (let s = minSnf; s <= maxSnf + 0.001 && generatedCells.length < 5000; s += safeSnfStep) {
                                const rs = roundHalfUp(s, 1);
                                const computed = roundHalfUp(Math.max(1, baseRate + (rf - fat) * effFatFactor + (rs - (snf ?? rs)) * effSnfFactor + (rd - (degree ?? rd)) * effDegreeFactor), 2);
                                generatedCells.push({ fat: rf, snf: rs, degree: rd, rate: computed });
                            }
                        }
                    }
                }
                else {
                    for (let f = minFat; f <= maxFat + 0.001 && generatedCells.length < 5000; f += safeFatStep) {
                        const rf = roundHalfUp(f, 1);
                        for (let s = minSnf; s <= maxSnf + 0.001 && generatedCells.length < 5000; s += safeSnfStep) {
                            const rs = roundHalfUp(s, 1);
                            const computed = roundHalfUp(Math.max(1, baseRate + (rf - fat) * effFatFactor + (rs - (snf ?? rs)) * effSnfFactor), 2);
                            generatedCells.push({ fat: rf, snf: rs, degree: null, rate: computed });
                        }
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
        let existing;
        try {
            existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, rcv.status, rcv.is_approved, rcv.base_rate, rcv.base_fat, rcv.base_snf,
                  COALESCE(rcv.axes_mode, rc.axes_mode, rcv.formula_definition->>'axesMode', 'FAT_SNF') AS axes_mode, rc.milk_category, rcv.formula_definition
           FROM rate_chart_versions rcv
           JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
           WHERE rcv.id = $1 AND rc.organization_id = $2
           LIMIT 1;`, [versionId, organizationId]);
        }
        catch (err) {
            if (!isMissingSchemaError(err))
                throw err;
            existing = await client.query(`SELECT rcv.id, rcv.rate_chart_id, CASE WHEN COALESCE(rcv.is_approved, FALSE) THEN 'APPROVED' ELSE 'DRAFT' END AS status,
                  rcv.is_approved, rcv.base_rate, rcv.base_fat, rcv.base_snf,
                  COALESCE(rcv.formula_definition->>'axesMode', 'FAT_SNF') AS axes_mode, rc.milk_category, rcv.formula_definition
           FROM rate_chart_versions rcv
           JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
           WHERE rcv.id = $1 AND rc.organization_id = $2
           LIMIT 1;`, [versionId, organizationId]);
        }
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
        const nextAxesMode = body.axesMode === 'FAT_ONLY' || body.axesMode === 'FAT_SNF' || body.axesMode === 'FAT_SNF_DEGREE'
            ? body.axesMode
            : (ver.axes_mode || 'FAT_SNF');
        const nextBaseRate = body.baseRatePerLiter !== undefined ? Number(body.baseRatePerLiter) : Number(ver.base_rate);
        const nextBaseFat = body.baseFat !== undefined ? Number(body.baseFat) : Number(ver.base_fat);
        const nextBaseSnf = nextAxesMode === 'FAT_ONLY'
            ? null
            : body.baseSnf !== undefined
                ? (body.baseSnf !== null ? Number(body.baseSnf) : null)
                : (ver.base_snf !== null ? Number(ver.base_snf) : null);
        if (!Number.isFinite(nextBaseRate) || nextBaseRate <= 0) {
            res.status(400).json({ success: false, error: 'baseRatePerLiter must be a positive finite number.' });
            return;
        }
        if (!Number.isFinite(nextBaseFat) || nextBaseFat < 1.0 || nextBaseFat > 15.0) {
            res.status(400).json({ success: false, error: 'baseFat must be between 1.0% and 15.0%.' });
            return;
        }
        if (nextAxesMode !== 'FAT_ONLY' && (nextBaseSnf === null || !Number.isFinite(nextBaseSnf) || nextBaseSnf < 4.0 || nextBaseSnf > 15.0)) {
            res.status(400).json({ success: false, error: 'baseSnf must be between 4.0% and 15.0% for SNF-enabled charts.' });
            return;
        }
        const existingFormula = ver.formula_definition || {};
        const isFormulaDraft = !Array.isArray(body.cells) && String(existingFormula.pricingType || '') !== 'GRID';
        const nextDegreeFactor = body.degreeFactor !== undefined && body.degreeFactor !== null && body.degreeFactor !== ''
            ? Number(body.degreeFactor)
            : existingFormula.degreeFactor;
        const nextBaseDegree = body.baseDegree !== undefined && body.baseDegree !== null && body.baseDegree !== ''
            ? Number(body.baseDegree)
            : existingFormula.baseDegree;
        if (isFormulaDraft && nextAxesMode === 'FAT_SNF_DEGREE') {
            if (nextBaseDegree === null || nextBaseDegree === undefined || !Number.isFinite(Number(nextBaseDegree)) || Number(nextBaseDegree) < 10 || Number(nextBaseDegree) > 50) {
                res.status(400).json({
                    success: false,
                    code: 'DEGREE_FORMULA_PARAMS_REQUIRED',
                    error: 'FAT_SNF_DEGREE formula mode requires a finite baseDegree (10 - 50 CLR).',
                });
                return;
            }
            if (nextDegreeFactor === null || nextDegreeFactor === undefined || !Number.isFinite(Number(nextDegreeFactor)) || Number(nextDegreeFactor) <= 0) {
                res.status(400).json({
                    success: false,
                    code: 'DEGREE_FORMULA_PARAMS_REQUIRED',
                    error: 'FAT_SNF_DEGREE formula mode requires a finite positive degreeFactor (> 0).',
                });
                return;
            }
        }
        let updatedCells = null;
        if (Array.isArray(body.cells)) {
            if (body.cells.length === 0) {
                res.status(400).json({
                    success: false,
                    code: 'MANUAL_MATRIX_CELLS_REQUIRED',
                    error: 'Manual matrix draft requires at least one valid positive rate cell.',
                });
                return;
            }
            const parsedCells = body.cells.map((cell) => ({
                fat: Number(cell.fatPercentage ?? cell.fat),
                snf: nextAxesMode === 'FAT_ONLY'
                    ? null
                    : (cell.snfPercentage !== undefined && cell.snfPercentage !== null
                        ? Number(cell.snfPercentage)
                        : (cell.snf !== undefined && cell.snf !== null ? Number(cell.snf) : NaN)),
                degree: nextAxesMode === 'FAT_SNF_DEGREE'
                    ? (cell.degreePercentage !== undefined && cell.degreePercentage !== null
                        ? Number(cell.degreePercentage)
                        : (cell.degree !== undefined && cell.degree !== null ? Number(cell.degree) : NaN))
                    : null,
                rate: Number(cell.ratePerUnit ?? cell.ratePerLiter ?? cell.rate),
            }));
            updatedCells = parsedCells;
            const putMc = await dairyMeasurementConfigService.getActiveConfig(organizationId, ver.center_id || null);
            const validation = validateRateMatrix(parsedCells.map((c) => ({
                fatPercentage: c.fat,
                snfPercentage: c.snf,
                degreePercentage: c.degree,
                ratePerUnit: c.rate,
            })), ver.milk_category, nextAxesMode, {
                fatMin: putMc.fatMin,
                fatMax: putMc.fatMax,
                snfMin: putMc.snfMin,
                snfMax: putMc.snfMax,
                degreeMin: putMc.degreeMin,
                degreeMax: putMc.degreeMax,
            });
            if (!validation.isValid) {
                res.status(400).json({
                    success: false,
                    code: 'MATRIX_VALIDATION_FAILED',
                    error: `Matrix validation failed: ${validation.errors.join('; ')}`,
                });
                return;
            }
        }
        const nextFormula = {
            ...existingFormula,
            axesMode: nextAxesMode,
            ...(body.fatFactor !== undefined ? { fatFactor: Number(body.fatFactor) } : {}),
            ...(body.snfFactor !== undefined ? { snfFactor: Number(body.snfFactor) } : {}),
            ...(nextAxesMode === 'FAT_SNF_DEGREE' && nextDegreeFactor !== undefined ? { degreeFactor: nextDegreeFactor } : {}),
            ...(nextAxesMode === 'FAT_SNF_DEGREE' && nextBaseDegree !== undefined ? { baseDegree: nextBaseDegree } : {}),
            ...(body.minFat !== undefined ? { minFat: Number(body.minFat) } : {}),
            ...(body.maxFat !== undefined ? { maxFat: Number(body.maxFat) } : {}),
            ...(body.fatStep !== undefined ? { fatStep: Number(body.fatStep) } : {}),
            ...(body.minSnf !== undefined ? { minSnf: body.minSnf !== null ? Number(body.minSnf) : null } : {}),
            ...(body.maxSnf !== undefined ? { maxSnf: body.maxSnf !== null ? Number(body.maxSnf) : null } : {}),
            ...(body.snfStep !== undefined ? { snfStep: Number(body.snfStep) } : {}),
            ...(body.minDegree !== undefined ? { minDegree: body.minDegree !== null ? Number(body.minDegree) : null } : {}),
            ...(body.maxDegree !== undefined ? { maxDegree: body.maxDegree !== null ? Number(body.maxDegree) : null } : {}),
            ...(body.degreeStep !== undefined ? { degreeStep: Number(body.degreeStep) } : {}),
            ...(body.title ? { versionTitle: body.title } : {}),
        };
        const tz = await resolveDairyTimezone(organizationId, null);
        const nextEffectiveFrom = typeof body.effectiveDate === 'string' && body.effectiveDate.trim()
            ? (/^\d{4}-\d{2}-\d{2}$/.test(body.effectiveDate.trim())
                ? getTimeZoneDayBounds(body.effectiveDate.trim(), tz).startUtcIso
                : body.effectiveDate.trim())
            : null;
        await client.withTransaction(async (tx) => {
            const schemaCaps = await getRateSchemaCapabilities(tx);
            if (schemaCaps.hasVersionAxesMode && schemaCaps.hasVersionDegreeBounds && schemaCaps.hasVersionStatus) {
                await tx.query(`UPDATE rate_chart_versions
             SET base_rate = $2,
                 base_fat = $3,
                 base_snf = $4,
                 axes_mode = $5,
                 formula_definition = $6::jsonb,
                 notes = COALESCE($7, notes),
                 fat_min = COALESCE($8, fat_min),
                 fat_max = COALESCE($9, fat_max),
                 snf_min = CASE WHEN $15 THEN NULL ELSE COALESCE($10, snf_min) END,
                 snf_max = CASE WHEN $15 THEN NULL ELSE COALESCE($11, snf_max) END,
                 degree_min = CASE WHEN $16 THEN COALESCE($12, degree_min) ELSE NULL END,
                 degree_max = CASE WHEN $16 THEN COALESCE($13, degree_max) ELSE NULL END,
                 effective_from = COALESCE($14::timestamptz, effective_from),
                 updated_at = NOW()
             WHERE id = $1;`, [
                    versionId,
                    nextBaseRate,
                    nextBaseFat,
                    nextBaseSnf,
                    nextAxesMode,
                    JSON.stringify(nextFormula),
                    body.changeNotes || null,
                    body.minFat !== undefined ? Number(body.minFat) : null,
                    body.maxFat !== undefined ? Number(body.maxFat) : null,
                    body.minSnf !== undefined && body.minSnf !== null ? Number(body.minSnf) : null,
                    body.maxSnf !== undefined && body.maxSnf !== null ? Number(body.maxSnf) : null,
                    body.minDegree !== undefined && body.minDegree !== null ? Number(body.minDegree) : null,
                    body.maxDegree !== undefined && body.maxDegree !== null ? Number(body.maxDegree) : null,
                    nextEffectiveFrom,
                    nextAxesMode === 'FAT_ONLY',
                    nextAxesMode === 'FAT_SNF_DEGREE',
                ]);
            }
            else {
                await tx.query(`UPDATE rate_chart_versions
             SET base_rate = $2,
                 base_fat = $3,
                 base_snf = $4,
                 formula_definition = $5::jsonb
             WHERE id = $1;`, [versionId, nextBaseRate, nextBaseFat, nextBaseSnf ?? 0, JSON.stringify(nextFormula)]);
            }
            if (updatedCells) {
                await batchInsertRateCells(tx, versionId, updatedCells, true);
            }
        });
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
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paramId)) {
            res.status(400).json({ success: false, error: 'Valid rate chart or version UUID is required.' });
            return;
        }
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
        const orgDefaultTz = await resolveDairyTimezone(organizationId, null);
        // Resolve target center scope and active measurement config BEFORE opening withTransaction
        // so neither getActiveConfig nor single-connection pg-mem pools deadlock inside the transaction.
        let peekCenterId = null;
        if (requestedVersionId) {
            const pRes = await client.query(`SELECT rc.center_id FROM rate_chart_versions rcv JOIN rate_charts rc ON rc.id = rcv.rate_chart_id WHERE rcv.id = $1 AND rc.id = $2 LIMIT 1;`, [requestedVersionId, paramId]);
            peekCenterId = pRes.rows[0]?.center_id ? String(pRes.rows[0].center_id) : null;
        }
        else {
            const pVer = await client.query(`SELECT rc.center_id FROM rate_chart_versions rcv JOIN rate_charts rc ON rc.id = rcv.rate_chart_id WHERE rcv.id = $1 LIMIT 1;`, [paramId]);
            if (pVer.rows.length > 0) {
                peekCenterId = pVer.rows[0].center_id ? String(pVer.rows[0].center_id) : null;
            }
            else {
                const pChart = await client.query(`SELECT center_id FROM rate_charts WHERE id = $1 LIMIT 1;`, [paramId]);
                peekCenterId = pChart.rows[0]?.center_id ? String(pChart.rows[0].center_id) : null;
            }
        }
        const preResolvedActiveMc = await dairyMeasurementConfigService.getActiveConfig(organizationId, peekCenterId);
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
            const schemaCaps = await getRateSchemaCapabilities(tx);
            // Update pricing_type & axes_mode cleanly from version/formula metadata when activating
            const formula = versionRow.formula_definition;
            const desiredPricingType = formula?.pricingType ||
                (formula?.fatFactor !== undefined && formula?.fatFactor !== null
                    ? 'TWO_AXIS_FORMULA'
                    : null);
            if (desiredPricingType) {
                await tx.query(`UPDATE rate_charts SET pricing_type = $2 WHERE id = $1;`, [targetChartId, desiredPricingType]);
            }
            const existingCellsRes = await tx.query(`SELECT fat_percentage AS fat, snf_percentage AS snf, degree_percentage AS degree
           FROM rate_chart_cells WHERE rate_chart_version_id = $1 LIMIT 200;`, [versionRow.id]);
            const axesResolution = resolveRateChartAxesMode({
                chartId: targetChartId,
                versionId: versionRow.id,
                versionNumber: versionRow.version_number,
                milkCategory: versionRow.milk_category,
                axesMode: versionRow.axes_mode,
                pricingType: desiredPricingType || versionRow.pricing_type,
                formulaDefinition: formula,
                cells: existingCellsRes.rows || [],
            });
            if (!axesResolution.isResolved || !axesResolution.axesMode) {
                return {
                    axesIncompatible: true,
                    axesErrorCode: 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
                    axesError: axesResolution.errorMessage ||
                        `Cannot publish ${versionRow.milk_category} rate chart v${versionRow.version_number}: pricing axesMode is not configured.`,
                    axesDetails: {
                        milkCategory: versionRow.milk_category,
                        rateChartId: targetChartId,
                        rateChartVersionId: versionRow.id,
                        rateChartVersion: versionRow.version_number,
                        organizationId,
                        centerId: versionRow.center_id || null,
                        scope: versionRow.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
                    },
                };
            }
            const desiredAxesMode = axesResolution.axesMode;
            const activeMc = preResolvedActiveMc;
            const axesCompat = validateChartAxesAgainstMeasurementConfig(desiredAxesMode, activeMc, {
                milkCategory: versionRow.milk_category,
                rateChartId: targetChartId,
                rateChartVersionId: versionRow.id,
                rateChartVersion: versionRow.version_number,
                organizationId,
                centerId: versionRow.center_id || null,
                scope: versionRow.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
            });
            if (!axesCompat.isCompatible) {
                return {
                    axesIncompatible: true,
                    axesErrorCode: 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
                    axesDetails: axesCompat.details,
                    axesError: `Cannot publish ${versionRow.milk_category} rate chart with '${desiredAxesMode}' axes: ${axesCompat.reason}`,
                };
            }
            const isFormulaType = desiredPricingType === 'FORMULA' ||
                desiredPricingType === 'TWO_AXIS_FORMULA' ||
                desiredPricingType === 'TOTAL_SOLIDS_FORMULA';
            if (isFormulaType && formula) {
                const fFactor = Number(formula.fatFactor);
                const sFactor = desiredAxesMode === 'FAT_ONLY' ? 0 : Number(formula.snfFactor ?? 0);
                if (!Number.isFinite(fFactor) || fFactor <= 0 || !Number.isFinite(sFactor) || sFactor < 0) {
                    return {
                        invalidFormula: true,
                        formulaError: 'Cannot publish formula chart: fatFactor must be > 0 and snfFactor must be >= 0.',
                    };
                }
                if (desiredAxesMode === 'FAT_SNF_DEGREE') {
                    const bDeg = Number(formula.baseDegree);
                    const dFactor = Number(formula.degreeFactor);
                    if (!Number.isFinite(bDeg) || bDeg < 10 || bDeg > 50 || !Number.isFinite(dFactor) || dFactor <= 0) {
                        return {
                            invalidFormula: true,
                            formulaError: 'Cannot publish FAT_SNF_DEGREE formula chart: baseDegree (10-50 CLR) and degreeFactor (> 0) are required.',
                        };
                    }
                }
            }
            else if (desiredPricingType === 'GRID' || !isFormulaType) {
                const dupCheck = await tx.query(schemaCaps.hasCellDegreePercentage
                    ? `SELECT fat_percentage, snf_percentage, degree_percentage, COUNT(*)::int AS cnt
                 FROM rate_chart_cells
                 WHERE rate_chart_version_id = $1
                 GROUP BY fat_percentage, snf_percentage, degree_percentage
                 HAVING COUNT(*) > 1
                 LIMIT 1;`
                    : `SELECT fat_percentage, snf_percentage, NULL::numeric AS degree_percentage, COUNT(*)::int AS cnt
                 FROM rate_chart_cells
                 WHERE rate_chart_version_id = $1
                 GROUP BY fat_percentage, snf_percentage
                 HAVING COUNT(*) > 1
                 LIMIT 1;`, [versionRow.id]).catch(() => ({ rows: [] }));
                if (dupCheck.rows.length > 0) {
                    const d = dupCheck.rows[0];
                    return {
                        duplicateCells: true,
                        duplicateError: `Cannot publish rate chart: duplicate cell coordinate found at Fat=${d.fat_percentage}%, SNF=${d.snf_percentage ?? 'N/A'}%, Degree=${d.degree_percentage ?? 'N/A'}.`,
                    };
                }
            }
            if (desiredPricingType) {
                await tx.query(`UPDATE rate_charts SET pricing_type = $2 WHERE id = $1;`, [targetChartId, desiredPricingType]);
            }
            if (desiredAxesMode && schemaCaps.hasChartAxesMode) {
                await tx.query(`UPDATE rate_charts SET axes_mode = $2 WHERE id = $1;`, [targetChartId, desiredAxesMode]);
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
            const effFromDate = versionRow.effective_from ? new Date(versionRow.effective_from) : null;
            let tzForActivate = orgDefaultTz;
            if (versionRow.center_id) {
                const tzRes = await tx
                    .query(`SELECT COALESCE(cs.business_timezone, dc.timezone) AS tz
               FROM dairy_centers dc
               LEFT JOIN center_settings cs ON cs.center_id = dc.id
               WHERE dc.id = $1 AND dc.organization_id = $2
               LIMIT 1;`, [versionRow.center_id, organizationId])
                    .catch(() => ({ rows: [] }));
                const candidateTz = tzRes.rows[0]?.tz;
                if (typeof candidateTz === 'string' && candidateTz.trim()) {
                    tzForActivate = candidateTz.trim();
                }
            }
            const todayStr = formatDateInTimeZone(new Date(), tzForActivate);
            const todayEndMs = new Date(getTimeZoneDayBounds(todayStr, tzForActivate).endUtcIso).getTime();
            const isFutureEffective = Boolean(effFromDate && Number.isFinite(effFromDate.getTime()) && effFromDate.getTime() > todayEndMs);
            if (isFutureEffective && effFromDate) {
                const capIso = new Date(effFromDate.getTime() - 1).toISOString();
                try {
                    await tx.query(`UPDATE rate_chart_versions
               SET effective_to = COALESCE(effective_to, $3::timestamptz), updated_at = NOW()
               WHERE rate_chart_id = $1 AND id <> $2 AND status = 'PUBLISHED' AND effective_from < $4::timestamptz;`, [targetChartId, versionRow.id, capIso, effFromDate.toISOString()]);
                }
                catch (err) {
                    if (!isMissingSchemaError(err))
                        throw err;
                    await tx.query(`UPDATE rate_chart_versions
               SET effective_to = COALESCE(effective_to, $3::timestamptz)
               WHERE rate_chart_id = $1 AND id <> $2 AND status = 'PUBLISHED' AND effective_from < $4::timestamptz;`, [targetChartId, versionRow.id, capIso, effFromDate.toISOString()]).catch(() => { });
                }
                try {
                    await tx.query(`UPDATE rate_chart_versions
               SET status = 'SUPERSEDED', updated_at = NOW()
               WHERE rate_chart_id = $1 AND id <> $2 AND status IN ('PUBLISHED', 'APPROVED') AND effective_from >= $3::timestamptz;`, [targetChartId, versionRow.id, effFromDate.toISOString()]);
                }
                catch (err) {
                    if (!isMissingSchemaError(err))
                        throw err;
                    await tx.query(`UPDATE rate_chart_versions
               SET status = 'SUPERSEDED'
               WHERE rate_chart_id = $1 AND id <> $2 AND status IN ('PUBLISHED', 'APPROVED') AND effective_from >= $3::timestamptz;`, [targetChartId, versionRow.id, effFromDate.toISOString()]).catch(() => { });
                }
            }
            else {
                try {
                    await tx.query(`UPDATE rate_chart_versions
               SET status = 'SUPERSEDED', updated_at = NOW()
               WHERE rate_chart_id = $1 AND id <> $2 AND status IN ('PUBLISHED', 'APPROVED');`, [targetChartId, versionRow.id]);
                }
                catch (err) {
                    if (!isMissingSchemaError(err))
                        throw err;
                    await tx.query(`UPDATE rate_chart_versions
               SET status = 'SUPERSEDED'
               WHERE rate_chart_id = $1 AND id <> $2 AND status IN ('PUBLISHED', 'APPROVED');`, [targetChartId, versionRow.id]).catch(() => { });
                }
            }
            if (safePublisherId) {
                await tx.query(`UPDATE rate_chart_versions
             SET is_approved = TRUE,
                 status = 'PUBLISHED',
                 published_by = $2::uuid,
                 published_at = NOW(),
                 updated_at = NOW()
             WHERE id = $1;`, [versionRow.id, safePublisherId]);
            }
            else {
                await tx.query(`UPDATE rate_chart_versions
             SET is_approved = TRUE,
                 status = 'PUBLISHED',
                 published_at = NOW(),
                 updated_at = NOW()
             WHERE id = $1;`, [versionRow.id]);
            }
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
                axesIncompatible: false,
                invalidFormula: false,
                duplicateCells: false,
                chartId: targetChartId,
                versionId: versionRow.id,
                versionNumber: versionRow.version_number,
                centerId: versionRow.center_id || null,
                milkCategory: versionRow.milk_category,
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
        if (activation.axesIncompatible) {
            res.status(400).json({
                success: false,
                code: activation.axesErrorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
                error: activation.axesError,
                ...(activation.axesDetails ? { details: activation.axesDetails } : {}),
            });
            return;
        }
        if (activation.invalidFormula) {
            res.status(400).json({
                success: false,
                code: 'INVALID_FORMULA_PARAMETERS',
                error: activation.formulaError,
            });
            return;
        }
        if (activation.duplicateCells) {
            res.status(400).json({
                success: false,
                code: 'DUPLICATE_RATE_CELL',
                error: activation.duplicateError,
            });
            return;
        }
        try {
            realtimePublisher.broadcast({
                eventId: `EVT-RC-PUB-${activation.versionId}-${Date.now()}`,
                eventType: 'RATE_CHART_UPDATED',
                schemaVersion: 1,
                organizationId,
                centerId: activation.centerId || null,
                entityId: activation.versionId,
                aggregateVersion: Number(activation.versionNumber || 1),
                occurredAt: new Date().toISOString(),
                publishedAt: new Date().toISOString(),
                payload: {
                    action: 'PUBLISHED',
                    chartId: activation.chartId,
                    versionId: activation.versionId,
                    versionNumber: activation.versionNumber,
                    milkCategory: activation.milkCategory,
                    centerId: activation.centerId || null,
                },
            });
        }
        catch { }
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
// 3b. Deactivate an active rate chart (e.g. remove a stale center override shadowing org-wide chart)
router.post('/:id/deactivate', authenticate, authorizePermission('PUBLISH_RATE_CHART', 'rate_charts:manage'), async (req, res, next) => {
    try {
        const chartId = String(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id || '').trim();
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(chartId)) {
            res.status(400).json({ success: false, error: 'Valid rate chart UUID is required.' });
            return;
        }
        const organizationId = resolveRateOrganizationId(req, res);
        if (!organizationId)
            return;
        const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
            ? req.body.reason.trim().slice(0, 300)
            : 'Deactivated by dairy administrator';
        const client = await getStrictRateTenantDb(organizationId);
        const rawActorId = req.user?.userId || null;
        const mirroredActor = rawActorId
            ? await ensureStaffActorInTenantDb(client, organizationId, rawActorId)
            : null;
        const safeActorId = mirroredActor?.id || null;
        const result = await client.withTransaction(async (tx) => {
            const existing = await tx.query(`SELECT id, organization_id, center_id, name, milk_category, is_active
           FROM rate_charts WHERE id = $1 LIMIT 1;`, [chartId]);
            if (existing.rows.length === 0)
                return { notFound: true };
            const chart = existing.rows[0];
            if (chart.organization_id !== organizationId)
                return { forbidden: true };
            await tx.query(`UPDATE rate_charts SET is_active = FALSE WHERE id = $1;`, [chartId]);
            await tx.query(`INSERT INTO audit_logs (organization_id, center_id, user_id, action, entity_type, entity_id, new_values)
           VALUES ($1, $2, $3, 'RATE_CHART_DEACTIVATED', 'RATE_CHART', $4, $5::jsonb);`, [
                organizationId,
                chart.center_id || null,
                safeActorId,
                chartId,
                JSON.stringify({ name: chart.name, milkCategory: chart.milk_category, centerId: chart.center_id || null, reason }),
            ]).catch(() => { });
            return {
                notFound: false,
                forbidden: false,
                chart: {
                    id: chart.id,
                    name: chart.name,
                    milkCategory: chart.milk_category,
                    centerId: chart.center_id || null,
                    isActive: false,
                },
            };
        });
        if (result.notFound) {
            res.status(404).json({ success: false, error: 'Rate chart not found.' });
            return;
        }
        if (result.forbidden) {
            res.status(403).json({ success: false, error: 'Cross-dairy rate chart deactivation blocked.' });
            return;
        }
        try {
            realtimePublisher.broadcast({
                eventId: `EVT-RC-DEACT-${result.chart.id}-${Date.now()}`,
                eventType: 'RATE_CHART_UPDATED',
                schemaVersion: 1,
                organizationId,
                centerId: result.chart.centerId || null,
                entityId: result.chart.id,
                aggregateVersion: 1,
                occurredAt: new Date().toISOString(),
                publishedAt: new Date().toISOString(),
                payload: {
                    action: 'DEACTIVATED',
                    chartId: result.chart.id,
                    milkCategory: result.chart.milkCategory,
                    centerId: result.chart.centerId || null,
                    reason,
                },
            });
        }
        catch { }
        res.json({
            success: true,
            message: `Rate chart "${result.chart.name}" deactivated.`,
            data: result.chart,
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
        const { milkCategory, fatPercentage, fat, snfPercentage, snf, degreeValue, clrDensity, weightLiters, volume, centerId, businessDate, versionId } = req.body || {};
        if (milkCategory !== 'COW' && milkCategory !== 'BUFFALO') {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'Explicit milkCategory (COW or BUFFALO) is required.' });
            return;
        }
        const rawFat = fatPercentage ?? fat;
        const rawSnf = snfPercentage !== undefined ? snfPercentage : snf;
        const rawDegree = degreeValue !== undefined ? degreeValue : clrDensity;
        const rawVol = weightLiters ?? volume;
        if (rawFat === undefined || rawFat === null || rawVol === undefined || rawVol === null) {
            res.status(400).json({
                success: false,
                code: 'INVALID_RATE_PREVIEW_INPUT',
                error: 'Explicit fatPercentage (or fat) and weightLiters (or volume) are required.',
            });
            return;
        }
        const effFat = Number(rawFat);
        const effSnf = rawSnf !== undefined && rawSnf !== null && rawSnf !== '' ? Number(rawSnf) : null;
        const effDegree = rawDegree !== undefined && rawDegree !== null && rawDegree !== '' ? Number(rawDegree) : null;
        const effVol = Number(rawVol);
        if (!Number.isFinite(effFat) || effFat < 1.0 || effFat > 15.0) {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'Fat percentage must be a finite number between 1.0% and 15.0%.' });
            return;
        }
        if (effSnf !== null && (!Number.isFinite(effSnf) || effSnf < 4.0 || effSnf > 15.0)) {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'SNF percentage must be a finite number between 4.0% and 15.0%.' });
            return;
        }
        if (!Number.isFinite(effVol) || effVol <= 0) {
            res.status(400).json({ success: false, code: 'INVALID_RATE_PREVIEW_INPUT', error: 'Milk weightLiters/volume must be a finite positive number.' });
            return;
        }
        const requestedCenterId = typeof centerId === 'string' && centerId.trim()
            ? centerId.trim()
            : (req.user?.centerId || '');
        const cleanRequestedCenter = requestedCenterId === SYNTHETIC_FALLBACK_CENTER_ID ? '' : requestedCenterId;
        const previewReadPermissions = [
            'VIEW_RATE_CHARTS',
            'rate_charts:read',
            'policies:rate_read',
            'collections:view_all',
            'collections:intake',
        ];
        const previewScope = await resolveStaffCenterScope(req, {
            requestedCenterId: cleanRequestedCenter || undefined,
            organizationId,
            db: await getStrictRateTenantDb(organizationId),
            requiredOrgPermissions: previewReadPermissions,
            requiredCenterPermissions: previewReadPermissions,
            allowSuperAdmin: true,
        });
        const targetCenterId = cleanRequestedCenter || previewScope.effectiveCenterId || '';
        if (!previewScope.isOrganizationWide &&
            cleanRequestedCenter &&
            !previewScope.allowedCenterIds.some((c) => c.toLowerCase() === cleanRequestedCenter.toLowerCase())) {
            res.status(403).json({
                success: false,
                code: 'CROSS_CENTER_ACCESS_DENIED',
                error: 'Cross-center rate preview blocked for requested centerId.',
            });
            return;
        }
        const dairyTz = await resolveDairyTimezone(organizationId, targetCenterId);
        const evalDate = typeof businessDate === 'string' && businessDate.trim()
            ? businessDate.trim()
            : formatDateInTimeZone(new Date(), dairyTz);
        const measurementConfig = await dairyMeasurementConfigService.getActiveConfig(organizationId, targetCenterId || null);
        const requestedVersionId = typeof versionId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(versionId.trim())
            ? versionId.trim()
            : null;
        if (requestedVersionId) {
            const tenantDb = await getStrictRateTenantDb(organizationId);
            let verRes;
            try {
                verRes = await tenantDb.query(`SELECT rc.id AS chart_id, rc.organization_id, rc.center_id, rc.name, rc.milk_category, rc.pricing_type,
                    rc.axes_mode AS chart_axes_mode, rc.is_active,
                    rcv.id AS version_id, rcv.version_number, rcv.base_rate, rcv.base_fat, rcv.base_snf,
                    rcv.fat_min, rcv.fat_max, rcv.snf_min, rcv.snf_max, rcv.degree_min, rcv.degree_max,
                    rcv.axes_mode AS version_axes_mode, rcv.formula_definition, rcv.effective_from
             FROM rate_chart_versions rcv
             INNER JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.id = $1 AND rc.organization_id = $2
             LIMIT 1;`, [requestedVersionId, organizationId]);
            }
            catch (err) {
                if (!isMissingSchemaError(err))
                    throw err;
                verRes = await tenantDb.query(`SELECT rc.id AS chart_id, rc.organization_id, rc.center_id, rc.name, rc.milk_category, rc.pricing_type,
                    NULL::varchar AS chart_axes_mode, rc.is_active,
                    rcv.id AS version_id, rcv.version_number, rcv.base_rate, rcv.base_fat, rcv.base_snf,
                    rcv.fat_min, rcv.fat_max, rcv.snf_min, rcv.snf_max,
                    NULL::numeric AS degree_min, NULL::numeric AS degree_max,
                    NULL::varchar AS version_axes_mode, rcv.formula_definition, rcv.effective_from
             FROM rate_chart_versions rcv
             INNER JOIN rate_charts rc ON rc.id = rcv.rate_chart_id
             WHERE rcv.id = $1 AND rc.organization_id = $2
             LIMIT 1;`, [requestedVersionId, organizationId]);
            }
            if (verRes.rows.length === 0) {
                res.status(404).json({ success: false, code: 'RATE_VERSION_NOT_FOUND', error: 'Rate chart version not found.' });
                return;
            }
            const vRow = verRes.rows[0];
            if (vRow.milk_category !== milkCategory) {
                res.status(400).json({
                    success: false,
                    code: 'MILK_CATEGORY_MISMATCH',
                    error: `Requested version belongs to ${vRow.milk_category}, not ${milkCategory}.`,
                });
                return;
            }
            const vCenter = vRow.center_id ? String(vRow.center_id) : null;
            if (!previewScope.isOrganizationWide &&
                vCenter !== null &&
                !previewScope.allowedCenterIds.some((c) => c.toLowerCase() === vCenter.toLowerCase())) {
                res.status(403).json({
                    success: false,
                    code: 'CROSS_CENTER_ACCESS_DENIED',
                    error: 'Access denied: rate chart version belongs to another collection center.',
                });
                return;
            }
            const formula = vRow.formula_definition && typeof vRow.formula_definition === 'object' ? vRow.formula_definition : {};
            let cellsRes;
            try {
                cellsRes = await tenantDb.query(`SELECT fat_percentage, snf_percentage, degree_percentage, rate_per_unit
             FROM rate_chart_cells WHERE rate_chart_version_id = $1;`, [requestedVersionId]);
            }
            catch (err) {
                if (!isMissingSchemaError(err))
                    throw err;
                cellsRes = await tenantDb.query(`SELECT fat_percentage, snf_percentage, NULL::numeric AS degree_percentage, rate_per_unit
             FROM rate_chart_cells WHERE rate_chart_version_id = $1;`, [requestedVersionId]);
            }
            const validPreviewPricingTypes = new Set(['GRID', 'TWO_AXIS_FORMULA', 'TOTAL_SOLIDS_FORMULA', 'FORMULA']);
            const previewPricingType = validPreviewPricingTypes.has(formula.pricingType)
                ? formula.pricingType
                : validPreviewPricingTypes.has(vRow.pricing_type)
                    ? vRow.pricing_type
                    : 'GRID';
            const axesRes = resolveRateChartAxesMode({
                chartId: vRow.chart_id,
                versionId: vRow.version_id,
                versionNumber: Number(vRow.version_number || 1),
                milkCategory: vRow.milk_category,
                axesMode: vRow.version_axes_mode || vRow.chart_axes_mode || formula.axesMode || null,
                pricingType: previewPricingType,
                baseFat: vRow.base_fat != null ? Number(vRow.base_fat) : undefined,
                fatFactor: formula.fatFactor != null ? Number(formula.fatFactor) : undefined,
                baseSnf: vRow.base_snf != null ? Number(vRow.base_snf) : undefined,
                snfFactor: formula.snfFactor != null ? Number(formula.snfFactor) : undefined,
                baseDegree: formula.baseDegree != null ? Number(formula.baseDegree) : undefined,
                degreeFactor: formula.degreeFactor != null ? Number(formula.degreeFactor) : undefined,
                formulaDefinition: formula,
                cells: cellsRes.rows.map((c) => ({
                    fat: Number(c.fat_percentage),
                    snf: c.snf_percentage != null ? Number(c.snf_percentage) : null,
                    degree: c.degree_percentage != null ? Number(c.degree_percentage) : null,
                })),
            });
            if (!axesRes.isResolved || !axesRes.axesMode) {
                res.status(400).json({
                    success: false,
                    code: axesRes.errorCode || 'LEGACY_RATE_CHART_AXES_UNCONFIGURED',
                    error: axesRes.errorMessage || 'Selected rate chart version lacks configured pricing axes.',
                });
                return;
            }
            const resolvedAxesMode = axesRes.axesMode;
            const verCaptureCheck = validateMeasurementCaptureAgainstConfig({
                config: {
                    ...measurementConfig,
                    fatEnabled: true,
                    fatRequired: true,
                    snfEnabled: resolvedAxesMode !== 'FAT_ONLY' ? true : measurementConfig.snfEnabled,
                    snfRequired: resolvedAxesMode !== 'FAT_ONLY',
                    degreeEnabled: resolvedAxesMode === 'FAT_SNF_DEGREE' ? true : measurementConfig.degreeEnabled,
                    degreeRequired: resolvedAxesMode === 'FAT_SNF_DEGREE',
                    fatMin: measurementConfig.fatMin ?? 1.0,
                    fatMax: measurementConfig.fatMax ?? 15.0,
                    snfMin: measurementConfig.snfMin ?? 4.0,
                    snfMax: measurementConfig.snfMax ?? 15.0,
                    degreeMin: measurementConfig.degreeMin ?? 10.0,
                    degreeMax: measurementConfig.degreeMax ?? 50.0,
                },
                milkCategory,
                weightLiters: effVol,
                fatPercentage: effFat,
                snfPercentage: effSnf,
                degreeValue: effDegree,
            });
            if (!verCaptureCheck.isValid) {
                res.status(400).json({
                    success: false,
                    code: verCaptureCheck.errorCode || 'MEASUREMENT_CONFIG_VIOLATION',
                    error: verCaptureCheck.errors.join('; ') || 'Invalid measurement inputs for selected chart version.',
                });
                return;
            }
            const previewChart = new RateChart({
                id: vRow.chart_id,
                organizationId: vRow.organization_id,
                centerId: vRow.center_id || null,
                name: vRow.name,
                milkCategory: vRow.milk_category,
                pricingType: previewPricingType,
                axesMode: resolvedAxesMode,
                version: Number(vRow.version_number || 1),
                versionId: vRow.version_id,
                baseRatePerLiter: Number(vRow.base_rate || 0),
                baseFat: vRow.base_fat != null ? Number(vRow.base_fat) : undefined,
                baseSnf: vRow.base_snf != null ? Number(vRow.base_snf) : undefined,
                baseDegree: formula.baseDegree != null ? Number(formula.baseDegree) : undefined,
                fatFactor: formula.fatFactor != null ? Number(formula.fatFactor) : undefined,
                snfFactor: formula.snfFactor != null ? Number(formula.snfFactor) : undefined,
                degreeFactor: formula.degreeFactor != null ? Number(formula.degreeFactor) : undefined,
                fatMin: vRow.fat_min != null ? Number(vRow.fat_min) : null,
                fatMax: vRow.fat_max != null ? Number(vRow.fat_max) : null,
                snfMin: vRow.snf_min != null ? Number(vRow.snf_min) : null,
                snfMax: vRow.snf_max != null ? Number(vRow.snf_max) : null,
                degreeMin: vRow.degree_min != null ? Number(vRow.degree_min) : null,
                degreeMax: vRow.degree_max != null ? Number(vRow.degree_max) : null,
                cells: cellsRes.rows.map((c) => ({
                    fat: Number(c.fat_percentage),
                    snf: c.snf_percentage != null ? Number(c.snf_percentage) : null,
                    degree: c.degree_percentage != null ? Number(c.degree_percentage) : null,
                    ratePerLiter: Number(c.rate_per_unit),
                })),
                isActive: Boolean(vRow.is_active),
                effectiveFrom: vRow.effective_from ? new Date(vRow.effective_from).toISOString() : evalDate,
            });
            const calculation = await financialPolicyResolutionService.calculateAuthoritativePrice({
                rateChart: previewChart,
                milkCategory: vRow.milk_category,
                weightLiters: effVol,
                fatPercentage: effFat,
                snfPercentage: resolvedAxesMode === 'FAT_ONLY' ? null : effSnf,
                degreeValue: resolvedAxesMode === 'FAT_SNF_DEGREE' ? effDegree : null,
                businessDate: evalDate,
            });
            const versionCompat = validateChartAxesAgainstMeasurementConfig(resolvedAxesMode, measurementConfig, {
                milkCategory: vRow.milk_category,
                rateChartId: vRow.chart_id,
                rateChartVersionId: vRow.version_id,
                rateChartVersion: Number(vRow.version_number || 1),
                organizationId,
                centerId: vRow.center_id || null,
                scope: vRow.center_id ? 'CENTER_SPECIFIC' : 'ORGANIZATION_WIDE',
            });
            res.json({
                success: true,
                data: {
                    milkCategory: vRow.milk_category,
                    rateChartVersionId: previewChart.versionId,
                    rateChartVersion: previewChart.version,
                    axesMode: calculation.snapshot.axesMode,
                    configConflict: !versionCompat.isCompatible,
                    configConflictCode: versionCompat.errorCode ?? null,
                    configConflictDetails: versionCompat.details ?? null,
                    configMismatch: !versionCompat.isCompatible,
                    compatibilityReason: versionCompat.reason ?? null,
                    fatPercentage: effFat,
                    snfPercentage: resolvedAxesMode === 'FAT_ONLY' ? null : effSnf,
                    degreeValue: resolvedAxesMode === 'FAT_SNF_DEGREE' ? effDegree : null,
                    weightLiters: effVol,
                    ratePerLiter: calculation.ratePerLiter,
                    totalAmount: calculation.totalAmount,
                    totalPayable: calculation.totalAmount,
                    snapshot: calculation.snapshot,
                    isPreview: true,
                },
            });
            return;
        }
        const activeChart = await rateChartRepo.getActiveRateChart(targetCenterId, organizationId, milkCategory, evalDate);
        const chartAxesMode = activeChart.requireResolvedAxesMode();
        const captureCheck = validateMeasurementCaptureAgainstConfig({
            config: {
                ...measurementConfig,
                fatMin: measurementConfig.fatMin ?? 1.0,
                fatMax: measurementConfig.fatMax ?? 15.0,
                snfMin: measurementConfig.snfMin ?? 4.0,
                snfMax: measurementConfig.snfMax ?? 15.0,
                degreeMin: measurementConfig.degreeMin ?? 10.0,
                degreeMax: measurementConfig.degreeMax ?? 50.0,
            },
            milkCategory,
            weightLiters: effVol,
            fatPercentage: effFat,
            snfPercentage: effSnf,
            degreeValue: effDegree,
        });
        if (!captureCheck.isValid) {
            res.status(400).json({
                success: false,
                code: captureCheck.errorCode || 'MEASUREMENT_CONFIG_VIOLATION',
                error: captureCheck.errors.join('; ') || 'Invalid measurement inputs for dairy configuration.',
            });
            return;
        }
        const pricingCheck = validateCategoryPricingMeasurements({
            config: measurementConfig,
            chart: {
                ...activeChart.toAuthoritativeChartInput(),
                axesMode: chartAxesMode,
                organizationId,
                centerId: activeChart.centerId || targetCenterId || null,
                centerScope: activeChart.centerScope,
            },
            milkCategory,
            fatPercentage: captureCheck.normalized.fatPercentage,
            snfPercentage: captureCheck.normalized.snfPercentage,
            degreeValue: captureCheck.normalized.degreeValue,
        });
        if (!pricingCheck.isValid) {
            res.status(400).json({
                success: false,
                code: pricingCheck.errorCode || 'RATE_CHART_REQUIRES_DISABLED_MEASUREMENT',
                error: pricingCheck.errors.join('; ') ||
                    `Active ${milkCategory} rate chart uses '${chartAxesMode}' axes, which is incompatible with dairy measurement configuration.`,
                ...(pricingCheck.conflictDetails ? { details: pricingCheck.conflictDetails } : {}),
            });
            return;
        }
        const previewSnf = pricingCheck.pricingInputs.snfPercentage;
        const previewDegree = pricingCheck.pricingInputs.degreeValue;
        const calculation = await financialPolicyResolutionService.calculateAuthoritativePrice({
            rateChart: activeChart,
            milkCategory,
            weightLiters: effVol,
            fatPercentage: effFat,
            snfPercentage: previewSnf,
            degreeValue: previewDegree,
            businessDate: evalDate,
        });
        res.json({
            success: true,
            data: {
                milkCategory,
                rateChartId: activeChart.id,
                rateChartVersionId: activeChart.versionId,
                rateChartVersion: activeChart.version,
                axesMode: calculation.snapshot.axesMode,
                fatPercentage: effFat,
                snfPercentage: previewSnf,
                degreeValue: previewDegree,
                weightLiters: effVol,
                ratePerLiter: calculation.ratePerLiter,
                totalAmount: calculation.totalAmount,
                totalPayable: calculation.totalAmount,
                calculationRule: calculation.snapshot.calculationRule,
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